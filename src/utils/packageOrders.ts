import { MemberAccount, MemberPackageOrder, MealPlan } from '../types';
import {
  calculateMonFriExpiryDate,
  getEffectivePackageExpiry,
  getMaxRedeemableMealsPerDay,
  getPlanValidityDays,
  getTodayStr,
} from './packageExpiry';

export type PackageOrderStatus = 'active' | 'queued' | 'pending' | 'completed' | 'expired';

export interface PackageOrderAllocation {
  orderId: string;
  orderNumber?: string;
  planName: string;
  deducted: number;
  remainingAfter: number;
  totalMeals: number;
  justActivated: boolean;
  effectiveDate?: string;
  expiryDate: string;
}

/**
 * Generates a deterministic ID for a legacy activePackage so multiple devices
 * synthesize the exact same MemberPackageOrder ID before any new order is added.
 */
export function buildLegacyPackageOrderId(pkg: NonNullable<MemberAccount['activePackage']>): string {
  const ref = (pkg.signupOrderNo || pkg.purchasedDate || 'initial').replace(/[^a-zA-Z0-9_-]/g, '');
  const planSlug = (pkg.planId || 'plan').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return `pkg-legacy-${ref}-${planSlug}`;
}

/**
 * Normalizes a single MemberPackageOrder entry to guarantee consistent defaults.
 */
export function normalizePackageOrder(order: MemberPackageOrder): MemberPackageOrder {
  const remainingMeals = Math.max(0, Number(order.remainingMeals || 0));
  const totalMeals = Math.max(remainingMeals, Math.max(1, Number(order.totalMeals || remainingMeals || 1)));
  const validityDays = Math.max(1, Number(order.validityDays || getPlanValidityDays(order.planId || order.planName)));
  const firstRedeemedDate = order.firstRedeemedDate || order.effectiveDate || undefined;
  const isActivated = Boolean(order.isActivated && firstRedeemedDate);

  return {
    ...order,
    id: order.id || `pkg-${Date.now()}`,
    totalMeals,
    remainingMeals,
    validityDays,
    firstRedeemedDate,
    effectiveDate: firstRedeemedDate,
    isActivated,
    adminConfirmed: order.adminConfirmed !== false,
    isBurned: Boolean(order.isBurned),
  };
}

/**
 * Converts a legacy single activePackage object into a MemberPackageOrder entry.
 */
export function activePackageToOrder(pkg: NonNullable<MemberAccount['activePackage']>): MemberPackageOrder {
  const validityDays = pkg.validityDays || getPlanValidityDays(pkg.planId || pkg.planName);
  const firstRedeemedDate = pkg.firstRedeemedDate || undefined;
  const isActivated = Boolean(pkg.isActivated && firstRedeemedDate);
  const remainingMeals = Math.max(0, Number(pkg.remainingMeals || 0));
  const totalMeals = Math.max(remainingMeals, Math.max(1, Number(pkg.totalMeals || remainingMeals || 1)));

  return {
    id: buildLegacyPackageOrderId(pkg),
    orderNumber: pkg.signupOrderNo,
    planId: pkg.planId,
    planName: pkg.planName,
    planNameZh: pkg.planNameZh || pkg.planName,
    totalMeals,
    remainingMeals,
    purchasedDate: pkg.purchasedDate || getTodayStr(),
    effectiveDate: firstRedeemedDate,
    firstRedeemedDate,
    expiryDate: pkg.expiryDate || '',
    validityDays,
    isActivated,
    adminConfirmed: pkg.adminConfirmed !== false,
    adminConfirmedAt: pkg.adminConfirmedAt,
    deliverySlot: pkg.deliverySlot,
    price: pkg.price,
    autoRevivedMeals: pkg.autoRevivedMeals,
    isBurned: Boolean(pkg.isBurned),
    specialCaseExtension: pkg.specialCaseExtension,
    specialCaseAdjustedExpiryDate: pkg.specialCaseAdjustedExpiryDate,
    specialCaseNotes: pkg.specialCaseNotes,
    createdAt: pkg.purchasedDate ? `${pkg.purchasedDate}T00:00:00.000Z` : undefined,
  };
}

/**
 * Sorts package orders chronologically (oldest first = FIFO consumption order).
 */
export function sortPackageOrdersFIFO(orders: MemberPackageOrder[]): MemberPackageOrder[] {
  return [...orders].sort((a, b) => {
    const dateA = a.purchasedDate || '';
    const dateB = b.purchasedDate || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const createdA = a.createdAt || a.id || '';
    const createdB = b.createdAt || b.id || '';
    return createdA.localeCompare(createdB);
  });
}

/**
 * Returns the member's chronological list of separate plan orders (oldest first).
 * Backwards-compatible: synthesizes a single order from activePackage for legacy accounts.
 */
export function getMemberPackageOrders(member: MemberAccount | null | undefined): MemberPackageOrder[] {
  if (!member) return [];
  if (Array.isArray(member.packageOrders) && member.packageOrders.length > 0) {
    return sortPackageOrdersFIFO(member.packageOrders.map(normalizePackageOrder));
  }
  if (member.activePackage) {
    return [activePackageToOrder(member.activePackage)];
  }
  return [];
}

/**
 * Returns the lifecycle status of a specific plan order.
 */
export function getPackageOrderStatus(
  order: MemberPackageOrder,
  suspendedDates: string[] = []
): PackageOrderStatus {
  if (order.adminConfirmed === false) return 'pending';
  if (order.isBurned) return 'expired';
  if (order.isActivated && order.firstRedeemedDate) {
    const expiry = getEffectivePackageExpiry(order, suspendedDates);
    if (expiry.isExpired && !order.specialCaseExtension) {
      return 'expired';
    }
  }
  if (order.remainingMeals <= 0) return 'completed';
  if (order.isActivated && order.firstRedeemedDate) return 'active';
  return 'queued';
}

/**
 * Returns true if the specific plan order currently has redeemable confirmed meals.
 */
export function isPackageOrderRedeemable(
  order: MemberPackageOrder,
  suspendedDates: string[] = [],
  allowExpiredOverride = false
): boolean {
  if (order.adminConfirmed === false) return false;
  if (order.isBurned || order.remainingMeals <= 0) return false;
  if (!allowExpiredOverride && order.isActivated && order.firstRedeemedDate && !order.specialCaseExtension) {
    const expiry = getEffectivePackageExpiry(order, suspendedDates);
    if (expiry.isExpired) return false;
  }
  return true;
}

/**
 * Returns all pending (unconfirmed) plan orders on a member account.
 */
export function getPendingPackageOrders(member: MemberAccount | null | undefined): MemberPackageOrder[] {
  return getMemberPackageOrders(member).filter(
    (o) => o.adminConfirmed === false && !o.isBurned && o.remainingMeals > 0
  );
}

/**
 * Returns total confirmed redeemable meals across all separate plan orders.
 */
export function getConfirmedRemainingMeals(
  member: MemberAccount | null | undefined,
  suspendedDates: string[] = []
): number {
  return getMemberPackageOrders(member)
    .filter((o) => isPackageOrderRedeemable(o, suspendedDates))
    .reduce((sum, o) => sum + o.remainingMeals, 0);
}

/**
 * Returns the highest daily redeemable meal limit across all open confirmed plan orders
 * (so upgrading from a 1-person to 2-person plan doesn't cap the customer below their new plan).
 */
export function getMemberMaxDailyRedeemableMeals(
  member: MemberAccount | null | undefined,
  packages: MealPlan[] = [],
  suspendedDates: string[] = []
): number {
  const orders = getMemberPackageOrders(member).filter((o) =>
    isPackageOrderRedeemable(o, suspendedDates)
  );
  if (orders.length > 0) {
    return orders.reduce(
      (max, o) => Math.max(max, getMaxRedeemableMealsPerDay(o.planId, o.planName, packages)),
      2
    );
  }
  if (member?.activePackage) {
    return getMaxRedeemableMealsPerDay(
      member.activePackage.planId,
      member.activePackage.planName,
      packages
    );
  }
  return 2;
}

/**
 * Derives the backward-compatible `activePackage` summary from `packageOrders`.
 *
 * Key rules:
 * - If the member has confirmed redeemable plan order(s), `adminConfirmed` stays `true`
 *   so buying a new unconfirmed plan NEVER blocks them from using their remaining balance on the old plan.
 * - `remainingMeals` equals the sum of confirmed redeemable meals across all open confirmed orders
 *   (or the pending order's meals if no confirmed meals remain).
 * - When a single open confirmed order exists, `totalMeals` matches that order's exact `totalMeals`.
 * - When multiple open confirmed orders exist (e.g. Old 5/20 + New 40/40), `remainingMeals` is 45
 *   and `totalMeals` is the sum of each order's unburned/allocated meals so it stays consistent
 *   while the UI renders each order's exact separate `5/20` and `40/40` breakdown!
 */
export function deriveActivePackageSummary(
  orders: MemberPackageOrder[],
  fallbackActive?: MemberAccount['activePackage'],
  suspendedDates: string[] = []
): MemberAccount['activePackage'] {
  if (!orders || orders.length === 0) {
    return fallbackActive || null;
  }

  const sorted = sortPackageOrdersFIFO(orders.map(normalizePackageOrder));
  const confirmedUsable = sorted.filter((o) => isPackageOrderRedeemable(o, suspendedDates));
  const pendingOrders = sorted.filter(
    (o) => o.adminConfirmed === false && !o.isBurned && o.remainingMeals > 0
  );

  if (confirmedUsable.length > 0) {
    const primaryOrder = confirmedUsable[0]; // Oldest active/queued confirmed plan (FIFO)
    const totalRemaining = confirmedUsable.reduce((sum, o) => sum + o.remainingMeals, 0);
    // Single open order: exact remaining/total (e.g. 5/20 or 40/40).
    // Multiple open orders: sum of remaining on already-activated prior plans + totalMeals on unstarted plans (e.g. 5 + 40 = 45/45 until further redemption)
    const combinedTotal =
      confirmedUsable.length === 1
        ? primaryOrder.totalMeals
        : Math.max(
            totalRemaining,
            confirmedUsable.reduce(
              (sum, o) => sum + (o.isActivated ? o.remainingMeals : o.totalMeals),
              0
            )
          );

    return {
      planId: primaryOrder.planId,
      planName: primaryOrder.planName,
      planNameZh: primaryOrder.planNameZh || primaryOrder.planName,
      totalMeals: combinedTotal,
      remainingMeals: totalRemaining,
      purchasedDate: primaryOrder.purchasedDate,
      expiryDate: primaryOrder.expiryDate,
      price: primaryOrder.price,
      validityDays: primaryOrder.validityDays,
      firstRedeemedDate: primaryOrder.firstRedeemedDate,
      isActivated: primaryOrder.isActivated,
      adminConfirmed: true,
      adminConfirmedAt: primaryOrder.adminConfirmedAt,
      signupOrderNo: primaryOrder.orderNumber,
      deliverySlot: primaryOrder.deliverySlot,
      autoRevivedMeals: primaryOrder.autoRevivedMeals,
      isBurned: false,
      specialCaseExtension: primaryOrder.specialCaseExtension,
      specialCaseAdjustedExpiryDate: primaryOrder.specialCaseAdjustedExpiryDate,
      specialCaseNotes: primaryOrder.specialCaseNotes,
    };
  }

  if (pendingOrders.length > 0) {
    const latestPending = pendingOrders[pendingOrders.length - 1];
    const pendingRemaining = pendingOrders.reduce((sum, o) => sum + o.remainingMeals, 0);
    const pendingTotal = pendingOrders.reduce((sum, o) => sum + o.totalMeals, 0);

    return {
      planId: latestPending.planId,
      planName: latestPending.planName,
      planNameZh: latestPending.planNameZh || latestPending.planName,
      totalMeals: Math.max(pendingRemaining, pendingTotal),
      remainingMeals: pendingRemaining,
      purchasedDate: latestPending.purchasedDate,
      expiryDate: latestPending.expiryDate,
      price: latestPending.price,
      validityDays: latestPending.validityDays,
      firstRedeemedDate: latestPending.firstRedeemedDate,
      isActivated: false,
      adminConfirmed: false,
      adminConfirmedAt: undefined,
      signupOrderNo: latestPending.orderNumber,
      deliverySlot: latestPending.deliverySlot,
      autoRevivedMeals: latestPending.autoRevivedMeals,
      isBurned: false,
      specialCaseExtension: latestPending.specialCaseExtension,
      specialCaseAdjustedExpiryDate: latestPending.specialCaseAdjustedExpiryDate,
      specialCaseNotes: latestPending.specialCaseNotes,
    };
  }

  // All orders are either completed (0 remaining) or expired/burned — reflect the latest order
  const latest = sorted[sorted.length - 1];
  return {
    planId: latest.planId,
    planName: latest.planName,
    planNameZh: latest.planNameZh || latest.planName,
    totalMeals: latest.totalMeals,
    remainingMeals: Math.max(0, latest.remainingMeals),
    purchasedDate: latest.purchasedDate,
    expiryDate: latest.expiryDate,
    price: latest.price,
    validityDays: latest.validityDays,
    firstRedeemedDate: latest.firstRedeemedDate,
    isActivated: latest.isActivated,
    adminConfirmed: latest.adminConfirmed,
    adminConfirmedAt: latest.adminConfirmedAt,
    signupOrderNo: latest.orderNumber,
    deliverySlot: latest.deliverySlot,
    autoRevivedMeals: latest.autoRevivedMeals,
    isBurned: Boolean(latest.isBurned),
    specialCaseExtension: latest.specialCaseExtension,
    specialCaseAdjustedExpiryDate: latest.specialCaseAdjustedExpiryDate,
    specialCaseNotes: latest.specialCaseNotes,
  };
}

/**
 * Appends a new separate plan order onto a member account without merging or overwriting
 * past plan orders, preserving each purchase's own meal balance and effective/expiry dates.
 */
export function addSeparatePackageOrderToMember(
  member: MemberAccount,
  newOrderInput: Omit<MemberPackageOrder, 'id'> & { id?: string },
  suspendedDates: string[] = []
): MemberAccount {
  const existingOrders = getMemberPackageOrders(member);
  const newOrder = normalizePackageOrder({
    ...newOrderInput,
    id:
      newOrderInput.id ||
      `pkg-${(newOrderInput.orderNumber || Date.now()).toString().replace(/[^a-zA-Z0-9_-]/g, '')}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: newOrderInput.createdAt || new Date().toISOString(),
  });

  const nextOrders = sortPackageOrdersFIFO([...existingOrders, newOrder]);
  return {
    ...member,
    packageOrders: nextOrders,
    activePackage: deriveActivePackageSummary(nextOrders, member.activePackage, suspendedDates),
  };
}

/**
 * Deducts `qty` meals across the member's separate plan orders in strict FIFO order
 * (consuming the oldest active/confirmed plan first).
 *
 * When a queued plan order has its VERY FIRST meal deducted, THAT specific plan order's
 * effective date (`effectiveDate` / `firstRedeemedDate`) and expiry date are activated
 * using `deliveryDate` — without altering any other plan order's dates!
 */
export function deductMealsFromPackageOrdersFIFO(
  member: MemberAccount,
  qty: number,
  deliveryDate: string,
  suspendedDates: string[] = [],
  isAdminOverride = false
): {
  success: boolean;
  updatedOrders: MemberPackageOrder[];
  updatedActivePackage: MemberAccount['activePackage'];
  allocations: PackageOrderAllocation[];
  totalRemainingAfter: number;
} {
  const orders = getMemberPackageOrders(member);
  if (qty <= 0 || orders.length === 0) {
    return {
      success: false,
      updatedOrders: orders,
      updatedActivePackage: member.activePackage,
      allocations: [],
      totalRemainingAfter: orders.reduce((s, o) => s + o.remainingMeals, 0),
    };
  }

  const eligibleOrders = orders.filter((o) =>
    isAdminOverride
      ? !o.isBurned && o.remainingMeals > 0
      : isPackageOrderRedeemable(o, suspendedDates, false)
  );
  const totalAvailable = eligibleOrders.reduce((sum, o) => sum + o.remainingMeals, 0);

  if (totalAvailable < qty) {
    return {
      success: false,
      updatedOrders: orders,
      updatedActivePackage: member.activePackage,
      allocations: [],
      totalRemainingAfter: totalAvailable,
    };
  }

  let leftToDeduct = qty;
  const allocations: PackageOrderAllocation[] = [];
  const effectiveStartDate = deliveryDate || getTodayStr();

  const updatedOrders = orders.map((order) => {
    if (leftToDeduct <= 0) return order;
    const canUse = isAdminOverride
      ? !order.isBurned && order.remainingMeals > 0
      : isPackageOrderRedeemable(order, suspendedDates, false);
    if (!canUse) return order;

    const take = Math.min(order.remainingMeals, leftToDeduct);
    leftToDeduct -= take;

    const needsActivation = !order.isActivated || !order.firstRedeemedDate;
    const validityDays = order.validityDays || getPlanValidityDays(order.planId || order.planName);
    const nextFirstDate = needsActivation ? effectiveStartDate : order.firstRedeemedDate!;
    const nextExpiry = needsActivation
      ? calculateMonFriExpiryDate(nextFirstDate, validityDays, suspendedDates)
      : order.expiryDate;
    const nextRemaining = Math.max(0, order.remainingMeals - take);

    allocations.push({
      orderId: order.id,
      orderNumber: order.orderNumber,
      planName: order.planName,
      deducted: take,
      remainingAfter: nextRemaining,
      totalMeals: order.totalMeals,
      justActivated: needsActivation,
      effectiveDate: nextFirstDate,
      expiryDate: nextExpiry,
    });

    return {
      ...order,
      remainingMeals: nextRemaining,
      isActivated: true,
      effectiveDate: nextFirstDate,
      firstRedeemedDate: nextFirstDate,
      validityDays,
      expiryDate: nextExpiry,
    };
  });

  const updatedActivePackage = deriveActivePackageSummary(
    updatedOrders,
    member.activePackage,
    suspendedDates
  );
  const totalRemainingAfter = updatedOrders
    .filter((o) => isPackageOrderRedeemable(o, suspendedDates, isAdminOverride))
    .reduce((sum, o) => sum + o.remainingMeals, 0);

  return {
    success: true,
    updatedOrders,
    updatedActivePackage,
    allocations,
    totalRemainingAfter,
  };
}

/**
 * Restores refunded meal(s) back to the specific plan order they were redeemed from
 * (or to the most recently used open order with headroom).
 */
export function refundMealsToPackageOrders(
  member: MemberAccount,
  refundQty: number,
  preferredOrderId?: string,
  preferredOrderNumber?: string,
  suspendedDates: string[] = []
): {
  updatedOrders: MemberPackageOrder[];
  updatedActivePackage: MemberAccount['activePackage'];
  restoredOrder?: MemberPackageOrder;
} {
  const orders = getMemberPackageOrders(member);
  if (orders.length === 0) {
    const today = getTodayStr();
    const restoredOrder: MemberPackageOrder = {
      id: `pkg-restored-${Date.now()}`,
      planId: 'restored-quota',
      planName: 'Restored Meal Quota',
      planNameZh: '已返还餐券配额',
      totalMeals: refundQty,
      remainingMeals: refundQty,
      purchasedDate: today,
      expiryDate: calculateMonFriExpiryDate(today, 30, suspendedDates),
      validityDays: 30,
      isActivated: false,
      adminConfirmed: true,
      isBurned: false,
    };
    return {
      updatedOrders: [restoredOrder],
      updatedActivePackage: deriveActivePackageSummary([restoredOrder], member.activePackage, suspendedDates),
      restoredOrder,
    };
  }

  let targetIdx = -1;
  if (preferredOrderId || preferredOrderNumber) {
    targetIdx = orders.findIndex(
      (o) =>
        (preferredOrderId && o.id === preferredOrderId) ||
        (preferredOrderNumber && o.orderNumber === preferredOrderNumber)
    );
  }
  // Fallback: pick the newest activated order that has consumed meals (remaining < total)
  if (targetIdx < 0) {
    for (let i = orders.length - 1; i >= 0; i--) {
      if (!orders[i].isBurned && orders[i].remainingMeals < orders[i].totalMeals) {
        targetIdx = i;
        break;
      }
    }
  }
  // Last fallback: oldest non-burned order
  if (targetIdx < 0) {
    targetIdx = orders.findIndex((o) => !o.isBurned);
    if (targetIdx < 0) targetIdx = orders.length - 1;
  }

  let restoredOrder: MemberPackageOrder | undefined;
  const updatedOrders = orders.map((order, idx) => {
    if (idx !== targetIdx) return order;
    const maxCap = order.totalMeals + (member.referralBonusMealsEarned || 0);
    const nextRemaining = Math.min(maxCap, order.remainingMeals + refundQty);
    restoredOrder = {
      ...order,
      remainingMeals: nextRemaining,
      totalMeals: Math.max(order.totalMeals, nextRemaining),
    };
    return restoredOrder;
  });

  return {
    updatedOrders,
    updatedActivePackage: deriveActivePackageSummary(updatedOrders, member.activePackage, suspendedDates),
    restoredOrder,
  };
}

/**
 * Confirms a specific pending plan order without disturbing any other existing plan orders.
 */
export function confirmSpecificPackageOrder(
  member: MemberAccount,
  matchOrderIdOrNumber: string | undefined,
  overridePlan?: MealPlan,
  suspendedDates: string[] = []
): MemberAccount {
  const existingOrders = getMemberPackageOrders(member);
  const nowIso = new Date().toISOString();

  // Find target pending order by orderNumber / id, or the latest unconfirmed order
  let targetIdx = existingOrders.findIndex(
    (o) =>
      o.adminConfirmed === false &&
      matchOrderIdOrNumber &&
      (o.id === matchOrderIdOrNumber || o.orderNumber === matchOrderIdOrNumber)
  );
  if (targetIdx < 0) {
    for (let i = existingOrders.length - 1; i >= 0; i--) {
      if (existingOrders[i].adminConfirmed === false) {
        targetIdx = i;
        break;
      }
    }
  }

  let nextOrders: MemberPackageOrder[];
  if (targetIdx >= 0) {
    nextOrders = existingOrders.map((o, idx) => {
      if (idx !== targetIdx) return o;
      if (overridePlan) {
        const planMeals = Number(overridePlan.mealsTotal || 20);
        const planValidity = Number(overridePlan.validityDays || getPlanValidityDays(overridePlan));
        return normalizePackageOrder({
          ...o,
          planId: overridePlan.id,
          planName: overridePlan.title,
          planNameZh: overridePlan.titleZh || overridePlan.title,
          totalMeals: planMeals,
          remainingMeals: planMeals,
          validityDays: planValidity,
          price: Number(overridePlan.totalPrice || o.price || 398),
          adminConfirmed: true,
          adminConfirmedAt: nowIso,
          isBurned: false,
        });
      }
      return normalizePackageOrder({
        ...o,
        adminConfirmed: true,
        adminConfirmedAt: nowIso,
      });
    });
  } else if (overridePlan) {
    const planMeals = Number(overridePlan.mealsTotal || 20);
    const planValidity = Number(overridePlan.validityDays || getPlanValidityDays(overridePlan));
    const newOrder: MemberPackageOrder = {
      id: `pkg-${(matchOrderIdOrNumber || Date.now()).toString().replace(/[^a-zA-Z0-9_-]/g, '')}`,
      orderNumber: matchOrderIdOrNumber,
      planId: overridePlan.id,
      planName: overridePlan.title,
      planNameZh: overridePlan.titleZh || overridePlan.title,
      totalMeals: planMeals,
      remainingMeals: planMeals,
      purchasedDate: getTodayStr(),
      expiryDate: '',
      validityDays: planValidity,
      isActivated: false,
      adminConfirmed: true,
      adminConfirmedAt: nowIso,
      deliverySlot: 'Lunch (10:00 AM – 2:00 PM)',
      price: Number(overridePlan.totalPrice || 398),
      isBurned: false,
      createdAt: nowIso,
    };
    nextOrders = sortPackageOrdersFIFO([...existingOrders, newOrder]);
  } else {
    nextOrders = existingOrders;
  }

  return {
    ...member,
    updatedAt: nowIso,
    packageOrders: nextOrders,
    activePackage: deriveActivePackageSummary(nextOrders, member.activePackage, suspendedDates),
  };
}

/**
 * Adjusts meal credits (+delta / -delta) on the member's currently active FIFO plan order
 * (or newest open order) and keeps activePackage synchronized.
 */
export function adjustMemberPackageOrderCredits(
  member: MemberAccount,
  deltaMeals: number,
  suspendedDates: string[] = []
): MemberAccount {
  const orders = getMemberPackageOrders(member);
  if (orders.length === 0) return member;

  // Pick oldest open confirmed order (the one currently being consumed), or fallback to latest order
  let targetIdx = orders.findIndex((o) => isPackageOrderRedeemable(o, suspendedDates));
  if (targetIdx < 0) targetIdx = orders.length - 1;

  const updatedOrders = orders.map((o, idx) => {
    if (idx !== targetIdx) return o;
    const nextRemaining = Math.max(0, o.remainingMeals + deltaMeals);
    const nextTotal = deltaMeals > 0 ? Math.max(o.totalMeals, nextRemaining) : o.totalMeals;
    return {
      ...o,
      totalMeals: nextTotal,
      remainingMeals: nextRemaining,
    };
  });

  return {
    ...member,
    updatedAt: new Date().toISOString(),
    packageOrders: updatedOrders,
    activePackage: deriveActivePackageSummary(updatedOrders, member.activePackage, suspendedDates),
  };
}

/**
 * Evaluates expiration independently for EACH separate plan order in a member's account.
 * If an older plan expires, ONLY that specific plan burns — newer queued plans remain untouched!
 */
export function evaluateSeparatePackageOrdersExpiration(
  member: MemberAccount,
  suspendedDates: string[] = []
): {
  updatedMember: MemberAccount;
  didBurn: boolean;
  burnedMealsCount: number;
} {
  const orders = getMemberPackageOrders(member);
  if (orders.length === 0) {
    return { updatedMember: member, didBurn: false, burnedMealsCount: 0 };
  }

  const today = getTodayStr();
  let didBurn = false;
  let burnedMealsCount = 0;
  let latestBurned: MemberAccount['lastExpiredPackage'] = member.lastExpiredPackage;
  const newBurnHistory: MemberAccount['creditsHistory'] = [];

  const updatedOrders = orders.map((order) => {
    if (!order.isActivated || !order.firstRedeemedDate || order.isBurned || order.remainingMeals <= 0) {
      return order;
    }
    const effectiveInfo = getEffectivePackageExpiry(order, suspendedDates);
    if (effectiveInfo.isExpired && !order.specialCaseExtension) {
      didBurn = true;
      const burnedCount = order.remainingMeals;
      burnedMealsCount += burnedCount;
      const expiryStr = effectiveInfo.effectiveExpiryDate || order.expiryDate;

      latestBurned = {
        planId: order.planId,
        planName: order.planName,
        planNameZh: order.planNameZh,
        unredeemedMeals: burnedCount,
        expiredAt: expiryStr,
        purchasedDate: order.purchasedDate,
        firstRedeemedDate: order.firstRedeemedDate,
        validityDays: order.validityDays,
        isRevived: false,
      };

      newBurnHistory.push({
        id: `cr-burn-${Date.now()}-${order.id.slice(-4)}`,
        date: today,
        type: 'burn',
        amount: -burnedCount,
        note: `🔥 Plan order ${order.orderNumber ? `#${order.orderNumber} ` : ''}(${order.planName}) expired on ${expiryStr}. ${burnedCount} unredeemed meal(s) burned. (Eligible for auto-revive on subscribing to the same plan)`,
      });

      return {
        ...order,
        remainingMeals: 0,
        isBurned: true,
        expiryDate: expiryStr,
      };
    }
    return order;
  });

  if (!didBurn) {
    return { updatedMember: member, didBurn: false, burnedMealsCount: 0 };
  }

  const updatedMember: MemberAccount = {
    ...member,
    lastExpiredPackage: latestBurned,
    packageOrders: updatedOrders,
    activePackage: deriveActivePackageSummary(updatedOrders, member.activePackage, suspendedDates),
    creditsHistory: [...newBurnHistory, ...(member.creditsHistory || [])],
  };

  return { updatedMember, didBurn: true, burnedMealsCount };
}
