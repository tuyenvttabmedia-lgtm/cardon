export type ProductVariantType = 'CARD' | 'TOPUP' | 'DATA' | 'SOFTWARE';

export type OrderPaymentStatus =
  | 'WAITING_PAYMENT'
  | 'PAID'
  | 'FAILED'
  | 'EXPIRED'
  | 'REFUNDED';

export type FulfillmentStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'WAITING_ADMIN_RETRY';

export type PaymentGatewayCode = 'MEGAPAY' | 'SEPAY' | 'PAYPAL';

export type PaymentRecordStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  timestamp: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    limit?: number;
    current?: number;
    [key: string]: unknown;
  };
}

export type HomeServiceType = 'GAME_CARD' | 'PHONE_CARD' | 'TOPUP' | 'DATA';

export interface Category {
  id: string;
  slug: string;
  name: string;
  iconUrl?: string | null;
  parentId: string | null;
  sortOrder: number;
  status: string;
  homeService?: HomeServiceType | null;
}

export interface ProductVariant {
  id: string;
  productId: string;
  sku: string;
  name: string;
  type: ProductVariantType;
  faceValue: string;
  sellPrice: string;
  status: string;
  metadata?: Record<string, unknown>;
}

export interface Product {
  id: string;
  categoryId: string;
  slug: string;
  name: string;
  description: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  sortOrder?: number;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  category?: {
    id: string;
    slug: string;
    name: string;
    homeService?: HomeServiceType | null;
  };
  homeService?: HomeServiceType | null;
  retailMarket?: 'VN' | 'INTL';
  marketSupported?: boolean;
  marketNotice?: string | null;
  variants?: ProductVariant[];
}

export interface OrderItem {
  id: string;
  variantId: string;
  quantity: number;
  unitPrice: string;
  discount: string;
  totalAmount: string;
  status: string;
  variant?: {
    sku: string;
    name: string;
  };
}

export interface Order {
  id: string;
  orderCode: string;
  channel: string;
  isGuestOrder: boolean;
  guestEmail: string | null;
  guestPhone: string | null;
  invoiceRequired: boolean;
  customerNote: string | null;
  totalAmount: string;
  faceValue: string;
  sellAmount: string;
  discountAmount: string;
  paymentMethodCode: string | null;
  paymentGateway: string | null;
  paymentFeePercent: string;
  paymentFeeFixed: string;
  paymentFeeAmount: string;
  customerPaid: string;
  providerCost?: string;
  profit?: string;
  paymentStatus: OrderPaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  customerStatus?: string;
  customerStatusLabel?: string;
  paymentExpiresAt: string | null;
  createdAt: string;
  items: OrderItem[];
}

export interface Payment {
  id: string;
  orderId: string;
  gateway: PaymentGatewayCode;
  paymentReference: string;
  amount: string;
  status: PaymentRecordStatus;
  paymentUrl?: string;
  checkoutUrl?: string;
  checkoutFormFields?: Record<string, string>;
  checkoutClient?: {
    domain: string;
    jsUrl: string;
    cssUrl: string;
  };
  displayMode?: 'qr_inline' | 'redirect' | 'open_payment';
  bankInfo?: {
    bankCode?: string | null;
    bankName?: string | null;
    accountNumber?: string | null;
    accountName?: string | null;
  } | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface DeliveredCard {
  id?: string;
  serial: string;
  pin?: string;
  pinMasked?: string;
  pinViewCount?: number;
  pinFirstViewedAt?: string | null;
}

export interface CardSummary {
  id: string;
  productName: string;
  serial: string;
  serialMasked: boolean;
  pinMasked: string;
  pinRevealed: boolean;
  pinViewCount: number;
  pinFirstViewedAt: string | null;
}

export interface OrderTimelineStep {
  key: string;
  label: string;
  state: 'completed' | 'active' | 'pending';
  at: string | null;
}

export type EsimDeliveryKind = 'none' | 'waiting' | 'ready' | 'stuck';

export interface EsimPackageSpec {
  title: string | null;
  dataAllowanceLabel: string | null;
  validityLabel: string | null;
  activationLabel: string | null;
  fupClear: boolean | null;
  fairUsagePolicy: string | null;
  catalogueLifecycle: string | null;
  specSource: 'catalogue_current';
  notice: string;
}

export interface EsimUsageSnapshot {
  status: string;
  statusLabelVi: string;
  statusLabelEn: string;
  isUnlimited: boolean;
  totalMb: number | null;
  remainingMb: number | null;
  usedMb: number | null;
  remainingPercent: number | null;
  usedPercent: number | null;
  expiredAt: string | null;
  expiresInDays: number | null;
  expiringSoon: boolean;
  canTopupHint: boolean;
}

export interface EsimTopupPackageOffer {
  providerPackageId: string;
  title: string;
  dataLabel: string | null;
  validityLabel: string | null;
  sellPriceVnd: number;
  dataAmountMb: number | null;
  validityDays: number | null;
}

export interface EsimDelivery {
  kind: EsimDeliveryKind;
  destination: string;
  packageName: string | null;
  testData: boolean;
  sandboxAccount?: boolean;
  notice: string | null;
  installSecret: string | null;
  qrSvg: string | null;
  appleSetupUrl: string | null;
  androidSetupUrl?: string | null;
  smdpAddress?: string | null;
  activationCode?: string | null;
  sharingLink?: string | null;
  sharingAccessCode?: string | null;
  canRevealInstallSecret?: boolean;
  packageSpec?: EsimPackageSpec | null;
  id?: string | null;
  orderId?: string;
  orderCode?: string;
  createdAt?: string;
  iccidMasked?: string | null;
  hasIccid?: boolean;
  topupSupported?: boolean;
}

export interface EsimInstallReveal {
  installSecret: string;
  qrSvg: string | null;
  appleSetupUrl: string | null;
  androidSetupUrl?: string | null;
  smdpAddress?: string | null;
  activationCode?: string | null;
  sharingLink?: string | null;
  sharingAccessCode?: string | null;
}

export interface OrderDeliveryResponse {
  order: Order;
  timeline: OrderTimelineStep[];
  delivery: {
    cards: CardSummary[];
    hasCards: boolean;
    esim?: EsimDelivery;
  };
}

export interface RevealPinResponse {
  cardId: string;
  pin: string;
  pinViewCount: number;
  pinFirstViewedAt: string;
}

export interface OrderCardsResponse {
  orderCode: string;
  cards: DeliveredCard[];
}

export interface AuthUser {
  id: string;
  username?: string | null;
  fullName?: string | null;
  email: string;
  role: string;
  emailVerified: boolean;
}

export interface RegisterPayload {
  /** Optional; server derives from email when omitted. */
  username?: string;
  fullName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
  /** Optional legacy field — retail form no longer collects CCCD/CMND. */
  identityNumber?: string;
  acceptTerms: boolean;
  /** Cloudflare Turnstile token when Site Key is configured. */
  captchaToken?: string;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: AuthUser;
}

export interface RegisterPendingResult {
  requiresEmailVerification: true;
  email: string;
  message: string;
}

export interface CreateOrderPayload {
  items: Array<{ variantId: string; quantity: number }>;
  guestEmail?: string;
  guestPhone?: string;
  customerNote?: string;
  invoiceRequired?: boolean;
  companyName?: string;
  taxCode?: string;
  address?: string;
  /** Company invoice: email MISA should deliver the PDF to. */
  invoiceEmail?: string;
  paymentMethodCode?: string;
  /** eSIM only: VN = SePay VND, INTL = PayPal USD */
  market?: 'VN' | 'INTL';
  locale?: 'vi' | 'en';
  clientDeviceInfo?: Record<string, unknown>;
  /** Cloudflare Turnstile — guest checkout when site key configured / API enabled. */
  captchaToken?: string;
}

export interface CreatePaymentPayload {
  orderId: string;
  gateway: PaymentGatewayCode;
  /** Required when paying a guest order. */
  guestEmail?: string;
}

export interface AccountProfile {
  id: string;
  username: string | null;
  fullName: string | null;
  email: string;
  phone: string | null;
  role: string;
  emailVerified: boolean;
  createdAt: string;
}

export interface AccountOrderItem {
  productName: string;
  variantName: string;
  variantType: string;
  faceValue: string | null;
  quantity: number;
}

export interface AccountOrder {
  id: string;
  orderCode: string;
  totalAmount: unknown;
  paymentStatus: string;
  fulfillmentStatus: string;
  customerStatus?: string;
  createdAt: string;
  items?: AccountOrderItem[];
}

export interface AccountCard {
  orderId: string;
  orderCode: string;
  productName: string;
  cardId: string;
  serial: string;
  pinViewCount: number;
  faceValue?: string;
}

export interface AccountTopup {
  phone: string;
  network: string;
  amount: string;
  status: string;
  orderCode?: string;
  createdAt?: string;
}

export interface AccountDataOrder {
  orderCode: string;
  productName: string;
  amount: string;
  status: string;
  createdAt?: string;
}

export interface PaginatedList<T> {
  items: T[];
  total: number;
  skip: number;
  take: number;
}

export type SupportTicketStatus = 'OPEN' | 'PROCESSING' | 'RESOLVED';
export type SupportTicketPriority = 'LOW' | 'NORMAL' | 'HIGH';

export interface SupportTicketMessage {
  id: string;
  authorType: 'CUSTOMER' | 'STAFF';
  body: string;
  attachmentUrl?: string | null;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketCode: string;
  subject: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  createdAt: string;
  order?: {
    id?: string;
    orderCode: string;
    paymentStatus?: string;
    fulfillmentStatus?: string;
  } | null;
  messages?: SupportTicketMessage[];
}

export interface UserNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface CmsFaqItem {
  id: string;
  question: string;
  answer: string;
  category: string;
  sortOrder: number;
}
