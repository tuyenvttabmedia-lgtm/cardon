import type { Locale } from '@/lib/i18n/locale';
import { getApiBaseUrl } from '@/lib/utils';

export interface CmsLocaleFields {
  requestedLocale?: Locale;
  contentLocale?: Locale;
  fallback?: boolean;
}

export interface PublicCmsSeo {
  metaTitle: string;
  metaDescription: string;
  metaKeywords?: string | null;
  focusKeyword?: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImage?: string | null;
  canonicalUrl?: string | null;
  robots?: string;
  structuredData?: unknown;
}

export interface PublicCmsPage extends CmsLocaleFields {
  id: string;
  slug: string;
  title: string;
  content: string;
  excerpt: string | null;
  featuredImage: string | null;
  category: string | null;
  categorySlug: string | null;
  tags: string[];
  pageLayout?: 'ARTICLE' | 'LANDING' | 'POLICY';
  publishedAt: string | null;
  seo: PublicCmsSeo | null;
}

export interface PublicCmsNavItem extends CmsLocaleFields {
  slug: string;
  title: string;
  navSortOrder: number;
}

export interface PublicBlogPost extends CmsLocaleFields {
  id: string;
  slug: string;
  title: string;
  content: string;
  excerpt: string | null;
  featuredImage: string | null;
  category: string | null;
  categorySlug: string | null;
  tags: string[];
  publishedAt: string | null;
  seo: PublicCmsSeo | null;
}

interface ApiSuccess<T> {
  success: true;
  data: T;
}

async function cmsFetch<T>(path: string, revalidateSeconds = 60): Promise<T | null> {
  try {
    // Locale-specific CMS bodies must not share a stale Next data-cache entry with VI
    // (EN publish previously left /en/tin-tuc and policy pages on Vietnamese fallback).
    const localeScoped = /(?:\?|&)locale=/.test(path);
    const res = await fetch(
      `${getApiBaseUrl()}${path}`,
      localeScoped
        ? { cache: 'no-store' }
        : { next: { revalidate: revalidateSeconds, tags: ['cms'] } },
    );
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return null;
    const payload = (await res.json()) as ApiSuccess<T>;
    return payload.data;
  } catch {
    return null;
  }
}

export function listBlogPosts(params?: {
  category?: string;
  tag?: string;
  skip?: number;
  take?: number;
  locale?: Locale;
}) {
  const q = new URLSearchParams();
  if (params?.category) q.set('category', params.category);
  if (params?.tag) q.set('tag', params.tag);
  if (params?.skip != null) q.set('skip', String(params.skip));
  if (params?.take != null) q.set('take', String(params.take));
  if (params?.locale) q.set('locale', params.locale);
  const qs = q.toString();
  return cmsFetch<PublicBlogPost[]>(`/cms/blog/posts${qs ? `?${qs}` : ''}`, 120);
}

export function getCmsPage(slug: string, locale?: Locale) {
  const qs = locale ? `?locale=${locale}` : '';
  return cmsFetch<PublicCmsPage>(`/cms/pages/${slug}${qs}`);
}

export function listStaticNavPages(locale?: Locale) {
  const qs = locale ? `?locale=${locale}` : '';
  return cmsFetch<PublicCmsNavItem[]>(`/cms/pages/nav${qs}`, 60);
}

export function getBlogPost(slug: string, locale?: Locale) {
  const qs = locale ? `?locale=${locale}` : '';
  return cmsFetch<{ post: PublicBlogPost; related: PublicBlogPost[] }>(`/cms/blog/posts/${slug}${qs}`);
}

/** Client-only: increment published blog view count (best-effort). */
export async function recordBlogPostView(slug: string): Promise<void> {
  try {
    await fetch(`${getApiBaseUrl()}/cms/blog/posts/${encodeURIComponent(slug)}/view`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      keepalive: true,
    });
  } catch {
    // never block article UX on analytics
  }
}

export interface PublicBlogCategory extends CmsLocaleFields {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  intro: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  ogImageUrl: string | null;
  sortOrder: number;
}

export function listBlogCategories(locale?: Locale) {
  const qs = locale ? `?locale=${locale}` : '';
  return cmsFetch<PublicBlogCategory[]>(`/cms/blog/categories${qs}`, 60);
}

export function getBlogCategory(slug: string, locale?: Locale) {
  const qs = locale ? `?locale=${locale}` : '';
  return cmsFetch<PublicBlogCategory>(`/cms/blog/categories/${slug}${qs}`, 60);
}

export interface PublicFaqCategory {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  icon?: string | null;
  sortOrder: number;
  fallback?: boolean;
}

export interface PublicFaqItem {
  id: string;
  question: string;
  answer: string;
  slug: string;
  featured: boolean;
  sortOrder: number;
  viewCount?: number;
  category: PublicFaqCategory;
  positions: string[];
  updatedAt?: string;
  locale?: Locale;
  fallback?: boolean;
}

export interface PublicFaqListResult {
  items: PublicFaqItem[];
  total: number;
  offset: number;
  limit: number;
}

export interface PublicFaqDetail {
  faq: PublicFaqItem;
  related: PublicFaqItem[];
}

export function listFaqCategories(locale?: Locale) {
  const qs = locale ? `?locale=${locale}` : '';
  return cmsFetch<PublicFaqCategory[]>(`/cms/faq/categories${qs}`, 60);
}

export async function listFaqCategoriesClient(locale?: Locale): Promise<PublicFaqCategory[] | null> {
  try {
    const qs = locale ? `?locale=${locale}` : '';
    const res = await fetch(`${getApiBaseUrl()}/cms/faq/categories${qs}`, { next: { revalidate: 60 } });
    if (!res.ok) return null;
    const payload = (await res.json()) as ApiSuccess<PublicFaqCategory[]>;
    return payload.data ?? [];
  } catch {
    return null;
  }
}

export type FetchFaqsParams = {
  q?: string;
  category?: string;
  position?: string;
  featured?: boolean;
  limit?: number;
  offset?: number;
  locale?: Locale;
};

function buildFaqQuery(params: FetchFaqsParams): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set('q', params.q);
  if (params.category) sp.set('category', params.category);
  if (params.position) sp.set('position', params.position);
  if (params.featured) sp.set('featured', 'true');
  if (params.locale) sp.set('locale', params.locale);
  if (params.limit != null) sp.set('limit', String(params.limit));
  if (params.offset != null && params.offset > 0) sp.set('offset', String(params.offset));
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

/** Server-side FAQ list */
export function listFaqs(params: FetchFaqsParams = {}) {
  return cmsFetch<PublicFaqListResult>(`/cms/faqs${buildFaqQuery(params)}`, 60);
}

/** Client-side FAQ fetch */
export async function fetchFaqsClient(
  params: FetchFaqsParams = {},
): Promise<PublicFaqListResult | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/cms/faqs${buildFaqQuery(params)}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as ApiSuccess<PublicFaqListResult>;
    return payload.data ?? { items: [], total: 0, offset: 0, limit: params.limit ?? 20 };
  } catch {
    return null;
  }
}

export function getFaqDetail(categorySlug: string, slug: string, locale?: Locale) {
  const qs = locale ? `?locale=${locale}` : '';
  return cmsFetch<PublicFaqDetail>(`/cms/faqs/${categorySlug}/${slug}${qs}`, 60);
}

export async function fetchFaqDetailClient(
  categorySlug: string,
  slug: string,
  locale?: Locale,
): Promise<PublicFaqDetail | null> {
  try {
    const qs = locale ? `?locale=${locale}` : '';
    const res = await fetch(`${getApiBaseUrl()}/cms/faqs/${categorySlug}/${slug}${qs}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as ApiSuccess<PublicFaqDetail>;
    return payload.data ?? null;
  } catch {
    return null;
  }
}

export interface EnglishSitemapIndex {
  pages: Array<{
    slug: string;
    type: 'PAGE' | 'PRODUCT_LANDING' | 'BLOG_POST';
    categorySlug: string | null;
    updatedAt: string;
  }>;
  categories: Array<{ slug: string; updatedAt: string }>;
}

/** Published English CMS documents only. Draft and fallback pages are absent. */
export function listEnglishSitemap() {
  return cmsFetch<EnglishSitemapIndex>('/cms/english-sitemap', 60);
}

export function listFaqSitemap() {
  return cmsFetch<Array<{ slug: string; updatedAt: string; category: { slug: string } }>>(
    '/cms/faqs/sitemap',
    300,
  );
}

/** @deprecated use fetchFaqsClient */
export function listFaq(category?: string) {
  const q = category ? `?category=${encodeURIComponent(category)}` : '';
  return cmsFetch<PublicFaqItem[]>(`/cms/faqs${q}`);
}

/** @deprecated use fetchFaqsClient */
export async function fetchFaqClient(category?: string): Promise<PublicFaqItem[] | null> {
  const legacyMap: Record<string, FetchFaqsParams> = {
    homepage: { featured: true, limit: 10 },
    contact: { position: 'contact', limit: 10 },
  };
  const params = category ? legacyMap[category] ?? { category, limit: 20 } : { limit: 20 };
  const result = await fetchFaqsClient(params);
  return result?.items ?? null;
}

export interface CmsThemeSettings {
  logoDesktop: string;
  logoMobile: string;
  /** Wordmark for dark footer; empty falls back to bundled on-dark logo. */
  logoFooter?: string;
  favicon: string;
  ogDefaultImage: string;
  headerMenu: Array<{ label: string; href: string; sortOrder?: number; labelEn?: string; navKey?: string }>;
  footerColumns: Array<{
    title: string;
    titleEn?: string;
    titleKey?: string;
    description?: string;
    descriptionEn?: string;
    links: Array<{ label: string; href: string; labelEn?: string; navKey?: string }>;
  }>;
  companyInfo?: {
    companyName?: string;
    companyNameEn?: string;
    taxCode?: string;
    address?: string;
    addressEn?: string;
    hotline?: string;
    email?: string;
    workingHours?: string;
    workingHoursEn?: string;
    description?: string;
    descriptionEn?: string;
    taxLabelEn?: string;
    addressLabelEn?: string;
    emailLabelEn?: string;
    hotlineLabelEn?: string;
    hoursLabelEn?: string;
    boCongThuongEnabled?: boolean;
    boCongThuongImageUrl?: string;
    boCongThuongLinkUrl?: string;
    googleMapEnabled?: boolean;
    googleMapEmbedUrl?: string;
  };
  contactChannels?: Array<{
    key: 'email' | 'hotline' | 'zalo' | 'fanpage' | 'telegram' | 'address';
    enabled?: boolean;
    value?: string;
    valueEn?: string;
    href?: string;
    label?: string;
    labelEn?: string;
  }>;
  mobileNav?: Array<{
    label: string;
    labelEn?: string;
    navKey?: string;
    icon: string;
    url: string;
    sortOrder?: number;
    requireLogin?: boolean;
    active?: boolean;
  }>;
  homeBackgrounds?: {
    homeHeroBg?: string;
    homeCategoryGameBg?: string;
    homeCategoryPhoneCardBg?: string;
    homeCategoryTopupBg?: string;
    homeCategoryEsimBg?: string;
    hubHeroGameBg?: string;
    hubHeroPhoneBg?: string;
    hubHeroTopupBg?: string;
    hubHeroEsimBg?: string;
    siteFooterBg?: string;
  };
}

export interface PublicSiteConfig {
  company: CmsThemeSettings['companyInfo'];
  siteName?: string;
  publicUrl?: string;
  platformMaintenance?: PlatformMaintenanceStatus;
  orderLimits?: {
    guestMaxOrderAmount: number;
    customerMaxOrderAmount: number;
  };
  topup: {
    adminEnabled: boolean;
    providerConfigured: boolean;
    fulfillmentReady: boolean;
    ready: boolean;
    reason: string | null;
  };
  data: {
    adminEnabled: boolean;
    providerConfigured: boolean;
    fulfillmentReady: boolean;
    ready: boolean;
    reason: string | null;
  };
  /** Mirrors admin “Bật tự động xuất hóa đơn…” — drives company MST form on checkout. */
  einvoice?: {
    enabled: boolean;
    companyInvoiceReady: boolean;
  };
}

export interface PlatformMaintenanceStatus {
  mode: string;
  active: boolean;
  readOnly: boolean;
  maintenance: boolean;
  emergency: boolean;
  reason?: string | null;
  banner?: Record<string, unknown>;
  customerPage?: {
    supportLink?: string;
    telegram?: string;
    facebook?: string;
    hotline?: string;
    estimatedFinish?: string | null;
  };
  schedule?: Record<string, unknown>;
  estimatedFinish?: string | null;
}

export interface CmsBanner {
  id: string;
  title: string;
  imageUrl: string;
  linkUrl?: string | null;
  position: string;
  sortOrder: number;
}

/** Server theme — ISR so homepage TTFB is not blocked on no-store. */
export function getThemeSettings() {
  return cmsFetch<CmsThemeSettings>('/cms/theme', 60);
}

const THEME_CLIENT_TTL_MS = 60_000;
let themeClientCache: { at: number; data: CmsThemeSettings | null } | null = null;
let themeClientInflight: Promise<CmsThemeSettings | null> | null = null;

/**
 * Client theme fetch — one in-flight request shared by Header/Footer/Nav/Home,
 * with a short memory cache so hydrate does not fan out 5–6 identical XHRs.
 */
export async function fetchThemeSettingsClient(): Promise<CmsThemeSettings | null> {
  const now = Date.now();
  if (themeClientCache && now - themeClientCache.at < THEME_CLIENT_TTL_MS) {
    return themeClientCache.data;
  }
  if (themeClientInflight) return themeClientInflight;

  themeClientInflight = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/cms/theme`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return themeClientCache?.data ?? null;
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) return themeClientCache?.data ?? null;
      const payload = (await res.json()) as ApiSuccess<CmsThemeSettings>;
      themeClientCache = { at: Date.now(), data: payload.data };
      return payload.data;
    } catch {
      return themeClientCache?.data ?? null;
    } finally {
      themeClientInflight = null;
    }
  })();

  return themeClientInflight;
}

export function getSiteConfig() {
  return cmsFetch<PublicSiteConfig>('/cms/site-config');
}

export function getPlatformStatus() {
  return cmsFetch<PlatformMaintenanceStatus>('/cms/platform-status', 0);
}

/** Client-side platform status — always fresh for maintenance page. */
export async function fetchPlatformStatusClient(): Promise<PlatformMaintenanceStatus | null> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/cms/platform-status`, { cache: 'no-store' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) return null;
    const payload = (await res.json()) as ApiSuccess<PlatformMaintenanceStatus>;
    return payload.data;
  } catch {
    return null;
  }
}

export function listBanners(position?: string) {
  const q = position ? `?position=${encodeURIComponent(position)}` : '';
  return cmsFetch<CmsBanner[]>(`/cms/banners${q}`);
}

export interface PublicCmsSeoSettings {
  siteTitle: string;
  metaDescription: string;
  googleAnalyticsId: string;
  googleTagManagerId: string;
  searchConsoleVerification: string;
  robotsTxt: string;
  sitemapEnabled: boolean;
  sitemapBaseUrl: string;
  ogImageUrl: string;
}

export function getGlobalSeoSettings() {
  return cmsFetch<PublicCmsSeoSettings>('/cms/seo-settings', 120);
}
