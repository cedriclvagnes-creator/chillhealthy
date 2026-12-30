export type Language = 'en' | 'zh';

export type Category = 'all' | 'signature' | 'high-protein' | 'low-carb' | 'under-500' | 'plant-based' | 'drinks';

export interface MealItem {
  id: string;
  originalId?: string;
  name: string;
  nameZh: string;
  subtitle: string;
  subtitleZh: string;
  category: Category[];
  price: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  image: string;
  isPopular?: boolean;
  isChefSpecial?: boolean;
  isNew?: boolean;
  description: string;
  descriptionZh: string;
  ingredients: string[];
  ingredientsZh: string[];
  allergens?: string[];
  allergensZh?: string[];
  spiceLevel?: number; // 0 to 3
  prepMethod?: string;
  prepMethodZh?: string;
  isOutOfStock?: boolean;
}

export interface MealPlan {
  id: string;
  title: string;
  titleZh: string;
  tagline: string;
  taglineZh: string;
  persons: number; // 1, 2, 3, 4, 6
  days: number; // 20 active meal delivery days
  validityDays: number; // 30 days
  mealsTotal: number; // 20, 40, 60, 80, 120
  mealsPerDay: number; // 1, 2, 3, 4, 6 meals per day
  deliveryAddressesMax: number; // up to 2 addresses
  pricePerMeal: number;
  totalPrice: number;
  originalPrice?: number;
  upsizePrice?: number; // portion upsize cost
  upsizeOriginalPrice?: number;
  popular?: boolean;
  bestFor: string;
  bestForZh: string;
  features: string[];
  featuresZh: string[];
  deliveryFrequency: string;
  deliveryFrequencyZh: string;
  deliverySchedule?: string;
  deliveryScheduleZh?: string;
  color: string;
}

export interface CustomOption {
  id: string;
  name: string;
  nameZh: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  price: number;
  image?: string;
}

export interface CustomBowlConfig {
  base: CustomOption;
  protein: CustomOption;
  sides: CustomOption[]; // up to 3 included, extras have fee
  sauce: CustomOption;
  topping: CustomOption;
}

export interface CartItem {
  cartItemId: string;
  type: 'meal' | 'plan' | 'custom';
  title: string;
  titleZh: string;
  price: number;
  quantity: number;
  image: string;
  calories?: number;
  protein?: number;
  substitutions?: {
    lowCarbBase?: boolean;
    extraProtein?: boolean;
    dressingOnSide?: boolean;
  };
  customBowlDetails?: CustomBowlConfig;
  planDetails?: {
    days: number;
    mealsTotal: number;
    deliveryTime: 'lunch' | 'dinner' | 'both';
    persons?: number;
    isUpsized?: boolean;
    upsizeCost?: number;
    basePrice?: number;
    planId?: string;
  };
  notes?: string;
}

export interface CustomerDetails {
  name: string;
  phone: string;
  email: string;
  deliveryMethod: 'delivery' | 'pickup';
  address: string;
  area: string;
  postalCode: string;
  deliveryDate: string;
  deliveryTimeSlot: string;
  notes: string;
  paymentMethod: 'duitnow' | 'cod' | 'whatsapp';
}

export interface Review {
  id: string;
  author: string;
  avatar: string;
  rating: number;
  role: string;
  roleZh: string;
  comment: string;
  commentZh: string;
  favoriteMeal: string;
  verified: boolean;
  date: string;
}

export interface SiteSettings {
  whatsappNumber: string;
  whatsappDisplay: string;
  logoUrl?: string;
  announcementEn: string;
  announcementZh: string;
  kitchenAddress: string;
  kitchenHours: string;
  disabledDeliveryDates?: string[];
  autoSyncMalaysiaBankHolidays?: boolean; // Automatically sync Malaysian bank weekday holidays up to 3 months ahead
  lastBankHolidaySyncDate?: string; // Last timestamp/date when bank holidays were synced
  instagramHandle?: string;
  instagramUrl?: string;
  facebookUrl?: string;
  kitchenPhotoUrl?: string; // Photo beside "Why CHILL Healthy Bento Tastes So Much Better"
  heroComboPhotoUrl?: string; // Photo for Combination of Ala Carte Meals at top of homepage
  heroComboMode?: 'photo' | 'grid' | 'spread'; // Display mode for Combination photo (photo, 4-dish grid, or table spread)
  // Payment QR customization (editable at Back End Office)
  paymentQrUrl?: string;
  paymentMerchantName?: string;
  paymentBankName?: string;
  paymentAccountNo?: string;
  paymentDuitNowId?: string;
  paymentQrMargin?: number; // QR padding margin in px (0 to 30px) to shrink/expand
  paymentQrScale?: number;  // QR scale percentage (70 to 110%) to fit scanners
  paymentInstructionsEn?: string;
  paymentInstructionsZh?: string;
  // Highest-viewed Instagram Video hosted at top of homepage
  topInstagramVideoUrl?: string;
  topInstagramReelUrl?: string;
  topInstagramVideoTitleEn?: string;
  topInstagramVideoTitleZh?: string;
  topInstagramVideoViews?: string;
  showTopInstagramVideo?: boolean;
  outOfStockDishes?: string[];
}

export interface HomepageContent {
  heroTagEn: string;
  heroTagZh: string;
  heroHeadlineEn: string;
  heroHeadlineZh: string;
  heroDescriptionEn: string;
  heroDescriptionZh: string;
  heroImage?: string;
  storyTagEn: string;
  storyTagZh: string;
  storyHeadlineEn: string;
  storyHeadlineZh: string;
  storySubtitleEn: string;
  storySubtitleZh: string;
  storyDescriptionEn: string;
  storyDescriptionZh: string;
  kitchenPhotoUrl?: string;
}

export interface MemberPackageOrder {
  id: string; // Unique plan order ID (e.g. pkg-CH-261217-8492 or pkg-1797224228348)
  orderNumber?: string; // Order / Receipt reference (e.g. CH-261217-8492)
  planId: string;
  planName: string;
  planNameZh: string;
  totalMeals: number; // Meals purchased in THIS specific plan order
  remainingMeals: number; // Remaining balance of THIS specific plan order
  purchasedDate: string; // YYYY-MM-DD purchase date
  effectiveDate?: string; // YYYY-MM-DD date this plan order took effect (first redeemed meal date)
  firstRedeemedDate?: string; // First delivery date a meal was redeemed from THIS specific plan order
  expiryDate: string; // Effective expiry date calculated from THIS order's firstRedeemedDate + validityDays
  validityDays: number; // Mon-Fri weekdays validity (e.g. 8, 15, 30)
  isActivated: boolean; // false until first meal is redeemed from THIS specific plan order
  adminConfirmed: boolean; // Admin confirmation status for THIS specific plan order
  adminConfirmedAt?: string;
  deliverySlot?: string;
  basePrice?: number; // Base plan price before portion upsize (e.g. 398)
  isUpsized?: boolean; // Whether Portion Upsize (+extra protein & veggies) is active on this plan order
  upsizePrice?: number; // Upsize add-on cost (e.g. 100 -> Total RM 498)
  price?: number; // Final total price paid (basePrice + upsizePrice, e.g. 498)
  autoRevivedMeals?: number;
  isBurned?: boolean; // true if THIS specific plan order expired with unused meals
  specialCaseExtension?: boolean;
  specialCaseAdjustedExpiryDate?: string;
  specialCaseNotes?: string;
  createdAt?: string;
}

export interface MemberAccount {
  id: string;
  memberNumber?: string; // Same as handphone number e.g. 0126189919
  name: string;
  email: string;
  phone: string;
  password?: string; // Default '123456', customizable by member
  address: string;
  area: string;
  postalCode: string;
  address2?: string;
  area2?: string;
  postalCode2?: string;
  activeAddressSlot?: 1 | 2;
  addressesLocked?: boolean; // Locked once both address 1 and address 2 are filled up
  dietaryPreferences?: string;
  referralCode?: string; // Unique referral code, e.g. CHILL-AGNES9919
  referredBy?: string; // Code of the member who referred this account
  referralsCount?: number; // Total number of successful meal plan referrals
  referralBonusMealsEarned?: number; // Total free meal credits earned through referrals
  registeredAt?: string; // ISO timestamp when account was registered/created online
  updatedAt?: string; // ISO timestamp when account was last updated online
  packageOrders?: MemberPackageOrder[]; // Separate chronological plan orders (oldest first = FIFO) so each purchase tracks its own balance & effective date
  activePackage: {
    planId: string;
    planName: string;
    planNameZh: string;
    totalMeals: number;
    remainingMeals: number;
    purchasedDate: string;
    expiryDate: string; // The effective expiry date (calculated counting Mon-Fri weekdays & extended by suspended dates)
    basePrice?: number;
    isUpsized?: boolean;
    upsizePrice?: number;
    price?: number;
    validityDays?: number; // Total weekdays validity (e.g. 14, 20, 30 Mon-Fri weekdays)
    firstRedeemedDate?: string; // The first date a meal was redeemed/ordered (activates the countdown clock)
    isActivated?: boolean; // false until the member places their first meal order
    adminConfirmed?: boolean; // Admin confirmation required at back end before member can redeem meals
    adminConfirmedAt?: string;
    signupOrderNo?: string; // Order No e.g. CH-261007-6834
    deliverySlot?: string;
    autoRevivedMeals?: number; // Number of meals auto-revived from previous expired plan
    isBurned?: boolean; // true if expired without full redemption
    specialCaseExtension?: boolean; // Admin special case: allows booking beyond normal validity or special date override
    specialCaseAdjustedExpiryDate?: string; // Admin manually adjusted/extended expiry date for special cases
    specialCaseNotes?: string; // Reason for admin special adjustment (e.g. medical leave, travel, company event)
  } | null;
  lastExpiredPackage?: {
    planId: string;
    planName: string;
    planNameZh?: string;
    unredeemedMeals: number;
    expiredAt: string;
    purchasedDate?: string;
    firstRedeemedDate?: string;
    validityDays?: number;
    isRevived?: boolean;
    revivedAt?: string;
  } | null;
  officialReceipts?: OfficialReceipt[];
  creditsHistory: Array<{
    id: string;
    date: string;
    type: 'purchase' | 'redeem' | 'bonus' | 'refund' | 'burn' | 'revive';
    amount: number;
    note: string;
    receiptNumber?: string;
    paymentAmount?: number;
    paymentMethod?: string;
    paymentRef?: string;
  }>;
}

export interface OfficialReceipt {
  id: string;
  receiptNumber: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  memberEmail?: string;
  memberAddress: string;
  memberArea: string;
  memberPostalCode: string;
  memberAddress2?: string;
  memberArea2?: string;
  memberPostalCode2?: string;
  planId: string;
  planName: string;
  planNameZh?: string;
  totalMeals: number;
  bonusMeals?: number;
  unitPrice?: number;
  totalAmount: number;
  paymentMethod: string;
  paymentReference?: string;
  paymentConfirmed: boolean;
  paymentConfirmedAt: string;
  confirmedBy: string;
  issuedAt: string;
  notes?: string;
  companyName?: string;
  companyRegNo?: string;
  kitchenAddress?: string;
  kitchenContact?: string;
}

export interface MealRedemption {
  id: string;
  orderNumber?: string; // Standardized unique order number e.g. CH-261006-8492
  orderType?: 'Ala Carte Bento' | 'Meal Plan Redemption' | 'Package Subscription';
  memberId: string;
  memberName: string;
  memberPhone: string;
  deliveryDate: string;
  deliverySlot: string;
  deliveryAddress: string;
  area: string;
  postalCode: string;
  mealId: string;
  mealName: string;
  mealNameZh: string;
  mealImage: string;
  quantity?: number;
  totalAmount?: number;
  paymentMethod?: string;
  itemsSummary?: string;
  status: 'Pending' | 'Confirmed' | 'Prepping in Kitchen' | 'Out for Delivery' | 'Delivered' | 'Cancelled';
  dietaryNotes?: string;
  createdAt: string;
  updatedAt?: string;
  redeemedAt?: string;
  recipeStandard?: 'Standard Chef Recipe' | 'Customized Ala Carte';
  autoReplySent?: boolean;
  autoReplySentAt?: string;
  adminConfirmed?: boolean;
  adminConfirmedAt?: string;
  packageOrderId?: string; // Links meal redemption back to the specific MemberPackageOrder lot it consumed from
  packageOrderNumber?: string; // Human-readable plan order ref for Back Office traceability
  isUpsized?: boolean; // Indicates upsized meal portion for Kitchen Prep, Thermal Stickers & Member Portal
  upsizePrice?: number; // Portion upsize add-on cost on Package Subscription orders
}

export interface MealDeletionRefundRecord {
  id: string;
  orderId: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  mealName: string;
  mealNameZh?: string;
  deliveryDate: string;
  deliverySlot: string;
  quantityRefunded: number;
  balanceBeforeRefund: number;
  balanceAfterRefund: number;
  deletedAt: string;
  reason: string;
  operator: string;
}
