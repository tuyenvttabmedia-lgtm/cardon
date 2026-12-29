import { getApiBaseUrl } from '@/lib/utils';
import { getAccessToken, getRefreshToken, setAuthSession, clearAuthSession, getStoredUser } from '@/lib/auth-storage';
import type {
  AccountCard,
  AccountOrder,
  AccountProfile,
  AccountTopup,
  AccountDataOrder,
  ApiErrorResponse,
  ApiSuccessResponse,
  AuthResult,
  CreateOrderPayload,
  CreatePaymentPayload,
  Category,
  Order,
  OrderCardsResponse,
  OrderDeliveryResponse,
  Payment,
  Product,
  RegisterPayload,
} from '@/types/api';

export class ApiClientError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
  headers?: Record<string, string>;
}

async function parseResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const cfMitigated = response.headers.get('cf-mitigated');
  if (!contentType.includes('application/json')) {
    // Upstream/origin down (nginx/CF 502 HTML) — not a Managed Challenge.
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new ApiClientError(
        'Dịch vụ tạm thời không phản hồi. Vui lòng thử lại sau ít phút.',
        response.status,
        'UPSTREAM_UNAVAILABLE',
      );
    }
    // Cloudflare Managed Challenge / WAF: HTML 403 or cf-mitigated=challenge without JSON.
    // Do not treat every HTML body as edge block — nginx error pages are also HTML.
    if (response.status === 403 || cfMitigated === 'challenge') {
      throw new ApiClientError(
        'Yêu cầu bị chặn bởi bảo vệ biên. Tải lại trang và thử lại sau ít phút.',
        response.status || 403,
        'EDGE_BLOCKED',
      );
    }
    throw new ApiClientError(
      response.ok ? 'Phản hồi API không hợp lệ (không phải JSON)' : `Yêu cầu thất bại (${response.status})`,
      response.status,
    );
  }

  const payload = (await response.json()) as ApiSuccessResponse<T> | ApiErrorResponse;

  if (!response.ok || !('success' in payload) || !payload.success) {
    const errorPayload = payload as ApiErrorResponse;
    const { code, message, ...rest } = errorPayload.error ?? { code: undefined, message: undefined };
    throw new ApiClientError(
      message ?? 'Yêu cầu thất bại',
      response.status,
      code,
      rest,
    );
  }

  return payload.data;
}

let refreshInFlight: Promise<string | null> | null = null;

/**
 * API thu hồi refresh token cũ ngay khi cấp token mới, nên nhiều request 401 cùng lúc
 * phải dùng chung một lượt làm mới — nếu không, request chậm chân sẽ gửi token đã bị
 * thu hồi và làm người dùng bị đăng xuất giữa phiên.
 */
export function refreshAccessToken(): Promise<string | null> {
  refreshInFlight ??= requestNewAccessToken().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function requestNewAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    // Mất mạng tạm thời: giữ phiên để lần gọi sau thử lại.
    return null;
  }

  if (!response.ok) {
    // Chỉ khi API từ chối danh tính mới coi là hết phiên; lỗi máy chủ thì giữ nguyên.
    if (response.status === 401 || response.status === 403) {
      clearAuthSession();
    }
    return null;
  }

  const data = await parseResponse<Omit<AuthResult, 'user'>>(response);
  const user = getStoredUser();
  setAuthSession({
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    user,
  });
  return data.accessToken;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  if (options.auth !== false) {
    const token = getAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response = await fetch(`${getApiBaseUrl()}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });

  if (response.status === 401 && options.auth !== false && getRefreshToken()) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      headers.Authorization = `Bearer ${newToken}`;
      response = await fetch(`${getApiBaseUrl()}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
      });
    }
  }

  return parseResponse<T>(response);
}

export const authApi = {
  login(identifier: string, password: string) {
    return apiRequest<AuthResult>('/auth/login', {
      method: 'POST',
      body: { identifier, password },
      auth: false,
    });
  },
  register(payload: RegisterPayload) {
    return apiRequest<AuthResult>('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },
  agentRegistrationMode() {
    return apiRequest<{ mode: 'INVITE_ONLY' | 'PUBLIC_APPROVAL' | 'DISABLED' }>(
      '/auth/agent-registration-mode',
      { auth: false },
    );
  },
  agentRegister(payload: {
    accountType: 'PERSONAL' | 'HOUSEHOLD' | 'COMPANY';
    email: string;
    phone: string;
    password: string;
    confirmPassword: string;
    acceptTerms: boolean;
    inviteToken?: string;
    captchaToken?: string;
  }) {
    return apiRequest<{
      ok: boolean;
      requiresEmailVerification: boolean;
      email: string;
      message: string;
      partnerLoginUrl: string;
    }>('/auth/agent-register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },
  forgotPassword(email: string) {
    return apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
      auth: false,
    });
  },
  resetPassword(token: string, newPassword: string) {
    return apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: { token, newPassword },
      auth: false,
    });
  },
  me() {
    return apiRequest<AuthResult['user'] & { permissions?: string[] }>('/auth/me');
  },
};

export const contactApi = {
  submit(body: {
    name: string;
    email: string;
    phone?: string;
    subject: string;
    message: string;
  }) {
    return apiRequest<{ id: string; message: string }>('/contact', {
      method: 'POST',
      body,
      auth: false,
    });
  },
};

export const accountApi = {
  getProfile() {
    return apiRequest<AccountProfile>('/account/profile');
  },
  updateProfile(body: { fullName?: string; phone?: string }) {
    return apiRequest<AccountProfile>('/account/profile', { method: 'PATCH', body });
  },
  changePassword(body: { oldPassword: string; newPassword: string; confirmPassword: string }) {
    return apiRequest<{ message: string }>('/account/change-password', { method: 'POST', body });
  },
  listOrders(
    tab: 'all' | 'processing' | 'completed' = 'all',
    type?: 'CARD' | 'TOPUP' | 'DATA' | 'ESIM',
    skip = 0,
    take = 15,
  ) {
    const params = new URLSearchParams();
    if (tab !== 'all') params.set('tab', tab);
    if (type) params.set('type', type);
    if (skip > 0) params.set('skip', String(skip));
    if (take !== 15) params.set('take', String(take));
    const qs = params.toString();
    return apiRequest<import('@/types/api').PaginatedList<AccountOrder>>(
      `/account/orders${qs ? `?${qs}` : ''}`,
    );
  },
  listEsimProfiles() {
    return apiRequest<import('@/types/api').EsimDelivery[]>('/esim/profiles');
  },
  getEsimProfile(orderId: string) {
    return apiRequest<import('@/types/api').EsimDelivery>(`/esim/profiles/${orderId}`);
  },
  getEsimUsage(orderId: string) {
    return apiRequest<{
      iccidMasked: string | null;
      usage: import('@/types/api').EsimUsageSnapshot | null;
    }>(`/esim/profiles/${orderId}/usage`);
  },
  listEsimTopups(orderId: string) {
    return apiRequest<{
      iccidMasked: string | null;
      packages: import('@/types/api').EsimTopupPackageOffer[];
    }>(`/esim/profiles/${orderId}/topups`);
  },
  createEsimTopup(
    orderId: string,
    body: {
      packageId: string;
      paymentMethodCode: string;
      invoiceRequired?: boolean;
      companyName?: string;
      taxCode?: string;
      address?: string;
      invoiceEmail?: string;
    },
  ) {
    return apiRequest<import('@/types/api').Order>(`/esim/profiles/${orderId}/topups`, {
      method: 'POST',
      body,
    });
  },
  listCards(skip = 0, take = 15, homeService?: 'GAME_CARD' | 'PHONE_CARD') {
    const params = new URLSearchParams();
    if (skip > 0) params.set('skip', String(skip));
    if (take !== 15) params.set('take', String(take));
    if (homeService) params.set('homeService', homeService);
    const qs = params.toString();
    return apiRequest<import('@/types/api').PaginatedList<AccountCard>>(
      `/account/cards${qs ? `?${qs}` : ''}`,
    );
  },
  listTopups(skip = 0, take = 15) {
    const params = new URLSearchParams();
    if (skip > 0) params.set('skip', String(skip));
    if (take !== 15) params.set('take', String(take));
    const qs = params.toString();
    return apiRequest<import('@/types/api').PaginatedList<AccountTopup>>(
      `/account/topups${qs ? `?${qs}` : ''}`,
    );
  },
  listDataOrders() {
    return apiRequest<AccountDataOrder[]>('/account/data');
  },
};

export const notificationApi = {
  list() {
    return apiRequest<import('@/types/api').UserNotification[]>('/account/notifications');
  },
  unreadCount() {
    return apiRequest<{ count: number }>('/account/notifications/unread-count');
  },
  markRead(id: string) {
    return apiRequest<{ count: number }>(`/account/notifications/${id}/read`, { method: 'PATCH' });
  },
  markAllRead() {
    return apiRequest<{ count: number }>('/account/notifications/read-all', { method: 'PATCH' });
  },
};

export const supportApi = {
  listTickets() {
    return apiRequest<import('@/types/api').SupportTicket[]>('/account/support/tickets');
  },
  getTicket(id: string) {
    return apiRequest<import('@/types/api').SupportTicket>(`/account/support/tickets/${id}`);
  },
  createTicket(body: {
    subject: string;
    message: string;
    orderId?: string;
    priority?: 'LOW' | 'NORMAL' | 'HIGH';
    captchaToken?: string;
  }) {
    return apiRequest<import('@/types/api').SupportTicket>('/account/support/tickets', {
      method: 'POST',
      body,
    });
  },
  addMessage(ticketId: string, body: { message: string; attachmentUrl?: string }) {
    return apiRequest<import('@/types/api').SupportTicket>(
      `/account/support/tickets/${ticketId}/messages`,
      { method: 'POST', body },
    );
  },
  async uploadScreenshot(file: File) {
    const form = new FormData();
    form.append('file', file);
    const token = getAccessToken();
    const response = await fetch(`${getApiBaseUrl()}/account/support/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    return parseResponse<{ url: string; filename?: string }>(response);
  },
  /**
   * Open support attachment via authenticated API (W2 — public /uploads/support blocked).
   * Accepts legacy `/uploads/support/...` and `/account/support/files/...` URLs.
   */
  async openAttachment(attachmentUrl: string) {
    const markers = [
      '/account/support/files/',
      '/admin/support/files/',
      '/uploads/support/',
    ];
    let filename = attachmentUrl.trim();
    for (const marker of markers) {
      const idx = filename.indexOf(marker);
      if (idx >= 0) {
        filename = decodeURIComponent(filename.slice(idx + marker.length).split('?')[0] ?? '');
        break;
      }
    }
    const token = getAccessToken();
    const response = await fetch(
      `${getApiBaseUrl()}/account/support/files/${encodeURIComponent(filename)}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      throw new ApiClientError('Không mở được ảnh đính kèm', response.status);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    window.open(objectUrl, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  },
};

export const productApi = {
  listCategories() {
    return apiRequest<Category[]>('/products/categories', { auth: false });
  },
  listProducts() {
    return apiRequest<Product[]>('/products', { auth: false });
  },
  retailMarket() {
    return apiRequest<{ market: 'VN' | 'INTL' }>('/products/market', { auth: false });
  },
  getProduct(id: string) {
    return apiRequest<Product>(`/products/${id}`, { auth: false });
  },
  getProductBySlug(slug: string) {
    return apiRequest<Product>(`/products/by-slug/${encodeURIComponent(slug)}`, {
      auth: false,
    });
  },
};

export const orderApi = {
  create(payload: CreateOrderPayload, idempotencyKey?: string) {
    return apiRequest<Order>('/orders', {
      method: 'POST',
      body: payload,
      headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : undefined,
    });
  },
  lookup(orderCode: string, email: string) {
    const params = new URLSearchParams({ orderCode, email });
    return apiRequest<OrderDeliveryResponse>(`/orders/lookup?${params}`, { auth: false });
  },
  lookupDelivery(orderCode: string, email: string) {
    const params = new URLSearchParams({ orderCode, email });
    return apiRequest<OrderDeliveryResponse>(`/orders/lookup/delivery?${params}`, {
      auth: false,
    });
  },
  getDelivery(orderId: string, guestEmail?: string) {
    const params = guestEmail ? `?email=${encodeURIComponent(guestEmail)}` : '';
    return apiRequest<OrderDeliveryResponse>(`/orders/${orderId}/delivery${params}`, {
      auth: !guestEmail,
    });
  },
  revealPin(orderId: string, cardId: string, guestEmail?: string) {
    return apiRequest<import('@/types/api').RevealPinResponse>(
      `/orders/${orderId}/cards/${cardId}/reveal-pin`,
      {
        method: 'POST',
        body: guestEmail ? { email: guestEmail } : {},
        auth: !guestEmail,
      },
    );
  },
  revealEsim(orderId: string, guestEmail?: string) {
    return apiRequest<import('@/types/api').EsimInstallReveal>(`/orders/${orderId}/esim/reveal`, {
      method: 'POST',
      body: guestEmail ? { email: guestEmail } : {},
      auth: !guestEmail,
    });
  },
  getById(id: string) {
    return apiRequest<Order>(`/orders/${id}`);
  },
  list() {
    return apiRequest<Order[]>('/orders');
  },
  lookupCards(orderCode: string, email: string) {
    const params = new URLSearchParams({ orderCode, email });
    return apiRequest<OrderCardsResponse>(`/orders/lookup/cards?${params}`, {
      auth: false,
    });
  },
  getCards(orderId: string) {
    return apiRequest<OrderCardsResponse>(`/orders/${orderId}/cards`);
  },
};

export const paymentApi = {
  create(payload: CreatePaymentPayload, idempotencyKey: string) {
    return apiRequest<Payment>('/payments', {
      method: 'POST',
      body: payload,
      headers: { 'idempotency-key': idempotencyKey },
    });
  },
  syncFromGateway(orderId: string, guestEmail?: string) {
    return apiRequest<{
      paymentReference: string;
      status: string;
      synced: boolean;
      manualReview?: boolean;
    }>(`/payments/orders/${orderId}/sync`, {
      method: 'POST',
      body: guestEmail ? { guestEmail } : {},
    });
  },
};

/** CQT company lookup via MISA TT86 (authenticated checkout). */
export const taxCodeApi = {
  lookup(taxCode: string) {
    const q = new URLSearchParams({ taxCode });
    return apiRequest<{
      ok: true;
      taxCode: string;
      companyName: string;
      address: string;
      activeStatus: string | null;
      status: string | null;
      owner: string | null;
      isActive: boolean;
      source: 'MISA_TT86' | 'VIETQR' | 'XINVOICE';
    }>(`/tax-code/lookup?${q}`);
  },
};
