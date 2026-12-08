import { cache } from 'react';
import { translate } from '@/lib/i18n/messages';
import type { Locale } from '@/lib/i18n/locale';
import { getApiBaseUrl } from '@/lib/utils';

export interface EsimPreviewOffer {
  /** Public SEO slug used in `/esim/{id}`. */
  id: string;
  /** Legacy Airalo-style slug for 301 redirects. */
  legacyId?: string;
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  sku: string;
  title: string;
  providerDescription: string;
  summary: string;
  dataLabel: string;
  durationLabel: string;
  speedLabel: string;
  operators: string[];
  groupLabel: string;
  sellPriceVnd: number;
  market?: 'VN' | 'INTL';
  chargeCurrency?: 'VND' | 'USD' | null;
  chargeAmount?: string | null;
  fxRate?: string | null;
  countryIso: string;
  countryName: string;
  testData: false;
  photo?: string | null;
  operatorInfo?: string[];
  shortInfo?: string;
  otherInfo?: string;
  activationPolicy?: string;
  activationLabel?: string;
  apnType?: string;
  apnValue?: string;
  isRoaming?: boolean;
  rechargeable?: boolean;
  networks?: string[];
  countryImageUrl?: string;
  operatorImageUrl?: string;
  fairUsagePolicy?: string;
}

interface ApiSuccess<T> {
  success: true;
  data: T;
}

export type EsimOfferResult =
  | { ok: true; offers: EsimPreviewOffer[]; salesOpen: boolean }
  | { ok: false; error: string };

export type EsimOfferPageResult =
  | {
      ok: true;
      offer: EsimPreviewOffer;
      siblings: EsimPreviewOffer[];
      salesOpen: boolean;
    }
  | { ok: false; error: string; notFound?: boolean };

const OFFERS_REVALIDATE_SECONDS = 90;

function readStorefrontPayload(payload: unknown): { offers: EsimPreviewOffer[]; salesOpen: boolean } | null {
  const data = (payload as ApiSuccess<unknown> | undefined)?.data;
  if (Array.isArray(data)) {
    return { offers: data as EsimPreviewOffer[], salesOpen: false };
  }
  if (data && typeof data === 'object' && Array.isArray((data as { offers?: unknown }).offers)) {
    const body = data as { offers: EsimPreviewOffer[]; salesOpen?: unknown };
    return { offers: body.offers, salesOpen: body.salesOpen === true };
  }
  return null;
}

function readOfferPagePayload(payload: unknown): {
  offer: EsimPreviewOffer;
  siblings: EsimPreviewOffer[];
  salesOpen: boolean;
} | null {
  const data = (payload as ApiSuccess<unknown> | undefined)?.data;
  if (!data || typeof data !== 'object') return null;
  const body = data as {
    offer?: EsimPreviewOffer;
    siblings?: EsimPreviewOffer[];
    salesOpen?: unknown;
  };
  if (!body.offer || typeof body.offer !== 'object') return null;
  return {
    offer: body.offer,
    siblings: Array.isArray(body.siblings) ? body.siblings : [],
    salesOpen: body.salesOpen === true,
  };
}

/** Deduped per-request; Next Data Cache revalidates every 90s. */
export const listEsimPreviewOffers = cache(async (locale: Locale = 'vi'): Promise<EsimOfferResult> => {
  try {
    const query = locale === 'en' ? '?locale=en' : '';
    const response = await fetch(`${getApiBaseUrl()}/esim/offers${query}`, {
      next: { revalidate: OFFERS_REVALIDATE_SECONDS, tags: ['esim-offers'] },
    });
    if (!response.ok) {
      return { ok: false, error: translate(locale, 'esim.loadFail') };
    }
    const parsed = readStorefrontPayload(await response.json());
    if (!parsed) {
      return { ok: false, error: translate(locale, 'esim.badPayload') };
    }
    return { ok: true, offers: parsed.offers, salesOpen: parsed.salesOpen };
  } catch {
    return { ok: false, error: translate(locale, 'error.offline') };
  }
});

/** Full detail offer + lean same-country siblings. */
export const getEsimOfferPage = cache(async (slug: string, locale: Locale = 'vi'): Promise<EsimOfferPageResult> => {
  try {
    const query = locale === 'en' ? '?locale=en' : '';
    const response = await fetch(`${getApiBaseUrl()}/esim/offers/${encodeURIComponent(slug)}${query}`, {
      next: { revalidate: OFFERS_REVALIDATE_SECONDS, tags: ['esim-offers'] },
    });
    if (response.status === 404) {
      return { ok: false, error: translate(locale, 'esim.loadFail'), notFound: true };
    }
    if (!response.ok) {
      return { ok: false, error: translate(locale, 'esim.loadFail') };
    }
    const parsed = readOfferPagePayload(await response.json());
    if (!parsed) {
      return { ok: false, error: translate(locale, 'esim.badPayload') };
    }
    return {
      ok: true,
      offer: parsed.offer,
      siblings: parsed.siblings,
      salesOpen: parsed.salesOpen,
    };
  } catch {
    return { ok: false, error: translate(locale, 'error.offline') };
  }
});

export function offersForCountry(offers: EsimPreviewOffer[], iso: string): EsimPreviewOffer[] {
  const code = iso.trim().toUpperCase();
  return offers.filter((offer) => offer.countryIso.toUpperCase() === code);
}
