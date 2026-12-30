import React, { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { HeroBanner } from './components/HeroBanner';
import { MenuSection } from './components/MenuSection';
import { MealPlansSection } from './components/MealPlansSection';
import { OrderGuideSection } from './components/OrderGuideSection';
import { CalorieGoalCalculator } from './components/CalorieGoalCalculator';
import { MealDetailModal } from './components/MealDetailModal';
import { BrandStorySection } from './components/BrandStorySection';
import { InstagramFeedSection } from './components/InstagramFeedSection';
import { DeliverySection } from './components/DeliverySection';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { MemberPortalModal } from './components/MemberPortalModal';
import { BackOfficeModal } from './components/BackOfficeModal';
import { UrgeBuyPlanModal } from './components/UrgeBuyPlanModal';
import { TopInstagramVideoShowcase } from './components/TopInstagramVideoShowcase';
import { Footer } from './components/Footer';
import {
  Language,
  CartItem,
  MealItem,
  MealPlan,
  SiteSettings,
  MemberAccount,
  MealRedemption,
  MealDeletionRefundRecord,
  OfficialReceipt,
} from './types';
import { MEAL_ITEMS, MEAL_PLANS } from './data/menuData';
import {
  DEFAULT_SITE_SETTINGS,
  INITIAL_MEMBERS,
  INITIAL_REDEMPTIONS,
} from './data/initialStore';
import {
  getMemberReferralCode,
  findMemberByReferralCode,
  MIN_REFERRAL_PLAN_PRICE,
} from './utils/referral';
import {
  getPlanValidityDays,
  calculateMonFriExpiryDate,
  getEffectivePackageExpiry,
  checkPlanAutoReviveEligibility,
  activatePackageOnFirstOrder,
  evaluateMemberPackageExpiration,
  getTodayStr,
  getPackageDailyQuota,
  getMaxRedeemableMealsPerDay,
} from './utils/packageExpiry';
import {
  getMemberPackageOrders,
  addSeparatePackageOrderToMember,
  deductMealsFromPackageOrdersFIFO,
  refundMealsToPackageOrders,
  adjustMemberPackageOrderCredits,
  evaluateSeparatePackageOrdersExpiration,
  getMemberMaxDailyRedeemableMeals,
  deriveActivePackageSummary,
  sortPackageOrdersFIFO,
  formatPlanTitleWithUpsize,
  reconcileMemberUpsizeFromRedemptions,
} from './utils/packageOrders';
import { synchronizeMalaysiaWeekdayBankHolidays } from './utils/malaysiaHolidays';
import { normalizeMalaysianPhone } from './utils/malaysiaPhone';
import { generateUniqueOrderNumber } from './utils/whatsapp';
import { isCustomerDateClosedBy5PMCutoff, isWeekendDateStr } from './components/RedemptionCalendarPicker';
import {
  pushSyncStore,
  fetchSyncStore,
  subscribeToRealTimeSync,
  SyncStorePayload,
  SYNC_CLIENT_ID,
  doesMemberMatchLoginInput,
  mergeMembersLists,
  mergeSingleRedemption,
  getMemberCanonicalKey,
  filterOutDeletedMembers,
  filterOutDeletedRedemptions,
  isLegacyDeletedSeedAccount,
  reconcileRedemptionsFromMembers,
  reconcileMembersFromRedemptions,
  buildMemberSyncKey,
  upsertMemberKeySyncData,
  fetchMemberKeySyncData,
  subscribeToMemberKeySync,
  isValidCustomQrUrl,
  sortMenuItemsOutOfStockLast,
} from './utils/syncClient';

const lastServerHealAttemptByKey = new Map<string, number>();

function reconcileMenuWithOutOfStockList(
  items: MealItem[],
  outOfStockIds?: string[]
): MealItem[] {
  return sortMenuItemsOutOfStockLast(items, outOfStockIds);
}

export default function App() {
  const [language, setLanguage] = useState<Language>('en');
  const [activeSection, setActiveSection] = useState('hero');

  // Site Settings (WhatsApp, phone, announcements, logo, photos, Malaysia bank holidays auto-off)
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => {
    try {
      const saved = localStorage.getItem('chillhealthy_settings');
      const savedCraftedPhoto = localStorage.getItem('chillhealthy_crafted_photo') || '';
      const validCrafted = (savedCraftedPhoto && !savedCraftedPhoto.includes('agnes-kitchen') && !savedCraftedPhoto.includes('h2ia7y6vd60ogckg84'))
        ? savedCraftedPhoto
        : '';
      const savedHeroComboPhoto = localStorage.getItem('chillhealthy_hero_combo_photo') || '';
      if (saved) {
        const parsed = JSON.parse(saved);
        const baseDisabled = parsed.disabledDeliveryDates || [];
        const isAutoSync = parsed.autoSyncMalaysiaBankHolidays !== false;
        const initialDisabled = isAutoSync
          ? synchronizeMalaysiaWeekdayBankHolidays(baseDisabled, new Date(), 3).updatedDisabledDates
          : baseDisabled;

        const effectiveKitchenPhoto = (parsed.kitchenPhotoUrl && !parsed.kitchenPhotoUrl.includes('h2ia7y6vd60ogckg84') && !parsed.kitchenPhotoUrl.includes('agnes-kitchen'))
          ? parsed.kitchenPhotoUrl
          : validCrafted || DEFAULT_SITE_SETTINGS.kitchenPhotoUrl;

        const effectiveTopVideo =
          parsed.topInstagramVideoUrl &&
          !parsed.topInstagramVideoUrl.includes('mixkit.co') &&
          !parsed.topInstagramVideoUrl.includes('flower.mp4') &&
          !parsed.topInstagramVideoUrl.includes('DJ_W5ChJSjc') &&
          !parsed.topInstagramVideoUrl.includes('instagram.com') &&
          !parsed.topInstagramVideoUrl.includes('instagr.am')
            ? parsed.topInstagramVideoUrl
            : '/instagram_reel_DdyTG7it2_J.mp4';

        const effectiveTopReelUrl =
          (parsed.topInstagramReelUrl && !parsed.topInstagramReelUrl.includes('DJ_W5ChJSjc'))
            ? parsed.topInstagramReelUrl
            : 'https://www.instagram.com/reel/DdyTG7it2_J/?stkn=MWh3b283YzJ3M2JzeQ==';

        const effectiveTopTitleZh =
          (!parsed.topInstagramVideoTitleZh ||
           parsed.topInstagramVideoTitleZh.includes('爆款') ||
           parsed.topInstagramVideoTitleZh.includes('120万') ||
           parsed.topInstagramVideoTitleZh.includes('潮轻食官方 · 坚持新鲜现做'))
            ? '专注做健康餐'
            : parsed.topInstagramVideoTitleZh;

        const customQr = localStorage.getItem('chillhealthy_duitnow_qr_custom') || '';
        const backupQr = localStorage.getItem('chillhealthy_qr_photo_backup') || '';
        const cleanedParsedQr = isValidCustomQrUrl(parsed.paymentQrUrl)
          ? parsed.paymentQrUrl
          : isValidCustomQrUrl(customQr)
          ? customQr
          : isValidCustomQrUrl(backupQr)
          ? backupQr
          : '';

        return {
          ...DEFAULT_SITE_SETTINGS,
          ...parsed,
          paymentQrUrl: cleanedParsedQr,
          paymentBankName:
            parsed.paymentBankName &&
            (parsed.paymentBankName.includes('HLB') ||
              parsed.paymentBankName.includes('Hong Leong'))
              ? 'DuitNow QR'
              : parsed.paymentBankName || 'DuitNow QR',
          paymentMerchantName:
            !parsed.paymentMerchantName || parsed.paymentMerchantName === 'Chill Healthy Trading'
              ? DEFAULT_SITE_SETTINGS.paymentMerchantName
              : parsed.paymentMerchantName,
          autoSyncMalaysiaBankHolidays: isAutoSync,
          disabledDeliveryDates: initialDisabled,
          whatsappNumber: '60126189919',
          whatsappDisplay: '+60126189919',
          kitchenPhotoUrl: effectiveKitchenPhoto,
          heroComboPhotoUrl: parsed.heroComboPhotoUrl || savedHeroComboPhoto || DEFAULT_SITE_SETTINGS.heroComboPhotoUrl,
          topInstagramVideoUrl: effectiveTopVideo,
          topInstagramReelUrl: effectiveTopReelUrl,
          topInstagramVideoTitleZh: effectiveTopTitleZh,
          topInstagramVideoTitleEn: parsed.topInstagramVideoTitleEn || 'Focus on Healthy Meals (专注做健康餐)',
        };
      }
      const initialSync = synchronizeMalaysiaWeekdayBankHolidays([], new Date(), 3);
      return {
        ...DEFAULT_SITE_SETTINGS,
        autoSyncMalaysiaBankHolidays: true,
        disabledDeliveryDates: initialSync.updatedDisabledDates,
        kitchenPhotoUrl: validCrafted || DEFAULT_SITE_SETTINGS.kitchenPhotoUrl,
        heroComboPhotoUrl: savedHeroComboPhoto || DEFAULT_SITE_SETTINGS.heroComboPhotoUrl,
      };
    } catch {
      return DEFAULT_SITE_SETTINGS;
    }
  });

  // Dynamic Packages (5-day, 10-day, 20-day single person & team plans, editable via Back Office)
  const [packages, setPackages] = useState<MealPlan[]>(() => {
    try {
      const saved = localStorage.getItem('chillhealthy_packages_v3');
      if (saved) {
        const parsed: MealPlan[] = JSON.parse(saved);
        return parsed.map((p) => {
          let vDays = p.validityDays;
          if (p.mealsTotal === 5 || p.days === 5 || p.id.includes('5-day')) vDays = 8;
          else if (p.mealsTotal === 10 || p.days === 10 || p.id.includes('10-day')) vDays = 15;
          else if (p.mealsTotal === 20 || p.days === 20 || p.id.includes('20-day') || p.persons >= 2) vDays = 30;
          return { ...p, validityDays: vDays || 30 };
        });
      }
      return MEAL_PLANS;
    } catch {
      return MEAL_PLANS;
    }
  });

  // Dynamic Menu Items (dishes, sequence order, additions/deletions, and photos editable via Back Office)
  const [menuItems, setMenuItems] = useState<MealItem[]>(() => {
    try {
      const savedSettingsRaw = localStorage.getItem('chillhealthy_settings');
      const savedOutIds: string[] = savedSettingsRaw
        ? JSON.parse(savedSettingsRaw)?.outOfStockDishes || []
        : [];
      const saved = localStorage.getItem('chillhealthy_menu_v2');
      if (saved) {
        const parsed: MealItem[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sorted = reconcileMenuWithOutOfStockList(parsed, savedOutIds);
          localStorage.setItem('chillhealthy_menu_v2', JSON.stringify(sorted));
          return sorted;
        }
      }
      const initial = reconcileMenuWithOutOfStockList(MEAL_ITEMS, savedOutIds);
      localStorage.setItem('chillhealthy_menu_v2', JSON.stringify(initial));
      return initial;
    } catch {
      return sortMenuItemsOutOfStockLast(MEAL_ITEMS);
    }
  });

  // Member Accounts (automatically purges deleted legacy demo accounts: Marcus, Agnes Lim, uuu)
  const [members, setMembers] = useState<MemberAccount[]>(() => {
    try {
      const savedDeletedRaw = localStorage.getItem('chillhealthy_deleted_members');
      const savedDeleted: string[] = savedDeletedRaw ? JSON.parse(savedDeletedRaw) : [];
      const saved = localStorage.getItem('chillhealthy_members');
      if (saved) {
        const parsed: MemberAccount[] = JSON.parse(saved);
        const cleaned = filterOutDeletedMembers(parsed, savedDeleted).map((m) => ({
          ...m,
          memberNumber: m.memberNumber || m.phone,
          password: m.password && m.password !== 'password123' ? m.password : '123456',
        }));
        localStorage.setItem('chillhealthy_members', JSON.stringify(cleaned));
        return cleaned;
      }
      return INITIAL_MEMBERS;
    } catch {
      return INITIAL_MEMBERS;
    }
  });

  // Current Logged-in Member (defaults to null - customers must register to log in)
  const [currentMember, setCurrentMember] = useState<MemberAccount | null>(() => {
    try {
      const savedDeletedRaw = localStorage.getItem('chillhealthy_deleted_members');
      const savedDeleted: string[] = savedDeletedRaw ? JSON.parse(savedDeletedRaw) : [];
      const saved = localStorage.getItem('chillhealthy_current_member');
      if (saved && saved !== 'null') {
        const parsed: MemberAccount = JSON.parse(saved);
        if (!parsed || isLegacyDeletedSeedAccount(parsed) || filterOutDeletedMembers([parsed], savedDeleted).length === 0) {
          localStorage.removeItem('chillhealthy_current_member');
          return null;
        }
        return {
          ...parsed,
          memberNumber: parsed.memberNumber || parsed.phone,
          password: parsed.password && parsed.password !== 'password123' ? parsed.password : '123456',
        };
      }
      return null;
    } catch {
      return null;
    }
  });

  // Daily Meal Redemptions (automatically purges deleted legacy demo orders: red-101, red-102, red-103, CH-261007-6834)
  const [redemptions, setRedemptions] = useState<MealRedemption[]>(() => {
    try {
      const savedDelMemRaw = localStorage.getItem('chillhealthy_deleted_members');
      const savedDelMem: string[] = savedDelMemRaw ? JSON.parse(savedDelMemRaw) : [];
      const savedDelRedRaw = localStorage.getItem('chillhealthy_deleted_redemptions');
      const savedDelRed: string[] = savedDelRedRaw ? JSON.parse(savedDelRedRaw) : [];
      const saved = localStorage.getItem('chillhealthy_redemptions');
      if (saved) {
        const parsed: MealRedemption[] = JSON.parse(saved);
        const cleaned = filterOutDeletedRedemptions(parsed, savedDelRed, savedDelMem);
        localStorage.setItem('chillhealthy_redemptions', JSON.stringify(cleaned));
        return cleaned;
      }
      return INITIAL_REDEMPTIONS;
    } catch {
      return INITIAL_REDEMPTIONS;
    }
  });

  // Cart state persisted with localStorage (purges any legacy standalone upsize items)
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('chillhealthy_cart');
      if (!saved) return [];
      const parsed: CartItem[] = JSON.parse(saved);
      // Ensure no standalone upsize items exist
      const hasPlan = parsed.some((i) => i.type === 'plan' || Boolean(i.planDetails));
      return parsed.filter((i) => {
        if (i.cartItemId.startsWith('upsize-')) return false;
        if (!hasPlan && i.title.toLowerCase().includes('upsize')) return false;
        return true;
      });
    } catch {
      return [];
    }
  });

  // Audit records of deleted meal orders and automatic quota refunds
  const [refundRecords, setRefundRecords] = useState<MealDeletionRefundRecord[]>(() => {
    try {
      const saved = localStorage.getItem('chillhealthy_refund_records');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Modals visibility
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isCalorieModalOpen, setIsCalorieModalOpen] = useState(false);
  const [selectedMealForDetail, setSelectedMealForDetail] = useState<MealItem | null>(null);
  const [isMemberPortalOpen, setIsMemberPortalOpen] = useState(false);
  const [isBackOfficeOpen, setIsBackOfficeOpen] = useState(false);
  const [backOfficeTab, setBackOfficeTab] = useState<'settings' | 'packages' | 'menu' | 'redemptions' | 'members'>('settings');

  // Urge to buy a plan before ordering ala carte for registered members
  const [isUrgePlanModalOpen, setIsUrgePlanModalOpen] = useState(false);
  const [pendingAlaCarteItem, setPendingAlaCarteItem] = useState<CartItem | null>(null);
  const [justRegisteredMember, setJustRegisteredMember] = useState(false);

  // Collapsible homepage sections (order guide, brand story, instagram & reviews, delivery zones)
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    'order-guide': false,
    'story': false,
    'instagram': false,
    'delivery': false,
  });

  const toggleSection = (id: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleExpandAllSections = (expand: boolean) => {
    setExpandedSections({
      'order-guide': expand,
      'story': expand,
      'instagram': expand,
      'delivery': expand,
    });
  };

  // Persistence Effects
  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_language', language);
    } catch {
      // ignore
    }
  }, [language]);

  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_settings', JSON.stringify(siteSettings));
    } catch {
      // ignore
    }
  }, [siteSettings]);

  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_packages_v3', JSON.stringify(packages));
    } catch {
      // ignore
    }
  }, [packages]);

  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_menu_v2', JSON.stringify(menuItems));
    } catch {
      // ignore
    }
  }, [menuItems]);

  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_members', JSON.stringify(members));
    } catch {
      // ignore
    }
  }, [members]);

  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_current_member', JSON.stringify(currentMember));
    } catch {
      // ignore
    }
  }, [currentMember]);

  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_redemptions', JSON.stringify(redemptions));
    } catch {
      // ignore
    }
  }, [redemptions]);

  useEffect(() => {
    try {
      localStorage.setItem('chillhealthy_cart', JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  // Hard refresh all state slices directly from localStorage
  const reloadAllFromLocalStorage = React.useCallback(() => {
    try {
      const savedSettings = localStorage.getItem('chillhealthy_settings');
      if (savedSettings) {
        const parsedSettings = JSON.parse(savedSettings);
        setSiteSettings((prev) => ({
          ...DEFAULT_SITE_SETTINGS,
          ...prev,
          ...parsedSettings,
        }));
      }

      const savedPackages =
        localStorage.getItem('chillhealthy_packages_v3') ||
        localStorage.getItem('chillhealthy_packages');
      if (savedPackages) {
        const parsedPackages: MealPlan[] = JSON.parse(savedPackages);
        if (Array.isArray(parsedPackages) && parsedPackages.length > 0) {
          setPackages(parsedPackages);
        }
      }

      const savedMenu = localStorage.getItem('chillhealthy_menu_v2');
      if (savedMenu) {
        const parsedMenu: MealItem[] = JSON.parse(savedMenu);
        if (Array.isArray(parsedMenu) && parsedMenu.length > 0) {
          setMenuItems(parsedMenu);
          setSelectedMealForDetail((prev) => {
            if (!prev) return null;
            return parsedMenu.find((m) => m.id === prev.id) || prev;
          });
        }
      }

      const savedDeletedRaw = localStorage.getItem('chillhealthy_deleted_members');
      const savedDeleted: string[] = savedDeletedRaw ? JSON.parse(savedDeletedRaw) : [];

      const savedMembers = localStorage.getItem('chillhealthy_members');
      let latestMembers: MemberAccount[] | null = null;
      if (savedMembers) {
        const parsedMembers: MemberAccount[] = JSON.parse(savedMembers);
        if (Array.isArray(parsedMembers)) {
          latestMembers = filterOutDeletedMembers(parsedMembers, savedDeleted);
          setMembers(latestMembers);
        }
      }

      const savedCurrentMember = localStorage.getItem('chillhealthy_current_member');
      if (savedCurrentMember && savedCurrentMember !== 'null') {
        const parsedCur: MemberAccount = JSON.parse(savedCurrentMember);
        if (
          parsedCur &&
          parsedCur.id &&
          !isLegacyDeletedSeedAccount(parsedCur) &&
          filterOutDeletedMembers([parsedCur], savedDeleted).length > 0
        ) {
          const syncedCur =
            latestMembers?.find((m) => doesMemberMatchLoginInput(m, parsedCur.phone || parsedCur.id)) || parsedCur;
          setCurrentMember(syncedCur);
        } else {
          localStorage.removeItem('chillhealthy_current_member');
          setCurrentMember(null);
        }
      } else if (latestMembers) {
        setCurrentMember((prev) => {
          if (!prev) return null;
          if (isLegacyDeletedSeedAccount(prev) || filterOutDeletedMembers([prev], savedDeleted).length === 0) {
            return null;
          }
          return (
            latestMembers!.find((m) => doesMemberMatchLoginInput(m, prev.phone || prev.id)) || null
          );
        });
      }

      const savedDeletedRedRaw = localStorage.getItem('chillhealthy_deleted_redemptions');
      const savedDeletedRed: string[] = savedDeletedRedRaw ? JSON.parse(savedDeletedRedRaw) : [];

      const savedRedemptions = localStorage.getItem('chillhealthy_redemptions');
      if (savedRedemptions) {
        const parsedRedemptions: MealRedemption[] = JSON.parse(savedRedemptions);
        if (Array.isArray(parsedRedemptions)) {
          const cleanedRedemptions = filterOutDeletedRedemptions(
            parsedRedemptions,
            savedDeletedRed,
            savedDeleted
          );
          localStorage.setItem('chillhealthy_redemptions', JSON.stringify(cleanedRedemptions));
          setRedemptions(cleanedRedemptions);
        }
      }

      const savedRefunds = localStorage.getItem('chillhealthy_refund_records');
      if (savedRefunds) {
        const parsedRefunds: MealDeletionRefundRecord[] = JSON.parse(savedRefunds);
        if (Array.isArray(parsedRefunds)) {
          setRefundRecords(parsedRefunds);
        }
      }

      const savedCart = localStorage.getItem('chillhealthy_cart');
      if (savedCart) {
        const parsedCart: CartItem[] = JSON.parse(savedCart);
        if (Array.isArray(parsedCart)) {
          setCart(parsedCart);
        }
      }
    } catch {
      // ignore malformed storage entries
    }
  }, []);

  // Apply incoming real-time cross-device store payload (from Express SSE / REST / BroadcastChannel)
  const applyRemoteSyncPayload = React.useCallback((payload: SyncStorePayload) => {
    try {
      const incomingMenu =
        Array.isArray(payload.menuItems) && payload.menuItems.length > 0
          ? payload.menuItems
          : null;
      const incomingSettings =
        payload.siteSettings && typeof payload.siteSettings === 'object'
          ? payload.siteSettings
          : null;

      if (incomingMenu) {
        const outIds = incomingSettings?.outOfStockDishes;
        const syncedMenu = sortMenuItemsOutOfStockLast(incomingMenu, outIds);

        setMenuItems(syncedMenu);
        localStorage.setItem('chillhealthy_menu_v2', JSON.stringify(syncedMenu));
        setSelectedMealForDetail((prev) => {
          if (!prev) return null;
          return syncedMenu.find((m) => m.id === prev.id) || prev;
        });
      }

      if (incomingSettings) {
        const derivedOutIds = incomingMenu
          ? incomingMenu
              .filter((m) => Boolean(m.isOutOfStock) || incomingSettings.outOfStockDishes?.includes(m.id))
              .map((m) => m.id)
          : incomingSettings.outOfStockDishes;

        setSiteSettings((prev) => {
          const incomingQr = isValidCustomQrUrl(incomingSettings.paymentQrUrl)
            ? incomingSettings.paymentQrUrl!
            : '';
          const prevQr = isValidCustomQrUrl(prev.paymentQrUrl) ? prev.paymentQrUrl : '';
          let localBackupQr = '';
          try {
            const c1 = localStorage.getItem('chillhealthy_duitnow_qr_custom');
            const c2 = localStorage.getItem('chillhealthy_qr_photo_backup');
            if (isValidCustomQrUrl(c1)) localBackupQr = c1!;
            else if (isValidCustomQrUrl(c2)) localBackupQr = c2!;
          } catch {}

          const resolvedQr = payload.clearPaymentQr
            ? ''
            : incomingQr || prevQr || localBackupQr;

          const next: SiteSettings = {
            ...prev,
            ...incomingSettings,
            paymentQrUrl: resolvedQr,
            paymentBankName:
              incomingSettings.paymentBankName &&
              (incomingSettings.paymentBankName.includes('HLB') ||
                incomingSettings.paymentBankName.includes('Hong Leong'))
                ? 'DuitNow QR'
                : incomingSettings.paymentBankName || 'DuitNow QR',
            paymentMerchantName:
              !incomingSettings.paymentMerchantName ||
              incomingSettings.paymentMerchantName === 'Chill Healthy Trading'
                ? DEFAULT_SITE_SETTINGS.paymentMerchantName
                : incomingSettings.paymentMerchantName,
            ...(Array.isArray(derivedOutIds) ? { outOfStockDishes: derivedOutIds } : {}),
          };
          try {
            localStorage.setItem('chillhealthy_settings', JSON.stringify(next));
            if (resolvedQr) {
              localStorage.setItem('chillhealthy_duitnow_qr_custom', resolvedQr);
              localStorage.setItem('chillhealthy_qr_photo_backup', resolvedQr);
              window.dispatchEvent(new CustomEvent('chillhealthy_qr_updated'));
            }
          } catch {}

          // If this browser had a valid attached QR photo that the incoming payload was missing, self-heal the cloud store
          if (!incomingQr && resolvedQr && !payload.clearPaymentQr) {
            const lastQrHeal = lastServerHealAttemptByKey.get('qr_heal') || 0;
            if (Date.now() - lastQrHeal > 15000) {
              lastServerHealAttemptByKey.set('qr_heal', Date.now());
              void pushSyncStore({ siteSettings: next });
            }
          }
          return next;
        });
      }

      if (Array.isArray(payload.packages) && payload.packages.length > 0) {
        setPackages(payload.packages);
        localStorage.setItem('chillhealthy_packages_v3', JSON.stringify(payload.packages));
      }

      const serverDeletedIds: string[] = Array.isArray(payload.deletedMemberIds)
        ? payload.deletedMemberIds
        : payload.deletedMemberId
        ? [payload.deletedMemberId]
        : [];

      if (serverDeletedIds.length > 0) {
        try {
          localStorage.setItem('chillhealthy_deleted_members', JSON.stringify(serverDeletedIds));
        } catch {}
      }

      if (Array.isArray(payload.members) || Array.isArray(payload.redemptions) || payload.upsertMember) {
        const rawIncomingMembers = [
          ...(Array.isArray(payload.members) ? payload.members : []),
          ...(payload.upsertMember ? [payload.upsertMember] : []),
        ];
        const authoritativeServerMembers = filterOutDeletedMembers(
          rawIncomingMembers,
          serverDeletedIds
        );

        const rawIncomingRedsForMembers = [
          ...(Array.isArray(payload.redemptions) ? payload.redemptions : []),
          ...(payload.upsertRedemption ? [payload.upsertRedemption] : []),
        ];

        setMembers((prev) => {
          // Preserve all non-deleted local members (never wipe out registered accounts after 30 seconds!)
          const validLocalMembers = filterOutDeletedMembers(prev, serverDeletedIds);

          let savedCurMember: MemberAccount | null = null;
          try {
            const rawCur = localStorage.getItem('chillhealthy_current_member');
            if (rawCur && rawCur !== 'null') {
              const parsedCur = JSON.parse(rawCur) as MemberAccount;
              if (
                parsedCur &&
                !isLegacyDeletedSeedAccount(parsedCur) &&
                filterOutDeletedMembers([parsedCur], serverDeletedIds).length > 0
              ) {
                savedCurMember = parsedCur;
              }
            }
          } catch {}

          const mergedMembers = mergeMembersLists(
            authoritativeServerMembers,
            validLocalMembers,
            savedCurMember,
            serverDeletedIds
          );

          const resolved = reconcileMembersFromRedemptions(
            mergedMembers,
            rawIncomingRedsForMembers,
            serverDeletedIds
          );

          try {
            localStorage.setItem('chillhealthy_members', JSON.stringify(resolved));
          } catch {}

          // If this browser has a valid non-deleted member (or activePackage) that the server payload is missing,
          // push it directly to /api/sync (with a 10-second per-signature cooldown to avoid loops and 0 Firestore quota)
          const serverMemberByKey = new Map<string, MemberAccount>();
          for (const sm of authoritativeServerMembers) {
            const k = getMemberCanonicalKey(sm);
            if (k) serverMemberByKey.set(k, sm);
          }

          const unsyncedLocalMembers = resolved.filter((lm) => {
            const k = getMemberCanonicalKey(lm);
            if (!k) return false;
            const sm = serverMemberByKey.get(k);
            if (!sm) return true;
            if (lm.activePackage && !sm.activePackage) return true;
            if (
              lm.activePackage?.signupOrderNo &&
              lm.activePackage.signupOrderNo !== sm.activePackage?.signupOrderNo
            ) {
              return true;
            }
            return false;
          });

          if (unsyncedLocalMembers.length > 0) {
            const batchSig = unsyncedLocalMembers
              .map(
                (m) =>
                  `${getMemberCanonicalKey(m)}:${m.activePackage?.signupOrderNo || 'none'}:${
                    m.activePackage?.adminConfirmed ? '1' : '0'
                  }`
              )
              .sort()
              .join('|');
            const nowMs = Date.now();
            const lastAttempt = lastServerHealAttemptByKey.get(batchSig) || 0;
            if (nowMs - lastAttempt > 15000) {
              lastServerHealAttemptByKey.set(batchSig, nowMs);
              for (const um of unsyncedLocalMembers) {
                const mKey = buildMemberSyncKey(um.phone || um.memberNumber || um.id);
                if (mKey) {
                  void upsertMemberKeySyncData(mKey, { member: um });
                }
              }
              void pushSyncStore({
                upsertMember: unsyncedLocalMembers[0],
                members: resolved,
              });
            }
          }

          setCurrentMember((curPrev) => {
            const candidate = curPrev || savedCurMember;
            if (!candidate) return null;
            if (
              isLegacyDeletedSeedAccount(candidate) ||
              filterOutDeletedMembers([candidate], serverDeletedIds).length === 0
            ) {
              try {
                localStorage.removeItem('chillhealthy_current_member');
              } catch {}
              return null;
            }
            const updatedCur = resolved.find((m) =>
              doesMemberMatchLoginInput(m, candidate.phone || candidate.id)
            );
            if (updatedCur) {
              try {
                localStorage.setItem('chillhealthy_current_member', JSON.stringify(updatedCur));
              } catch {}
              return updatedCur;
            }
            return candidate;
          });

          return resolved;
        });
      }

      const serverDeletedRedemptionIds: string[] = Array.isArray(payload.deletedRedemptionIds)
        ? payload.deletedRedemptionIds
        : payload.deletedRedemptionId
        ? [payload.deletedRedemptionId]
        : [];

      if (serverDeletedRedemptionIds.length > 0) {
        try {
          localStorage.setItem(
            'chillhealthy_deleted_redemptions',
            JSON.stringify(serverDeletedRedemptionIds)
          );
        } catch {}
      }

      if (
        Array.isArray(payload.redemptions) ||
        payload.upsertRedemption ||
        Array.isArray(payload.members)
      ) {
        const rawIncomingReds = [
          ...(Array.isArray(payload.redemptions) ? payload.redemptions : []),
          ...(payload.upsertRedemption ? [payload.upsertRedemption] : []),
        ];
        const cleanRedemptions = filterOutDeletedRedemptions(
          rawIncomingReds,
          serverDeletedRedemptionIds,
          serverDeletedIds
        );
        setRedemptions((prevReds) => {
          const cleanPrevReds = filterOutDeletedRedemptions(
            prevReds,
            serverDeletedRedemptionIds,
            serverDeletedIds
          );

          const map = new Map<string, MealRedemption>();
          // Keep non-deleted existing redemptions and merge incoming server redemptions
          for (const r of cleanPrevReds) {
            if (r && r.id) map.set(r.id, r);
          }
          for (const r of cleanRedemptions) {
            if (r && r.id) {
              const prev = map.get(r.id);
              map.set(r.id, prev ? mergeSingleRedemption(prev, r) : r);
            }
          }

          let activeMembersSnapshot: MemberAccount[] = [];
          try {
            const rawSavedMembers = localStorage.getItem('chillhealthy_members');
            if (rawSavedMembers) {
              activeMembersSnapshot = JSON.parse(rawSavedMembers);
            }
          } catch {}
          if (Array.isArray(payload.members) && payload.members.length > 0) {
            activeMembersSnapshot = mergeMembersLists(
              activeMembersSnapshot,
              payload.members,
              null,
              serverDeletedIds
            );
          }

          const resolvedReds = reconcileRedemptionsFromMembers(
            activeMembersSnapshot,
            Array.from(map.values()),
            serverDeletedRedemptionIds
          );

          try {
            localStorage.setItem('chillhealthy_redemptions', JSON.stringify(resolvedReds));
          } catch {}

          // If local redemptions contain a valid non-deleted order not yet in server payload.redemptions, heal Firestore & /api/sync once
          if (Array.isArray(payload.redemptions)) {
            const serverRedIds = new Set(cleanRedemptions.map((r) => r.id).filter(Boolean));
            const unsyncedRed = resolvedReds.find((r) => r && r.id && !serverRedIds.has(r.id));
            if (unsyncedRed) {
              const sig = `red:${unsyncedRed.id}`;
              const nowMs = Date.now();
              const lastAttempt = lastServerHealAttemptByKey.get(sig) || 0;
              if (nowMs - lastAttempt > 15000) {
                lastServerHealAttemptByKey.set(sig, nowMs);
                void pushSyncStore({
                  upsertRedemption: unsyncedRed,
                  redemptions: resolvedReds,
                });
              }
            }
          }

          return resolvedReds;
        });
      }

      if (Array.isArray(payload.refundRecords)) {
        setRefundRecords(payload.refundRecords);
        localStorage.setItem('chillhealthy_refund_records', JSON.stringify(payload.refundRecords));
      }
    } catch {
      // ignore
    }
  }, []);

  // Subscribe to real-time cross-device & cross-tab updates (Firestore onSnapshot + SSE + BroadcastChannel + Visibility)
  useEffect(() => {
    const unsubscribe = subscribeToRealTimeSync((payload) => {
      applyRemoteSyncPayload(payload);
    });
    return () => unsubscribe();
  }, [applyRemoteSyncPayload]);

  // One-time automatic localStorage-to-Firestore migration on app load so any pre-deployment accounts
  // sitting in a browser's localStorage (e.g. 01151205600, 0126086689) are normalized and uploaded to Firestore if missing.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const remoteStore = await fetchSyncStore(true);
        if (cancelled) return;
        if (remoteStore) {
          applyRemoteSyncPayload(remoteStore);
        }

        const remoteDelIds = remoteStore?.deletedMemberIds || [];
        let localStoredMembers: MemberAccount[] = [];
        try {
          const rawM = localStorage.getItem('chillhealthy_members');
          if (rawM) localStoredMembers = JSON.parse(rawM);
          const rawCur = localStorage.getItem('chillhealthy_current_member');
          if (rawCur && rawCur !== 'null') {
            const parsedCur = JSON.parse(rawCur) as MemberAccount;
            if (parsedCur) localStoredMembers = [...localStoredMembers, parsedCur];
          }
        } catch {}

        const validLocal = filterOutDeletedMembers(localStoredMembers, remoteDelIds).map((m) => {
          const normP =
            normalizeMalaysianPhone(m.phone || m.memberNumber || m.id || '') ||
            String(m.phone || '');
          return {
            ...m,
            id: !m.id || normalizeMalaysianPhone(m.id) === normP ? normP : String(m.id),
            phone: normP,
            memberNumber: normP,
          };
        });

        if (validLocal.length === 0) return;

        const remoteMembers = filterOutDeletedMembers(remoteStore?.members || [], remoteDelIds);
        const remoteByKey = new Map<string, MemberAccount>();
        for (const rm of remoteMembers) {
          const k = getMemberCanonicalKey(rm);
          if (k) remoteByKey.set(k, rm);
        }

        const missingInFirestore = validLocal.filter((lm) => {
          const k = getMemberCanonicalKey(lm);
          return k && !remoteByKey.has(k);
        });

        if (missingInFirestore.length > 0) {
          const mergedAll = mergeMembersLists(remoteMembers, validLocal, null, remoteDelIds);
          for (const m of missingInFirestore) {
            const key = buildMemberSyncKey(m.phone || m.memberNumber || m.id);
            if (key) {
              void upsertMemberKeySyncData(key, { member: m });
            }
          }
          await pushSyncStore({
            upsertMember: missingInFirestore[0],
            members: mergedAll,
          });
        }
      } catch {
        // ignore migration error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyRemoteSyncPayload]);

  // Subscribe to real-time Supabase key-based synchronization (`sync_key` = member phone / member ID)
  // so any device logged into the same account synchronizes member profile, package balance, bookings, and cart within 1 second
  const currentMemberSyncKey = currentMember
    ? buildMemberSyncKey(currentMember.phone || currentMember.memberNumber || currentMember.id)
    : '';

  useEffect(() => {
    if (!currentMemberSyncKey) return;

    const unsubscribeMemberKey = subscribeToMemberKeySync(currentMemberSyncKey, (keyPayload) => {
      if (keyPayload.member && !isLegacyDeletedSeedAccount(keyPayload.member)) {
        const incomingMember = keyPayload.member;
        setMembers((prev) => {
          const merged = mergeMembersLists(prev, [incomingMember], incomingMember);
          try {
            localStorage.setItem('chillhealthy_members', JSON.stringify(merged));
          } catch {}
          return merged;
        });
        setCurrentMember((prevCur) => {
          if (!prevCur) return incomingMember;
          const mergedList = mergeMembersLists([prevCur], [incomingMember], incomingMember);
          const resolvedCur = mergedList[0] || incomingMember;
          try {
            localStorage.setItem('chillhealthy_current_member', JSON.stringify(resolvedCur));
          } catch {}
          return resolvedCur;
        });
      }

      if (Array.isArray(keyPayload.cart)) {
        setCart((prevCart) => {
          if (JSON.stringify(prevCart) === JSON.stringify(keyPayload.cart)) return prevCart;
          try {
            localStorage.setItem('chillhealthy_cart', JSON.stringify(keyPayload.cart));
          } catch {}
          return keyPayload.cart!;
        });
      }

      if (
        (Array.isArray(keyPayload.redemptions) && keyPayload.redemptions.length > 0) ||
        keyPayload.member
      ) {
        setRedemptions((prevReds) => {
          let storedDeletedRedIds: string[] = [];
          try {
            const rawDel = localStorage.getItem('chillhealthy_deleted_redemptions');
            if (rawDel) storedDeletedRedIds = JSON.parse(rawDel);
          } catch {}

          const map = new Map<string, MealRedemption>();
          for (const r of prevReds) {
            if (r && r.id) map.set(r.id, r);
          }
          for (const r of keyPayload.redemptions || []) {
            if (r && r.id) {
              const existing = map.get(r.id);
              map.set(r.id, existing ? mergeSingleRedemption(existing, r) : r);
            }
          }
          const cleanReds = filterOutDeletedRedemptions(
            Array.from(map.values()),
            storedDeletedRedIds
          );
          const nextReds = keyPayload.member
            ? reconcileRedemptionsFromMembers(
                [keyPayload.member],
                cleanReds,
                storedDeletedRedIds
              )
            : cleanReds;
          try {
            localStorage.setItem('chillhealthy_redemptions', JSON.stringify(nextReds));
          } catch {}
          return nextReds;
        });
      }
    });

    return () => unsubscribeMemberKey();
  }, [currentMemberSyncKey]);

  // Whenever Member Portal or Back Office opens, immediately pull the latest online synchronization
  useEffect(() => {
    if (isBackOfficeOpen || isMemberPortalOpen) {
      void fetchSyncStore().then((fetched) => {
        if (fetched) {
          applyRemoteSyncPayload(fetched);
        }
      });
    }
  }, [isBackOfficeOpen, isMemberPortalOpen, applyRemoteSyncPayload]);

  // Synchronize localStorage data, push/pull server state, and broadcast storage events across all open application tabs & devices
  const handleSynchronizeData = React.useCallback(() => {
    try {
      const outOfStockIds = menuItems.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
      const customQr = localStorage.getItem('chillhealthy_duitnow_qr_custom') || '';
      const resolvedQr =
        siteSettings.paymentQrUrl && siteSettings.paymentQrUrl !== '/duitnow-qr-chillhealthy.svg'
          ? siteSettings.paymentQrUrl
          : customQr && customQr !== '/duitnow-qr-chillhealthy.svg'
          ? customQr
          : '';

      const syncedSettings: SiteSettings = {
        ...siteSettings,
        paymentQrUrl: resolvedQr,
        paymentBankName: 'DuitNow QR',
        outOfStockDishes: outOfStockIds,
      };

      const savedDelMemRaw = localStorage.getItem('chillhealthy_deleted_members');
      const savedDelMem: string[] = savedDelMemRaw ? JSON.parse(savedDelMemRaw) : [];
      const savedDelRedRaw = localStorage.getItem('chillhealthy_deleted_redemptions');
      const savedDelRed: string[] = savedDelRedRaw ? JSON.parse(savedDelRedRaw) : [];

      const cleanedMembers = filterOutDeletedMembers(members, savedDelMem);
      const cleanedRedemptions = filterOutDeletedRedemptions(redemptions, savedDelRed, savedDelMem);

      try {
        localStorage.setItem('chillhealthy_settings', JSON.stringify(syncedSettings));
        if (resolvedQr) {
          localStorage.setItem('chillhealthy_duitnow_qr_custom', resolvedQr);
        }
        localStorage.setItem('chillhealthy_members', JSON.stringify(cleanedMembers));
        localStorage.setItem('chillhealthy_redemptions', JSON.stringify(cleanedRedemptions));
      } catch {}

      const storageKeys: Array<{ key: string; fallback: unknown }> = [
        { key: 'chillhealthy_settings', fallback: syncedSettings },
        { key: 'chillhealthy_packages_v3', fallback: packages },
        { key: 'chillhealthy_menu_v2', fallback: menuItems },
        { key: 'chillhealthy_members', fallback: cleanedMembers },
        { key: 'chillhealthy_current_member', fallback: currentMember },
        { key: 'chillhealthy_redemptions', fallback: cleanedRedemptions },
        { key: 'chillhealthy_refund_records', fallback: refundRecords },
        { key: 'chillhealthy_cart', fallback: cart },
      ];

      // Ensure every key exists in localStorage
      storageKeys.forEach(({ key, fallback }) => {
        const raw = localStorage.getItem(key);
        if (raw === null && fallback !== undefined) {
          try {
            localStorage.setItem(key, JSON.stringify(fallback));
          } catch {}
        }
      });

      // Perform hard refresh of React state from localStorage
      reloadAllFromLocalStorage();

      // Read latest localStorage values and synchronize with the online server store across all devices worldwide
      const latestSettingsRaw = localStorage.getItem('chillhealthy_settings');
      const latestPackagesRaw = localStorage.getItem('chillhealthy_packages_v3');
      const latestMenuRaw = localStorage.getItem('chillhealthy_menu_v2');
      const latestMembersRaw = localStorage.getItem('chillhealthy_members');
      const latestRedemptionsRaw = localStorage.getItem('chillhealthy_redemptions');
      const latestRefundsRaw = localStorage.getItem('chillhealthy_refund_records');

      const parsedLocalSettings: SiteSettings = latestSettingsRaw
        ? {
            ...syncedSettings,
            ...JSON.parse(latestSettingsRaw),
            paymentQrUrl:
              resolvedQr ||
              (JSON.parse(latestSettingsRaw)?.paymentQrUrl !== '/duitnow-qr-chillhealthy.svg'
                ? JSON.parse(latestSettingsRaw)?.paymentQrUrl
                : ''),
          }
        : syncedSettings;

      const parsedLocalMembers: MemberAccount[] = latestMembersRaw
        ? filterOutDeletedMembers(JSON.parse(latestMembersRaw), savedDelMem)
        : cleanedMembers;
      const parsedLocalRedemptions: MealRedemption[] = latestRedemptionsRaw
        ? filterOutDeletedRedemptions(JSON.parse(latestRedemptionsRaw), savedDelRed, savedDelMem)
        : cleanedRedemptions;

      // First pull latest online server state so new customer registrations/orders from other devices are merged immediately
      void fetchSyncStore(false).then((remoteBeforePush) => {
        if (remoteBeforePush) {
          applyRemoteSyncPayload(remoteBeforePush);
        }
        const mergedMembersToPush = remoteBeforePush?.members
          ? mergeMembersLists(remoteBeforePush.members, parsedLocalMembers, currentMember, savedDelMem)
          : parsedLocalMembers;
        void pushSyncStore({
          siteSettings: parsedLocalSettings,
          packages: latestPackagesRaw ? JSON.parse(latestPackagesRaw) : packages,
          menuItems: latestMenuRaw ? JSON.parse(latestMenuRaw) : menuItems,
          members: mergedMembersToPush,
          redemptions: parsedLocalRedemptions,
          refundRecords: latestRefundsRaw ? JSON.parse(latestRefundsRaw) : refundRecords,
          forceBroadcast: true,
        }).then((serverStore) => {
          if (serverStore) {
            applyRemoteSyncPayload(serverStore);
          }
        });
      });

      // Update sync timestamp in localStorage to trigger native StorageEvent across all other tabs
      const syncTimestamp = new Date().toISOString();
      localStorage.setItem('chillhealthy_last_sync', syncTimestamp);

      // Dispatch StorageEvent for each key and the sync signal so all listeners react immediately
      storageKeys.forEach(({ key }) => {
        const val = localStorage.getItem(key);
        window.dispatchEvent(
          new StorageEvent('storage', {
            key,
            newValue: val,
            storageArea: localStorage,
          })
        );
      });
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'chillhealthy_last_sync',
          newValue: syncTimestamp,
          storageArea: localStorage,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [
    siteSettings,
    packages,
    menuItems,
    members,
    currentMember,
    redemptions,
    refundRecords,
    cart,
    reloadAllFromLocalStorage,
    applyRemoteSyncPayload,
  ]);

  // Synchronize out-of-stock menu updates, confirmed packages, settings, and redemptions across tabs/windows/devices in real time
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (!e.key || e.key === 'chillhealthy_last_sync') {
        reloadAllFromLocalStorage();
        return;
      }
      if (e.key === 'chillhealthy_settings' && e.newValue) {
        try {
          const parsed: SiteSettings = JSON.parse(e.newValue);
          if (parsed && typeof parsed === 'object') {
            setSiteSettings((prev) => ({ ...prev, ...parsed }));
            if (Array.isArray(parsed.outOfStockDishes)) {
              const outSet = new Set(parsed.outOfStockDishes);
              setMenuItems((prevMenu) =>
                prevMenu.map((m) => ({
                  ...m,
                  isOutOfStock: outSet.has(m.id),
                }))
              );
            }
          }
        } catch {}
      }
      if ((e.key === 'chillhealthy_packages_v3' || e.key === 'chillhealthy_packages') && e.newValue) {
        try {
          const parsed: MealPlan[] = JSON.parse(e.newValue);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setPackages(parsed);
          }
        } catch {}
      }
      if (e.key === 'chillhealthy_menu_v2' && e.newValue) {
        try {
          const parsed: MealItem[] = JSON.parse(e.newValue);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMenuItems(parsed);
            if (selectedMealForDetail) {
              const updated = parsed.find((m) => m.id === selectedMealForDetail.id);
              if (updated) setSelectedMealForDetail(updated);
            }
          }
        } catch {}
      }
      if (e.key === 'chillhealthy_members' && e.newValue) {
        try {
          const parsed: MemberAccount[] = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setMembers(parsed);
            if (currentMember) {
              const cleanCurPhone = (currentMember.phone || '').replace(/\D/g, '');
              const updated = parsed.find(
                (m) =>
                  m.id === currentMember.id ||
                  (cleanCurPhone && (m.phone || '').replace(/\D/g, '') === cleanCurPhone)
              );
              if (updated) setCurrentMember(updated);
            }
          }
        } catch {}
      }
      if (e.key === 'chillhealthy_redemptions' && e.newValue) {
        try {
          const parsed: MealRedemption[] = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setRedemptions(parsed);
          }
        } catch {}
      }
      if (e.key === 'chillhealthy_refund_records' && e.newValue) {
        try {
          const parsed: MealDeletionRefundRecord[] = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setRefundRecords(parsed);
          }
        } catch {}
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [currentMember, selectedMealForDetail, reloadAllFromLocalStorage]);

  // Evaluate package expirations against current date and suspended dates
  useEffect(() => {
    const suspended = siteSettings.disabledDeliveryDates || [];
    let membersChanged = false;
    const evaluatedMembers = members.map((m) => {
      const { updatedMember, didBurn } = evaluateSeparatePackageOrdersExpiration(m, suspended);
      if (didBurn) membersChanged = true;
      return updatedMember;
    });

    if (membersChanged) {
      setMembers(evaluatedMembers);
      if (currentMember) {
        const foundCur = evaluatedMembers.find((m) => m.id === currentMember.id);
        if (foundCur) setCurrentMember(foundCur);
      }
    }
  }, [siteSettings.disabledDeliveryDates]);

  // One-time non-destructive reconciliation: restore Portion Upsize metadata (e.g. RM398 + RM100 = RM498)
  // for any member whose recorded plan price or checkout Package Subscription order indicates an upsize.
  useEffect(() => {
    if (!members || members.length === 0) return;
    const suspended = siteSettings.disabledDeliveryDates || [];
    let anyChanged = false;
    const updatedMembersList = members.map((m) => {
      const res = reconcileMemberUpsizeFromRedemptions(m, redemptions, packages, suspended);
      if (res.changed) {
        anyChanged = true;
        return {
          ...res.member,
          updatedAt: new Date().toISOString(),
        };
      }
      return m;
    });

    if (anyChanged) {
      setMembers(updatedMembersList);
      try {
        localStorage.setItem('chillhealthy_members', JSON.stringify(updatedMembersList));
      } catch {}
      if (currentMember) {
        const updatedCur = updatedMembersList.find((m) =>
          doesMemberMatchLoginInput(m, currentMember.phone || currentMember.id)
        );
        if (updatedCur) {
          setCurrentMember(updatedCur);
          try {
            localStorage.setItem('chillhealthy_current_member', JSON.stringify(updatedCur));
          } catch {}
        }
      }
      void pushSyncStore({ members: updatedMembersList });
    }
  }, [members, redemptions, packages]);

  // Private Admin Route & Back Office / Kitchen / Portal Detection
  useEffect(() => {
    const checkAdminRoute = () => {
      const search = window.location.search.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const pathname = window.location.pathname.toLowerCase();

      // Member portal & order/redeem portal sublink
      if (
        hash === '#portal' ||
        hash === '#member' ||
        hash === '#order' ||
        hash === '#redeem' ||
        search.includes('portal=true') ||
        search.includes('page=portal') ||
        search.includes('redeem=true') ||
        search.includes('page=redeem') ||
        pathname.endsWith('/portal') ||
        pathname.endsWith('/redeem')
      ) {
        setIsMemberPortalOpen(true);
      }

      // Kitchen preparation and order report sublink
      if (
        hash === '#kitchen' ||
        hash === '#kitchen-report' ||
        hash === '#report' ||
        hash === '#orders' ||
        search.includes('kitchen=true') ||
        search.includes('page=kitchen') ||
        pathname.endsWith('/kitchen')
      ) {
        setBackOfficeTab('redemptions');
        setIsBackOfficeOpen(true);
      } else if (
        search.includes('admin=true') ||
        search.includes('admin=1') ||
        search.includes('page=admin') ||
        search.includes('backoffice=true') ||
        hash === '#admin' ||
        hash === '#backoffice' ||
        pathname.endsWith('/admin')
      ) {
        setBackOfficeTab('settings');
        setIsBackOfficeOpen(true);
      }
    };

    checkAdminRoute();
    window.addEventListener('popstate', checkAdminRoute);
    window.addEventListener('hashchange', checkAdminRoute);

    // Keyboard shortcut for quick owner access: Ctrl+Alt+A / Cmd+Alt+A
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        setIsBackOfficeOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('popstate', checkAdminRoute);
      window.removeEventListener('hashchange', checkAdminRoute);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Member Authentication Handlers
  const handleMemberLogin = (
    loginIdOrPhone: string,
    pass: string,
    customMembersPool?: MemberAccount[]
  ): boolean => {
    const rawInput = loginIdOrPhone.trim();
    if (!rawInput) return false;

    let deletedIds: string[] = [];
    try {
      const savedDelRaw = localStorage.getItem('chillhealthy_deleted_members');
      if (savedDelRaw) deletedIds = JSON.parse(savedDelRaw);
    } catch {}

    const candidatePool =
      Array.isArray(customMembersPool) && customMembersPool.length > 0
        ? mergeMembersLists(customMembersPool, members, currentMember, deletedIds)
        : mergeMembersLists(members, [], currentMember, deletedIds);

    const found = candidatePool.find((m) => doesMemberMatchLoginInput(m, rawInput));

    if (found) {
      const userPass = found.password || '123456';
      // Can login with their custom password or default '123456'
      if (pass === userPass || pass === '123456') {
        setCurrentMember(found);
        setMembers(candidatePool);
        try {
          localStorage.setItem('chillhealthy_current_member', JSON.stringify(found));
          localStorage.setItem('chillhealthy_members', JSON.stringify(candidatePool));
        } catch {}

        const memberKey = buildMemberSyncKey(found.phone || found.memberNumber || found.id);
        if (memberKey) {
          void fetchMemberKeySyncData(memberKey).then((remoteKeyData) => {
            if (remoteKeyData?.member && !isLegacyDeletedSeedAccount(remoteKeyData.member)) {
              const mergedList = mergeMembersLists([found], [remoteKeyData.member], remoteKeyData.member);
              const latestMem = mergedList[0] || found;
              setCurrentMember(latestMem);
              setMembers((prev) => mergeMembersLists(prev, [latestMem], latestMem));
            }
            if (
              (Array.isArray(remoteKeyData?.redemptions) && remoteKeyData!.redemptions!.length > 0) ||
              remoteKeyData?.member
            ) {
              setRedemptions((prevReds) => {
                let storedDeletedRedIds: string[] = [];
                try {
                  const rawDel = localStorage.getItem('chillhealthy_deleted_redemptions');
                  if (rawDel) storedDeletedRedIds = JSON.parse(rawDel);
                } catch {}
                const map = new Map<string, MealRedemption>();
                for (const r of [...prevReds, ...(remoteKeyData?.redemptions || [])]) {
                  if (r && r.id) {
                    const prev = map.get(r.id);
                    map.set(r.id, prev ? mergeSingleRedemption(prev, r) : r);
                  }
                }
                const cleanReds = filterOutDeletedRedemptions(
                  Array.from(map.values()),
                  storedDeletedRedIds
                );
                const nextReds = reconcileRedemptionsFromMembers(
                  [remoteKeyData?.member || found],
                  cleanReds,
                  storedDeletedRedIds
                );
                try {
                  localStorage.setItem('chillhealthy_redemptions', JSON.stringify(nextReds));
                } catch {}
                return nextReds;
              });
            }
            if (remoteKeyData?.cart && Array.isArray(remoteKeyData.cart) && remoteKeyData.cart.length > 0) {
              setCart(remoteKeyData.cart);
            } else {
              void upsertMemberKeySyncData(memberKey, { member: found, cart });
            }
          });
        }
        return true;
      }
      return false;
    }

    // Customer must register account first before they can log in. No auto account creation.
    return false;
  };

  const handleMemberRegister = (newMemberData: Partial<MemberAccount>) => {
    const cleanPhone = normalizeMalaysianPhone(newMemberData.phone || '') || (newMemberData.phone || '').replace(/\D/g, '');
    const nowIso = new Date().toISOString();

    // Remove this phone from local deleted tombstones if customer is registering fresh
    try {
      const savedDelRaw = localStorage.getItem('chillhealthy_deleted_members');
      if (savedDelRaw) {
        const parsedDel: string[] = JSON.parse(savedDelRaw);
        const filteredDel = parsedDel.filter(
          (id) => normalizeMalaysianPhone(id) !== cleanPhone && id !== cleanPhone
        );
        localStorage.setItem('chillhealthy_deleted_members', JSON.stringify(filteredDel));
      }
    } catch {}

    setJustRegisteredMember(true);
    try {
      sessionStorage.removeItem('chillhealthy_dismiss_urge_plan');
    } catch {}

    const existingMember = members.find((m) => doesMemberMatchLoginInput(m, cleanPhone));

    const newAcct: MemberAccount = {
      id: existingMember?.id || cleanPhone,
      memberNumber: cleanPhone, // Member login number same as handphone number
      name: newMemberData.name || existingMember?.name || 'New Member',
      email: newMemberData.email || existingMember?.email || `${cleanPhone}@customer.chill-healthy.com`,
      phone: cleanPhone,
      password: newMemberData.password || existingMember?.password || '123456', // Default password 123456
      address: newMemberData.address || existingMember?.address || '',
      area: newMemberData.area || existingMember?.area || '',
      postalCode: newMemberData.postalCode || existingMember?.postalCode || '',
      address2: newMemberData.address2 || existingMember?.address2 || undefined,
      area2: newMemberData.area2 || existingMember?.area2 || undefined,
      postalCode2: newMemberData.postalCode2 || existingMember?.postalCode2 || undefined,
      activeAddressSlot: 1,
      dietaryPreferences: newMemberData.dietaryPreferences || existingMember?.dietaryPreferences,
      referralCode: existingMember?.referralCode,
      referredBy: existingMember?.referredBy,
      referralsCount: existingMember?.referralsCount || 0,
      referralBonusMealsEarned: existingMember?.referralBonusMealsEarned || 0,
      registeredAt: existingMember?.registeredAt || nowIso,
      updatedAt: nowIso,
      // 0 meals granted to newly registered customer until customer confirms purchase of any meal plan
      activePackage: existingMember?.activePackage || null,
      creditsHistory: existingMember?.creditsHistory?.length ? existingMember.creditsHistory : [],
      officialReceipts: existingMember?.officialReceipts,
    };

    const nextMembers = mergeMembersLists(members, [newAcct], newAcct);
    setMembers(nextMembers);
    setCurrentMember(newAcct);

    try {
      localStorage.setItem('chillhealthy_members', JSON.stringify(nextMembers));
      localStorage.setItem('chillhealthy_current_member', JSON.stringify(newAcct));
    } catch {}

    void pushSyncStore({
      upsertMember: newAcct,
      members: nextMembers,
      forceBroadcast: true,
    }).then((serverStore) => {
      if (serverStore) {
        applyRemoteSyncPayload(serverStore);
      }
    });
  };

  const handleRegisterCustomerFromCheckout = (customer: {
    name: string;
    phone: string;
    address: string;
    area: string;
    postalCode: string;
    address2?: string;
    area2?: string;
    postalCode2?: string;
    password?: string;
  }) => {
    handleMemberRegister({
      name: customer.name,
      phone: customer.phone,
      address: customer.address,
      area: customer.area,
      postalCode: customer.postalCode,
      address2: customer.address2,
      area2: customer.area2,
      postalCode2: customer.postalCode2,
      password: customer.password || '123456',
    });
  };

  const handleUpdateMemberPassword = (newPassword: string): boolean => {
    if (!currentMember) return false;
    const updated: MemberAccount = { ...currentMember, password: newPassword };
    setCurrentMember(updated);
    setMembers((prev) => {
      const next = prev.map((m) =>
        doesMemberMatchLoginInput(m, currentMember.phone || currentMember.id)
          ? updated
          : m
      );
      try {
        localStorage.setItem('chillhealthy_members', JSON.stringify(next));
        localStorage.setItem('chillhealthy_current_member', JSON.stringify(updated));
      } catch {}
      void pushSyncStore({ members: next });
      return next;
    });
    return true;
  };

  const handleMemberLogout = () => {
    setCurrentMember(null);
  };

  // Member Meal Redemption Handler (supports Back Office Admin Override past 5:00 PM cutoff)
  const handleRedeemMeal = (
    redemptionData: Omit<MealRedemption, 'id' | 'createdAt' | 'status'>,
    isAdminOverride = false
  ): boolean => {
    const qty = redemptionData.quantity || 1;
    if (isWeekendDateStr(redemptionData.deliveryDate)) {
      return false;
    }
    if (!isAdminOverride && isCustomerDateClosedBy5PMCutoff(redemptionData.deliveryDate).isClosed) {
      return false;
    }

    const activeMember =
      members.find((m) =>
        doesMemberMatchLoginInput(
          m,
          redemptionData.memberPhone ||
            redemptionData.memberId ||
            (!isAdminOverride ? currentMember?.phone || currentMember?.id : '') ||
            ''
        )
      ) || (!isAdminOverride ? currentMember : null);

    if (!activeMember || !activeMember.activePackage || activeMember.activePackage.remainingMeals < qty) {
      return false;
    }

    const suspendedDates = siteSettings.disabledDeliveryDates || [];

    // Restriction: Member is only allowed to redeem up to double the package meal quota per day (unless Back Office admin override)
    const maxDailyAllowed = getMemberMaxDailyRedeemableMeals(
      activeMember,
      packages,
      suspendedDates
    );
    const activeMemberPhoneNorm = normalizeMalaysianPhone(activeMember.phone || activeMember.id || '');
    const existingDateMeals = redemptions
      .filter((r) => {
        if (r.orderType === 'Package Subscription' || r.status === 'Cancelled') return false;
        const rPhoneNorm = normalizeMalaysianPhone(r.memberPhone || r.memberId || '');
        const isSameMember =
          r.memberId === activeMember.id ||
          (activeMemberPhoneNorm && rPhoneNorm && activeMemberPhoneNorm === rPhoneNorm);
        return isSameMember && r.deliveryDate === redemptionData.deliveryDate;
      })
      .reduce((sum, r) => sum + (r.quantity || 1), 0);

    if (!isAdminOverride && existingDateMeals + qty > maxDailyAllowed) {
      return false;
    }

    // Deduct meals in FIFO order across separate plan orders, activating each plan order's
    // own effective date & expiry ONLY when its first meal is consumed!
    const firstMealDate = redemptionData.deliveryDate || getTodayStr();
    const fifoResult = deductMealsFromPackageOrdersFIFO(
      activeMember,
      qty,
      firstMealDate,
      suspendedDates,
      isAdminOverride
    );
    if (!fifoResult.success) {
      return false;
    }

    const primaryAlloc = fifoResult.allocations[0];
    const nowIso = new Date().toISOString();

    // Create redemption ticket with standardized unique order number & plan order trace
    const orderNo = redemptionData.orderNumber || generateUniqueOrderNumber('CH');
    const newRedemption: MealRedemption = {
      ...redemptionData,
      id: orderNo,
      orderNumber: orderNo,
      memberId: activeMember.id || activeMember.phone,
      memberName: activeMember.name || redemptionData.memberName,
      memberPhone: activeMember.phone || redemptionData.memberPhone,
      orderType: redemptionData.orderType || 'Meal Plan Redemption',
      status: isAdminOverride ? 'Confirmed' : 'Pending',
      adminConfirmed: isAdminOverride ? true : redemptionData.adminConfirmed,
      packageOrderId: primaryAlloc?.orderId,
      packageOrderNumber: primaryAlloc?.orderNumber,
      isUpsized: Boolean(primaryAlloc?.isUpsized || redemptionData.isUpsized),
      createdAt: nowIso,
      recipeStandard: redemptionData.recipeStandard || 'Standard Chef Recipe',
    };

    const allocSummary = fifoResult.allocations
      .map((a) => {
        const refTag = a.orderNumber ? `#${a.orderNumber}` : a.planName;
        const actTag = a.justActivated
          ? ` · Activated effective ${a.effectiveDate} until ${a.expiryDate}`
          : '';
        return `${refTag}: -${a.deducted} (${a.remainingAfter}/${a.totalMeals} left${actTag})`;
      })
      .join(' | ');

    // Deduct credits & stamp updatedAt so cloud sync knows this member record is newer
    const updatedMember: MemberAccount = {
      ...activeMember,
      updatedAt: nowIso,
      packageOrders: fifoResult.updatedOrders,
      activePackage: fifoResult.updatedActivePackage,
      creditsHistory: [
        {
          id: `cr-${Date.now()}`,
          date: nowIso.split('T')[0],
          type: 'redeem',
          amount: -qty,
          note: `Redeemed ${qty}x ${redemptionData.mealName} for ${redemptionData.deliveryDate} [#${orderNo}]${
            isAdminOverride ? ' (Ordered by Back Office)' : ''
          }${allocSummary ? ` [${allocSummary}]` : ''}`,
        },
        ...(activeMember.creditsHistory || []),
      ],
    };

    const matchedInMembers = members.some((m) =>
      doesMemberMatchLoginInput(m, updatedMember.phone || updatedMember.id)
    );
    const nextMembers = matchedInMembers
      ? members.map((m) =>
          doesMemberMatchLoginInput(m, updatedMember.phone || updatedMember.id)
            ? updatedMember
            : m
        )
      : [updatedMember, ...members];
    const nextRedemptions = [
      newRedemption,
      ...redemptions.filter((r) => r.id !== newRedemption.id),
    ];

    if (
      !isAdminOverride ||
      (currentMember && doesMemberMatchLoginInput(currentMember, updatedMember.phone || updatedMember.id))
    ) {
      setCurrentMember(updatedMember);
      try {
        localStorage.setItem('chillhealthy_current_member', JSON.stringify(updatedMember));
      } catch {}
    }
    setMembers(nextMembers);
    setRedemptions(nextRedemptions);

    try {
      localStorage.setItem('chillhealthy_members', JSON.stringify(nextMembers));
      localStorage.setItem('chillhealthy_redemptions', JSON.stringify(nextRedemptions));
    } catch {}

    void pushSyncStore({
      upsertMember: updatedMember,
      upsertRedemption: newRedemption,
      members: nextMembers,
      redemptions: nextRedemptions,
      forceBroadcast: true,
    });
    return true;
  };

  const handleBatchRedeemMeals = (
    redemptionsList: Array<Omit<MealRedemption, 'id' | 'createdAt' | 'status'>>
  ): boolean => {
    const sample = redemptionsList[0];
    const activeMember =
      members.find((m) =>
        doesMemberMatchLoginInput(
          m,
          sample?.memberPhone ||
            sample?.memberId ||
            currentMember?.phone ||
            currentMember?.id ||
            ''
        )
      ) || currentMember;

    if (!activeMember || !activeMember.activePackage) return false;
    const totalDeduct = redemptionsList.reduce((sum, r) => sum + (r.quantity || 1), 0);
    if (activeMember.activePackage.remainingMeals < totalDeduct) return false;

    const suspendedDates = siteSettings.disabledDeliveryDates || [];

    // Enforce max daily quota and 5:00 PM cutoff for each date in batch
    const maxDailyAllowed = getMemberMaxDailyRedeemableMeals(
      activeMember,
      packages,
      suspendedDates
    );
    const activeMemberPhoneNorm = normalizeMalaysianPhone(activeMember.phone || activeMember.id || '');
    for (const item of redemptionsList) {
      if (isWeekendDateStr(item.deliveryDate) || isCustomerDateClosedBy5PMCutoff(item.deliveryDate).isClosed) {
        return false;
      }
      const existingDateMeals = redemptions
        .filter((r) => {
          if (r.orderType === 'Package Subscription' || r.status === 'Cancelled') return false;
          const rPhoneNorm = normalizeMalaysianPhone(r.memberPhone || r.memberId || '');
          const isSameMember =
            r.memberId === activeMember.id ||
            (activeMemberPhoneNorm && rPhoneNorm && activeMemberPhoneNorm === rPhoneNorm);
          return isSameMember && r.deliveryDate === item.deliveryDate;
        })
        .reduce((sum, r) => sum + (r.quantity || 1), 0);
      if (existingDateMeals + (item.quantity || 1) > maxDailyAllowed) {
        return false;
      }
    }

    const nowIso = new Date().toISOString();
    const seenOrderNumbers = new Set<string>();

    // Deduct each ticket sequentially in chronological deliveryDate order so if an older plan
    // finishes mid-week, the newer plan activates on the exact day its first meal is scheduled!
    const sortedInput = [...redemptionsList].sort((a, b) =>
      (a.deliveryDate || '').localeCompare(b.deliveryDate || '')
    );

    let rollingMember: MemberAccount = activeMember;
    const newTickets: MealRedemption[] = [];
    const newCreditEntries: MemberAccount['creditsHistory'] = [];

    for (let i = 0; i < sortedInput.length; i++) {
      const r = sortedInput[i];
      const itemQty = r.quantity || 1;
      const stepRes = deductMealsFromPackageOrdersFIFO(
        rollingMember,
        itemQty,
        r.deliveryDate || getTodayStr(),
        suspendedDates,
        false
      );
      if (!stepRes.success) {
        return false;
      }

      rollingMember = {
        ...rollingMember,
        packageOrders: stepRes.updatedOrders,
        activePackage: stepRes.updatedActivePackage,
      };

      const baseOrderNo = r.orderNumber || generateUniqueOrderNumber('CH');
      const uniqueOrderNo =
        sortedInput.length > 1 && seenOrderNumbers.has(baseOrderNo)
          ? `${baseOrderNo}-D${i + 1}`
          : baseOrderNo;
      seenOrderNumbers.add(baseOrderNo);
      seenOrderNumbers.add(uniqueOrderNo);

      const primaryAlloc = stepRes.allocations[0];
      const ticket: MealRedemption = {
        ...r,
        id: uniqueOrderNo,
        orderNumber: uniqueOrderNo,
        memberId: activeMember.id || activeMember.phone,
        memberName: activeMember.name || r.memberName,
        memberPhone: activeMember.phone || r.memberPhone,
        orderType: r.orderType || 'Meal Plan Redemption',
        status: 'Pending',
        packageOrderId: primaryAlloc?.orderId,
        packageOrderNumber: primaryAlloc?.orderNumber,
        createdAt: nowIso,
        recipeStandard: r.recipeStandard || 'Standard Chef Recipe',
      };
      newTickets.push(ticket);

      const allocNote = stepRes.allocations
        .map((a) => {
          const refTag = a.orderNumber ? `#${a.orderNumber}` : a.planName;
          const actTag = a.justActivated
            ? ` · Activated effective ${a.effectiveDate} until ${a.expiryDate}`
            : '';
          return `${refTag}: -${a.deducted} (${a.remainingAfter}/${a.totalMeals} left${actTag})`;
        })
        .join(' | ');

      newCreditEntries.push({
        id: `cr-${Date.now()}-${i}`,
        date: nowIso.split('T')[0],
        type: 'redeem' as const,
        amount: -itemQty,
        note: `Redeemed ${itemQty}x ${ticket.mealName} for ${ticket.deliveryDate} [#${ticket.orderNumber}]${allocNote ? ` [${allocNote}]` : ''}`,
      });
    }

    const updatedMember: MemberAccount = {
      ...rollingMember,
      updatedAt: nowIso,
      creditsHistory: [...newCreditEntries, ...(activeMember.creditsHistory || [])],
    };

    const matchedInMembers = members.some((m) =>
      doesMemberMatchLoginInput(m, updatedMember.phone || updatedMember.id)
    );
    const nextMembers = matchedInMembers
      ? members.map((m) =>
          doesMemberMatchLoginInput(m, updatedMember.phone || updatedMember.id)
            ? updatedMember
            : m
        )
      : [updatedMember, ...members];
    const newTicketIds = new Set(newTickets.map((t) => t.id));
    const nextRedemptions = [
      ...newTickets,
      ...redemptions.filter((r) => !newTicketIds.has(r.id)),
    ];

    setCurrentMember(updatedMember);
    setMembers(nextMembers);
    setRedemptions(nextRedemptions);

    try {
      localStorage.setItem('chillhealthy_current_member', JSON.stringify(updatedMember));
      localStorage.setItem('chillhealthy_members', JSON.stringify(nextMembers));
      localStorage.setItem('chillhealthy_redemptions', JSON.stringify(nextRedemptions));
    } catch {}

    void pushSyncStore({
      upsertMember: updatedMember,
      members: nextMembers,
      redemptions: nextRedemptions,
      forceBroadcast: true,
    });
    return true;
  };

  const handleUpdateMemberAddresses = (
    addr1: { address: string; area: string; postalCode: string },
    addr2?: { address2: string; area2: string; postalCode2: string }
  ) => {
    if (!currentMember) return;
    const updatedMember: MemberAccount = {
      ...currentMember,
      address: addr1.address,
      area: addr1.area,
      postalCode: addr1.postalCode,
      ...(addr2 ? {
        address2: addr2.address2,
        area2: addr2.area2,
        postalCode2: addr2.postalCode2,
      } : {}),
    };
    setCurrentMember(updatedMember);
    setMembers((prev) => {
      const next = prev.map((m) =>
        doesMemberMatchLoginInput(m, updatedMember.phone || updatedMember.id) ? updatedMember : m
      );
      try {
        localStorage.setItem('chillhealthy_members', JSON.stringify(next));
        localStorage.setItem('chillhealthy_current_member', JSON.stringify(updatedMember));
      } catch {}
      void pushSyncStore({ members: next });
      return next;
    });
  };

  const handlePackageOrdered = (
    planItem: CartItem,
    customer: {
      name: string;
      phone: string;
      address: string;
      area: string;
      postalCode: string;
      address2?: string;
      area2?: string;
      postalCode2?: string;
      referralCode?: string;
      orderNumber?: string;
      deliverySlot?: string;
    }
  ) => {
    const pkg =
      packages.find(
        (p) =>
          p.id === planItem.planDetails?.planId ||
          planItem.cartItemId.includes(p.id)
      ) || packages[0];
    const planQty = Math.max(1, Number(planItem.quantity || 1));
    const totalMealsToAdd = (planItem.planDetails?.mealsTotal || pkg.mealsTotal || 20) * planQty;
    const isPlanUpsized = Boolean(
      planItem.planDetails?.isUpsized ||
        /upsize|加大分量/i.test(planItem.title || '') ||
        /upsize|加大分量/i.test(planItem.notes || '')
    );
    const unitBasePrice = Number(planItem.planDetails?.basePrice || pkg.totalPrice || 0);
    const unitUpsizePrice = isPlanUpsized
      ? Number(
          planItem.planDetails?.upsizeCost ||
            pkg.upsizePrice ||
            Math.max(0, Number(planItem.price || 0) - unitBasePrice) ||
            (planItem.planDetails?.mealsTotal || pkg.mealsTotal || 20) * 5
        )
      : 0;
    const totalBasePrice = Number((unitBasePrice * planQty).toFixed(2));
    const totalUpsizePrice = isPlanUpsized ? Number((unitUpsizePrice * planQty).toFixed(2)) : 0;
    const planPrice = Number(
      (
        (planItem.price ? Number(planItem.price) * planQty : totalBasePrice + totalUpsizePrice)
      ).toFixed(2)
    );
    const resolvedPlanName = formatPlanTitleWithUpsize(pkg.title, isPlanUpsized, 'en');
    const resolvedPlanNameZh = formatPlanTitleWithUpsize(pkg.titleZh || pkg.title, isPlanUpsized, 'zh');
    const upsizeHistorySuffix = isPlanUpsized
      ? ` · Portion Upsized (Base RM ${totalBasePrice.toFixed(2)} + Upsize RM ${totalUpsizePrice.toFixed(2)} = Total RM ${planPrice.toFixed(2)})`
      : ` · RM ${planPrice.toFixed(2)}`;
    const normCustomerPhone = normalizeMalaysianPhone(customer.phone) || customer.phone.replace(/\D/g, '');

    // Check if account already exists by phone or currentMember
    const existingMemberMatch =
      currentMember || members.find((m) => doesMemberMatchLoginInput(m, normCustomerPhone));
    const isExistingMember = Boolean(existingMemberMatch);
    const isNewAccount = !isExistingMember;

    // Check referral reward eligibility:
    // If a referral code was entered and matches an existing member (not the buyer)
    let matchedReferrer: MemberAccount | undefined;
    if (customer.referralCode) {
      const candidate = findMemberByReferralCode(members, customer.referralCode);
      if (
        candidate &&
        candidate.id !== existingMemberMatch?.id &&
        !doesMemberMatchLoginInput(candidate, normCustomerPhone)
      ) {
        matchedReferrer = candidate;
      }
    }

    // Eligibility condition: new account sign up + plan RM398 and above only
    const isReferralEligibleForFreeMeal =
      Boolean(matchedReferrer) &&
      isNewAccount &&
      planPrice >= MIN_REFERRAL_PLAN_PRICE;

    const planValidity = getPlanValidityDays(pkg);
    const today = getTodayStr();
    const suspendedDates = siteSettings.disabledDeliveryDates || [];
    const tentativeExpiry = calculateMonFriExpiryDate(today, planValidity, suspendedDates);

    // Auto-revive check: if customer had expired unredeemed meals on this same plan
    const reviveCheck = checkPlanAutoReviveEligibility(existingMemberMatch || null, pkg.id);
    const autoRevivedCount = reviveCheck.canRevive ? reviveCheck.revivedMeals : 0;

    let updatedOrCreatedMember: MemberAccount;
    const newPlanOrderTotal = totalMealsToAdd + autoRevivedCount;
    if (existingMemberMatch) {
      const existingUnburned = getMemberPackageOrders(existingMemberMatch)
        .filter((o) => !o.isBurned && o.remainingMeals > 0)
        .reduce((sum, o) => sum + o.remainingMeals, 0);

      const newCreditsEntries: MemberAccount['creditsHistory'] = [
        {
          id: `cr-${Date.now()}`,
          date: today,
          type: 'purchase',
          amount: totalMealsToAdd,
          paymentAmount: planPrice,
          note:
            existingUnburned > 0
              ? `New separate plan order #${customer.orderNumber || 'NEW'}: ${resolvedPlanName} (${newPlanOrderTotal}/${newPlanOrderTotal} meals${upsizeHistorySuffix} · kept separate from ${existingUnburned} balance on prior plan · ${planValidity} Mon-Fri weekdays validity upon 1st redemption of this plan)`
              : `Ordered package: ${resolvedPlanName} (${totalMealsToAdd} meals${upsizeHistorySuffix} · ${planValidity} Mon-Fri weekdays validity)`,
        },
      ];

      if (autoRevivedCount > 0) {
        newCreditsEntries.push({
          id: `cr-revive-${Date.now()}`,
          date: today,
          type: 'revive' as const,
          amount: autoRevivedCount,
          note: `🎉 Auto-revived ${autoRevivedCount} unredeemed meals from previous expired ${pkg.title}!`,
        });
      }

      const nowIso = new Date().toISOString();
      const baseUpdatedMember: MemberAccount = {
        ...existingMemberMatch,
        memberNumber: existingMemberMatch.memberNumber || normCustomerPhone,
        phone: normCustomerPhone || existingMemberMatch.phone,
        password: existingMemberMatch.password || '123456',
        address: customer.address || existingMemberMatch.address,
        area: customer.area || existingMemberMatch.area,
        postalCode: customer.postalCode || existingMemberMatch.postalCode,
        ...(customer.address2 ? {
          address2: customer.address2,
          area2: customer.area2 || existingMemberMatch.area,
          postalCode2: customer.postalCode2 || existingMemberMatch.postalCode,
        } : {}),
        registeredAt: existingMemberMatch.registeredAt || nowIso,
        updatedAt: nowIso,
        referredBy:
          existingMemberMatch.referredBy ||
          (matchedReferrer ? getMemberReferralCode(matchedReferrer) : customer.referralCode || undefined),
        lastExpiredPackage: reviveCheck.canRevive && existingMemberMatch.lastExpiredPackage
          ? {
              ...existingMemberMatch.lastExpiredPackage,
              isRevived: true,
              revivedAt: today,
            }
          : existingMemberMatch.lastExpiredPackage,
        creditsHistory: [
          ...newCreditsEntries,
          ...(existingMemberMatch.creditsHistory || []),
        ],
      };

      // Append as a completely separate plan order so prior plan's balance & effective dates remain intact!
      updatedOrCreatedMember = addSeparatePackageOrderToMember(
        baseUpdatedMember,
        {
          id: `pkg-${(customer.orderNumber || Date.now()).toString().replace(/[^a-zA-Z0-9_-]/g, '')}`,
          orderNumber: customer.orderNumber,
          planId: pkg.id,
          planName: resolvedPlanName,
          planNameZh: resolvedPlanNameZh,
          totalMeals: newPlanOrderTotal,
          remainingMeals: newPlanOrderTotal,
          purchasedDate: today,
          effectiveDate: undefined,
          firstRedeemedDate: undefined,
          expiryDate: tentativeExpiry,
          validityDays: planValidity,
          isActivated: false, // Effective date starts ONLY when the 1st meal from THIS plan order is redeemed
          adminConfirmed: false, // Requires confirmation in Back Office without blocking any prior confirmed plan
          deliverySlot: customer.deliverySlot,
          autoRevivedMeals: autoRevivedCount > 0 ? autoRevivedCount : undefined,
          isBurned: false,
          basePrice: totalBasePrice,
          isUpsized: isPlanUpsized,
          upsizePrice: totalUpsizePrice,
          price: planPrice,
          createdAt: nowIso,
        },
        suspendedDates
      );
    } else {
      const nowIso = new Date().toISOString();
      const firstOrderEntry = {
        id: `pkg-${(customer.orderNumber || Date.now()).toString().replace(/[^a-zA-Z0-9_-]/g, '')}`,
        orderNumber: customer.orderNumber,
        planId: pkg.id,
        planName: resolvedPlanName,
        planNameZh: resolvedPlanNameZh,
        totalMeals: totalMealsToAdd,
        remainingMeals: totalMealsToAdd,
        purchasedDate: today,
        effectiveDate: undefined,
        firstRedeemedDate: undefined,
        expiryDate: tentativeExpiry,
        validityDays: planValidity,
        isActivated: false,
        adminConfirmed: false,
        deliverySlot: customer.deliverySlot,
        isBurned: false,
        basePrice: totalBasePrice,
        isUpsized: isPlanUpsized,
        upsizePrice: totalUpsizePrice,
        price: planPrice,
        createdAt: nowIso,
      };
      updatedOrCreatedMember = {
        id: normCustomerPhone || `MEM-${Date.now().toString().slice(-4)}`,
        memberNumber: normCustomerPhone,
        name: customer.name,
        email: `${normCustomerPhone}@customer.chill-healthy.com`,
        phone: normCustomerPhone,
        password: '123456',
        address: customer.address,
        area: customer.area,
        postalCode: customer.postalCode,
        address2: customer.address2,
        area2: customer.area2,
        postalCode2: customer.postalCode2,
        registeredAt: nowIso,
        updatedAt: nowIso,
        referralCode: getMemberReferralCode({ name: customer.name, phone: normCustomerPhone }),
        referredBy: matchedReferrer ? getMemberReferralCode(matchedReferrer) : (customer.referralCode || undefined),
        referralsCount: 0,
        referralBonusMealsEarned: 0,
        packageOrders: [firstOrderEntry],
        activePackage: deriveActivePackageSummary([firstOrderEntry], null, suspendedDates),
        creditsHistory: [
          {
            id: `cr-${Date.now()}`,
            date: today,
            type: 'purchase',
            amount: totalMealsToAdd,
            paymentAmount: planPrice,
            note: `Online purchase: ${resolvedPlanName} (${totalMealsToAdd} meals${upsizeHistorySuffix} · ${planValidity} Mon-Fri weekdays validity)`,
          },
        ],
      };
    }

    // Remove this phone from local deleted tombstones if customer is subscribing fresh
    try {
      const savedDelRaw = localStorage.getItem('chillhealthy_deleted_members');
      if (savedDelRaw) {
        const parsedDel: string[] = JSON.parse(savedDelRaw);
        const filteredDel = parsedDel.filter(
          (id) => normalizeMalaysianPhone(id) !== normCustomerPhone && id !== normCustomerPhone
        );
        localStorage.setItem('chillhealthy_deleted_members', JSON.stringify(filteredDel));
      }
    } catch {}

    setCurrentMember(updatedOrCreatedMember);
    let nextMembersList = mergeMembersLists(members, [updatedOrCreatedMember], updatedOrCreatedMember);

    // Award +1 Free Meal Credit to the Referrer ONLY if eligible:
    // New account sign up on RM398 plan and above only!
    if (isReferralEligibleForFreeMeal && matchedReferrer) {
      const referrerId = matchedReferrer.id;
      nextMembersList = nextMembersList.map((m) => {
        if (m.id !== referrerId) return m;

        const existingOrders = getMemberPackageOrders(m);
        const nowIsoRef = new Date().toISOString();
        let nextOrders = existingOrders;
        if (existingOrders.length > 0) {
          const targetIdx = existingOrders.length - 1;
          nextOrders = existingOrders.map((o, idx) =>
            idx === targetIdx
              ? {
                  ...o,
                  totalMeals: o.totalMeals + 1,
                  remainingMeals: o.remainingMeals + 1,
                }
              : o
          );
        } else {
          nextOrders = [
            {
              id: `pkg-ref-${Date.now()}`,
              planId: 'referral-bonus-plan',
              planName: 'Referral Reward Meal Credit',
              planNameZh: '好友推荐免费餐券',
              totalMeals: 1,
              remainingMeals: 1,
              purchasedDate: nowIsoRef.split('T')[0],
              expiryDate: new Date(Date.now() + 60 * 86400000).toISOString().split('T')[0],
              validityDays: 30,
              isActivated: false,
              adminConfirmed: true,
              isBurned: false,
              createdAt: nowIsoRef,
            },
          ];
        }

        return {
          ...m,
          updatedAt: nowIsoRef,
          referralsCount: (m.referralsCount || 0) + 1,
          referralBonusMealsEarned: (m.referralBonusMealsEarned || 0) + 1,
          packageOrders: sortPackageOrdersFIFO(nextOrders),
          activePackage: deriveActivePackageSummary(nextOrders, m.activePackage, suspendedDates),
          creditsHistory: [
            {
              id: `cr-ref-${Date.now()}`,
              date: new Date().toISOString().split('T')[0],
              type: 'bonus',
              amount: 1,
              note: `🎁 Referral Reward: +1 Free Meal Credit (New member ${customer.name} signed up with ${pkg.title} - RM ${planPrice.toFixed(0)})`,
            },
            ...(m.creditsHistory || []),
          ],
        };
      });
    }

    const reconciledPkgRedemptions = reconcileRedemptionsFromMembers(
      nextMembersList,
      redemptions
    );
    setMembers(nextMembersList);
    setRedemptions(reconciledPkgRedemptions);
    try {
      localStorage.setItem('chillhealthy_members', JSON.stringify(nextMembersList));
      localStorage.setItem('chillhealthy_current_member', JSON.stringify(updatedOrCreatedMember));
      localStorage.setItem('chillhealthy_redemptions', JSON.stringify(reconciledPkgRedemptions));
    } catch {}
    const matchingPkgOrder = reconciledPkgRedemptions.find(
      (r) =>
        r.orderType === 'Package Subscription' &&
        (r.orderNumber === customer.orderNumber ||
          r.id === customer.orderNumber ||
          normalizeMalaysianPhone(r.memberPhone || '') === normCustomerPhone)
    );
    void pushSyncStore({
      upsertMember: updatedOrCreatedMember,
      members: nextMembersList,
      ...(matchingPkgOrder ? { upsertRedemption: matchingPkgOrder } : {}),
      redemptions: reconciledPkgRedemptions,
      forceBroadcast: true,
    });
  };

  // Back Office Maintenance Handlers (Synchronized across mobile, tablet, and website)
  const handleUpdateSiteSettings = (newSettings: SiteSettings) => {
    const validQr = isValidCustomQrUrl(newSettings.paymentQrUrl)
      ? newSettings.paymentQrUrl!
      : '';
    const cleanedSettings: SiteSettings = {
      ...newSettings,
      paymentQrUrl: validQr,
      paymentBankName: 'DuitNow QR',
    };
    setSiteSettings(cleanedSettings);
    try {
      localStorage.setItem('chillhealthy_settings', JSON.stringify(cleanedSettings));
      if (cleanedSettings.paymentQrUrl) {
        localStorage.setItem('chillhealthy_duitnow_qr_custom', cleanedSettings.paymentQrUrl);
        localStorage.setItem('chillhealthy_qr_photo_backup', cleanedSettings.paymentQrUrl);
      } else {
        localStorage.removeItem('chillhealthy_duitnow_qr_custom');
        localStorage.removeItem('chillhealthy_qr_photo_backup');
      }
      window.dispatchEvent(new CustomEvent('chillhealthy_qr_updated'));
    } catch {}
    if (cleanedSettings.kitchenPhotoUrl) {
      try {
        localStorage.setItem('chillhealthy_crafted_photo', cleanedSettings.kitchenPhotoUrl);
      } catch {
        // ignore
      }
    }
    if (cleanedSettings.heroComboPhotoUrl) {
      try {
        localStorage.setItem('chillhealthy_hero_combo_photo', cleanedSettings.heroComboPhotoUrl);
      } catch {
        // ignore
      }
    }
    if (Array.isArray(cleanedSettings.outOfStockDishes)) {
      const outSet = new Set(cleanedSettings.outOfStockDishes);
      setMenuItems((prev) => {
        const syncedMenu = sortMenuItemsOutOfStockLast(
          prev.map((m) => ({
            ...m,
            isOutOfStock: outSet.has(m.id),
          })),
          cleanedSettings.outOfStockDishes
        );
        try {
          localStorage.setItem('chillhealthy_menu_v2', JSON.stringify(syncedMenu));
        } catch {}
        void pushSyncStore({
          siteSettings: cleanedSettings,
          menuItems: syncedMenu,
          forceBroadcast: true,
        });
        return syncedMenu;
      });
    } else {
      void pushSyncStore({
        siteSettings: cleanedSettings,
        forceBroadcast: true,
      });
    }
  };

  const handleUpdatePackages = (newPackages: MealPlan[]) => {
    setPackages(newPackages);
    try {
      localStorage.setItem('chillhealthy_packages_v3', JSON.stringify(newPackages));
      localStorage.setItem('chillhealthy_packages', JSON.stringify(newPackages));
    } catch {}
    void pushSyncStore({ packages: newPackages });
  };

  const handleUpdateMenuItems = (newItems: MealItem[]) => {
    const outIds = newItems.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
    const sortedItems = sortMenuItemsOutOfStockLast(newItems, outIds);
    setMenuItems(sortedItems);
    setSiteSettings((prev) => {
      const updatedSettings: SiteSettings = {
        ...prev,
        outOfStockDishes: outIds,
      };
      try {
        localStorage.setItem('chillhealthy_settings', JSON.stringify(updatedSettings));
      } catch {}
      void pushSyncStore({
        menuItems: sortedItems,
        siteSettings: updatedSettings,
        forceBroadcast: true,
      });
      return updatedSettings;
    });
    try {
      localStorage.setItem('chillhealthy_menu_v2', JSON.stringify(sortedItems));
      window.dispatchEvent(new CustomEvent('chillhealthy_menu_updated', { detail: sortedItems }));
    } catch {}
    if (selectedMealForDetail) {
      const updated = sortedItems.find((m) => m.id === selectedMealForDetail.id);
      if (updated) {
        setSelectedMealForDetail(updated);
      } else {
        setSelectedMealForDetail(null);
      }
    }
  };

  const handleUpdateRedemptionStatus = (id: string, newStatus: MealRedemption['status']) => {
    const nowIso = new Date().toISOString();
    let updatedTarget: MealRedemption | undefined;
    const next: MealRedemption[] = redemptions.map((r) => {
      if (r.id === id) {
        const modified: MealRedemption = { ...r, status: newStatus, ...({ updatedAt: nowIso } as any) };
        updatedTarget = modified;
        return modified;
      }
      return r;
    });
    setRedemptions(next);
    try {
      localStorage.setItem('chillhealthy_redemptions', JSON.stringify(next));
    } catch {}
    void pushSyncStore({
      ...(updatedTarget ? { upsertRedemption: updatedTarget } : {}),
      redemptions: next,
    });
  };

  const handleBatchUpdateRedemptionStatus = (ids: string[], newStatus: MealRedemption['status']) => {
    const idSet = new Set(ids);
    const nowIso = new Date().toISOString();
    const next = redemptions.map((r) =>
      idSet.has(r.id) ? { ...r, status: newStatus, ...({ updatedAt: nowIso } as any) } : r
    );
    setRedemptions(next);
    try {
      localStorage.setItem('chillhealthy_redemptions', JSON.stringify(next));
    } catch {}
    void pushSyncStore({ redemptions: next });
  };

  const handleUpdateRedemptionOrder = (updatedOrder: MealRedemption) => {
    const stampedOrder: MealRedemption = {
      ...updatedOrder,
      updatedAt: new Date().toISOString(),
    };
    setRedemptions((prev) => {
      let matched = false;
      const mapped = prev.map((r) => {
        if (
          r.id === stampedOrder.id ||
          (stampedOrder.orderNumber && r.orderNumber === stampedOrder.orderNumber)
        ) {
          matched = true;
          return stampedOrder;
        }
        return r;
      });
      const next = matched ? mapped : [stampedOrder, ...mapped];
      try {
        localStorage.setItem('chillhealthy_redemptions', JSON.stringify(next));
      } catch {}
      void pushSyncStore({
        upsertRedemption: stampedOrder,
        redemptions: next,
        forceBroadcast: true,
      });
      return next;
    });
  };

  const handleUpdateMemberCredits = (memberId: string, deltaMeals: number) => {
    const suspendedDates = siteSettings.disabledDeliveryDates || [];
    setMembers((prev) => {
      const next = prev.map((m) => {
        if (m.id === memberId && m.activePackage) {
          const updated = adjustMemberPackageOrderCredits(m, deltaMeals, suspendedDates);
          if (currentMember?.id === memberId) {
            setCurrentMember(updated);
          }
          return updated;
        }
        return m;
      });
      try {
        localStorage.setItem('chillhealthy_members', JSON.stringify(next));
      } catch {}
      void pushSyncStore({ members: next });
      return next;
    });
  };

  const handleUpdateMemberAccount = (updatedMember: MemberAccount) => {
    const cleanUpdatedPhone = normalizeMalaysianPhone(updatedMember.phone || '') || (updatedMember.phone || '').replace(/\D/g, '');
    const nowIso = new Date().toISOString();
    const resolvedMember: MemberAccount = {
      ...updatedMember,
      id: updatedMember.id || cleanUpdatedPhone,
      phone: cleanUpdatedPhone || updatedMember.phone,
      memberNumber: updatedMember.memberNumber || cleanUpdatedPhone || updatedMember.phone,
      registeredAt: updatedMember.registeredAt || nowIso,
      updatedAt: nowIso,
    };

    const nextMembers = mergeMembersLists(members, [resolvedMember], resolvedMember);
    setMembers(nextMembers);
    try {
      localStorage.setItem('chillhealthy_members', JSON.stringify(nextMembers));
    } catch {}

    if (
      currentMember &&
      (currentMember.id === updatedMember.id ||
        (cleanUpdatedPhone && normalizeMalaysianPhone(currentMember.phone || '') === cleanUpdatedPhone))
    ) {
      setCurrentMember(resolvedMember);
      try {
        localStorage.setItem('chillhealthy_current_member', JSON.stringify(resolvedMember));
      } catch {}
    }

    let nextRedemptions = redemptions;
    let confirmedRedemption: MealRedemption | undefined;
    if (resolvedMember.activePackage?.adminConfirmed === true) {
      const signupNo = resolvedMember.activePackage.signupOrderNo;
      nextRedemptions = redemptions.map((r) => {
        const rPhone = normalizeMalaysianPhone(r.memberPhone || '') || (r.memberPhone || '').replace(/\D/g, '');
        const isMatch =
          (signupNo && (r.orderNumber === signupNo || r.id === signupNo)) ||
          (r.orderType === 'Package Subscription' &&
            (r.memberId === resolvedMember.id || (cleanUpdatedPhone && rPhone === cleanUpdatedPhone)));
        if (isMatch) {
          const updatedR: MealRedemption = {
            ...r,
            adminConfirmed: true,
            status: r.status === 'Pending' ? 'Confirmed' : r.status,
            ...({ updatedAt: nowIso } as any),
          };
          confirmedRedemption = updatedR;
          return updatedR;
        }
        return r;
      });
      setRedemptions(nextRedemptions);
      try {
        localStorage.setItem('chillhealthy_redemptions', JSON.stringify(nextRedemptions));
      } catch {}
    }

    void pushSyncStore({
      upsertMember: resolvedMember,
      members: nextMembers,
      ...(confirmedRedemption ? { upsertRedemption: confirmedRedemption } : {}),
      redemptions: nextRedemptions,
      forceBroadcast: true,
    }).then((serverStore) => {
      if (serverStore) {
        applyRemoteSyncPayload(serverStore);
      }
    });
  };

  const handleAddMemberAccount = (newMember: MemberAccount) => {
    const nowIso = new Date().toISOString();
    const normPhone = normalizeMalaysianPhone(newMember.phone || '') || newMember.phone;
    const stampedMember: MemberAccount = {
      ...newMember,
      id: newMember.id || normPhone,
      memberNumber: normPhone,
      phone: normPhone,
      registeredAt: newMember.registeredAt || nowIso,
      updatedAt: nowIso,
    };

    setMembers((prev) => {
      const next = mergeMembersLists(prev, [stampedMember]);
      try {
        localStorage.setItem('chillhealthy_members', JSON.stringify(next));
      } catch {}
      void pushSyncStore({ upsertMember: stampedMember, members: next });
      return next;
    });
  };

  const handleDeleteMemberAccount = (memberId: string) => {
    const targetMember = members.find(
      (m) => m.id === memberId || normalizeMalaysianPhone(m.phone) === normalizeMalaysianPhone(memberId)
    );
    const normPhone = targetMember ? normalizeMalaysianPhone(targetMember.phone) : normalizeMalaysianPhone(memberId);

    try {
      const savedDelRaw = localStorage.getItem('chillhealthy_deleted_members');
      const savedDel: string[] = savedDelRaw ? JSON.parse(savedDelRaw) : [];
      const updatedDel = Array.from(
        new Set([...savedDel, memberId, ...(normPhone ? [normPhone] : []), ...(targetMember?.id ? [targetMember.id] : [])])
      );
      localStorage.setItem('chillhealthy_deleted_members', JSON.stringify(updatedDel));
    } catch {}

    setMembers((prev) => {
      const next = prev.filter(
        (m) =>
          m.id !== memberId &&
          (!normPhone || normalizeMalaysianPhone(m.phone) !== normPhone)
      );
      try {
        localStorage.setItem('chillhealthy_members', JSON.stringify(next));
      } catch {}
      void pushSyncStore({
        members: next,
        deletedMemberId: normPhone || memberId,
        replaceMembers: true,
      });
      return next;
    });

    setRedemptions((prev) => {
      const next = prev.filter(
        (r) =>
          r.memberId !== memberId &&
          (!normPhone || normalizeMalaysianPhone(r.memberPhone || '') !== normPhone)
      );
      try {
        localStorage.setItem('chillhealthy_redemptions', JSON.stringify(next));
      } catch {}
      return next;
    });

    if (
      currentMember &&
      (currentMember.id === memberId ||
        (normPhone && normalizeMalaysianPhone(currentMember.phone) === normPhone))
    ) {
      setCurrentMember(null);
      try {
        localStorage.removeItem('chillhealthy_current_member');
      } catch {}
    }
  };

  const handleSaveOfficialReceipt = (receipt: OfficialReceipt) => {
    setMembers((prev) => {
      const next = prev.map((m) => {
        if (m.id === receipt.memberId) {
          const existingList = m.officialReceipts || [];
          const index = existingList.findIndex((r) => r.id === receipt.id || r.receiptNumber === receipt.receiptNumber);
          const updatedList =
            index >= 0
              ? existingList.map((r, i) => (i === index ? receipt : r))
              : [receipt, ...existingList];
          const updatedMember: MemberAccount = {
            ...m,
            officialReceipts: updatedList,
          };
          if (currentMember?.id === m.id) {
            setCurrentMember(updatedMember);
          }
          return updatedMember;
        }
        return m;
      });
      try {
        localStorage.setItem('chillhealthy_members', JSON.stringify(next));
      } catch {}
      void pushSyncStore({ members: next });
      return next;
    });
  };

  // Delete / Cancel meal order with automatic quota restore for customer WITH RECORD
  const handleDeleteRedemptionOrder = (redemptionId: string, reason?: string): boolean => {
    const target = redemptions.find((r) => r.id === redemptionId);
    if (!target) return false;

    const refundQty = target.quantity || 1;
    const targetMember = members.find((m) => m.id === target.memberId || m.phone === target.memberPhone);
    const balanceBefore = targetMember?.activePackage?.remainingMeals || 0;
    const maxCap =
      targetMember?.activePackage?.totalMeals
        ? targetMember.activePackage.totalMeals + (targetMember.referralBonusMealsEarned || 0)
        : balanceBefore + refundQty;
    const balanceAfter = Math.min(maxCap, balanceBefore + refundQty);

    const deletionTimestamp = new Date().toLocaleString('en-MY', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    // 1. Create audit refund record
    const newRecord: MealDeletionRefundRecord = {
      id: `ref-${Date.now()}`,
      orderId: target.id,
      memberId: target.memberId,
      memberName: target.memberName,
      memberPhone: target.memberPhone,
      mealName: target.mealName,
      mealNameZh: target.mealNameZh,
      deliveryDate: target.deliveryDate,
      deliverySlot: target.deliverySlot,
      quantityRefunded: refundQty,
      balanceBeforeRefund: balanceBefore,
      balanceAfterRefund: balanceAfter,
      deletedAt: deletionTimestamp,
      reason: reason || 'Admin cancelled meal delivery & automatically restored quota to customer account',
      operator: 'Owner Admin (#admin)',
    };

    const nowIso = new Date().toISOString();
    let refundedMember: MemberAccount | undefined;
    const nextRefunds = [newRecord, ...refundRecords];
    const nextRedemptions = redemptions.filter(
      (r) => r.id !== redemptionId && (!target.orderNumber || r.orderNumber !== target.orderNumber)
    );
    const suspendedDates = siteSettings.disabledDeliveryDates || [];
    const nextMembers = members.map((m) => {
      if (m.id === target.memberId || m.phone === target.memberPhone) {
        const refundRes = refundMealsToPackageOrders(
          m,
          refundQty,
          target.packageOrderId,
          target.packageOrderNumber,
          suspendedDates
        );
        const restoredRefTag = refundRes.restoredOrder?.orderNumber
          ? ` [Plan #${refundRes.restoredOrder.orderNumber}: ${refundRes.restoredOrder.remainingMeals}/${refundRes.restoredOrder.totalMeals}]`
          : '';
        const updated: MemberAccount = {
          ...m,
          updatedAt: nowIso,
          packageOrders: refundRes.updatedOrders,
          activePackage: refundRes.updatedActivePackage,
          creditsHistory: [
            {
              id: `cr-refund-${Date.now()}`,
              date: nowIso.split('T')[0],
              type: 'refund' as const,
              amount: refundQty,
              note: `Quota Refund: Order #${target.id} (${target.mealName} for ${target.deliveryDate}) cancelled. +${refundQty} meal restored${restoredRefTag} (New total balance: ${refundRes.updatedActivePackage?.remainingMeals ?? balanceAfter} meals).`,
            },
            ...(m.creditsHistory || []),
          ],
        };

        refundedMember = updated;
        if (currentMember?.id === m.id) {
          setCurrentMember(updated);
          try {
            localStorage.setItem('chillhealthy_current_member', JSON.stringify(updated));
          } catch {}
        }
        return updated;
      }
      return m;
    });

    setRefundRecords(nextRefunds);
    setRedemptions(nextRedemptions);
    setMembers(nextMembers);
    try {
      localStorage.setItem('chillhealthy_refund_records', JSON.stringify(nextRefunds));
      localStorage.setItem('chillhealthy_redemptions', JSON.stringify(nextRedemptions));
      localStorage.setItem('chillhealthy_members', JSON.stringify(nextMembers));
    } catch {}
    const deletedIds = Array.from(
      new Set([redemptionId, target.id, target.orderNumber].filter(Boolean) as string[])
    );
    void pushSyncStore({
      ...(refundedMember ? { upsertMember: refundedMember } : {}),
      refundRecords: nextRefunds,
      redemptions: nextRedemptions,
      members: nextMembers,
      deletedRedemptionId: redemptionId,
      deletedRedemptionIds: deletedIds,
      forceBroadcast: true,
    });

    return true;
  };

  // Toggle delivery dates disabled/enabled by admin (advance or same day)
  const handleToggleDisabledDeliveryDate = (dateStr: string) => {
    setSiteSettings((prev) => {
      const current = prev.disabledDeliveryDates || [];
      const exists = current.includes(dateStr);
      const updated = exists ? current.filter((d) => d !== dateStr) : [...current, dateStr].sort();
      const nextSettings = { ...prev, disabledDeliveryDates: updated };
      try {
        localStorage.setItem('chillhealthy_settings', JSON.stringify(nextSettings));
      } catch {}
      void pushSyncStore({ siteSettings: nextSettings });
      return nextSettings;
    });
  };

  // Synchronize Malaysia weekday bank holidays up to 3 months ahead
  const handleSyncMalaysiaBankHolidays = (monthsAhead: number = 3) => {
    const current = siteSettings.disabledDeliveryDates || [];
    const syncRes = synchronizeMalaysiaWeekdayBankHolidays(current, new Date(), monthsAhead);
    const nextSettings = {
      ...siteSettings,
      disabledDeliveryDates: syncRes.updatedDisabledDates,
      lastBankHolidaySyncDate: new Date().toISOString().split('T')[0],
    };
    setSiteSettings(nextSettings);
    try {
      localStorage.setItem('chillhealthy_settings', JSON.stringify(nextSettings));
    } catch {}
    void pushSyncStore({ siteSettings: nextSettings });
    return syncRes;
  };

  // Reset password by handphone (for WhatsApp TAC verification)
  const handleResetPasswordByPhone = (phoneOrNum: string, newPass: string): boolean => {
    let updatedAny = false;
    setMembers((prev) => {
      const next = prev.map((m) => {
        if (doesMemberMatchLoginInput(m, phoneOrNum)) {
          updatedAny = true;
          const updated = { ...m, password: newPass };
          if (currentMember?.id === m.id) {
            setCurrentMember(updated);
            try {
              localStorage.setItem('chillhealthy_current_member', JSON.stringify(updated));
            } catch {}
          }
          return updated;
        }
        return m;
      });
      if (updatedAny) {
        try {
          localStorage.setItem('chillhealthy_members', JSON.stringify(next));
        } catch {}
        void pushSyncStore({ members: next });
      }
      return next;
    });
    return updatedAny;
  };

  // Toggle Portion Upsize on a specific Meal Plan in the cart (e.g. +RM 50 for 10 meals, +RM 100 for 20 meals)
  const handleTogglePlanUpsize = (cartItemId: string) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.cartItemId === cartItemId && (item.type === 'plan' || Boolean(item.planDetails))) {
          const mealsTotal = item.planDetails?.mealsTotal || 10;
          const upsizeRate = item.planDetails?.upsizeCost || mealsTotal * 5;
          const currentlyUpsized = Boolean(item.planDetails?.isUpsized);
          const nextUpsized = !currentlyUpsized;
          const priceDelta = nextUpsized ? upsizeRate : -upsizeRate;
          const newPrice = Math.max(0, item.price + priceDelta);

          // Clean up titles
          const cleanTitleEn = item.title.replace(/\s*\(Upsized Portion\)/g, '').trim();
          const cleanTitleZh = item.titleZh.replace(/（加大分量版）/g, '').trim();

          const updatedTitle = nextUpsized ? `${cleanTitleEn} (Upsized Portion)` : cleanTitleEn;
          const updatedTitleZh = nextUpsized ? `${cleanTitleZh}（加大分量版）` : cleanTitleZh;

          return {
            ...item,
            title: language === 'en' ? updatedTitle : updatedTitleZh,
            titleZh: updatedTitleZh,
            price: newPrice,
            planDetails: {
              ...item.planDetails!,
              isUpsized: nextUpsized,
              upsizeCost: upsizeRate,
            },
            notes: nextUpsized ? `Portion Upsized (+RM${upsizeRate})` : undefined,
          };
        }
        return item;
      })
    );
  };

  // Helper to sync cart to Supabase under currentMember's sync_key whenever cart changes
  const syncMemberCartToCloud = (nextCart: CartItem[]) => {
    if (!currentMember) return;
    const mKey = buildMemberSyncKey(
      currentMember.phone || currentMember.memberNumber || currentMember.id
    );
    if (mKey) {
      void upsertMemberKeySyncData(mKey, {
        member: currentMember,
        cart: nextCart,
      });
    }
  };

  // Cart operations
  const executeAddToCart = (newItem: CartItem) => {
    setCart((prevCart) => {
      const existingIdx = prevCart.findIndex(
        (i) =>
          i.type === newItem.type &&
          i.title === newItem.title &&
          JSON.stringify(i.substitutions) === JSON.stringify(newItem.substitutions) &&
          JSON.stringify(i.planDetails) === JSON.stringify(newItem.planDetails) &&
          i.notes === newItem.notes
      );

      let nextCart: CartItem[];
      if (existingIdx > -1) {
        const updated = [...prevCart];
        updated[existingIdx].quantity += newItem.quantity;
        nextCart = updated;
      } else {
        nextCart = [...prevCart, newItem];
      }
      syncMemberCartToCloud(nextCart);
      return nextCart;
    });

    setIsCartOpen(true);
  };

  const handleAddToCart = (newItem: CartItem) => {
    // If adding an ala carte meal (type: 'meal') and customer is a registered member
    const isAlaCarte = newItem.type === 'meal' && !newItem.planDetails;
    const isMember = Boolean(currentMember || justRegisteredMember);
    const hasActivePlan = Boolean(currentMember?.activePackage && currentMember.activePackage.remainingMeals > 0);
    const hasDismissedUrge = (() => {
      try {
        return sessionStorage.getItem('chillhealthy_dismiss_urge_plan') === 'true';
      } catch {
        return false;
      }
    })();

    // User requirement: "Pls pop up urge to buy a plan before order ala carte after customer register as a member, any how, after urge on buying plan, pls allow customer to order ala carte too"
    if (isAlaCarte && isMember && !hasActivePlan && !hasDismissedUrge) {
      setPendingAlaCarteItem(newItem);
      setIsUrgePlanModalOpen(true);
      return;
    }

    executeAddToCart(newItem);
  };

  const handleQuickAdd = (meal: MealItem) => {
    const cartItem: CartItem = {
      cartItemId: `quick-${meal.id}-${Date.now()}`,
      type: 'meal',
      title: language === 'en' ? meal.name : meal.nameZh,
      titleZh: meal.nameZh,
      price: meal.price,
      quantity: 1,
      image: meal.image,
      calories: meal.calories,
      protein: meal.protein,
      substitutions: {
        dressingOnSide: true,
      },
    };
    handleAddToCart(cartItem);
  };

  const handleUpdateQuantity = (cartItemId: string, delta: number) => {
    setCart((prev) => {
      const nextCart = prev
        .map((item) => {
          if (item.cartItemId === cartItemId) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[];
      syncMemberCartToCloud(nextCart);
      return nextCart;
    });
  };

  // If user deletes a main plan, its upsize portion is deleted automatically
  // Standalone upsize cannot exist without a plan
  const handleRemoveItem = (cartItemId: string) => {
    setCart((prev) => {
      let nextCart = prev.filter(
        (item) => item.cartItemId !== cartItemId && !item.cartItemId.startsWith('upsize-')
      );
      const hasPlan = nextCart.some((i) => i.type === 'plan' || Boolean(i.planDetails));
      if (!hasPlan) {
        nextCart = nextCart.filter((i) => !i.title.toLowerCase().includes('upsize'));
      }
      syncMemberCartToCloud(nextCart);
      return nextCart;
    });
  };

  const handleProceedToCheckout = () => {
    setIsCartOpen(false);
    setIsCheckoutOpen(true);
  };

  const handleOrderCompleted = () => {
    setCart([]);
    syncMemberCartToCloud([]);
  };

  const scrollToSection = (id: string) => {
    setActiveSection(id);
    if (id in expandedSections && !expandedSections[id]) {
      setExpandedSections((prev) => ({ ...prev, [id]: true }));
    }
    setTimeout(() => {
      const element = document.getElementById(id);
      if (element) {
        const yOffset = -135;
        const y = element.getBoundingClientRect().top + window.pageYOffset + yOffset;
        window.scrollTo({ top: y, behavior: 'smooth' });
      }
    }, 60);
  };

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col font-sans text-stone-900 overflow-x-hidden w-full">
      {/* Navigation Header with Member & Back Office */}
      <Header
        language={language}
        setLanguage={setLanguage}
        cart={cart}
        setIsCartOpen={setIsCartOpen}
        activeSection={activeSection}
        setActiveSection={setActiveSection}
        onOpenCalorieModal={() => setIsCalorieModalOpen(true)}
        siteSettings={siteSettings}
        currentMember={currentMember}
        onOpenMemberPortal={() => setIsMemberPortalOpen(true)}
        onOpenBackOffice={() => setIsBackOfficeOpen(true)}
      />

      {/* Main Content Sections */}
      <main className="flex-1">
        {/* Highest Viewed IG Video Showcase Hosted at Top of Home Page */}
        <TopInstagramVideoShowcase
          language={language}
          siteSettings={siteSettings}
          onExploreMenu={() => scrollToSection('menu')}
          onViewPlans={() => scrollToSection('plans')}
        />

        <HeroBanner
          language={language}
          onExploreMenu={() => scrollToSection('menu')}
          onViewPlans={() => scrollToSection('plans')}
          onViewOrderGuide={() => scrollToSection('order-guide')}
          siteSettings={siteSettings}
          menuItems={menuItems}
          onSelectMeal={(meal) => setSelectedMealForDetail(meal)}
        />

        <MenuSection
          language={language}
          onSelectMeal={(meal) => setSelectedMealForDetail(meal)}
          onQuickAdd={handleQuickAdd}
          menuItems={menuItems}
        />

        <MealPlansSection
          language={language}
          onAddPlanToCart={handleAddToCart}
          packages={packages}
          onOpenMemberPortal={() => setIsMemberPortalOpen(true)}
          siteSettings={siteSettings}
        />

        {/* Explore More Sections Toolbar with Quick Tabs & Expand All */}
        <div className="bg-stone-100/90 py-4 sm:py-5 border-y border-stone-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="text-xs font-heading font-extrabold text-stone-700 uppercase tracking-wider mr-1">
                  {language === 'en' ? 'Explore More:' : '专区导览：'}
                </span>
                {[
                  { id: 'order-guide', labelEn: 'Order Guide (3 Steps)', labelZh: '订餐与确认流程', icon: '📣' },
                  { id: 'story', labelEn: '65°C Sous-Vide Story', labelZh: '慢煮故事与品质', icon: '🌱' },
                  { id: 'instagram', labelEn: 'Social & Reviews', labelZh: '社群好评打卡', icon: '📸' },
                  { id: 'delivery', labelEn: 'Delivery Coverage', labelZh: '配送范围与邮编', icon: '🚚' },
                ].map((tab) => {
                  const isOpen = expandedSections[tab.id];
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        toggleSection(tab.id);
                        if (!isOpen) {
                          setTimeout(() => scrollToSection(tab.id), 80);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        isOpen
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'bg-white text-stone-700 hover:bg-stone-200 border border-stone-200'
                      }`}
                    >
                      <span>{tab.icon}</span>
                      <span>{language === 'en' ? tab.labelEn : tab.labelZh}</span>
                      <span className="text-[10px] opacity-75">{isOpen ? '▲' : '▾'}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  const anyOpen = Object.values(expandedSections).some(Boolean);
                  handleExpandAllSections(!anyOpen);
                }}
                className="text-xs font-bold text-emerald-800 hover:text-emerald-950 underline underline-offset-4 transition-colors cursor-pointer"
              >
                {Object.values(expandedSections).some(Boolean)
                  ? (language === 'en' ? 'Collapse All Sections' : '全部收起')
                  : (language === 'en' ? 'Expand All Sections' : '全部展开查看')}
              </button>
            </div>
          </div>
        </div>

        <OrderGuideSection
          language={language}
          siteSettings={siteSettings}
          onSelectPlansClick={() => scrollToSection('plans')}
          onOpenMemberPortal={() => setIsMemberPortalOpen(true)}
          isExpanded={expandedSections['order-guide']}
          onToggleExpand={() => toggleSection('order-guide')}
        />

        <BrandStorySection
          language={language}
          siteSettings={siteSettings}
          isExpanded={expandedSections['story']}
          onToggleExpand={() => toggleSection('story')}
        />

        <InstagramFeedSection
          language={language}
          siteSettings={siteSettings}
          isExpanded={expandedSections['instagram']}
          onToggleExpand={() => toggleSection('instagram')}
          onSelectMealByName={(name) => {
            const found = menuItems.find((m) =>
              m.name.toLowerCase().includes(name.toLowerCase()) ||
              name.toLowerCase().includes(m.name.toLowerCase())
            );
            if (found) {
              setSelectedMealForDetail(found);
            } else {
              scrollToSection('menu');
            }
          }}
        />

        <DeliverySection
          language={language}
          siteSettings={siteSettings}
          isExpanded={expandedSections['delivery']}
          onToggleExpand={() => toggleSection('delivery')}
        />
      </main>

      {/* Footer with WhatsApp, Member & Back Office Links */}
      <Footer
        language={language}
        siteSettings={siteSettings}
        onNavigate={scrollToSection}
        onOpenCalorie={() => setIsCalorieModalOpen(true)}
        onOpenMemberPortal={() => setIsMemberPortalOpen(true)}
        onOpenBackOffice={() => setIsBackOfficeOpen(true)}
        currentMember={currentMember}
      />

      {/* Calorie & TDEE Goal Matcher Modal */}
      {isCalorieModalOpen && (
        <CalorieGoalCalculator
          language={language}
          isOpen={isCalorieModalOpen}
          onClose={() => setIsCalorieModalOpen(false)}
          onSelectRecommendedMeal={(meal) => setSelectedMealForDetail(meal)}
          currentMember={currentMember}
          menuItems={menuItems}
          outOfStockDishes={siteSettings.outOfStockDishes || []}
          onOpenPlans={() => {
            setIsCalorieModalOpen(false);
            scrollToSection('plans');
          }}
          onOpenMemberPortal={() => {
            setIsCalorieModalOpen(false);
            setIsMemberPortalOpen(true);
          }}
          onOpenMenu={() => {
            setIsCalorieModalOpen(false);
            scrollToSection('menu');
          }}
        />
      )}

      {/* Slide-out Cart Drawer */}
      {isCartOpen && (
        <CartDrawer
          isOpen={isCartOpen}
          onClose={() => setIsCartOpen(false)}
          cart={cart}
          language={language}
          onUpdateQuantity={handleUpdateQuantity}
          onRemoveItem={handleRemoveItem}
          onProceedToCheckout={handleProceedToCheckout}
          onBrowsePlans={() => {
            const plansEl = document.getElementById('plans');
            if (plansEl) {
              plansEl.scrollIntoView({ behavior: 'smooth' });
            }
          }}
          onTogglePlanUpsize={handleTogglePlanUpsize}
        />
      )}

      {/* Checkout & WhatsApp Order Modal */}
      {isCheckoutOpen && (
        <CheckoutModal
          isOpen={isCheckoutOpen}
          onClose={() => setIsCheckoutOpen(false)}
          cart={cart}
          language={language}
          siteSettings={siteSettings}
          members={members}
          currentMember={currentMember}
          onOrderCompleted={handleOrderCompleted}
          onPackageOrdered={handlePackageOrdered}
          onOpenMemberPortal={() => setIsMemberPortalOpen(true)}
          onRegisterCustomer={handleRegisterCustomerFromCheckout}
          onOrderPlaced={(orderRecord) => {
            const updated = [orderRecord, ...redemptions];
            setRedemptions(updated);
            try {
              localStorage.setItem('chillhealthy_redemptions', JSON.stringify(updated));
            } catch {}
            const orderKey = buildMemberSyncKey(orderRecord.memberPhone || orderRecord.memberId);
            if (orderKey) {
              void upsertMemberKeySyncData(orderKey, { redemptions: [orderRecord] });
            }
            void pushSyncStore({
              upsertRedemption: orderRecord,
              redemptions: updated,
              forceBroadcast: true,
            });
          }}
        />
      )}

      {/* Customer Member Portal & Daily Meal Redemption Modal */}
      {isMemberPortalOpen && (
        <MemberPortalModal
          isOpen={isMemberPortalOpen}
          onClose={() => setIsMemberPortalOpen(false)}
          language={language}
          currentMember={currentMember}
          onLogin={handleMemberLogin}
          onLogout={handleMemberLogout}
          onRegister={handleMemberRegister}
          onRedeemMeal={handleRedeemMeal}
          onBatchRedeemMeals={handleBatchRedeemMeals}
          onUpdateMemberAddresses={handleUpdateMemberAddresses}
          onUpdateMemberPassword={handleUpdateMemberPassword}
          onResetPasswordByPhone={handleResetPasswordByPhone}
          menuItems={menuItems}
          packages={packages}
          allRedemptions={redemptions}
          members={members}
          siteSettings={siteSettings}
          onSelectMeal={(meal) => setSelectedMealForDetail(meal)}
          onOpenMenu={() => {
            setIsMemberPortalOpen(false);
            scrollToSection('menu');
          }}
          onOpenPlans={() => {
            setIsMemberPortalOpen(false);
            scrollToSection('plans');
          }}
          onOpenCalorie={() => {
            setIsMemberPortalOpen(false);
            setIsCalorieModalOpen(true);
          }}
          onSelectPackageToBuy={(pkg) => {
            setIsMemberPortalOpen(false);
            const cartItem: CartItem = {
              cartItemId: `plan-${pkg.id}-${Date.now()}`,
              type: 'plan',
              title: language === 'en' ? pkg.title : pkg.titleZh,
              titleZh: pkg.titleZh,
              price: pkg.totalPrice,
              quantity: 1,
              image: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
              planDetails: {
                days: pkg.days,
                mealsTotal: pkg.mealsTotal,
                deliveryTime: 'lunch',
              },
            };
            handleAddToCart(cartItem);
          }}
        />
      )}

      {/* Back Office CMS for Maintenance */}
      {isBackOfficeOpen && (
        <BackOfficeModal
          isOpen={isBackOfficeOpen}
          onClose={() => {
            setIsBackOfficeOpen(false);
            if (
              window.location.search.includes('admin') ||
              window.location.search.includes('backoffice') ||
              window.location.hash.includes('admin')
            ) {
              window.history.replaceState(null, '', window.location.pathname);
            }
          }}
          language={language}
          siteSettings={siteSettings}
          onUpdateSiteSettings={handleUpdateSiteSettings}
          packages={packages}
          onUpdatePackages={handleUpdatePackages}
          menuItems={menuItems}
          onUpdateMenuItems={handleUpdateMenuItems}
          redemptions={redemptions}
          onUpdateRedemptionStatus={handleUpdateRedemptionStatus}
          onBatchUpdateRedemptionStatus={handleBatchUpdateRedemptionStatus}
          onUpdateRedemptionOrder={handleUpdateRedemptionOrder}
          onDeleteRedemptionOrder={handleDeleteRedemptionOrder}
          onToggleDisabledDeliveryDate={handleToggleDisabledDeliveryDate}
          onSyncMalaysiaBankHolidays={handleSyncMalaysiaBankHolidays}
          members={members}
          onUpdateMemberCredits={handleUpdateMemberCredits}
          onUpdateMemberAccount={handleUpdateMemberAccount}
          onAddMemberAccount={handleAddMemberAccount}
          onDeleteMemberAccount={handleDeleteMemberAccount}
          onSaveOfficialReceipt={handleSaveOfficialReceipt}
          onSynchronizeData={handleSynchronizeData}
          onAdminRedeemMeal={(data) => handleRedeemMeal(data, true)}
          refundRecords={refundRecords}
          initialTab={backOfficeTab}
        />
      )}

      {/* Urge to Buy a Plan Before Ordering Ala Carte Modal */}
      <UrgeBuyPlanModal
        isOpen={isUrgePlanModalOpen}
        onClose={() => {
          setIsUrgePlanModalOpen(false);
          if (pendingAlaCarteItem) {
            executeAddToCart(pendingAlaCarteItem);
            setPendingAlaCarteItem(null);
          }
        }}
        onSelectPlan={() => {
          setIsUrgePlanModalOpen(false);
          setPendingAlaCarteItem(null);
          scrollToSection('plans');
        }}
        onProceedAlaCarte={() => {
          setIsUrgePlanModalOpen(false);
          try {
            sessionStorage.setItem('chillhealthy_dismiss_urge_plan', 'true');
          } catch {
            // ignore
          }
          if (pendingAlaCarteItem) {
            executeAddToCart(pendingAlaCarteItem);
            setPendingAlaCarteItem(null);
          }
        }}
        language={language}
        pendingItemTitle={
          pendingAlaCarteItem
            ? language === 'en'
              ? pendingAlaCarteItem.title
              : pendingAlaCarteItem.titleZh || pendingAlaCarteItem.title
            : undefined
        }
      />

      {/* Meal Detail Customization Modal - Rendered at Top Layer (z-[90]) so customer can view & close any item across Mobile, Tablet, and Website */}
      {selectedMealForDetail && (
        <MealDetailModal
          meal={selectedMealForDetail}
          language={language}
          onClose={() => setSelectedMealForDetail(null)}
          onAddToCart={handleAddToCart}
          onUpdateMeal={(updatedMeal) => {
            const next = menuItems.map((m) => (m.id === updatedMeal.id ? updatedMeal : m));
            handleUpdateMenuItems(next);
            setSelectedMealForDetail(updatedMeal);
          }}
        />
      )}
    </div>
  );
}
