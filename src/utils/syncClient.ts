import {
  SiteSettings,
  MealPlan,
  MealItem,
  MemberAccount,
  MemberPackageOrder,
  MealRedemption,
  MealDeletionRefundRecord,
  CartItem,
} from '../types';
import { MEAL_ITEMS } from '../data/menuData';
import {
  normalizeMalaysianPhone,
  getMalaysianPhoneLookupVariants,
} from './malaysiaPhone';
import {
  deriveActivePackageSummary,
  normalizePackageOrder,
  sortPackageOrdersFIFO,
} from './packageOrders';
import {
  fetchSupabaseSyncKey,
  upsertSupabaseSyncKey,
  subscribeSupabaseSyncKey,
  isSupabaseConfigured,
  AppSyncDataRow,
} from './supabaseClient';
import {
  fetchFirebaseSyncKey,
  getCachedFirebaseSyncKey,
  upsertFirebaseSyncKey,
  subscribeFirebaseSyncKey,
  FIREBASE_QR_SYNC_KEY,
} from './firebaseClient';

export const GLOBAL_STORE_SYNC_KEY = 'chillhealthy_global_store';

export interface MemberKeySyncPayload {
  syncKey: string;
  member?: MemberAccount;
  cart?: CartItem[];
  redemptions?: MealRedemption[];
  updatedAt: string;
}

export interface SyncStorePayload {
  siteSettings?: SiteSettings;
  packages?: MealPlan[];
  menuItems?: MealItem[];
  members?: MemberAccount[];
  upsertMember?: MemberAccount;
  deletedMemberId?: string;
  deletedMemberIds?: string[];
  replaceMembers?: boolean;
  redemptions?: MealRedemption[];
  upsertRedemption?: MealRedemption;
  deletedRedemptionId?: string;
  deletedRedemptionIds?: string[];
  refundRecords?: MealDeletionRefundRecord[];
  adminCredentials?: { username: string; password: string };
  clearPaymentQr?: boolean;
  forceBroadcast?: boolean;
  updatedAt?: string;
  hasCustomUpdates?: boolean;
}

export const SYNC_CLIENT_ID = `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let broadcastChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    broadcastChannel = new BroadcastChannel('chillhealthy_sync_channel');
  }
} catch {
  broadcastChannel = null;
}

/**
 * Normalizes any phone number, member ID, or booking key into a canonical `sync_key` for Supabase `app_sync_data`.
 */
export function buildMemberSyncKey(rawPhoneOrId: string | number | null | undefined): string {
  const clean = String(rawPhoneOrId ?? '').trim();
  if (!clean) return '';
  const norm = normalizeMalaysianPhone(clean);
  if (norm && norm.length >= 9) {
    return norm;
  }
  return clean.toLowerCase();
}

/**
 * Checks whether a payment QR URL is a valid displayable image (Data URL or HTTP/local image path)
 * and NOT a placeholder or internal Firestore sentinel like '__FIREBASE_QR_DOC__'.
 */
export function isValidCustomQrUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (
    !trimmed ||
    trimmed === '/duitnow-qr-chillhealthy.svg' ||
    trimmed === '__FIREBASE_QR_DOC__' ||
    trimmed === 'null' ||
    trimmed === 'undefined'
  ) {
    return false;
  }
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/')
  );
}

/**
 * Automatically arranges Out-of-Stock menu items to appear LAST while strictly preserving
 * the custom relative sequence order of In-Stock items and Out-of-Stock items configured in Back Office.
 */
export function sortMenuItemsOutOfStockLast(
  items: MealItem[],
  outOfStockIds?: string[]
): MealItem[] {
  if (!Array.isArray(items) || items.length === 0) return items || [];
  const outSet = new Set(Array.isArray(outOfStockIds) ? outOfStockIds : []);
  const inStock: MealItem[] = [];
  const outOfStock: MealItem[] = [];

  for (const item of items) {
    if (!item) continue;
    const isOut =
      outOfStockIds !== undefined
        ? Boolean(item.isOutOfStock) || outSet.has(item.id)
        : Boolean(item.isOutOfStock);
    const normalizedItem: MealItem = {
      ...item,
      isOutOfStock: isOut,
    };
    if (isOut) {
      outOfStock.push(normalizedItem);
    } else {
      inStock.push(normalizedItem);
    }
  }

  return [...inStock, ...outOfStock];
}

/**
 * Ensures a MemberAccount's phone, memberNumber, and id (if phone-based) are stored strictly as canonical strings starting with '0'.
 */
export function normalizeMemberPhoneFields(member: MemberAccount): MemberAccount {
  const normPhone = normalizeMalaysianPhone(
    member.phone || member.memberNumber || member.id || ''
  );
  if (!normPhone || normPhone.length < 9) {
    return {
      ...member,
      phone: String(member.phone ?? ''),
      memberNumber: String(member.memberNumber ?? member.phone ?? ''),
    };
  }
  return {
    ...member,
    id:
      !member.id || normalizeMalaysianPhone(member.id) === normPhone
        ? normPhone
        : String(member.id),
    phone: normPhone,
    memberNumber: normPhone,
  };
}

/**
 * Returns a canonical key for deduplicating & merging MemberAccount records across devices.
 * Prioritizes normalized Malaysian handphone number so accounts created with 012-xxx, +6012xxx, or 012xxx unify cleanly.
 */
export function getMemberCanonicalKey(member: Partial<MemberAccount> | null | undefined): string {
  if (!member) return '';
  const normPhone = normalizeMalaysianPhone(member.phone || member.memberNumber || member.id || '');
  if (normPhone && normPhone.length >= 9) {
    return normPhone;
  }
  const rawDigits = String(member.phone || member.memberNumber || '').replace(/\D/g, '');
  if (rawDigits.length >= 8) {
    return rawDigits;
  }
  return String(member.id || member.email || '').trim().toLowerCase();
}

/**
 * Detects the legacy deleted demo accounts (Agnes Lim, Marcus Tan, uuu) that may still be cached in browser localStorage.
 * If a real customer later registers a fresh account (which stamps `registeredAt`), it will NOT be treated as legacy seed data.
 */
export function isLegacyDeletedSeedAccount(
  member: Partial<MemberAccount> | null | undefined
): boolean {
  if (!member) return true;

  const nameLower = (member.name || '').trim().toLowerCase();
  const emailLower = (member.email || '').trim().toLowerCase();
  const idLower = (member.id || '').trim().toLowerCase();
  const refUpper = (member.referralCode || '').trim().toUpperCase();
  const orderNo = member.activePackage?.signupOrderNo || '';

  if (
    idLower === 'mem-uuu-8587' ||
    nameLower === 'uuu' ||
    refUpper === 'CHILL-UUU8587' ||
    orderNo === 'CH-261007-6834' ||
    emailLower === 'marcus@fitkl.com' ||
    emailLower === 'member@chill-healthy.com' ||
    member.activePackage?.purchasedDate === '2026-09-01' ||
    member.activePackage?.purchasedDate === '2026-09-02'
  ) {
    return true;
  }

  if (member.registeredAt) {
    const regMs = new Date(member.registeredAt).getTime();
    if (!Number.isNaN(regMs) && regMs >= new Date('2026-10-19T06:50:00.000Z').getTime()) {
      return false;
    }
  }

  if (
    refUpper === 'CHILL-MARCUS4556' ||
    refUpper === 'CHILL-AGNES9919' ||
    member.id === '0123344556' ||
    (member.id === '0126189919' && !member.registeredAt)
  ) {
    return true;
  }

  return false;
}

/**
 * Detects legacy deleted demo redemptions (red-101, red-102, red-103, CH-261007-6834)
 */
export function isLegacyDeletedRedemption(
  redemption: Partial<MealRedemption> | null | undefined
): boolean {
  if (!redemption) return true;
  const id = (redemption.id || '').trim();
  const orderNo = (redemption.orderNumber || '').trim();
  const memberIdLower = (redemption.memberId || '').trim().toLowerCase();
  const memberNameLower = (redemption.memberName || '').trim().toLowerCase();

  if (
    id === 'red-101' ||
    id === 'red-102' ||
    id === 'red-103' ||
    id === 'CH-261007-6834' ||
    id === 'sub-0125698587' ||
    orderNo === 'CH-261007-6834' ||
    memberIdLower === 'mem-uuu-8587' ||
    memberNameLower === 'uuu'
  ) {
    return true;
  }

  return false;
}

/**
 * Reconciles and restores any customer MealRedemption or Package Subscription orders recorded in
 * a member's `creditsHistory` or `activePackage` that are missing from the `redemptions` list
 * (and were not explicitly deleted by Admin in `deletedRedemptionIds`).
 */
export function reconcileRedemptionsFromMembers(
  members: MemberAccount[],
  redemptions: MealRedemption[],
  deletedRedemptionIds?: string[],
  menuItems?: MealItem[]
): MealRedemption[] {
  const delRedSet = new Set<string>(
    (deletedRedemptionIds || []).map((id) => (id || '').trim()).filter(Boolean)
  );
  const result = [...(redemptions || [])];
  const existingIds = new Set<string>();
  for (const r of result) {
    if (!r) continue;
    if (r.id) existingIds.add(r.id.trim());
    if (r.orderNumber) existingIds.add(r.orderNumber.trim());
  }

  const catalog = Array.isArray(menuItems) && menuItems.length > 0 ? menuItems : MEAL_ITEMS;

  for (const m of members || []) {
    if (!m || isLegacyDeletedSeedAccount(m)) continue;
    const mPhoneNorm = normalizeMalaysianPhone(m.phone || m.memberNumber || m.id || '');
    const mId = m.id || mPhoneNorm || m.phone;

    // 1. Ensure activePackage signupOrderNo exists in redemptions if not deleted
    if (m.activePackage && m.activePackage.signupOrderNo) {
      const pkgOrderNo = m.activePackage.signupOrderNo.trim();
      if (pkgOrderNo && !delRedSet.has(pkgOrderNo) && !existingIds.has(pkgOrderNo)) {
        result.push({
          id: pkgOrderNo,
          orderNumber: pkgOrderNo,
          orderType: 'Package Subscription',
          memberId: mId,
          memberName: m.name,
          memberPhone: m.phone || mPhoneNorm,
          deliveryDate: `${m.activePackage.totalMeals || 20}-Day Plan`,
          deliverySlot: m.activePackage.deliverySlot || 'Lunch (10:00 AM – 2:00 PM)',
          deliveryAddress: m.address || '',
          area: m.area || '',
          postalCode: m.postalCode || '',
          mealId: m.activePackage.planId || 'plan-package',
          mealName: m.activePackage.planName || 'Meal Package',
          mealNameZh: m.activePackage.planNameZh || m.activePackage.planName || '营养套餐',
          mealImage:
            'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
          quantity: 1,
          totalAmount: m.activePackage.price || 0,
          paymentMethod: 'DuitNow QR',
          itemsSummary: m.activePackage.planName,
          status: m.activePackage.adminConfirmed ? 'Confirmed' : 'Pending',
          dietaryNotes: '',
          createdAt: m.activePackage.adminConfirmedAt || m.registeredAt || new Date().toISOString(),
          recipeStandard: 'Standard Chef Recipe',
          autoReplySent: false,
          adminConfirmed: Boolean(m.activePackage.adminConfirmed),
        });
        existingIds.add(pkgOrderNo);
      }
    }

    // 2. Ensure every meal redemption in m.creditsHistory exists in redemptions if not deleted
    const memberExistingMealReds = result.filter((r) => {
      if (!r || r.orderType === 'Package Subscription') return false;
      const rPhoneNorm = normalizeMalaysianPhone(r.memberPhone || r.memberId || '');
      return (
        r.memberId === m.id ||
        (mPhoneNorm && rPhoneNorm && mPhoneNorm === rPhoneNorm)
      );
    });
    const claimedExistingRedIds = new Set<string>();

    // Count how many refund credits exist for this member so refunded redemptions are not recreated
    const refundedNotes = (m.creditsHistory || [])
      .filter((c) => c && c.type === 'refund')
      .map((c) => (c.note || '').toLowerCase());

    const redeemCredits = (m.creditsHistory || [])
      .filter((c) => c && c.type === 'redeem' && c.note)
      .slice()
      .reverse(); // chronological order

    for (const cr of redeemCredits) {
      const noteStr = cr.note || '';
      const match = noteStr.match(/^Redeemed\s+(\d+)x\s+(.+?)\s+for\s+(\d{4}-\d{2}-\d{2})/i);
      if (!match) continue;

      const qty = Number(match[1]) || 1;
      const rawMealName = match[2].trim();
      const deliveryDate = match[3].trim();

      const explicitOrderMatch = noteStr.match(/\[#(CH-[A-Z0-9-]+)\]/i);
      const dateCompact = (cr.date || '2026-12-09').replace(/-/g, '').slice(2);
      const idDigits = (cr.id || '').replace(/\D/g, '');
      const suffix4 = idDigits.length >= 4 ? idDigits.slice(-4) : '1001';
      const derivedOrderNo = explicitOrderMatch
        ? explicitOrderMatch[1]
        : `CH-${dateCompact}-${suffix4}`;

      if (delRedSet.has(derivedOrderNo) || (cr.id && delRedSet.has(cr.id))) {
        continue;
      }

      // Skip if this specific order number was refunded in creditsHistory
      if (refundedNotes.some((rn) => rn.includes(derivedOrderNo.toLowerCase()))) {
        continue;
      }

      if (existingIds.has(derivedOrderNo)) {
        claimedExistingRedIds.add(derivedOrderNo);
        continue;
      }

      // Check if an unclaimed existing redemption matches this member + deliveryDate + mealName (or same creation timestamp)
      const tsNum = Number(idDigits);
      const matchingExisting = memberExistingMealReds.find((r) => {
        if (!r.id || claimedExistingRedIds.has(r.id)) return false;
        const rCreatedMs = r.createdAt ? new Date(r.createdAt).getTime() : 0;
        if (tsNum > 1700000000000 && rCreatedMs > 1700000000000 && Math.abs(rCreatedMs - tsNum) < 2500) {
          return true;
        }
        return (
          r.deliveryDate === deliveryDate &&
          (r.mealName || '').trim().toLowerCase() === rawMealName.toLowerCase() &&
          (r.quantity || 1) === qty
        );
      });

      if (matchingExisting && matchingExisting.id) {
        claimedExistingRedIds.add(matchingExisting.id);
        continue;
      }

      // Reconstruct the missing MealRedemption order for Back Office Kitchen Orders & Customer Delivery Log
      const matchedMeal = catalog.find(
        (item) =>
          item.name.trim().toLowerCase() === rawMealName.toLowerCase() ||
          item.nameZh.trim() === rawMealName
      );
      const createdIso =
        tsNum > 1700000000000 && tsNum < 2500000000000
          ? new Date(tsNum).toISOString()
          : m.updatedAt || m.registeredAt || new Date().toISOString();

      const restoredRedemption: MealRedemption = {
        id: derivedOrderNo,
        orderNumber: derivedOrderNo,
        orderType: 'Meal Plan Redemption',
        memberId: mId,
        memberName: m.name,
        memberPhone: m.phone || mPhoneNorm,
        deliveryDate,
        deliverySlot: m.activePackage?.deliverySlot || 'Lunch (10:00 AM – 2:00 PM)',
        deliveryAddress: m.address || '',
        area: m.area || '',
        postalCode: m.postalCode || '',
        mealId: matchedMeal?.id || 'prod-1',
        mealName: matchedMeal?.name || rawMealName,
        mealNameZh: matchedMeal?.nameZh || rawMealName,
        mealImage:
          matchedMeal?.image ||
          'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
        quantity: qty,
        status: 'Pending',
        dietaryNotes: '',
        createdAt: createdIso,
        recipeStandard: 'Standard Chef Recipe',
        autoReplySent: false,
      };

      result.push(restoredRedemption);
      existingIds.add(derivedOrderNo);
      memberExistingMealReds.push(restoredRedemption);
      claimedExistingRedIds.add(derivedOrderNo);
    }
  }

  // Deduplicate if both an original order number and a fallback suffix-4 reconstructed order share the exact same createdAt timestamp
  const bySignature = new Map<string, MealRedemption>();
  for (const r of result) {
    if (!r) continue;
    if (r.orderType === 'Package Subscription' || !r.createdAt) {
      bySignature.set(r.id || Math.random().toString(), r);
      continue;
    }
    const createdMs = new Date(r.createdAt).getTime();
    const mPhone = normalizeMalaysianPhone(r.memberPhone || r.memberId || '') || r.memberId;
    const sig = `${mPhone}|${r.deliveryDate}|${(r.mealName || '').trim().toLowerCase()}|${createdMs}`;
    const existing = bySignature.get(sig);
    if (!existing) {
      bySignature.set(sig, r);
    } else {
      const suffix4 = String(createdMs).slice(-4);
      const isRDerived = (r.id || '').endsWith(`-${suffix4}`);
      const isExistingDerived = (existing.id || '').endsWith(`-${suffix4}`);
      if (isExistingDerived && !isRDerived) {
        bySignature.set(sig, r);
      }
    }
  }

  // Sort redemptions newest first by createdAt
  return Array.from(bySignature.values()).sort((a, b) => {
    const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tB - tA;
  });
}

/**
 * Filters out deleted redemptions and legacy demo redemptions (Agnes Lim, Marcus Tan, uuu)
 */
export function filterOutDeletedRedemptions(
  redemptions: MealRedemption[],
  deletedRedemptionIds?: string[],
  deletedMemberIds?: string[]
): MealRedemption[] {
  const delRedSet = new Set<string>(
    (deletedRedemptionIds || []).map((id) => (id || '').trim()).filter(Boolean)
  );
  const delMemSet = new Set<string>();
  for (const mId of deletedMemberIds || []) {
    if (!mId) continue;
    delMemSet.add(mId.trim().toLowerCase());
    const norm = normalizeMalaysianPhone(mId);
    if (norm) delMemSet.add(norm);
  }

  return (redemptions || []).filter((r) => {
    if (!r) return false;
    if (isLegacyDeletedRedemption(r)) return false;
    if (r.id && delRedSet.has(r.id.trim())) return false;
    if (r.orderNumber && delRedSet.has(r.orderNumber.trim())) return false;

    const rMemId = (r.memberId || '').trim().toLowerCase();
    const rPhoneNorm = normalizeMalaysianPhone(r.memberPhone || '');
    if (delMemSet.has(rMemId) || (rPhoneNorm && delMemSet.has(rPhoneNorm))) {
      return false;
    }
    return true;
  });
}

/**
 * Filters out deleted members and legacy seed accounts (Marcus Tan, Agnes Lim, uuu).
 */
export function filterOutDeletedMembers(
  members: MemberAccount[],
  deletedIds?: string[]
): MemberAccount[] {
  const deletedSet = new Set<string>();
  for (const id of deletedIds || []) {
    if (!id) continue;
    deletedSet.add(id.trim().toLowerCase());
    const norm = normalizeMalaysianPhone(id);
    if (norm) deletedSet.add(norm);
  }

  return (members || []).filter((m) => {
    if (!m) return false;
    if (isLegacyDeletedSeedAccount(m)) return false;
    const key = getMemberCanonicalKey(m);
    const idLower = (m.id || '').trim().toLowerCase();
    const phoneNorm = normalizeMalaysianPhone(m.phone || '');
    if (deletedSet.has(idLower) || (key && deletedSet.has(key)) || (phoneNorm && deletedSet.has(phoneNorm))) {
      return false;
    }
    return true;
  });
}

/**
 * Checks whether a MemberAccount matches a login identifier (Malaysian phone in any format, memberNumber, id, or email).
 */
export function doesMemberMatchLoginInput(member: MemberAccount, rawInput: string): boolean {
  if (!member || !rawInput) return false;
  if (isLegacyDeletedSeedAccount(member)) return false;

  const cleanInput = rawInput.trim();
  if (!cleanInput) return false;

  // 1. Check email match
  const mEmail = (member.email || '').toLowerCase().trim();
  if (mEmail && cleanInput.toLowerCase() === mEmail) {
    return true;
  }

  // 2. Check exact ID or Member Number string match
  if (
    (member.id && member.id.toLowerCase() === cleanInput.toLowerCase()) ||
    (member.memberNumber && member.memberNumber.toLowerCase() === cleanInput.toLowerCase())
  ) {
    return true;
  }

  // 3. Check normalized Malaysian phone match (handles +6012..., 6012..., 012-..., 12...)
  const inputNorm = normalizeMalaysianPhone(cleanInput);
  const memberPhoneNorm = normalizeMalaysianPhone(member.phone || '');
  const memberNumNorm = normalizeMalaysianPhone(member.memberNumber || '');
  const memberIdNorm = normalizeMalaysianPhone(member.id || '');

  if (inputNorm.length >= 9) {
    if (
      inputNorm === memberPhoneNorm ||
      inputNorm === memberNumNorm ||
      inputNorm === memberIdNorm
    ) {
      return true;
    }
  }

  // 4. Fallback: compare last 8 digits of phone number for flexible formatting across devices worldwide
  const inputDigits = cleanInput.replace(/\D/g, '');
  const mPhoneDigits = (member.phone || '').replace(/\D/g, '');
  const mNumDigits = (member.memberNumber || '').replace(/\D/g, '');

  if (inputDigits.length >= 8) {
    const inputTail = inputDigits.slice(-8);
    if (
      (mPhoneDigits.length >= 8 && mPhoneDigits.slice(-8) === inputTail) ||
      (mNumDigits.length >= 8 && mNumDigits.slice(-8) === inputTail)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Merges two MemberAccount objects representing the same customer, preserving active packages,
 * credit history, official receipts, addresses, and custom passwords.
 */
/**
 * Merges two MemberAccount objects representing the same customer, comparing `updatedAt` timestamps
 * so newer changes always win while preserving active packages, credit history, official receipts,
 * addresses, and custom passwords.
 */
export function mergeSingleMember(existing: MemberAccount, incoming: MemberAccount): MemberAccount {
  const existingTime = existing.updatedAt
    ? new Date(existing.updatedAt).getTime()
    : existing.registeredAt
    ? new Date(existing.registeredAt).getTime()
    : 0;
  const incomingTime = incoming.updatedAt
    ? new Date(incoming.updatedAt).getTime()
    : incoming.registeredAt
    ? new Date(incoming.registeredAt).getTime()
    : 0;

  const existingCreditsCount = Array.isArray(existing.creditsHistory)
    ? existing.creditsHistory.length
    : 0;
  const incomingCreditsCount = Array.isArray(incoming.creditsHistory)
    ? incoming.creditsHistory.length
    : 0;

  const isIncomingNewerOrEqual =
    Number.isNaN(existingTime) ||
    (!Number.isNaN(incomingTime) &&
      (incomingTime > existingTime ||
        (incomingTime === existingTime && incomingCreditsCount >= existingCreditsCount)));
  const primary = isIncomingNewerOrEqual ? incoming : existing;
  const secondary = isIncomingNewerOrEqual ? existing : incoming;

  const mergedCreditsMap = new Map<string, MemberAccount['creditsHistory'][0]>();
  for (const c of [...(secondary.creditsHistory || []), ...(primary.creditsHistory || [])]) {
    if (c && c.id) {
      mergedCreditsMap.set(c.id, c);
    }
  }
  const mergedCreditsList = Array.from(mergedCreditsMap.values());

  const mergedReceiptsMap = new Map<string, NonNullable<MemberAccount['officialReceipts']>[0]>();
  for (const r of [...(secondary.officialReceipts || []), ...(primary.officialReceipts || [])]) {
    if (r && (r.id || r.receiptNumber)) {
      mergedReceiptsMap.set(r.id || r.receiptNumber, r);
    }
  }

  let resolvedActivePackage =
    primary.activePackage !== undefined && primary.activePackage !== null
      ? primary.activePackage
      : secondary.activePackage || null;

  const hasSeparatePackageOrders =
    (Array.isArray(primary.packageOrders) && primary.packageOrders.length > 0) ||
    (Array.isArray(secondary.packageOrders) && secondary.packageOrders.length > 0);

  let mergedPackageOrders: MemberPackageOrder[] | undefined;

  if (hasSeparatePackageOrders) {
    const orderMap = new Map<string, MemberPackageOrder>();
    const findKey = (o: MemberPackageOrder): string => {
      if (o.id) return o.id;
      if (o.orderNumber) return `ord-${o.orderNumber}`;
      return `${o.planId}-${o.purchasedDate}-${o.totalMeals}`;
    };

    for (const sRaw of secondary.packageOrders || []) {
      if (!sRaw) continue;
      const s = normalizePackageOrder(sRaw);
      orderMap.set(findKey(s), s);
    }

    for (const pRaw of primary.packageOrders || []) {
      if (!pRaw) continue;
      const p = normalizePackageOrder(pRaw);
      const key = findKey(p);
      const existingMatch =
        orderMap.get(key) ||
        (p.orderNumber
          ? Array.from(orderMap.values()).find((v) => v.orderNumber && v.orderNumber === p.orderNumber)
          : undefined);

      if (existingMatch) {
        const matchKey = findKey(existingMatch);
        orderMap.delete(matchKey);
        const mergedOrder = normalizePackageOrder({
          ...existingMatch,
          ...p,
          adminConfirmed: Boolean(p.adminConfirmed || existingMatch.adminConfirmed),
          adminConfirmedAt: p.adminConfirmedAt || existingMatch.adminConfirmedAt,
          isActivated: Boolean(p.isActivated || existingMatch.isActivated),
          firstRedeemedDate: p.firstRedeemedDate || existingMatch.firstRedeemedDate,
          effectiveDate: p.effectiveDate || p.firstRedeemedDate || existingMatch.effectiveDate || existingMatch.firstRedeemedDate,
          basePrice: p.basePrice ?? existingMatch.basePrice,
          isUpsized: p.isUpsized !== undefined ? p.isUpsized : existingMatch.isUpsized,
          upsizePrice: p.upsizePrice !== undefined ? p.upsizePrice : existingMatch.upsizePrice,
          price: p.price ?? existingMatch.price,
        });
        orderMap.set(key, mergedOrder);
      } else {
        orderMap.set(key, p);
      }
    }

    mergedPackageOrders = sortPackageOrdersFIFO(Array.from(orderMap.values()));
    resolvedActivePackage = deriveActivePackageSummary(mergedPackageOrders, resolvedActivePackage);
  } else {
    const getCreditEntryTimestamp = (c: MemberAccount['creditsHistory'][0]): number => {
      if (!c) return 0;
      const idMatch = String(c.id || '').match(/(\d{13})/);
      if (idMatch) {
        return Number(idMatch[1]);
      }
      if (c.date) {
        const t = new Date(c.date).getTime();
        if (!Number.isNaN(t)) return t;
      }
      return 0;
    };

    let latestPurchaseTs = 0;
    for (const c of mergedCreditsList) {
      if (c && c.type === 'purchase') {
        const ts = getCreditEntryTimestamp(c);
        if (ts > latestPurchaseTs) {
          latestPurchaseTs = ts;
        }
      }
    }

    const creditsSinceLatestPurchase =
      latestPurchaseTs > 0
        ? mergedCreditsList.filter((c) => c && getCreditEntryTimestamp(c) > latestPurchaseTs)
        : mergedCreditsList;

    const redeemedSincePurchase = creditsSinceLatestPurchase
      .filter((c) => c && c.type === 'redeem')
      .reduce((sum, c) => sum + Math.abs(c.amount || 1), 0);
    const refundedSincePurchase = creditsSinceLatestPurchase
      .filter((c) => c && (c.type === 'refund' || c.type === 'bonus' || c.type === 'revive'))
      .reduce((sum, c) => sum + Math.abs(c.amount || 0), 0);

    if (existing.activePackage && incoming.activePackage && primary.activePackage && secondary.activePackage) {
      const isSameOrder =
        ((existing.activePackage.signupOrderNo &&
          existing.activePackage.signupOrderNo === incoming.activePackage.signupOrderNo) ||
          (existing.activePackage.planId === incoming.activePackage.planId &&
            existing.activePackage.purchasedDate === incoming.activePackage.purchasedDate)) &&
        existing.activePackage.totalMeals === incoming.activePackage.totalMeals;

      if (isSameOrder) {
        const baseTotal = Math.max(
          primary.activePackage.totalMeals || 0,
          secondary.activePackage.totalMeals || 0,
          primary.activePackage.remainingMeals || 0
        );
        const expectedMaxRemaining = Math.max(
          0,
          baseTotal + refundedSincePurchase - redeemedSincePurchase
        );
        const candidateRemaining =
          redeemedSincePurchase > 0
            ? Math.min(primary.activePackage.remainingMeals, expectedMaxRemaining)
            : primary.activePackage.remainingMeals;

        resolvedActivePackage = {
          ...secondary.activePackage,
          ...primary.activePackage,
          totalMeals: Math.max(baseTotal, candidateRemaining),
          remainingMeals: candidateRemaining,
          isActivated: Boolean(
            primary.activePackage.isActivated ||
              secondary.activePackage.isActivated ||
              redeemedSincePurchase > 0
          ),
          firstRedeemedDate:
            primary.activePackage.firstRedeemedDate || secondary.activePackage.firstRedeemedDate,
          adminConfirmed: Boolean(
            existing.activePackage.adminConfirmed || incoming.activePackage.adminConfirmed
          ),
          adminConfirmedAt:
            primary.activePackage.adminConfirmedAt || secondary.activePackage.adminConfirmedAt,
        };
      }
    } else if (resolvedActivePackage) {
      const safeTotal = Math.max(
        resolvedActivePackage.totalMeals || 0,
        resolvedActivePackage.remainingMeals || 0
      );
      const expectedMaxRemaining = Math.max(
        0,
        safeTotal + refundedSincePurchase - redeemedSincePurchase
      );
      if (redeemedSincePurchase > 0 && resolvedActivePackage.remainingMeals > expectedMaxRemaining) {
        resolvedActivePackage = {
          ...resolvedActivePackage,
          totalMeals: safeTotal,
          remainingMeals: expectedMaxRemaining,
        };
      }
    }

    // Self-heal any legacy package where remainingMeals exceeded totalMeals (e.g. 45/40 -> 45/45)
    if (
      resolvedActivePackage &&
      (resolvedActivePackage.remainingMeals || 0) > (resolvedActivePackage.totalMeals || 0)
    ) {
      resolvedActivePackage = {
        ...resolvedActivePackage,
        totalMeals: resolvedActivePackage.remainingMeals,
      };
    }
  }

  return {
    ...secondary,
    ...primary,
    id: primary.id || secondary.id,
    memberNumber:
      primary.memberNumber ||
      secondary.memberNumber ||
      normalizeMalaysianPhone(primary.phone || secondary.phone),
    phone:
      normalizeMalaysianPhone(primary.phone || secondary.phone) ||
      primary.phone ||
      secondary.phone,
    password:
      primary.password && primary.password !== '123456'
        ? primary.password
        : secondary.password || primary.password || '123456',
    address: primary.address || secondary.address || '',
    area: primary.area || secondary.area || '',
    postalCode: primary.postalCode || secondary.postalCode || '',
    address2: primary.address2 || secondary.address2,
    area2: primary.area2 || secondary.area2,
    postalCode2: primary.postalCode2 || secondary.postalCode2,
    registeredAt: secondary.registeredAt || primary.registeredAt || new Date().toISOString(),
    updatedAt: primary.updatedAt || secondary.updatedAt || new Date().toISOString(),
    ...(mergedPackageOrders ? { packageOrders: mergedPackageOrders } : {}),
    activePackage: resolvedActivePackage,
    creditsHistory: mergedCreditsList,
    officialReceipts:
      mergedReceiptsMap.size > 0
        ? Array.from(mergedReceiptsMap.values())
        : primary.officialReceipts || secondary.officialReceipts,
  };
}

/**
 * Merges two MealRedemption records with the same ID, preserving newer edits and admin confirmations.
 */
export function mergeSingleRedemption(
  existing: MealRedemption,
  incoming: MealRedemption
): MealRedemption {
  const existingTime = (existing as any).updatedAt
    ? new Date((existing as any).updatedAt).getTime()
    : existing.createdAt
    ? new Date(existing.createdAt).getTime()
    : 0;
  const incomingTime = (incoming as any).updatedAt
    ? new Date((incoming as any).updatedAt).getTime()
    : incoming.createdAt
    ? new Date(incoming.createdAt).getTime()
    : 0;

  const isIncomingNewerOrEqual =
    Number.isNaN(existingTime) || (!Number.isNaN(incomingTime) && incomingTime >= existingTime);
  const primary = isIncomingNewerOrEqual ? incoming : existing;
  const secondary = isIncomingNewerOrEqual ? existing : incoming;

  const adminConfirmed = Boolean(existing.adminConfirmed || incoming.adminConfirmed);
  const autoReplySent = Boolean(existing.autoReplySent || incoming.autoReplySent);

  return {
    ...secondary,
    ...primary,
    adminConfirmed,
    autoReplySent,
  };
}

/**
 * Merges MemberAccount arrays while strictly respecting deletedMemberIds and stripping legacy deleted accounts.
 */
export function mergeMembersLists(
  baseMembers: MemberAccount[],
  incomingMembers: MemberAccount[],
  currentMember?: MemberAccount | null,
  deletedMemberIds?: string | string[]
): MemberAccount[] {
  const deletedList = Array.isArray(deletedMemberIds)
    ? deletedMemberIds
    : deletedMemberIds
    ? [deletedMemberIds]
    : [];

  const cleanBase = filterOutDeletedMembers(baseMembers || [], deletedList);
  const cleanIncoming = filterOutDeletedMembers(incomingMembers || [], deletedList);

  const map = new Map<string, MemberAccount>();

  for (const m of cleanBase) {
    const key = getMemberCanonicalKey(m);
    if (!key) continue;
    map.set(key, m);
  }

  for (const m of cleanIncoming) {
    const key = getMemberCanonicalKey(m);
    if (!key) continue;
    const existing = map.get(key);
    if (existing) {
      map.set(key, mergeSingleMember(existing, m));
    } else {
      map.set(key, m);
    }
  }

  if (currentMember && !isLegacyDeletedSeedAccount(currentMember)) {
    const validCur = filterOutDeletedMembers([currentMember], deletedList);
    if (validCur.length > 0) {
      const curKey = getMemberCanonicalKey(currentMember);
      if (curKey) {
        const existing = map.get(curKey);
        if (existing) {
          map.set(curKey, mergeSingleMember(currentMember, existing));
        } else {
          map.set(curKey, currentMember);
        }
      }
    }
  }

  return Array.from(map.values());
}

export const PUBLIC_CLOUD_SYNC_ORIGIN =
  (import.meta as any).env?.VITE_SYNC_API_ORIGIN ||
  'https://ais-pre-lwlgwd25g6ejz4gygivff3-947709966494.asia-east1.run.app';

/**
 * Resolves all live and dev sync endpoints so registrations and orders on any device
 * (Cloudflare Pages, custom domain, Shared Live URL ais-pre, or Dev URL ais-dev)
 * synchronize instantaneously across all environments and devices worldwide.
 */
function getSyncEndpoints(): string[] {
  const endpoints = new Set<string>();
  if (typeof window !== 'undefined' && window.location) {
    const origin = window.location.origin;
    const host = window.location.hostname || '';
    const hasLocalExpressBackend =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.run.app');

    if (hasLocalExpressBackend) {
      endpoints.add('/api/sync');
    }
    if (origin.includes('ais-dev-')) {
      endpoints.add(`${origin.replace('ais-dev-', 'ais-pre-')}/api/sync`);
    } else if (origin.includes('ais-pre-')) {
      endpoints.add(`${origin.replace('ais-pre-', 'ais-dev-')}/api/sync`);
    }
    if (!origin.includes('ais-pre-lwlgwd25g6ejz4gygivff3-947709966494')) {
      endpoints.add(`${PUBLIC_CLOUD_SYNC_ORIGIN}/api/sync`);
    }
  } else {
    endpoints.add('/api/sync');
    endpoints.add(`${PUBLIC_CLOUD_SYNC_ORIGIN}/api/sync`);
  }
  return Array.from(endpoints);
}

/**
 * Derives an activePackage object from a 'Package Subscription' MealRedemption order.
 */
export function deriveActivePackageFromRedemption(
  r: MealRedemption
): NonNullable<MemberAccount['activePackage']> {
  const daysMatch =
    (r.deliveryDate || '').match(/(\d+)\s*-?\s*(?:Day|Meal)/i) ||
    (r.mealName || '').match(/(\d+)\s*-?\s*(?:Day|Meal)/i);
  const parsedDays = daysMatch ? Number(daysMatch[1]) : 20;
  const totalMeals = parsedDays >= 5 ? parsedDays : 20;
  const validityDays = totalMeals <= 5 ? 7 : totalMeals <= 10 ? 15 : 30;
  const purchasedDate = (r.createdAt || new Date().toISOString()).split('T')[0];
  const expiryDate = new Date(Date.now() + 45 * 86400000).toISOString().split('T')[0];

  return {
    planId: r.mealId || 'plan-20',
    planName: r.mealName || `${totalMeals}-Day Meal Plan`,
    planNameZh: r.mealNameZh || r.mealName || '健康餐饮配套',
    totalMeals,
    remainingMeals: totalMeals,
    purchasedDate,
    expiryDate,
    validityDays,
    isActivated: false,
    adminConfirmed: Boolean(r.adminConfirmed || r.status === 'Confirmed'),
    signupOrderNo: r.orderNumber || r.id,
    deliverySlot: r.deliverySlot || 'Lunch (10:00 AM – 2:00 PM)',
    isBurned: false,
    price: r.totalAmount || 398,
  };
}

/**
 * Reconciles members from redemptions so that any customer who placed an order (especially a 'Package Subscription')
 * always has a corresponding MemberAccount in `members` with `activePackage` populated.
 */
export function reconcileMembersFromRedemptions(
  members: MemberAccount[],
  redemptions: MealRedemption[],
  deletedMemberIds?: string[]
): MemberAccount[] {
  const cleanMembers = filterOutDeletedMembers(members || [], deletedMemberIds);
  const deletedSet = new Set(
    (deletedMemberIds || []).flatMap((id) => {
      const norm = normalizeMalaysianPhone(id);
      return norm ? [id.toLowerCase(), norm] : [id.toLowerCase()];
    })
  );

  const memberByKey = new Map<string, MemberAccount>();
  for (const m of cleanMembers) {
    const key = getMemberCanonicalKey(m);
    if (key) memberByKey.set(key, m);
  }

  for (const r of redemptions || []) {
    if (!r || !r.memberPhone) continue;
    if (isLegacyDeletedRedemption(r)) continue;
    const normPhone = normalizeMalaysianPhone(r.memberPhone);
    if (!normPhone || normPhone.length < 9) continue;
    if (deletedSet.has(normPhone) || (r.memberId && deletedSet.has(r.memberId.toLowerCase()))) {
      continue;
    }

    const existing = memberByKey.get(normPhone);
    if (!existing) {
      const nowIso = new Date().toISOString();
      const isPkgOrder = r.orderType === 'Package Subscription';
      const autoMember: MemberAccount = {
        id: normPhone,
        memberNumber: normPhone,
        name: r.memberName || 'Registered Member',
        email: `${normPhone}@customer.chill-healthy.com`,
        phone: normPhone,
        password: '123456',
        address: r.deliveryAddress || '',
        area: r.area || '',
        postalCode: r.postalCode || '',
        activeAddressSlot: 1,
        registeredAt: r.createdAt || nowIso,
        updatedAt: r.createdAt || nowIso,
        activePackage: isPkgOrder ? deriveActivePackageFromRedemption(r) : null,
        creditsHistory: isPkgOrder
          ? [
              {
                id: `cr-${r.id || Date.now()}`,
                date: (r.createdAt || nowIso).split('T')[0],
                type: 'purchase',
                amount: deriveActivePackageFromRedemption(r).totalMeals,
                note: `Online purchase: ${r.mealName || 'Meal Plan'} [#${r.orderNumber || r.id}]`,
              },
            ]
          : [],
      };
      if (!isLegacyDeletedSeedAccount(autoMember)) {
        memberByKey.set(normPhone, autoMember);
      }
    } else if (r.orderType === 'Package Subscription' && !existing.activePackage) {
      const derivedPkg = deriveActivePackageFromRedemption(r);
      memberByKey.set(normPhone, {
        ...existing,
        name: existing.name && existing.name !== 'New Member' ? existing.name : r.memberName || existing.name,
        address: existing.address || r.deliveryAddress || '',
        area: existing.area || r.area || '',
        postalCode: existing.postalCode || r.postalCode || '',
        activePackage: derivedPkg,
      });
    }
  }

  return Array.from(memberByKey.values());
}

/**
 * Merges multiple SyncStorePayload snapshots from Supabase, local, and peer live/dev servers into a single authoritative store.
 */
export function mergeSyncPayloads(stores: SyncStorePayload[]): SyncStorePayload | null {
  const validStores = stores.filter((s) => s && typeof s === 'object');
  if (validStores.length === 0) return null;

  // Sort by updatedAt ascending so newer store settings win
  validStores.sort((a, b) => {
    const tA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
    const tB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
    return tA - tB;
  });

  // Collect any explicitly re-registered/upserted members so old tombstones don't suppress active accounts
  const activeUpsertedMemberKeys = new Set<string>();
  for (const s of validStores) {
    if (s.upsertMember && !isLegacyDeletedSeedAccount(s.upsertMember)) {
      const k = getMemberCanonicalKey(s.upsertMember);
      if (k) activeUpsertedMemberKeys.add(k);
      if (s.upsertMember.id) activeUpsertedMemberKeys.add(s.upsertMember.id.trim().toLowerCase());
    }
  }

  const combinedDeletedMemberIds = Array.from(
    new Set(
      validStores.flatMap((s) => [
        ...(Array.isArray(s.deletedMemberIds) ? s.deletedMemberIds : []),
        ...(s.deletedMemberId ? [s.deletedMemberId] : []),
      ])
    )
  ).filter((id) => {
    if (!id) return false;
    const norm = normalizeMalaysianPhone(id);
    if (activeUpsertedMemberKeys.has(id.trim().toLowerCase())) return false;
    if (norm && activeUpsertedMemberKeys.has(norm)) return false;
    return true;
  });

  const combinedDeletedRedemptionIds = Array.from(
    new Set(
      validStores.flatMap((s) => [
        ...(Array.isArray(s.deletedRedemptionIds) ? s.deletedRedemptionIds : []),
        ...(s.deletedRedemptionId ? [s.deletedRedemptionId] : []),
      ])
    )
  );

  let mergedMembers: MemberAccount[] = [];
  for (const s of validStores) {
    const listToMerge = [
      ...(Array.isArray(s.members) ? s.members : []),
      ...(s.upsertMember ? [s.upsertMember] : []),
    ];
    if (listToMerge.length > 0) {
      mergedMembers = mergeMembersLists(
        mergedMembers,
        listToMerge,
        null,
        combinedDeletedMemberIds
      );
    }
  }

  const redemptionMap = new Map<string, MealRedemption>();
  for (const s of validStores) {
    const rawReds = [
      ...(Array.isArray(s.redemptions) ? s.redemptions : []),
      ...(s.upsertRedemption ? [s.upsertRedemption] : []),
    ];
    const cleanReds = filterOutDeletedRedemptions(
      rawReds,
      combinedDeletedRedemptionIds,
      combinedDeletedMemberIds
    );
    for (const r of cleanReds) {
      if (!r || !r.id) continue;
      const prev = redemptionMap.get(r.id);
      redemptionMap.set(r.id, prev ? mergeSingleRedemption(prev, r) : r);
    }
  }

  const refundMap = new Map<string, MealDeletionRefundRecord>();
  for (const s of validStores) {
    for (const rec of Array.isArray(s.refundRecords) ? s.refundRecords : []) {
      if (rec && rec.id) refundMap.set(rec.id, rec);
    }
  }

  const latest = validStores[validStores.length - 1];
  const mergedSiteSettings = validStores.reduce((acc, s) => {
    if (!s.siteSettings) return acc;
    const next = { ...(acc || {}), ...s.siteSettings };
    if (!isValidCustomQrUrl(next.paymentQrUrl)) {
      next.paymentQrUrl = '';
    }
    if (
      next.paymentBankName &&
      (next.paymentBankName.includes('HLB') || next.paymentBankName.includes('Hong Leong'))
    ) {
      next.paymentBankName = 'DuitNow QR';
    }
    const prevCustomQr = isValidCustomQrUrl(acc?.paymentQrUrl) ? acc!.paymentQrUrl! : '';
    if (!next.paymentQrUrl && prevCustomQr && !s.clearPaymentQr) {
      next.paymentQrUrl = prevCustomQr;
    }
    return next;
  }, latest.siteSettings);

  const mergedPackages =
    validStores
      .slice()
      .reverse()
      .find((s) => Array.isArray(s.packages) && s.packages.length > 0)?.packages ||
    latest.packages;

  const rawMergedMenuItems =
    validStores
      .slice()
      .reverse()
      .find((s) => Array.isArray(s.menuItems) && s.menuItems.length > 0)?.menuItems ||
    latest.menuItems;

  const mergedMenuItems = Array.isArray(rawMergedMenuItems)
    ? sortMenuItemsOutOfStockLast(rawMergedMenuItems, mergedSiteSettings?.outOfStockDishes)
    : rawMergedMenuItems;

  const reconciledMembers = reconcileMembersFromRedemptions(
    mergedMembers,
    Array.from(redemptionMap.values()),
    combinedDeletedMemberIds
  );

  const reconciledRedemptions = reconcileRedemptionsFromMembers(
    reconciledMembers,
    Array.from(redemptionMap.values()),
    combinedDeletedRedemptionIds,
    mergedMenuItems
  );

  return {
    ...latest,
    siteSettings: mergedSiteSettings,
    packages: mergedPackages,
    menuItems: mergedMenuItems,
    members: reconciledMembers,
    deletedMemberIds: combinedDeletedMemberIds,
    redemptions: reconciledRedemptions,
    deletedRedemptionIds: combinedDeletedRedemptionIds,
    refundRecords: Array.from(refundMap.values()),
    updatedAt: latest.updatedAt || new Date().toISOString(),
  };
}

/**
 * Upserts a specific user/member/cart/booking record by their unique `sync_key` (phone number / member ID)
 * to Firebase Firestore (`app_sync_data/{syncKey}`) and Supabase (`app_sync_data`).
 */
export async function upsertMemberKeySyncData(
  rawKey: string,
  partialData: Partial<MemberKeySyncPayload>
): Promise<MemberKeySyncPayload | null> {
  const syncKey = buildMemberSyncKey(rawKey);
  if (!syncKey) return null;

  const nowIso = new Date().toISOString();

  // Use in-memory cached record when partialData.member is already provided to avoid an extra Firestore read before every write
  const [firebaseRow, supabaseRow] = await Promise.all([
    partialData.member
      ? Promise.resolve(getCachedFirebaseSyncKey<MemberKeySyncPayload>(syncKey))
      : fetchFirebaseSyncKey<MemberKeySyncPayload>(syncKey),
    isSupabaseConfigured() && !partialData.member
      ? fetchSupabaseSyncKey<MemberKeySyncPayload>(syncKey)
      : Promise.resolve(null),
  ]);

  const existingPayload = firebaseRow?.payload || supabaseRow?.payload || null;

  const mergedMember =
    partialData.member && existingPayload?.member
      ? mergeSingleMember(existingPayload.member, partialData.member)
      : partialData.member || existingPayload?.member;

  const mergedRedemptions = (() => {
    const base = existingPayload?.redemptions || [];
    const inc = partialData.redemptions || [];
    if (base.length === 0 && inc.length === 0) return undefined;
    const map = new Map<string, MealRedemption>();
    for (const r of [...base, ...inc]) {
      if (r && r.id) {
        const prev = map.get(r.id);
        map.set(r.id, prev ? mergeSingleRedemption(prev, r) : r);
      }
    }
    return Array.from(map.values());
  })();

  const finalPayload: MemberKeySyncPayload = {
    syncKey,
    member: mergedMember,
    cart: partialData.cart !== undefined ? partialData.cart : existingPayload?.cart,
    redemptions: mergedRedemptions,
    updatedAt: nowIso,
  };

  await Promise.all([
    upsertFirebaseSyncKey<MemberKeySyncPayload>(syncKey, finalPayload, SYNC_CLIENT_ID),
    isSupabaseConfigured()
      ? upsertSupabaseSyncKey<MemberKeySyncPayload>(syncKey, finalPayload)
      : Promise.resolve(null),
  ]);

  // Broadcast on local channel as well
  try {
    broadcastChannel?.postMessage({
      type: 'MEMBER_KEY_SYNC_UPDATE',
      sourceClientId: SYNC_CLIENT_ID,
      syncKey,
      payload: finalPayload,
    });
  } catch {}

  return finalPayload;
}

/**
 * Fetches a specific user/member/cart/booking record by their unique `sync_key` (checking canonical `01...`
 * as well as `+60` / `60` / stripped-zero variants and `chillhealthy_global_store`) from Firebase Firestore (`app_sync_data/{syncKey}`).
 */
export async function fetchMemberKeySyncData(
  rawKey: string,
  forceFresh = false
): Promise<MemberKeySyncPayload | null> {
  const syncKey = buildMemberSyncKey(rawKey);
  if (!syncKey) return null;

  const [firebaseRow, supabaseRow] = await Promise.all([
    fetchFirebaseSyncKey<MemberKeySyncPayload>(syncKey, forceFresh),
    isSupabaseConfigured()
      ? fetchSupabaseSyncKey<MemberKeySyncPayload>(syncKey)
      : Promise.resolve(null),
  ]);

  let resolvedFbPayload = firebaseRow?.payload || null;

  // Also check +60 / 60 / stripped-zero variants if canonical key was not found directly
  if (!resolvedFbPayload?.member) {
    const variants = getMalaysianPhoneLookupVariants(rawKey).filter((v) => v !== syncKey);
    for (const variantKey of variants) {
      const variantRow = await fetchFirebaseSyncKey<MemberKeySyncPayload>(variantKey, forceFresh);
      if (variantRow?.payload?.member) {
        resolvedFbPayload = {
          ...variantRow.payload,
          syncKey,
          member: normalizeMemberPhoneFields(variantRow.payload.member),
        };
        break;
      }
    }
  }

  // Fallback: check chillhealthy_global_store in Firestore if per-member doc was not yet written
  if (!resolvedFbPayload?.member) {
    const globalRow =
      (!forceFresh ? getCachedFirebaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY) : null) ||
      (await fetchFirebaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY, forceFresh));
    const globalPayload = globalRow?.payload;
    if (globalPayload) {
      const deletedIds = globalPayload.deletedMemberIds || [];
      const allGlobalMembers = reconcileMembersFromRedemptions(
        globalPayload.members || [],
        globalPayload.redemptions || [],
        deletedIds
      );
      const matchedMember = allGlobalMembers.find((m) => doesMemberMatchLoginInput(m, rawKey));
      if (matchedMember) {
        const cleanMember = normalizeMemberPhoneFields(matchedMember);
        const normPhone = normalizeMalaysianPhone(cleanMember.phone);
        const matchedReds = (globalPayload.redemptions || []).filter(
          (r) =>
            r &&
            (r.memberId === cleanMember.id ||
              (normPhone &&
                normalizeMalaysianPhone(r.memberPhone || r.memberId || '') === normPhone))
        );
        resolvedFbPayload = {
          syncKey,
          member: cleanMember,
          redemptions: matchedReds,
          updatedAt: cleanMember.updatedAt || globalPayload.updatedAt || new Date().toISOString(),
        };
        // Self-heal canonical per-phone document in Firestore
        void upsertFirebaseSyncKey<MemberKeySyncPayload>(syncKey, resolvedFbPayload, SYNC_CLIENT_ID);
      }
    }
  }

  if (resolvedFbPayload && supabaseRow?.payload) {
    const sbPayload = supabaseRow.payload;
    return {
      syncKey,
      member:
        resolvedFbPayload.member && sbPayload.member
          ? normalizeMemberPhoneFields(mergeSingleMember(sbPayload.member, resolvedFbPayload.member))
          : resolvedFbPayload.member
          ? normalizeMemberPhoneFields(resolvedFbPayload.member)
          : sbPayload.member
          ? normalizeMemberPhoneFields(sbPayload.member)
          : undefined,
      cart: resolvedFbPayload.cart || sbPayload.cart,
      redemptions: [...(sbPayload.redemptions || []), ...(resolvedFbPayload.redemptions || [])],
      updatedAt: resolvedFbPayload.updatedAt || sbPayload.updatedAt || new Date().toISOString(),
    };
  }

  if (resolvedFbPayload?.member) {
    resolvedFbPayload = {
      ...resolvedFbPayload,
      member: normalizeMemberPhoneFields(resolvedFbPayload.member),
    };
  }

  return resolvedFbPayload || supabaseRow?.payload || null;
}

/**
 * Subscribes to real-time updates for a specific `sync_key` (e.g. member phone number or booking key)
 * via Firebase Firestore `onSnapshot`, Supabase Realtime (`postgres_changes`), and BroadcastChannel.
 */
export function subscribeToMemberKeySync(
  rawKey: string,
  onUpdate: (payload: MemberKeySyncPayload) => void
): () => void {
  const syncKey = buildMemberSyncKey(rawKey);
  if (!syncKey) return () => {};

  const unsubFirebase = subscribeFirebaseSyncKey<MemberKeySyncPayload>(syncKey, (record) => {
    if (record && record.payload) {
      onUpdate(record.payload);
    }
  });

  const unsubSupabase = subscribeSupabaseSyncKey<MemberKeySyncPayload>(
    syncKey,
    (row: AppSyncDataRow<MemberKeySyncPayload>) => {
      if (row && row.payload) {
        onUpdate(row.payload);
      }
    }
  );

  const handleBroadcast = (event: MessageEvent) => {
    const data = event.data;
    if (
      data &&
      data.type === 'MEMBER_KEY_SYNC_UPDATE' &&
      data.sourceClientId !== SYNC_CLIENT_ID &&
      data.syncKey === syncKey &&
      data.payload
    ) {
      onUpdate(data.payload);
    }
  };
  broadcastChannel?.addEventListener('message', handleBroadcast);

  return () => {
    unsubFirebase();
    unsubSupabase();
    broadcastChannel?.removeEventListener('message', handleBroadcast);
  };
}

/**
 * Push partial or full Back Office / Store updates to Firebase Firestore (`app_sync_data`),
 * Supabase (`app_sync_data`), and the Express server, broadcasting across all tabs & devices worldwide.
 */
export async function pushSyncToServer(payload: SyncStorePayload): Promise<SyncStorePayload | null> {
  const nowIso = new Date().toISOString();
  const normalizedUpsertMember = payload.upsertMember
    ? normalizeMemberPhoneFields(payload.upsertMember)
    : undefined;
  const normalizedMembers = Array.isArray(payload.members)
    ? payload.members.map((m) => normalizeMemberPhoneFields(m))
    : undefined;

  const stampedPayload: SyncStorePayload = {
    ...payload,
    ...(normalizedUpsertMember ? { upsertMember: normalizedUpsertMember } : {}),
    ...(normalizedMembers ? { members: normalizedMembers } : {}),
    updatedAt: nowIso,
  };

  // 1. Broadcast immediately over BroadcastChannel for instant same-browser multi-tab sync
  try {
    broadcastChannel?.postMessage({
      type: 'SYNC_UPDATE',
      sourceClientId: SYNC_CLIENT_ID,
      store: stampedPayload,
      timestamp: nowIso,
    });
  } catch {
    // ignore BroadcastChannel errors
  }

  // 2. If a specific member is upserted, also upsert their individual `sync_key` row in Firebase & Supabase
  if (stampedPayload.upsertMember) {
    const upsertedM = stampedPayload.upsertMember;
    const memberKey = buildMemberSyncKey(
      upsertedM.phone || upsertedM.memberNumber || upsertedM.id
    );
    if (memberKey) {
      const normMPhone = normalizeMalaysianPhone(upsertedM.phone || upsertedM.id || '');
      const memberRedemptions = Array.isArray(stampedPayload.redemptions)
        ? stampedPayload.redemptions.filter(
            (r) =>
              r.memberId === upsertedM.id ||
              (normMPhone &&
                normalizeMalaysianPhone(r.memberPhone || r.memberId || '') === normMPhone)
          )
        : undefined;
      void upsertMemberKeySyncData(memberKey, {
        member: upsertedM,
        ...(memberRedemptions ? { redemptions: memberRedemptions } : {}),
      });
    }
  }

  // 3. Persist & broadcast immediately via backend endpoints (/api/sync) with skipFirebasePush: true
  // so the browser client performs the single authoritative write to Firestore ai-studio-chillhealthy-49dd491c-c06a-4e2d-984a-2093917f8cc6
  const endpoints = getSyncEndpoints();
  const bodyStr = JSON.stringify({
    ...stampedPayload,
    sourceClientId: SYNC_CLIENT_ID,
    skipFirebasePush: true,
  });

  const postToEndpoint = async (url: string, attempt = 1): Promise<SyncStorePayload | null> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: bodyStr,
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (timer) clearTimeout(timer);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return null;
      const data = await response.json();
      return data?.store || null;
    } catch {
      if (timer) clearTimeout(timer);
      if (attempt < 2 && url === '/api/sync') {
        await new Promise((r) => setTimeout(r, 300));
        return postToEndpoint(url, attempt + 1);
      }
      return null;
    }
  };

  const endpointResults = await Promise.all(endpoints.map((ep) => postToEndpoint(ep)));
  const validEndpointStores = endpointResults.filter((s): s is SyncStorePayload => Boolean(s));
  const cachedGlobal =
    getCachedFirebaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY)?.payload || null;

  const storesToMerge: SyncStorePayload[] = [
    ...(cachedGlobal ? [cachedGlobal] : []),
    ...validEndpointStores,
    stampedPayload,
  ];
  const authoritativeStore = mergeSyncPayloads(storesToMerge) || stampedPayload;

  // 4. Always write the merged store directly to Firebase Firestore (ai-studio-chillhealthy-49dd491c-c06a-4e2d-984a-2093917f8cc6)
  // so changes on chill-healthy.com, ais-pre, and ais-dev always synchronize across all devices in real time.
  void (async () => {
    try {
      const incomingCustomQr = isValidCustomQrUrl(stampedPayload.siteSettings?.paymentQrUrl)
        ? stampedPayload.siteSettings!.paymentQrUrl!
        : '';

      if (stampedPayload.clearPaymentQr || incomingCustomQr) {
        const nextQr = stampedPayload.clearPaymentQr ? '' : incomingCustomQr;
        await upsertFirebaseSyncKey(
          FIREBASE_QR_SYNC_KEY,
          {
            paymentQrUrl: nextQr,
            paymentQrMargin: stampedPayload.siteSettings?.paymentQrMargin ?? 4,
            paymentQrScale: stampedPayload.siteSettings?.paymentQrScale ?? 100,
            updatedAt: nowIso,
          },
          SYNC_CLIENT_ID
        );
      }

      let baseGlobal = cachedGlobal;
      if (!baseGlobal) {
        const existingRow = await fetchFirebaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY);
        baseGlobal = existingRow?.payload || null;
      }
      if (baseGlobal?.siteSettings && !isValidCustomQrUrl(baseGlobal.siteSettings.paymentQrUrl)) {
        const qrRow =
          getCachedFirebaseSyncKey<{ paymentQrUrl?: string }>(FIREBASE_QR_SYNC_KEY) ||
          (await fetchFirebaseSyncKey<{ paymentQrUrl?: string }>(FIREBASE_QR_SYNC_KEY));
        const restoredQr = isValidCustomQrUrl(qrRow?.payload?.paymentQrUrl)
          ? qrRow!.payload!.paymentQrUrl!
          : '';
        baseGlobal = {
          ...baseGlobal,
          siteSettings: {
            ...baseGlobal.siteSettings,
            paymentQrUrl: restoredQr,
          },
        };
      }

      const finalMerged =
        mergeSyncPayloads([
          ...(baseGlobal ? [baseGlobal] : []),
          authoritativeStore,
          stampedPayload,
        ]) || authoritativeStore;

      const finalQr = isValidCustomQrUrl(finalMerged.siteSettings?.paymentQrUrl)
        ? finalMerged.siteSettings!.paymentQrUrl!
        : '';

      // If finalMerged has a valid QR and FIREBASE_QR_SYNC_KEY was not yet written in this turn, ensure FIREBASE_QR_SYNC_KEY stays in sync
      if (finalQr && !incomingCustomQr && !stampedPayload.clearPaymentQr) {
        const cachedQrRow = getCachedFirebaseSyncKey<{ paymentQrUrl?: string }>(
          FIREBASE_QR_SYNC_KEY
        );
        if (!isValidCustomQrUrl(cachedQrRow?.payload?.paymentQrUrl)) {
          await upsertFirebaseSyncKey(
            FIREBASE_QR_SYNC_KEY,
            {
              paymentQrUrl: finalQr,
              paymentQrMargin: finalMerged.siteSettings?.paymentQrMargin ?? 4,
              paymentQrScale: finalMerged.siteSettings?.paymentQrScale ?? 100,
              updatedAt: nowIso,
            },
            SYNC_CLIENT_ID
          );
        }
      }

      const compactForGlobalDoc: SyncStorePayload = {
        ...finalMerged,
        ...(finalMerged.siteSettings
          ? {
              siteSettings: {
                ...finalMerged.siteSettings,
                paymentQrUrl:
                  finalQr && finalQr.length > 450000 ? '__FIREBASE_QR_DOC__' : finalQr,
              },
            }
          : {}),
      };

      await upsertFirebaseSyncKey<SyncStorePayload>(
        GLOBAL_STORE_SYNC_KEY,
        compactForGlobalDoc,
        SYNC_CLIENT_ID
      );
    } catch {
      // ignore background Firebase write error
    }
  })();

  if (isSupabaseConfigured()) {
    void upsertSupabaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY, authoritativeStore).catch(
      () => {}
    );
  }

  return authoritativeStore;
}

/**
 * Fetch the latest authoritative store from Firebase Firestore (`app_sync_data` in `ai-studio-chillhealthy-49dd491c-c06a-4e2d-984a-2093917f8cc6`),
 * Supabase (`app_sync_data`), and the Express server.
 */
export async function fetchSyncFromServer(includeCloudDocs = true): Promise<SyncStorePayload | null> {
  const endpoints = getSyncEndpoints();
  const ts = Date.now();

  const fetchEndpoint = async (url: string): Promise<SyncStorePayload | null> => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 2500) : null;
    try {
      const response = await fetch(`${url}?t=${ts}`, {
        method: 'GET',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (timer) clearTimeout(timer);
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return null;
      const store: SyncStorePayload = await response.json();
      return store;
    } catch {
      if (timer) clearTimeout(timer);
      return null;
    }
  };

  const fetchFirebaseGlobal = async (): Promise<SyncStorePayload | null> => {
    if (!includeCloudDocs) return null;
    try {
      const [globalRow, qrRow] = await Promise.all([
        fetchFirebaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY),
        fetchFirebaseSyncKey<{
          paymentQrUrl?: string;
          paymentQrMargin?: number;
          paymentQrScale?: number;
        }>(FIREBASE_QR_SYNC_KEY),
      ]);

      const basePayload = globalRow?.payload || null;
      const qrData = qrRow?.payload || null;

      if (!basePayload && !qrData) return null;

      const validQrFromDoc = isValidCustomQrUrl(qrData?.paymentQrUrl)
        ? qrData!.paymentQrUrl!
        : '';
      const validQrFromGlobal = isValidCustomQrUrl(basePayload?.siteSettings?.paymentQrUrl)
        ? basePayload!.siteSettings!.paymentQrUrl!
        : '';
      const resolvedCloudQr = validQrFromDoc || validQrFromGlobal;

      if (basePayload) {
        return {
          ...basePayload,
          siteSettings: {
            ...(basePayload.siteSettings || ({} as SiteSettings)),
            paymentQrUrl: resolvedCloudQr,
            ...(qrData?.paymentQrMargin !== undefined
              ? { paymentQrMargin: qrData.paymentQrMargin }
              : {}),
            ...(qrData?.paymentQrScale !== undefined
              ? { paymentQrScale: qrData.paymentQrScale }
              : {}),
          },
        };
      }

      if (resolvedCloudQr) {
        return {
          siteSettings: {
            paymentQrUrl: resolvedCloudQr,
            ...(qrData?.paymentQrMargin !== undefined
              ? { paymentQrMargin: qrData.paymentQrMargin }
              : {}),
            ...(qrData?.paymentQrScale !== undefined
              ? { paymentQrScale: qrData.paymentQrScale }
              : {}),
          } as SiteSettings,
        };
      }

      return basePayload;
    } catch {
      return null;
    }
  };

  const fetchSupabaseGlobal = async (): Promise<SyncStorePayload | null> => {
    if (!includeCloudDocs || !isSupabaseConfigured()) return null;
    const row = await fetchSupabaseSyncKey<SyncStorePayload>(GLOBAL_STORE_SYNC_KEY);
    return row?.payload || null;
  };

  const [firebaseStore, supabaseStore, ...endpointResults] = await Promise.all([
    fetchFirebaseGlobal(),
    fetchSupabaseGlobal(),
    ...endpoints.map((ep) => fetchEndpoint(ep)),
  ]);

  const stores = [firebaseStore, supabaseStore, ...endpointResults].filter(
    (s): s is SyncStorePayload => Boolean(s)
  );

  if (stores.length === 0) return null;
  const merged = mergeSyncPayloads(stores);

  // Self-heal local /api/sync if cloud docs had newer records on initial load
  if (merged && includeCloudDocs) {
    const localServerStore = endpointResults[0];
    if (localServerStore) {
      const localMemberCount = Array.isArray(localServerStore.members)
        ? localServerStore.members.length
        : 0;
      const mergedMemberCount = Array.isArray(merged.members) ? merged.members.length : 0;
      const localRedCount = Array.isArray(localServerStore.redemptions)
        ? localServerStore.redemptions.length
        : 0;
      const mergedRedCount = Array.isArray(merged.redemptions) ? merged.redemptions.length : 0;
      const localQr = isValidCustomQrUrl(localServerStore.siteSettings?.paymentQrUrl)
        ? localServerStore.siteSettings!.paymentQrUrl!
        : '';
      const mergedQr = isValidCustomQrUrl(merged.siteSettings?.paymentQrUrl)
        ? merged.siteSettings!.paymentQrUrl!
        : '';

      if (
        mergedMemberCount > localMemberCount ||
        mergedRedCount > localRedCount ||
        (mergedQr && mergedQr !== localQr)
      ) {
        void fetch('/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            siteSettings: merged.siteSettings,
            members: merged.members,
            redemptions: merged.redemptions,
            sourceClientId: SYNC_CLIENT_ID,
            skipFirebasePush: true,
          }),
        }).catch(() => {});
      }
    }
  }

  return merged;
}

/**
 * Subscribe to real-time updates via Firebase Firestore `onSnapshot`, Supabase Realtime (`postgres_changes`),
 * Server-Sent Events (SSE), BroadcastChannel, and `visibilitychange` focus recovery.
 */
export function subscribeToRealtimeSync(
  onReceiveStore: (store: SyncStorePayload, isInitial?: boolean) => void
): () => void {
  let eventSource: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let isDisposed = false;
  let latestQrCache: string | undefined;

  // 1. Subscribe to Firebase Firestore `onSnapshot` on `GLOBAL_STORE_SYNC_KEY` and `FIREBASE_QR_SYNC_KEY`
  const unsubFirebaseQr = subscribeFirebaseSyncKey<{
    paymentQrUrl?: string;
    paymentQrMargin?: number;
    paymentQrScale?: number;
  }>(FIREBASE_QR_SYNC_KEY, (record) => {
    if (isDisposed || !record || !record.payload) return;
    const validQr = isValidCustomQrUrl(record.payload.paymentQrUrl)
      ? record.payload.paymentQrUrl!
      : '';
    if (validQr) {
      latestQrCache = validQr;
    } else if (record.payload.paymentQrUrl === '') {
      latestQrCache = '';
    }
    if (validQr || record.sourceClientId !== SYNC_CLIENT_ID) {
      onReceiveStore(
        {
          siteSettings: {
            paymentQrUrl: validQr,
            ...(record.payload.paymentQrMargin !== undefined
              ? { paymentQrMargin: record.payload.paymentQrMargin }
              : {}),
            ...(record.payload.paymentQrScale !== undefined
              ? { paymentQrScale: record.payload.paymentQrScale }
              : {}),
          } as SiteSettings,
        },
        false
      );
    }
  });

  const unsubFirebaseGlobal = subscribeFirebaseSyncKey<SyncStorePayload>(
    GLOBAL_STORE_SYNC_KEY,
    (record) => {
      if (isDisposed || !record || !record.payload) return;
      if (record.sourceClientId === SYNC_CLIENT_ID) return;
      const incoming = record.payload;
      const rawIncomingQr = incoming.siteSettings?.paymentQrUrl;
      const resolvedQr = isValidCustomQrUrl(rawIncomingQr)
        ? rawIncomingQr!
        : isValidCustomQrUrl(latestQrCache)
        ? latestQrCache!
        : '';

      if (rawIncomingQr === '__FIREBASE_QR_DOC__' && !resolvedQr) {
        void fetchFirebaseSyncKey<{
          paymentQrUrl?: string;
          paymentQrMargin?: number;
          paymentQrScale?: number;
        }>(FIREBASE_QR_SYNC_KEY, true).then((qrDoc) => {
          if (isDisposed) return;
          const fetchedQr = isValidCustomQrUrl(qrDoc?.payload?.paymentQrUrl)
            ? qrDoc!.payload!.paymentQrUrl!
            : '';
          if (fetchedQr) {
            latestQrCache = fetchedQr;
            onReceiveStore(
              {
                siteSettings: {
                  ...(incoming.siteSettings || ({} as SiteSettings)),
                  paymentQrUrl: fetchedQr,
                },
              },
              false
            );
          }
        });
      }

      const resolvedPayload: SyncStorePayload = incoming.siteSettings
        ? {
            ...incoming,
            siteSettings: {
              ...incoming.siteSettings,
              paymentQrUrl: resolvedQr,
            },
          }
        : incoming;
      onReceiveStore(resolvedPayload, false);
    }
  );

  // 2. Subscribe to Supabase Realtime postgres_changes on `GLOBAL_STORE_SYNC_KEY`
  const unsubSupabaseGlobal = subscribeSupabaseSyncKey<SyncStorePayload>(
    GLOBAL_STORE_SYNC_KEY,
    (row) => {
      if (!isDisposed && row && row.payload) {
        onReceiveStore(row.payload, false);
      }
    }
  );

  // 3. Immediately fetch fast authoritative server state on startup, followed by optional cloud reconciliation
  void fetchSyncFromServer(false).then((fastStore) => {
    if (!isDisposed && fastStore) {
      if (fastStore.siteSettings?.paymentQrUrl) {
        latestQrCache = fastStore.siteSettings.paymentQrUrl;
      }
      onReceiveStore(fastStore, true);
    }
    void fetchSyncFromServer(true).then((cloudStore) => {
      if (!isDisposed && cloudStore) {
        if (cloudStore.siteSettings?.paymentQrUrl) {
          latestQrCache = cloudStore.siteSettings.paymentQrUrl;
        }
        onReceiveStore(cloudStore, false);
      }
    });
  });

  // 4. Connect Express SSE stream (with automatic fallback to public cloud sync origin for static hosts)
  let useRemoteStreamFallback =
    typeof window !== 'undefined' &&
    window.location &&
    !window.location.origin.includes('run.app') &&
    !window.location.origin.includes('localhost');

  const connectSSE = () => {
    if (isDisposed || typeof window === 'undefined' || !('EventSource' in window)) return;
    try {
      const streamUrl = useRemoteStreamFallback
        ? `${PUBLIC_CLOUD_SYNC_ORIGIN}/api/sync/stream`
        : '/api/sync/stream';
      eventSource = new EventSource(streamUrl);
      eventSource.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (!parsed || !parsed.store) return;
          if (parsed.sourceClientId && parsed.sourceClientId === SYNC_CLIENT_ID) {
            return;
          }
          onReceiveStore(parsed.store, parsed.type === 'INITIAL_STATE');
        } catch {
          // ignore malformed event
        }
      };
      eventSource.onerror = () => {
        try {
          eventSource?.close();
        } catch {}
        eventSource = null;
        if (!useRemoteStreamFallback) {
          useRemoteStreamFallback = true;
        }
        if (!isDisposed) {
          reconnectTimer = setTimeout(connectSSE, 2000);
        }
      };
    } catch {
      // ignore SSE error
    }
  };

  connectSSE();

  // 5. Listen to BroadcastChannel for instant cross-tab sync
  const handleBroadcastMessage = (event: MessageEvent) => {
    const data = event.data;
    if (data && data.type === 'SYNC_UPDATE' && data.sourceClientId !== SYNC_CLIENT_ID && data.store) {
      onReceiveStore(data.store, false);
    }
  };
  broadcastChannel?.addEventListener('message', handleBroadcastMessage);

  // 6. Re-fetch latest state from /api/sync when browser tab regains focus (`visibilitychange` / `focus`), debounced to avoid redundant reads
  let lastFocusFetchAt = 0;
  const handleVisibilityOrFocus = () => {
    if (document.visibilityState === 'visible') {
      const now = Date.now();
      if (now - lastFocusFetchAt < 5000) return;
      lastFocusFetchAt = now;
      void fetchSyncFromServer(false).then((store) => {
        if (!isDisposed && store) {
          onReceiveStore(store, false);
        }
      });
    }
  };
  window.addEventListener('focus', handleVisibilityOrFocus);
  document.addEventListener('visibilitychange', handleVisibilityOrFocus);

  return () => {
    isDisposed = true;
    unsubFirebaseQr();
    unsubFirebaseGlobal();
    unsubSupabaseGlobal();
    if (reconnectTimer) clearTimeout(reconnectTimer);
    try {
      eventSource?.close();
    } catch {}
    broadcastChannel?.removeEventListener('message', handleBroadcastMessage);
    window.removeEventListener('focus', handleVisibilityOrFocus);
    document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
  };
}

export const pushSyncStore = pushSyncToServer;
export const fetchSyncStore = fetchSyncFromServer;
export const subscribeToRealTimeSync = subscribeToRealtimeSync;
