import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Shield,
  Phone,
  MessageCircle,
  Package,
  Image as ImageIcon,
  Utensils,
  CheckCircle,
  Save,
  Plus,
  Trash2,
  Edit2,
  Edit3,
  Upload,
  AlertTriangle,
  Users,
  Clock,
  MapPin,
  ExternalLink,
  Calendar,
  AlertCircle,
  Sparkles,
  Lock,
  UserCheck,
  Eye,
  EyeOff,
  Link as LinkIcon,
  LogOut,
  Copy,
  KeyRound,
  RefreshCw,
  FileSpreadsheet,
  Download,
  Search,
  Filter,
  ArrowLeft,
  Store,
  CalendarOff,
  RotateCcw,
  FileText,
  Printer,
  Receipt,
  CreditCard,
  Share2,
  Camera,
  Grid2X2,
  Landmark,
  Instagram,
  CheckSquare,
  Square,
  Send,
  Layers,
  QrCode,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  ArrowUpDown,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  Language,
  SiteSettings,
  MealPlan,
  MealItem,
  MealRedemption,
  MemberAccount,
  MemberPackageOrder,
  MealDeletionRefundRecord,
  OfficialReceipt,
} from '../types';
import {
  getMemberPackageOrders,
  getPendingPackageOrders,
  getPackageOrderStatus,
  addSeparatePackageOrderToMember,
  confirmSpecificPackageOrder,
  deductMealsFromPackageOrdersFIFO,
  deriveActivePackageSummary,
  normalizePackageOrder,
  sortPackageOrdersFIFO,
  resolvePackageOrderPricing,
  applyUpsizeToPackageOrder,
  formatPlanTitleWithUpsize,
} from '../utils/packageOrders';
import {
  getUpcomingMalaysiaBankHolidays,
  getUpcomingMalaysiaWeekdayBankHolidays,
  synchronizeMalaysiaWeekdayBankHolidays,
  MalaysiaBankHoliday,
} from '../utils/malaysiaHolidays';
import { ChillLogo } from './ChillLogo';
import { MEAL_ITEMS, DELIVERY_AREAS } from '../data/menuData';
import {
  RedemptionCalendarPicker,
  formatLocalYMD,
  isWeekendDateStr,
  getNextValidWorkdayStr,
  getMalaysiaTimeCutoffInfo,
} from './RedemptionCalendarPicker';
import {
  buildWhatsAppUrl,
  OFFICIAL_WA_DISPLAY,
  buildCustomerWhatsAppAutoReplyUrl,
  buildOrderConfirmationAutoReply,
  generateUniqueOrderNumber,
} from '../utils/whatsapp';
import { DuitNowPaymentCard } from './DuitNowPaymentCard';
import { OfficialReceiptModal } from './OfficialReceiptModal';
import { ThermalStickerPrintModal } from './ThermalStickerPrintModal';
import { createDefaultOfficialReceipt, generateReceiptNumber } from '../utils/receipt';
import {
  getPlanValidityDays,
  calculateMonFriExpiryDate,
  getEffectivePackageExpiry,
  checkPlanAutoReviveEligibility,
  getTodayStr,
} from '../utils/packageExpiry';
import { normalizeMalaysianPhone } from '../utils/malaysiaPhone';
import {
  filterOutDeletedMembers,
  filterOutDeletedRedemptions,
  reconcileRedemptionsFromMembers,
  pushSyncStore,
  isValidCustomQrUrl,
  sortMenuItemsOutOfStockLast,
  SYNC_CLIENT_ID,
} from '../utils/syncClient';
import {
  upsertFirebaseSyncKey,
  FIREBASE_QR_SYNC_KEY,
} from '../utils/firebaseClient';

interface BackOfficeModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
  siteSettings: SiteSettings;
  onUpdateSiteSettings: (settings: SiteSettings) => void;
  packages: MealPlan[];
  onUpdatePackages: (packages: MealPlan[]) => void;
  menuItems: MealItem[];
  onUpdateMenuItems: (items: MealItem[]) => void;
  redemptions: MealRedemption[];
  onUpdateRedemptionStatus: (id: string, newStatus: MealRedemption['status']) => void;
  onBatchUpdateRedemptionStatus?: (ids: string[], newStatus: MealRedemption['status']) => void;
  members: MemberAccount[];
  onUpdateMemberCredits: (memberId: string, deltaMeals: number) => void;
  initialTab?: 'settings' | 'packages' | 'menu' | 'redemptions' | 'members';
  onUpdateRedemptionOrder?: (order: MealRedemption) => void;
  onDeleteRedemptionOrder?: (id: string, reason?: string) => boolean;
  onToggleDisabledDeliveryDate?: (dateStr: string) => void;
  onSyncMalaysiaBankHolidays?: (monthsAhead?: number) => any;
  onUpdateMemberAccount?: (member: MemberAccount) => void;
  onAddMemberAccount?: (member: MemberAccount) => void;
  onDeleteMemberAccount?: (memberId: string) => void;
  onEnterLiveEditMode?: () => void;
  onAdminAuthChange?: (isAuthenticated: boolean) => void;
  refundRecords?: MealDeletionRefundRecord[];
  onSaveOfficialReceipt?: (receipt: OfficialReceipt) => void;
  onSynchronizeData?: () => void;
  onAdminRedeemMeal?: (redemption: Omit<MealRedemption, 'id' | 'createdAt' | 'status'>) => boolean;
}

export const BackOfficeModal: React.FC<BackOfficeModalProps> = ({
  isOpen,
  onClose,
  language,
  siteSettings,
  onUpdateSiteSettings,
  packages,
  onUpdatePackages,
  menuItems,
  onUpdateMenuItems,
  redemptions,
  onUpdateRedemptionStatus,
  onBatchUpdateRedemptionStatus,
  members,
  onUpdateMemberCredits,
  initialTab = 'settings',
  onUpdateRedemptionOrder,
  onDeleteRedemptionOrder,
  onToggleDisabledDeliveryDate,
  onSyncMalaysiaBankHolidays,
  onUpdateMemberAccount,
  onAddMemberAccount,
  onDeleteMemberAccount,
  onEnterLiveEditMode,
  onAdminAuthChange,
  refundRecords = [],
  onSaveOfficialReceipt,
  onSynchronizeData,
  onAdminRedeemMeal,
}) => {
  // Stored admin credentials in localStorage (configurable by admin)
  const [adminCredentials, setAdminCredentials] = useState<{ username: string; password: string }>(() => {
    try {
      const saved = localStorage.getItem('chill_admin_credentials');
      return saved ? JSON.parse(saved) : { username: 'admin', password: 'chill@2026' };
    } catch {
      return { username: 'admin', password: 'chill@2026' };
    }
  });

  // Admin authentication state: check sessionStorage
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('chill_admin_auth') === 'true';
    } catch {
      return false;
    }
  });

  const [adminUsernameInput, setAdminUsernameInput] = useState('');
  const [adminPassInput, setAdminPassInput] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminAuthError, setAdminAuthError] = useState('');
  const [copyLinkSuccess, setCopyLinkSuccess] = useState(false);

  // Form for changing admin credentials in Settings tab
  const [newAdminUser, setNewAdminUser] = useState(adminCredentials.username);
  const [newAdminPass, setNewAdminPass] = useState(adminCredentials.password);

  // Active navigation tab
  const [activeTab, setActiveTab] = useState<'settings' | 'packages' | 'menu' | 'redemptions' | 'members'>(initialTab);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Automatically pull latest cloud orders & members when Back Office opens or switches to Kitchen Orders / Members tab
  useEffect(() => {
    if (isOpen && (activeTab === 'redemptions' || activeTab === 'members')) {
      onSynchronizeData?.();
    }
  }, [isOpen, activeTab]);

  // Kitchen Preparation Orders & Report State
  const [kitchenSearch, setKitchenSearch] = useState('');
  const [kitchenDateFilter, setKitchenDateFilter] = useState('all');
  const [kitchenSlotFilter, setKitchenSlotFilter] = useState<'all' | 'lunch' | 'dinner'>('all');
  const [kitchenStatusFilter, setKitchenStatusFilter] = useState<'all' | 'Pending' | 'Prepping in Kitchen' | 'Out for Delivery' | 'Delivered'>('all');
  const [kitchenOrderTypeFilter, setKitchenOrderTypeFilter] = useState<'all' | 'Ala Carte Bento' | 'Meal Plan Redemption' | 'Package Subscription'>('all');
  const [previewAutoReplyOrder, setPreviewAutoReplyOrder] = useState<MealRedemption | null>(null);
  const [copiedReplyText, setCopiedReplyText] = useState<boolean>(false);
  const [editingOrder, setEditingOrder] = useState<MealRedemption | null>(null);
  const [editOrderSaveAddrToProfile, setEditOrderSaveAddrToProfile] = useState<'none' | 'addr1' | 'addr2'>('none');

  const findMemberForRedemption = (red: Pick<MealRedemption, 'memberId' | 'memberPhone'>): MemberAccount | undefined => {
    const normalizedPhone = normalizeMalaysianPhone(red.memberPhone || '');
    return members.find(
      (m) =>
        (red.memberId && m.id === red.memberId) ||
        (normalizedPhone && normalizeMalaysianPhone(m.phone || '') === normalizedPhone)
    );
  };

  const openEditOrderModal = (order: MealRedemption) => {
    setEditingOrder({ ...order });
    setEditOrderSaveAddrToProfile('none');
  };
  const [customTurnOffDate, setCustomTurnOffDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  // Thermal Sticker Print Modal State (A6 / 6-inch sticker PDF sorted by customer name)
  const [isThermalStickerModalOpen, setIsThermalStickerModalOpen] = useState(false);
  const [thermalStickerDateFilter, setThermalStickerDateFilter] = useState<string>('all');
  const [thermalStickerSelectedIds, setThermalStickerSelectedIds] = useState<string[]>([]);

  // Redemptions Sub-view: Active orders vs Deleted order refund records audit
  const [redemptionSubView, setRedemptionSubView] = useState<'active' | 'refunds'>('active');
  const [orderToDelete, setOrderToDelete] = useState<MealRedemption | null>(null);
  const [deletionReasonInput, setDeletionReasonInput] = useState<string>('Kitchen maintenance / Customer requested schedule cancellation. Restored quota to package balance.');
  const [refundSearch, setRefundSearch] = useState<string>('');
  const [pendingPlanSelectionByPhone, setPendingPlanSelectionByPhone] = useState<Record<string, string>>({});
  const [pendingUpsizeSelectionByPhone, setPendingUpsizeSelectionByPhone] = useState<
    Record<string, { isUpsized: boolean; upsizePrice: number }>
  >({});
  const [upsizeModalTarget, setUpsizeModalTarget] = useState<{
    member: MemberAccount;
    order: MemberPackageOrder;
    isUpsized: boolean;
    basePrice: number;
    upsizePrice: number;
    note: string;
  } | null>(null);

  // Local editable copy of Site Settings
  const [formSettings, setFormSettings] = useState<SiteSettings>({ ...siteSettings });
  const kitchenPhotoFileInputRef = useRef<HTMLInputElement>(null);
  const heroComboPhotoFileInputRef = useRef<HTMLInputElement>(null);
  const paymentQrFileInputRef = useRef<HTMLInputElement>(null);

  // Sync formSettings whenever siteSettings updates from external changes (preserving valid attached QR photo)
  useEffect(() => {
    setFormSettings((prev) => {
      const incomingQr = isValidCustomQrUrl(siteSettings.paymentQrUrl)
        ? siteSettings.paymentQrUrl!
        : '';
      const prevQr = isValidCustomQrUrl(prev.paymentQrUrl) ? prev.paymentQrUrl! : '';
      return {
        ...siteSettings,
        paymentQrUrl: incomingQr || prevQr || '',
      };
    });
  }, [siteSettings]);

  // Local editable copy of Packages
  const [editablePackages, setEditablePackages] = useState<MealPlan[]>(JSON.parse(JSON.stringify(packages)));
  const [selectedPlanForEdit, setSelectedPlanForEdit] = useState<MealPlan | null>(editablePackages[0] || null);

  // Keep local editablePackages synchronized with external packages
  useEffect(() => {
    setEditablePackages(packages);
    if (selectedPlanForEdit) {
      const refreshed = packages.find((p) => p.id === selectedPlanForEdit.id);
      if (refreshed) {
        setSelectedPlanForEdit(refreshed);
      }
    }
  }, [packages]);

  // Local editable copy of Menu (always keeps out-of-stock dishes arranged last)
  const [editableMenu, setEditableMenu] = useState<MealItem[]>(() =>
    sortMenuItemsOutOfStockLast(JSON.parse(JSON.stringify(menuItems)), siteSettings.outOfStockDishes)
  );
  const [selectedMealForEdit, setSelectedMealForEdit] = useState<MealItem | null>(editableMenu[0] || null);
  const [menuSearch, setMenuSearch] = useState('');
  const [menuStockFilter, setMenuStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all');
  const dishImageFileInputRef = useRef<HTMLInputElement>(null);

  // Keep local editableMenu synchronized with external menuItems
  useEffect(() => {
    const sorted = sortMenuItemsOutOfStockLast(menuItems, siteSettings.outOfStockDishes);
    setEditableMenu(sorted);
    if (selectedMealForEdit) {
      const refreshed = sorted.find((m) => m.id === selectedMealForEdit.id);
      if (refreshed) {
        setSelectedMealForEdit(refreshed);
      } else {
        setSelectedMealForEdit(sorted[0] || null);
      }
    } else if (sorted.length > 0) {
      setSelectedMealForEdit(sorted[0]);
    }
  }, [menuItems, siteSettings.outOfStockDishes]);

  // Success toast & Synchronize Data state
  const [toastMsg, setToastMsg] = useState('');
  const [isSyncingData, setIsSyncingData] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem('chillhealthy_last_sync');
    } catch {
      return null;
    }
  });

  // Hard refresh localStorage data, push/pull cross-device state, and dispatch StorageEvent across all application tabs
  const handleSynchronizeData = () => {
    setIsSyncingData(true);
    try {
      // 1. Flush any in-memory BackOffice edits (menu stock, settings, packages) first so they are never lost
      const outOfStockIds = editableMenu.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
      const mergedSettings: SiteSettings = {
        ...siteSettings,
        ...formSettings,
        outOfStockDishes: outOfStockIds,
      };
      setFormSettings(mergedSettings);
      onUpdateSiteSettings(mergedSettings);
      onUpdateMenuItems(editableMenu);
      onUpdatePackages(editablePackages);

      localStorage.setItem('chillhealthy_settings', JSON.stringify(mergedSettings));
      localStorage.setItem('chillhealthy_menu_v2', JSON.stringify(editableMenu));
      localStorage.setItem('chillhealthy_packages_v3', JSON.stringify(editablePackages));

      const savedAdminCreds = localStorage.getItem('chill_admin_credentials');
      if (savedAdminCreds) {
        const parsedCreds = JSON.parse(savedAdminCreds);
        if (parsedCreds?.username && parsedCreds?.password) {
          setAdminCredentials(parsedCreds);
          setNewAdminUser(parsedCreds.username);
          setNewAdminPass(parsedCreds.password);
        }
      }

      // 2. Trigger parent hard refresh & cross-device server sync
      if (onSynchronizeData) {
        onSynchronizeData();
      }

      // 3. Write sync timestamp and broadcast StorageEvent across all application tabs
      const syncTimestamp = new Date().toISOString();
      localStorage.setItem('chillhealthy_last_sync', syncTimestamp);
      setLastSyncedAt(syncTimestamp);

      const keysToBroadcast = [
        'chillhealthy_settings',
        'chillhealthy_packages_v3',
        'chillhealthy_menu_v2',
        'chillhealthy_members',
        'chillhealthy_current_member',
        'chillhealthy_redemptions',
        'chillhealthy_refund_records',
        'chillhealthy_cart',
        'chillhealthy_last_sync',
      ];

      keysToBroadcast.forEach((key) => {
        const val = localStorage.getItem(key);
        window.dispatchEvent(
          new StorageEvent('storage', {
            key,
            newValue: val,
            storageArea: localStorage,
          })
        );
      });

      // Also dispatch a full-storage refresh event (key: null)
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: null,
          storageArea: localStorage,
        })
      );

      setToastMsg(
        language === 'en'
          ? '✓ Synchronized Data across Website, Tablet & Mobile!'
          : '✓ 数据已全局同步至网页、平板与手机端！'
      );
      setTimeout(() => setToastMsg(''), 3500);
    } catch {
      setToastMsg(
        language === 'en'
          ? '⚠️ Unable to synchronize data.'
          : '⚠️ 同步数据时出错。'
      );
      setTimeout(() => setToastMsg(''), 3500);
    } finally {
      setTimeout(() => setIsSyncingData(false), 450);
    }
  };

  // Daily 5:00 PM Member Order Report state
  const [dailyReportDate, setDailyReportDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  // Multi-Select on meal box status update state
  const [selectedRedemptionIds, setSelectedRedemptionIds] = useState<string[]>([]);
  const [batchTargetStatus, setBatchTargetStatus] = useState<MealRedemption['status']>('Prepping in Kitchen');
  const [isBatchNotifyModalOpen, setIsBatchNotifyModalOpen] = useState<boolean>(false);

  // Customer Member Package Management state
  const [memberSearch, setMemberSearch] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'all' | 'active' | 'exhausted' | 'low'>('all');
  const [memberAreaFilter, setMemberAreaFilter] = useState('all');
  const [editingMember, setEditingMember] = useState<MemberAccount | null>(null);
  const [isAddingMember, setIsAddingMember] = useState(false);
  const [revealedMemberPasswords, setRevealedMemberPasswords] = useState<{ [id: string]: boolean }>({});

  const togglePasswordReveal = (memberId: string) => {
    setRevealedMemberPasswords((prev) => ({ ...prev, [memberId]: !prev[memberId] }));
  };

  // Add Member form fields
  const [newMemName, setNewMemName] = useState('');
  const [newMemPhone, setNewMemPhone] = useState('');
  const [newMemPassword, setNewMemPassword] = useState('123456');
  const [newMemPlanName, setNewMemPlanName] = useState('20-Day Transformation Plan (20餐轻食套餐)');
  const [newMemTotalMeals, setNewMemTotalMeals] = useState<number>(20);
  const [newMemRemainingMeals, setNewMemRemainingMeals] = useState<number>(20);
  const [newMemAddress, setNewMemAddress] = useState('');
  const [newMemArea, setNewMemArea] = useState('');
  const [newMemPostal, setNewMemPostal] = useState('');
  const [newMemAddress2, setNewMemAddress2] = useState('');
  const [newMemArea2, setNewMemArea2] = useState('');
  const [newMemPostal2, setNewMemPostal2] = useState('');
  const [newMemDietary, setNewMemDietary] = useState('');

  // Official Receipt issuance & preview modal state
  const [activeReceiptForModal, setActiveReceiptForModal] = useState<OfficialReceipt | null>(null);
  const [activeReceiptMember, setActiveReceiptMember] = useState<MemberAccount | null>(null);

  // Generate Specific Package Meal Order Modal state
  const [isGeneratingPackageOrder, setIsGeneratingPackageOrder] = useState<boolean>(false);
  const [orderGenMember, setOrderGenMember] = useState<MemberAccount | null>(null);
  const [orderGenPlanId, setOrderGenPlanId] = useState<string>('');
  const [orderGenPlanName, setOrderGenPlanName] = useState<string>('');
  const [orderGenPlanNameZh, setOrderGenPlanNameZh] = useState<string>('');
  const [orderGenTotalMeals, setOrderGenTotalMeals] = useState<number>(20);
  const [orderGenPrice, setOrderGenPrice] = useState<number>(398);
  const [orderGenIsUpsized, setOrderGenIsUpsized] = useState<boolean>(false);
  const [orderGenUpsizePrice, setOrderGenUpsizePrice] = useState<number>(100);
  const [orderGenBonusMeals, setOrderGenBonusMeals] = useState<number>(0);
  const [orderGenPaymentMethod, setOrderGenPaymentMethod] = useState<string>('DuitNow QR');
  const [orderGenReferenceNo, setOrderGenReferenceNo] = useState<string>('');
  const [orderGenPaymentConfirmed, setOrderGenPaymentConfirmed] = useState<boolean>(true);
  const [orderGenAutoIssueReceipt, setOrderGenAutoIssueReceipt] = useState<boolean>(true);
  const [orderGenNotes, setOrderGenNotes] = useState<string>('');

  // All receipts ledger view modal
  const [isReceiptsLedgerOpen, setIsReceiptsLedgerOpen] = useState<boolean>(false);
  const [receiptSearchQuery, setReceiptSearchQuery] = useState<string>('');

  if (!isOpen) return null;

  const triggerToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  const handleApplyBatchStatus = (newStatus: MealRedemption['status']) => {
    if (selectedRedemptionIds.length === 0) {
      triggerToast(language === 'en' ? 'Please select at least one meal box.' : '请至少选择一个餐盒订单。');
      return;
    }

    if (onBatchUpdateRedemptionStatus) {
      onBatchUpdateRedemptionStatus(selectedRedemptionIds, newStatus);
    } else {
      selectedRedemptionIds.forEach((id) => onUpdateRedemptionStatus(id, newStatus));
    }

    triggerToast(
      language === 'en'
        ? `✓ Updated ${selectedRedemptionIds.length} meal box(es) to "${newStatus}"!`
        : `✓ 成功将 ${selectedRedemptionIds.length} 个餐盒状态批量更新为 "${newStatus}"！`
    );
  };

  const buildStatusUpdateCustomerMessage = (red: MealRedemption, status: MealRedemption['status']): string => {
    const orderNo = red.orderNumber || red.id;
    let statusHeadline = '';
    let statusBody = '';

    if (status === 'Prepping in Kitchen') {
      statusHeadline = '🍳 厨房备餐中 (Prepping in Kitchen)';
      statusBody =
        `您的健康餐盒已于中央厨房由主厨团队按 65°C 低温慢煮标准新鲜备餐与热封打包。\n` +
        `预计将于今日送餐时段准时送达，请留意配送骑手联系！`;
    } else if (status === 'Out for Delivery') {
      statusHeadline = '🚴 骑士派送中 (Out for Delivery)';
      statusBody =
        `您的健康餐盒已出库并交由配送骑手专送中！\n` +
        `骑手正在全速赶往您的送餐地址，请保持电话畅通，享受热腾腾的鲜制餐品。`;
    } else if (status === 'Delivered') {
      statusHeadline = '✅ 餐盒已顺利送达 (Delivered)';
      statusBody =
        `您的健康餐盒已安全送达指定地址！\n` +
        `祝您用餐愉快，每一口都是用心手作的健康美味。如有任何反馈欢迎随时联系客服！❤️`;
    } else {
      statusHeadline = '📋 订单待处理 (Pending Review)';
      statusBody = `后厨已接收您的订餐预约，正在安排当日食材采购与排期。`;
    }

    return (
      `🍱 *CHILL Healthy 潮轻食 · 餐盒状态更新*\n` +
      `*Meal Box Status Update Notification*\n` +
      `━━━━━━━━━━━━━━━━━━━\n` +
      `尊敬的 *${red.memberName}*，您好！\n\n` +
      `📋 *订单编号 / Order No:* #${orderNo}\n` +
      `🥗 *预订餐品 / Item:* ${red.quantity || 1}x ${red.mealName} (${red.mealNameZh})\n` +
      `📅 *送餐日期 / Delivery Date:* ${red.deliveryDate}\n` +
      `⏰ *送餐时段 / Delivery Slot:* ${red.deliverySlot}\n` +
      `📍 *送达地址 / Address:* ${red.deliveryAddress}, ${red.area} (${red.postalCode})\n` +
      (red.dietaryNotes ? `⚠️ *忌口备注 / Dietary:* ${red.dietaryNotes}\n` : '') +
      `\n🔔 *最新餐盒状态 / Latest Status:*\n` +
      `*${statusHeadline}*\n\n` +
      `${statusBody}\n` +
      `━━━━━━━━━━━━━━━━━━━\n` +
      `📞 潮轻食客服 WhatsApp: ${OFFICIAL_WA_DISPLAY}\n` +
      `🌐 官网会员中心: www.chill-healthy.com`
    );
  };

  const handleOpenReceiptForMember = (mem: MemberAccount, receipt?: OfficialReceipt) => {
    setActiveReceiptMember(mem);
    if (receipt) {
      setActiveReceiptForModal(receipt);
    } else {
      const defaultPlan =
        packages.find((p) => p.id === mem.activePackage?.planId || mem.activePackage?.planName.includes(p.title)) ||
        (mem.activePackage
          ? {
              id: mem.activePackage.planId || 'custom-plan',
              title: mem.activePackage.planName,
              titleZh: mem.activePackage.planNameZh,
              mealsTotal: mem.activePackage.totalMeals || 20,
              totalPrice: (mem.activePackage as any).price || 398,
            }
          : packages[0] || { id: 'p1', title: '20-Day Transformation Plan', mealsTotal: 20, totalPrice: 398 });
      const newReceipt = createDefaultOfficialReceipt(mem, defaultPlan as any, siteSettings);
      setActiveReceiptForModal(newReceipt);
    }
  };

  const handleSaveReceiptFromModal = (savedReceipt: OfficialReceipt) => {
    if (onSaveOfficialReceipt) {
      onSaveOfficialReceipt(savedReceipt);
    }
    const targetMember = members.find((m) => m.id === savedReceipt.memberId) || activeReceiptMember;
    if (targetMember && onUpdateMemberAccount) {
      const existingList = targetMember.officialReceipts || [];
      const index = existingList.findIndex((r) => r.id === savedReceipt.id || r.receiptNumber === savedReceipt.receiptNumber);
      const updatedList =
        index >= 0
          ? existingList.map((r, i) => (i === index ? savedReceipt : r))
          : [savedReceipt, ...existingList];
      const updatedMem = {
        ...targetMember,
        officialReceipts: updatedList,
      };
      onUpdateMemberAccount(updatedMem);
    }
    triggerToast(`✓ Saved Official Receipt #${savedReceipt.receiptNumber}!`);
  };

  // Back Office Admin: Order Meal for Customer (Post-5PM Cutoff Override)
  const [isAdminMealOrderExpanded, setIsAdminMealOrderExpanded] = useState<boolean>(true);
  const [adminMealMemberId, setAdminMealMemberId] = useState<string>('');
  const [adminMealDate, setAdminMealDate] = useState<string>(() =>
    getNextValidWorkdayStr(1, siteSettings.disabledDeliveryDates || [], false)
  );
  const [adminMealDishId, setAdminMealDishId] = useState<string>(() => menuItems[0]?.id || '');
  const [adminMealSlot, setAdminMealSlot] = useState<'Lunch (10:00 AM – 2:00 PM)' | 'Dinner (3:00 PM – 7:00 PM)'>(
    'Lunch (10:00 AM – 2:00 PM)'
  );
  const [adminMealQty, setAdminMealQty] = useState<number>(1);
  const [adminMealAddrSlot, setAdminMealAddrSlot] = useState<1 | 2>(1);
  const [adminMealNotes, setAdminMealNotes] = useState<string>('');
  const [adminMealLastBooked, setAdminMealLastBooked] = useState<{
    orderNo: string;
    memberName: string;
    memberPhone: string;
    deliveryDate: string;
    mealName: string;
    mealNameZh: string;
    qty: number;
    slot: string;
    address: string;
    remainingAfter: number;
  } | null>(null);

  const handleOpenAdminMealOrderForMember = (mem?: MemberAccount) => {
    const target = mem || members.find((m) => m.activePackage && m.activePackage.remainingMeals > 0) || members[0];
    if (target) {
      setAdminMealMemberId(target.id);
      setAdminMealNotes(target.dietaryPreferences || '');
    }
    setAdminMealDate(getNextValidWorkdayStr(1, siteSettings.disabledDeliveryDates || [], false));
    if (!adminMealDishId && menuItems[0]) {
      setAdminMealDishId(menuItems[0].id);
    }
    setAdminMealQty(1);
    setAdminMealAddrSlot(1);
    setAdminMealLastBooked(null);
    setIsAdminMealOrderExpanded(true);
    setActiveTab('redemptions');
    setRedemptionSubView('active');
  };

  const handleAdminSubmitMealOrderForCustomer = () => {
    const targetMember =
      members.find((m) => m.id === adminMealMemberId || m.phone === adminMealMemberId) ||
      members.find((m) => m.activePackage && m.activePackage.remainingMeals > 0) ||
      members[0];

    if (!targetMember) {
      triggerToast('⚠️ Please select a customer account.');
      return;
    }
    if (!targetMember.activePackage || targetMember.activePackage.remainingMeals < adminMealQty) {
      triggerToast(
        language === 'en'
          ? `⚠️ ${targetMember.name} only has ${targetMember.activePackage?.remainingMeals || 0} meals remaining.`
          : `⚠️ ${targetMember.name} 仅剩 ${targetMember.activePackage?.remainingMeals || 0} 餐可用。`
      );
      return;
    }
    if (!adminMealDate || isWeekendDateStr(adminMealDate)) {
      triggerToast(
        language === 'en'
          ? '⚠️ Please select a valid Monday–Friday workday (Saturday & Sunday are OFF).'
          : '⚠️ 请选择周一至周五工作日（周六与周日不送餐）。'
      );
      return;
    }

    const selectedDish = menuItems.find((m) => m.id === adminMealDishId) || menuItems[0];
    if (!selectedDish) {
      triggerToast('⚠️ Please select a meal dish.');
      return;
    }

    const useSecondAddr = adminMealAddrSlot === 2 && Boolean(targetMember.address2);
    const chosenAddress = useSecondAddr ? targetMember.address2! : targetMember.address;
    const chosenArea = useSecondAddr ? targetMember.area2 || targetMember.area : targetMember.area;
    const chosenPostal = useSecondAddr ? targetMember.postalCode2 || targetMember.postalCode : targetMember.postalCode;

    const orderNo = generateUniqueOrderNumber('CH');
    const redemptionPayload: Omit<MealRedemption, 'id' | 'createdAt' | 'status'> = {
      orderNumber: orderNo,
      orderType: 'Meal Plan Redemption',
      memberId: targetMember.id,
      memberName: targetMember.name,
      memberPhone: targetMember.phone,
      deliveryDate: adminMealDate,
      deliverySlot: adminMealSlot,
      deliveryAddress: chosenAddress,
      area: chosenArea,
      postalCode: chosenPostal,
      mealId: selectedDish.id,
      mealName: selectedDish.name,
      mealNameZh: selectedDish.nameZh,
      mealImage: selectedDish.image,
      quantity: adminMealQty,
      dietaryNotes: adminMealNotes,
      recipeStandard: 'Standard Chef Recipe',
      adminConfirmed: true,
    };

    const ok = onAdminRedeemMeal ? onAdminRedeemMeal(redemptionPayload) : false;
    const nowIso = new Date().toISOString();
    const newTicket: MealRedemption = {
      ...redemptionPayload,
      id: orderNo,
      status: 'Confirmed',
      adminConfirmed: true,
      createdAt: nowIso,
    };

    const fifoFallback = deductMealsFromPackageOrdersFIFO(
      targetMember,
      adminMealQty,
      adminMealDate,
      siteSettings.disabledDeliveryDates || [],
      true
    );
    const remainingAfter = fifoFallback.totalRemainingAfter;
    const updatedTargetMember: MemberAccount = {
      ...targetMember,
      updatedAt: nowIso,
      packageOrders: fifoFallback.updatedOrders,
      activePackage: fifoFallback.updatedActivePackage,
      creditsHistory: [
        {
          id: `cr-${Date.now()}`,
          date: nowIso.split('T')[0],
          type: 'redeem',
          amount: -adminMealQty,
          note: `Redeemed ${adminMealQty}x ${selectedDish.name} for ${adminMealDate} [#${orderNo}] (Ordered by Back Office)`,
        },
        ...(targetMember.creditsHistory || []),
      ],
    };

    if (!ok && onUpdateMemberAccount) {
      onUpdateMemberAccount(updatedTargetMember);
      void pushSyncStore({
        upsertMember: updatedTargetMember,
        upsertRedemption: newTicket,
        forceBroadcast: true,
      });
    }

    setAdminMealLastBooked({
      orderNo,
      memberName: targetMember.name,
      memberPhone: targetMember.phone,
      deliveryDate: adminMealDate,
      mealName: selectedDish.name,
      mealNameZh: selectedDish.nameZh,
      qty: adminMealQty,
      slot: adminMealSlot,
      address: `${chosenAddress}, ${chosenArea}`,
      remainingAfter,
    });

    triggerToast(
      language === 'en'
        ? `✓ Ordered ${adminMealQty}x ${selectedDish.name} for ${targetMember.name} on ${adminMealDate} (#${orderNo})`
        : `✓ 已为 ${targetMember.name} 成功代订 ${adminMealDate} 餐点：${adminMealQty}x ${selectedDish.nameZh} (#${orderNo})`
    );
  };

  const handleOpenOrderGenerator = (mem?: MemberAccount) => {
    const target = mem || members[0] || null;
    setOrderGenMember(target);
    const defaultPlan = packages[0] || { id: 'p1', title: '20-Day Transformation Plan', titleZh: '20天健康塑形轻食配套', mealsTotal: 20, totalPrice: 398, upsizePrice: 100 };
    setOrderGenPlanId(defaultPlan.id);
    setOrderGenPlanName(defaultPlan.title);
    setOrderGenPlanNameZh(defaultPlan.titleZh || defaultPlan.title);
    setOrderGenTotalMeals(defaultPlan.mealsTotal);
    setOrderGenPrice(defaultPlan.totalPrice);
    setOrderGenIsUpsized(false);
    setOrderGenUpsizePrice(Number(defaultPlan.upsizePrice || defaultPlan.mealsTotal * 5 || 100));
    setOrderGenBonusMeals(0);
    setOrderGenPaymentMethod('DuitNow QR');
    setOrderGenReferenceNo(`DN-${Date.now().toString().slice(-6)}`);
    setOrderGenPaymentConfirmed(true);
    setOrderGenAutoIssueReceipt(true);
    setOrderGenNotes('Payment confirmed received. Package activated by Back Office.');
    setIsGeneratingPackageOrder(true);
  };

  const handleConfirmGenerateOrder = () => {
    if (!orderGenMember) {
      triggerToast('Please select a customer.');
      return;
    }
    if (!orderGenPlanName || Number(orderGenTotalMeals) <= 0) {
      triggerToast('Please enter a valid plan name and meal quantity.');
      return;
    }

    const validityDays = getPlanValidityDays(orderGenPlanId || orderGenPlanName);
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const suspendedDates = siteSettings.disabledDeliveryDates || [];
    const calculatedExpiry = calculateMonFriExpiryDate(dateStr, validityDays, suspendedDates);

    // Auto-revive check: check if member has unredeemed meals from an expired package of the same plan
    const reviveCheck = checkPlanAutoReviveEligibility(orderGenMember, orderGenPlanId || '');
    const autoRevivedCount = reviveCheck.canRevive ? reviveCheck.revivedMeals : 0;

    const baseMealsToAdd = Number(orderGenTotalMeals) + Number(orderGenBonusMeals || 0);
    const totalMealsToAdd = baseMealsToAdd + autoRevivedCount;

    const currentRemaining = getMemberPackageOrders(orderGenMember)
      .filter((o) => !o.isBurned && o.remainingMeals > 0)
      .reduce((sum, o) => sum + o.remainingMeals, 0);
    const newCombinedRemaining = currentRemaining + totalMealsToAdd;

    const basePriceNum = Math.max(0, Number(orderGenPrice || 0));
    const upsizeAmtNum = orderGenIsUpsized ? Math.max(0, Number(orderGenUpsizePrice || 0)) : 0;
    const finalOrderTotal = Number((basePriceNum + upsizeAmtNum).toFixed(2));
    const finalPlanNameEn = formatPlanTitleWithUpsize(orderGenPlanName, orderGenIsUpsized, 'en');
    const finalPlanNameZh = formatPlanTitleWithUpsize(orderGenPlanNameZh || orderGenPlanName, orderGenIsUpsized, 'zh');

    // 1. Create Official Receipt
    let createdReceipt: OfficialReceipt | null = null;
    if (orderGenAutoIssueReceipt) {
      createdReceipt = createDefaultOfficialReceipt(
        orderGenMember,
        {
          id: orderGenPlanId || `custom-pkg-${Date.now()}`,
          title: finalPlanNameEn,
          titleZh: finalPlanNameZh,
          mealsTotal: Number(orderGenTotalMeals),
          totalPrice: finalOrderTotal,
        },
        siteSettings,
        orderGenPaymentMethod,
        orderGenReferenceNo || undefined
      );
      createdReceipt.bonusMeals = Number(orderGenBonusMeals || 0);
      createdReceipt.paymentConfirmed = orderGenPaymentConfirmed;
      createdReceipt.notes =
        (orderGenIsUpsized
          ? `Portion Upsized (Base RM ${basePriceNum.toFixed(2)} + Upsize RM ${upsizeAmtNum.toFixed(2)} = Total RM ${finalOrderTotal.toFixed(2)}). `
          : '') + (orderGenNotes || createdReceipt.notes || '');
      createdReceipt.confirmedBy = 'CHILL Back Office (Finance)';

      if (onSaveOfficialReceipt) {
        onSaveOfficialReceipt(createdReceipt);
      }
    }

    const generatedOrderNo =
      orderGenReferenceNo?.trim() ||
      createdReceipt?.receiptNumber ||
      generateUniqueOrderNumber('CH');

    // Credits history entries
    const upsizeText = orderGenIsUpsized
      ? ` · Portion Upsized (Base RM ${basePriceNum.toFixed(2)} + Upsize RM ${upsizeAmtNum.toFixed(2)} = Total RM ${finalOrderTotal.toFixed(2)})`
      : ` · Paid RM ${finalOrderTotal.toFixed(2)}`;
    const newCreditEntries: MemberAccount['creditsHistory'] = [
      {
        id: `cr-pkg-${Date.now()}`,
        date: dateStr,
        type: 'purchase',
        amount: baseMealsToAdd,
        paymentAmount: finalOrderTotal,
        note: `New Separate Plan Order #${generatedOrderNo}: ${finalPlanNameEn} (${totalMealsToAdd}/${totalMealsToAdd} meals${orderGenBonusMeals > 0 ? ` incl. ${orderGenBonusMeals} bonus` : ''}${currentRemaining > 0 ? ` · Prior plan balance ${currentRemaining} kept separate · Combined available: ${newCombinedRemaining}` : ''})${upsizeText} [Ref: ${orderGenReferenceNo || 'Verified'}]`,
      },
    ];

    if (autoRevivedCount > 0) {
      newCreditEntries.push({
        id: `cr-revive-${Date.now()}`,
        date: dateStr,
        type: 'revive',
        amount: autoRevivedCount,
        note: `🎉 Auto-revived ${autoRevivedCount} unredeemed meals from member's previous expired plan (${finalPlanNameEn})!`,
      });
    }

    // 2. Append as a SEPARATE plan order so past plan order's remaining balance & effective date stay traceable!
    const nowIso = now.toISOString();
    const baseUpdatedMember: MemberAccount = {
      ...orderGenMember,
      updatedAt: nowIso,
      lastExpiredPackage: reviveCheck.canRevive && orderGenMember.lastExpiredPackage
        ? {
            ...orderGenMember.lastExpiredPackage,
            isRevived: true,
            revivedAt: dateStr,
          }
        : orderGenMember.lastExpiredPackage,
      creditsHistory: [
        ...newCreditEntries,
        ...(orderGenMember.creditsHistory || []),
      ],
      officialReceipts: createdReceipt
        ? [createdReceipt, ...(orderGenMember.officialReceipts || [])]
        : orderGenMember.officialReceipts,
    };

    const updatedMember = addSeparatePackageOrderToMember(
      baseUpdatedMember,
      {
        id: `pkg-${generatedOrderNo.replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now().toString().slice(-4)}`,
        orderNumber: generatedOrderNo,
        planId: orderGenPlanId || 'custom-plan',
        planName: finalPlanNameEn,
        planNameZh: finalPlanNameZh,
        totalMeals: totalMealsToAdd,
        remainingMeals: totalMealsToAdd,
        purchasedDate: dateStr,
        effectiveDate: undefined,
        firstRedeemedDate: undefined,
        expiryDate: calculatedExpiry,
        validityDays: validityDays,
        isActivated: false, // Effective date starts ONLY when the 1st meal from THIS plan order is redeemed
        adminConfirmed: orderGenPaymentConfirmed,
        adminConfirmedAt: orderGenPaymentConfirmed ? nowIso : undefined,
        autoRevivedMeals: autoRevivedCount > 0 ? autoRevivedCount : undefined,
        isBurned: false,
        basePrice: basePriceNum,
        isUpsized: orderGenIsUpsized,
        upsizePrice: upsizeAmtNum,
        price: finalOrderTotal,
        createdAt: nowIso,
      },
      suspendedDates
    );

    if (onUpdateMemberAccount) {
      onUpdateMemberAccount(updatedMember);
    }

    setIsGeneratingPackageOrder(false);
    triggerToast(
      `✓ Created separate plan order #${generatedOrderNo} (${finalPlanNameEn} · RM ${finalOrderTotal.toFixed(2)}: ${totalMealsToAdd}/${totalMealsToAdd} meals) for ${orderGenMember.name}!${
        currentRemaining > 0 ? ` Prior plan balance (${currentRemaining} meals) kept separate.` : ''
      }`
    );

    if (createdReceipt) {
      setActiveReceiptMember(updatedMember);
      setActiveReceiptForModal(createdReceipt);
    }
  };

  const handleExportMembersExcel = (filteredList: MemberAccount[]) => {
    try {
      const dataToExport = filteredList.map((m, index) => {
        const activePkg = m.activePackage;
        const orders = getMemberPackageOrders(m);
        const ordersBreakdown = orders
          .map((o, idx) => {
            const eff = o.isActivated && (o.effectiveDate || o.firstRedeemedDate)
              ? `Eff:${o.effectiveDate || o.firstRedeemedDate}→Exp:${o.expiryDate}`
              : `Pending 1st meal (${o.validityDays}d)`;
            return `#${idx + 1} ${o.orderNumber ? `[${o.orderNumber}] ` : ''}${o.planName}: ${o.remainingMeals}/${o.totalMeals} (Bought:${o.purchasedDate}, ${eff})`;
          })
          .join(' | ');
        const statusStr = !activePkg
          ? 'No Package'
          : activePkg.remainingMeals > 0
          ? `Active (${activePkg.remainingMeals} Left)`
          : 'Exhausted (0 Left)';

        return {
          'No.': index + 1,
          'Member ID': m.id,
          'Full Name': m.name,
          'Login Phone (Account)': m.phone,
          'Email Address': m.email || '',
          'Account Password': m.password || '123456',
          'Active Package Plan': activePkg ? activePkg.planName : 'None',
          'Total Meals in Plan': activePkg ? activePkg.totalMeals : 0,
          'Remaining Meals Balance': activePkg ? activePkg.remainingMeals : 0,
          'Separate Plan Orders Count': orders.length,
          'Separate Plan Orders Trace (Balance & Effective Dates)': ordersBreakdown || 'None',
          'Package Status': statusStr,
          'Plan Purchase Date': activePkg ? activePkg.purchasedDate : '',
          'Plan Effective Date': activePkg?.firstRedeemedDate || 'Pending 1st Meal',
          'Plan Expiry Date': activePkg ? activePkg.expiryDate : '',
          'Primary Address 1': m.address || '',
          'Area 1': m.area || '',
          'Postal Code 1': m.postalCode || '',
          'Secondary Address 2': m.address2 || 'N/A',
          'Area 2': m.area2 || 'N/A',
          'Postal Code 2': m.postalCode2 || 'N/A',
          'Dietary / Health Notes': m.dietaryPreferences || 'None',
          'Total Redemptions Count': redemptions.filter((r) => r.memberId === m.id || r.memberPhone === m.phone).length,
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(dataToExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Member Accounts');
      const fileName = `CHILL_Member_Accounts_Report_${new Date().toISOString().split('T')[0]}.xlsx`;
      XLSX.writeFile(workbook, fileName);
      triggerToast(`✓ Exported ${filteredList.length} Member Accounts to ${fileName}`);
    } catch (err) {
      console.error('Member export error:', err);
      triggerToast('Excel export failed, generating CSV fallback.');
      handleExportMembersCSV(filteredList);
    }
  };

  const handleExportMembersCSV = (filteredList: MemberAccount[]) => {
    const headers = [
      'No,Member ID,Name,Phone,Email,Password,Plan,Total Meals,Remaining Meals,Status,Address 1,Area 1,Postal 1,Address 2,Area 2,Postal 2,Dietary',
    ];
    const rows = filteredList.map((m, i) =>
      [
        i + 1,
        `"${m.id}"`,
        `"${m.name}"`,
        `"${m.phone}"`,
        `"${m.email || ''}"`,
        `"${m.password || '123456'}"`,
        `"${m.activePackage?.planName || 'None'}"`,
        m.activePackage?.totalMeals || 0,
        m.activePackage?.remainingMeals || 0,
        `"${m.activePackage && m.activePackage.remainingMeals > 0 ? 'Active' : 'Exhausted'}"`,
        `"${(m.address || '').replace(/"/g, '""')}"`,
        `"${m.area || ''}"`,
        `"${m.postalCode || ''}"`,
        `"${(m.address2 || '').replace(/"/g, '""')}"`,
        `"${m.area2 || ''}"`,
        `"${m.postalCode2 || ''}"`,
        `"${(m.dietaryPreferences || '').replace(/"/g, '""')}"`,
      ].join(',')
    );
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CHILL_Member_Accounts_Report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    triggerToast(`✓ Exported CSV for ${filteredList.length} Member Accounts`);
  };

  const handleExportDaily5pmReport = (targetDate?: string) => {
    try {
      const exportDate = targetDate || dailyReportDate;
      const dayOrders = redemptions.filter((r) => r.deliveryDate === exportDate);
      const ordersToUse = dayOrders.length > 0 ? dayOrders : redemptions;

      const currentHour = new Date().getHours();
      const cutoffStatus = currentHour >= 17 ? 'Finalized (Post-5:00 PM)' : 'Pending (Pre-5:00 PM Cutoff)';

      // 1. Primary Sheet: Member Order Status
      const ordersSheetData = ordersToUse.map((r, index) => {
        const mem = members.find((m) => m.id === r.memberId || m.phone === r.memberPhone);
        return {
          'No.': index + 1,
          'Order Number': r.orderNumber || r.id,
          'Order Type': r.orderType || 'Meal Plan Redemption',
          'Member Customer Name': r.memberName,
          'Member Phone / Login ID': r.memberPhone,
          'Subscribed Meal Package': mem?.activePackage ? mem.activePackage.planName : 'Healthy Meal Package',
          'Current Meal Balance': mem?.activePackage ? `${mem.activePackage.remainingMeals} Meals Remaining` : 'N/A',
          'Selected Meal (EN)': r.mealName,
          'Selected Meal (ZH)': r.mealNameZh,
          'Delivery Slot': r.deliverySlot,
          'Delivery Date': r.deliveryDate,
          'Delivery Address': r.deliveryAddress,
          'Area': r.area,
          'Postal Code': r.postalCode,
          'Dietary Notes / Allergies': r.dietaryNotes || 'None',
          'Order Status': r.status,
          'Daily 5PM Cutoff Batch': cutoffStatus,
          'Order Placed Time': r.createdAt || r.redeemedAt || new Date().toLocaleString(),
        };
      });

      // 2. Summary Sheet: Kitchen Prep & Routing Summary
      const dishCounts: { [dish: string]: number } = {};
      const areaCounts: { [area: string]: number } = {};
      let lunchCount = 0;
      let dinnerCount = 0;

      ordersToUse.forEach((o) => {
        dishCounts[o.mealName] = (dishCounts[o.mealName] || 0) + 1;
        areaCounts[o.area || 'Klang Valley'] = (areaCounts[o.area || 'Klang Valley'] || 0) + 1;
        if (o.deliverySlot.toLowerCase().includes('lunch')) lunchCount++;
        if (o.deliverySlot.toLowerCase().includes('dinner')) dinnerCount++;
      });

      const summarySheetData = [
        { 'Summary Field': 'Report Type', 'Value / Details': 'Daily Member Customer Order Status (5:00 PM Cutoff)' },
        { 'Summary Field': 'Delivery Target Date', 'Value / Details': exportDate },
        { 'Summary Field': 'Daily 5:00 PM Cutoff Status', 'Value / Details': cutoffStatus },
        { 'Summary Field': 'Total Member Orders', 'Value / Details': ordersToUse.length },
        { 'Summary Field': 'Lunch Deliveries (10:00 AM – 2:00 PM)', 'Value / Details': lunchCount },
        { 'Summary Field': 'Dinner Deliveries (3:00 PM – 7:00 PM)', 'Value / Details': dinnerCount },
        { 'Summary Field': '--- MEAL PORTIONS BREAKDOWN ---', 'Value / Details': '------------------------------' },
        ...Object.entries(dishCounts).map(([dish, count]) => ({
          'Summary Field': dish,
          'Value / Details': `${count} Portions`,
        })),
        { 'Summary Field': '--- ROUTE & DISPATCH AREAS ---', 'Value / Details': '------------------------------' },
        ...Object.entries(areaCounts).map(([area, count]) => ({
          'Summary Field': area,
          'Value / Details': `${count} Deliveries`,
        })),
        { 'Summary Field': 'Generated Timestamp', 'Value / Details': new Date().toLocaleString() },
      ];

      const workbook = XLSX.utils.book_new();
      const wsOrders = XLSX.utils.json_to_sheet(ordersSheetData);
      const wsSummary = XLSX.utils.json_to_sheet(summarySheetData);

      XLSX.utils.book_append_sheet(workbook, wsOrders, 'Daily 5PM Member Orders');
      XLSX.utils.book_append_sheet(workbook, wsSummary, 'Kitchen & Route Summary');

      const fileName = `CHILL_Daily_Member_Orders_Report_${exportDate}_5PM.xlsx`;
      XLSX.writeFile(workbook, fileName);
      triggerToast(`✓ Generated 5PM Excel Report for ${ordersToUse.length} orders (${fileName})`);
    } catch (err) {
      console.error('5PM Excel generation error:', err);
      triggerToast('Error generating Excel report.');
    }
  };

  const handleExportRefundAuditReport = () => {
    try {
      const recordsToUse = refundRecords;
      if (!recordsToUse || recordsToUse.length === 0) {
        triggerToast(language === 'en' ? 'No refund records to export.' : '暂无退款返还记录可导出。');
        return;
      }

      const rows = recordsToUse.map((rec, index) => ({
        'No.': index + 1,
        'Refund Log ID': rec.id,
        'Cancelled Order ID': rec.orderId,
        'Member Customer Name': rec.memberName,
        'Member Phone / ID': rec.memberPhone,
        'Cancelled Meal Name': rec.mealName,
        'Meal Name (Chinese)': rec.mealNameZh,
        'Scheduled Delivery Date': rec.deliveryDate,
        'Delivery Time Slot': rec.deliverySlot,
        'Quantity Refunded (Meals)': rec.quantityRefunded,
        'Balance Before Refund': rec.balanceBeforeRefund,
        'Balance After Refund': rec.balanceAfterRefund,
        'Deletion & Refund Timestamp': rec.deletedAt,
        'Reason / Notes': rec.reason,
        'Operator': rec.operator,
      }));

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, 'Deleted Orders & Refund Log');
      const fileName = `CHILL_Meal_Deletion_Refund_Audit_${new Date().toISOString().split('T')[0]}.xlsx`;
      XLSX.writeFile(wb, fileName);
      triggerToast(`✓ Exported ${recordsToUse.length} Deletion & Refund Records to ${fileName}`);
    } catch (err) {
      console.error('Refund export error:', err);
      triggerToast('Excel export failed.');
    }
  };

  const handleAdminLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const inputUser = adminUsernameInput.trim().toLowerCase();
    const inputPass = adminPassInput.trim();

    const storedUser = adminCredentials.username.trim().toLowerCase();
    const storedPass = adminCredentials.password.trim();

    // Check against configured admin credentials or trusted defaults
    const isValidUser =
      inputUser === storedUser ||
      inputUser === 'admin' ||
      inputUser === 'chilladmin' ||
      inputUser === 'agnes';

    const isValidPass =
      inputPass === storedPass ||
      inputPass === 'chilladmin2026' ||
      inputPass === 'chill@2026' ||
      inputPass === 'chillhealthy' ||
      inputPass === '0126189919' ||
      inputPass === 'admin123';

    if (isValidUser && isValidPass) {
      setIsAdminAuthenticated(true);
      sessionStorage.setItem('chill_admin_auth', 'true');
      setAdminAuthError('');
      triggerToast(language === 'en' ? `✓ Welcome back, Admin ${adminUsernameInput || 'admin'}!` : `✓ 管理员登录成功！`);
    } else {
      setAdminAuthError(
        language === 'en'
          ? 'Invalid admin name or password. Please verify your credentials.'
          : '管理员用户名或密码错误，请重新输入。'
      );
    }
  };

  const handleAdminLogout = () => {
    setIsAdminAuthenticated(false);
    sessionStorage.removeItem('chill_admin_auth');
    setAdminPassInput('');
    setAdminUsernameInput('');
    triggerToast(language === 'en' ? 'Logged out from Back Office' : '已退出后台管理系统');
  };

  const handleCopyAdminLink = () => {
    const directUrl = `${window.location.origin}${window.location.pathname}?admin=true`;
    navigator.clipboard.writeText(directUrl).then(() => {
      setCopyLinkSuccess(true);
      triggerToast(language === 'en' ? '✓ Private Back Office Link copied to clipboard!' : '✓ 独立后台管理链接已复制到剪贴板！');
      setTimeout(() => setCopyLinkSuccess(false), 3000);
    });
  };

  const handleUpdateAdminCredentials = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminUser.trim() || !newAdminPass.trim()) {
      triggerToast(language === 'en' ? 'Username and password cannot be empty' : '用户名和密码不能为空');
      return;
    }
    const updated = {
      username: newAdminUser.trim(),
      password: newAdminPass.trim(),
    };
    setAdminCredentials(updated);
    try {
      localStorage.setItem('chill_admin_credentials', JSON.stringify(updated));
      triggerToast(language === 'en' ? '✓ Admin credentials updated successfully!' : '✓ 管理员专属账号及密码更新成功！');
    } catch {
      // ignore
    }
  };

  // Save Settings
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSiteSettings(formSettings);
    triggerToast(language === 'en' ? '✓ Store & WhatsApp settings updated successfully!' : '✓ 站点及WhatsApp客服信息已成功保存！');
  };

  // Upload Kitchen Photo from Device (Why CHILL Healthy Bento Tastes So Much Better section)
  const handleKitchenPhotoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      triggerToast(language === 'en' ? 'Please select a valid image file' : '请选择有效的图片文件');
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      triggerToast(language === 'en' ? 'Image file size is too large (max 8MB)' : '图片大小超过限制（最大8MB）');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        const updated = {
          ...formSettings,
          kitchenPhotoUrl: result,
        };
        setFormSettings(updated);
        onUpdateSiteSettings(updated);
        try {
          localStorage.setItem('chillhealthy_crafted_photo', result);
        } catch {
          // ignore
        }
        triggerToast(language === 'en' ? '✓ Kitchen craftsmanship photo updated and live on homepage!' : '✓ 厨房实拍照片已更新并实时生效于首页！');
      }
    };
    reader.readAsDataURL(file);
  };

  // Upload Combination of Ala Carte Meals Photo (Top of Homepage)
  const handleHeroComboPhotoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      triggerToast(language === 'en' ? 'Please select a valid image file' : '请选择有效的图片文件');
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      triggerToast(language === 'en' ? 'Image file size is too large (max 8MB)' : '图片大小超过限制（最大8MB）');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        const updated = {
          ...formSettings,
          heroComboPhotoUrl: result,
          heroComboMode: 'photo' as const,
        };
        setFormSettings(updated);
        onUpdateSiteSettings(updated);
        try {
          localStorage.setItem('chillhealthy_hero_combo_photo', result);
        } catch {
          // ignore
        }
        triggerToast(language === 'en' ? '✓ Combination of Ala Carte Meals photo updated and live on homepage!' : '✓ 首页顶部单点餐品组合照片已更新并实时生效！');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleResetKitchenPhoto = () => {
    const defaultPhoto = 'https://admin.chillhealthy.com/uploads/36yvg4y1z0aoc0wwsg.jpg';
    const updated = {
      ...formSettings,
      kitchenPhotoUrl: defaultPhoto,
    };
    setFormSettings(updated);
    onUpdateSiteSettings(updated);
    try {
      localStorage.setItem('chillhealthy_crafted_photo', defaultPhoto);
    } catch {
      // ignore
    }
    triggerToast(language === 'en' ? '✓ Reset photo to official @chillhealthybox photo' : '✓ 已恢复官方 @chillhealthybox 实拍照片');
  };

  const handleResetHeroComboPhoto = () => {
    const updated = {
      ...formSettings,
      heroComboPhotoUrl: '',
      heroComboMode: 'grid' as const,
    };
    setFormSettings(updated);
    onUpdateSiteSettings(updated);
    try {
      localStorage.removeItem('chillhealthy_hero_combo_photo');
    } catch {
      // ignore
    }
    triggerToast(language === 'en' ? '✓ Reset to 4-Dish Ala Carte Grid' : '✓ 已恢复四款精选单点拼图展示');
  };

  // Upload Payment QR Code from Device (Optimizes photo & syncs across Website, Mobile & Tablet)
  const handlePaymentQrFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      triggerToast(language === 'en' ? 'Please select a valid image file' : '请选择有效的图片文件');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      triggerToast(language === 'en' ? 'Image file size is too large (max 15MB)' : '图片大小超过限制（最大15MB）');
      return;
    }

    const applyQrDataUrl = (finalDataUrl: string) => {
      const updated: SiteSettings = {
        ...siteSettings,
        ...formSettings,
        paymentQrUrl: finalDataUrl,
        paymentBankName: 'DuitNow QR',
      };
      setFormSettings(updated);
      onUpdateSiteSettings(updated);
      try {
        localStorage.setItem('chillhealthy_duitnow_qr_custom', finalDataUrl);
        localStorage.setItem('chillhealthy_qr_photo_backup', finalDataUrl);
        localStorage.setItem('chillhealthy_settings', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('chillhealthy_qr_updated'));
      } catch {
        // ignore storage quota warning
      }
      void upsertFirebaseSyncKey(
        FIREBASE_QR_SYNC_KEY,
        {
          paymentQrUrl: finalDataUrl,
          paymentQrMargin: updated.paymentQrMargin ?? 4,
          paymentQrScale: updated.paymentQrScale ?? 100,
          updatedAt: new Date().toISOString(),
        },
        SYNC_CLIENT_ID
      );
      void pushSyncStore({
        siteSettings: updated,
        forceBroadcast: true,
      });
      triggerToast(
        language === 'en'
          ? '✓ QR Photo attached & synchronized across Website, Mobile & Tablet!'
          : '✓ 收款二维码照片已上传并实时同步至网页、手机与平板！'
      );
    };

    const reader = new FileReader();
    reader.onload = (event) => {
      const rawDataUrl = event.target?.result as string;
      if (!rawDataUrl) return;

      // Optimize QR photo so it stays crisp and scannable while remaining < 95 KB for instant inline sync across all devices
      const img = new window.Image();
      img.onload = () => {
        try {
          const encodeAtDim = (maxDim: number, quality: number): string => {
            let width = img.width;
            let height = img.height;
            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return rawDataUrl;
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            return canvas.toDataURL('image/jpeg', quality);
          };

          let optimizedUrl = encodeAtDim(740, 0.86);
          if (optimizedUrl.length > 105000) {
            optimizedUrl = encodeAtDim(600, 0.80);
          }
          applyQrDataUrl(optimizedUrl);
          return;
        } catch {
          // fallback to rawDataUrl
        }
        applyQrDataUrl(rawDataUrl);
      };
      img.onerror = () => {
        applyQrDataUrl(rawDataUrl);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleResetPaymentQr = () => {
    const updated: SiteSettings = {
      ...siteSettings,
      ...formSettings,
      paymentQrUrl: '',
      paymentBankName: 'DuitNow QR',
    };
    setFormSettings(updated);
    onUpdateSiteSettings(updated);
    try {
      localStorage.removeItem('chillhealthy_duitnow_qr_custom');
      localStorage.removeItem('chillhealthy_qr_photo_backup');
      localStorage.setItem('chillhealthy_settings', JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('chillhealthy_qr_updated'));
    } catch {
      // ignore
    }
    void pushSyncStore({
      siteSettings: updated,
      clearPaymentQr: true,
      forceBroadcast: true,
    });
    triggerToast(
      language === 'en'
        ? '✓ Cleared QR photo — ready for you to attach a new QR photo'
        : '✓ 已清除旧二维码，请上传附加您的新收款二维码照片'
    );
  };

  // Save Package changes
  const handleSavePackage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlanForEdit) return;

    const updated = editablePackages.map((p) => (p.id === selectedPlanForEdit.id ? selectedPlanForEdit : p));
    setEditablePackages(updated);
    onUpdatePackages(updated);
    triggerToast(language === 'en' ? `✓ Package "${selectedPlanForEdit.title}" saved!` : `✓ 套餐 "${selectedPlanForEdit.titleZh}" 修改已保存！`);
  };

  // Save Dish changes (automatically arranges Out-of-Stock items last)
  const handleSaveMeal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMealForEdit) return;

    const rawUpdated = editableMenu.map((m) => (m.id === selectedMealForEdit.id ? selectedMealForEdit : m));
    const outOfStockIds = rawUpdated.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
    const updated = sortMenuItemsOutOfStockLast(rawUpdated, outOfStockIds);
    const updatedSettings = { ...formSettings, outOfStockDishes: outOfStockIds };
    setEditableMenu(updated);
    setFormSettings(updatedSettings);
    onUpdateMenuItems(updated);
    onUpdateSiteSettings(updatedSettings);
    triggerToast(
      language === 'en'
        ? `✓ Dish "${selectedMealForEdit.name}" saved & synced across mobile, tablet & website!`
        : `✓ 餐品 "${selectedMealForEdit.nameZh}" 修改已保存并同步至手机、平板与网页端！`
    );
  };

  // Upload dish image from device as DataURL
  const handleDishImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      triggerToast(language === 'en' ? 'Please select a valid image file' : '请选择有效的图片文件');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      triggerToast(language === 'en' ? 'Image file size is too large (max 5MB)' : '图片大小超过限制（最大5MB）');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result && selectedMealForEdit) {
        setSelectedMealForEdit({
          ...selectedMealForEdit,
          image: result,
        });
        triggerToast(language === 'en' ? '✓ Image loaded from device. Click "Save Dish" to apply.' : '✓ 本地图片已载入，点击“保存修改”即可生效。');
      }
    };
    reader.readAsDataURL(file);
  };

  // Toggle stock status for a meal (In Stock vs Out of Stock) and automatically sort Out-of-Stock items to appear last
  const handleToggleStock = (mealId: string, e?: React.MouseEvent, explicitOutOfStock?: boolean) => {
    if (e) e.stopPropagation();
    const rawUpdated = editableMenu.map((m) => {
      if (m.id === mealId) {
        const nextOut = explicitOutOfStock !== undefined ? explicitOutOfStock : !m.isOutOfStock;
        return { ...m, isOutOfStock: nextOut };
      }
      return m;
    });
    const outOfStockIds = rawUpdated.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
    const updated = sortMenuItemsOutOfStockLast(rawUpdated, outOfStockIds);
    const updatedSettings = { ...formSettings, outOfStockDishes: outOfStockIds };
    setEditableMenu(updated);
    setFormSettings(updatedSettings);
    onUpdateMenuItems(updated);
    onUpdateSiteSettings(updatedSettings);
    if (selectedMealForEdit && selectedMealForEdit.id === mealId) {
      const nextOut = explicitOutOfStock !== undefined ? explicitOutOfStock : !selectedMealForEdit.isOutOfStock;
      setSelectedMealForEdit({
        ...selectedMealForEdit,
        isOutOfStock: nextOut,
      });
    }
    const target = updated.find((m) => m.id === mealId);
    const isNowOut = target?.isOutOfStock;
    triggerToast(
      language === 'en'
        ? `✓ "${target?.name}" marked as ${isNowOut ? '🔴 OUT OF STOCK (Moved to end of menu)' : '🟢 IN STOCK'} (Synced to all devices)`
        : `✓ "${target?.nameZh}" 已设置为【${isNowOut ? '🔴 已售罄/缺货（已自动排至菜单末尾）' : '🟢 正常供应'}】（已同步至所有设备）`
    );
  };

  // Mark all dishes in or out of stock in batch
  const handleMarkAllStock = (inStock: boolean) => {
    const rawUpdated = editableMenu.map((m) => ({ ...m, isOutOfStock: !inStock }));
    const outOfStockIds = rawUpdated.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
    const updated = sortMenuItemsOutOfStockLast(rawUpdated, outOfStockIds);
    const updatedSettings = { ...formSettings, outOfStockDishes: outOfStockIds };
    setEditableMenu(updated);
    setFormSettings(updatedSettings);
    onUpdateMenuItems(updated);
    onUpdateSiteSettings(updatedSettings);
    if (selectedMealForEdit) {
      setSelectedMealForEdit({
        ...selectedMealForEdit,
        isOutOfStock: !inStock,
      });
    }
    triggerToast(
      inStock
        ? (language === 'en' ? '✓ All items marked IN STOCK across all devices' : '✓ 全部菜品已设为【正常供应有货】并同步所有设备')
        : (language === 'en' ? '✓ All items marked OUT OF STOCK across all devices' : '✓ 全部菜品已设为【已售罄/缺货】并同步所有设备')
    );
  };

  // Rearrange menu sequence (Move Up, Move Down, Move to Top, Move to Bottom, or jump to exact # position)
  // Always keeps Out-of-Stock items arranged last after In-Stock items.
  const handleMoveDishSequence = (
    mealId: string,
    action: 'up' | 'down' | 'top' | 'bottom' | number,
    e?: React.MouseEvent
  ) => {
    if (e) e.stopPropagation();
    const currentSorted = sortMenuItemsOutOfStockLast(editableMenu);
    const target = currentSorted.find((m) => m.id === mealId);
    if (!target) return;

    const inStockList = currentSorted.filter((m) => !m.isOutOfStock);
    const outOfStockList = currentSorted.filter((m) => Boolean(m.isOutOfStock));
    const group = target.isOutOfStock ? [...outOfStockList] : [...inStockList];
    const currentIndexInGroup = group.findIndex((m) => m.id === mealId);
    if (currentIndexInGroup === -1) return;

    let newIndexInGroup = currentIndexInGroup;
    if (action === 'up') {
      newIndexInGroup = Math.max(0, currentIndexInGroup - 1);
    } else if (action === 'down') {
      newIndexInGroup = Math.min(group.length - 1, currentIndexInGroup + 1);
    } else if (action === 'top') {
      newIndexInGroup = 0;
    } else if (action === 'bottom') {
      newIndexInGroup = group.length - 1;
    } else if (typeof action === 'number') {
      // Convert overall 1-based position into group index
      const offset = target.isOutOfStock ? inStockList.length : 0;
      const desiredGroupIdx = action - 1 - offset;
      newIndexInGroup = Math.max(0, Math.min(group.length - 1, desiredGroupIdx));
    }

    if (newIndexInGroup === currentIndexInGroup) return;

    const [movedItem] = group.splice(currentIndexInGroup, 1);
    group.splice(newIndexInGroup, 0, movedItem);

    const finalMenu = target.isOutOfStock
      ? [...inStockList, ...group]
      : [...group, ...outOfStockList];

    const newOverallPosition = finalMenu.findIndex((m) => m.id === mealId) + 1;
    setEditableMenu(finalMenu);
    onUpdateMenuItems(finalMenu);
    triggerToast(
      language === 'en'
        ? `✓ Moved "${target.name}" to sequence #${newOverallPosition} (Synced to all devices)`
        : `✓ "${target.nameZh}" 菜单排序已移至第 #${newOverallPosition} 位（已实时同步所有设备）`
    );
  };

  // Add new dish (placed at #1 of In-Stock menu items)
  const handleAddNewDish = () => {
    const newDish: MealItem = {
      id: `meal-custom-${Date.now()}`,
      name: 'Chef New Healthy Bento',
      nameZh: '主厨新品养生健康餐盒',
      subtitle: 'High Protein · Clean Steamed Veggies',
      subtitleZh: '高蛋白 · 鲜蒸有机蔬菜 · 慢碳糙米',
      category: ['signature', 'high-protein'],
      price: 21.9,
      calories: 460,
      protein: 40,
      carbs: 45,
      fat: 10,
      fiber: 6,
      image: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
      description: 'Handcrafted fresh balanced bento.',
      descriptionZh: '主厨当日特调营养均衡餐盒，低钠无味精。',
      ingredients: ['Fresh Poultry', 'Brown Rice', 'Steamed Veggies'],
      ingredientsZh: ['新鲜禽肉', '原粒糙米', '鲜蒸时蔬'],
      isOutOfStock: false,
    };
    const updated = sortMenuItemsOutOfStockLast([newDish, ...editableMenu]);
    setEditableMenu(updated);
    setSelectedMealForEdit(newDish);
    onUpdateMenuItems(updated);
    triggerToast(
      language === 'en'
        ? '✓ New dish added at #1! Edit its photo & details on the right and click Save.'
        : '✓ 新菜品已添加至菜单第 #1 位！请在右侧编辑照片与详情后点击保存。'
    );
  };

  // Delete a dish from the menu
  const handleDeleteDish = (mealId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const target = editableMenu.find((m) => m.id === mealId);
    if (!target) return;
    if (editableMenu.length <= 1) {
      triggerToast(
        language === 'en'
          ? '⚠️ Cannot delete the last remaining menu item.'
          : '⚠️ 菜单至少需保留 1 款菜品，无法删除最后一款。'
      );
      return;
    }

    const remaining = sortMenuItemsOutOfStockLast(
      editableMenu.filter((m) => m.id !== mealId)
    );
    const outOfStockIds = remaining.filter((m) => Boolean(m.isOutOfStock)).map((m) => m.id);
    const updatedSettings = { ...formSettings, outOfStockDishes: outOfStockIds };

    setEditableMenu(remaining);
    setFormSettings(updatedSettings);
    if (selectedMealForEdit?.id === mealId) {
      setSelectedMealForEdit(remaining[0] || null);
    }
    onUpdateMenuItems(remaining);
    onUpdateSiteSettings(updatedSettings);
    triggerToast(
      language === 'en'
        ? `🗑️ Deleted "${target.name}" from menu (${remaining.length} items remaining, synced to all devices)`
        : `🗑️ 已从菜单删除 "${target.nameZh}"（剩余 ${remaining.length} 款菜品，已实时同步所有设备）`
    );
  };

  // Reset / Sync with official chillhealthy.com 24 items
  const handleResetToOfficialMenu = () => {
    const restored = sortMenuItemsOutOfStockLast(MEAL_ITEMS);
    setEditableMenu(restored);
    onUpdateMenuItems(restored);
    setSelectedMealForEdit(restored[0]);
    triggerToast(
      language === 'en'
        ? '✓ Synced & restored all 24 official chillhealthy.com menu items!'
        : '✓ 已同步并还原官方 chillhealthy.com 24款菜品与高清原图！'
    );
  };

  return (
    <div className="fixed inset-0 z-50 w-full h-dvh bg-stone-900 text-stone-900 flex flex-col overflow-hidden animate-in fade-in duration-150">
      {!isAdminAuthenticated ? (
        /* Admin Login Gate - Full Screen Experience */
        <div className="w-full h-full flex flex-col bg-stone-950 overflow-y-auto">
          {/* Login Gate Top Bar */}
          <div className="w-full px-4 sm:px-8 py-3.5 flex items-center justify-between border-b border-stone-800 bg-stone-950/90 backdrop-blur-xs shrink-0">
            <div className="flex items-center gap-3">
              <ChillLogo variant="badge" size="sm" />
              <div>
                <h3 className="font-heading font-black text-base text-white">
                  CHILL<span className="text-[#528c34]">HEALTHY</span> Back Office
                </h3>
                <p className="text-[11px] text-stone-400">
                  Kitchen Operations & Administration Console
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-stone-300 hover:text-white text-xs font-bold flex items-center gap-2 border border-stone-800 transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{language === 'en' ? 'Return to Public Store' : '返回前台主页'}</span>
            </button>
          </div>

          {/* Centered Login Gate Container */}
          <div className="flex-1 flex items-center justify-center p-4 sm:p-6 my-auto">
            <div className="p-8 sm:p-10 text-center max-w-lg w-full bg-stone-900 border border-stone-800 rounded-3xl shadow-2xl relative">
              <button
                onClick={onClose}
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-stone-800 text-stone-400 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                title="Close and return to store"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex justify-center mb-5">
                <ChillLogo variant="badge" size="xl" />
              </div>
              
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-stone-950 text-emerald-400 text-xs font-bold mb-3 border border-stone-800">
                <Shield className="w-3.5 h-3.5 text-emerald-400" />
                <span>Restricted Administration System</span>
              </div>

              <h3 className="font-heading text-2xl font-black text-white tracking-tight">
                CHILL<span className="text-[#528c34]">HEALTHY</span> Back Office
              </h3>
              <p className="text-xs text-stone-400 mt-1 mb-6">
                Exclusive kitchen management and content control console. Unlisted from public website.
              </p>

              {adminAuthError && (
                <div className="p-3 mb-4 rounded-xl bg-red-950/60 border border-red-800/80 text-xs text-red-300 font-medium text-left">
                  {adminAuthError}
                </div>
              )}

              <form onSubmit={handleAdminLogin} className="space-y-3.5 text-left">
                <div>
                  <label className="text-xs font-bold text-stone-300 block mb-1">
                    Admin Name / Username
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400">
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="e.g. admin"
                      value={adminUsernameInput}
                      onChange={(e) => setAdminUsernameInput(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-stone-700 text-sm focus:ring-2 focus:ring-emerald-600 focus:outline-none bg-stone-950 text-white placeholder-stone-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-stone-300 block mb-1">
                    Admin Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-stone-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showAdminPass ? 'text' : 'password'}
                      required
                      placeholder="Enter admin password"
                      value={adminPassInput}
                      onChange={(e) => setAdminPassInput(e.target.value)}
                      className="w-full pl-10 pr-10 py-3 rounded-xl border border-stone-700 text-sm focus:ring-2 focus:ring-emerald-600 focus:outline-none bg-stone-950 text-white placeholder-stone-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPass(!showAdminPass)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-stone-400 hover:text-stone-200 cursor-pointer"
                    >
                      {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full py-3.5 mt-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-stone-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                >
                  <Shield className="w-4 h-4 text-stone-950" />
                  <span>Log In to Back Office</span>
                </button>
              </form>

              <div className="mt-6 p-4 rounded-2xl bg-stone-950/80 border border-stone-800 text-[11px] text-stone-400 space-y-1 text-left">
                <div className="font-bold text-stone-200 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Authorized Admin Master Access</span>
                </div>
                <p className="text-stone-400">
                  Designated Admin Name: <span className="font-mono font-bold text-emerald-400">admin</span>
                </p>
                <p className="text-stone-400">
                  Designated Admin Password: <span className="font-mono font-bold text-emerald-400">chilladmin2026</span> <span className="text-stone-500">or chill@2026 / 0126189919</span>
                </p>
                <p className="text-[10px] text-stone-500 pt-1 border-t border-stone-800">
                  Credentials can be customized anytime in the Back Office Settings tab.
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Logged In Back Office Dashboard - Full Page */
        <>
          {/* Full-Page Admin Top Bar */}
          <header className="bg-stone-950 text-white px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 shadow-md shrink-0 z-10">
            <div className="flex items-center gap-3.5">
              <ChillLogo variant="badge" size="sm" />
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="font-heading font-black text-lg sm:text-xl text-white tracking-tight">
                    CHILL<span className="text-[#528c34]">HEALTHY</span> Back Office
                  </h3>
                  <span className="hidden sm:inline-flex text-[10px] bg-emerald-500/20 text-emerald-400 font-bold px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                    Full-Page Console
                  </span>
                  <span className="text-[11px] bg-stone-800 text-stone-300 font-mono px-2 py-0.5 rounded-md border border-stone-700">
                    Logged in: {adminCredentials.username}
                  </span>
                </div>
                <p className="text-xs text-stone-400 flex items-center gap-2 mt-0.5 flex-wrap">
                  <span>Klang Kitchen Central Control</span>
                  <span className="hidden sm:inline">·</span>
                  <span>WhatsApp: <strong className="text-emerald-400 font-bold">{siteSettings.whatsappDisplay}</strong></span>
                </p>
              </div>
            </div>

            {/* Action Buttons: Synchronize Data, Return to Store, Copy Link, Export, Logout */}
            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
              {toastMsg && (
                <div className="hidden lg:inline-flex px-3.5 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold animate-pulse">
                  {toastMsg}
                </div>
              )}

              {/* Prominent Synchronize Data Button */}
              <button
                type="button"
                id="admin-btn-synchronize-data"
                onClick={handleSynchronizeData}
                disabled={isSyncingData}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-teal-400 hover:from-cyan-300 hover:to-teal-300 text-stone-950 text-xs font-black flex items-center gap-2 shadow-md hover:shadow-cyan-400/25 active:scale-95 transition-all cursor-pointer ring-2 ring-cyan-300/60"
                title={
                  language === 'en'
                    ? `Hard refresh localStorage data and dispatch storage event across all tabs${lastSyncedAt ? ` (Last synced: ${new Date(lastSyncedAt).toLocaleTimeString()})` : ''}`
                    : `强制刷新本地存储数据并向所有标签页广播同步事件${lastSyncedAt ? ` (上次同步: ${new Date(lastSyncedAt).toLocaleTimeString()})` : ''}`
                }
              >
                <RefreshCw className={`w-4 h-4 text-stone-950 ${isSyncingData ? 'animate-spin' : ''}`} />
                <span>{language === 'en' ? 'Synchronize Data' : 'Synchronize Data (同步数据)'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleExportDaily5pmReport(dailyReportDate)}
                className="hidden md:flex px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-emerald-300 hover:text-emerald-200 text-xs font-bold items-center gap-1.5 transition-colors cursor-pointer border border-emerald-500/30 shadow-xs"
                title="Export official daily 5:00 PM cutoff report directly to Excel (.xlsx)"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                <span>5PM Report (.xlsx)</span>
              </button>

              <button
                onClick={handleCopyAdminLink}
                className="hidden sm:flex px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-stone-300 hover:text-white text-xs font-semibold items-center gap-1.5 transition-colors cursor-pointer border border-stone-800"
                title="Copy secret direct back office link"
              >
                {copyLinkSuccess ? (
                  <>
                    <CheckCircle className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-400">Link Copied!</span>
                  </>
                ) : (
                  <>
                    <LinkIcon className="w-4 h-4 text-stone-400" />
                    <span>Copy Admin Link</span>
                  </>
                )}
              </button>

              {/* Edit Homepage Button (Direct live visual editing) */}
              <button
                type="button"
                id="admin-btn-edit-homepage"
                onClick={() => {
                  if (onEnterLiveEditMode) {
                    onEnterLiveEditMode();
                  }
                }}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 text-stone-950 text-xs font-black flex items-center gap-2 shadow-md hover:shadow-amber-400/20 active:scale-95 transition-all cursor-pointer ring-2 ring-amber-300/60"
                title={language === 'en' ? 'Open Homepage to edit dish photos, descriptions and stock directly' : '前往主页实景编辑菜品照片、描述与缺货状态'}
              >
                <Edit3 className="w-4 h-4 text-stone-950" />
                <span>{language === 'en' ? 'Edit Homepage (Live Mode)' : '编辑主页 (实景模式)'}</span>
              </button>

              {/* Return to Public Website */}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 text-xs font-black flex items-center gap-2 shadow-md transition-all cursor-pointer"
                title="Exit back office and return to customer ordering website"
              >
                <Store className="w-4 h-4 text-stone-950" />
                <span>{language === 'en' ? 'Return to Public Store' : '返回前台主页'}</span>
              </button>

              <button
                onClick={handleAdminLogout}
                className="px-3.5 py-2 rounded-xl bg-red-950/60 hover:bg-red-900 text-red-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border border-red-800/50"
                title="Log out from Back Office"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Log Out</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                title="Close Back Office"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Navigation Tabs */}
          <nav className="flex border-b border-stone-200 bg-white shadow-2xs overflow-x-auto px-4 sm:px-8 shrink-0 z-10">
              <button
                onClick={() => setActiveTab('settings')}
                className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'settings'
                    ? 'border-emerald-700 text-emerald-800 bg-white'
                    : 'border-transparent text-stone-600 hover:text-stone-900'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{language === 'en' ? 'WhatsApp & Site Settings' : 'WhatsApp客服与基础设置'}</span>
              </button>

              <button
                onClick={() => setActiveTab('packages')}
                className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'packages'
                    ? 'border-emerald-700 text-emerald-800 bg-white'
                    : 'border-transparent text-stone-600 hover:text-stone-900'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                <span>{language === 'en' ? 'Package Detail & Pricing' : '套餐包管理与价格设置'}</span>
              </button>

              <button
                onClick={() => setActiveTab('menu')}
                className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'menu'
                    ? 'border-emerald-700 text-emerald-800 bg-white'
                    : 'border-transparent text-stone-600 hover:text-stone-900'
                }`}
              >
                <Utensils className="w-3.5 h-3.5" />
                <span>{language === 'en' ? 'Menu & Dish Pictures' : '菜单菜式与图片维护'}</span>
              </button>

              <button
                onClick={() => setActiveTab('redemptions')}
                className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'redemptions'
                    ? 'border-emerald-700 text-emerald-800 bg-white'
                    : 'border-transparent text-stone-600 hover:text-stone-900'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {language === 'en' ? 'Kitchen Orders & 5PM Report' : '后厨订单与5点报表'} (
                  {
                    reconcileRedemptionsFromMembers(members, redemptions, undefined, menuItems).filter(
                      (r) => r.orderType !== 'Package Subscription'
                    ).length
                  }
                  )
                </span>
              </button>

              <button
                onClick={() => setActiveTab('members')}
                className={`py-3 px-4 text-xs font-bold border-b-2 whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'members'
                    ? 'border-emerald-700 text-emerald-800 bg-white'
                    : 'border-transparent text-stone-600 hover:text-stone-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>{language === 'en' ? 'Customer Package Orders & Info' : '会员套餐顾客与订单管理'} ({members.length})</span>
              </button>
            </nav>

            {/* Full-Page Tab Panes Viewport */}
            <main className="flex-1 overflow-y-auto w-full bg-stone-100/70 p-4 sm:p-6 lg:p-8 min-h-0">
              <div className="w-full max-w-[1700px] mx-auto space-y-6">
                {/* =========================================================
                    TAB 1: WHATSAPP & STORE SETTINGS
                    ========================================================= */}
                {activeTab === 'settings' && (
                  <>
                  {/* Photo Management Card for Homepage Featured Photos */}
                  <div className="max-w-4xl mx-auto bg-white p-6 sm:p-8 rounded-3xl border border-stone-200 shadow-2xs space-y-6">
                    <div className="border-b border-stone-100 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <ImageIcon className="w-5 h-5 text-emerald-700" />
                          <h4 className="font-heading font-extrabold text-base sm:text-lg text-stone-900">
                            {language === 'en' ? 'Homepage Core Featured Photos' : '首页核心展示照片管理（仅限后台编辑）'}
                          </h4>
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5">
                          {language === 'en'
                            ? 'Customer uploads are strictly disabled on the public site. Only photos uploaded or configured here are displayed.'
                            : '已彻底关闭前台顾客上传权限。前台仅展示您在此上传或配置的官方照片，修改后实时同步。'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 self-start sm:self-auto px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                        <Shield className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{language === 'en' ? 'Customer Uploads Disabled' : '前台顾客无权上传 · 已锁定'}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Photo 1: Kitchen Craftsmanship Photo (Why CHILL Healthy Bento Tastes So Much Better section) */}
                      <div className="bg-stone-50/80 rounded-2xl p-4 sm:p-5 border border-stone-200 flex flex-col justify-between space-y-4">
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-stone-200 text-stone-700 uppercase tracking-wide">
                                {language === 'en' ? 'Section 4 Photo' : '第4版块实拍'}
                              </span>
                              <h5 className="font-heading font-bold text-sm text-stone-900 mt-1">
                                {language === 'en' ? 'Photo Beside "Why CHILL Healthy Bento Tastes So Much Better"' : '厨房实拍照片（低卡却极致入味旁）'}
                              </h5>
                              <p className="text-[11px] text-stone-500 mt-0.5">
                                {language === 'en'
                                  ? 'Displays beside the brand story section with artisan badge.'
                                  : '展示于品牌故事版块，带有“源自巴生·匠心手作”标识。'}
                              </p>
                            </div>
                          </div>

                          {/* Live Thumbnail / Preview */}
                          <div className="relative w-full h-44 rounded-xl overflow-hidden bg-stone-900 border border-stone-200 shadow-inner group">
                            <img
                              src={formSettings.kitchenPhotoUrl || 'https://admin.chillhealthy.com/uploads/36yvg4y1z0aoc0wwsg.jpg'}
                              alt="Kitchen Preview"
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-2.5 text-white pointer-events-none">
                              <span className="text-[10px] font-extrabold text-emerald-400 uppercase">
                                {language === 'en' ? 'Crafted with Care · Klang Kitchen' : '源自巴生 · 匠心手作健康餐'}
                              </span>
                            </div>
                          </div>

                          {/* Hidden File Input */}
                          <input
                            type="file"
                            ref={kitchenPhotoFileInputRef}
                            onChange={handleKitchenPhotoFileUpload}
                            accept="image/*"
                            className="hidden"
                          />

                          {/* URL Input */}
                          <div>
                            <label className="text-[11px] font-bold text-stone-700 block mb-1">
                              {language === 'en' ? 'Image URL (Or upload below)' : '图片URL链接（或从设备直接上传）'}
                            </label>
                            <input
                              type="text"
                              value={formSettings.kitchenPhotoUrl || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                const updated = { ...formSettings, kitchenPhotoUrl: val };
                                setFormSettings(updated);
                                onUpdateSiteSettings(updated);
                                try {
                                  localStorage.setItem('chillhealthy_crafted_photo', val);
                                } catch {}
                              }}
                              placeholder="https://admin.chillhealthy.com/uploads/... or https://..."
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600"
                            />
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="pt-2 border-t border-stone-200 flex flex-col sm:flex-row items-center gap-2">
                          <button
                            type="button"
                            onClick={() => kitchenPhotoFileInputRef.current?.click()}
                            className="w-full sm:flex-1 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>{language === 'en' ? 'Upload Kitchen Photo' : '上传厨房实拍新照片'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleResetKitchenPhoto}
                            title={language === 'en' ? 'Reset to default official photo' : '恢复默认官方原图'}
                            className="py-2 px-3 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-700 text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{language === 'en' ? 'Reset' : '恢复默认'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Photo 2: Combination of Ala Carte Meals Photo (Top of Homepage / Hero Banner) */}
                      <div className="bg-stone-50/80 rounded-2xl p-4 sm:p-5 border border-stone-200 flex flex-col justify-between space-y-4">
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 uppercase tracking-wide">
                                {language === 'en' ? 'Hero Banner Cover' : '首页首屏封面'}
                              </span>
                              <h5 className="font-heading font-bold text-sm text-stone-900 mt-1">
                                {language === 'en' ? 'Combination of Ala Carte Meals Photo' : '单点健康餐组合封面照（首页顶部）'}
                              </h5>
                              <p className="text-[11px] text-stone-500 mt-0.5">
                                {language === 'en'
                                  ? 'Displays in the hero showcase frame at the top of the homepage.'
                                  : '展示于首页顶部首屏，支持自定义上传照片、四款精选拼图或全景。'}
                              </p>
                            </div>
                          </div>

                          {/* Display Mode Selector */}
                          <div className="flex items-center gap-1 p-1 bg-stone-200/70 rounded-xl">
                            <button
                              type="button"
                              onClick={() => {
                                const updated = {
                                  ...formSettings,
                                  heroComboMode: 'photo' as const,
                                };
                                setFormSettings(updated);
                                onUpdateSiteSettings(updated);
                              }}
                              className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                (formSettings.heroComboMode === 'photo' || (!formSettings.heroComboMode && formSettings.heroComboPhotoUrl))
                                  ? 'bg-white text-emerald-800 shadow-xs'
                                  : 'text-stone-600 hover:text-stone-900'
                              }`}
                            >
                              <Sparkles className="w-3 h-3 text-amber-500" />
                              <span>{language === 'en' ? 'Custom Photo' : '自定照片'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const updated = {
                                  ...formSettings,
                                  heroComboMode: 'grid' as const,
                                };
                                setFormSettings(updated);
                                onUpdateSiteSettings(updated);
                              }}
                              className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                formSettings.heroComboMode === 'grid' || (!formSettings.heroComboMode && !formSettings.heroComboPhotoUrl)
                                  ? 'bg-white text-emerald-800 shadow-xs'
                                  : 'text-stone-600 hover:text-stone-900'
                              }`}
                            >
                              <Grid2X2 className="w-3 h-3" />
                              <span>{language === 'en' ? '4-Dish Grid' : '四款拼图'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const updated = {
                                  ...formSettings,
                                  heroComboMode: 'spread' as const,
                                };
                                setFormSettings(updated);
                                onUpdateSiteSettings(updated);
                              }}
                              className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                formSettings.heroComboMode === 'spread'
                                  ? 'bg-white text-emerald-800 shadow-xs'
                                  : 'text-stone-600 hover:text-stone-900'
                              }`}
                            >
                              <ImageIcon className="w-3 h-3" />
                              <span>{language === 'en' ? 'Spread' : '全景'}</span>
                            </button>
                          </div>

                          {/* Live Thumbnail / Preview */}
                          <div className="relative w-full h-44 rounded-xl overflow-hidden bg-stone-900 border border-stone-200 shadow-inner group">
                            {formSettings.heroComboPhotoUrl && (formSettings.heroComboMode === 'photo' || !formSettings.heroComboMode) ? (
                              <img
                                src={formSettings.heroComboPhotoUrl}
                                alt="Combination Preview"
                                className="w-full h-full object-cover"
                              />
                            ) : formSettings.heroComboMode === 'spread' ? (
                              <img
                                src="https://images.unsplash.com/photo-1543339308-43e59d6b73a6?auto=format&fit=crop&w=1200&q=80"
                                alt="Spread Preview"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="grid grid-cols-2 grid-rows-2 w-full h-full gap-0.5 bg-stone-800">
                                <img src="https://admin.chillhealthy.com/uploads/h2ia7y6vd60ogckg84.jpg" alt="1" className="w-full h-full object-cover" />
                                <img src="https://admin.chillhealthy.com/uploads/d1j2uwbv4mgowsccow.jpg" alt="2" className="w-full h-full object-cover" />
                                <img src="https://admin.chillhealthy.com/uploads/y92l27dzynko4kock.jpg" alt="3" className="w-full h-full object-cover" />
                                <img src="https://admin.chillhealthy.com/uploads/1uijdxelztq8w0s80o.jpg" alt="4" className="w-full h-full object-cover" />
                              </div>
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-2.5 text-white pointer-events-none">
                              <span className="text-[10px] font-extrabold text-amber-400 uppercase">
                                {language === 'en' ? '★ Signature Ala Carte Selection' : '★ 潮轻食精选单点组合'}
                              </span>
                            </div>
                          </div>

                          {/* Hidden File Input */}
                          <input
                            type="file"
                            ref={heroComboPhotoFileInputRef}
                            onChange={handleHeroComboPhotoFileUpload}
                            accept="image/*"
                            className="hidden"
                          />

                          {/* URL Input */}
                          <div>
                            <label className="text-[11px] font-bold text-stone-700 block mb-1">
                              {language === 'en' ? 'Image URL (Or upload below)' : '图片URL链接（或从设备直接上传）'}
                            </label>
                            <input
                              type="text"
                              value={formSettings.heroComboPhotoUrl || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                const updated = {
                                  ...formSettings,
                                  heroComboPhotoUrl: val,
                                  heroComboMode: val ? ('photo' as const) : formSettings.heroComboMode,
                                };
                                setFormSettings(updated);
                                onUpdateSiteSettings(updated);
                                try {
                                  if (val) {
                                    localStorage.setItem('chillhealthy_hero_combo_photo', val);
                                  } else {
                                    localStorage.removeItem('chillhealthy_hero_combo_photo');
                                  }
                                } catch {}
                              }}
                              placeholder="https://... or paste image URL"
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600"
                            />
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="pt-2 border-t border-stone-200 flex flex-col sm:flex-row items-center gap-2">
                          <button
                            type="button"
                            onClick={() => heroComboPhotoFileInputRef.current?.click()}
                            className="w-full sm:flex-1 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>{language === 'en' ? 'Upload Combo Photo' : '上传单点组合照片'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleResetHeroComboPhoto}
                            title={language === 'en' ? 'Switch back to 4-dish grid' : '恢复四款单点拼图'}
                            className="py-2 px-3 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-700 text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Grid2X2 className="w-3 h-3" />
                            <span>{language === 'en' ? '4-Dish Grid' : '恢复拼图'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* =========================================================================
                      CARD 2: CHECKOUT PAYMENT QR COLUMN ONLY (Attach photo & sync across Website, Mobile & Tablet)
                      ========================================================================= */}
                  <div className="max-w-4xl mx-auto bg-white p-6 sm:p-8 rounded-3xl border border-stone-200 shadow-2xs space-y-6">
                    <div className="border-b border-stone-100 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <QrCode className="w-5 h-5 text-pink-600" />
                          <h4 className="font-heading font-extrabold text-base sm:text-lg text-stone-900">
                            {language === 'en' ? 'Checkout Payment QR Column' : '结账收款二维码栏 (QR Column)'}
                          </h4>
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5">
                          {language === 'en'
                            ? 'Attach your QR photo below and click Update & Synchronize to make it immediately available across Website, Mobile, and Tablet.'
                            : '在此上传并附加您的收款二维码照片，点击更新并同步后即可在网页端、手机端与平板端全面实时显示。'}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-pink-50 border border-pink-200 text-pink-800 text-[11px] font-bold self-start sm:self-auto">
                        {language === 'en' ? 'Synced Across Website · Mobile · Tablet' : '实时同步至网页 · 手机 · 平板'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
                      {/* Left: QR Column Photo Attachment & Controls */}
                      <div className="md:col-span-7 space-y-4">
                        {/* File Upload Hidden Input */}
                        <input
                          type="file"
                          ref={paymentQrFileInputRef}
                          onChange={handlePaymentQrFileUpload}
                          accept="image/*"
                          className="hidden"
                        />

                        {/* Upload / Attach QR Photo Box */}
                        <div className="p-4 rounded-2xl border-2 border-dashed border-pink-300 bg-pink-50/40 space-y-3">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-extrabold text-stone-800 flex items-center gap-1.5">
                              <Camera className="w-4 h-4 text-pink-600" />
                              <span>
                                {language === 'en'
                                  ? 'Attach Your Payment QR Photo'
                                  : '上传并附加您的收款二维码照片'}
                              </span>
                            </label>
                            {formSettings.paymentQrUrl &&
                            formSettings.paymentQrUrl !== '/duitnow-qr-chillhealthy.svg' ? (
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-300">
                                {language === 'en' ? '✓ QR Photo Attached' : '✓ 已附加二维码照片'}
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300">
                                {language === 'en' ? 'No QR Photo Attached Yet' : '尚未上传二维码照片'}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => paymentQrFileInputRef.current?.click()}
                              className="px-4 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                            >
                              <Upload className="w-4 h-4" />
                              <span>
                                {language === 'en'
                                  ? 'Attach / Upload QR Photo from Device'
                                  : '从设备选择并上传收款二维码照片'}
                              </span>
                            </button>

                            {formSettings.paymentQrUrl &&
                              formSettings.paymentQrUrl !== '/duitnow-qr-chillhealthy.svg' && (
                                <button
                                  type="button"
                                  onClick={handleResetPaymentQr}
                                  className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-stone-100 text-stone-700 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-stone-200"
                                  title="Clear current QR photo"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-red-500" />
                                  <span>{language === 'en' ? 'Remove QR Photo' : '移除当前二维码'}</span>
                                </button>
                              )}
                          </div>

                          <p className="text-[11px] text-stone-600 leading-snug">
                            {language === 'en'
                              ? 'Supports JPG, PNG, WEBP screenshots or camera photos. Once attached and synchronized, your exact QR photo is displayed in the checkout QR column across Website, Mobile, and Tablet.'
                              : '支持手机截图、相册照片或图片文件（JPG/PNG/WEBP）。上传并点击下方同步按钮后，顾客在电脑网页、手机及平板结账时将直接看到您上传的二维码。'}
                          </p>
                        </div>

                        {/* Or Paste Image URL */}
                        <div>
                          <label className="text-xs font-bold text-stone-700 block mb-1">
                            {language === 'en' ? 'Or Paste QR Photo URL (Optional)' : '或直接粘贴二维码图片链接 (可选)'}
                          </label>
                          <input
                            type="text"
                            value={
                              formSettings.paymentQrUrl === '/duitnow-qr-chillhealthy.svg'
                                ? ''
                                : formSettings.paymentQrUrl || ''
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              const updated = { ...formSettings, paymentQrUrl: val, paymentBankName: 'DuitNow QR' };
                              setFormSettings(updated);
                              onUpdateSiteSettings(updated);
                              try {
                                if (val) localStorage.setItem('chillhealthy_duitnow_qr_custom', val);
                                else localStorage.removeItem('chillhealthy_duitnow_qr_custom');
                              } catch {}
                            }}
                            placeholder="https://... or attach photo from device above"
                            className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-pink-500 font-mono"
                          />
                        </div>

                        {/* QR Margins & Shrink Adjustment */}
                        <div className="p-3.5 bg-pink-50/70 rounded-2xl border border-pink-200 space-y-3">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-pink-950 flex items-center gap-1.5">
                              <QrCode className="w-4 h-4 text-pink-700" />
                              <span>{language === 'en' ? 'QR Column Margin & Size Fit' : '二维码边距与缩放调节'}</span>
                            </label>
                            <span className="text-[11px] font-bold text-pink-800 bg-white px-2 py-0.5 rounded-full border border-pink-200">
                              Padding: {formSettings.paymentQrMargin ?? 4}px · Scale: {formSettings.paymentQrScale ?? 100}%
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* Margin Padding Slider */}
                            <div>
                              <div className="flex justify-between text-[11px] font-medium text-stone-700 mb-1">
                                <span>{language === 'en' ? 'Outer Margin Padding' : '外边距 (Margin)'}</span>
                                <span className="font-mono font-bold text-pink-800">{formSettings.paymentQrMargin ?? 4} px</span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={32}
                                step={2}
                                value={formSettings.paymentQrMargin ?? 4}
                                onChange={(e) => {
                                  const updated = { ...formSettings, paymentQrMargin: Number(e.target.value) };
                                  setFormSettings(updated);
                                  onUpdateSiteSettings(updated);
                                }}
                                className="w-full accent-pink-600 cursor-pointer"
                              />
                              <div className="flex gap-1.5 mt-1">
                                {[0, 4, 8, 16].map((pVal) => (
                                  <button
                                    key={pVal}
                                    type="button"
                                    onClick={() => {
                                      const updated = { ...formSettings, paymentQrMargin: pVal };
                                      setFormSettings(updated);
                                      onUpdateSiteSettings(updated);
                                    }}
                                    className={`px-2 py-0.5 text-[10px] rounded-md border font-semibold ${
                                      (formSettings.paymentQrMargin ?? 4) === pVal
                                        ? 'bg-pink-600 text-white border-pink-600'
                                        : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                                    }`}
                                  >
                                    {pVal === 0 ? 'Full (0px)' : `${pVal}px`}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Scale Shrink Slider */}
                            <div>
                              <div className="flex justify-between text-[11px] font-medium text-stone-700 mb-1">
                                <span>{language === 'en' ? 'Zoom / Scale QR Photo' : '缩放比例 (Scale)'}</span>
                                <span className="font-mono font-bold text-pink-800">{formSettings.paymentQrScale ?? 100} %</span>
                              </div>
                              <input
                                type="range"
                                min={50}
                                max={115}
                                step={5}
                                value={formSettings.paymentQrScale ?? 100}
                                onChange={(e) => {
                                  const updated = { ...formSettings, paymentQrScale: Number(e.target.value) };
                                  setFormSettings(updated);
                                  onUpdateSiteSettings(updated);
                                }}
                                className="w-full accent-pink-600 cursor-pointer"
                              />
                              <div className="flex gap-1.5 mt-1">
                                {[85, 95, 100, 105].map((sVal) => (
                                  <button
                                    key={sVal}
                                    type="button"
                                    onClick={() => {
                                      const updated = { ...formSettings, paymentQrScale: sVal };
                                      setFormSettings(updated);
                                      onUpdateSiteSettings(updated);
                                    }}
                                    className={`px-2 py-0.5 text-[10px] rounded-md border font-semibold ${
                                      (formSettings.paymentQrScale ?? 100) === sVal
                                        ? 'bg-pink-600 text-white border-pink-600'
                                        : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'
                                    }`}
                                  >
                                    {sVal}%
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const cleanedSettings: SiteSettings = {
                                ...siteSettings,
                                ...formSettings,
                                paymentBankName: 'DuitNow QR',
                              };
                              setFormSettings(cleanedSettings);
                              onUpdateSiteSettings(cleanedSettings);
                              try {
                                localStorage.setItem('chillhealthy_settings', JSON.stringify(cleanedSettings));
                                if (cleanedSettings.paymentQrUrl) {
                                  localStorage.setItem('chillhealthy_duitnow_qr_custom', cleanedSettings.paymentQrUrl);
                                }
                              } catch {}
                              void pushSyncStore({
                                siteSettings: cleanedSettings,
                                forceBroadcast: true,
                              });
                              handleSynchronizeData();
                              triggerToast(
                                language === 'en'
                                  ? '✓ QR Photo Updated & Synchronized across Website, Mobile & Tablet!'
                                  : '✓ 收款二维码已更新并全局同步至网页、手机与平板！'
                              );
                            }}
                            className="w-full py-3 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-4 h-4" />
                            <span>
                              {language === 'en'
                                ? 'Update & Synchronize QR (Website, Mobile & Tablet)'
                                : '保存并同步二维码至全站 (网页 · 手机 · 平板)'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {/* Right: Live QR Column Preview */}
                      <div className="md:col-span-5 bg-stone-50 p-4 rounded-2xl border border-stone-200 flex flex-col items-center">
                        <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-2">
                          {language === 'en' ? 'Live QR Column Preview (Click to Attach)' : '前台结账二维码栏预览 (可点击上传)'}
                        </span>
                        <div className="w-full">
                          <DuitNowPaymentCard
                            language={language}
                            amount={88.0}
                            orderId="SAMPLE-ORD"
                            siteSettings={formSettings}
                            onTriggerUploadClick={() => paymentQrFileInputRef.current?.click()}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* =========================================================================
                      CARD 3: TOP OF HOMEPAGE INSTAGRAM VIDEO SHOWCASE SETTINGS
                      ========================================================================= */}
                  <div className="max-w-4xl mx-auto bg-white p-6 sm:p-8 rounded-3xl border border-stone-200 shadow-2xs space-y-6">
                    <div className="border-b border-stone-100 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Instagram className="w-5 h-5 text-pink-600" />
                          <h4 className="font-heading font-extrabold text-base sm:text-lg text-stone-900">
                            {language === 'en' ? 'Top of Homepage Instagram Video Showcase' : '首页顶部爆款 IG 视频展示管理'}
                          </h4>
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5">
                          {language === 'en'
                            ? 'Configure the highest-viewed Instagram reel hosted at the very top of the homepage.'
                            : '设置并展示您在 Instagram 上播放量最高的爆款探店/厨房实拍视频，提升前台顾客信任与转化。'}
                        </p>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer self-start sm:self-auto">
                        <input
                          type="checkbox"
                          checked={formSettings.showTopInstagramVideo !== false}
                          onChange={(e) => {
                            const updated = { ...formSettings, showTopInstagramVideo: e.target.checked };
                            setFormSettings(updated);
                            onUpdateSiteSettings(updated);
                            triggerToast(e.target.checked ? '✓ Top IG Video enabled' : '⚠️ Top IG Video disabled');
                          }}
                          className="rounded text-pink-600 focus:ring-pink-500 w-4 h-4 cursor-pointer"
                        />
                        <span className="text-xs font-bold text-stone-800">
                          {language === 'en' ? 'Enable at Top of Home Page' : '在首页顶部启用展示'}
                        </span>
                      </label>
                    </div>

                    <div className="space-y-4">
                      {/* Instagram Reel Link (Just paste any link!) */}
                      <div className="bg-stone-50 p-3.5 sm:p-4 rounded-2xl border border-stone-200">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <label className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                            <Instagram className="w-4 h-4 text-pink-600" />
                            <span>{language === 'en' ? 'Instagram Reel Link (Just Paste Link)' : 'Instagram 视频链接 (直接在此粘贴链接即可)'}</span>
                          </label>
                          <span className="text-[11px] font-mono font-bold text-pink-700 bg-pink-100/70 px-2.5 py-0.5 rounded-full border border-pink-200">
                            @chillhealthybox
                          </span>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <div className="relative flex-1">
                            <input
                              type="text"
                              value={formSettings.topInstagramReelUrl || ''}
                              onChange={(e) => {
                                const val = e.target.value.trim();
                                const updated = {
                                  ...formSettings,
                                  topInstagramReelUrl: val,
                                  topInstagramVideoUrl: '/instagram_reel_DdyTG7it2_J.mp4',
                                };
                                setFormSettings(updated);
                                onUpdateSiteSettings(updated);
                              }}
                              placeholder="https://www.instagram.com/reel/DdyTG7it2_J/?stkn=..."
                              className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-300 focus:ring-2 focus:ring-pink-500 font-mono bg-white shadow-2xs"
                            />
                            {formSettings.topInstagramReelUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = { ...formSettings, topInstagramReelUrl: '' };
                                  setFormSettings(updated);
                                  onUpdateSiteSettings(updated);
                                }}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 text-xs px-1 cursor-pointer"
                                title="Clear link"
                              >
                                ✕
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const text = await navigator.clipboard.readText();
                                  if (text) {
                                    const val = text.trim();
                                    const updated = {
                                      ...formSettings,
                                      topInstagramReelUrl: val,
                                      topInstagramVideoUrl: '/instagram_reel_DdyTG7it2_J.mp4',
                                    };
                                    setFormSettings(updated);
                                    onUpdateSiteSettings(updated);
                                    triggerToast(language === 'en' ? '✓ Pasted link from clipboard & applied!' : '✓ 已从剪贴板粘贴链接并立即生效！');
                                  }
                                } catch {
                                  triggerToast(language === 'en' ? 'Please paste directly into the box using Ctrl+V or ⌘+V' : '请直接在输入框使用 Ctrl+V 或 ⌘+V 粘贴');
                                }
                              }}
                              className="px-3.5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                              title="Paste link from clipboard"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{language === 'en' ? 'Paste Link' : '一键粘贴链接'}</span>
                            </button>

                            {formSettings.topInstagramReelUrl && (
                              <a
                                href={formSettings.topInstagramReelUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3 py-2.5 rounded-xl bg-pink-100 hover:bg-pink-200 text-pink-700 font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                                title="Open link in Instagram"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>{language === 'en' ? 'Open' : '测试'}</span>
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-stone-200/60">
                          <p className="text-[11px] text-stone-500">
                            💡 {language === 'en'
                              ? 'Just paste any Instagram Reel link here to auto-play on the homepage. Default is official DdyTG7it2_J reel.'
                              : '只需在此粘贴任意 Instagram 视频链接即可在前台自动播放。默认链接为官方推荐视频 (DdyTG7it2_J)。'}
                          </p>

                          <button
                            type="button"
                            onClick={() => {
                              const updated = {
                                ...formSettings,
                                topInstagramReelUrl: 'https://www.instagram.com/reel/DdyTG7it2_J/?stkn=MWh3b283YzJ3M2JzeQ==',
                                topInstagramVideoUrl: '/instagram_reel_DdyTG7it2_J.mp4',
                              };
                              setFormSettings(updated);
                              onUpdateSiteSettings(updated);
                              triggerToast(language === 'en' ? '✓ Reset to official DdyTG7it2_J link' : '✓ 已恢复为官方推荐视频链接 (DdyTG7it2_J)');
                            }}
                            className="text-[11px] font-bold text-pink-600 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{language === 'en' ? 'Default to DdyTG7it2_J' : '恢复官方推荐视频 (DdyTG7it2_J)'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-bold text-stone-700 block mb-1">
                            {language === 'en' ? 'Headline Title (English)' : '标题文案 (English)'}
                          </label>
                          <input
                            type="text"
                            value={formSettings.topInstagramVideoTitleEn || 'Focus on Healthy Meals (专注做健康餐)'}
                            onChange={(e) => {
                              const updated = {
                                ...formSettings,
                                topInstagramVideoTitleEn: e.target.value,
                              };
                              setFormSettings(updated);
                            }}
                            className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 focus:ring-2 focus:ring-pink-500"
                          />
                        </div>

                        <div>
                          <label className="text-xs font-bold text-stone-700 block mb-1">
                            {language === 'en' ? 'Headline Title (华语中文)' : '标题文案 (华语中文)'}
                          </label>
                          <input
                            type="text"
                            value={formSettings.topInstagramVideoTitleZh || '专注做健康餐'}
                            onChange={(e) => {
                              const updated = {
                                ...formSettings,
                                topInstagramVideoTitleZh: e.target.value,
                              };
                              setFormSettings(updated);
                            }}
                            className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 focus:ring-2 focus:ring-pink-500"
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSiteSettings(formSettings);
                          triggerToast(language === 'en' ? '✓ Instagram Video Showcase settings saved!' : '✓ 首页爆款 IG 视频设置已成功保存！');
                        }}
                        className="w-full py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{language === 'en' ? 'Save Video Settings' : '保存视频设置'}</span>
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleSaveSettings} className="max-w-4xl mx-auto space-y-5 bg-white p-6 sm:p-8 rounded-3xl border border-stone-200 shadow-2xs">
                  <div className="border-b border-stone-100 pb-3">
                    <h4 className="font-heading font-extrabold text-base text-stone-900">
                      {language === 'en' ? 'Store Identity & WhatsApp Numbers' : '店铺联系电话与官方客服设置'}
                    </h4>
                    <p className="text-xs text-stone-500">
                      {language === 'en'
                        ? 'Update the WhatsApp contact number across the entire site (Default: 0126189919)'
                        : '所有订单确认、客服直连与网站展示的电话号码将实时统一生效'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        WhatsApp Number (Raw digits e.g. 0126189919) *
                      </label>
                      <input
                        type="text"
                        required
                        value={formSettings.whatsappNumber}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            whatsappNumber: e.target.value.replace(/\D/g, ''),
                          })
                        }
                        className="w-full text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 font-mono"
                      />
                      <a
                        href={buildWhatsAppUrl(formSettings.whatsappNumber)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-emerald-700 font-semibold mt-1 inline-flex items-center gap-1 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Test WhatsApp Link ({buildWhatsAppUrl(formSettings.whatsappNumber).replace('https://', '')})</span>
                      </a>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        Display Phone Number (Formatted e.g. 012-618 9919) *
                      </label>
                      <input
                        type="text"
                        required
                        value={formSettings.whatsappDisplay}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            whatsappDisplay: e.target.value,
                          })
                        }
                        className="w-full text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  {/* Logo Image URL */}
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">
                      Custom Brand Logo Image URL (Optional)
                    </label>
                    <input
                      type="url"
                      placeholder="https://example.com/logo.png"
                      value={formSettings.logoUrl || ''}
                      onChange={(e) =>
                        setFormSettings({
                          ...formSettings,
                          logoUrl: e.target.value,
                        })
                      }
                      className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                    />
                    <p className="text-[10px] text-stone-400 mt-1">
                      Leave empty to use the official signature CHILL Healthy green badge.
                    </p>
                  </div>

                  {/* Top Announcements */}
                  <div className="space-y-3">
                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        Top Announcement Banner (English)
                      </label>
                      <input
                        type="text"
                        value={formSettings.announcementEn}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            announcementEn: e.target.value,
                          })
                        }
                        className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        Top Announcement Banner (华语中文)
                      </label>
                      <input
                        type="text"
                        value={formSettings.announcementZh}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            announcementZh: e.target.value,
                          })
                        }
                        className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  {/* Address & Hours */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        Kitchen Dispatch Address
                      </label>
                      <input
                        type="text"
                        value={formSettings.kitchenAddress}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            kitchenAddress: e.target.value,
                          })
                        }
                        className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        Operating Hours
                      </label>
                      <input
                        type="text"
                        value={formSettings.kitchenHours}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            kitchenHours: e.target.value,
                          })
                        }
                        className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  {/* Instagram Profile Settings */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        Official Instagram Handle
                      </label>
                      <input
                        type="text"
                        placeholder="@chillhealthybox"
                        value={formSettings.instagramHandle || '@chillhealthybox'}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            instagramHandle: e.target.value,
                          })
                        }
                        className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-stone-700 block mb-1">
                        Instagram Profile Link URL
                      </label>
                      <input
                        type="url"
                        placeholder="https://www.instagram.com/chillhealthybox/"
                        value={formSettings.instagramUrl || 'https://www.instagram.com/chillhealthybox/'}
                        onChange={(e) =>
                          setFormSettings({
                            ...formSettings,
                            instagramUrl: e.target.value,
                          })
                        }
                        className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>Save All Store & WhatsApp Settings</span>
                  </button>
                </form>

                {/* Admin Access & Security Credentials Card */}
                <div className="max-w-2xl mx-auto mt-6 bg-white p-6 rounded-3xl border border-stone-200 shadow-2xs space-y-5">
                  <div className="border-b border-stone-100 pb-3 flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-stone-700" />
                        <h4 className="font-heading font-extrabold text-base text-stone-900">
                          {language === 'en' ? 'Back Office Security & Direct Access Link' : '后台管理安全密码与专属独立链接'}
                        </h4>
                      </div>
                      <p className="text-xs text-stone-500 mt-0.5">
                        {language === 'en'
                          ? 'This portal is intentionally separated and unlisted from the public website for owner privacy.'
                          : '后台已完全与公开前台网站分离，仅限管理员使用专属链接及账密访问。'}
                      </p>
                    </div>
                  </div>

                  {/* Direct Link Section */}
                  <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                        <LinkIcon className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Private Back Office Direct URL</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyAdminLink}
                        className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        {copyLinkSuccess ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copyLinkSuccess ? 'Copied!' : 'Copy Link'}</span>
                      </button>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white border border-stone-200 font-mono text-xs text-stone-800 select-all break-all">
                      {window.location.origin}{window.location.pathname}?admin=true
                    </div>
                    <p className="text-[11px] text-stone-500">
                      💡 Bookmark this URL in your browser or save it to your home screen for one-click access.
                    </p>
                  </div>

                  {/* Change Admin Username and Password */}
                  <form onSubmit={handleUpdateAdminCredentials} className="space-y-4 pt-2">
                    <h5 className="text-xs font-bold text-stone-800 uppercase tracking-wider">
                      {language === 'en' ? 'Update Admin Login Credentials' : '修改管理员登录账号与密码'}
                    </h5>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-bold text-stone-700 block mb-1">
                          Admin Username
                        </label>
                        <input
                          type="text"
                          required
                          value={newAdminUser}
                          onChange={(e) => setNewAdminUser(e.target.value)}
                          className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 bg-stone-50"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold text-stone-700 block mb-1">
                          Admin Password
                        </label>
                        <input
                          type="text"
                          required
                          value={newAdminPass}
                          onChange={(e) => setNewAdminPass(e.target.value)}
                          className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 font-mono bg-stone-50"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="w-full py-3 rounded-xl bg-stone-900 hover:bg-black text-emerald-400 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer border border-stone-800"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Update Admin Username & Password</span>
                    </button>
                  </form>
                </div>
                </>
              )}

              {/* =========================================================
                  TAB 2: PACKAGE DETAIL & PRICING
                  ========================================================= */}
              {activeTab === 'packages' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Package Selector List (3-4 cols) */}
                  <div className="lg:col-span-4 xl:col-span-3 space-y-3">
                    <h4 className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                      Select Package to Edit
                    </h4>
                    {editablePackages.map((pkg) => (
                      <div
                        key={pkg.id}
                        onClick={() => setSelectedPlanForEdit(pkg)}
                        className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                          selectedPlanForEdit?.id === pkg.id
                            ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-600/30 font-bold'
                            : 'border-stone-200 bg-white hover:bg-stone-50'
                        }`}
                      >
                        <div className="flex justify-between items-start">
                          <h5 className="text-xs sm:text-sm text-stone-900 font-bold">
                            {pkg.title}
                          </h5>
                          <span className="text-xs text-emerald-800 font-extrabold">
                            RM {pkg.totalPrice.toFixed(2)}
                          </span>
                        </div>
                        <p className="text-[11px] text-stone-500 mt-0.5">{pkg.titleZh}</p>
                        <div className="flex items-center gap-2 text-[10px] text-stone-400 mt-1">
                          <span>{pkg.days} Days</span>
                          <span>·</span>
                          <span>{pkg.mealsTotal} Meals total</span>
                          <span>·</span>
                          <span>RM {pkg.pricePerMeal.toFixed(2)}/meal</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Package Detail Editor Form (8-9 cols) */}
                  <div className="lg:col-span-8 xl:col-span-9">
                    {selectedPlanForEdit ? (
                      <form onSubmit={handleSavePackage} className="bg-white p-6 rounded-3xl border border-stone-200 space-y-4 shadow-2xs">
                        <div className="flex justify-between items-center border-b border-stone-100 pb-3">
                          <div>
                            <h4 className="font-heading font-extrabold text-base text-stone-900">
                              Editing: {selectedPlanForEdit.title}
                            </h4>
                            <p className="text-xs text-stone-500">ID: {selectedPlanForEdit.id}</p>
                          </div>
                          <span className="text-xs bg-emerald-100 text-emerald-800 font-bold px-2.5 py-1 rounded-full">
                            {selectedPlanForEdit.mealsTotal} Meals Plan
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Package Title (English) *
                            </label>
                            <input
                              type="text"
                              required
                              value={selectedPlanForEdit.title}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  title: e.target.value,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                            />
                          </div>

                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Package Title (华语中文) *
                            </label>
                            <input
                              type="text"
                              required
                              value={selectedPlanForEdit.titleZh}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  titleZh: e.target.value,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                            />
                          </div>
                        </div>

                        {/* Price & Meals */}
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Total Price (RM) *
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              required
                              value={selectedPlanForEdit.totalPrice}
                              onChange={(e) => {
                                const tot = parseFloat(e.target.value) || 0;
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  totalPrice: tot,
                                  pricePerMeal: selectedPlanForEdit.mealsTotal > 0 ? Number((tot / selectedPlanForEdit.mealsTotal).toFixed(2)) : 0,
                                });
                              }}
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 font-bold"
                            />
                          </div>

                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Total Meals Included *
                            </label>
                            <input
                              type="number"
                              required
                              value={selectedPlanForEdit.mealsTotal}
                              onChange={(e) => {
                                const meals = parseInt(e.target.value, 10) || 1;
                                const standardVDays = meals === 5 ? 8 : meals === 10 ? 15 : 30;
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  mealsTotal: meals,
                                  validityDays: standardVDays,
                                  days: standardVDays,
                                  pricePerMeal: Number((selectedPlanForEdit.totalPrice / meals).toFixed(2)),
                                });
                              }}
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 font-bold"
                            />
                          </div>

                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Original Price (Strike)
                            </label>
                            <input
                              type="number"
                              step="0.1"
                              value={selectedPlanForEdit.originalPrice}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  originalPrice: parseFloat(e.target.value) || 0,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                            />
                          </div>
                        </div>

                        {/* Persons, Meals Per Day, Upsize Price */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Persons Count (1–6) *
                            </label>
                            <input
                              type="number"
                              min="1"
                              max="10"
                              value={selectedPlanForEdit.persons || 1}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  persons: parseInt(e.target.value, 10) || 1,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 font-bold"
                            />
                          </div>

                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Meals / Day *
                            </label>
                            <input
                              type="number"
                              min="1"
                              max="10"
                              value={selectedPlanForEdit.mealsPerDay || 1}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  mealsPerDay: parseInt(e.target.value, 10) || 1,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                            />
                          </div>

                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">
                              Upsize Portion Cost (RM)
                            </label>
                            <input
                              type="number"
                              step="10"
                              value={selectedPlanForEdit.upsizePrice || ''}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  upsizePrice: parseFloat(e.target.value) || 0,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 text-amber-700 font-bold"
                            />
                          </div>
                        </div>

                        {/* Package Validity Standard & Klang Valley Holiday Synchronization */}
                        <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <label className="text-xs font-bold text-emerald-950 block">
                                Package Validity (Mon–Fri Days) *
                              </label>
                              <span className="text-[10px] text-stone-500">
                                Official Standard: 20 meals = 30 days, 10 meals = 15 days, 5 meals = 8 days
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="1"
                                max="180"
                                required
                                value={selectedPlanForEdit.validityDays || getPlanValidityDays(selectedPlanForEdit)}
                                onChange={(e) => {
                                  const val = Math.max(1, parseInt(e.target.value, 10) || 30);
                                  setSelectedPlanForEdit({
                                    ...selectedPlanForEdit,
                                    validityDays: val,
                                    days: val,
                                  });
                                }}
                                className="w-24 text-xs px-3 py-1.5 rounded-xl border border-emerald-300 font-bold bg-white text-emerald-900 focus:ring-2 focus:ring-emerald-500"
                              />
                              <span className="text-xs text-stone-600 font-bold">Weekdays</span>
                            </div>
                          </div>
                          <div className="mt-2 text-[11px] text-emerald-800 flex items-center justify-between border-t border-emerald-200/60 pt-1.5">
                            <span>Estimated Expiry (from today · Klang Valley holidays synced):</span>
                            <span className="font-mono font-bold bg-white px-2 py-0.5 rounded border border-emerald-200 text-emerald-900">
                              {calculateMonFriExpiryDate(
                                getTodayStr(),
                                selectedPlanForEdit.validityDays || getPlanValidityDays(selectedPlanForEdit),
                                siteSettings.disabledDeliveryDates || []
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Tagline */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">Tagline (En)</label>
                            <input
                              type="text"
                              value={selectedPlanForEdit.tagline}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  tagline: e.target.value,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                            />
                          </div>
                          <div>
                            <label className="text-xs font-bold text-stone-700 block mb-1">Tagline (Zh)</label>
                            <input
                              type="text"
                              value={selectedPlanForEdit.taglineZh}
                              onChange={(e) =>
                                setSelectedPlanForEdit({
                                  ...selectedPlanForEdit,
                                  taglineZh: e.target.value,
                                })
                              }
                              className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                            />
                          </div>
                        </div>

                        {/* Features Editor */}
                        <div>
                          <label className="text-xs font-bold text-stone-700 block mb-1">
                            Package Feature Bullets (One per line)
                          </label>
                          <textarea
                            rows={4}
                            value={selectedPlanForEdit.features.join('\n')}
                            onChange={(e) =>
                              setSelectedPlanForEdit({
                                ...selectedPlanForEdit,
                                features: e.target.value.split('\n').filter((l) => l.trim().length > 0),
                              })
                            }
                            className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                          />
                        </div>

                        <button
                          type="submit"
                          className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer shadow-md"
                        >
                          <Save className="w-4 h-4" />
                          <span>Save Package Details to Live Site</span>
                        </button>
                      </form>
                    ) : (
                      <div className="text-center py-16 text-stone-400">
                        Select a package from the left to edit.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* =========================================================
                  TAB 3: MENU & PICTURE EDITOR & STOCK CONTROL
                  ========================================================= */}
              {activeTab === 'menu' && (() => {
                const sortedEditableMenu = sortMenuItemsOutOfStockLast(editableMenu);
                const totalDishesCount = sortedEditableMenu.length;
                const outOfStockCount = sortedEditableMenu.filter((m) => m.isOutOfStock).length;
                const inStockCount = totalDishesCount - outOfStockCount;

                const filteredMenu = sortedEditableMenu.filter((m) => {
                  const matchesSearch =
                    !menuSearch ||
                    m.name.toLowerCase().includes(menuSearch.toLowerCase()) ||
                    m.nameZh.includes(menuSearch) ||
                    (m.subtitle && m.subtitle.toLowerCase().includes(menuSearch.toLowerCase())) ||
                    (m.subtitleZh && m.subtitleZh.includes(menuSearch));
                  if (!matchesSearch) return false;
                  if (menuStockFilter === 'in_stock') return !m.isOutOfStock;
                  if (menuStockFilter === 'out_of_stock') return m.isOutOfStock === true;
                  return true;
                });

                const selectedOverallIndex = selectedMealForEdit
                  ? sortedEditableMenu.findIndex((m) => m.id === selectedMealForEdit.id)
                  : -1;
                const selectedSequenceNum = selectedOverallIndex >= 0 ? selectedOverallIndex + 1 : 1;

                return (
                  <div className="space-y-6">
                    {/* Live Homepage Editor Callout Banner */}
                    <div className="bg-gradient-to-r from-amber-500/15 via-emerald-500/10 to-teal-500/10 border border-amber-300/50 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-400 text-stone-950 flex items-center justify-center font-bold shadow-xs shrink-0">
                          <Edit3 className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-bold text-stone-900 text-sm">
                              {language === 'en'
                                ? 'Menu Sequence, Add/Delete & Auto Out-of-Stock Sorting'
                                : '菜单顺序排列、新增/删除菜品与售罄自动置底'}
                            </h4>
                            <span className="text-[10px] bg-emerald-200/80 text-emerald-950 font-extrabold px-2 py-0.5 rounded-full border border-emerald-300">
                              {language === 'en'
                                ? 'Out-of-Stock Automatically Appears Last'
                                : '售罄菜品自动排在最末尾'}
                            </span>
                          </div>
                          <p className="text-xs text-stone-600 mt-0.5">
                            {language === 'en'
                              ? 'Rearrange menu sequence anytime using ↑ ↓ or # position selector, add new dishes, or delete dishes. Out-of-stock dishes are automatically placed last on all customer menus!'
                              : '可随时使用 ↑ ↓ 或序号下拉框自由调整菜单先后顺序，支持新增与删除菜品；标记为“已售罄/缺货”的菜品将自动排列在所有菜单最末尾！'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleAddNewDish}
                          className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{language === 'en' ? '+ Add New Dish' : '+ 新增菜品'}</span>
                        </button>
                        <button
                          type="button"
                          id="btn-open-live-homepage-editor"
                          onClick={() => {
                            if (onEnterLiveEditMode) onEnterLiveEditMode();
                          }}
                          className="px-3.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-black text-xs flex items-center gap-1.5 shrink-0 shadow-md hover:shadow-amber-400/20 active:scale-95 transition-all cursor-pointer ring-2 ring-amber-300/60"
                        >
                          <Edit3 className="w-4 h-4 text-stone-950" />
                          <span>{language === 'en' ? 'Homepage Editor' : '前台实景编辑'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      {/* Dish List, Sequence Rearrange & Stock Controls (4 cols) */}
                      <div className="lg:col-span-5 xl:col-span-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-xs font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
                              <Utensils className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Menu Sequence & Stock ({sortedEditableMenu.length})</span>
                            </h4>
                            <p className="text-[11px] text-stone-500">
                              {inStockCount} In Stock (#1–#{inStockCount}) ·{' '}
                              <strong className="text-rose-600">
                                {outOfStockCount} Out of Stock (Auto Last)
                              </strong>
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={handleResetToOfficialMenu}
                              title="Restore official chillhealthy.com 24 Ala Carte items"
                              className="flex items-center gap-1 text-[11px] bg-stone-100 hover:bg-stone-200 text-stone-700 font-medium px-2 py-1.5 rounded-lg transition-colors cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3 text-emerald-700" />
                              <span>{language === 'en' ? 'Restore 24' : '还原24款'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleAddNewDish}
                              className="flex items-center gap-1 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shadow-2xs"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{language === 'en' ? 'Add Dish' : '新增菜品'}</span>
                            </button>
                          </div>
                        </div>

                        {/* Stock Filter Tabs */}
                        <div className="flex items-center gap-1.5 p-1 bg-stone-100 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setMenuStockFilter('all')}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                              menuStockFilter === 'all'
                                ? 'bg-white text-stone-900 shadow-xs'
                                : 'text-stone-600 hover:text-stone-900'
                            }`}
                          >
                            All ({totalDishesCount})
                          </button>
                          <button
                            type="button"
                            onClick={() => setMenuStockFilter('in_stock')}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                              menuStockFilter === 'in_stock'
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'text-stone-600 hover:text-emerald-700'
                            }`}
                          >
                            <span>🟢 In Stock</span>
                            <span>({inStockCount})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setMenuStockFilter('out_of_stock')}
                            className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 ${
                              menuStockFilter === 'out_of_stock'
                                ? 'bg-rose-600 text-white shadow-xs'
                                : 'text-stone-600 hover:text-rose-700'
                            }`}
                          >
                            <span>🔴 Sold Out (Last)</span>
                            <span>({outOfStockCount})</span>
                          </button>
                        </div>

                        {/* Quick Batch Actions */}
                        <div className="flex items-center justify-between gap-2 px-1">
                          <span className="text-[11px] text-stone-500 font-medium">Batch Stock:</span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleMarkAllStock(true)}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold border border-emerald-200 transition-colors cursor-pointer"
                              title="Mark all items as In Stock"
                            >
                              All In Stock (全设为有货)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMarkAllStock(false)}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold border border-rose-200 transition-colors cursor-pointer"
                              title="Mark all items as Out of Stock"
                            >
                              All Out of Stock (全设为售罄)
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          placeholder="Search dish by name / 中文名 / ingredient..."
                          value={menuSearch}
                          onChange={(e) => setMenuSearch(e.target.value)}
                          className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 bg-white shadow-2xs"
                        />

                        <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
                          {filteredMenu.length === 0 ? (
                            <div className="text-center py-10 text-stone-400 text-xs bg-stone-50 rounded-2xl border border-dashed border-stone-200">
                              No dishes found matching your filter.
                            </div>
                          ) : (
                            filteredMenu.map((meal) => {
                              const overallIdx = sortedEditableMenu.findIndex((m) => m.id === meal.id);
                              const seqNumber = overallIdx + 1;
                              const isOut = Boolean(meal.isOutOfStock);
                              const minSeqForGroup = isOut ? inStockCount + 1 : 1;
                              const maxSeqForGroup = isOut ? totalDishesCount : inStockCount;
                              const canMoveUp = seqNumber > minSeqForGroup;
                              const canMoveDown = seqNumber < maxSeqForGroup;

                              return (
                                <div
                                  key={meal.id}
                                  onClick={() => setSelectedMealForEdit(meal)}
                                  className={`p-2.5 rounded-2xl border flex flex-col gap-2 cursor-pointer transition-all ${
                                    selectedMealForEdit?.id === meal.id
                                      ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/30 shadow-xs'
                                      : meal.isOutOfStock
                                      ? 'border-rose-200 bg-rose-50/35 hover:bg-rose-50/60'
                                      : 'border-stone-200 bg-white hover:bg-stone-50 shadow-2xs'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5">
                                    {/* Sequence Badge */}
                                    <div
                                      className={`w-7 h-7 rounded-lg flex flex-col items-center justify-center text-[11px] font-black shrink-0 border ${
                                        isOut
                                          ? 'bg-rose-100 text-rose-800 border-rose-300'
                                          : 'bg-stone-900 text-white border-stone-800'
                                      }`}
                                      title={
                                        isOut
                                          ? `Sequence #${seqNumber} (Auto placed in Out-of-Stock bottom section)`
                                          : `Sequence #${seqNumber}`
                                      }
                                    >
                                      #{seqNumber}
                                    </div>

                                    <div className="relative shrink-0">
                                      <img
                                        src={meal.image}
                                        alt={meal.name}
                                        referrerPolicy="no-referrer"
                                        onError={(e) => {
                                          e.currentTarget.src =
                                            'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80';
                                        }}
                                        className={`w-13 h-13 rounded-xl object-cover border border-stone-200 ${
                                          meal.isOutOfStock ? 'grayscale-[50%] opacity-80' : ''
                                        }`}
                                      />
                                      {meal.isOutOfStock && (
                                        <span className="absolute inset-x-0 bottom-0 bg-rose-600/90 text-white text-[8px] font-black uppercase text-center py-0.5 rounded-b-xl">
                                          LAST · OUT
                                        </span>
                                      )}
                                    </div>

                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1">
                                        <h5 className="text-xs font-bold text-stone-900 truncate">
                                          {meal.name}
                                        </h5>
                                        <span className="text-[11px] font-black text-stone-900 shrink-0">
                                          RM {meal.price.toFixed(2)}
                                        </span>
                                      </div>
                                      <p className="text-[10px] text-stone-500 truncate">{meal.nameZh}</p>
                                    </div>
                                  </div>

                                  {/* Rearrange Sequence + Stock + Delete Action Bar */}
                                  <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-stone-100 flex-wrap">
                                    {/* Sequence Rearrange Controls */}
                                    <div
                                      className="inline-flex items-center gap-0.5 bg-stone-100 p-0.5 rounded-lg border border-stone-200"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        disabled={!canMoveUp}
                                        onClick={(e) => handleMoveDishSequence(meal.id, 'top', e)}
                                        className={`p-1 rounded text-[10px] font-bold transition-colors ${
                                          canMoveUp
                                            ? 'hover:bg-white text-stone-700 cursor-pointer'
                                            : 'text-stone-300 cursor-not-allowed'
                                        }`}
                                        title={language === 'en' ? 'Move to Top (#1)' : '置顶 (#1)'}
                                      >
                                        <ChevronsUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canMoveUp}
                                        onClick={(e) => handleMoveDishSequence(meal.id, 'up', e)}
                                        className={`p-1 rounded text-[10px] font-bold transition-colors ${
                                          canMoveUp
                                            ? 'hover:bg-white text-stone-800 cursor-pointer'
                                            : 'text-stone-300 cursor-not-allowed'
                                        }`}
                                        title={language === 'en' ? 'Move Up (↑)' : '上移一位 (↑)'}
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <select
                                        value={seqNumber}
                                        onChange={(e) =>
                                          handleMoveDishSequence(meal.id, Number(e.target.value))
                                        }
                                        className="text-[10px] font-extrabold bg-white text-stone-800 border border-stone-200 rounded px-1 py-0.5 cursor-pointer"
                                        title={language === 'en' ? 'Select Sequence Position' : '选择菜单序号位置'}
                                      >
                                        {Array.from(
                                          { length: Math.max(1, maxSeqForGroup - minSeqForGroup + 1) },
                                          (_, i) => minSeqForGroup + i
                                        ).map((pos) => (
                                          <option key={pos} value={pos}>
                                            #{pos}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        disabled={!canMoveDown}
                                        onClick={(e) => handleMoveDishSequence(meal.id, 'down', e)}
                                        className={`p-1 rounded text-[10px] font-bold transition-colors ${
                                          canMoveDown
                                            ? 'hover:bg-white text-stone-800 cursor-pointer'
                                            : 'text-stone-300 cursor-not-allowed'
                                        }`}
                                        title={language === 'en' ? 'Move Down (↓)' : '下移一位 (↓)'}
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canMoveDown}
                                        onClick={(e) => handleMoveDishSequence(meal.id, 'bottom', e)}
                                        className={`p-1 rounded text-[10px] font-bold transition-colors ${
                                          canMoveDown
                                            ? 'hover:bg-white text-stone-700 cursor-pointer'
                                            : 'text-stone-300 cursor-not-allowed'
                                        }`}
                                        title={language === 'en' ? 'Move to Bottom' : '置底'}
                                      >
                                        <ChevronsDown className="w-3 h-3" />
                                      </button>
                                    </div>

                                    {/* Stock Toggle & Delete Button */}
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={(e) => handleToggleStock(meal.id, e)}
                                        className={`text-[10px] font-bold px-2 py-1 rounded-lg transition-colors cursor-pointer border ${
                                          meal.isOutOfStock
                                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-700'
                                            : 'bg-stone-100 hover:bg-rose-100 text-stone-700 hover:text-rose-800 border-stone-200'
                                        }`}
                                        title={
                                          meal.isOutOfStock
                                            ? 'Click to mark In Stock'
                                            : 'Click to mark Out of Stock (automatically moves to bottom)'
                                        }
                                      >
                                        {meal.isOutOfStock ? '🟢 设为有货' : '🔴 设为缺货'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => handleDeleteDish(meal.id, e)}
                                        className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200 transition-colors cursor-pointer"
                                        title={
                                          language === 'en'
                                            ? `Delete "${meal.name}" from menu`
                                            : `从菜单中删除 "${meal.nameZh}"`
                                        }
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>

                      {/* Dish Editor & Picture Form (8 cols) */}
                      <div className="lg:col-span-7 xl:col-span-8">
                        {selectedMealForEdit ? (
                          <form onSubmit={handleSaveMeal} className="bg-white p-6 rounded-3xl border border-stone-200 space-y-5 shadow-2xs">
                            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-stone-100 pb-3">
                              <div>
                                <h4 className="font-heading font-extrabold text-base text-stone-900 flex items-center gap-2 flex-wrap">
                                  <span className="px-2.5 py-0.5 rounded-lg bg-stone-900 text-white text-xs font-black">
                                    #{selectedSequenceNum}
                                  </span>
                                  <span>Edit Dish, Sequence & Stock Control</span>
                                  {selectedMealForEdit.isOutOfStock ? (
                                    <span className="text-xs bg-rose-100 text-rose-800 font-extrabold px-2.5 py-0.5 rounded-full border border-rose-200">
                                      🔴 Out of Stock (Auto Last)
                                    </span>
                                  ) : (
                                    <span className="text-xs bg-emerald-100 text-emerald-800 font-extrabold px-2.5 py-0.5 rounded-full border border-emerald-200">
                                      🟢 In Stock
                                    </span>
                                  )}
                                </h4>
                                <p className="text-xs text-stone-500 mt-0.5">
                                  Dish ID: {selectedMealForEdit.id} · Sequence #{selectedSequenceNum} of {totalDishesCount}
                                </p>
                              </div>

                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-extrabold text-emerald-800 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">
                                  RM {selectedMealForEdit.price.toFixed(2)}
                                </span>
                                <button
                                  type="button"
                                  onClick={handleAddNewDish}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{language === 'en' ? 'Add Dish' : '新增菜品'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteDish(selectedMealForEdit.id, e)}
                                  className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white text-xs font-bold flex items-center gap-1 border border-rose-200 transition-all cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>{language === 'en' ? 'Delete Dish' : '删除此菜品'}</span>
                                </button>
                              </div>
                            </div>

                            {/* Sequence Order Rearrange Control Card */}
                            <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div>
                                <label className="text-xs font-black text-stone-900 flex items-center gap-1.5">
                                  <ArrowUpDown className="w-4 h-4 text-emerald-700" />
                                  <span>
                                    {language === 'en'
                                      ? `Menu Display Sequence: Currently #${selectedSequenceNum} of ${totalDishesCount}`
                                      : `菜单显示先后顺序：当前排在第 #${selectedSequenceNum} 位（共 ${totalDishesCount} 款）`}
                                  </span>
                                </label>
                                <p className="text-[11px] text-stone-500 mt-0.5">
                                  {selectedMealForEdit.isOutOfStock
                                    ? language === 'en'
                                      ? 'Marked Out of Stock — automatically placed in the bottom section after all In-Stock items.'
                                      : '当前为已售罄状态，系统已自动将其排在所有有货菜品之后的末尾区域。'
                                    : language === 'en'
                                    ? 'Use the buttons or dropdown to rearrange this dish position on the customer menu.'
                                    : '点击右侧按钮或下拉选择序号，即可实时调整该菜品在前台菜单的排列位置。'}
                                </p>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                <button
                                  type="button"
                                  onClick={(e) => handleMoveDishSequence(selectedMealForEdit.id, 'top', e)}
                                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-stone-800 border border-stone-200 text-xs font-bold flex items-center gap-1 cursor-pointer shadow-2xs"
                                >
                                  <ChevronsUp className="w-3.5 h-3.5" />
                                  <span>{language === 'en' ? 'Top' : '置顶'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleMoveDishSequence(selectedMealForEdit.id, 'up', e)}
                                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-stone-800 border border-stone-200 text-xs font-bold flex items-center gap-1 cursor-pointer shadow-2xs"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                  <span>{language === 'en' ? 'Up' : '上移'}</span>
                                </button>
                                <select
                                  value={selectedSequenceNum}
                                  onChange={(e) =>
                                    handleMoveDishSequence(selectedMealForEdit.id, Number(e.target.value))
                                  }
                                  className="px-2.5 py-1.5 rounded-xl bg-white text-stone-900 border border-stone-300 text-xs font-black cursor-pointer shadow-2xs"
                                >
                                  {Array.from(
                                    {
                                      length: Math.max(
                                        1,
                                        (selectedMealForEdit.isOutOfStock ? totalDishesCount : inStockCount) -
                                          (selectedMealForEdit.isOutOfStock ? inStockCount + 1 : 1) +
                                          1
                                      ),
                                    },
                                    (_, i) => (selectedMealForEdit.isOutOfStock ? inStockCount + 1 : 1) + i
                                  ).map((pos) => (
                                    <option key={pos} value={pos}>
                                      {language === 'en' ? `Position #${pos}` : `排在第 #${pos} 位`}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={(e) => handleMoveDishSequence(selectedMealForEdit.id, 'down', e)}
                                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-stone-800 border border-stone-200 text-xs font-bold flex items-center gap-1 cursor-pointer shadow-2xs"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                  <span>{language === 'en' ? 'Down' : '下移'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleMoveDishSequence(selectedMealForEdit.id, 'bottom', e)}
                                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-stone-800 border border-stone-200 text-xs font-bold flex items-center gap-1 cursor-pointer shadow-2xs"
                                >
                                  <ChevronsDown className="w-3.5 h-3.5" />
                                  <span>{language === 'en' ? 'Bottom' : '置底'}</span>
                                </button>
                              </div>
                            </div>

                            {/* Prominent Stock Control Toggle */}
                            <div className={`p-4 rounded-2xl border transition-all ${
                              selectedMealForEdit.isOutOfStock
                                ? 'bg-rose-50/70 border-rose-200'
                                : 'bg-emerald-50/70 border-emerald-200'
                            }`}>
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                  <label className="text-xs font-black text-stone-900 block flex items-center gap-1.5">
                                    <AlertCircle className={`w-4 h-4 ${selectedMealForEdit.isOutOfStock ? 'text-rose-600' : 'text-emerald-700'}`} />
                                    <span>Stock Availability / 菜品供应与售罄控制（售罄自动排至最末尾）</span>
                                  </label>
                                  <p className="text-xs text-stone-600 mt-0.5">
                                    {selectedMealForEdit.isOutOfStock
                                      ? '⚠️ Currently marked as OUT OF STOCK. Automatically moved to the end of the menu with "SOLD OUT" badge.'
                                      : '✓ Currently IN STOCK. Customers can view, select, and add this dish to cart.'}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => handleToggleStock(selectedMealForEdit.id, e, false)}
                                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                      !selectedMealForEdit.isOutOfStock
                                        ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-500/30 font-black'
                                        : 'bg-white text-stone-700 hover:bg-stone-100 border border-stone-200'
                                    }`}
                                  >
                                    <span>🟢 In Stock (正常供应)</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => handleToggleStock(selectedMealForEdit.id, e, true)}
                                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                      selectedMealForEdit.isOutOfStock
                                        ? 'bg-rose-600 text-white shadow-sm ring-2 ring-rose-500/30 font-black'
                                        : 'bg-white text-stone-700 hover:bg-stone-100 border border-stone-200'
                                    }`}
                                  >
                                    <span>🔴 Out of Stock (已售罄置底)</span>
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Image Preview & Upload / Link Editor */}
                            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-200 flex flex-col sm:flex-row items-center gap-4">
                              <div className="relative shrink-0">
                                <img
                                  src={selectedMealForEdit.image}
                                  alt="Preview"
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    e.currentTarget.src = 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80';
                                  }}
                                  className={`w-28 h-28 rounded-2xl object-cover shadow-sm border-2 border-white shrink-0 ${
                                    selectedMealForEdit.isOutOfStock ? 'grayscale-[50%]' : ''
                                  }`}
                                />
                                {selectedMealForEdit.isOutOfStock && (
                                  <span className="absolute inset-0 bg-stone-950/60 rounded-2xl flex items-center justify-center text-white text-xs font-black uppercase text-center px-1">
                                    SOLD OUT
                                  </span>
                                )}
                              </div>

                              <div className="flex-1 w-full space-y-2">
                                <div className="flex items-center justify-between">
                                  <label className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                                    <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
                                    <span>Dish Photo / 菜品图片 *</span>
                                  </label>
                                  <div className="flex items-center gap-2">
                                    {/* Hidden file input for device photo upload */}
                                    <input
                                      type="file"
                                      ref={dishImageFileInputRef}
                                      onChange={handleDishImageFileUpload}
                                      accept="image/*"
                                      className="hidden"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => dishImageFileInputRef.current?.click()}
                                      className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                                      title="Select photo from computer or phone"
                                    >
                                      <Upload className="w-3.5 h-3.5" />
                                      <span>Upload from Device (本地上传)</span>
                                    </button>
                                  </div>
                                </div>

                                <input
                                  type="url"
                                  required
                                  value={selectedMealForEdit.image}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      image: e.target.value,
                                    })
                                  }
                                  placeholder="https://images.unsplash.com/... or paste image URL"
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 bg-white"
                                />
                                <span className="text-[10px] text-stone-500 block">
                                  You can either upload directly from your device or paste any image URL.
                                </span>
                              </div>
                            </div>

                            {/* Names */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  Dish Name (English) *
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={selectedMealForEdit.name}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      name: e.target.value,
                                    })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>

                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  Dish Name (华语中文) *
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={selectedMealForEdit.nameZh}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      nameZh: e.target.value,
                                    })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                            </div>

                            {/* Subtitle / Tagline */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  Subtitle / Tagline (English)
                                </label>
                                <input
                                  type="text"
                                  value={selectedMealForEdit.subtitle || ''}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      subtitle: e.target.value,
                                    })
                                  }
                                  placeholder="e.g. High Protein · Organic Greens"
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>

                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  Subtitle / 特色副标 (华语中文)
                                </label>
                                <input
                                  type="text"
                                  value={selectedMealForEdit.subtitleZh || ''}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      subtitleZh: e.target.value,
                                    })
                                  }
                                  placeholder="例如：高蛋白 · 有机时蔬 · 慢碳糙米"
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                            </div>

                            {/* Price & Nutritional Macros */}
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">Price (RM) *</label>
                                <input
                                  type="number"
                                  step="0.1"
                                  required
                                  value={selectedMealForEdit.price}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      price: parseFloat(e.target.value) || 0,
                                    })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 font-bold"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">Calories (kcal)</label>
                                <input
                                  type="number"
                                  value={selectedMealForEdit.calories}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      calories: parseInt(e.target.value, 10) || 0,
                                    })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">Protein (g)</label>
                                <input
                                  type="number"
                                  value={selectedMealForEdit.protein}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      protein: parseInt(e.target.value, 10) || 0,
                                    })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">Carbs (g)</label>
                                <input
                                  type="number"
                                  value={selectedMealForEdit.carbs}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      carbs: parseInt(e.target.value, 10) || 0,
                                    })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                              <div className="col-span-2 sm:col-span-1">
                                <label className="text-xs font-bold text-stone-700 block mb-1">Fat (g)</label>
                                <input
                                  type="number"
                                  value={selectedMealForEdit.fat || 0}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      fat: parseInt(e.target.value, 10) || 0,
                                    })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                            </div>

                            {/* Descriptions (English & Chinese) */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  Description (English)
                                </label>
                                <textarea
                                  rows={3}
                                  value={selectedMealForEdit.description || ''}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      description: e.target.value,
                                    })
                                  }
                                  placeholder="Full English description of the dish, preparation method, and dietary highlights."
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  Description (华语中文详细介绍)
                                </label>
                                <textarea
                                  rows={3}
                                  value={selectedMealForEdit.descriptionZh || ''}
                                  onChange={(e) =>
                                    setSelectedMealForEdit({
                                      ...selectedMealForEdit,
                                      descriptionZh: e.target.value,
                                    })
                                  }
                                  placeholder="菜品中文详细介绍、烹饪特色与营养搭配理念。"
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200"
                                />
                              </div>
                            </div>

                            <div className="flex flex-col sm:flex-row items-center gap-3">
                              <button
                                type="submit"
                                className="flex-1 w-full py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all active:scale-[0.99]"
                              >
                                <Save className="w-4 h-4" />
                                <span>Save Dish, Photo & Stock Status to Live Menu</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteDish(selectedMealForEdit.id, e)}
                                className="w-full sm:w-auto px-5 py-3.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 border border-rose-200 cursor-pointer transition-all"
                              >
                                <Trash2 className="w-4 h-4" />
                                <span>{language === 'en' ? 'Delete Dish' : '删除此菜品'}</span>
                              </button>
                            </div>
                          </form>
                        ) : (
                          <div className="text-center py-16 text-stone-400">
                            Select a dish from the left to edit its photo, description and stock status.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* =========================================================
                  TAB 4: KITCHEN PREPARATION & CUSTOMER ORDER REPORT
                  ========================================================= */}
              {activeTab === 'redemptions' && (() => {
                let storedDeletedRedIds: string[] = [];
                try {
                  const rawDel = localStorage.getItem('chillhealthy_deleted_redemptions');
                  if (rawDel) storedDeletedRedIds = JSON.parse(rawDel);
                } catch {}

                const effectiveRedemptions = reconcileRedemptionsFromMembers(
                  members,
                  redemptions,
                  storedDeletedRedIds,
                  menuItems
                );

                const filteredRedemptions = effectiveRedemptions.filter((red) => {
                  // Package Subscription does NOT show in redeem meal, but shows in Customer Package Orders & Info
                  if (red.orderType === 'Package Subscription') return false;

                  const matchSearch =
                    !kitchenSearch ||
                    (red.orderNumber && red.orderNumber.toLowerCase().includes(kitchenSearch.toLowerCase())) ||
                    red.id.toLowerCase().includes(kitchenSearch.toLowerCase()) ||
                    red.memberName.toLowerCase().includes(kitchenSearch.toLowerCase()) ||
                    red.memberPhone.includes(kitchenSearch) ||
                    red.mealName.toLowerCase().includes(kitchenSearch.toLowerCase()) ||
                    red.deliveryAddress.toLowerCase().includes(kitchenSearch.toLowerCase()) ||
                    red.area.toLowerCase().includes(kitchenSearch.toLowerCase()) ||
                    (red.orderType && red.orderType.toLowerCase().includes(kitchenSearch.toLowerCase()));

                  const matchSlot =
                    kitchenSlotFilter === 'all' ||
                    (kitchenSlotFilter === 'lunch' && red.deliverySlot.toLowerCase().includes('lunch')) ||
                    (kitchenSlotFilter === 'dinner' && red.deliverySlot.toLowerCase().includes('dinner'));

                  const matchDate =
                    kitchenDateFilter === 'all' ||
                    red.deliveryDate === kitchenDateFilter;

                  const matchStatus =
                    kitchenStatusFilter === 'all' ||
                    red.status === kitchenStatusFilter;

                  const matchOrderType =
                    kitchenOrderTypeFilter === 'all' ||
                    (red.orderType || 'Meal Plan Redemption') === kitchenOrderTypeFilter;

                  return matchSearch && matchSlot && matchDate && matchStatus && matchOrderType;
                });

                const uniqueDates = Array.from(
                  new Set(
                    effectiveRedemptions
                      .filter((r) => r.orderType !== 'Package Subscription')
                      .map((r) => r.deliveryDate)
                  )
                ).sort();

                const handleExportExcel = () => {
                  try {
                    const dataToExport = filteredRedemptions.map((r, index) => ({
                      'No.': index + 1,
                      'Order Number': r.orderNumber || r.id,
                      'Order Type': r.orderType || 'Meal Plan Redemption',
                      'Delivery Date': r.deliveryDate,
                      'Delivery Slot': r.deliverySlot,
                      'Customer Name': r.memberName,
                      'Phone Number': r.memberPhone,
                      'Meal Name (EN)': r.mealName,
                      'Meal Name (ZH)': r.mealNameZh,
                      'Delivery Address': r.deliveryAddress,
                      'Area': r.area,
                      'Postal Code': r.postalCode,
                      'Dietary / Prep Notes': r.dietaryNotes || 'None',
                      'Order Status': r.status,
                      'WA Confirmation Sent': r.autoReplySent ? 'Yes (Sent)' : 'No (Pending)',
                      'Order Timestamp': r.createdAt || r.redeemedAt || '',
                    }));

                    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
                    const workbook = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(workbook, worksheet, 'Kitchen Orders');
                    const fileName = `CHILL_Kitchen_Prep_Report_${new Date().toISOString().split('T')[0]}.xlsx`;
                    XLSX.writeFile(workbook, fileName);
                    triggerToast(`✓ Exported ${filteredRedemptions.length} orders to ${fileName}`);
                  } catch (err) {
                    console.error('Excel export error:', err);
                    triggerToast('Excel export failed, generating CSV fallback.');
                    handleExportCSV();
                  }
                };

                const handleExportCSV = () => {
                  const headers = ['No,Order Number,Order Type,Date,Slot,Customer,Phone,Meal EN,Meal ZH,Address,Area,Postal Code,Notes,Status,WA Reply Sent,Timestamp'];
                  const rows = filteredRedemptions.map((r, i) =>
                    [
                      i + 1,
                      `"${r.orderNumber || r.id}"`,
                      `"${r.orderType || 'Meal Plan Redemption'}"`,
                      `"${r.deliveryDate}"`,
                      `"${r.deliverySlot}"`,
                      `"${r.memberName}"`,
                      `"${r.memberPhone}"`,
                      `"${r.mealName}"`,
                      `"${r.mealNameZh}"`,
                      `"${(r.deliveryAddress || '').replace(/"/g, '""')}"`,
                      `"${r.area || ''}"`,
                      `"${r.postalCode || ''}"`,
                      `"${(r.dietaryNotes || '').replace(/"/g, '""')}"`,
                      `"${r.status}"`,
                      `"${r.autoReplySent ? 'Yes' : 'No'}"`,
                      `"${r.createdAt || r.redeemedAt || ''}"`,
                    ].join(',')
                  );
                  const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].join('\n');
                  const encodedUri = encodeURI(csvContent);
                  const link = document.createElement('a');
                  link.setAttribute('href', encodedUri);
                  link.setAttribute('download', `CHILL_Kitchen_Prep_Report_${new Date().toISOString().split('T')[0]}.csv`);
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                  triggerToast(`✓ Exported CSV for ${filteredRedemptions.length} orders`);
                };

                const handleSaveEditedOrder = (e: React.FormEvent) => {
                  e.preventDefault();
                  if (!editingOrder) return;

                  const cleanedOrder: MealRedemption = {
                    ...editingOrder,
                    deliveryAddress: (editingOrder.deliveryAddress || '').trim(),
                    area: (editingOrder.area || '').trim(),
                    postalCode: (editingOrder.postalCode || '').trim(),
                    updatedAt: new Date().toISOString(),
                  };

                  if (onUpdateRedemptionOrder) {
                    onUpdateRedemptionOrder(cleanedOrder);
                  }

                  // Optionally persist the edited delivery address back onto the customer's profile
                  if (editOrderSaveAddrToProfile !== 'none' && onUpdateMemberAccount && cleanedOrder.deliveryAddress) {
                    const matchedMember = findMemberForRedemption(cleanedOrder);
                    if (matchedMember) {
                      const updatedMember: MemberAccount =
                        editOrderSaveAddrToProfile === 'addr1'
                          ? {
                              ...matchedMember,
                              address: cleanedOrder.deliveryAddress,
                              area: cleanedOrder.area || matchedMember.area,
                              postalCode: cleanedOrder.postalCode || matchedMember.postalCode,
                              updatedAt: new Date().toISOString(),
                            }
                          : {
                              ...matchedMember,
                              address2: cleanedOrder.deliveryAddress,
                              area2: cleanedOrder.area || matchedMember.area2 || matchedMember.area,
                              postalCode2: cleanedOrder.postalCode || matchedMember.postalCode2 || '',
                              updatedAt: new Date().toISOString(),
                            };
                      onUpdateMemberAccount(updatedMember);
                    }
                  }

                  // Keep recent Back Office booking banner in sync if editing that order
                  if (
                    adminMealLastBooked &&
                    (adminMealLastBooked.orderNo === cleanedOrder.orderNumber ||
                      adminMealLastBooked.orderNo === cleanedOrder.id)
                  ) {
                    setAdminMealLastBooked((prev) =>
                      prev
                        ? {
                            ...prev,
                            deliveryDate: cleanedOrder.deliveryDate,
                            slot: cleanedOrder.deliverySlot,
                            mealName: cleanedOrder.mealName,
                            mealNameZh: cleanedOrder.mealNameZh,
                            address: `${cleanedOrder.deliveryAddress}, ${cleanedOrder.area}${cleanedOrder.postalCode ? ` (${cleanedOrder.postalCode})` : ''}`,
                          }
                        : prev
                    );
                  }

                  triggerToast(
                    language === 'en'
                      ? `✓ Order & delivery address for ${cleanedOrder.memberName} updated & synced!`
                      : `✓ 已更新并实时同步 ${cleanedOrder.memberName} 的订单与配送地址！`
                  );
                  setEditOrderSaveAddrToProfile('none');
                  setEditingOrder(null);
                };

                const filteredRefundRecords = (refundRecords || []).filter((rec) => {
                  const q = refundSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    rec.orderId.toLowerCase().includes(q) ||
                    rec.memberName.toLowerCase().includes(q) ||
                    rec.memberPhone.includes(q) ||
                    rec.mealName.toLowerCase().includes(q) ||
                    (rec.mealNameZh && rec.mealNameZh.toLowerCase().includes(q)) ||
                    rec.deliveryDate.includes(q) ||
                    (rec.reason && rec.reason.toLowerCase().includes(q))
                  );
                });

                const totalRefundedMeals = (refundRecords || []).reduce(
                  (sum, r) => sum + (r.quantityRefunded || 1),
                  0
                );

                return (
                  <div className="space-y-4">
                    {/* Top Sub-view Navigation: Active Deliveries vs Deleted Order Refund Records */}
                    <div className="bg-white p-3 rounded-2xl border border-stone-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setRedemptionSubView('active')}
                          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                            redemptionSubView === 'active'
                              ? 'bg-emerald-700 text-white shadow-xs'
                              : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                          }`}
                        >
                          <Utensils className="w-3.5 h-3.5" />
                          <span>{language === 'en' ? 'Active Delivery Orders' : '当前生效配送订单'}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              redemptionSubView === 'active'
                                ? 'bg-emerald-800 text-white'
                                : 'bg-stone-200 text-stone-700'
                            }`}
                          >
                            {redemptions.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRedemptionSubView('refunds')}
                          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                            redemptionSubView === 'refunds'
                              ? 'bg-emerald-700 text-white shadow-xs'
                              : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                          }`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{language === 'en' ? 'Deleted Orders & Refund Audit' : '删单还餐存证与退款记录'}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              redemptionSubView === 'refunds'
                                ? 'bg-emerald-800 text-white'
                                : 'bg-stone-200 text-stone-700'
                            }`}
                          >
                            {refundRecords.length}
                          </span>
                        </button>
                      </div>

                      {redemptionSubView === 'refunds' ? (
                        <button
                          type="button"
                          onClick={handleExportRefundAuditReport}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-xs shrink-0"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>{language === 'en' ? 'Export Refund Log (.xlsx)' : '导出删单退还存证 (.xlsx)'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-stone-500 hidden sm:inline">
                          {language === 'en'
                            ? 'Deleting an order automatically refunds meal balance to customer with audit record.'
                            : '删单将自动把餐券加回顾客套餐账户，并生成留底存证记录。'}
                        </span>
                      )}
                    </div>

                    {redemptionSubView === 'active' ? (
                      <>
                        {/* BACK OFFICE CONCIERGE: ORDER MEAL FOR CUSTOMER (Bypasses Customer 5:00 PM Cutoff for Tomorrow) */}
                        {(() => {
                          const cutoffNow = getMalaysiaTimeCutoffInfo();
                          const selectedAdminMember =
                            members.find((m) => m.id === adminMealMemberId || m.phone === adminMealMemberId) ||
                            members.find((m) => m.activePackage && m.activePackage.remainingMeals > 0) ||
                            members[0] ||
                            null;
                          const tomorrowWorkday = getNextValidWorkdayStr(1, siteSettings.disabledDeliveryDates || [], false);
                          const afterTomorrowWorkday = getNextValidWorkdayStr(2, siteSettings.disabledDeliveryDates || [], false);

                          return (
                            <div className="bg-gradient-to-br from-emerald-50 via-white to-amber-50/40 border-2 border-emerald-600/80 rounded-3xl p-4 sm:p-5 shadow-sm space-y-4">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-700 text-white text-[11px] font-black uppercase tracking-wider">
                                      {language === 'en' ? 'Back Office Concierge Override' : '后台专属代客点餐通道'}
                                    </span>
                                    <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-[11px] font-extrabold">
                                      {language === 'en'
                                        ? `Customer 5:00 PM Cutoff Active (${cutoffNow.formattedTime} MYT)`
                                        : `客户下午 5:00 截单已生效 (${cutoffNow.formattedTime})`}
                                    </span>
                                  </div>
                                  <h4 className="font-heading font-black text-base sm:text-lg text-stone-900">
                                    {language === 'en'
                                      ? '🍱 Order Meal for Customer (Back Office — Allowed After 5:00 PM for Tomorrow)'
                                      : '🍱 后台代客点餐 / 兑换餐点（客户下午5点后无法自订明日餐，仅限后台代订）'}
                                  </h4>
                                  <p className="text-xs text-stone-600">
                                    {language === 'en'
                                      ? 'After 5:00 PM today, customers are blocked from redeeming meals for tomorrow and are instructed to WhatsApp us. Use this panel to place tomorrow’s meal order on behalf of any customer.'
                                      : '每日下午 5:00 后客户日历已自动关闭明日订餐（客户仅能订后天起餐点或 WhatsApp 联系我们）。管理员可在此直接为客户代订明日或任意工作日的餐点，系统将自动扣减客户餐券并实时同步！'}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setIsAdminMealOrderExpanded((prev) => !prev)}
                                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shrink-0 cursor-pointer shadow-xs"
                                >
                                  {isAdminMealOrderExpanded
                                    ? language === 'en'
                                      ? 'Hide Order Form'
                                      : '收起代订表单'
                                    : language === 'en'
                                    ? '+ Order Meal for Customer'
                                    : '+ 展开后台代客点餐'}
                                </button>
                              </div>

                              {isAdminMealOrderExpanded && (
                                <div className="pt-3 border-t border-emerald-200/80 space-y-4">
                                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                    {/* Left Column: Customer Selection, Dish, Slot, Quantity, Address */}
                                    <div className="space-y-3">
                                      {/* 1. Select Customer Account */}
                                      <div>
                                        <label className="text-xs font-extrabold text-stone-800 block mb-1">
                                          1. {language === 'en' ? 'Select Customer Account *' : '选择客户会员账户 *'}
                                        </label>
                                        <select
                                          value={selectedAdminMember?.id || ''}
                                          onChange={(e) => {
                                            const found = members.find((m) => m.id === e.target.value);
                                            setAdminMealMemberId(e.target.value);
                                            if (found) {
                                              setAdminMealNotes(found.dietaryPreferences || '');
                                              setAdminMealAddrSlot(1);
                                            }
                                          }}
                                          className="w-full text-xs px-3 py-2.5 rounded-xl border border-stone-300 bg-white font-bold text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                        >
                                          {members.map((m) => (
                                            <option key={m.id} value={m.id}>
                                              {m.name} ({m.phone}) — {m.activePackage ? `${m.activePackage.remainingMeals}/${m.activePackage.totalMeals} meals left (${m.activePackage.planName})` : 'No Active Package'}
                                            </option>
                                          ))}
                                        </select>
                                      </div>

                                      {/* 2. Select Dish */}
                                      <div>
                                        <label className="text-xs font-extrabold text-stone-800 block mb-1">
                                          2. {language === 'en' ? 'Select Meal Dish *' : '选择预订餐品 *'}
                                        </label>
                                        <select
                                          value={adminMealDishId || menuItems[0]?.id || ''}
                                          onChange={(e) => setAdminMealDishId(e.target.value)}
                                          className="w-full text-xs px-3 py-2.5 rounded-xl border border-stone-300 bg-white font-bold text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                        >
                                          {menuItems.map((dish) => (
                                            <option key={dish.id} value={dish.id}>
                                              {dish.name} / {dish.nameZh} ({dish.calories} kcal · {dish.protein}g protein)
                                            </option>
                                          ))}
                                        </select>
                                      </div>

                                      {/* 3. Delivery Slot & Meal Quantity */}
                                      <div className="grid grid-cols-2 gap-2.5">
                                        <div>
                                          <label className="text-xs font-extrabold text-stone-800 block mb-1">
                                            3. {language === 'en' ? 'Delivery Slot *' : '送餐时段 *'}
                                          </label>
                                          <select
                                            value={adminMealSlot}
                                            onChange={(e) =>
                                              setAdminMealSlot(
                                                e.target.value as 'Lunch (10:00 AM – 2:00 PM)' | 'Dinner (3:00 PM – 7:00 PM)'
                                              )
                                            }
                                            className="w-full text-xs px-3 py-2.5 rounded-xl border border-stone-300 bg-white font-bold text-stone-900"
                                          >
                                            <option value="Lunch (10:00 AM – 2:00 PM)">🍱 Lunch (10:00 AM – 2:00 PM)</option>
                                            <option value="Dinner (3:00 PM – 7:00 PM)">🍲 Dinner (3:00 PM – 7:00 PM)</option>
                                          </select>
                                        </div>

                                        <div>
                                          <label className="text-xs font-extrabold text-stone-800 block mb-1">
                                            4. {language === 'en' ? 'Quantity (Meals) *' : '份数 (扣减餐数) *'}
                                          </label>
                                          <select
                                            value={adminMealQty}
                                            onChange={(e) => setAdminMealQty(Number(e.target.value) || 1)}
                                            className="w-full text-xs px-3 py-2.5 rounded-xl border border-stone-300 bg-white font-bold text-stone-900"
                                          >
                                            {[1, 2, 3, 4, 5].map((q) => (
                                              <option key={q} value={q}>
                                                {q} {language === 'en' ? (q === 1 ? 'Meal' : 'Meals') : '份'}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      </div>

                                      {/* 5. Delivery Address Selector (Address 1 vs Address 2) */}
                                      {selectedAdminMember && (
                                        <div>
                                          <label className="text-xs font-extrabold text-stone-800 block mb-1">
                                            5. {language === 'en' ? 'Customer Delivery Address *' : '客户送餐地址 *'}
                                          </label>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            <button
                                              type="button"
                                              onClick={() => setAdminMealAddrSlot(1)}
                                              className={`p-2.5 rounded-xl border text-left text-[11px] transition-all cursor-pointer ${
                                                adminMealAddrSlot === 1
                                                  ? 'bg-emerald-700 text-white border-emerald-700 font-bold'
                                                  : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-400'
                                              }`}
                                            >
                                              <span className="block font-extrabold">Address 1 (Primary)</span>
                                              <span className="block truncate opacity-90">
                                                {selectedAdminMember.address}, {selectedAdminMember.area}
                                              </span>
                                            </button>

                                            {selectedAdminMember.address2 && (
                                              <button
                                                type="button"
                                                onClick={() => setAdminMealAddrSlot(2)}
                                                className={`p-2.5 rounded-xl border text-left text-[11px] transition-all cursor-pointer ${
                                                  adminMealAddrSlot === 2
                                                    ? 'bg-emerald-700 text-white border-emerald-700 font-bold'
                                                    : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-400'
                                                }`}
                                              >
                                                <span className="block font-extrabold">Address 2 (Secondary)</span>
                                                <span className="block truncate opacity-90">
                                                  {selectedAdminMember.address2}, {selectedAdminMember.area2 || selectedAdminMember.area}
                                                </span>
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* 6. Dietary Notes */}
                                      <div>
                                        <label className="text-xs font-extrabold text-stone-800 block mb-1">
                                          6. {language === 'en' ? 'Dietary Notes / Admin Remarks' : '忌口备注 / 后台代订备注'}
                                        </label>
                                        <input
                                          type="text"
                                          value={adminMealNotes}
                                          onChange={(e) => setAdminMealNotes(e.target.value)}
                                          placeholder={
                                            language === 'en'
                                              ? 'Optional dietary notes (e.g. No spicy, less salt, ordered via WhatsApp after 5PM)'
                                              : '选填忌口或代订备注（例如：少盐、客户5点后通过 WhatsApp 联系后台代订）'
                                          }
                                          className="w-full text-xs px-3 py-2 rounded-xl border border-stone-300 bg-white"
                                        />
                                      </div>
                                    </div>

                                    {/* Right Column: Back Office Delivery Date Calendar (No 5PM Cutoff, Tomorrow Open!) */}
                                    <div className="space-y-3">
                                      <div>
                                        <div className="flex items-center justify-between mb-1">
                                          <label className="text-xs font-extrabold text-stone-800">
                                            {language === 'en'
                                              ? 'Delivery Date (Back Office Override — Tomorrow Open After 5PM) *'
                                              : '送餐日期 (后台特权 — 下午5点后仍可代订明日餐点) *'}
                                          </label>
                                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                                            {language === 'en' ? 'Admin 5PM Bypass' : '不受5点截单限制'}
                                          </span>
                                        </div>

                                        {/* Quick Date Buttons for Tomorrow & Next Workdays */}
                                        <div className="flex flex-wrap gap-1.5 mb-2">
                                          <button
                                            type="button"
                                            onClick={() => setAdminMealDate(tomorrowWorkday)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                                              adminMealDate === tomorrowWorkday
                                                ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                                : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-50'
                                            }`}
                                          >
                                            ⚡ {language === 'en' ? `Next Workday / Tomorrow (${tomorrowWorkday})` : `下一工作日 / 明日 (${tomorrowWorkday})`}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setAdminMealDate(afterTomorrowWorkday)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                              adminMealDate === afterTomorrowWorkday
                                                ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                                : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-50'
                                            }`}
                                          >
                                            {language === 'en' ? `After Tomorrow (${afterTomorrowWorkday})` : `后天工作日 (${afterTomorrowWorkday})`}
                                          </button>
                                        </div>

                                        <RedemptionCalendarPicker
                                          value={adminMealDate}
                                          onChange={(dStr) => {
                                            if (!isWeekendDateStr(dStr)) {
                                              setAdminMealDate(dStr);
                                            }
                                          }}
                                          language={language}
                                          minDate={cutoffNow.todayStr}
                                          disabledDates={siteSettings.disabledDeliveryDates || []}
                                          defaultExpanded={false}
                                          compact={true}
                                          enforce5pmCutoff={false}
                                        />
                                      </div>

                                      {/* Submit Button */}
                                      <button
                                        type="button"
                                        onClick={handleAdminSubmitMealOrderForCustomer}
                                        className="w-full py-3.5 px-4 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs sm:text-sm shadow-md transition-all cursor-pointer flex items-center justify-center gap-2"
                                      >
                                        <CheckCircle className="w-4 h-4" />
                                        <span>
                                          {language === 'en'
                                            ? `Confirm & Order Meal for ${selectedAdminMember?.name || 'Customer'} (${adminMealDate})`
                                            : `确认代客下单：为 ${selectedAdminMember?.name || '客户'} 预订 (${adminMealDate})`}
                                        </span>
                                      </button>

                                      {/* Instant Confirmation & WhatsApp Reply Box after Back Office places order */}
                                      {adminMealLastBooked && (
                                        <div className="p-3.5 rounded-2xl bg-emerald-900 text-white space-y-2 shadow-sm">
                                          <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-black text-emerald-300">
                                              ✓ {language === 'en' ? 'Back Office Meal Order Confirmed!' : '后台代客订餐已成功同步！'}
                                            </span>
                                            <span className="font-mono text-xs font-extrabold bg-emerald-800 px-2 py-0.5 rounded border border-emerald-600">
                                              #{adminMealLastBooked.orderNo}
                                            </span>
                                          </div>
                                          <p className="text-[11px] text-emerald-100 leading-snug">
                                            <strong>{adminMealLastBooked.memberName}</strong> ({adminMealLastBooked.memberPhone}) ·{' '}
                                            <strong>{adminMealLastBooked.qty}x {adminMealLastBooked.mealName}</strong> on{' '}
                                            <strong>{adminMealLastBooked.deliveryDate}</strong> ({adminMealLastBooked.slot}). Remaining balance:{' '}
                                            <strong>{adminMealLastBooked.remainingAfter} meals</strong>.
                                          </p>
                                          <p className="text-[11px] text-emerald-200 flex items-center gap-1.5">
                                            <MapPin className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                                            <span className="truncate">{adminMealLastBooked.address}</span>
                                          </p>
                                          <div className="flex flex-col sm:flex-row gap-2">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const placedOrder = effectiveRedemptions.find(
                                                  (r) =>
                                                    r.orderNumber === adminMealLastBooked.orderNo ||
                                                    r.id === adminMealLastBooked.orderNo
                                                );
                                                if (placedOrder) {
                                                  openEditOrderModal(placedOrder);
                                                } else {
                                                  triggerToast(
                                                    language === 'en'
                                                      ? 'Scroll down to Kitchen Orders list to edit this order.'
                                                      : '请在下方厨房订单列表中修改此订单地址。'
                                                  );
                                                }
                                              }}
                                              className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-emerald-500/40 font-bold text-xs transition-all cursor-pointer shrink-0"
                                            >
                                              <MapPin className="w-3.5 h-3.5 text-emerald-300" />
                                              <span>
                                                {language === 'en' ? 'Change Delivery Address' : '修改送餐地址'}
                                              </span>
                                            </button>
                                            <a
                                              href={buildWhatsAppUrl(
                                                adminMealLastBooked.memberPhone,
                                                `Hi ${adminMealLastBooked.memberName}, our Back Office has placed your meal order for ${adminMealLastBooked.deliveryDate}!\n\nOrder No: #${adminMealLastBooked.orderNo}\nMeal: ${adminMealLastBooked.qty}x ${adminMealLastBooked.mealName} (${adminMealLastBooked.mealNameZh})\nDelivery Slot: ${adminMealLastBooked.slot}\nAddress: ${adminMealLastBooked.address}\nRemaining Balance: ${adminMealLastBooked.remainingAfter} meals\n\nYour delivery log has been updated in real time!`
                                              )}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-flex items-center justify-center gap-1.5 flex-1 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-black text-xs transition-all cursor-pointer"
                                            >
                                              <MessageCircle className="w-3.5 h-3.5" />
                                              <span>
                                                {language === 'en'
                                                  ? 'Send WhatsApp Confirmation to Customer'
                                                  : '一键发送 WhatsApp 订餐确认给客户'}
                                              </span>
                                            </a>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Daily 5:00 PM Member Order Status Excel Report Card */}
                        <div className="bg-emerald-950 text-white p-5 rounded-3xl border border-emerald-800 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1.5 max-w-xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-black text-[11px] border border-emerald-500/30">
                            Daily 5:00 PM Cutoff
                          </span>
                          <span className="text-xs text-stone-300 flex items-center gap-1 font-mono">
                            <Clock className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Cutoff: 17:00 (5:00 PM MYT)</span>
                          </span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            getMalaysiaTimeCutoffInfo().isAfter5PM
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}>
                            {getMalaysiaTimeCutoffInfo().isAfter5PM ? '🟢 Cutoff Reached (Post-5PM)' : '⏰ Open Until 5:00 PM'}
                          </span>
                        </div>
                        <h4 className="font-heading font-black text-base sm:text-lg text-white">
                          {language === 'en'
                            ? 'Daily 5:00 PM Member Order Status Excel Report'
                            : '每日下午 5:00 会员订餐状态汇总报表 (.xlsx)'}
                        </h4>
                        <p className="text-xs text-emerald-200/80 leading-relaxed">
                          {language === 'en'
                            ? 'Generate detailed member orders, kitchen prep portion counts, and Klang Valley delivery routes everyday after 5:00 PM.'
                            : '每天下午5点截单后，一键生成会员订餐状态明细、后厨备餐份数统计以及配送路线汇总Excel报表。'}
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                        <div className="flex items-center gap-2 bg-stone-900/90 border border-emerald-700/60 rounded-xl px-3 py-2">
                          <Calendar className="w-4 h-4 text-emerald-400 shrink-0" />
                          <input
                            type="date"
                            value={dailyReportDate}
                            onChange={(e) => setDailyReportDate(e.target.value)}
                            className="bg-transparent text-white text-xs font-bold focus:outline-none cursor-pointer"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => handleExportDaily5pmReport(dailyReportDate)}
                          className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
                          title="Generate official 5PM Cutoff Excel Sheet"
                        >
                          <FileSpreadsheet className="w-4 h-4 text-stone-950 shrink-0" />
                          <span>{language === 'en' ? 'Export 5PM Report (.xlsx)' : '导出每日5点报表 (.xlsx)'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setThermalStickerDateFilter(dailyReportDate);
                            setThermalStickerSelectedIds([]);
                            setIsThermalStickerModalOpen(true);
                          }}
                          className="px-3.5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-emerald-300 border border-emerald-500/40 font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer active:scale-95"
                          title="Print A6 thermal stickers for this 5PM cutoff date sorted by customer name"
                        >
                          <Printer className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>{language === 'en' ? 'Print 5PM Stickers (A6)' : '打印5点贴纸 (A6)'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Admin Emergency / Advance Delivery Date Blackout Control */}
                    <div className="bg-amber-950/5 border border-amber-300/60 bg-amber-50/50 p-4 rounded-2xl shadow-2xs space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CalendarOff className="w-4 h-4 text-amber-700 shrink-0" />
                          <h5 className="font-heading font-extrabold text-sm text-stone-900">
                            {language === 'en'
                              ? 'Turn Off Delivery Dates (Advance / Same Day Suspension)'
                              : '关闭停送送餐日期 (提前/当天停送管理)'}
                          </h5>
                        </div>
                        <span className="text-[11px] text-amber-800 font-bold bg-amber-100/90 px-2.5 py-0.5 rounded-full border border-amber-300">
                          {siteSettings.disabledDeliveryDates && siteSettings.disabledDeliveryDates.length > 0
                            ? `${siteSettings.disabledDeliveryDates.length} ${language === 'en' ? 'Dates Suspended' : '个日期已设为停送'}`
                            : language === 'en' ? 'All Delivery Days Active' : '所有工作日正常配送'}
                        </span>
                      </div>

                      <p className="text-xs text-stone-600">
                        {language === 'en'
                          ? 'Turn off any delivery date in advance or same day due to unforeseen circumstances or kitchen maintenance. Customers cannot select disabled dates. If meals need cancellation, deleting them below automatically refunds customer package quota.'
                          : '管理员可因突发情况或厨房休整，随时关闭提前或当天送餐日期。被关闭日期会员无法预订。若需取消已订餐品，点击订单下方“删单还餐”将自动把配额加回会员账户。'}
                      </p>

                      {/* Expiry Extension Guarantee Rule Notice */}
                      <div className="bg-emerald-900/10 border border-emerald-600/30 p-2.5 rounded-xl flex items-start gap-2 text-[11px] text-emerald-950">
                        <Sparkles className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold block">
                            {language === 'en'
                              ? 'Automatic Package Expiry Extension Active'
                              : '会员套餐有效期自动顺延机制已生效'}
                          </span>
                          <span className="text-emerald-900 text-[10px]">
                            {language === 'en'
                              ? 'Package validity is calculated strictly on Monday to Friday. If any weekday is suspended due to public holidays or kitchen off-days, each active customer package automatically extends by +1 extra workday so customers never lose ordering days.'
                              : '套餐有效期按周一至周五计算。若后台将工作日设为公共假期或厨房休业停送，系统将自动为所有生效中的客户套餐顺延 +1 天额外工作日，确保客户订餐权益不受损。'}
                          </span>
                        </div>
                      </div>

                      {/* Quick Upcoming Days Toggle */}
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[11px] font-bold text-stone-700 block">
                          {language === 'en' ? 'Quick Toggle Upcoming Days (Click to Turn Off / Re-enable):' : '快速切换未来日期 (点击停送/恢复)：'}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {Array.from({ length: 7 }, (_, i) => {
                            const d = new Date();
                            d.setHours(12, 0, 0, 0);
                            d.setDate(d.getDate() + i);
                            const dateStr = formatLocalYMD(d);
                            const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                            const isOff = isWeekend || siteSettings.disabledDeliveryDates?.includes(dateStr);
                            const label = d.toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN', {
                              weekday: 'short',
                              month: 'numeric',
                              day: 'numeric',
                            });

                            return (
                              <button
                                key={dateStr}
                                type="button"
                                disabled={isWeekend}
                                onClick={() => {
                                  if (isWeekend) return;
                                  if (onToggleDisabledDeliveryDate) {
                                    onToggleDisabledDeliveryDate(dateStr);
                                    triggerToast(
                                      isOff
                                        ? `✓ Restored delivery for ${dateStr}`
                                        : `⚠️ Disabled delivery for ${dateStr} (Customers cannot order)`
                                    );
                                  }
                                }}
                                title={
                                  isWeekend
                                    ? language === 'en'
                                      ? 'Saturday & Sunday are permanently turned OFF'
                                      : '周六与周日固定关闭停送 (OFF)'
                                    : undefined
                                }
                                className={`px-2.5 py-1 text-xs font-bold rounded-xl border transition-all flex items-center gap-1.5 ${
                                  isWeekend
                                    ? 'bg-red-100 text-red-700 border-red-300 cursor-not-allowed opacity-85'
                                    : isOff
                                    ? 'bg-red-600 text-white border-red-700 shadow-2xs cursor-pointer'
                                    : 'bg-white text-stone-700 border-stone-300 hover:border-amber-400 hover:bg-amber-50/50 cursor-pointer'
                                }`}
                              >
                                {isOff ? (
                                  <CalendarOff className={`w-3 h-3 ${isWeekend ? 'text-red-600' : 'text-white'}`} />
                                ) : (
                                  <Calendar className="w-3 h-3 text-emerald-600" />
                                )}
                                <span className={isWeekend ? 'line-through' : ''}>{label}</span>
                                {isWeekend ? (
                                  <span className="text-[10px] bg-red-600 text-white px-1.5 py-0.2 rounded font-black">
                                    SAT/SUN OFF
                                  </span>
                                ) : (
                                  isOff && <span className="text-[10px] bg-red-800/80 px-1.5 py-0.2 rounded font-black">OFF</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Custom Date Input for any future date */}
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-200/60">
                        <span className="text-xs font-bold text-stone-700">
                          {language === 'en' ? 'Specific Date Suspension:' : '指定具体停送日期：'}
                        </span>
                        <input
                          type="date"
                          value={customTurnOffDate}
                          onChange={(e) => setCustomTurnOffDate(e.target.value)}
                          className="text-xs px-2.5 py-1.5 bg-white rounded-xl border border-stone-300 focus:outline-none focus:ring-1 focus:ring-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!customTurnOffDate) return;
                            if (onToggleDisabledDeliveryDate) {
                              onToggleDisabledDeliveryDate(customTurnOffDate);
                              const isNowOff = !siteSettings.disabledDeliveryDates?.includes(customTurnOffDate);
                              triggerToast(
                                isNowOff
                                  ? `⚠️ Turned OFF delivery for ${customTurnOffDate}`
                                  : `✓ Re-enabled delivery for ${customTurnOffDate}`
                              );
                            }
                          }}
                          className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all cursor-pointer border ${
                            siteSettings.disabledDeliveryDates?.includes(customTurnOffDate)
                              ? 'bg-stone-700 hover:bg-stone-800 text-white border-stone-700'
                              : 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600'
                          }`}
                        >
                          {siteSettings.disabledDeliveryDates?.includes(customTurnOffDate)
                            ? (language === 'en' ? 'Re-enable Date' : '恢复该日期送餐')
                            : (language === 'en' ? 'Turn Off Date' : '设为停送日期')}
                        </button>
                      </div>

                      {/* Malaysia Bank Public Holidays (BNM Weekday Off Synchronization - 3 Months Ahead) */}
                      <div className="pt-3 border-t border-amber-200/80 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-gradient-to-r from-amber-500/10 via-emerald-500/10 to-transparent p-3 rounded-xl border border-amber-300/80">
                          <div className="flex items-center gap-2">
                            <span className="text-xl">🇲🇾</span>
                            <div>
                              <div className="flex items-center gap-2">
                                <h6 className="text-xs font-black text-stone-900 tracking-wide flex items-center gap-1.5">
                                  <Landmark className="w-3.5 h-3.5 text-amber-700" />
                                  <span>
                                    {language === 'en'
                                      ? 'Malaysia Bank Public Holidays (Next 3 Months Synchronization)'
                                      : '马来西亚银行法定公假 (未来3个月工作日自动停送同步)'}
                                  </span>
                                </h6>
                              </div>
                              <p className="text-[11px] text-stone-600 mt-0.5">
                                {language === 'en'
                                  ? 'Synchronizes all gazetted Malaysian bank public holidays falling on weekdays (Mon–Fri) or replacement Mondays. Automatically turns off delivery up to 3 months ahead.'
                                  : '同步所有落在工作日（周一至周五）或周一法定补假的马来西亚银行公假。未来3个月内的公假均设为停送，会员套餐自动顺延。'}
                              </p>
                            </div>
                          </div>

                          {/* Quick Sync Action Button */}
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (onSyncMalaysiaBankHolidays) {
                                  const res = onSyncMalaysiaBankHolidays(3);
                                  triggerToast(
                                    language === 'en'
                                      ? `🇲🇾 Synced! ${res?.newlyAddedDates?.length || 0} new bank holiday dates turned OFF (${res?.weekdayHolidays?.length || 0} total in next 3 months).`
                                      : `🇲🇾 同步成功！新增 ${res?.newlyAddedDates?.length || 0} 个公假停送日（未来3个月共 ${res?.weekdayHolidays?.length || 0} 个平日公假）。`
                                  );
                                } else {
                                  const res = synchronizeMalaysiaWeekdayBankHolidays(
                                    siteSettings.disabledDeliveryDates || [],
                                    new Date(),
                                    3
                                  );
                                  onUpdateSiteSettings({
                                    ...siteSettings,
                                    disabledDeliveryDates: res.updatedDisabledDates,
                                    lastBankHolidaySyncDate: new Date().toISOString().split('T')[0],
                                  });
                                  triggerToast(
                                    language === 'en'
                                      ? `🇲🇾 Synced! ${res.newlyAddedDates.length} new bank holiday dates turned OFF.`
                                      : `🇲🇾 同步完成！新增 ${res.newlyAddedDates.length} 个停送公假。`
                                  );
                                }
                              }}
                              className="px-3 py-1.5 text-xs font-black rounded-xl bg-amber-600 hover:bg-amber-700 text-white shadow-xs flex items-center gap-1.5 transition-all cursor-pointer hover:scale-[1.02] active:scale-95"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>{language === 'en' ? 'Sync Bank Holidays (Next 3 Months)' : '一键同步公假 (未来3个月)'}</span>
                            </button>
                          </div>
                        </div>

                        {/* Setting Toggle & Info Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <label className="flex items-center gap-2 text-xs font-semibold text-stone-700 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={siteSettings.autoSyncMalaysiaBankHolidays !== false}
                              onChange={(e) => {
                                onUpdateSiteSettings({
                                  ...siteSettings,
                                  autoSyncMalaysiaBankHolidays: e.target.checked,
                                });
                                triggerToast(
                                  e.target.checked
                                    ? '✓ Auto-sync Malaysia weekday bank holidays enabled'
                                    : '⚠️ Auto-sync Malaysia bank holidays disabled'
                                );
                              }}
                              className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4 cursor-pointer"
                            />
                            <span>
                              {language === 'en'
                                ? 'Auto-sync Malaysia weekday bank holidays on app start'
                                : '系统启动时自动同步未来3个月的平日银行公假'}
                            </span>
                          </label>

                          {siteSettings.lastBankHolidaySyncDate && (
                            <span className="text-[10px] text-stone-500 font-mono">
                              {language === 'en' ? 'Last synced:' : '上次同步:'} {siteSettings.lastBankHolidaySyncDate}
                            </span>
                          )}
                        </div>

                        {/* Upcoming 3 Months Malaysia Bank Holidays List */}
                        {(() => {
                          const upcomingHolidays = getUpcomingMalaysiaBankHolidays(new Date(), 3);
                          const weekdayHols = upcomingHolidays.filter((h) => h.isWeekday);
                          const offCount = weekdayHols.filter((h) =>
                            siteSettings.disabledDeliveryDates?.includes(h.date)
                          ).length;

                          return (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-[11px] text-stone-600 px-1 font-bold">
                                <span>
                                  {language === 'en'
                                    ? `Bank Holidays in Next 3 Months (${weekdayHols.length} weekday dates, ${offCount} turned OFF):`
                                    : `未来3个月公假清单 (${weekdayHols.length}个工作日，${offCount}个已停送)：`}
                                </span>
                                <span className="text-[10px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300">
                                  {offCount === weekdayHols.length
                                    ? (language === 'en' ? '✓ All Weekday Holidays Off' : '✓ 所有平日公假已停送')
                                    : `${offCount}/${weekdayHols.length} ${language === 'en' ? 'Turned Off' : '已停送'}`}
                                </span>
                              </div>

                              {upcomingHolidays.length === 0 ? (
                                <p className="text-xs text-stone-500 italic p-3 bg-white rounded-xl border border-stone-200">
                                  {language === 'en'
                                    ? 'No Malaysian public holidays scheduled in the next 3 months.'
                                    : '未来3个月内无马来西亚法定银行公假。'}
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                  {upcomingHolidays.map((hol) => {
                                    const isOff = siteSettings.disabledDeliveryDates?.includes(hol.date);
                                    const isWeekday = hol.isWeekday;

                                    return (
                                      <div
                                        key={hol.date}
                                        className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 ${
                                          isOff
                                            ? 'bg-red-50/90 border-red-300 text-stone-900 shadow-2xs'
                                            : isWeekday
                                            ? 'bg-white border-amber-300 hover:border-amber-400'
                                            : 'bg-stone-50/80 border-stone-200 text-stone-500'
                                        }`}
                                      >
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-mono text-xs font-black text-stone-900">
                                              {hol.date}
                                            </span>
                                            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-stone-200/80 text-stone-700">
                                              {hol.dayOfWeekName}
                                            </span>
                                            {hol.isReplacement ? (
                                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 border border-purple-200">
                                                {language === 'en' ? 'Replacement Mon' : '补假(周一)'}
                                              </span>
                                            ) : isWeekday ? (
                                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-200">
                                                {language === 'en' ? 'Weekday Holiday' : '平日公假'}
                                              </span>
                                            ) : (
                                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-stone-100 text-stone-600">
                                                {language === 'en' ? 'Weekend' : '周末'}
                                              </span>
                                            )}
                                          </div>
                                          <div className="mt-1">
                                            <span className="text-xs font-bold text-stone-900 block truncate">
                                              {language === 'en' ? hol.nameEn : hol.nameZh}
                                            </span>
                                            <span className="text-[10px] text-stone-500 block truncate">
                                              {language === 'en' ? hol.nameZh : hol.nameEn}
                                            </span>
                                          </div>
                                        </div>

                                        {/* Status & Toggle button */}
                                        <div className="shrink-0 flex flex-col items-end gap-1">
                                          {isOff ? (
                                            <span className="text-[10px] font-black bg-red-600 text-white px-2 py-0.5 rounded-md shadow-2xs">
                                              OFF (停送)
                                            </span>
                                          ) : (
                                            <span className="text-[10px] font-bold bg-stone-100 text-stone-600 px-2 py-0.5 rounded-md">
                                              {isWeekday ? (language === 'en' ? 'Active' : '正常送餐') : (language === 'en' ? 'Weekend' : '周末休')}
                                            </span>
                                          )}

                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (onToggleDisabledDeliveryDate) {
                                                onToggleDisabledDeliveryDate(hol.date);
                                                triggerToast(
                                                  isOff
                                                    ? `✓ Re-enabled delivery for ${hol.date} (${hol.nameEn})`
                                                    : `⚠️ Turned OFF delivery for ${hol.date} (${hol.nameEn})`
                                                );
                                              }
                                            }}
                                            className={`text-[11px] font-bold px-2 py-1 rounded-lg border transition-all cursor-pointer ${
                                              isOff
                                                ? 'bg-white hover:bg-stone-100 text-stone-700 border-stone-300'
                                                : 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600'
                                            }`}
                                          >
                                            {isOff
                                              ? (language === 'en' ? 'Re-enable' : '恢复配送')
                                              : (language === 'en' ? 'Turn OFF' : '设为停送')}
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Header & Export Controls */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-stone-200 shadow-2xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-heading font-extrabold text-base text-stone-900">
                            {language === 'en' ? 'Kitchen Preparation & Customer Orders' : '后厨餐备与顾客订单调度'}
                          </h4>
                          <span className="text-xs bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                            {filteredRedemptions.length} {language === 'en' ? 'Orders' : '笔订单'}
                          </span>
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5">
                          {language === 'en'
                            ? 'Edit delivery location, date, or meal selection, and export preparation sheets for kitchen staff.'
                            : '可修改订单送餐地址、配送日期与餐品选择，并一键生成后厨备餐Excel报表。'}
                        </p>
                      </div>

                      {/* Export Buttons */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleExportExcel}
                          className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                          title="Generate Excel (.xlsx) form with all order details"
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                          <span>{language === 'en' ? 'Export Orders (.xlsx)' : '导出订单Excel (.xlsx)'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleExportCSV}
                          className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-stone-200"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>CSV</span>
                        </button>

                        {/* Thermal Sticker A6 PDF / 6-inch Print Report Button */}
                        <button
                          type="button"
                          onClick={() => {
                            setThermalStickerDateFilter(kitchenDateFilter !== 'all' ? kitchenDateFilter : 'all');
                            setThermalStickerSelectedIds(selectedRedemptionIds);
                            setIsThermalStickerModalOpen(true);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 hover:from-emerald-500 hover:to-teal-600 text-white font-extrabold text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer border border-emerald-500/50 active:scale-95"
                          title="Generate A6 / 6-inch thermal stickers sorted by customer name for kitchen bento labeling"
                        >
                          <Printer className="w-4 h-4 text-emerald-200" />
                          <span>
                            {language === 'en'
                              ? 'Thermal Sticker A6 PDF (6" Roll)'
                              : '🖨️ 热敏贴纸 A6 PDF (6寸卷纸)'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Filter & Search Toolbar */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-white p-3 rounded-2xl border border-stone-200">
                      {/* Search */}
                      <div className="relative">
                        <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder={language === 'en' ? 'Search Order #, customer, phone, meal...' : '搜索订单编号 #、姓名、手机、餐品...'}
                          value={kitchenSearch}
                          onChange={(e) => setKitchenSearch(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        />
                      </div>

                      {/* Order Type Filter */}
                      <div className="flex items-center gap-2">
                        <Package className="w-4 h-4 text-stone-400 shrink-0" />
                        <select
                          value={kitchenOrderTypeFilter}
                          onChange={(e) => setKitchenOrderTypeFilter(e.target.value as any)}
                          className="w-full py-2 px-2.5 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none cursor-pointer bg-stone-50/50 font-bold"
                        >
                          <option value="all">{language === 'en' ? 'All Order Types' : '所有订单类型'}</option>
                          <option value="Ala Carte Bento">{language === 'en' ? 'Ala Carte Bento (单点外卖)' : '单点外卖 (Ala Carte)'}</option>
                          <option value="Meal Plan Redemption">{language === 'en' ? 'Plan Redemption (每日选餐)' : '套餐每日选餐 (Plan)'}</option>
                          <option value="Package Subscription">{language === 'en' ? 'Plan Subscriptions (套餐订购)' : '套餐订购 (Subscription)'}</option>
                        </select>
                      </div>

                      {/* Date Filter */}
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-stone-400 shrink-0" />
                        <select
                          value={kitchenDateFilter}
                          onChange={(e) => setKitchenDateFilter(e.target.value)}
                          className="w-full py-2 px-2.5 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none cursor-pointer bg-stone-50/50"
                        >
                          <option value="all">{language === 'en' ? 'All Delivery Dates' : '所有配送日期'}</option>
                          {uniqueDates.map((d) => (
                            <option key={d} value={d}>
                              📅 {d}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Slot Filter */}
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-stone-400 shrink-0" />
                        <select
                          value={kitchenSlotFilter}
                          onChange={(e) => setKitchenSlotFilter(e.target.value as 'all' | 'lunch' | 'dinner')}
                          className="w-full py-2 px-2.5 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none cursor-pointer bg-stone-50/50"
                        >
                          <option value="all">{language === 'en' ? 'All Slots (Lunch & Dinner)' : '全部餐段 (午餐 & 晚餐)'}</option>
                          <option value="lunch">{language === 'en' ? 'Lunch Only (10:00 AM – 2:00 PM)' : '仅午餐 (10:00 AM – 2:00 PM)'}</option>
                          <option value="dinner">{language === 'en' ? 'Dinner Only (3:00 PM – 7:00 PM)' : '仅晚餐 (3:00 PM – 7:00 PM)'}</option>
                        </select>
                      </div>

                      {/* Status Filter */}
                      <div className="flex items-center gap-2">
                        <Filter className="w-4 h-4 text-stone-400 shrink-0" />
                        <select
                          value={kitchenStatusFilter}
                          onChange={(e) =>
                            setKitchenStatusFilter(
                              e.target.value as 'all' | 'Pending' | 'Prepping in Kitchen' | 'Out for Delivery' | 'Delivered'
                            )
                          }
                          className="w-full py-2 px-2.5 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none cursor-pointer bg-stone-50/50 font-bold"
                        >
                          <option value="all">{language === 'en' ? 'All Statuses' : '所有订单状态'}</option>
                          <option value="Pending">Pending Review</option>
                          <option value="Prepping in Kitchen">Prepping in Kitchen</option>
                          <option value="Out for Delivery">Out for Delivery</option>
                          <option value="Delivered">Delivered ✓</option>
                        </select>
                      </div>
                    </div>

                    {/* Multi-Select & Batch Status Management Toolbar */}
                    <div className="bg-white p-3 sm:p-4 rounded-2xl border-2 border-emerald-200/90 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
                      {/* Left: Select All Checkbox & Count */}
                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={filteredRedemptions.length > 0 && filteredRedemptions.every((r) => selectedRedemptionIds.includes(r.id))}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedRedemptionIds(filteredRedemptions.map((r) => r.id));
                              } else {
                                setSelectedRedemptionIds([]);
                              }
                            }}
                            className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                          <span className="font-bold text-xs text-stone-900">
                            {language === 'en' ? 'Select All' : '全选当前订单'}
                          </span>
                        </label>

                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                              selectedRedemptionIds.length > 0
                                ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                : 'bg-stone-100 text-stone-600'
                            }`}
                          >
                            {selectedRedemptionIds.length} / {filteredRedemptions.length}{' '}
                            {language === 'en' ? 'Selected' : '已选择'}
                          </span>

                          {selectedRedemptionIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedRedemptionIds([])}
                              className="text-[11px] text-stone-500 hover:text-stone-800 underline cursor-pointer"
                            >
                              {language === 'en' ? 'Clear' : '清除选择'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Right: Batch Actions Bar */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-stone-600">
                          {language === 'en' ? 'Batch Status:' : '批量更新状态:'}
                        </span>
                        <select
                          value={batchTargetStatus}
                          onChange={(e) => setBatchTargetStatus(e.target.value as MealRedemption['status'])}
                          className="text-xs font-bold px-3 py-1.5 rounded-xl border border-stone-200 bg-stone-50 cursor-pointer focus:ring-2 focus:ring-emerald-600"
                        >
                          <option value="Pending">Pending Review</option>
                          <option value="Prepping in Kitchen">Prepping in Kitchen</option>
                          <option value="Out for Delivery">Out for Delivery</option>
                          <option value="Delivered">Delivered ✓</option>
                        </select>

                        <button
                          type="button"
                          disabled={selectedRedemptionIds.length === 0}
                          onClick={() => handleApplyBatchStatus(batchTargetStatus)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all ${
                            selectedRedemptionIds.length > 0
                              ? 'bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer active:scale-95'
                              : 'bg-stone-200 text-stone-400 cursor-not-allowed'
                          }`}
                          title="Apply selected status to all checked meal boxes"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>
                            {language === 'en'
                              ? `Apply Status (${selectedRedemptionIds.length})`
                              : `更新选中状态 (${selectedRedemptionIds.length})`}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={selectedRedemptionIds.length === 0}
                          onClick={() => setIsBatchNotifyModalOpen(true)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all ${
                            selectedRedemptionIds.length > 0
                              ? 'bg-sky-600 hover:bg-sky-700 text-white cursor-pointer active:scale-95'
                              : 'bg-stone-200 text-stone-400 cursor-not-allowed'
                          }`}
                          title="Send batch WhatsApp status update to customers"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>
                            {language === 'en'
                              ? `Notify Customers (${selectedRedemptionIds.length})`
                              : `通知客户 (${selectedRedemptionIds.length})`}
                          </span>
                        </button>

                        {/* Batch Thermal Sticker Printing */}
                        <button
                          type="button"
                          disabled={selectedRedemptionIds.length === 0}
                          onClick={() => {
                            setThermalStickerDateFilter('all');
                            setThermalStickerSelectedIds(selectedRedemptionIds);
                            setIsThermalStickerModalOpen(true);
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all ${
                            selectedRedemptionIds.length > 0
                              ? 'bg-stone-900 hover:bg-stone-800 text-emerald-300 border border-emerald-500/40 cursor-pointer active:scale-95'
                              : 'bg-stone-200 text-stone-400 cursor-not-allowed border border-transparent'
                          }`}
                          title="Print A6 thermal stickers for selected orders sorted by customer name"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>
                            {language === 'en'
                              ? `Print Stickers (${selectedRedemptionIds.length})`
                              : `打印贴纸 (${selectedRedemptionIds.length})`}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Orders List */}
                    <div className="space-y-3">
                      {filteredRedemptions.length === 0 ? (
                        <div className="text-center py-12 text-stone-400 bg-white rounded-2xl border border-stone-200">
                          <Clock className="w-8 h-8 mx-auto mb-2 text-stone-300" />
                          <p className="text-xs">{language === 'en' ? 'No matching orders found.' : '没有找到符合条件的订单。'}</p>
                        </div>
                      ) : (
                        filteredRedemptions.map((red) => {
                          const orderNo = red.orderNumber || red.id;
                          const isSelected = selectedRedemptionIds.includes(red.id);
                          const autoReplyMsg = buildOrderConfirmationAutoReply({
                            orderNumber: orderNo,
                            customerName: red.memberName,
                            customerPhone: red.memberPhone,
                            items: `${red.quantity || 1}x ${red.mealName} (${red.mealNameZh})`,
                            deliveryDate: red.deliveryDate,
                            deliverySlot: red.deliverySlot,
                            deliveryAddress: `${red.deliveryAddress}, ${red.area} ${red.postalCode}`,
                            dietaryNotes: red.dietaryNotes,
                            orderType: red.orderType || 'Meal Plan Redemption',
                          });

                          return (
                            <div
                              key={red.id}
                              className={`p-4 rounded-2xl border transition-all ${
                                isSelected
                                  ? 'border-emerald-500 bg-emerald-50/20 ring-2 ring-emerald-500/30 shadow-sm'
                                  : 'border-stone-200 bg-white shadow-2xs hover:border-emerald-300'
                              } flex flex-col lg:flex-row lg:items-center justify-between gap-4`}
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                {/* Multi-Select Checkbox */}
                                <div className="pt-1 shrink-0">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => {
                                      e.stopPropagation();
                                      if (e.target.checked) {
                                        setSelectedRedemptionIds((prev) => [...prev, red.id]);
                                      } else {
                                        setSelectedRedemptionIds((prev) => prev.filter((id) => id !== red.id));
                                      }
                                    }}
                                    className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                    title="Select this meal box for batch status update"
                                  />
                                </div>

                                <img
                                  src={red.mealImage}
                                  alt={red.mealName}
                                  className="w-16 h-16 rounded-xl object-cover shrink-0 border border-stone-200 shadow-2xs"
                                />
                                <div className="min-w-0">
                                  {/* Meal Title & Badges */}
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h5 className="font-bold text-sm sm:text-base text-stone-900 truncate">{red.mealName}</h5>
                                    <span className="text-xs text-stone-500">({red.mealNameZh})</span>
                                  </div>

                                  {/* Dedicated Unique Tracking Reference & Order Type */}
                                  <div className="flex flex-wrap items-center gap-2 mt-1">
                                    <div className="flex items-center gap-1 bg-emerald-50 border border-emerald-300 rounded-lg px-2.5 py-0.5 shadow-2xs">
                                      <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                                        {language === 'en' ? 'Order No:' : '专属订单号:'}
                                      </span>
                                      <span className="text-xs font-mono font-black text-emerald-950 select-all">
                                        #{orderNo}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(orderNo);
                                          triggerToast(language === 'en' ? `✓ Copied Order No: #${orderNo}` : `✓ 已复制订单编号: #${orderNo}`);
                                        }}
                                        className="p-0.5 ml-0.5 rounded hover:bg-emerald-200/70 text-emerald-700 transition-colors cursor-pointer"
                                        title="Copy Order Number"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                      </button>
                                    </div>

                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                      red.orderType === 'Ala Carte Bento'
                                        ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                        : red.orderType === 'Package Subscription'
                                        ? 'bg-purple-100 text-purple-900 border border-purple-200'
                                        : 'bg-teal-100 text-teal-900 border border-teal-200'
                                    }`}>
                                      {red.orderType || 'Meal Plan Redemption'}
                                    </span>

                                    {(() => {
                                      const kitchenMember = findMemberForRedemption(red);
                                      const linkedPkgOrd = kitchenMember
                                        ? getMemberPackageOrders(kitchenMember).find(
                                            (po) =>
                                              (red.packageOrderId && po.id === red.packageOrderId) ||
                                              (red.packageOrderNumber && po.orderNumber === red.packageOrderNumber)
                                          ) || getMemberPackageOrders(kitchenMember)[0]
                                        : undefined;
                                      const isKitchenOrderUpsized = Boolean(
                                        red.isUpsized ||
                                          (linkedPkgOrd && resolvePackageOrderPricing(linkedPkgOrd, packages).isUpsized)
                                      );
                                      if (!isKitchenOrderUpsized) return null;
                                      return (
                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-gradient-to-r from-amber-400 to-orange-400 text-stone-950 border border-amber-500 shadow-2xs">
                                          🔥 {language === 'en' ? 'UPSIZED PORTION' : '加大分量'}
                                        </span>
                                      );
                                    })()}

                                    {red.autoReplySent ? (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-300 flex items-center gap-1">
                                        <CheckCircle className="w-3 h-3 text-sky-600" />
                                        <span>{language === 'en' ? 'WA Auto-Reply Sent' : '已发 WhatsApp 回执'}</span>
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200">
                                        {language === 'en' ? 'WA Auto-Reply Pending' : '待发 WhatsApp 回执'}
                                      </span>
                                    )}
                                  </div>

                                  {/* Customer Info */}
                                  <p className="text-xs font-medium text-emerald-800 mt-1">
                                    {language === 'en' ? 'Customer:' : '客户：'}{' '}
                                    <span className="font-bold text-stone-900">{red.memberName}</span> ·{' '}
                                    <a
                                      href={`https://wa.me/60${red.memberPhone.replace(/\D/g, '').replace(/^(60|0)/, '')}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="hover:underline text-emerald-700 font-bold inline-flex items-center gap-1"
                                      title="Open customer WhatsApp"
                                    >
                                      <span>{red.memberPhone}</span>
                                    </a>
                                  </p>

                                  {(() => {
                                    const cardMember = findMemberForRedemption(red);
                                    const currentAddrNorm = (red.deliveryAddress || '').trim().toLowerCase();
                                    const addr1Norm = (cardMember?.address || '').trim().toLowerCase();
                                    const addr2Norm = (cardMember?.address2 || '').trim().toLowerCase();
                                    const isAddr1 = Boolean(addr1Norm && currentAddrNorm === addr1Norm);
                                    const isAddr2 = Boolean(addr2Norm && currentAddrNorm === addr2Norm);

                                    const handleQuickSwitchAddress = (slot: 1 | 2) => {
                                      if (!cardMember || !onUpdateRedemptionOrder) return;
                                      const nextAddr = slot === 2 && cardMember.address2 ? cardMember.address2 : cardMember.address;
                                      const nextArea = slot === 2 && cardMember.address2 ? (cardMember.area2 || cardMember.area) : cardMember.area;
                                      const nextPostal = slot === 2 && cardMember.address2 ? (cardMember.postalCode2 || cardMember.postalCode || '') : (cardMember.postalCode || '');
                                      if (!nextAddr) return;
                                      onUpdateRedemptionOrder({
                                        ...red,
                                        deliveryAddress: nextAddr,
                                        area: nextArea,
                                        postalCode: nextPostal,
                                        updatedAt: new Date().toISOString(),
                                      });
                                      triggerToast(
                                        language === 'en'
                                          ? `✓ Switched #${orderNo} delivery address to Address ${slot}: ${nextAddr}`
                                          : `✓ 已将 #${orderNo} 送餐地址切换为地址 ${slot}：${nextAddr}`
                                      );
                                    };

                                    return (
                                      <div className="mt-1 space-y-1">
                                        <p className="text-xs text-stone-700 flex items-start gap-1.5 leading-snug">
                                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                          <span>
                                            <span className="font-medium">
                                              {red.deliveryAddress}
                                              {red.area ? `, ${red.area}` : ''}
                                              {red.postalCode ? ` (${red.postalCode})` : ''}
                                            </span>
                                            {isAddr1 && (
                                              <span className="ml-1.5 inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                {language === 'en' ? 'Addr 1' : '地址1'}
                                              </span>
                                            )}
                                            {isAddr2 && (
                                              <span className="ml-1.5 inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                {language === 'en' ? 'Addr 2' : '地址2'}
                                              </span>
                                            )}
                                            {!isAddr1 && !isAddr2 && cardMember && (
                                              <span className="ml-1.5 inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                                {language === 'en' ? 'Custom Addr' : '自定义地址'}
                                              </span>
                                            )}
                                          </span>
                                        </p>

                                        {/* Quick Delivery Address Switcher & Edit Shortcut */}
                                        <div className="flex flex-wrap items-center gap-1.5 pl-5">
                                          {cardMember?.address && (
                                            <button
                                              type="button"
                                              onClick={() => handleQuickSwitchAddress(1)}
                                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${
                                                isAddr1
                                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                                  : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-400 hover:bg-emerald-50'
                                              }`}
                                              title={`Switch to Address 1: ${cardMember.address}, ${cardMember.area}`}
                                            >
                                              {isAddr1 ? '✓ ' : ''}
                                              {language === 'en' ? 'Use Addr 1' : '切至地址1'}
                                            </button>
                                          )}
                                          {cardMember?.address2 && (
                                            <button
                                              type="button"
                                              onClick={() => handleQuickSwitchAddress(2)}
                                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${
                                                isAddr2
                                                  ? 'bg-indigo-700 text-white border-indigo-700'
                                                  : 'bg-white text-stone-700 border-stone-200 hover:border-indigo-400 hover:bg-indigo-50'
                                              }`}
                                              title={`Switch to Address 2: ${cardMember.address2}, ${cardMember.area2 || cardMember.area}`}
                                            >
                                              {isAddr2 ? '✓ ' : ''}
                                              {language === 'en' ? 'Use Addr 2' : '切至地址2'}
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => openEditOrderModal(red)}
                                            className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 inline-flex items-center gap-1 transition-colors cursor-pointer"
                                            title={language === 'en' ? 'Choose saved address or type a new delivery address' : '选择客户保存地址或输入新送餐地址'}
                                          >
                                            <Edit2 className="w-2.5 h-2.5" />
                                            <span>{language === 'en' ? 'Change Address' : '更改地址'}</span>
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 mt-1.5">
                                    <span className="bg-emerald-50 text-emerald-800 font-bold px-2 py-0.5 rounded-md border border-emerald-200">
                                      📅 {red.deliveryDate}
                                    </span>
                                    <span className="bg-amber-50 text-amber-800 font-bold px-2 py-0.5 rounded-md border border-amber-200">
                                      ⏰ {red.deliverySlot}
                                    </span>
                                    {red.dietaryNotes && (
                                      <span className="text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-md font-medium">
                                        ⚠️ Note: {red.dietaryNotes}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Status and Action Buttons */}
                              <div className="flex flex-wrap items-center gap-2 justify-end shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-stone-100">
                                {/* Send Confirmation Auto-Reply to Customer's Registered WhatsApp */}
                                <a
                                  href={buildWhatsAppUrl(red.memberPhone, autoReplyMsg)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => {
                                    if (onUpdateRedemptionOrder) {
                                      onUpdateRedemptionOrder({ ...red, autoReplySent: true });
                                    }
                                    triggerToast(
                                      language === 'en'
                                        ? `✓ Opening WhatsApp auto-reply confirmation to ${red.memberPhone}`
                                        : `✓ 正在调起 WhatsApp 发送订餐确认回执至 ${red.memberPhone}`
                                    );
                                  }}
                                  className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer ${
                                    red.autoReplySent
                                      ? 'bg-sky-50 text-sky-800 border border-sky-300 hover:bg-sky-100'
                                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  }`}
                                  title="Send booking confirmation auto-reply slip to customer's registered WhatsApp"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>
                                    {red.autoReplySent
                                      ? (language === 'en' ? 'Auto-Reply Sent (Resend)' : '已发回执 (可重发)')
                                      : (language === 'en' ? 'Send WhatsApp Auto-Reply' : '发送 WhatsApp 确认回执')}
                                  </span>
                                </a>

                                {/* Preview Auto-Reply Message */}
                                <button
                                  type="button"
                                  onClick={() => setPreviewAutoReplyOrder(red)}
                                  className="p-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-medium transition-colors cursor-pointer border border-stone-200"
                                  title="Preview auto-reply confirmation slip message text"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>

                                {/* Edit Order Button */}
                                <button
                                  type="button"
                                  onClick={() => openEditOrderModal(red)}
                                  className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer border border-stone-200"
                                  title="Edit customer delivery location, date, or meal selection"
                                >
                                  <Edit2 className="w-3.5 h-3.5 text-emerald-700" />
                                  <span>{language === 'en' ? 'Edit Order' : '修改订单/餐品'}</span>
                                </button>

                                {/* Single A6 Thermal Sticker Button */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setThermalStickerDateFilter('all');
                                    setThermalStickerSelectedIds([red.id]);
                                    setIsThermalStickerModalOpen(true);
                                  }}
                                  className="px-2.5 py-2 rounded-xl bg-stone-100 hover:bg-emerald-50 hover:border-emerald-300 text-stone-700 hover:text-emerald-800 text-xs font-bold flex items-center gap-1 transition-all cursor-pointer border border-stone-200"
                                  title="Print single A6 thermal sticker for this bento box"
                                >
                                  <Printer className="w-3.5 h-3.5 text-emerald-700" />
                                  <span className="hidden sm:inline text-[11px]">
                                    {language === 'en' ? 'Sticker' : '贴纸'}
                                  </span>
                                </button>

                                {/* Status dropdown */}
                                <select
                                  value={red.status}
                                  onChange={(e) =>
                                    onUpdateRedemptionStatus(red.id, e.target.value as MealRedemption['status'])
                                  }
                                  className={`text-xs font-bold px-3 py-2 rounded-xl border cursor-pointer ${
                                    red.status === 'Delivered'
                                      ? 'bg-stone-100 text-stone-800 border-stone-300'
                                      : red.status === 'Out for Delivery'
                                      ? 'bg-sky-50 text-sky-800 border-sky-300'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  }`}
                                >
                                  <option value="Pending">Pending Review</option>
                                  <option value="Prepping in Kitchen">Prepping in Kitchen</option>
                                  <option value="Out for Delivery">Out for Delivery</option>
                                  <option value="Delivered">Delivered ✓</option>
                                </select>

                                {/* Delete Meal & Automatically Restore Quota */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOrderToDelete(red);
                                    setDeletionReasonInput(
                                      language === 'en'
                                        ? `Delivery cancelled by admin for ${red.deliveryDate} (${red.deliverySlot}). Quota +${red.quantity || 1} restored to customer balance.`
                                        : `管理员取消 ${red.deliveryDate} (${red.deliverySlot}) 送餐，+${red.quantity || 1} 餐配额已全额返还至顾客账户余额。`
                                    );
                                  }}
                                  className="px-2.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer border border-red-200"
                                  title="Delete meal order and automatically restore quota to customer account"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-red-600" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* =========================================================
                        SUB-MODAL: EDIT CUSTOMER ORDER (Location & Meal Selection)
                        ========================================================= */}
                    {editingOrder && (
                      <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white w-full max-w-xl rounded-3xl p-6 shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 space-y-4 max-h-[90vh] overflow-y-auto">
                          <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                            <div>
                              <h5 className="font-heading font-extrabold text-base text-stone-900">
                                {language === 'en' ? 'Edit Customer Order & Kitchen Prep' : '修改顾客订单与备餐内容'}
                              </h5>
                              <p className="text-xs text-stone-500">
                                Customer: <span className="font-bold text-stone-800">{editingOrder.memberName}</span> ({editingOrder.memberPhone})
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setEditingOrder(null)}
                              className="p-1.5 rounded-full hover:bg-stone-100 text-stone-400 hover:text-stone-700 cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <form onSubmit={handleSaveEditedOrder} className="space-y-4">
                            {/* Meal Selection (Change Dish) */}
                            <div>
                              <label className="text-xs font-bold text-stone-700 block mb-1">
                                {language === 'en' ? 'Meal Selection (Change Dish)' : '餐品选择（可随时更换）'} *
                              </label>
                              <select
                                value={editingOrder.mealId}
                                onChange={(e) => {
                                  const selectedDish = menuItems.find((m) => m.id === e.target.value);
                                  if (selectedDish) {
                                    setEditingOrder({
                                      ...editingOrder,
                                      mealId: selectedDish.id,
                                      mealName: selectedDish.name,
                                      mealNameZh: selectedDish.nameZh,
                                      mealImage: selectedDish.image,
                                    });
                                  }
                                }}
                                className="w-full text-xs px-3 py-2.5 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none bg-stone-50 font-medium"
                              >
                                {menuItems.map((dish) => (
                                  <option key={dish.id} value={dish.id}>
                                    {dish.name} ({dish.nameZh}) · {dish.protein}g Protein
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Dish Preview */}
                            <div className="flex items-center gap-3 p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200">
                              <img
                                src={editingOrder.mealImage}
                                alt={editingOrder.mealName}
                                className="w-12 h-12 rounded-xl object-cover border border-emerald-300 shadow-2xs"
                              />
                              <div>
                                <h6 className="font-bold text-xs text-emerald-950">{editingOrder.mealName}</h6>
                                <p className="text-[11px] text-emerald-700">{editingOrder.mealNameZh}</p>
                              </div>
                            </div>

                            {/* Delivery Date & Time Slot */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  {language === 'en' ? 'Delivery Date (Mon–Fri Only · Sat & Sun OFF)' : '配送日期 (仅限周一至周五 · 周末关闭)'} *
                                </label>
                                <RedemptionCalendarPicker
                                  value={editingOrder.deliveryDate}
                                  onChange={(dStr) => {
                                    if (!isWeekendDateStr(dStr)) {
                                      setEditingOrder({ ...editingOrder, deliveryDate: dStr });
                                    }
                                  }}
                                  language={language}
                                  disabledDates={siteSettings.disabledDeliveryDates || []}
                                  defaultExpanded={false}
                                  compact={true}
                                />
                              </div>

                              <div>
                                <label className="text-xs font-bold text-stone-700 block mb-1">
                                  {language === 'en' ? 'Delivery Slot (Lunch / Dinner)' : '送餐时间段（午餐/晚餐）'} *
                                </label>
                                <select
                                  value={editingOrder.deliverySlot}
                                  onChange={(e) =>
                                    setEditingOrder({ ...editingOrder, deliverySlot: e.target.value })
                                  }
                                  className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                >
                                  <option value="Lunch (10:00 AM – 2:00 PM)">Lunch (10:00 AM – 2:00 PM)</option>
                                  <option value="Dinner (3:00 PM – 7:00 PM)">Dinner (3:00 PM – 7:00 PM)</option>
                                </select>
                              </div>
                            </div>

                            {/* Change Location: Choose Customer Saved Address or Edit Custom Delivery Address */}
                            {(() => {
                              const matchedEditMember = findMemberForRedemption(editingOrder);
                              const currentEditAddrNorm = (editingOrder.deliveryAddress || '').trim().toLowerCase();
                              const mAddr1Norm = (matchedEditMember?.address || '').trim().toLowerCase();
                              const mAddr2Norm = (matchedEditMember?.address2 || '').trim().toLowerCase();
                              const isUsingAddr1 = Boolean(mAddr1Norm && currentEditAddrNorm === mAddr1Norm);
                              const isUsingAddr2 = Boolean(mAddr2Norm && currentEditAddrNorm === mAddr2Norm);

                              // Collect up to 3 distinct past custom delivery addresses used by this customer
                              const memberPhoneNorm = normalizeMalaysianPhone(editingOrder.memberPhone || '');
                              const seenPast = new Set<string>([mAddr1Norm, mAddr2Norm].filter(Boolean));
                              const pastAddresses: Array<{ address: string; area: string; postalCode: string }> = [];
                              for (const pastOrder of effectiveRedemptions) {
                                const sameCustomer =
                                  (editingOrder.memberId && pastOrder.memberId === editingOrder.memberId) ||
                                  (memberPhoneNorm && normalizeMalaysianPhone(pastOrder.memberPhone || '') === memberPhoneNorm);
                                if (!sameCustomer) continue;
                                const key = (pastOrder.deliveryAddress || '').trim().toLowerCase();
                                if (!key || seenPast.has(key)) continue;
                                seenPast.add(key);
                                pastAddresses.push({
                                  address: pastOrder.deliveryAddress.trim(),
                                  area: (pastOrder.area || '').trim(),
                                  postalCode: (pastOrder.postalCode || '').trim(),
                                });
                                if (pastAddresses.length >= 3) break;
                              }

                              return (
                                <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <MapPin className="w-4 h-4 text-emerald-700" />
                                      <span className="text-xs font-extrabold text-emerald-950">
                                        {language === 'en'
                                          ? 'Delivery Address (Choose Saved or Edit Custom)'
                                          : '配送地址（可选客户常用地址或自定义修改）'}
                                      </span>
                                    </div>
                                    {matchedEditMember && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200">
                                        {matchedEditMember.name}
                                      </span>
                                    )}
                                  </div>

                                  {/* Quick-Pick Saved Customer Addresses */}
                                  {matchedEditMember && (matchedEditMember.address || matchedEditMember.address2) && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      {matchedEditMember.address && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingOrder({
                                              ...editingOrder,
                                              deliveryAddress: matchedEditMember.address,
                                              area: matchedEditMember.area || editingOrder.area,
                                              postalCode: matchedEditMember.postalCode || '',
                                            });
                                            setEditOrderSaveAddrToProfile('none');
                                          }}
                                          className={`p-2.5 rounded-xl border text-left text-[11px] transition-all cursor-pointer ${
                                            isUsingAddr1
                                              ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                              : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-400 hover:bg-emerald-50/50'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-1 mb-0.5">
                                            <span className="font-extrabold">
                                              {language === 'en' ? 'Address 1 (Primary)' : '地址 1（默认主地址）'}
                                            </span>
                                            {isUsingAddr1 && (
                                              <span className="text-[10px] font-black bg-white/20 px-1.5 py-0.5 rounded">
                                                ✓ {language === 'en' ? 'Selected' : '已选'}
                                              </span>
                                            )}
                                          </div>
                                          <p className={`text-[11px] line-clamp-2 ${isUsingAddr1 ? 'text-emerald-50' : 'text-stone-600'}`}>
                                            {matchedEditMember.address}
                                            {matchedEditMember.area ? `, ${matchedEditMember.area}` : ''}
                                            {matchedEditMember.postalCode ? ` (${matchedEditMember.postalCode})` : ''}
                                          </p>
                                        </button>
                                      )}

                                      {matchedEditMember.address2 && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingOrder({
                                              ...editingOrder,
                                              deliveryAddress: matchedEditMember.address2 || '',
                                              area: matchedEditMember.area2 || matchedEditMember.area || editingOrder.area,
                                              postalCode: matchedEditMember.postalCode2 || '',
                                            });
                                            setEditOrderSaveAddrToProfile('none');
                                          }}
                                          className={`p-2.5 rounded-xl border text-left text-[11px] transition-all cursor-pointer ${
                                            isUsingAddr2
                                              ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                                              : 'bg-white text-stone-700 border-stone-200 hover:border-indigo-400 hover:bg-indigo-50/50'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-1 mb-0.5">
                                            <span className="font-extrabold">
                                              {language === 'en' ? 'Address 2 (Secondary)' : '地址 2（备用地址）'}
                                            </span>
                                            {isUsingAddr2 && (
                                              <span className="text-[10px] font-black bg-white/20 px-1.5 py-0.5 rounded">
                                                ✓ {language === 'en' ? 'Selected' : '已选'}
                                              </span>
                                            )}
                                          </div>
                                          <p className={`text-[11px] line-clamp-2 ${isUsingAddr2 ? 'text-indigo-50' : 'text-stone-600'}`}>
                                            {matchedEditMember.address2}
                                            {matchedEditMember.area2 || matchedEditMember.area ? `, ${matchedEditMember.area2 || matchedEditMember.area}` : ''}
                                            {matchedEditMember.postalCode2 ? ` (${matchedEditMember.postalCode2})` : ''}
                                          </p>
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {/* Past Custom Addresses used on earlier orders by this customer */}
                                  {pastAddresses.length > 0 && (
                                    <div className="space-y-1">
                                      <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block">
                                        {language === 'en' ? 'Recent Other Addresses Used:' : '客户近期使用过的其他地址:'}
                                      </span>
                                      <div className="flex flex-wrap gap-1.5">
                                        {pastAddresses.map((pa, idx) => {
                                          const isSelectedPast = currentEditAddrNorm === pa.address.toLowerCase();
                                          return (
                                            <button
                                              key={idx}
                                              type="button"
                                              onClick={() => {
                                                setEditingOrder({
                                                  ...editingOrder,
                                                  deliveryAddress: pa.address,
                                                  area: pa.area || editingOrder.area,
                                                  postalCode: pa.postalCode || '',
                                                });
                                              }}
                                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer max-w-full truncate ${
                                                isSelectedPast
                                                  ? 'bg-amber-600 text-white border-amber-600'
                                                  : 'bg-white text-stone-700 border-stone-200 hover:border-amber-400 hover:bg-amber-50'
                                              }`}
                                              title={`${pa.address}, ${pa.area} ${pa.postalCode}`}
                                            >
                                              📍 {pa.address}{pa.area ? ` · ${pa.area}` : ''}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {/* Editable Custom Address Fields */}
                                  <div>
                                    <label className="text-xs font-bold text-stone-700 block mb-1">
                                      {language === 'en' ? 'Delivery Address (Location)' : '配送详细地址'} *
                                    </label>
                                    <textarea
                                      rows={2}
                                      required
                                      value={editingOrder.deliveryAddress}
                                      onChange={(e) =>
                                        setEditingOrder({ ...editingOrder, deliveryAddress: e.target.value })
                                      }
                                      placeholder={
                                        language === 'en'
                                          ? 'Type full street, unit/condo/office name...'
                                          : '请输入完整门牌、公寓或办公楼地址...'
                                      }
                                      className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                    />
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                      <label className="text-xs font-bold text-stone-700 block mb-1">
                                        {language === 'en' ? 'Area / Region' : '区域'} *
                                      </label>
                                      <input
                                        type="text"
                                        required
                                        list="backoffice-edit-order-areas"
                                        value={editingOrder.area}
                                        onChange={(e) =>
                                          setEditingOrder({ ...editingOrder, area: e.target.value })
                                        }
                                        placeholder="e.g. Klang, Subang Jaya, PJ, KL..."
                                        className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                      />
                                      <datalist id="backoffice-edit-order-areas">
                                        {DELIVERY_AREAS.map((a) => (
                                          <option key={a.name} value={a.name} />
                                        ))}
                                      </datalist>
                                    </div>

                                    <div>
                                      <label className="text-xs font-bold text-stone-700 block mb-1">
                                        {language === 'en' ? 'Postal Code' : '邮编'}
                                      </label>
                                      <input
                                        type="text"
                                        value={editingOrder.postalCode}
                                        onChange={(e) =>
                                          setEditingOrder({ ...editingOrder, postalCode: e.target.value })
                                        }
                                        placeholder="e.g. 41200"
                                        className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                      />
                                    </div>
                                  </div>

                                  {/* Optional: Save edited address back to Customer Profile */}
                                  {matchedEditMember && onUpdateMemberAccount && !isUsingAddr1 && !isUsingAddr2 && editingOrder.deliveryAddress.trim().length > 0 && (
                                    <div className="pt-1 border-t border-emerald-200/70">
                                      <label className="text-[11px] font-bold text-stone-700 block mb-1.5">
                                        {language === 'en'
                                          ? 'Apply this new address to:'
                                          : '此新地址应用范围：'}
                                      </label>
                                      <div className="flex flex-wrap gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => setEditOrderSaveAddrToProfile('none')}
                                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                            editOrderSaveAddrToProfile === 'none'
                                              ? 'bg-stone-800 text-white border-stone-800'
                                              : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400'
                                          }`}
                                        >
                                          {language === 'en' ? 'This order only' : '仅修改本次订单'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditOrderSaveAddrToProfile('addr2')}
                                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                            editOrderSaveAddrToProfile === 'addr2'
                                              ? 'bg-indigo-700 text-white border-indigo-700'
                                              : 'bg-white text-stone-600 border-stone-200 hover:border-indigo-400'
                                          }`}
                                        >
                                          {language === 'en' ? '+ Also save as Address 2' : '+ 同时存为客户地址 2'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditOrderSaveAddrToProfile('addr1')}
                                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                            editOrderSaveAddrToProfile === 'addr1'
                                              ? 'bg-emerald-700 text-white border-emerald-700'
                                              : 'bg-white text-stone-600 border-stone-200 hover:border-emerald-400'
                                          }`}
                                        >
                                          {language === 'en' ? '+ Also update Address 1' : '+ 同时更新客户地址 1'}
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* Dietary / Special Notes */}
                            <div>
                              <label className="text-xs font-bold text-stone-700 block mb-1">
                                {language === 'en' ? 'Dietary Notes / Prep Request' : '特殊饮食要求/后厨备注'}
                              </label>
                              <input
                                type="text"
                                placeholder="e.g. No chili, dressing on side, less rice"
                                value={editingOrder.dietaryNotes || ''}
                                onChange={(e) =>
                                  setEditingOrder({ ...editingOrder, dietaryNotes: e.target.value })
                                }
                                className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                              />
                            </div>

                            {/* Status */}
                            <div>
                              <label className="text-xs font-bold text-stone-700 block mb-1">
                                {language === 'en' ? 'Kitchen Order Status' : '订单备餐状态'}
                              </label>
                              <select
                                value={editingOrder.status}
                                onChange={(e) =>
                                  setEditingOrder({
                                    ...editingOrder,
                                    status: e.target.value as MealRedemption['status'],
                                  })
                                }
                                className="w-full text-xs px-3 py-2 rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none font-bold text-stone-800"
                              >
                                <option value="Pending">Pending Review</option>
                                <option value="Prepping in Kitchen">Prepping in Kitchen</option>
                                <option value="Out for Delivery">Out for Delivery</option>
                                <option value="Delivered">Delivered ✓</option>
                              </select>
                            </div>

                            {/* Action buttons */}
                            <div className="flex items-center gap-3 pt-2">
                              <button
                                type="button"
                                onClick={() => setEditingOrder(null)}
                                className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-100 text-xs font-bold transition-colors cursor-pointer"
                              >
                                {language === 'en' ? 'Cancel' : '取消'}
                              </button>
                              <button
                                type="submit"
                                className="flex-1 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors cursor-pointer shadow-md flex items-center justify-center gap-1.5"
                              >
                              <Save className="w-4 h-4" />
                              <span>{language === 'en' ? 'Save Changes' : '保存修改'}</span>
                            </button>
                          </div>
                        </form>
                      </div>
                    </div>
                  )}

                  {/* =========================================================
                      SUB-MODAL: CONFIRM ORDER DELETION & QUOTA REFUND
                      ========================================================= */}
                  {orderToDelete && (() => {
                    const targetMemberForDelete = members.find(
                      (m) => m.id === orderToDelete.memberId || m.phone === orderToDelete.memberPhone
                    );
                    const currentBal = targetMemberForDelete?.activePackage?.remainingMeals ?? 0;
                    const refundAmt = orderToDelete.quantity || 1;
                    const afterBal = currentBal + refundAmt;

                    return (
                      <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 space-y-4 max-h-[90vh] overflow-y-auto">
                          <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                            <div className="flex items-center gap-2.5">
                              <div className="w-10 h-10 rounded-2xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                                <AlertTriangle className="w-5 h-5" />
                              </div>
                              <div>
                                <h5 className="font-heading font-black text-base text-stone-900">
                                  {language === 'en'
                                    ? 'Delete Order & Refund Balance'
                                    : '删除订单并返还餐券余额'}
                                </h5>
                                <p className="text-xs text-stone-500">
                                  {language === 'en'
                                    ? 'Automatic quota restoration with permanent audit record'
                                    : '全自动配额退回与系统存证流水留底'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setOrderToDelete(null)}
                              className="p-1.5 rounded-full hover:bg-stone-100 text-stone-400 hover:text-stone-700 cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          {/* Order summary box */}
                          <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 space-y-2 text-xs">
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-stone-500">{language === 'en' ? 'Order ID' : '订单编号'}:</span>
                              <span className="font-mono font-bold text-stone-800">#{orderToDelete.id}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-stone-500">{language === 'en' ? 'Customer' : '顾客会员'}:</span>
                              <span className="font-bold text-stone-900">
                                {orderToDelete.memberName} ({orderToDelete.memberPhone})
                              </span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-stone-500">{language === 'en' ? 'Meal to Cancel' : '取消餐品'}:</span>
                              <span className="font-bold text-emerald-800">
                                {orderToDelete.mealName} {orderToDelete.mealNameZh ? `(${orderToDelete.mealNameZh})` : ''}
                              </span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-stone-500">{language === 'en' ? 'Scheduled Date' : '原定送餐日期'}:</span>
                              <span className="font-bold text-stone-700">
                                📅 {orderToDelete.deliveryDate} · {orderToDelete.deliverySlot}
                              </span>
                            </div>
                          </div>

                          {/* Balance Refund Preview Callout */}
                          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
                            <div className="flex items-center gap-2 text-emerald-900 font-extrabold text-xs">
                              <RotateCcw className="w-4 h-4 text-emerald-700 shrink-0" />
                              <span>
                                {language === 'en'
                                  ? `Automatic Meal Quota Refund (+${refundAmt} Meal)`
                                  : `自动餐券返还 (+${refundAmt} 餐)`}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-center pt-1">
                              <div className="p-2 rounded-xl bg-white/80 border border-emerald-100">
                                <div className="text-[10px] text-stone-500 font-bold uppercase">{language === 'en' ? 'Current Balance' : '当前余额'}</div>
                                <div className="text-sm font-black text-stone-800">{currentBal} {language === 'en' ? 'Meals' : '餐'}</div>
                              </div>
                              <div className="p-2 rounded-xl bg-emerald-100/90 border border-emerald-200">
                                <div className="text-[10px] text-emerald-800 font-bold uppercase">{language === 'en' ? 'Refunded' : '退还入账'}</div>
                                <div className="text-sm font-black text-emerald-700">+{refundAmt} {language === 'en' ? 'Meal' : '餐'}</div>
                              </div>
                              <div className="p-2 rounded-xl bg-white/80 border border-emerald-100">
                                <div className="text-[10px] text-stone-500 font-bold uppercase">{language === 'en' ? 'New Balance' : '退还后余额'}</div>
                                <div className="text-sm font-black text-emerald-900">{afterBal} {language === 'en' ? 'Meals' : '餐'}</div>
                              </div>
                            </div>
                            <p className="text-[11px] text-emerald-800/80 leading-relaxed">
                              {language === 'en'
                                ? `✓ +${refundAmt} meal will be credited back immediately to the customer account and recorded in both admin audit records and customer portal.`
                                : `✓ 系统将立即向该会员账户加回 +${refundAmt} 餐，并在后台对账存证及会员中心流水中生成清晰记录。`}
                            </p>
                          </div>

                          {/* Reason for Deletion & Refund */}
                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-stone-700 block">
                              {language === 'en' ? 'Reason / Audit Log Note' : '删单退还原因 / 存证备注'} *
                            </label>
                            <textarea
                              rows={2}
                              value={deletionReasonInput}
                              onChange={(e) => setDeletionReasonInput(e.target.value)}
                              className="w-full text-xs p-3 rounded-xl border border-stone-300 focus:ring-2 focus:ring-red-500 focus:outline-none"
                              placeholder="Enter reason for cancelling and refunding..."
                            />
                            <div className="flex items-center justify-between text-[11px] text-stone-500">
                              <span>{language === 'en' ? 'Operator' : '经办操作员'}: <strong className="text-stone-700">Owner Admin (#admin)</strong></span>
                              <span>{language === 'en' ? 'Status' : '状态'}: <strong className="text-emerald-700">Auto Refund Quota</strong></span>
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="flex items-center gap-3 pt-2">
                            <button
                              type="button"
                              onClick={() => setOrderToDelete(null)}
                              className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-100 text-xs font-bold transition-colors cursor-pointer"
                            >
                              {language === 'en' ? 'Keep Order' : '保留订单'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (onDeleteRedemptionOrder && orderToDelete) {
                                  const success = onDeleteRedemptionOrder(orderToDelete.id, deletionReasonInput);
                                  if (success) {
                                    triggerToast(
                                      language === 'en'
                                        ? `✓ Order #${orderToDelete.id} deleted. +${refundAmt} meal refunded to ${orderToDelete.memberName} with audit record!`
                                        : `✓ 订单 #${orderToDelete.id} 已删除，+${refundAmt} 餐配额已自动退还至 ${orderToDelete.memberName} 账户并生成存证记录！`
                                    );
                                    setOrderToDelete(null);
                                  }
                                }
                              }}
                              className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black transition-colors cursor-pointer shadow-md flex items-center justify-center gap-1.5"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>
                                {language === 'en'
                                  ? `Delete & Refund +${refundAmt} Meal`
                                  : `确认删单并退还 +${refundAmt} 餐`}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* =========================================================
                      SUB-MODAL: PREVIEW & SEND CUSTOMER WHATSAPP AUTO-REPLY
                      ========================================================= */}
                  {previewAutoReplyOrder && (() => {
                    const orderNo = previewAutoReplyOrder.orderNumber || previewAutoReplyOrder.id;
                    const msgText = buildOrderConfirmationAutoReply({
                      orderNumber: orderNo,
                      customerName: previewAutoReplyOrder.memberName,
                      customerPhone: previewAutoReplyOrder.memberPhone,
                      items: `${previewAutoReplyOrder.quantity || 1}x ${previewAutoReplyOrder.mealName} (${previewAutoReplyOrder.mealNameZh})`,
                      deliveryDate: previewAutoReplyOrder.deliveryDate,
                      deliverySlot: previewAutoReplyOrder.deliverySlot,
                      deliveryAddress: `${previewAutoReplyOrder.deliveryAddress}, ${previewAutoReplyOrder.area} ${previewAutoReplyOrder.postalCode}`,
                      dietaryNotes: previewAutoReplyOrder.dietaryNotes,
                      orderType: previewAutoReplyOrder.orderType || 'Meal Plan Redemption',
                    });

                    const waUrl = buildWhatsAppUrl(previewAutoReplyOrder.memberPhone, msgText);

                    return (
                      <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 space-y-4 max-h-[90vh] flex flex-col">
                          <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                            <div className="flex items-center gap-2.5">
                              <div className="p-2 rounded-xl bg-emerald-100 text-emerald-800">
                                <MessageCircle className="w-5 h-5 text-emerald-700" />
                              </div>
                              <div>
                                <h5 className="font-heading font-extrabold text-base text-stone-900">
                                  {language === 'en' ? 'WhatsApp Confirmation Auto-Reply' : 'WhatsApp 订餐确认回执预览'}
                                </h5>
                                <p className="text-xs text-stone-500">
                                  {language === 'en' ? 'Dispatched to customer registered phone:' : '发送至顾客注册手机号：'}{' '}
                                  <strong className="text-stone-800 font-mono">{previewAutoReplyOrder.memberPhone}</strong>
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setPreviewAutoReplyOrder(null)}
                              className="p-1.5 rounded-full hover:bg-stone-100 text-stone-400 hover:text-stone-700 cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          {/* Order Summary Ribbon */}
                          <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200 flex items-center justify-between gap-3 text-xs">
                            <div>
                              <span className="text-[10px] uppercase font-bold text-stone-500 block">
                                {language === 'en' ? 'Order Number' : '专属订单编号'}
                              </span>
                              <span className="font-mono font-black text-sm text-emerald-950">
                                #{orderNo}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] uppercase font-bold text-stone-500 block">
                                {language === 'en' ? 'Customer' : '顾客姓名'}
                              </span>
                              <span className="font-bold text-stone-900">
                                {previewAutoReplyOrder.memberName}
                              </span>
                            </div>
                          </div>

                          {/* Formatted Message Preview */}
                          <div className="flex-1 overflow-y-auto space-y-1.5">
                            <label className="text-xs font-bold text-stone-700 flex items-center justify-between">
                              <span>{language === 'en' ? 'Message Content Slip' : '自动回执文本预览'}</span>
                              <span className="text-[10px] text-stone-400 font-normal">
                                {language === 'en' ? 'Pre-formatted with emoji & order specs' : '排版格式化包含编号、餐品、送餐地址'}
                              </span>
                            </label>
                            <div className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200 text-xs font-mono text-stone-800 whitespace-pre-wrap leading-relaxed select-all">
                              {msgText}
                            </div>
                          </div>

                          {/* Action Buttons */}
                          <div className="pt-2 border-t border-stone-200 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(msgText);
                                setCopiedReplyText(true);
                                setTimeout(() => setCopiedReplyText(false), 2500);
                                triggerToast(language === 'en' ? '✓ Copied message to clipboard!' : '✓ 已复制回执文本！');
                              }}
                              className="px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-stone-200 shrink-0"
                            >
                              {copiedReplyText ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                              <span>{copiedReplyText ? (language === 'en' ? 'Copied!' : '已复制！') : (language === 'en' ? 'Copy Text' : '复制文本')}</span>
                            </button>

                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                if (onUpdateRedemptionOrder) {
                                  onUpdateRedemptionOrder({ ...previewAutoReplyOrder, autoReplySent: true });
                                }
                                setPreviewAutoReplyOrder(null);
                                triggerToast(language === 'en' ? `✓ Opening WhatsApp to ${previewAutoReplyOrder.memberPhone}` : `✓ 正在发送回执至 ${previewAutoReplyOrder.memberPhone}`);
                              }}
                              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer hover:scale-[1.01] active:scale-95"
                            >
                              <MessageCircle className="w-4 h-4" />
                              <span>{language === 'en' ? 'Open WhatsApp & Send Slip' : '调起 WhatsApp 立即发送'}</span>
                            </a>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* =========================================================
                      SUB-MODAL: BATCH CUSTOMER WHATSAPP STATUS NOTIFICATION
                      ========================================================= */}
                  {isBatchNotifyModalOpen && (() => {
                    const selectedOrders = redemptions.filter((r) => selectedRedemptionIds.includes(r.id));

                    return (
                      <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="bg-white w-full max-w-2xl rounded-3xl p-6 shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 space-y-4 max-h-[90vh] flex flex-col">
                          {/* Header */}
                          <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                            <div className="flex items-center gap-2.5">
                              <div className="p-2 rounded-xl bg-sky-100 text-sky-800">
                                <MessageCircle className="w-5 h-5 text-sky-700" />
                              </div>
                              <div>
                                <h5 className="font-heading font-extrabold text-base text-stone-900">
                                  {language === 'en'
                                    ? `Send WhatsApp Status Update (${selectedOrders.length} Customers)`
                                    : `批量发送 WhatsApp 状态更新 (${selectedOrders.length} 位客户)`}
                                </h5>
                                <p className="text-xs text-stone-500">
                                  {language === 'en'
                                    ? `Notifying selected customers of status: "${batchTargetStatus}"`
                                    : `通知已选客户最新餐盒状态："${batchTargetStatus}"`}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsBatchNotifyModalOpen(false)}
                              className="p-1.5 rounded-full hover:bg-stone-100 text-stone-400 hover:text-stone-700 cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          {/* Target Status Banner */}
                          <div className="p-3 rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-between gap-3 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sky-950">
                                {language === 'en' ? 'Updating Status To:' : '目标餐盒状态：'}
                              </span>
                              <span className="font-black px-2.5 py-0.5 rounded-lg bg-sky-200 text-sky-900">
                                {batchTargetStatus}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  selectedOrders.forEach((o) => {
                                    if (onUpdateRedemptionOrder) {
                                      onUpdateRedemptionOrder({ ...o, autoReplySent: true });
                                    }
                                  });
                                  triggerToast(language === 'en' ? '✓ Marked all selected as WA Sent' : '✓ 已将所选订单标记为已发 WhatsApp');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white border border-sky-300 text-sky-800 font-bold text-[11px] hover:bg-sky-100 cursor-pointer"
                              >
                                {language === 'en' ? 'Mark All Sent' : '全部标记已发'}
                              </button>
                            </div>
                          </div>

                          {/* Selected Customer Orders List */}
                          <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
                            {selectedOrders.map((order, idx) => {
                              const orderNo = order.orderNumber || order.id;
                              const waMsg = buildStatusUpdateCustomerMessage(order, batchTargetStatus);
                              const waUrl = buildWhatsAppUrl(order.memberPhone, waMsg);

                              return (
                                <div
                                  key={order.id}
                                  className="p-3.5 rounded-2xl border border-stone-200 bg-stone-50/70 hover:bg-white hover:border-sky-300 transition-all space-y-2"
                                >
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span className="w-5 h-5 rounded-full bg-stone-200 text-stone-700 text-[10px] font-bold flex items-center justify-center shrink-0">
                                        {idx + 1}
                                      </span>
                                      <span className="font-bold text-stone-900 text-xs">
                                        {order.memberName}
                                      </span>
                                      <span className="font-mono text-[11px] text-stone-500">
                                        ({order.memberPhone})
                                      </span>
                                      <span className="font-mono text-[10px] font-bold bg-stone-200 text-stone-800 px-1.5 py-0.5 rounded">
                                        #{orderNo}
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(waMsg);
                                          triggerToast(language === 'en' ? `✓ Copied message for ${order.memberName}` : `✓ 已复制 ${order.memberName} 的通知消息`);
                                        }}
                                        className="p-1.5 rounded-lg bg-white border border-stone-200 text-stone-600 hover:text-stone-900 cursor-pointer"
                                        title="Copy message text"
                                      >
                                        <Copy className="w-3.5 h-3.5" />
                                      </button>

                                      <a
                                        href={waUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => {
                                          if (onUpdateRedemptionOrder) {
                                            onUpdateRedemptionOrder({ ...order, autoReplySent: true });
                                          }
                                        }}
                                        className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                                      >
                                        <Send className="w-3.5 h-3.5" />
                                        <span>{language === 'en' ? 'Send WhatsApp' : '发送 WhatsApp'}</span>
                                      </a>
                                    </div>
                                  </div>

                                  <div className="text-[11px] text-stone-600 flex flex-wrap items-center gap-2">
                                    <span className="font-medium text-emerald-800">
                                      {order.quantity || 1}x {order.mealName} ({order.mealNameZh})
                                    </span>
                                    <span>·</span>
                                    <span>📅 {order.deliveryDate} ({order.deliverySlot})</span>
                                  </div>

                                  <div className="p-2.5 rounded-xl bg-white border border-stone-200/80 text-[10px] text-stone-600 font-mono line-clamp-2">
                                    {waMsg}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Footer Actions */}
                          <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => setIsBatchNotifyModalOpen(false)}
                              className="px-4 py-2 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-100 text-xs font-bold transition-colors cursor-pointer"
                            >
                              {language === 'en' ? 'Close' : '关闭'}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                handleApplyBatchStatus(batchTargetStatus);
                                setIsBatchNotifyModalOpen(false);
                              }}
                              className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
                            >
                              <CheckCircle className="w-4 h-4" />
                              <span>{language === 'en' ? 'Apply Status & Done' : '更新状态并完成'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </>
              ) : (
                /* =========================================================
                    SUB-VIEW: DELETED ORDERS & MEAL BALANCE REFUND AUDIT LOG
                    ========================================================= */
                <div className="space-y-4">
                  {/* Audit Log Banner */}
                  <div className="bg-stone-900 text-white p-5 rounded-3xl border border-stone-800 shadow-md space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold text-[11px] border border-emerald-500/30 flex items-center gap-1">
                            <RotateCcw className="w-3 h-3" />
                            <span>{language === 'en' ? 'Audit Trail & Quota Balance Log' : '餐券返还存证对账'}</span>
                          </span>
                          <span className="text-xs text-stone-400">
                            {language === 'en' ? 'Real-time record of all deletions & refunds' : '删单返餐全量审计流水'}
                          </span>
                        </div>
                        <h4 className="font-heading font-black text-lg text-white">
                          {language === 'en'
                            ? 'Deleted Orders & Restored Meal Balance Audit Records'
                            : '删单还餐记录与餐券退还明细存证'}
                        </h4>
                        <p className="text-xs text-stone-400 leading-relaxed max-w-2xl">
                          {language === 'en'
                            ? 'Every deleted meal redemption automatically restores the customer meal package balance and generates a permanent financial audit log here.'
                            : '每当后厨或客服因停送或顾客要求删除已订餐品时，系统均自动将对应餐数返还至会员账户，并在此生成永久不可篡改的存证流水。'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleExportRefundAuditReport}
                        className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-black text-xs flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer shrink-0"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-stone-950 shrink-0" />
                        <span>{language === 'en' ? 'Export Audit Report (.xlsx)' : '导出删单退还对账单 (.xlsx)'}</span>
                      </button>
                    </div>

                    {/* Quick Summary Metrics */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-stone-800/80">
                      <div className="bg-stone-800/60 p-3 rounded-2xl border border-stone-700/60">
                        <div className="text-[11px] text-stone-400 font-bold">
                          {language === 'en' ? 'Total Cancelled Orders' : '已删除订单总数'}
                        </div>
                        <div className="text-xl font-black text-white mt-0.5">
                          {refundRecords.length} <span className="text-xs font-normal text-stone-400">{language === 'en' ? 'Orders' : '笔'}</span>
                        </div>
                      </div>

                      <div className="bg-emerald-950/40 p-3 rounded-2xl border border-emerald-700/40">
                        <div className="text-[11px] text-emerald-400 font-bold">
                          {language === 'en' ? 'Total Meal Quota Restored' : '已自动退还顾客餐券'}
                        </div>
                        <div className="text-xl font-black text-emerald-400 mt-0.5">
                          +{totalRefundedMeals} <span className="text-xs font-normal text-emerald-300/80">{language === 'en' ? 'Meals' : '餐'}</span>
                        </div>
                      </div>

                      <div className="bg-stone-800/60 p-3 rounded-2xl border border-stone-700/60">
                        <div className="text-[11px] text-stone-400 font-bold">
                          {language === 'en' ? 'Audit Status' : '审计合规状态'}
                        </div>
                        <div className="text-xs font-bold text-emerald-400 mt-1 flex items-center gap-1.5">
                          <CheckCircle className="w-4 h-4 text-emerald-400" />
                          <span>{language === 'en' ? '100% Synced With Member Balances' : '100% 实时同步会员余额'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Search Filter for Refund Records */}
                  <div className="bg-white p-3 rounded-2xl border border-stone-200 shadow-2xs flex items-center gap-3">
                    <Search className="w-4 h-4 text-stone-400 shrink-0 ml-1" />
                    <input
                      type="text"
                      placeholder={
                        language === 'en'
                          ? 'Search by Customer Name, Phone, Order ID, Dish, or Reason...'
                          : '搜索顾客姓名、手机号、订单号、菜品或删单原因...'
                      }
                      value={refundSearch}
                      onChange={(e) => setRefundSearch(e.target.value)}
                      className="w-full text-xs bg-transparent focus:outline-none text-stone-800"
                    />
                    {refundSearch && (
                      <button
                        type="button"
                        onClick={() => setRefundSearch('')}
                        className="text-stone-400 hover:text-stone-600 text-xs font-bold shrink-0"
                      >
                        {language === 'en' ? 'Clear' : '清空'}
                      </button>
                    )}
                  </div>

                  {/* Records List */}
                  <div className="space-y-3">
                    {filteredRefundRecords.length === 0 ? (
                      <div className="text-center py-16 bg-white rounded-2xl border border-stone-200 space-y-2">
                        <RotateCcw className="w-8 h-8 mx-auto text-stone-300" />
                        <h5 className="font-bold text-stone-700 text-sm">
                          {refundSearch
                            ? (language === 'en' ? 'No matching refund records found.' : '没有找到匹配的删单退款记录。')
                            : (language === 'en' ? 'No deleted orders or refund records yet.' : '暂无已删除订单与退款记录。')}
                        </h5>
                        <p className="text-xs text-stone-400">
                          {language === 'en'
                            ? 'When you delete a redemption order under "Active Delivery Orders", the refund log will appear here.'
                            : '在“当前生效配送订单”中点击“删单还餐”后，流水记录将自动汇总于此。'}
                        </p>
                      </div>
                    ) : (
                      filteredRefundRecords.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-4 rounded-2xl border border-stone-200 bg-white shadow-2xs hover:border-emerald-300 transition-all space-y-3"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-stone-800 bg-stone-100 px-2.5 py-1 rounded-lg">
                                #{rec.orderId}
                              </span>
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-extrabold text-xs flex items-center gap-1 border border-emerald-200">
                                <RotateCcw className="w-3.5 h-3.5 text-emerald-700" />
                                <span>+{rec.quantityRefunded || 1} {language === 'en' ? 'Meal Quota Restored' : '餐配额已退还'}</span>
                              </span>
                              <span className="text-[11px] text-stone-500 font-medium">
                                {rec.deletedAt}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-stone-500 font-bold">
                                {language === 'en' ? 'Operator' : '经办'}:
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 font-mono text-[11px] font-bold">
                                {rec.operator || 'Owner Admin (#admin)'}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                            {/* Member Info */}
                            <div className="space-y-1">
                              <div className="text-[11px] font-bold text-stone-500 uppercase">
                                {language === 'en' ? 'Member Customer' : '顾客信息'}
                              </div>
                              <div className="font-bold text-stone-900 text-sm">
                                {rec.memberName}
                              </div>
                              <div className="text-stone-600 font-mono flex items-center gap-2">
                                <span>{rec.memberPhone}</span>
                                <a
                                  href={buildWhatsAppUrl(
                                    rec.memberPhone,
                                    `Hi ${rec.memberName}, your CHILL Healthy order #${rec.orderId} was cancelled and +${rec.quantityRefunded || 1} meal quota has been restored to your balance.`
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-emerald-700 hover:text-emerald-800 font-bold underline flex items-center gap-0.5"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>WhatsApp</span>
                                </a>
                              </div>
                            </div>

                            {/* Cancelled Meal Info */}
                            <div className="space-y-1">
                              <div className="text-[11px] font-bold text-stone-500 uppercase">
                                {language === 'en' ? 'Cancelled Meal & Schedule' : '被取消餐品与原定班次'}
                              </div>
                              <div className="font-bold text-emerald-900">
                                {rec.mealName} {rec.mealNameZh ? `(${rec.mealNameZh})` : ''}
                              </div>
                              <div className="text-stone-600">
                                📅 {rec.deliveryDate} · {rec.deliverySlot}
                              </div>
                            </div>

                            {/* Balance impact */}
                            <div className="space-y-1">
                              <div className="text-[11px] font-bold text-stone-500 uppercase">
                                {language === 'en' ? 'Balance Adjustment' : '账户餐券余额变动'}
                              </div>
                              <div className="font-bold text-stone-900 flex items-center gap-1.5">
                                <span className="text-stone-500 line-through">{rec.balanceBeforeRefund}</span>
                                <span className="text-stone-400">➔</span>
                                <span className="text-emerald-700 font-extrabold text-sm">{rec.balanceAfterRefund} {language === 'en' ? 'Meals' : '餐'}</span>
                                <span className="text-[11px] text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md font-bold">
                                  (+{rec.quantityRefunded || 1})
                                </span>
                              </div>
                              <div className="text-[11px] text-stone-500">
                                {language === 'en' ? 'Log ID' : '流水单号'}: <span className="font-mono text-stone-700">{rec.id}</span>
                              </div>
                            </div>
                          </div>

                          {/* Reason / Notes */}
                          <div className="pt-2 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                            <div className="flex items-start gap-1.5 text-stone-600">
                              <span className="font-bold text-stone-700 shrink-0">
                                {language === 'en' ? 'Reason / Audit Note' : '删单退还说明'}:
                              </span>
                              <span>{rec.reason}</span>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200 self-start sm:self-auto shrink-0">
                              ✓ {language === 'en' ? 'Refund Completed' : '已全额退还入账'}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

              {/* =========================================================
                  TAB 5: CUSTOMER MEAL PACKAGE ORDERS & MEMBER INFO
                  ========================================================= */}
              {activeTab === 'members' && (() => {
                let storedDeletedRedIds: string[] = [];
                try {
                  const rawDel = localStorage.getItem('chillhealthy_deleted_redemptions');
                  if (rawDel) storedDeletedRedIds = JSON.parse(rawDel);
                } catch {}
                const activeMembersList = filterOutDeletedMembers(members);
                const activeRedemptionsList = reconcileRedemptionsFromMembers(
                  activeMembersList,
                  filterOutDeletedRedemptions(redemptions, storedDeletedRedIds),
                  storedDeletedRedIds,
                  menuItems
                );

                const filteredMembers = activeMembersList.filter((m) => {
                  const q = memberSearch.trim().toLowerCase();
                  const matchSearch =
                    !q ||
                    m.name.toLowerCase().includes(q) ||
                    m.phone.includes(q) ||
                    (m.email && m.email.toLowerCase().includes(q)) ||
                    (m.memberNumber && m.memberNumber.toLowerCase().includes(q)) ||
                    (m.address && m.address.toLowerCase().includes(q)) ||
                    (m.address2 && m.address2.toLowerCase().includes(q)) ||
                    (m.area && m.area.toLowerCase().includes(q)) ||
                    (m.area2 && m.area2.toLowerCase().includes(q)) ||
                    (m.activePackage && m.activePackage.planName.toLowerCase().includes(q));

                  const remaining = m.activePackage?.remainingMeals || 0;
                  const matchStatus =
                    memberStatusFilter === 'all' ||
                    (memberStatusFilter === 'active' && remaining > 0) ||
                    (memberStatusFilter === 'exhausted' && remaining === 0) ||
                    (memberStatusFilter === 'low' && remaining > 0 && remaining <= 3);

                  const matchArea =
                    memberAreaFilter === 'all' ||
                    (m.area && m.area.toLowerCase().includes(memberAreaFilter.toLowerCase())) ||
                    (m.area2 && m.area2.toLowerCase().includes(memberAreaFilter.toLowerCase()));

                  return matchSearch && matchStatus && matchArea;
                });

                const uniqueAreas = Array.from(
                  new Set(activeMembersList.map((m) => m.area).filter(Boolean))
                ).sort() as string[];

                const totalMealsInCirculation = activeMembersList.reduce(
                  (sum, m) => sum + (m.activePackage?.remainingMeals || 0),
                  0
                );

                const handleSaveMemberChanges = (e: React.FormEvent) => {
                  e.preventDefault();
                  if (!editingMember) return;

                  const suspended = siteSettings.disabledDeliveryDates || [];
                  let finalMember: MemberAccount = editingMember;
                  if (Array.isArray(editingMember.packageOrders) && editingMember.packageOrders.length > 0) {
                    const cleanOrders = sortPackageOrdersFIFO(
                      editingMember.packageOrders.map(normalizePackageOrder)
                    );
                    finalMember = {
                      ...editingMember,
                      packageOrders: cleanOrders,
                      activePackage: deriveActivePackageSummary(
                        cleanOrders,
                        editingMember.activePackage,
                        suspended
                      ),
                    };
                  } else if (editingMember.activePackage) {
                    const syncedOrders = getMemberPackageOrders(editingMember);
                    finalMember = {
                      ...editingMember,
                      packageOrders: syncedOrders,
                      activePackage: deriveActivePackageSummary(
                        syncedOrders,
                        editingMember.activePackage,
                        suspended
                      ),
                    };
                  }

                  if (onUpdateMemberAccount) {
                    onUpdateMemberAccount(finalMember);
                  }
                  triggerToast(`✓ Updated info for ${finalMember.name} successfully!`);
                  setEditingMember(null);
                };

                const handleCreateNewMember = (e: React.FormEvent) => {
                  e.preventDefault();
                  if (!newMemName.trim() || !newMemPhone.trim()) {
                    triggerToast('Please provide customer name and phone number.');
                    return;
                  }

                  const normPhone = normalizeMalaysianPhone(newMemPhone.trim()) || newMemPhone.trim();
                  const nowIso = new Date().toISOString();
                  const todayStr = nowIso.split('T')[0];
                  const initTotal = Number(newMemTotalMeals) || 20;
                  const initRemaining = Number(newMemRemainingMeals) || initTotal;
                  const initValidity = getPlanValidityDays(initTotal);
                  const initOrder: MemberPackageOrder = {
                    id: `pkg-init-${Date.now()}`,
                    orderNumber: `REG-${normPhone.slice(-6)}`,
                    planId: 'custom-plan',
                    planName: newMemPlanName,
                    planNameZh: newMemPlanName,
                    totalMeals: Math.max(initTotal, initRemaining),
                    remainingMeals: initRemaining,
                    purchasedDate: todayStr,
                    effectiveDate: undefined,
                    firstRedeemedDate: undefined,
                    expiryDate: calculateMonFriExpiryDate(getTodayStr(), initValidity, siteSettings.disabledDeliveryDates || []),
                    validityDays: initValidity,
                    isActivated: false,
                    adminConfirmed: true,
                    adminConfirmedAt: nowIso,
                    isBurned: false,
                    createdAt: nowIso,
                  };

                  const newAccount: MemberAccount = {
                    id: normPhone,
                    memberNumber: normPhone,
                    name: newMemName.trim(),
                    phone: normPhone,
                    email: `${normPhone.replace(/\D/g, '')}@chillhealthy.customer`,
                    password: newMemPassword.trim() || '123456',
                    address: newMemAddress.trim() || '',
                    area: newMemArea.trim() || '',
                    postalCode: newMemPostal.trim() || '',
                    address2: newMemAddress2.trim() || undefined,
                    area2: newMemArea2.trim() || undefined,
                    postalCode2: newMemPostal2.trim() || undefined,
                    dietaryPreferences: newMemDietary.trim() || undefined,
                    registeredAt: nowIso,
                    updatedAt: nowIso,
                    packageOrders: [initOrder],
                    activePackage: deriveActivePackageSummary([initOrder], null, siteSettings.disabledDeliveryDates || []),
                    creditsHistory: [
                      {
                        id: `cred-${Date.now()}`,
                        date: todayStr,
                        type: 'purchase',
                        amount: initRemaining,
                        note: 'Initial meal package registration',
                      },
                    ],
                  };

                  if (onAddMemberAccount) {
                    onAddMemberAccount(newAccount);
                  }
                  triggerToast(`✓ Registered new meal package customer: ${newAccount.name}`);
                  setIsAddingMember(false);

                  // Reset form
                  setNewMemName('');
                  setNewMemPhone('');
                  setNewMemAddress('');
                  setNewMemAddress2('');
                  setNewMemDietary('');
                };

                return (
                  <div className="space-y-4">
                    {/* Header & Quick Stats */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-stone-200 shadow-2xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-heading font-extrabold text-base text-stone-900">
                            {language === 'en' ? 'Customer Meal Package Orders & Member Accounts' : '会员套餐顾客与订单管理'}
                          </h4>
                          <span className="text-xs bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                            {filteredMembers.length} {language === 'en' ? 'Members' : '位会员'}
                          </span>
                        </div>
                        <p className="text-xs text-stone-500 mt-0.5">
                          {language === 'en'
                            ? 'Monitor meal balances, edit customer details, addresses, and meal package credits.'
                            : '监控顾客剩余餐券余额、修改会员地址、登录信息及套餐详情。'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenOrderGenerator()}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                          title="Generate a specific meal package order with confirmed payment for a customer"
                        >
                          <Package className="w-4 h-4" />
                          <span>{language === 'en' ? 'Generate Package Order' : '生成专属套餐订单'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setIsReceiptsLedgerOpen(true)}
                          className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                          title="View all issued official receipts and payment records"
                        >
                          <Receipt className="w-4 h-4" />
                          <span>{language === 'en' ? 'Receipts Ledger' : '正式收据总表'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleExportMembersExcel(filteredMembers)}
                          className="px-3.5 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer"
                          title="Export customer meal package orders and member accounts to Excel"
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                          <span>{language === 'en' ? 'Export Members (.xlsx)' : '导出会员与套餐 (.xlsx)'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleExportMembersCSV(filteredMembers)}
                          className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-stone-200"
                          title="Export CSV"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>CSV</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setIsAddingMember(true)}
                          className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{language === 'en' ? 'Register Customer Package' : '录入新会员套餐'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Quick Stats Pills */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3 bg-white rounded-2xl border border-stone-200 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                          <Users className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs text-stone-500 block">Total Registered Customers</span>
                          <span className="font-heading font-black text-lg text-stone-900">{activeMembersList.length} Members</span>
                        </div>
                      </div>

                      <div className="p-3 bg-white rounded-2xl border border-stone-200 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                          <Package className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs text-stone-500 block">Active Package Plans</span>
                          <span className="font-heading font-black text-lg text-stone-900">
                            {activeMembersList.filter((m) => (m.activePackage?.remainingMeals || 0) > 0).length} Active
                          </span>
                        </div>
                      </div>

                      <div className="p-3 bg-white rounded-2xl border border-stone-200 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                          <Utensils className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs text-stone-500 block">Remaining Meals in Circulation</span>
                          <span className="font-heading font-black text-lg text-stone-900">{totalMealsInCirculation} Meals</span>
                        </div>
                      </div>
                    </div>

                    {/* =========================================================
                        PACKAGE SUBSCRIPTIONS & SIGN-UP ORDERS (AWAITING ADMIN CONFIRMATION)
                        ========================================================= */}
                    {(() => {
                      const pendingPackageOrders = activeRedemptionsList.filter((r) => {
                        if (r.orderType !== 'Package Subscription') return false;
                        if (r.adminConfirmed === true) return false;
                        const cleanRPhone = (r.memberPhone || '').replace(/\D/g, '');
                        const matched = activeMembersList.find(
                          (m) =>
                            (cleanRPhone && (m.phone || '').replace(/\D/g, '') === cleanRPhone) ||
                            m.id === r.memberId
                        );
                        if (!matched) return true;
                        const memberPendingOrders = getPendingPackageOrders(matched);
                        // If member has a matching pending packageOrder by orderNumber, keep it in queue!
                        if (r.orderNumber && memberPendingOrders.some((po) => po.orderNumber === r.orderNumber)) {
                          return true;
                        }
                        if (memberPendingOrders.length > 0) return true;
                        if (matched.activePackage?.adminConfirmed === true) return false;
                        return true;
                      });

                      const unconfirmedMembersList = activeMembersList.filter(
                        (m) =>
                          !m.activePackage ||
                          m.activePackage.adminConfirmed === false ||
                          getPendingPackageOrders(m).length > 0
                      );

                      const defaultPlan: MealPlan =
                        packages.find((p) => p.id === 'duo-2-person') ||
                        packages[0] || {
                          id: 'duo-2-person',
                          title: '2-Person Duo Meal Plan',
                          titleZh: '双人餐食配套',
                          tagline: 'Balanced duo meal subscription',
                          taglineZh: '双人均衡健康餐配套',
                          persons: 2,
                          days: 20,
                          validityDays: 30,
                          mealsTotal: 20,
                          mealsPerDay: 1,
                          deliveryAddressesMax: 2,
                          pricePerMeal: 19.9,
                          totalPrice: 398,
                          bestFor: 'Couples & working partners',
                          bestForZh: '情侣与双人家庭',
                          features: [],
                          featuresZh: [],
                          deliveryFrequency: 'Mon-Fri',
                          deliveryFrequencyZh: '周一至周五',
                          color: 'emerald',
                        };

                      const combinedPending: MealRedemption[] = [
                        ...pendingPackageOrders,
                        ...unconfirmedMembersList
                          .filter((m) => {
                            const cleanMPhone = (m.phone || '').replace(/\D/g, '');
                            return !pendingPackageOrders.some(
                              (p) => cleanMPhone && (p.memberPhone || '').replace(/\D/g, '') === cleanMPhone
                            );
                          })
                          .map((m): MealRedemption => {
                            const cleanMPhone = (m.phone || '').replace(/\D/g, '');
                            const latestPendingLot = getPendingPackageOrders(m).slice(-1)[0];
                            const selectedPlanId =
                              pendingPlanSelectionByPhone[cleanMPhone] ||
                              latestPendingLot?.planId ||
                              m.activePackage?.planId ||
                              defaultPlan.id;
                            const chosenPlan =
                              packages.find((p) => p.id === selectedPlanId) || defaultPlan;
                            const lotPricing = latestPendingLot
                              ? resolvePackageOrderPricing(latestPendingLot, packages)
                              : null;

                            return {
                              id: `sub-${m.phone}`,
                              orderNumber: latestPendingLot?.orderNumber || m.activePackage?.signupOrderNo || `REG-${cleanMPhone.slice(-6) || m.id}`,
                              orderType: 'Package Subscription' as const,
                              memberId: m.id,
                              memberName: m.name,
                              memberPhone: m.phone,
                              deliveryDate: latestPendingLot?.purchasedDate || m.activePackage?.purchasedDate || getTodayStr(),
                              deliverySlot: latestPendingLot?.deliverySlot || m.activePackage?.deliverySlot || 'Lunch (10:00 AM – 2:00 PM)',
                              deliveryAddress: m.address,
                              area: m.area,
                              postalCode: m.postalCode,
                              mealId: latestPendingLot?.planId || m.activePackage?.planId || chosenPlan.id,
                              mealName: latestPendingLot?.planName || m.activePackage?.planName || chosenPlan.title,
                              mealNameZh: latestPendingLot?.planNameZh || m.activePackage?.planNameZh || chosenPlan.titleZh,
                              mealImage: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80',
                              quantity: 1,
                              totalAmount: lotPricing?.totalPrice ?? m.activePackage?.price ?? chosenPlan.totalPrice,
                              isUpsized: Boolean(lotPricing?.isUpsized || m.activePackage?.isUpsized),
                              upsizePrice: lotPricing?.upsizePrice ?? m.activePackage?.upsizePrice ?? 0,
                              status: 'Pending' as const,
                              createdAt: latestPendingLot?.createdAt || m.registeredAt || getTodayStr(),
                              autoReplySent: false,
                              adminConfirmed: false,
                            };
                          }),
                      ];

                      if (combinedPending.length === 0) {
                        return (
                          <div className="bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/10 p-5 rounded-3xl border-2 border-emerald-400 shadow-sm space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black shadow-xs shrink-0">
                                  <CheckCircle className="w-5 h-5" />
                                </div>
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h4 className="font-heading font-black text-stone-950 text-base">
                                      {language === 'en'
                                        ? 'Package Subscriptions & Sign-Up Orders Awaiting Admin Confirmation'
                                        : '会员订购配套 / 套餐订阅开通申请 (待后台管理员确认)'}
                                    </h4>
                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                                      {language === 'en' ? 'All Confirmed ✓' : '全部已确认开通 ✓'}
                                    </span>
                                  </div>
                                  <p className="text-xs text-stone-600 mt-0.5">
                                    {language === 'en'
                                      ? 'All customer package subscriptions have been confirmed. Confirmed customers are automatically removed from this awaiting list and activated at the customer redeem portal.'
                                      : '所有顾客套餐订购均已审核确认开通！已确认客户已从此待办列表自动移除，并已在会员兑换前台全权开通选餐。'}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-emerald-500/10 p-5 rounded-3xl border-2 border-amber-400 shadow-md space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-300/70 pb-3">
                            <div className="flex items-center gap-2.5">
                              <div className="w-9 h-9 rounded-xl bg-amber-500 text-stone-950 flex items-center justify-center font-black shadow-xs shrink-0">
                                <Package className="w-5 h-5 text-stone-950" />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <h4 className="font-heading font-black text-stone-950 text-base">
                                    {language === 'en'
                                      ? 'Package Subscriptions & Sign-Up Orders Awaiting Admin Confirmation'
                                      : '会员订购配套 / 套餐订阅开通申请 (待后台管理员确认)'}
                                  </h4>
                                  <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-400 text-stone-950 animate-pulse border border-amber-500">
                                    {combinedPending.length} {language === 'en' ? 'Awaiting Confirmation' : '待确认'}
                                  </span>
                                </div>
                                <p className="text-xs text-stone-600 mt-0.5">
                                  {language === 'en'
                                    ? 'Confirm customer packages here. Once confirmed, they are immediately removed from this queue and unlocked at the customer redeem portal.'
                                    : '在此确认开通会员配套。确认后将立即从本待办列表移除，并在前台顾客选餐界面同步生效！'}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {combinedPending.map((pkgOrder) => {
                              const orderNo = pkgOrder.orderNumber || `CH-${pkgOrder.memberPhone || pkgOrder.id}`;
                              const cleanPkgPhone = (pkgOrder.memberPhone || '').replace(/\D/g, '');
                              const matchedMember = members.find(
                                (m) => (cleanPkgPhone && (m.phone || '').replace(/\D/g, '') === cleanPkgPhone) || m.id === pkgOrder.memberId
                              );
                              const isNewRegistrationOnly = !matchedMember?.activePackage && String(pkgOrder.id || '').startsWith('sub-');
                              const selectedPlanId =
                                pendingPlanSelectionByPhone[cleanPkgPhone] ||
                                matchedMember?.activePackage?.planId ||
                                pkgOrder.mealId ||
                                defaultPlan.id;
                              const chosenPlan =
                                packages.find((p) => p.id === selectedPlanId) || defaultPlan;

                              // Detect whether this pending subscription already includes Portion Upsize
                              const matchedPendingLot = matchedMember
                                ? getPendingPackageOrders(matchedMember).find(
                                    (po) => po.orderNumber === orderNo
                                  ) || getPendingPackageOrders(matchedMember).slice(-1)[0]
                                : undefined;
                              const detectedLotPricing = matchedPendingLot
                                ? resolvePackageOrderPricing(matchedPendingLot, packages)
                                : null;
                              const pkgOrderTotalNum = Number(pkgOrder.totalAmount || 0);
                              const defaultUpsizeAmt = Number(
                                chosenPlan.upsizePrice || (chosenPlan.mealsTotal || 20) * 5 || 100
                              );
                              const inferredUpsized = Boolean(
                                pkgOrder.isUpsized ||
                                  Number(pkgOrder.upsizePrice || 0) > 0 ||
                                  /upsize|加大分量/i.test(pkgOrder.mealName || '') ||
                                  /upsize|加大分量/i.test(pkgOrder.itemsSummary || '') ||
                                  (pkgOrderTotalNum > Number(chosenPlan.totalPrice || 0) + 0.01) ||
                                  detectedLotPricing?.isUpsized
                              );
                              const inferredUpsizeAmt =
                                Number(pkgOrder.upsizePrice || 0) > 0
                                  ? Number(pkgOrder.upsizePrice)
                                  : pkgOrderTotalNum > Number(chosenPlan.totalPrice || 0) + 0.01
                                  ? Number((pkgOrderTotalNum - Number(chosenPlan.totalPrice || 0)).toFixed(2))
                                  : detectedLotPricing && detectedLotPricing.upsizePrice > 0
                                  ? detectedLotPricing.upsizePrice
                                  : defaultUpsizeAmt;
                              const pendingUpsizeState = pendingUpsizeSelectionByPhone[cleanPkgPhone] || {
                                isUpsized: inferredUpsized,
                                upsizePrice: inferredUpsizeAmt,
                              };
                              const pendingBasePrice = Number(chosenPlan.totalPrice || 398);
                              const pendingFinalTotal = Number(
                                (
                                  pendingBasePrice +
                                  (pendingUpsizeState.isUpsized ? Math.max(0, pendingUpsizeState.upsizePrice) : 0)
                                ).toFixed(2)
                              );
                              const pendingPlanTitleEn = formatPlanTitleWithUpsize(
                                chosenPlan.title,
                                pendingUpsizeState.isUpsized,
                                'en'
                              );
                              const pendingPlanTitleZh = formatPlanTitleWithUpsize(
                                chosenPlan.titleZh || chosenPlan.title,
                                pendingUpsizeState.isUpsized,
                                'zh'
                              );

                              const handleConfirmPackage = () => {
                                const memberToUpdate = matchedMember || members.find(
                                  (m) => (cleanPkgPhone && (m.phone || '').replace(/\D/g, '') === cleanPkgPhone) || m.id === pkgOrder.memberId
                                );

                                if (memberToUpdate && onUpdateMemberAccount) {
                                  const hasCustomPlanChoice = Boolean(pendingPlanSelectionByPhone[cleanPkgPhone]);
                                  const updated = confirmSpecificPackageOrder(
                                    memberToUpdate,
                                    orderNo,
                                    hasCustomPlanChoice || !memberToUpdate.activePackage ? chosenPlan : undefined,
                                    siteSettings.disabledDeliveryDates || [],
                                    {
                                      isUpsized: pendingUpsizeState.isUpsized,
                                      upsizePrice: pendingUpsizeState.isUpsized
                                        ? Math.max(0, pendingUpsizeState.upsizePrice)
                                        : 0,
                                    }
                                  );
                                  onUpdateMemberAccount(updated);
                                }
                                if (onUpdateRedemptionOrder && !String(pkgOrder.id || '').startsWith('sub-')) {
                                  onUpdateRedemptionOrder({
                                    ...pkgOrder,
                                    mealId: chosenPlan.id,
                                    mealName: pendingPlanTitleEn,
                                    mealNameZh: pendingPlanTitleZh,
                                    totalAmount: pendingFinalTotal,
                                    isUpsized: pendingUpsizeState.isUpsized,
                                    upsizePrice: pendingUpsizeState.isUpsized
                                      ? Math.max(0, pendingUpsizeState.upsizePrice)
                                      : 0,
                                    adminConfirmed: true,
                                    status: 'Delivered',
                                  });
                                }
                                triggerToast(
                                  language === 'en'
                                    ? `✓ Confirmed #${orderNo} (${pendingPlanTitleEn} · RM ${pendingFinalTotal.toFixed(0)})! ${pkgOrder.memberName} can now redeem meals.`
                                    : `✓ 已确认开通 #${orderNo} (${pendingPlanTitleZh} · RM ${pendingFinalTotal.toFixed(0)})！客户 ${pkgOrder.memberName} 现已可在前台选餐。`
                                );
                              };

                              const customerWaText = encodeURIComponent(
                                `Hi ${pkgOrder.memberName}! 👋\n\n` +
                                `Great news from *CHILL Healthy 潮轻食*! 🍱\n` +
                                `Your package subscription order *#${orderNo}* (${pendingPlanTitleZh || pendingPlanTitleEn}) has been officially *CONFIRMED & ACTIVATED* by admin! 🎉\n` +
                                (pendingUpsizeState.isUpsized
                                  ? `🔥 *Portion Upsized:* Base RM ${pendingBasePrice.toFixed(0)} + Upsize RM ${pendingUpsizeState.upsizePrice.toFixed(0)} = *Total RM ${pendingFinalTotal.toFixed(0)}*\n\n`
                                  : `💰 *Total Paid:* RM ${pendingFinalTotal.toFixed(0)}\n\n`) +
                                `You can now log into your Member Portal at *chill-healthy.com* (Login ID: ${pkgOrder.memberPhone}) to redeem your daily meals and select delivery dates.\n\n` +
                                `Delivery Slot: ${pkgOrder.deliverySlot}\n` +
                                `Address: ${pkgOrder.deliveryAddress}, ${pkgOrder.area} (${pkgOrder.postalCode})\n\n` +
                                `Thank you for choosing CHILL Healthy!`
                              );

                              return (
                                <div
                                  key={pkgOrder.id || orderNo}
                                  className="p-4 rounded-3xl border-2 transition-all flex flex-col justify-between space-y-3.5 shadow-sm bg-white border-amber-300 ring-2 ring-amber-400/20"
                                >
                                  <div className="space-y-2.5">
                                    {/* Header: Plan Name, Order No & Badges */}
                                    <div className="flex items-start justify-between gap-2 border-b border-stone-100 pb-2.5">
                                      <div>
                                        <h5 className="font-heading font-black text-sm sm:text-base text-stone-900 leading-tight">
                                          {pendingPlanTitleEn || pkgOrder.mealName || '2-Person Duo Meal Plan'}
                                        </h5>
                                        {(pendingPlanTitleZh || pkgOrder.mealNameZh) && (
                                          <p className="text-xs font-bold text-emerald-800">
                                            ({pendingPlanTitleZh || pkgOrder.mealNameZh})
                                          </p>
                                        )}
                                        <div className="flex items-center gap-1.5 mt-1">
                                          <span className="text-[10px] font-bold text-stone-500 uppercase">
                                            {isNewRegistrationOnly ? 'Reg ID:' : 'Order No:'}
                                          </span>
                                          <span className="font-mono font-black text-xs text-stone-900 bg-stone-100 px-2 py-0.5 rounded border border-stone-200">
                                            #{orderNo}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              navigator.clipboard.writeText(orderNo);
                                              triggerToast(`✓ Copied #${orderNo}`);
                                            }}
                                            className="p-1 text-stone-400 hover:text-stone-700 rounded cursor-pointer"
                                            title="Copy Order Number"
                                          >
                                            <Copy className="w-3 h-3" />
                                          </button>
                                        </div>
                                      </div>

                                      <div className="text-right flex flex-col items-end gap-1">
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                          isNewRegistrationOnly
                                            ? 'bg-blue-100 text-blue-900 border-blue-200'
                                            : 'bg-purple-100 text-purple-900 border-purple-200'
                                        }`}>
                                          {isNewRegistrationOnly
                                            ? (language === 'en' ? 'New Member Registration' : '新注册会员 (待开通配套)')
                                            : 'Package Subscription'}
                                        </span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                                          <Clock className="w-3 h-3 text-amber-700 animate-spin" />
                                          <span>Awaiting Admin Confirmation</span>
                                        </span>
                                      </div>
                                    </div>

                                    {/* Customer & Delivery Address Details */}
                                    <div className="text-xs space-y-1.5 bg-stone-50/80 p-3 rounded-2xl border border-stone-200">
                                      <p className="font-bold text-stone-900 flex items-center gap-1.5">
                                        <span className="text-stone-500 font-normal">Customer:</span>
                                        <span className="text-base text-stone-900 font-extrabold">{pkgOrder.memberName}</span>
                                        <span className="text-stone-400">·</span>
                                        <a
                                          href={`https://wa.me/60${pkgOrder.memberPhone.replace(/\D/g, '').replace(/^(60|0)/, '')}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-emerald-700 hover:text-emerald-800 font-bold inline-flex items-center gap-1 hover:underline"
                                        >
                                          <span>{pkgOrder.memberPhone}</span>
                                          <ExternalLink className="w-3 h-3" />
                                        </a>
                                      </p>

                                      <p className="text-stone-600 flex items-center gap-1.5 pt-0.5">
                                        <MapPin className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                        <span className="truncate">
                                          {pkgOrder.deliveryAddress}, {pkgOrder.area} ({pkgOrder.postalCode})
                                        </span>
                                      </p>

                                      <div className="pt-1.5">
                                        <label className="block text-[10px] font-extrabold uppercase tracking-wider text-stone-500 mb-1">
                                          {language === 'en' ? 'Package to Confirm & Activate:' : '选择要确认开通的套餐:'}
                                        </label>
                                        <select
                                          value={selectedPlanId}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            const nextPkg = packages.find((p) => p.id === val);
                                            setPendingPlanSelectionByPhone((prev) => ({
                                              ...prev,
                                              [cleanPkgPhone]: val,
                                            }));
                                            if (nextPkg) {
                                              setPendingUpsizeSelectionByPhone((prev) => ({
                                                ...prev,
                                                [cleanPkgPhone]: {
                                                  isUpsized: pendingUpsizeState.isUpsized,
                                                  upsizePrice: Number(nextPkg.upsizePrice || nextPkg.mealsTotal * 5 || 100),
                                                },
                                              }));
                                            }
                                          }}
                                          className="w-full px-2.5 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                        >
                                          {packages.map((p) => (
                                            <option key={p.id} value={p.id}>
                                              {p.title} ({p.titleZh}) — {p.mealsTotal} Meals · RM {p.totalPrice}
                                            </option>
                                          ))}
                                        </select>
                                      </div>

                                      {/* Portion Upsize Toggle & Price Breakdown inside Pending Confirmation */}
                                      <div className={`p-2.5 rounded-xl border transition-all space-y-1.5 ${
                                        pendingUpsizeState.isUpsized
                                          ? 'bg-amber-50 border-amber-400'
                                          : 'bg-white border-stone-200'
                                      }`}>
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <label className="inline-flex items-center gap-1.5 cursor-pointer font-extrabold text-[11px] text-stone-900">
                                            <input
                                              type="checkbox"
                                              checked={pendingUpsizeState.isUpsized}
                                              onChange={(e) => {
                                                setPendingUpsizeSelectionByPhone((prev) => ({
                                                  ...prev,
                                                  [cleanPkgPhone]: {
                                                    isUpsized: e.target.checked,
                                                    upsizePrice:
                                                      pendingUpsizeState.upsizePrice > 0
                                                        ? pendingUpsizeState.upsizePrice
                                                        : defaultUpsizeAmt,
                                                  },
                                                }));
                                              }}
                                              className="w-3.5 h-3.5 rounded text-amber-600 accent-amber-600"
                                            />
                                            <span>
                                              🔥 {language === 'en' ? 'Portion Upsize (+RM)' : '加大分量升级 (+RM)'}
                                            </span>
                                          </label>
                                          {pendingUpsizeState.isUpsized && (
                                            <div className="flex items-center gap-1">
                                              <span className="text-[10px] font-bold text-amber-900">+RM</span>
                                              <input
                                                type="number"
                                                min="0"
                                                step="1"
                                                value={pendingUpsizeState.upsizePrice}
                                                onChange={(e) => {
                                                  setPendingUpsizeSelectionByPhone((prev) => ({
                                                    ...prev,
                                                    [cleanPkgPhone]: {
                                                      isUpsized: true,
                                                      upsizePrice: Math.max(0, parseFloat(e.target.value) || 0),
                                                    },
                                                  }));
                                                }}
                                                className="w-20 px-2 py-0.5 rounded-lg border border-amber-400 bg-white text-xs font-black text-amber-950 font-mono"
                                              />
                                            </div>
                                          )}
                                        </div>
                                        <div className="text-[11px] font-mono font-extrabold text-stone-800 flex items-center justify-between">
                                          <span>
                                            {pendingUpsizeState.isUpsized
                                              ? `RM ${pendingBasePrice.toFixed(0)} + RM ${pendingUpsizeState.upsizePrice.toFixed(0)} Upsize`
                                              : `Base Plan RM ${pendingBasePrice.toFixed(0)}`}
                                          </span>
                                          <span className={pendingUpsizeState.isUpsized ? 'text-amber-900 bg-amber-200 px-2 py-0.5 rounded-md' : 'text-emerald-800'}>
                                            Total: RM {pendingFinalTotal.toFixed(0)}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-2 pt-1">
                                        <span className="text-[11px] font-bold bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-md border border-emerald-200">
                                          📅 {chosenPlan.mealsTotal || 20} Meals ({chosenPlan.validityDays || 30} Days)
                                        </span>
                                        <span className="text-[11px] font-bold bg-amber-50 text-amber-800 px-2 py-0.5 rounded-md border border-amber-200">
                                          ⏰ {pkgOrder.deliverySlot || 'Lunch (10:00 AM – 2:00 PM)'}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Action Controls: Confirmation Button */}
                                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-stone-100">
                                    <button
                                      type="button"
                                      onClick={handleConfirmPackage}
                                      className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
                                    >
                                      <CheckCircle className="w-4 h-4" />
                                      <span>
                                        {language === 'en'
                                          ? 'Confirm & Allow Customer to Redeem Meal'
                                          : '确认开通配套 (从待办移除并允许顾客选餐)'}
                                      </span>
                                    </button>

                                    <a
                                      href={`https://wa.me/60${pkgOrder.memberPhone.replace(/\D/g, '').replace(/^(60|0)/, '')}?text=${customerWaText}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => {
                                        if (onUpdateRedemptionOrder) {
                                          onUpdateRedemptionOrder({ ...pkgOrder, autoReplySent: true });
                                        }
                                      }}
                                      className="py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                                      title="Send WhatsApp confirmation to customer"
                                    >
                                      <MessageCircle className="w-4 h-4" />
                                      <span>WhatsApp</span>
                                    </a>

                                    {onDeleteMemberAccount && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onDeleteMemberAccount(pkgOrder.memberId || pkgOrder.memberPhone);
                                          if (onDeleteRedemptionOrder && pkgOrder.id) {
                                            onDeleteRedemptionOrder(pkgOrder.id, 'Deleted pending package order');
                                          }
                                          triggerToast(`✓ Deleted pending order & account for ${pkgOrder.memberName}`);
                                        }}
                                        className="p-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 transition-colors cursor-pointer"
                                        title="Delete Pending Subscription & Account"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Filter & Search Toolbar */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white p-3 rounded-2xl border border-stone-200">
                      {/* Search */}
                      <div className="relative">
                        <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder={language === 'en' ? 'Search name, phone, address...' : '搜索姓名、手机、地址...'}
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          className="w-full pl-9 pr-7 py-2 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        />
                        {memberSearch && (
                          <button
                            type="button"
                            onClick={() => setMemberSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 text-xs"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      {/* Package Balance Status Filter */}
                      <div className="flex items-center gap-2">
                        <Package className="w-4 h-4 text-stone-400 shrink-0" />
                        <select
                          value={memberStatusFilter}
                          onChange={(e) =>
                            setMemberStatusFilter(e.target.value as 'all' | 'active' | 'exhausted' | 'low')
                          }
                          className="w-full py-2 px-2.5 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none cursor-pointer bg-stone-50/50 font-bold"
                        >
                          <option value="all">{language === 'en' ? 'All Package Statuses' : '所有套餐状态'}</option>
                          <option value="active">{language === 'en' ? 'Active Packages (>0 Meals)' : '有效套餐 (>0餐)'}</option>
                          <option value="low">{language === 'en' ? 'Low Balance (≤3 Meals Left)' : '余额偏低 (≤3餐)'}</option>
                          <option value="exhausted">{language === 'en' ? 'Exhausted (0 Meals Left)' : '已用尽 (0餐剩余)'}</option>
                        </select>
                      </div>

                      {/* Area Filter */}
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-stone-400 shrink-0" />
                        <select
                          value={memberAreaFilter}
                          onChange={(e) => setMemberAreaFilter(e.target.value)}
                          className="w-full py-2 px-2.5 text-xs rounded-xl border border-stone-200 focus:ring-2 focus:ring-emerald-600 focus:outline-none cursor-pointer bg-stone-50/50"
                        >
                          <option value="all">{language === 'en' ? 'All Delivery Areas' : '全部配送地区'}</option>
                          {uniqueAreas.map((area) => (
                            <option key={area} value={area}>
                              📍 {area}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Filter stats count & reset */}
                      <div className="flex items-center justify-between px-3 py-2 bg-stone-50 rounded-xl border border-stone-200 text-xs">
                        <span className="font-bold text-stone-600">
                          {language === 'en' ? 'Showing:' : '显示：'}{' '}
                          <span className="text-emerald-700 font-extrabold">{filteredMembers.length}</span> / {members.length}
                        </span>
                        {(memberSearch || memberStatusFilter !== 'all' || memberAreaFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setMemberSearch('');
                              setMemberStatusFilter('all');
                              setMemberAreaFilter('all');
                            }}
                            className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 underline cursor-pointer"
                          >
                            {language === 'en' ? 'Reset Filters' : '重置筛选'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Customer Member Cards */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 lg:gap-5">
                      {filteredMembers.map((mem) => {
                        const isPassRevealed = revealedMemberPasswords[mem.id] || false;
                        const memberOrders = getMemberPackageOrders(mem);
                        const suspendedDates = siteSettings.disabledDeliveryDates || [];
                        const openOrders = memberOrders.filter(
                          (o) => !o.isBurned && o.remainingMeals > 0
                        );
                        const remaining = mem.activePackage?.remainingMeals || 0;
                        const total = mem.activePackage?.totalMeals || 0;

                        return (
                          <div
                            key={mem.id}
                            className="p-4 rounded-3xl border border-stone-200 bg-white shadow-2xs space-y-3.5 hover:border-emerald-300 transition-all flex flex-col justify-between"
                          >
                            <div className="space-y-3">
                              {/* Top row: Name, Login ID & Badge */}
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <h5 className="font-bold text-base text-stone-900 flex items-center gap-2">
                                    <span>{mem.name}</span>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                      Member
                                    </span>
                                  </h5>
                                  <p className="text-xs text-stone-500 flex items-center gap-1.5 mt-0.5">
                                    <span className="font-mono font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded-md text-[11px]">
                                      Login ID: {mem.phone}
                                    </span>
                                    {mem.memberNumber && (
                                      <span className="text-stone-400 text-[11px]">({mem.memberNumber})</span>
                                    )}
                                  </p>
                                </div>

                                <div className="text-right">
                                  <span className="text-xs text-stone-400 block text-[10px]">
                                    {openOrders.length > 1 ? 'Total Available' : 'Meal Balance'}
                                  </span>
                                  {openOrders.length > 1 ? (
                                    <div>
                                      <span className="font-heading font-black text-emerald-800 text-base">
                                        {remaining} Meals
                                      </span>
                                      <span className="block text-[10px] font-bold text-emerald-700">
                                        {openOrders.length} Plans ({openOrders.map((o) => o.remainingMeals).join(' + ')})
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="font-heading font-black text-emerald-800 text-base">
                                      {remaining} / {total}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Login Password row (viewable by admin) */}
                              <div className="flex items-center justify-between px-3 py-2 bg-stone-50 rounded-xl text-xs border border-stone-200/80">
                                <div className="flex items-center gap-1.5 text-stone-600">
                                  <Lock className="w-3.5 h-3.5 text-stone-400" />
                                  <span className="font-medium">Password:</span>
                                  <span className="font-mono font-bold text-stone-900">
                                    {isPassRevealed ? mem.password || '123456' : '••••••••'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => togglePasswordReveal(mem.id)}
                                  className="text-[11px] text-emerald-700 hover:text-emerald-900 font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  {isPassRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                  <span>{isPassRevealed ? 'Hide' : 'Reveal'}</span>
                                </button>
                              </div>

                              {/* Separate Plan Orders Card (FIFO Traceability: Remaining Balance & Effective Date per Purchase) */}
                              {(() => {
                                return (
                                  <div className="bg-emerald-50/50 p-3 rounded-2xl border border-emerald-100 text-xs space-y-2">
                                    <div className="flex justify-between items-center text-stone-700">
                                      <span className="font-bold text-stone-600 text-[11px] flex items-center gap-1">
                                        <Layers className="w-3.5 h-3.5 text-emerald-700" />
                                        <span>
                                          {memberOrders.length > 1
                                            ? language === 'en'
                                              ? `Separate Plan Orders (${memberOrders.length} Purchases · FIFO)`
                                              : `分单套餐追踪（共 ${memberOrders.length} 笔订单 · 先进先出）`
                                            : language === 'en'
                                            ? 'Subscribed Plan Order'
                                            : '当前订阅套餐'}
                                        </span>
                                      </span>
                                      {memberOrders.length > 1 && (
                                        <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                                          FIFO Trace
                                        </span>
                                      )}
                                    </div>

                                    {memberOrders.length > 0 ? (
                                      <div className="space-y-2">
                                        {memberOrders.map((order, orderIdx) => {
                                          const orderExpiry = getEffectivePackageExpiry(order, suspendedDates);
                                          const status = getPackageOrderStatus(order, suspendedDates);
                                          const effDate = order.effectiveDate || order.firstRedeemedDate;
                                          const isOldestOpen =
                                            openOrders.length > 0 && openOrders[0].id === order.id;

                                          const statusBadge =
                                            status === 'pending'
                                              ? {
                                                  label: language === 'en' ? 'Pending Confirm' : '待后台确认',
                                                  cls: 'bg-amber-100 text-amber-900 border-amber-300',
                                                }
                                              : status === 'active'
                                              ? {
                                                  label: isOldestOpen
                                                    ? language === 'en'
                                                      ? 'Active · Consuming'
                                                      : '生效中 · 优先扣餐'
                                                    : language === 'en'
                                                    ? 'Active'
                                                    : '生效中',
                                                  cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
                                                }
                                              : status === 'queued'
                                              ? {
                                                  label: language === 'en' ? 'Queued · New Plan' : '已确认 · 排队待生效',
                                                  cls: 'bg-sky-100 text-sky-900 border-sky-300',
                                                }
                                              : status === 'completed'
                                              ? {
                                                  label: language === 'en' ? 'Completed (0 left)' : '已用完',
                                                  cls: 'bg-stone-200 text-stone-700 border-stone-300',
                                                }
                                              : {
                                                  label: language === 'en' ? 'Expired' : '已到期',
                                                  cls: 'bg-red-100 text-red-800 border-red-300',
                                                };

                                          const ordPricing = resolvePackageOrderPricing(order, packages);

                                          return (
                                            <div
                                              key={order.id}
                                              className={`p-2.5 rounded-xl border text-[11px] space-y-1.5 ${
                                                status === 'pending'
                                                  ? 'bg-amber-50/90 border-amber-300'
                                                  : status === 'completed' || status === 'expired'
                                                  ? 'bg-stone-50/80 border-stone-200 opacity-85'
                                                  : ordPricing.isUpsized
                                                  ? 'bg-amber-50/40 border-amber-300 shadow-2xs'
                                                  : 'bg-white border-emerald-200 shadow-2xs'
                                              }`}
                                            >
                                              <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                  <div className="flex flex-wrap items-center gap-1">
                                                    <span className="font-mono font-black text-[10px] text-stone-500">
                                                      #{orderIdx + 1}
                                                    </span>
                                                    <span className="font-bold text-stone-900 truncate">
                                                      {order.planName}
                                                    </span>
                                                    {order.orderNumber && (
                                                      <span className="font-mono text-[9px] font-bold bg-stone-100 text-stone-700 px-1.5 py-0.5 rounded border border-stone-200">
                                                        {order.orderNumber}
                                                      </span>
                                                    )}
                                                  </div>
                                                  <div className="flex flex-wrap items-center gap-1 mt-1">
                                                    <span
                                                      className={`inline-block text-[9px] font-extrabold px-1.5 py-0.5 rounded-md border ${statusBadge.cls}`}
                                                    >
                                                      {statusBadge.label}
                                                    </span>
                                                    {ordPricing.isUpsized && (
                                                      <span className="inline-block text-[9px] font-black px-1.5 py-0.5 rounded-md bg-gradient-to-r from-amber-400 to-orange-400 text-stone-950 border border-amber-500">
                                                        🔥 {language === 'en' ? 'UPSIZED' : '加大分量'}
                                                      </span>
                                                    )}
                                                  </div>
                                                </div>
                                                <div className="text-right shrink-0">
                                                  <span className="text-[9px] text-stone-400 block leading-none">
                                                    Balance
                                                  </span>
                                                  <span className="font-heading font-black text-sm text-emerald-900">
                                                    {order.remainingMeals} / {order.totalMeals}
                                                  </span>
                                                </div>
                                              </div>

                                              {/* Plan Price & Upsize Breakdown Bar + Quick Upsize Action */}
                                              <div className={`flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-[10px] ${
                                                ordPricing.isUpsized
                                                  ? 'bg-amber-100/80 border-amber-300 text-amber-950'
                                                  : 'bg-stone-50 border-stone-200 text-stone-700'
                                              }`}>
                                                <span className="font-mono font-extrabold">
                                                  {ordPricing.isUpsized
                                                    ? `RM ${ordPricing.basePrice.toFixed(0)} + RM ${ordPricing.upsizePrice.toFixed(0)} Upsize = Total RM ${ordPricing.totalPrice.toFixed(0)}`
                                                    : `Plan Total: RM ${ordPricing.totalPrice.toFixed(0)}`}
                                                </span>
                                                {onUpdateMemberAccount && (
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      setUpsizeModalTarget({
                                                        member: mem,
                                                        order,
                                                        isUpsized: true,
                                                        basePrice: ordPricing.basePrice,
                                                        upsizePrice:
                                                          ordPricing.upsizePrice > 0
                                                            ? ordPricing.upsizePrice
                                                            : ordPricing.defaultUpsizePrice,
                                                        note: '',
                                                      })
                                                    }
                                                    className={`px-2 py-0.5 rounded-md font-extrabold text-[10px] transition-all cursor-pointer border ${
                                                      ordPricing.isUpsized
                                                        ? 'bg-white hover:bg-amber-50 text-amber-900 border-amber-400'
                                                        : 'bg-amber-500 hover:bg-amber-600 text-stone-950 border-amber-600 shadow-2xs'
                                                    }`}
                                                    title={
                                                      language === 'en'
                                                        ? 'Upsize this plan order (e.g. +RM100) and sync to Back Office & Customer Portal'
                                                        : '为此订单升级加大分量（例如 +RM100）并同步至后台与客户门户'
                                                    }
                                                  >
                                                    {ordPricing.isUpsized
                                                      ? language === 'en'
                                                        ? '✎ Edit Upsize'
                                                        : '✎ 修改加大'
                                                      : language === 'en'
                                                      ? `⚡ Upsize (+RM${ordPricing.defaultUpsizePrice.toFixed(0)})`
                                                      : `⚡ 加大升级 (+RM${ordPricing.defaultUpsizePrice.toFixed(0)})`}
                                                  </button>
                                                )}
                                              </div>

                                              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-1 border-t border-stone-100 text-[10px] text-stone-600">
                                                <span>
                                                  Purchased:{' '}
                                                  <strong className="text-stone-800">
                                                    {order.purchasedDate || 'Recent'}
                                                  </strong>
                                                </span>
                                                <span className="text-right">
                                                  Effective:{' '}
                                                  <strong
                                                    className={
                                                      effDate ? 'text-emerald-800' : 'text-amber-700'
                                                    }
                                                  >
                                                    {effDate || 'Pending 1st meal'}
                                                  </strong>
                                                </span>
                                                <span className="col-span-2 flex items-center justify-between">
                                                  <span>
                                                    Validity: <strong>{order.validityDays} workdays</strong>
                                                  </span>
                                                  <span
                                                    className={`font-semibold ${
                                                      orderExpiry.isExpired
                                                        ? 'text-red-600'
                                                        : 'text-emerald-700'
                                                    }`}
                                                  >
                                                    {orderExpiry.isActivated
                                                      ? `Expires: ${orderExpiry.effectiveExpiryDate}`
                                                      : `Starts on 1st redemption`}
                                                  </span>
                                                </span>
                                              </div>

                                              {order.specialCaseExtension && (
                                                <div className="text-[10px] text-amber-900 font-extrabold bg-amber-100 border border-amber-300 px-2 py-1 rounded-lg flex items-center gap-1.5">
                                                  <Sparkles className="w-3 h-3 text-amber-600 shrink-0" />
                                                  <span>
                                                    Special Case: {order.specialCaseAdjustedExpiryDate || order.expiryDate}
                                                    {order.specialCaseNotes ? ` (${order.specialCaseNotes})` : ''}
                                                  </span>
                                                </div>
                                              )}

                                              {order.autoRevivedMeals ? (
                                                <div className="text-[10px] text-amber-700 font-bold bg-amber-100/70 px-2 py-0.5 rounded-md">
                                                  🎉 Includes {order.autoRevivedMeals} auto-revived meals
                                                </div>
                                              ) : null}

                                              {order.adminConfirmed === false && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    if (onUpdateMemberAccount) {
                                                      const updated = confirmSpecificPackageOrder(
                                                        mem,
                                                        order.orderNumber || order.id,
                                                        undefined,
                                                        suspendedDates
                                                      );
                                                      onUpdateMemberAccount(updated);
                                                    }
                                                    triggerToast(
                                                      `✓ Confirmed plan order #${orderIdx + 1} (${order.planName}) for ${mem.name}!`
                                                    );
                                                  }}
                                                  className="w-full py-1.5 px-2 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[10px] rounded-lg shadow-xs flex items-center justify-center gap-1 cursor-pointer"
                                                >
                                                  <CheckCircle className="w-3 h-3" />
                                                  <span>
                                                    {language === 'en'
                                                      ? `Confirm Plan Order #${orderIdx + 1} (${order.totalMeals} Meals)`
                                                      : `确认开通第 ${orderIdx + 1} 笔套餐 (${order.totalMeals} 餐)`}
                                                  </span>
                                                </button>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <div className="mt-2 p-2.5 rounded-xl bg-amber-100/90 border border-amber-300 text-amber-950 text-[11px] space-y-2">
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold flex items-center gap-1 text-amber-900">
                                            <Clock className="w-3.5 h-3.5 text-amber-700 animate-spin" />
                                            <span>{language === 'en' ? 'New Registration · Awaiting Package' : '新注册会员 · 待开通套餐'}</span>
                                          </span>
                                        </div>
                                        <select
                                          value={
                                            pendingPlanSelectionByPhone[(mem.phone || '').replace(/\D/g, '')] ||
                                            packages[0]?.id ||
                                            'duo-2-person'
                                          }
                                          onChange={(e) => {
                                            const cleanP = (mem.phone || '').replace(/\D/g, '');
                                            setPendingPlanSelectionByPhone((prev) => ({
                                              ...prev,
                                              [cleanP]: e.target.value,
                                            }));
                                          }}
                                          className="w-full px-2 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-stone-900"
                                        >
                                          {packages.map((p) => (
                                            <option key={p.id} value={p.id}>
                                              {p.title} ({p.mealsTotal} Meals · RM {p.totalPrice})
                                            </option>
                                          ))}
                                        </select>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (onUpdateMemberAccount) {
                                              const cleanP = (mem.phone || '').replace(/\D/g, '');
                                              const selId =
                                                pendingPlanSelectionByPhone[cleanP] ||
                                                packages[0]?.id ||
                                                'duo-2-person';
                                              const chosen =
                                                packages.find((p) => p.id === selId) ||
                                                packages[0];
                                              const planTitle = chosen?.title || '2-Person Duo Meal Plan';
                                              const planTitleZh = chosen?.titleZh || '双人餐食配套';
                                              const planMeals = Number(chosen?.mealsTotal || 20);
                                              const planValidity = Number(chosen?.validityDays || 30);
                                              const planPrice = Number(chosen?.totalPrice || 398);
                                              const nowIsoAssign = new Date().toISOString();
                                              const updated = addSeparatePackageOrderToMember(
                                                mem,
                                                {
                                                  id: `pkg-reg-${cleanP.slice(-6) || mem.id}-${Date.now().toString().slice(-4)}`,
                                                  orderNumber: `REG-${cleanP.slice(-6) || mem.id}`,
                                                  planId: chosen?.id || 'duo-2-person',
                                                  planName: planTitle,
                                                  planNameZh: planTitleZh,
                                                  totalMeals: planMeals,
                                                  remainingMeals: planMeals,
                                                  purchasedDate: getTodayStr(),
                                                  expiryDate: '',
                                                  validityDays: planValidity,
                                                  isActivated: false,
                                                  adminConfirmed: true,
                                                  adminConfirmedAt: nowIsoAssign,
                                                  deliverySlot: 'Lunch (10:00 AM – 2:00 PM)',
                                                  isBurned: false,
                                                  price: planPrice,
                                                  createdAt: nowIsoAssign,
                                                },
                                                suspendedDates
                                              );
                                              onUpdateMemberAccount(updated);
                                              triggerToast(`✓ Confirmed & Activated ${planTitle} for ${mem.name}!`);
                                            }
                                          }}
                                          className="w-full py-1.5 px-2 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-[10px] rounded-lg shadow-xs flex items-center justify-center gap-1 cursor-pointer"
                                        >
                                          <CheckCircle className="w-3 h-3" />
                                          <span>{language === 'en' ? 'Confirm & Allow Meal Redemption' : '确认开通配套 (开通选餐权限)'}</span>
                                        </button>
                                      </div>
                                    )}
                                    {mem.lastExpiredPackage && !mem.lastExpiredPackage.isRevived && mem.lastExpiredPackage.unredeemedMeals > 0 && (
                                      <div className="text-[10px] text-purple-700 font-medium bg-purple-50 p-1.5 rounded-lg border border-purple-200">
                                        ✨ {mem.lastExpiredPackage.unredeemedMeals} unredeemed meals from expired {mem.lastExpiredPackage.planName} can be auto-revived upon subscribing to the same plan.
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* Delivery Addresses */}
                              <div className="text-[11px] text-stone-600 space-y-1 bg-stone-50/70 p-2.5 rounded-xl border border-stone-200/70">
                                <p className="truncate">
                                  <span className="font-bold text-emerald-800">Primary (Addr 1):</span> {mem.address}, {mem.area} {mem.postalCode}
                                </p>
                                {mem.address2 ? (
                                  <p className="truncate">
                                    <span className="font-bold text-emerald-700">Secondary (Addr 2):</span> {mem.address2}, {mem.area2 || mem.area} {mem.postalCode2 || ''}
                                  </p>
                                ) : (
                                  <p className="text-stone-400 italic">Secondary address: None configured</p>
                                )}
                                {mem.dietaryPreferences && (
                                  <p className="text-amber-800 font-medium truncate pt-1 border-t border-stone-200/60">
                                    <span className="font-bold">Dietary Notes:</span> {mem.dietaryPreferences}
                                  </p>
                                )}
                              </div>

                              {/* Customer Delivery Log (Real-Time Redeemed Meals Record) */}
                              {(() => {
                                const memPhoneNorm = normalizeMalaysianPhone(mem.phone || mem.memberNumber || mem.id || '');
                                const memberDeliveryLog = activeRedemptionsList.filter((r) => {
                                  if (!r || r.orderType === 'Package Subscription') return false;
                                  const rPhoneNorm = normalizeMalaysianPhone(r.memberPhone || r.memberId || '');
                                  return (
                                    r.memberId === mem.id ||
                                    (memPhoneNorm && rPhoneNorm && memPhoneNorm === rPhoneNorm)
                                  );
                                });

                                return (
                                  <div className="bg-stone-50/90 p-2.5 rounded-xl border border-stone-200/80 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-extrabold text-stone-800 flex items-center gap-1.5">
                                        <Utensils className="w-3.5 h-3.5 text-emerald-700" />
                                        <span>
                                          {language === 'en' ? 'Customer Delivery Log' : '顾客订餐派送记录'}
                                        </span>
                                      </span>
                                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                        {memberDeliveryLog.length} {language === 'en' ? 'Redeemed' : '笔记录'}
                                      </span>
                                    </div>

                                    {memberDeliveryLog.length === 0 ? (
                                      <p className="text-[11px] text-stone-400 italic">
                                        {language === 'en'
                                          ? 'No meals redeemed yet.'
                                          : '暂无餐品兑换记录。'}
                                      </p>
                                    ) : (
                                      <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                                        {memberDeliveryLog.map((logItem) => (
                                          <div
                                            key={logItem.id}
                                            className="p-2 rounded-lg bg-white border border-stone-200/80 flex items-center justify-between gap-2 text-[11px]"
                                          >
                                            <div className="min-w-0 flex-1">
                                              <p className="font-bold text-stone-900 truncate">
                                                {logItem.quantity && logItem.quantity > 1 ? `${logItem.quantity}x ` : ''}
                                                {language === 'en' ? logItem.mealName : logItem.mealNameZh || logItem.mealName}
                                              </p>
                                              <p className="text-[10px] text-stone-500 flex items-center gap-1.5 mt-0.5">
                                                <span className="font-mono font-bold text-emerald-800">
                                                  #{logItem.orderNumber || logItem.id}
                                                </span>
                                                <span>·</span>
                                                <span>{logItem.deliveryDate}</span>
                                              </p>
                                            </div>
                                            <span
                                              className={`text-[9px] font-bold px-2 py-0.5 rounded-full shrink-0 border ${
                                                logItem.status === 'Delivered'
                                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                                  : logItem.status === 'Out for Delivery'
                                                  ? 'bg-sky-100 text-sky-800 border-sky-300'
                                                  : logItem.status === 'Prepping in Kitchen'
                                                  ? 'bg-amber-100 text-amber-800 border-amber-300'
                                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              }`}
                                            >
                                              {logItem.status}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>

                            {/* Bottom Controls: Quick Order Meal for Customer & Credit Adjustments & Edit & WhatsApp */}
                            <div className="space-y-2 pt-2 border-t border-stone-100">
                              <button
                                type="button"
                                onClick={() => handleOpenAdminMealOrderForMember(mem)}
                                className="w-full py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                                title="Place a meal redemption order on behalf of this customer (even after 5:00 PM cutoff for tomorrow)"
                              >
                                <Utensils className="w-3.5 h-3.5" />
                                <span>
                                  {language === 'en'
                                    ? 'Order Meal for Customer (Back Office)'
                                    : '后台代客点餐 (可代订明日餐点)'}
                                </span>
                              </button>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateMemberCredits(mem.id, 5);
                                    triggerToast(`✓ Added 5 meal credits to ${mem.name}`);
                                  }}
                                  className="flex-1 py-1 px-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold transition-colors cursor-pointer text-center"
                                  title="Add 5 meal credits"
                                >
                                  +5 Meals
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateMemberCredits(mem.id, 1);
                                    triggerToast(`✓ Added 1 meal credit to ${mem.name}`);
                                  }}
                                  className="flex-1 py-1 px-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-[11px] font-bold transition-colors cursor-pointer text-center"
                                  title="Add 1 meal credit"
                                >
                                  +1 Meal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateMemberCredits(mem.id, -1);
                                    triggerToast(`✓ Deducted 1 meal credit from ${mem.name}`);
                                  }}
                                  className="py-1 px-2.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[11px] font-bold transition-colors cursor-pointer text-center"
                                  title="Deduct 1 meal credit"
                                >
                                  -1 Meal
                                </button>
                              </div>

                              {/* Official Receipt Status / Quick View */}
                              {mem.officialReceipts && mem.officialReceipts.length > 0 && (
                                <div className="p-2 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <Receipt className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                    <span className="font-mono text-[11px] font-bold text-stone-800 truncate">
                                      {mem.officialReceipts[0].receiptNumber}
                                    </span>
                                    <span className="text-[10px] font-extrabold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded shrink-0">
                                      RM {mem.officialReceipts[0].totalAmount.toFixed(2)} (PAID)
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenReceiptForMember(mem, mem.officialReceipts![0])}
                                    className="px-2 py-0.5 rounded-lg bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 text-[10px] font-bold shrink-0 transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                    title="View or print official receipt"
                                  >
                                    <Printer className="w-3 h-3 text-stone-500" />
                                    <span>{language === 'en' ? 'View / Print' : '查看/打印'}</span>
                                  </button>
                                </div>
                              )}

                              {/* Back Office Package Order & Receipt Generation Buttons */}
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleOpenOrderGenerator(mem)}
                                  className="py-2 px-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                                  title="Generate specific package meal order for this customer"
                                >
                                  <Package className="w-3.5 h-3.5" />
                                  <span className="truncate">{language === 'en' ? 'Generate Order' : '生成专属订单'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenReceiptForMember(mem)}
                                  className="py-2 px-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                                  title="Issue official receipt upon payment confirmation"
                                >
                                  <Receipt className="w-3.5 h-3.5" />
                                  <span className="truncate">{language === 'en' ? 'Issue Receipt' : '开具正式收据'}</span>
                                </button>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMember(JSON.parse(JSON.stringify(mem)))}
                                  className="flex-1 py-2 px-3 rounded-xl bg-stone-900 hover:bg-black text-emerald-400 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                  <span>{language === 'en' ? 'Edit Customer Info' : '修改会员信息'}</span>
                                </button>

                                <a
                                  href={buildWhatsAppUrl(
                                    mem.phone,
                                    `Hi ${mem.name}, this is CHILL Healthy Kitchen regarding your meal package (Remaining balance: ${remaining} meals).`
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="py-2 px-3 rounded-xl bg-[#25D366]/15 hover:bg-[#25D366]/25 text-emerald-800 font-bold text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer border border-[#25D366]/30"
                                  title="WhatsApp Customer"
                                >
                                  <Phone className="w-3.5 h-3.5 text-[#25D366]" />
                                  <span className="hidden sm:inline">WhatsApp</span>
                                </a>

                                {onDeleteMemberAccount && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteMemberAccount(mem.id);
                                      triggerToast(`✓ Deleted member ${mem.name} (Synchronized across all devices)`);
                                    }}
                                    className="p-2 rounded-xl bg-stone-100 hover:bg-red-50 text-stone-400 hover:text-red-600 transition-colors cursor-pointer"
                                    title="Delete Member"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* MODAL 0: UPSIZE PLAN ORDER (e.g. RM 398 + RM 100 Upsize = Total RM 498) */}
                    {upsizeModalTarget && (() => {
                      const liveBase = Math.max(0, Number(upsizeModalTarget.basePrice || 0));
                      const liveUpsize = upsizeModalTarget.isUpsized
                        ? Math.max(0, Number(upsizeModalTarget.upsizePrice || 0))
                        : 0;
                      const liveTotal = Number((liveBase + liveUpsize).toFixed(2));

                      const handleSaveUpsize = (e: React.FormEvent) => {
                        e.preventDefault();
                        if (!onUpdateMemberAccount) return;
                        const updatedMember = applyUpsizeToPackageOrder(
                          upsizeModalTarget.member,
                          upsizeModalTarget.order.id,
                          {
                            isUpsized: upsizeModalTarget.isUpsized,
                            basePrice: liveBase,
                            upsizePrice: liveUpsize,
                            note: upsizeModalTarget.note.trim() || undefined,
                          },
                          siteSettings.disabledDeliveryDates || []
                        );
                        onUpdateMemberAccount(updatedMember);
                        triggerToast(
                          upsizeModalTarget.isUpsized
                            ? language === 'en'
                              ? `✓ Upsized ${upsizeModalTarget.member.name} (${upsizeModalTarget.member.phone}): RM ${liveBase.toFixed(0)} + RM ${liveUpsize.toFixed(0)} = Total RM ${liveTotal.toFixed(0)} (Synced to Customer Portal!)`
                              : `✓ 已为 ${upsizeModalTarget.member.name} (${upsizeModalTarget.member.phone}) 升级加大分量：RM ${liveBase.toFixed(0)} + RM ${liveUpsize.toFixed(0)} = 总计 RM ${liveTotal.toFixed(0)}（已实时同步至前台！）`
                            : language === 'en'
                            ? `✓ Updated ${upsizeModalTarget.member.name} to standard plan RM ${liveBase.toFixed(0)} (Synced!)`
                            : `✓ 已将 ${upsizeModalTarget.member.name} 更新为标准配套 RM ${liveBase.toFixed(0)}（已同步！）`
                        );
                        setUpsizeModalTarget(null);
                      };

                      return (
                        <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
                          <div className="bg-white w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border border-amber-300 flex flex-col animate-in fade-in zoom-in-95">
                            <div className="bg-stone-900 text-white px-5 py-4 flex items-center justify-between border-b border-stone-800">
                              <div className="flex items-center gap-2">
                                <span className="text-lg">🔥</span>
                                <div>
                                  <h4 className="font-heading font-black text-sm sm:text-base text-white">
                                    {language === 'en' ? 'Upsize Customer Plan Order' : '升级顾客配套加大分量'}
                                  </h4>
                                  <p className="text-[11px] text-amber-300 font-mono">
                                    {upsizeModalTarget.member.name} · {upsizeModalTarget.member.phone}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setUpsizeModalTarget(null)}
                                className="text-stone-400 hover:text-white cursor-pointer"
                              >
                                <X className="w-5 h-5" />
                              </button>
                            </div>

                            <form onSubmit={handleSaveUpsize} className="p-5 space-y-4 text-xs">
                              <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200 space-y-1">
                                <span className="text-[10px] font-bold uppercase text-stone-400 block">
                                  {language === 'en' ? 'Target Plan Order' : '目标套餐订单'}
                                </span>
                                <p className="font-bold text-stone-900">
                                  {upsizeModalTarget.order.planName}
                                  {upsizeModalTarget.order.orderNumber ? ` (#${upsizeModalTarget.order.orderNumber})` : ''}
                                </p>
                                <p className="text-[11px] text-stone-500">
                                  {upsizeModalTarget.order.remainingMeals} / {upsizeModalTarget.order.totalMeals} Meals Left · Purchased {upsizeModalTarget.order.purchasedDate}
                                </p>
                              </div>

                              {/* Toggle Portion Upsize ON/OFF */}
                              <label className={`flex items-center justify-between p-3 rounded-2xl border-2 cursor-pointer transition-all ${
                                upsizeModalTarget.isUpsized
                                  ? 'bg-amber-50 border-amber-400 text-amber-950'
                                  : 'bg-stone-50 border-stone-200 text-stone-600'
                              }`}>
                                <div className="flex items-center gap-2.5">
                                  <input
                                    type="checkbox"
                                    checked={upsizeModalTarget.isUpsized}
                                    onChange={(e) =>
                                      setUpsizeModalTarget({
                                        ...upsizeModalTarget,
                                        isUpsized: e.target.checked,
                                      })
                                    }
                                    className="w-4 h-4 rounded accent-amber-600"
                                  />
                                  <div>
                                    <span className="font-extrabold block text-xs">
                                      {language === 'en' ? 'Portion Upsize Active (+Extra Protein & Veggies)' : '启用加大分量（额外加肉加菜）'}
                                    </span>
                                    <span className="text-[10px] opacity-80">
                                      {language === 'en'
                                        ? 'Shows in Back Office, Kitchen Prep, Receipts & Customer Portal'
                                        : '同步显示于后台管理、厨房备餐、正式收据及客户门户'}
                                    </span>
                                  </div>
                                </div>
                                <span className={`px-2 py-0.5 rounded-md font-black text-[10px] ${
                                  upsizeModalTarget.isUpsized ? 'bg-amber-500 text-stone-950' : 'bg-stone-200 text-stone-600'
                                }`}>
                                  {upsizeModalTarget.isUpsized ? 'ON' : 'OFF'}
                                </span>
                              </label>

                              {/* Base Price + Upsize Add-On Inputs */}
                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">
                                    {language === 'en' ? 'Base Plan Price (RM)' : '原配套价格 (RM)'}
                                  </label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-2 text-stone-400 font-bold">RM</span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      value={upsizeModalTarget.basePrice}
                                      onChange={(e) =>
                                        setUpsizeModalTarget({
                                          ...upsizeModalTarget,
                                          basePrice: Math.max(0, parseFloat(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 bg-white font-mono font-bold text-stone-900"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label className="font-bold text-amber-900 block mb-1">
                                    {language === 'en' ? 'Upsize Add-On (+RM)' : '加大升级加价 (+RM)'}
                                  </label>
                                  <div className="relative">
                                    <span className="absolute left-3 top-2 text-amber-600 font-bold">+RM</span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      disabled={!upsizeModalTarget.isUpsized}
                                      value={upsizeModalTarget.isUpsized ? upsizeModalTarget.upsizePrice : 0}
                                      onChange={(e) =>
                                        setUpsizeModalTarget({
                                          ...upsizeModalTarget,
                                          upsizePrice: Math.max(0, parseFloat(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full pl-11 pr-3 py-2 rounded-xl border border-amber-400 bg-amber-50/40 font-mono font-black text-amber-950 disabled:opacity-50"
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Quick Upsize Preset Buttons */}
                              {upsizeModalTarget.isUpsized && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[10px] font-bold text-stone-500">Quick add-on:</span>
                                  {[25, 50, 100, 200, 300].map((amt) => (
                                    <button
                                      key={amt}
                                      type="button"
                                      onClick={() =>
                                        setUpsizeModalTarget({
                                          ...upsizeModalTarget,
                                          upsizePrice: amt,
                                        })
                                      }
                                      className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer transition-all ${
                                        upsizeModalTarget.upsizePrice === amt
                                          ? 'bg-amber-500 text-stone-950 border-amber-600'
                                          : 'bg-white text-stone-700 border-stone-200 hover:border-amber-400'
                                      }`}
                                    >
                                      +RM {amt}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {/* Live Total Calculation Banner */}
                              <div className="p-3.5 rounded-2xl bg-emerald-950 text-white flex items-center justify-between gap-2">
                                <div>
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">
                                    {language === 'en' ? 'Updated Plan Total' : '更新后配套总额'}
                                  </span>
                                  <span className="text-xs font-mono text-amber-300 font-bold">
                                    {upsizeModalTarget.isUpsized
                                      ? `RM ${liveBase.toFixed(2)} + RM ${liveUpsize.toFixed(2)} Upsize`
                                      : `Standard RM ${liveBase.toFixed(2)}`}
                                  </span>
                                </div>
                                <span className="font-heading font-black text-xl text-amber-300 font-mono">
                                  RM {liveTotal.toFixed(2)}
                                </span>
                              </div>

                              {/* Optional Payment / Reference Note */}
                              <div>
                                <label className="font-bold text-stone-600 block mb-1">
                                  {language === 'en' ? 'Payment / Upsize Note (Optional)' : '升级付款备注（选填）'}
                                </label>
                                <input
                                  type="text"
                                  value={upsizeModalTarget.note}
                                  onChange={(e) =>
                                    setUpsizeModalTarget({
                                      ...upsizeModalTarget,
                                      note: e.target.value,
                                    })
                                  }
                                  placeholder="e.g. Paid RM100 upsize top-up via DuitNow"
                                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs"
                                />
                              </div>

                              <div className="flex items-center gap-2.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setUpsizeModalTarget(null)}
                                  className="flex-1 py-2.5 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-100 font-bold cursor-pointer"
                                >
                                  {language === 'en' ? 'Cancel' : '取消'}
                                </button>
                                <button
                                  type="submit"
                                  className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 font-black shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Save className="w-4 h-4" />
                                  <span>{language === 'en' ? 'Save & Sync Upsize' : '保存并同步加大分量'}</span>
                                </button>
                              </div>
                            </form>
                          </div>
                        </div>
                      );
                    })()}

                    {/* MODAL 1: EDIT CUSTOMER & PACKAGE INFO */}
                    {editingMember && (
                      <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
                        <div className="bg-white w-full max-w-2xl rounded-3xl overflow-hidden shadow-2xl border border-stone-200 flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95">
                          <div className="bg-stone-900 text-white px-6 py-4 flex items-center justify-between border-b border-stone-800">
                            <div className="flex items-center gap-2">
                              <Edit2 className="w-4 h-4 text-emerald-400" />
                              <h4 className="font-heading font-black text-sm sm:text-base text-white">
                                {language === 'en' ? 'Edit Customer & Meal Package Details' : '编辑顾客信息与套餐详情'}
                              </h4>
                            </div>
                            <button
                              type="button"
                              onClick={() => setEditingMember(null)}
                              className="text-stone-400 hover:text-white cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <form onSubmit={handleSaveMemberChanges} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs">
                            {/* Section 1: Customer Account Credentials */}
                            <div className="space-y-3 bg-stone-50 p-4 rounded-2xl border border-stone-200">
                              <h5 className="font-bold text-stone-900 text-xs flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Customer Identity & Login Credentials</span>
                              </h5>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Customer Full Name *</label>
                                  <input
                                    type="text"
                                    required
                                    value={editingMember.name}
                                    onChange={(e) => setEditingMember({ ...editingMember, name: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Login Phone Number (Member ID) *</label>
                                  <input
                                    type="text"
                                    required
                                    value={editingMember.phone}
                                    onChange={(e) => setEditingMember({ ...editingMember, phone: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-mono focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Login Password *</label>
                                  <input
                                    type="text"
                                    required
                                    value={editingMember.password || '123456'}
                                    onChange={(e) => setEditingMember({ ...editingMember, password: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-mono focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Email / Alternate ID</label>
                                  <input
                                    type="text"
                                    value={editingMember.email || ''}
                                    onChange={(e) => setEditingMember({ ...editingMember, email: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* Section 2: Separate Plan Orders Ledger (Per-Purchase Trace & Edit) */}
                            {(() => {
                              const editOrders = getMemberPackageOrders(editingMember);
                              const updateOrderAt = (idx: number, patch: Partial<MemberPackageOrder>) => {
                                const suspended = siteSettings.disabledDeliveryDates || [];
                                const nextOrders = editOrders.map((o, i) => {
                                  if (i !== idx) return o;
                                  const merged = normalizePackageOrder({ ...o, ...patch });
                                  return merged;
                                });
                                setEditingMember({
                                  ...editingMember,
                                  packageOrders: nextOrders,
                                  activePackage: deriveActivePackageSummary(
                                    nextOrders,
                                    editingMember.activePackage,
                                    suspended
                                  ),
                                });
                              };
                              const removeOrderAt = (idx: number) => {
                                const suspended = siteSettings.disabledDeliveryDates || [];
                                const nextOrders = editOrders.filter((_, i) => i !== idx);
                                setEditingMember({
                                  ...editingMember,
                                  packageOrders: nextOrders,
                                  activePackage:
                                    nextOrders.length > 0
                                      ? deriveActivePackageSummary(
                                          nextOrders,
                                          editingMember.activePackage,
                                          suspended
                                        )
                                      : null,
                                });
                              };
                              const addBlankSeparateOrder = () => {
                                const suspended = siteSettings.disabledDeliveryDates || [];
                                const todayStr = getTodayStr();
                                const nowIsoAdd = new Date().toISOString();
                                const newOrd: MemberPackageOrder = {
                                  id: `pkg-manual-${Date.now()}`,
                                  orderNumber: generateUniqueOrderNumber('CH'),
                                  planId: 'plan-20-day-transformation',
                                  planName: '20-Day Lifestyle Transformation',
                                  planNameZh: '20天健康生活蜕变月度计划（单人）',
                                  totalMeals: 20,
                                  remainingMeals: 20,
                                  purchasedDate: todayStr,
                                  effectiveDate: undefined,
                                  firstRedeemedDate: undefined,
                                  expiryDate: calculateMonFriExpiryDate(todayStr, 30, suspended),
                                  validityDays: 30,
                                  isActivated: false,
                                  adminConfirmed: true,
                                  adminConfirmedAt: nowIsoAdd,
                                  isBurned: false,
                                  createdAt: nowIsoAdd,
                                };
                                const nextOrders = sortPackageOrdersFIFO([...editOrders, newOrd]);
                                setEditingMember({
                                  ...editingMember,
                                  packageOrders: nextOrders,
                                  activePackage: deriveActivePackageSummary(
                                    nextOrders,
                                    editingMember.activePackage,
                                    suspended
                                  ),
                                });
                              };

                              return (
                                <div className="space-y-3 bg-emerald-50/60 p-4 rounded-2xl border border-emerald-200">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h5 className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                                      <Layers className="w-3.5 h-3.5 text-emerald-700" />
                                      <span>
                                        Separate Plan Orders Ledger ({editOrders.length}{' '}
                                        {editOrders.length === 1 ? 'Purchase' : 'Purchases'} · FIFO Order)
                                      </span>
                                    </h5>
                                    <button
                                      type="button"
                                      onClick={addBlankSeparateOrder}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>Add Separate Plan Order</span>
                                    </button>
                                  </div>

                                  <p className="text-[11px] text-emerald-900/80">
                                    Each plan purchase is tracked separately with its own remaining balance, effective date (1st meal date), and expiry date. Redemptions automatically deduct from the oldest active plan first.
                                  </p>

                                  {editOrders.length > 0 && (
                                    <div className="space-y-3">
                                      {editOrders.map((ord, idx) => (
                                        <div
                                          key={ord.id}
                                          className="p-3 bg-white rounded-xl border border-emerald-200/90 space-y-2.5 shadow-2xs"
                                        >
                                          <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2">
                                            <span className="font-extrabold text-emerald-950 text-xs">
                                              Plan Order #{idx + 1}{' '}
                                              {ord.orderNumber ? `(${ord.orderNumber})` : ''}
                                            </span>
                                            <div className="flex items-center gap-2">
                                              <span className="font-heading font-black text-xs text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                                {ord.remainingMeals} / {ord.totalMeals} Left
                                              </span>
                                              {editOrders.length > 1 && (
                                                <button
                                                  type="button"
                                                  onClick={() => removeOrderAt(idx)}
                                                  className="p-1 text-red-500 hover:bg-red-50 rounded-md cursor-pointer"
                                                  title="Remove this plan order"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              )}
                                            </div>
                                          </div>

                                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                            <div className="sm:col-span-2">
                                              <label className="font-bold text-stone-600 block mb-0.5 text-[10px]">
                                                Plan Name
                                              </label>
                                              <input
                                                type="text"
                                                value={ord.planName}
                                                onChange={(e) =>
                                                  updateOrderAt(idx, {
                                                    planName: e.target.value,
                                                    planNameZh: e.target.value,
                                                  })
                                                }
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs font-semibold"
                                              />
                                            </div>

                                            <div>
                                              <label className="font-bold text-stone-600 block mb-0.5 text-[10px]">
                                                Remaining Meals *
                                              </label>
                                              <input
                                                type="number"
                                                min="0"
                                                value={ord.remainingMeals}
                                                onChange={(e) => {
                                                  const v = Math.max(0, parseInt(e.target.value) || 0);
                                                  updateOrderAt(idx, {
                                                    remainingMeals: v,
                                                    totalMeals: Math.max(ord.totalMeals, v),
                                                  });
                                                }}
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50/40 font-black text-emerald-950 text-xs"
                                              />
                                            </div>

                                            <div>
                                              <label className="font-bold text-stone-600 block mb-0.5 text-[10px]">
                                                Total Meals *
                                              </label>
                                              <input
                                                type="number"
                                                min="1"
                                                value={ord.totalMeals}
                                                onChange={(e) =>
                                                  updateOrderAt(idx, {
                                                    totalMeals: Math.max(1, parseInt(e.target.value) || 1),
                                                  })
                                                }
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                                              />
                                            </div>

                                            <div>
                                              <label className="font-bold text-stone-600 block mb-0.5 text-[10px]">
                                                Purchase Date
                                              </label>
                                              <input
                                                type="date"
                                                value={ord.purchasedDate || ''}
                                                onChange={(e) =>
                                                  updateOrderAt(idx, { purchasedDate: e.target.value })
                                                }
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                                              />
                                            </div>

                                            <div>
                                              <label className="font-bold text-emerald-800 block mb-0.5 text-[10px]">
                                                Effective Date (1st Meal)
                                              </label>
                                              <input
                                                type="date"
                                                value={ord.effectiveDate || ord.firstRedeemedDate || ''}
                                                onChange={(e) => {
                                                  const eff = e.target.value || undefined;
                                                  const vDays = ord.validityDays || 30;
                                                  const nextExp = eff
                                                    ? calculateMonFriExpiryDate(
                                                        eff,
                                                        vDays,
                                                        siteSettings.disabledDeliveryDates || []
                                                      )
                                                    : ord.expiryDate;
                                                  updateOrderAt(idx, {
                                                    effectiveDate: eff,
                                                    firstRedeemedDate: eff,
                                                    isActivated: Boolean(eff),
                                                    expiryDate: nextExp,
                                                  });
                                                }}
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-semibold"
                                              />
                                            </div>

                                            <div>
                                              <label className="font-bold text-stone-600 block mb-0.5 text-[10px]">
                                                Validity (Workdays)
                                              </label>
                                              <input
                                                type="number"
                                                min="1"
                                                value={ord.validityDays || 30}
                                                onChange={(e) => {
                                                  const vDays = Math.max(1, parseInt(e.target.value) || 1);
                                                  const baseStart =
                                                    ord.effectiveDate ||
                                                    ord.firstRedeemedDate ||
                                                    ord.purchasedDate ||
                                                    getTodayStr();
                                                  updateOrderAt(idx, {
                                                    validityDays: vDays,
                                                    expiryDate: calculateMonFriExpiryDate(
                                                      baseStart,
                                                      vDays,
                                                      siteSettings.disabledDeliveryDates || []
                                                    ),
                                                  });
                                                }}
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                                              />
                                            </div>

                                            <div>
                                              <label className="font-bold text-stone-600 block mb-0.5 text-[10px]">
                                                Expiry Date
                                              </label>
                                              <input
                                                type="date"
                                                value={ord.expiryDate || ''}
                                                onChange={(e) =>
                                                  updateOrderAt(idx, { expiryDate: e.target.value })
                                                }
                                                className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                                              />
                                            </div>
                                          </div>

                                            {/* Inline Price & Portion Upsize Editor */}
                                            {(() => {
                                              const edPricing = resolvePackageOrderPricing(ord, packages);
                                              return (
                                                <div className={`p-2.5 rounded-xl border space-y-2 ${
                                                  edPricing.isUpsized
                                                    ? 'bg-amber-50/80 border-amber-300'
                                                    : 'bg-stone-50/80 border-stone-200'
                                                }`}>
                                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                      <input
                                                        type="checkbox"
                                                        checked={edPricing.isUpsized}
                                                        onChange={(e) => {
                                                          const nextUp = e.target.checked;
                                                          const nextUpAmt = nextUp
                                                            ? edPricing.upsizePrice > 0
                                                              ? edPricing.upsizePrice
                                                              : edPricing.defaultUpsizePrice
                                                            : 0;
                                                          updateOrderAt(idx, {
                                                            planName: formatPlanTitleWithUpsize(ord.planName, nextUp, 'en'),
                                                            planNameZh: formatPlanTitleWithUpsize(ord.planNameZh || ord.planName, nextUp, 'zh'),
                                                            basePrice: edPricing.basePrice,
                                                            isUpsized: nextUp,
                                                            upsizePrice: nextUpAmt,
                                                            price: Number((edPricing.basePrice + nextUpAmt).toFixed(2)),
                                                          });
                                                        }}
                                                        className="w-3.5 h-3.5 rounded accent-amber-600"
                                                      />
                                                      <span className="font-extrabold text-[11px] text-stone-900">
                                                        🔥 Portion Upsize (+Extra Protein & Veggies)
                                                      </span>
                                                    </label>
                                                    <span className="font-mono font-black text-[11px] text-emerald-900 bg-white px-2 py-0.5 rounded-md border border-stone-200">
                                                      {edPricing.isUpsized
                                                        ? `RM ${edPricing.basePrice.toFixed(0)} + RM ${edPricing.upsizePrice.toFixed(0)} = Total RM ${edPricing.totalPrice.toFixed(0)}`
                                                        : `Total RM ${edPricing.totalPrice.toFixed(0)}`}
                                                    </span>
                                                  </div>
                                                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                                    <div>
                                                      <label className="font-bold text-stone-600 block mb-0.5 text-[10px]">
                                                        Base Price (RM)
                                                      </label>
                                                      <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={edPricing.basePrice}
                                                        onChange={(e) => {
                                                          const b = Math.max(0, parseFloat(e.target.value) || 0);
                                                          const u = edPricing.isUpsized ? edPricing.upsizePrice : 0;
                                                          updateOrderAt(idx, {
                                                            basePrice: b,
                                                            upsizePrice: u,
                                                            price: Number((b + u).toFixed(2)),
                                                          });
                                                        }}
                                                        className="w-full px-2 py-1 rounded-lg border border-stone-200 bg-white text-xs font-mono font-bold"
                                                      />
                                                    </div>
                                                    <div>
                                                      <label className="font-bold text-amber-900 block mb-0.5 text-[10px]">
                                                        Upsize Add-On (+RM)
                                                      </label>
                                                      <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        disabled={!edPricing.isUpsized}
                                                        value={edPricing.isUpsized ? edPricing.upsizePrice : 0}
                                                        onChange={(e) => {
                                                          const u = Math.max(0, parseFloat(e.target.value) || 0);
                                                          updateOrderAt(idx, {
                                                            basePrice: edPricing.basePrice,
                                                            isUpsized: u > 0,
                                                            upsizePrice: u,
                                                            price: Number((edPricing.basePrice + u).toFixed(2)),
                                                          });
                                                        }}
                                                        className="w-full px-2 py-1 rounded-lg border border-amber-300 bg-white text-xs font-mono font-black text-amber-950 disabled:opacity-50"
                                                      />
                                                    </div>
                                                    <div className="col-span-2 sm:col-span-1">
                                                      <label className="font-bold text-emerald-800 block mb-0.5 text-[10px]">
                                                        Total Price (RM)
                                                      </label>
                                                      <input
                                                        type="text"
                                                        readOnly
                                                        value={`RM ${edPricing.totalPrice.toFixed(2)}`}
                                                        className="w-full px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-mono font-black text-emerald-950"
                                                      />
                                                    </div>
                                                  </div>
                                                </div>
                                              );
                                            })()}

                                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px]">
                                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={ord.adminConfirmed !== false}
                                                  onChange={(e) =>
                                                    updateOrderAt(idx, {
                                                      adminConfirmed: e.target.checked,
                                                      adminConfirmedAt: e.target.checked
                                                        ? ord.adminConfirmedAt || new Date().toISOString()
                                                        : undefined,
                                                    })
                                                  }
                                                  className="w-3.5 h-3.5 rounded text-emerald-600"
                                                />
                                                <span className="font-bold text-stone-700">
                                                  Admin Confirmed
                                                </span>
                                              </label>

                                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={Boolean(ord.isActivated)}
                                                  onChange={(e) => {
                                                    const act = e.target.checked;
                                                    const eff = act
                                                      ? ord.effectiveDate || ord.firstRedeemedDate || getTodayStr()
                                                      : undefined;
                                                    const nextExp = act
                                                      ? calculateMonFriExpiryDate(
                                                          eff!,
                                                          ord.validityDays || 30,
                                                          siteSettings.disabledDeliveryDates || []
                                                        )
                                                      : ord.expiryDate;
                                                    updateOrderAt(idx, {
                                                      isActivated: act,
                                                      effectiveDate: eff,
                                                      firstRedeemedDate: eff,
                                                      expiryDate: nextExp,
                                                      isBurned: false,
                                                    });
                                                  }}
                                                  className="w-3.5 h-3.5 rounded text-emerald-600"
                                                />
                                                <span className="font-bold text-stone-700">
                                                  Activated ({ord.effectiveDate || ord.firstRedeemedDate || 'Pending 1st meal'})
                                                </span>
                                              </label>
                                            </div>
                                          </div>
                                        ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {/* Section 2B: Primary Active Package Summary & Special Case Override */}
                            <div className="space-y-3 bg-emerald-50/40 p-4 rounded-2xl border border-emerald-200/80">
                              <h5 className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                                <Package className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Active Plan Summary & Special Case Extension</span>
                              </h5>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div className="sm:col-span-2 lg:col-span-4">
                                  <label className="font-bold text-stone-700 block mb-1">Subscribed Package Plan Name</label>
                                  <input
                                    type="text"
                                    value={editingMember.activePackage?.planName || ''}
                                    onChange={(e) => {
                                      const curPkg = editingMember.activePackage || {
                                        planId: 'custom-pkg',
                                        planName: '',
                                        planNameZh: '',
                                        totalMeals: 20,
                                        remainingMeals: 20,
                                        purchasedDate: getTodayStr(),
                                        expiryDate: calculateMonFriExpiryDate(getTodayStr(), 30, siteSettings.disabledDeliveryDates || []),
                                        validityDays: 30,
                                        isActivated: false,
                                      };
                                      setEditingMember({
                                        ...editingMember,
                                        activePackage: { ...curPkg, planName: e.target.value, planNameZh: e.target.value },
                                      });
                                    }}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-medium focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Remaining Meal Balance *</label>
                                  <input
                                    type="number"
                                    min="0"
                                    required
                                    value={editingMember.activePackage?.remainingMeals ?? 0}
                                    onChange={(e) => {
                                      const val = Math.max(0, parseInt(e.target.value) || 0);
                                      const vDays = getPlanValidityDays(val);
                                      const curPkg = editingMember.activePackage || {
                                        planId: 'custom-pkg',
                                        planName: 'Healthy Meal Plan',
                                        planNameZh: 'Healthy Meal Plan',
                                        totalMeals: val,
                                        remainingMeals: val,
                                        purchasedDate: getTodayStr(),
                                        expiryDate: calculateMonFriExpiryDate(getTodayStr(), vDays, siteSettings.disabledDeliveryDates || []),
                                        validityDays: vDays,
                                        isActivated: false,
                                      };
                                      setEditingMember({
                                        ...editingMember,
                                        activePackage: {
                                          ...curPkg,
                                          remainingMeals: val,
                                          totalMeals: Math.max(curPkg.totalMeals || 0, val),
                                        },
                                      });
                                    }}
                                    className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-black text-emerald-900 text-sm focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Total Meals in Package</label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={editingMember.activePackage?.totalMeals ?? 20}
                                    onChange={(e) => {
                                      const val = Math.max(1, parseInt(e.target.value) || 1);
                                      const vDays = getPlanValidityDays(val);
                                      const curPkg = editingMember.activePackage || {
                                        planId: 'custom-pkg',
                                        planName: 'Healthy Meal Plan',
                                        planNameZh: 'Healthy Meal Plan',
                                        totalMeals: val,
                                        remainingMeals: val,
                                        purchasedDate: getTodayStr(),
                                        expiryDate: calculateMonFriExpiryDate(getTodayStr(), vDays, siteSettings.disabledDeliveryDates || []),
                                        validityDays: vDays,
                                        isActivated: false,
                                      };
                                      setEditingMember({
                                        ...editingMember,
                                        activePackage: { ...curPkg, totalMeals: val },
                                      });
                                    }}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Validity (Mon-Fri Days)</label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={editingMember.activePackage?.validityDays ?? getPlanValidityDays(editingMember.activePackage?.planId || '')}
                                    onChange={(e) => {
                                      const val = Math.max(1, parseInt(e.target.value) || 1);
                                      const curPkg = editingMember.activePackage || {
                                        planId: 'custom-pkg',
                                        planName: 'Healthy Meal Plan',
                                        planNameZh: 'Healthy Meal Plan',
                                        totalMeals: 20,
                                        remainingMeals: 20,
                                        purchasedDate: getTodayStr(),
                                        expiryDate: calculateMonFriExpiryDate(getTodayStr(), val, siteSettings.disabledDeliveryDates || []),
                                        validityDays: val,
                                        isActivated: false,
                                      };
                                      const startDate = curPkg.firstRedeemedDate || curPkg.purchasedDate || getTodayStr();
                                      const recomputedExpiry = calculateMonFriExpiryDate(startDate, val, siteSettings.disabledDeliveryDates || []);
                                      setEditingMember({
                                        ...editingMember,
                                        activePackage: {
                                          ...curPkg,
                                          validityDays: val,
                                          expiryDate: recomputedExpiry,
                                        },
                                      });
                                    }}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Package Expiry Date</label>
                                  <input
                                    type="date"
                                    value={editingMember.activePackage?.expiryDate || ''}
                                    onChange={(e) => {
                                      const curPkg = editingMember.activePackage || {
                                        planId: 'custom-pkg',
                                        planName: 'Healthy Meal Plan',
                                        planNameZh: 'Healthy Meal Plan',
                                        totalMeals: 20,
                                        remainingMeals: 20,
                                        purchasedDate: getTodayStr(),
                                        expiryDate: e.target.value,
                                        validityDays: 20,
                                        isActivated: false,
                                      };
                                      setEditingMember({
                                        ...editingMember,
                                        activePackage: { ...curPkg, expiryDate: e.target.value },
                                      });
                                    }}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                {/* Activation Status & First Redeemed Date */}
                                <div className="sm:col-span-2 lg:col-span-4 p-3 bg-white rounded-xl border border-stone-200 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                                  <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editingMember.activePackage?.isActivated)}
                                      onChange={(e) => {
                                        if (!editingMember.activePackage) return;
                                        const isAct = e.target.checked;
                                        const firstDate = isAct ? (editingMember.activePackage.firstRedeemedDate || getTodayStr()) : undefined;
                                        const vDays = editingMember.activePackage.validityDays || 20;
                                        const newExp = isAct
                                          ? calculateMonFriExpiryDate(firstDate!, vDays, siteSettings.disabledDeliveryDates || [])
                                          : editingMember.activePackage.expiryDate;

                                        setEditingMember({
                                          ...editingMember,
                                          activePackage: {
                                            ...editingMember.activePackage,
                                            isActivated: isAct,
                                            firstRedeemedDate: firstDate,
                                            expiryDate: newExp,
                                            isBurned: false,
                                          },
                                        });
                                      }}
                                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className="font-bold text-stone-800">
                                      Package Activated (Countdown started on 1st meal order: {editingMember.activePackage?.firstRedeemedDate || 'Pending'})
                                    </span>
                                  </label>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!editingMember.activePackage) return;
                                      const vDays = editingMember.activePackage.validityDays || getPlanValidityDays(editingMember.activePackage.planId);
                                      const baseDate = editingMember.activePackage.firstRedeemedDate || getTodayStr();
                                      const freshExpiry = calculateMonFriExpiryDate(baseDate, vDays, siteSettings.disabledDeliveryDates || []);
                                      setEditingMember({
                                        ...editingMember,
                                        activePackage: {
                                          ...editingMember.activePackage,
                                          validityDays: vDays,
                                          expiryDate: freshExpiry,
                                          isBurned: false,
                                        },
                                      });
                                      triggerToast(`✓ Recalculated expiry to ${freshExpiry} (${vDays} Mon-Fri workdays)`);
                                    }}
                                    className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold rounded-lg border border-emerald-200 transition-colors cursor-pointer"
                                  >
                                    🔄 Recalculate Mon–Fri Expiry (Auto-skip off-days)
                                  </button>
                                </div>

                                {/* Special Case Validity Extension & Override (Admin Only) */}
                                <div className="sm:col-span-2 lg:col-span-4 p-4 bg-amber-50/80 rounded-2xl border-2 border-amber-300 space-y-3">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                                      <span className="font-extrabold text-xs text-amber-950 uppercase tracking-wider">
                                        ⭐ Special Case Validity Extension & Override (Admin Only / 特批顺延)
                                      </span>
                                    </div>
                                    <label className="inline-flex items-center gap-2 cursor-pointer bg-white px-3 py-1 rounded-xl border border-amber-300 shadow-2xs select-none">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(editingMember.activePackage?.specialCaseExtension)}
                                        onChange={(e) => {
                                          if (!editingMember.activePackage) return;
                                          const isExt = e.target.checked;
                                          const currentExpiry = editingMember.activePackage.expiryDate || getTodayStr();
                                          setEditingMember({
                                            ...editingMember,
                                            activePackage: {
                                              ...editingMember.activePackage,
                                              specialCaseExtension: isExt,
                                              specialCaseAdjustedExpiryDate: isExt
                                                ? (editingMember.activePackage.specialCaseAdjustedExpiryDate || currentExpiry)
                                                : undefined,
                                              specialCaseNotes: isExt
                                                ? (editingMember.activePackage.specialCaseNotes || 'Admin special case approved')
                                                : undefined,
                                            },
                                          });
                                        }}
                                        className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
                                      />
                                      <span className="font-bold text-xs text-amber-900">
                                        Enable Special Case Override
                                      </span>
                                    </label>
                                  </div>

                                  <p className="text-[11px] text-amber-800 leading-relaxed">
                                    Customers are NOT allowed to select dates after their package validity ends. Enable this special case override to unlock customer date selection and extend their validity.
                                  </p>

                                  {editingMember.activePackage?.specialCaseExtension && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-amber-200">
                                      <div>
                                        <label className="font-bold text-amber-950 block mb-1 text-[11px]">
                                          Special Case Adjusted Expiry Date *
                                        </label>
                                        <input
                                          type="date"
                                          required
                                          value={editingMember.activePackage?.specialCaseAdjustedExpiryDate || editingMember.activePackage?.expiryDate || ''}
                                          onChange={(e) => {
                                            if (!editingMember.activePackage) return;
                                            setEditingMember({
                                              ...editingMember,
                                              activePackage: {
                                                ...editingMember.activePackage,
                                                specialCaseAdjustedExpiryDate: e.target.value,
                                                expiryDate: e.target.value,
                                              },
                                            });
                                          }}
                                          className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white font-bold text-xs focus:ring-2 focus:ring-amber-600"
                                        />

                                        {/* Quick extensions */}
                                        <div className="flex flex-wrap gap-1.5 mt-2">
                                          <span className="text-[10px] text-amber-700 font-medium block w-full">Quick Extensions:</span>
                                          {[
                                            { label: '+5 Days', days: 5 },
                                            { label: '+10 Days', days: 10 },
                                            { label: '+20 Days', days: 20 },
                                            { label: '+30 Days', days: 30 },
                                          ].map((btn) => (
                                            <button
                                              key={btn.days}
                                              type="button"
                                              onClick={() => {
                                                if (!editingMember.activePackage) return;
                                                const baseDate = editingMember.activePackage.specialCaseAdjustedExpiryDate || editingMember.activePackage.expiryDate || getTodayStr();
                                                const newExp = calculateMonFriExpiryDate(baseDate, btn.days, siteSettings.disabledDeliveryDates || []);
                                                setEditingMember({
                                                  ...editingMember,
                                                  activePackage: {
                                                    ...editingMember.activePackage,
                                                    specialCaseAdjustedExpiryDate: newExp,
                                                    expiryDate: newExp,
                                                  },
                                                });
                                                triggerToast(`✓ Adjusted special case expiry date to ${newExp} (+${btn.days} workdays)`);
                                              }}
                                              className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg cursor-pointer transition-colors"
                                            >
                                              {btn.label}
                                            </button>
                                          ))}
                                        </div>
                                      </div>

                                      <div>
                                        <label className="font-bold text-amber-950 block mb-1 text-[11px]">
                                          Special Case Approval Reason / Note
                                        </label>
                                        <textarea
                                          rows={3}
                                          value={editingMember.activePackage?.specialCaseNotes || ''}
                                          onChange={(e) => {
                                            if (!editingMember.activePackage) return;
                                            setEditingMember({
                                              ...editingMember,
                                              activePackage: {
                                                ...editingMember.activePackage,
                                                specialCaseNotes: e.target.value,
                                              },
                                            });
                                          }}
                                          placeholder="e.g. Medical leave, company trip, hospitalization extension approved by admin"
                                          className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs focus:ring-2 focus:ring-amber-600"
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Section 3: Delivery Addresses */}
                            <div className="space-y-3 bg-stone-50 p-4 rounded-2xl border border-stone-200">
                              <h5 className="font-bold text-stone-900 text-xs flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Saved Delivery Addresses (Primary & Secondary)</span>
                              </h5>

                              {/* Primary Address */}
                              <div className="space-y-2">
                                <span className="font-bold text-emerald-800 text-[11px] block">Primary Address (Default) *</span>
                                <input
                                  type="text"
                                  required
                                  placeholder="Street address, unit, building..."
                                  value={editingMember.address}
                                  onChange={(e) => setEditingMember({ ...editingMember, address: e.target.value })}
                                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    placeholder="Area (e.g. Klang, Shah Alam, Subang)"
                                    value={editingMember.area}
                                    onChange={(e) => setEditingMember({ ...editingMember, area: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Postal Code"
                                    value={editingMember.postalCode}
                                    onChange={(e) => setEditingMember({ ...editingMember, postalCode: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>
                              </div>

                              {/* Secondary Address */}
                              <div className="space-y-2 pt-2 border-t border-stone-200">
                                <span className="font-bold text-emerald-700 text-[11px] block">Secondary Address (Office / Home 2)</span>
                                <input
                                  type="text"
                                  placeholder="Secondary address line..."
                                  value={editingMember.address2 || ''}
                                  onChange={(e) => setEditingMember({ ...editingMember, address2: e.target.value })}
                                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    placeholder="Secondary Area"
                                    value={editingMember.area2 || ''}
                                    onChange={(e) => setEditingMember({ ...editingMember, area2: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Secondary Postal Code"
                                    value={editingMember.postalCode2 || ''}
                                    onChange={(e) => setEditingMember({ ...editingMember, postalCode2: e.target.value })}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>
                              </div>

                              {/* Dietary Notes */}
                              <div className="pt-2 border-t border-stone-200">
                                <label className="font-bold text-stone-700 block mb-1">Customer Dietary Preferences & Allergens</label>
                                <input
                                  type="text"
                                  placeholder="e.g. No beef, low sodium, allergy to peanuts, sauce on side"
                                  value={editingMember.dietaryPreferences || ''}
                                  onChange={(e) => setEditingMember({ ...editingMember, dietaryPreferences: e.target.value })}
                                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                />
                              </div>
                            </div>

                            {/* Footer Submit Buttons */}
                            <div className="flex items-center justify-end gap-3 pt-2">
                              <button
                                type="button"
                                onClick={() => setEditingMember(null)}
                                className="px-4 py-2.5 rounded-xl border border-stone-200 text-stone-700 font-bold hover:bg-stone-100 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-2 shadow-md cursor-pointer"
                              >
                                <Save className="w-4 h-4" />
                                <span>Save Customer Changes</span>
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    )}

                    {/* MODAL 2: REGISTER NEW CUSTOMER PACKAGE */}
                    {isAddingMember && (
                      <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
                        <div className="bg-white w-full max-w-2xl rounded-3xl overflow-hidden shadow-2xl border border-stone-200 flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95">
                          <div className="bg-stone-900 text-white px-6 py-4 flex items-center justify-between border-b border-stone-800">
                            <div className="flex items-center gap-2">
                              <Plus className="w-4 h-4 text-emerald-400" />
                              <h4 className="font-heading font-black text-sm sm:text-base text-white">
                                {language === 'en' ? 'Register New Customer Meal Package' : '录入新会员套餐与订餐顾客'}
                              </h4>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsAddingMember(false)}
                              className="text-stone-400 hover:text-white cursor-pointer"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>

                          <form onSubmit={handleCreateNewMember} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 text-xs">
                            <div className="space-y-3 bg-stone-50 p-4 rounded-2xl border border-stone-200">
                              <h5 className="font-bold text-stone-900 text-xs flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Customer Info & Credentials</span>
                              </h5>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Customer Name *</label>
                                  <input
                                    type="text"
                                    required
                                    placeholder="e.g. Tan Ah Hock"
                                    value={newMemName}
                                    onChange={(e) => setNewMemName(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Phone (Member Login ID) *</label>
                                  <input
                                    type="text"
                                    required
                                    placeholder="e.g. 012-3456789"
                                    value={newMemPhone}
                                    onChange={(e) => setNewMemPhone(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-mono focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Initial Password *</label>
                                  <input
                                    type="text"
                                    required
                                    value={newMemPassword}
                                    onChange={(e) => setNewMemPassword(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-mono focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="space-y-3 bg-emerald-50/60 p-4 rounded-2xl border border-emerald-200">
                              <h5 className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                                <Package className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Meal Package & Credits</span>
                              </h5>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="sm:col-span-3">
                                  <label className="font-bold text-stone-700 block mb-1">Package Name</label>
                                  <input
                                    type="text"
                                    value={newMemPlanName}
                                    onChange={(e) => setNewMemPlanName(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Total Package Meals</label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={newMemTotalMeals}
                                    onChange={(e) => setNewMemTotalMeals(parseInt(e.target.value) || 20)}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>

                                <div>
                                  <label className="font-bold text-stone-700 block mb-1">Starting Meal Balance *</label>
                                  <input
                                    type="number"
                                    min="0"
                                    value={newMemRemainingMeals}
                                    onChange={(e) => setNewMemRemainingMeals(parseInt(e.target.value) || 0)}
                                    className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-black text-emerald-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="space-y-3 bg-stone-50 p-4 rounded-2xl border border-stone-200">
                              <h5 className="font-bold text-stone-900 text-xs flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Delivery Address</span>
                              </h5>

                              <div className="space-y-2">
                                <input
                                  type="text"
                                  required
                                  placeholder="Street address (Unit, Building, Street)..."
                                  value={newMemAddress}
                                  onChange={(e) => setNewMemAddress(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    placeholder="Area (e.g. Klang, Shah Alam, Petaling Jaya)"
                                    value={newMemArea}
                                    onChange={(e) => setNewMemArea(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Postal Code"
                                    value={newMemPostal}
                                    onChange={(e) => setNewMemPostal(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-3 pt-2">
                              <button
                                type="button"
                                onClick={() => setIsAddingMember(false)}
                                className="px-4 py-2.5 rounded-xl border border-stone-200 text-stone-700 font-bold hover:bg-stone-100 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-2 shadow-md cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                                <span>Save and Activate Member</span>
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
              </div>
            </main>
          </>
        )}
        {/* MODAL: GENERATE SPECIFIC PACKAGE MEAL ORDER */}
        {isGeneratingPackageOrder && (
          <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white w-full max-w-2xl rounded-3xl overflow-hidden shadow-2xl border border-stone-200 flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95">
              {/* Header */}
              <div className="bg-gradient-to-r from-emerald-800 to-emerald-950 text-white px-6 py-4 flex items-center justify-between border-b border-emerald-700/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600/50 flex items-center justify-center text-white border border-emerald-500/30">
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-heading font-black text-sm sm:text-base text-white">
                      {language === 'en' ? 'Generate Specific Meal Package Order' : '生成专属健康餐套餐订单'}
                    </h4>
                    <p className="text-[11px] text-emerald-200">
                      {language === 'en'
                        ? 'Create custom or preset package order with confirmed payment and official receipt'
                        : '为指定顾客录入专属套餐，确认款项到账并直接开具正式官方收据'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsGeneratingPackageOrder(false)}
                  className="text-emerald-300 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Form Body */}
              <div className="p-5 sm:p-6 overflow-y-auto space-y-5 text-xs text-stone-800">
                {/* 1. Target Customer Selection */}
                <div className="bg-stone-50 p-4 rounded-2xl border border-stone-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-stone-800 flex items-center gap-1.5 text-xs">
                      <Users className="w-4 h-4 text-emerald-700" />
                      <span>{language === 'en' ? '1. Target Customer' : '1. 目标客户'}</span>
                    </label>
                    <span className="text-[11px] text-stone-500">
                      {language === 'en' ? 'Order will be credited to this member account' : '套餐餐券将直接入账至此客户会员'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <select
                      value={orderGenMember?.id || ''}
                      onChange={(e) => {
                        const found = members.find((m) => m.id === e.target.value);
                        setOrderGenMember(found || null);
                      }}
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white font-bold text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                    >
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.phone}) - Current Balance: {m.activePackage?.remainingMeals || 0} meals
                        </option>
                      ))}
                    </select>
                  </div>

                  {orderGenMember && (
                    <div className="p-3 bg-white rounded-xl border border-stone-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div>
                        <span className="font-bold text-stone-900">{orderGenMember.name}</span>
                        <span className="text-stone-500 ml-2">({orderGenMember.phone})</span>
                        <p className="text-stone-500 mt-0.5 truncate max-w-md">
                          📍 {orderGenMember.address || 'No address set'}, {orderGenMember.area}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-stone-400 block text-[10px]">Current Balance</span>
                        <span className="font-extrabold text-emerald-700 text-xs">
                          {orderGenMember.activePackage?.remainingMeals || 0} Meals Remaining
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Package Plan Presets & Details */}
                <div className="space-y-3">
                  <label className="font-bold text-stone-800 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5">
                      <Utensils className="w-4 h-4 text-emerald-700" />
                      <span>{language === 'en' ? '2. Select Meal Package Plan' : '2. 选择健康餐配套方案'}</span>
                    </span>
                    <span className="text-[11px] text-stone-400 font-normal">
                      Click to auto-fill or customize below
                    </span>
                  </label>

                  {/* Preset Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {packages.map((pkg) => {
                      const isSelected = orderGenPlanId === pkg.id;
                      return (
                        <button
                          key={pkg.id}
                          type="button"
                          onClick={() => {
                            setOrderGenPlanId(pkg.id);
                            setOrderGenPlanName(pkg.title);
                            setOrderGenPlanNameZh(pkg.titleZh || pkg.title);
                            setOrderGenTotalMeals(pkg.mealsTotal);
                            setOrderGenPrice(pkg.totalPrice);
                            setOrderGenUpsizePrice(Number(pkg.upsizePrice || pkg.mealsTotal * 5 || 100));
                          }}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-50 border-emerald-600 text-emerald-950 ring-2 ring-emerald-600/30 font-bold'
                              : 'bg-white border-stone-200 hover:border-stone-300 text-stone-700'
                          }`}
                        >
                          <span className="block font-bold text-[11px] leading-tight truncate">
                            {language === 'en' ? pkg.title : pkg.titleZh || pkg.title}
                          </span>
                          <div className="flex items-center justify-between mt-1 text-[10px]">
                            <span className="font-extrabold text-emerald-800">RM {pkg.totalPrice}</span>
                            <span className="text-stone-500">{pkg.mealsTotal} meals</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Editable Plan Details */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="font-bold text-stone-600 block mb-1">Package Name (EN)</label>
                      <input
                        type="text"
                        value={orderGenPlanName}
                        onChange={(e) => setOrderGenPlanName(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-medium focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        placeholder="e.g. 20-Day Transformation Plan"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-stone-600 block mb-1">Package Name (ZH / 中文)</label>
                      <input
                        type="text"
                        value={orderGenPlanNameZh}
                        onChange={(e) => setOrderGenPlanNameZh(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-medium focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        placeholder="例如：20天健康塑形轻食配套"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="font-bold text-stone-600 block mb-1">Total Meals Quota</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="1"
                          max="300"
                          value={orderGenTotalMeals}
                          onChange={(e) => setOrderGenTotalMeals(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-bold text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        />
                        <span className="absolute right-3 top-2.5 text-[10px] text-stone-400 font-bold">meals</span>
                      </div>
                    </div>

                    <div>
                      <label className="font-bold text-stone-600 block mb-1">Base Plan Price (RM)</label>
                      <div className="relative">
                        <span className="absolute left-3 top-2.5 text-xs text-stone-400 font-bold">RM</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={orderGenPrice}
                          onChange={(e) => setOrderGenPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 bg-white font-bold text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="font-bold text-emerald-800 block mb-1">+ Free Bonus Meals</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          max="20"
                          value={orderGenBonusMeals}
                          onChange={(e) => setOrderGenBonusMeals(Math.max(0, parseInt(e.target.value, 10) || 0))}
                          className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50/50 font-bold text-emerald-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        />
                        <span className="absolute right-3 top-2.5 text-[10px] text-emerald-700 font-bold">free</span>
                      </div>
                    </div>
                  </div>

                  {/* Portion Upsize Add-On Box */}
                  <div className={`p-3 rounded-2xl border-2 transition-all space-y-2 ${
                    orderGenIsUpsized
                      ? 'bg-amber-50 border-amber-400'
                      : 'bg-stone-50 border-stone-200'
                  }`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 cursor-pointer font-extrabold text-xs text-stone-900">
                        <input
                          type="checkbox"
                          checked={orderGenIsUpsized}
                          onChange={(e) => setOrderGenIsUpsized(e.target.checked)}
                          className="w-4 h-4 rounded accent-amber-600"
                        />
                        <span>
                          🔥 {language === 'en' ? 'Add Portion Upsize (+Extra Protein & Veggies)' : '添加加大分量升级（额外肉量蔬菜）'}
                        </span>
                      </label>
                      {orderGenIsUpsized && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-amber-900">+RM</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={orderGenUpsizePrice}
                            onChange={(e) => setOrderGenUpsizePrice(Math.max(0, parseFloat(e.target.value) || 0))}
                            className="w-24 px-2.5 py-1 rounded-lg border border-amber-400 bg-white font-mono font-black text-amber-950 text-xs"
                          />
                        </div>
                      )}
                    </div>
                    {orderGenIsUpsized && (
                      <div className="text-[11px] font-mono font-extrabold text-amber-950 flex items-center justify-between pt-1 border-t border-amber-200">
                        <span>
                          Base RM {Number(orderGenPrice || 0).toFixed(2)} + Upsize RM {Number(orderGenUpsizePrice || 0).toFixed(2)}
                        </span>
                        <span className="bg-amber-400 text-stone-950 px-2 py-0.5 rounded-md font-black">
                          Total RM {(Number(orderGenPrice || 0) + Number(orderGenUpsizePrice || 0)).toFixed(2)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Payment Verification */}
                <div className="p-4 rounded-2xl bg-amber-50/50 border border-amber-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-stone-800 flex items-center gap-1.5 text-xs">
                      <CreditCard className="w-4 h-4 text-amber-700" />
                      <span>{language === 'en' ? '3. Payment Confirmation Details' : '3. 收款与支付确认'}</span>
                    </label>
                    <span className="text-[11px] text-emerald-800 font-extrabold bg-emerald-100 px-2 py-0.5 rounded-full">
                      ✓ Confirmed Received
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-bold text-stone-600 block mb-1">Payment Method</label>
                      <select
                        value={orderGenPaymentMethod}
                        onChange={(e) => setOrderGenPaymentMethod(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-bold text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                      >
                        <option value="DuitNow QR">DuitNow QR (Direct Pay)</option>
                        <option value="Online Banking (FPX)">Online Banking (FPX Transfer)</option>
                        <option value="Touch 'n Go eWallet">Touch 'n Go eWallet</option>
                        <option value="Credit Card">Credit Card</option>
                        <option value="Cash / Manual Transfer">Cash / Manual Bank In</option>
                      </select>
                    </div>

                    <div>
                      <label className="font-bold text-stone-600 block mb-1">Bank Reference / Txn No.</label>
                      <input
                        type="text"
                        value={orderGenReferenceNo}
                        onChange={(e) => setOrderGenReferenceNo(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white font-mono focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                        placeholder="e.g. DN-20260922-8392"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-stone-600 block mb-1">Back Office Notes / Audit Log</label>
                    <input
                      type="text"
                      value={orderGenNotes}
                      onChange={(e) => setOrderGenNotes(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none"
                      placeholder="e.g. Verified with bank statement. Package valid for 60 days."
                    />
                  </div>

                  <div className="pt-2 border-t border-amber-200/60 flex items-center justify-between">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={orderGenAutoIssueReceipt}
                        onChange={(e) => setOrderGenAutoIssueReceipt(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span className="font-bold text-stone-800">
                        {language === 'en'
                          ? 'Auto-issue Official Receipt and open preview for 1-click Print & WhatsApp'
                          : '自动开具官方正式收据并打开预览（支持一键打印/发至WhatsApp）'}
                      </span>
                    </label>
                  </div>
                </div>

                {/* 4. Live Impact Summary */}
                {(() => {
                  const reviveCheck = checkPlanAutoReviveEligibility(orderGenMember, orderGenPlanId || '');
                  const autoRevivedCount = reviveCheck.canRevive ? reviveCheck.revivedMeals : 0;
                  const baseToAdd = Number(orderGenTotalMeals) + Number(orderGenBonusMeals || 0);
                  const grandToAdd = baseToAdd + autoRevivedCount;
                  const curRemaining = orderGenMember?.activePackage && !orderGenMember.activePackage.isBurned
                    ? orderGenMember.activePackage.remainingMeals
                    : 0;
                  const finalBalance = curRemaining + grandToAdd;
                  const validityDays = getPlanValidityDays(orderGenPlanId || orderGenPlanName);

                  return (
                    <div className="space-y-2">
                      {autoRevivedCount > 0 && (
                        <div className="p-3 bg-amber-500/15 border border-amber-400 rounded-2xl flex items-start gap-2.5 text-amber-950">
                          <Sparkles className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-extrabold text-xs block">
                              {language === 'en'
                                ? `🎉 Auto-Revive Activated: +${autoRevivedCount} Meals Restored`
                                : `🎉 自动复活机制生效：恢复 +${autoRevivedCount} 未兑换餐数`}
                            </span>
                            <p className="text-[11px] text-amber-900 mt-0.5">
                              {language === 'en'
                                ? `This customer has ${autoRevivedCount} unredeemed meals from their expired ${reviveCheck.planName}. Subscribing to the same plan automatically revives all ${autoRevivedCount} meals into their new balance!`
                                : `该客户上一期 ${reviveCheck.planName} 到期时有 ${autoRevivedCount} 餐未兑换。订购同款套餐将全数自动复活加回，保障客户权益！`}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="p-3.5 bg-emerald-950 text-white rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div>
                          <span className="text-emerald-400 block text-[11px] font-bold">
                            SEPARATE PLAN ORDER SUMMARY (FIFO)
                          </span>
                          <span className="font-extrabold text-white text-sm">
                            {orderGenMember?.name || 'Selected Customer'} · {orderGenPlanName}
                          </span>
                          <p className="text-emerald-200 text-[11px] mt-0.5">
                            {curRemaining > 0
                              ? `New Separate Plan Order: ${grandToAdd}/${grandToAdd} meals · Prior plan balance (${curRemaining} meals) stays separate with its own effective & expiry dates (Combined available: ${finalBalance} meals)`
                              : `New Plan Order: ${grandToAdd}/${grandToAdd} meals${autoRevivedCount > 0 ? ` (incl. ${autoRevivedCount} auto-revived)` : ''}`}
                          </p>
                          <span className="text-[10px] text-emerald-300/80 block mt-1">
                            📅 Validity: {validityDays} Mon–Fri weekdays starting ONLY when the 1st meal from THIS new plan order is redeemed
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-emerald-400 block text-[11px]">
                            {orderGenIsUpsized
                              ? `RM ${Number(orderGenPrice || 0).toFixed(0)} + RM ${Number(orderGenUpsizePrice || 0).toFixed(0)} Upsize`
                              : 'Total Paid Amount'}
                          </span>
                          <span className="font-heading font-black text-xl text-emerald-300">
                            RM {(Number(orderGenPrice || 0) + (orderGenIsUpsized ? Number(orderGenUpsizePrice || 0) : 0)).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Footer */}
              <div className="p-4 bg-stone-50 border-t border-stone-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsGeneratingPackageOrder(false)}
                  className="px-4 py-2.5 rounded-xl border border-stone-200 text-stone-700 font-bold hover:bg-stone-100 cursor-pointer"
                >
                  {language === 'en' ? 'Cancel' : '取消'}
                </button>

                <button
                  type="button"
                  onClick={handleConfirmGenerateOrder}
                  className="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-2 shadow-md cursor-pointer transition-all"
                >
                  <CheckCircle className="w-4 h-4" />
                  <span>
                    {language === 'en'
                      ? 'Confirm Order & Issue Official Receipt'
                      : '确认录入并开具正式收据'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: OFFICIAL RECEIPTS LEDGER */}
        {isReceiptsLedgerOpen && (
          <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white w-full max-w-4xl rounded-3xl overflow-hidden shadow-2xl border border-stone-200 flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95">
              {/* Header */}
              <div className="bg-stone-900 text-white px-6 py-4 flex items-center justify-between border-b border-stone-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="font-heading font-black text-base text-white">
                      {language === 'en' ? 'Official Receipts & Payment Confirmation Ledger' : '官方正式收据与收款确认总表'}
                    </h4>
                    <p className="text-xs text-stone-400">
                      {language === 'en'
                        ? 'Archive of all verified payment receipts issued to meal package customers'
                        : '所有已向套餐会员开具的正式收据存根与付款凭据归档'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsReceiptsLedgerOpen(false)}
                  className="text-stone-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Sub-toolbar */}
              {(() => {
                const allReceiptsList = members
                  .flatMap((m) => (m.officialReceipts || []).map((r) => ({ receipt: r, member: m })))
                  .sort(
                    (a, b) =>
                      new Date(b.receipt.issuedAt).getTime() -
                      new Date(a.receipt.issuedAt).getTime()
                  );

                const filtered = allReceiptsList.filter(({ receipt }) => {
                  if (!receiptSearchQuery.trim()) return true;
                  const q = receiptSearchQuery.toLowerCase();
                  return (
                    receipt.receiptNumber.toLowerCase().includes(q) ||
                    receipt.memberName.toLowerCase().includes(q) ||
                    receipt.memberPhone.includes(q) ||
                    receipt.planName.toLowerCase().includes(q) ||
                    (receipt.planNameZh && receipt.planNameZh.includes(q)) ||
                    (receipt.paymentReference && receipt.paymentReference.toLowerCase().includes(q))
                  );
                });

                const totalRevenue = filtered.reduce((acc, { receipt }) => acc + receipt.totalAmount, 0);

                const handleExportReceiptsCSV = () => {
                  const headers = ['Receipt No', 'Date Time', 'Member ID', 'Customer Name', 'Phone', 'Package', 'Meals', 'Bonus Meals', 'Amount (RM)', 'Payment Method', 'Reference No', 'Status'];
                  const rows = filtered.map(({ receipt }) => [
                    receipt.receiptNumber,
                    `"${receipt.issuedAt}"`,
                    receipt.memberId,
                    `"${receipt.memberName.replace(/"/g, '""')}"`,
                    receipt.memberPhone,
                    `"${receipt.planName.replace(/"/g, '""')}"`,
                    receipt.totalMeals,
                    receipt.bonusMeals || 0,
                    receipt.totalAmount.toFixed(2),
                    receipt.paymentMethod,
                    `"${receipt.paymentReference || ''}"`,
                    receipt.paymentConfirmed ? 'PAID' : 'PENDING',
                  ]);
                  const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
                  const encodedUri = encodeURI(csvContent);
                  const link = document.createElement('a');
                  link.setAttribute('href', encodedUri);
                  link.setAttribute('download', `CHILL_Official_Receipts_${new Date().toISOString().split('T')[0]}.csv`);
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                  triggerToast('✓ Exported official receipts to CSV!');
                };

                return (
                  <>
                    <div className="p-4 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                        <Search className="w-4 h-4 text-stone-400" />
                        <input
                          type="text"
                          value={receiptSearchQuery}
                          onChange={(e) => setReceiptSearchQuery(e.target.value)}
                          placeholder="Search receipt #, customer name, phone, or package..."
                          className="w-full px-3 py-1.5 rounded-xl border border-stone-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="font-bold text-stone-600 text-xs">
                          Total: <strong className="text-emerald-700">{filtered.length} Receipts</strong> (RM {totalRevenue.toFixed(2)})
                        </span>

                        <button
                          type="button"
                          onClick={handleExportReceiptsCSV}
                          className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export CSV</span>
                        </button>
                      </div>
                    </div>

                    {/* Receipts List */}
                    <div className="p-4 overflow-y-auto flex-1 divide-y divide-stone-100 space-y-2">
                      {filtered.length === 0 ? (
                        <div className="text-center py-12 text-stone-400">
                          <Receipt className="w-10 h-10 mx-auto text-stone-300 mb-2" />
                          <p className="font-bold text-stone-600">No official receipts found</p>
                          <p className="text-xs text-stone-400 mt-1">
                            Click "Issue Official Receipt" or "Generate Package Order" on any member card to create receipts.
                          </p>
                        </div>
                      ) : (
                        filtered.map(({ receipt, member }) => (
                          <div
                            key={receipt.id}
                            className="p-3.5 rounded-2xl bg-white hover:bg-stone-50 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-xs text-stone-900">
                                  {receipt.receiptNumber}
                                </span>
                                <span className="text-[10px] font-extrabold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                                  PAID ✓
                                </span>
                                <span className="text-stone-400 text-[11px]">
                                  {receipt.issuedAt}
                                </span>
                              </div>

                              <p className="text-xs text-stone-700 font-bold">
                                {receipt.memberName} <span className="text-stone-400 font-normal">({receipt.memberPhone})</span>
                              </p>

                              <p className="text-[11px] text-stone-500 truncate">
                                {receipt.planName} · {receipt.totalMeals} Meals
                                {receipt.bonusMeals ? ` (+${receipt.bonusMeals} free)` : ''} · {receipt.paymentMethod}
                                {receipt.paymentReference ? ` (Ref: ${receipt.paymentReference})` : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-3 sm:self-center shrink-0">
                              <div className="text-right">
                                <span className="text-[10px] text-stone-400 block">Amount Paid</span>
                                <span className="font-heading font-black text-sm text-stone-900">
                                  RM {receipt.totalAmount.toFixed(2)}
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setActiveReceiptMember(member);
                                  setActiveReceiptForModal(receipt);
                                }}
                                className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-black text-emerald-400 font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>{language === 'en' ? 'View / Print' : '查看/打印'}</span>
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                );
              })()}

              {/* Footer */}
              <div className="p-3.5 bg-stone-50 border-t border-stone-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsReceiptsLedgerOpen(false)}
                  className="px-4 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-800 font-bold text-xs cursor-pointer"
                >
                  {language === 'en' ? 'Close' : '关闭'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: OFFICIAL RECEIPT ISSUANCE & PREVIEW */}
        {activeReceiptForModal && (
          <OfficialReceiptModal
            isOpen={Boolean(activeReceiptForModal)}
            onClose={() => {
              setActiveReceiptForModal(null);
              setActiveReceiptMember(null);
            }}
            language={language}
            member={activeReceiptMember || undefined}
            packages={packages}
            siteSettings={siteSettings}
            existingReceipt={activeReceiptForModal}
            onSaveReceipt={handleSaveReceiptFromModal}
          />
        )}

        {/* MODAL: A6 / 6-INCH THERMAL STICKER KITCHEN REPORT & PRINTING */}
        <ThermalStickerPrintModal
          isOpen={isThermalStickerModalOpen}
          onClose={() => {
            setIsThermalStickerModalOpen(false);
            setThermalStickerSelectedIds([]);
          }}
          redemptions={redemptions}
          siteSettings={siteSettings}
          language={language}
          initialDateFilter={thermalStickerDateFilter}
          initialSelectedIds={thermalStickerSelectedIds}
        />
      </div>
  );
};
