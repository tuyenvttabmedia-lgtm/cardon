import type { EsimPreviewOffer } from '@/lib/esim-offers';

export type EsimRegion = 'asia' | 'europe' | 'america' | 'oceania' | 'africa';

export const ESIM_REGIONS: { id: EsimRegion; label: string }[] = [
  { id: 'asia', label: 'Châu Á' },
  { id: 'europe', label: 'Châu Âu' },
  { id: 'america', label: 'Châu Mỹ' },
  { id: 'oceania', label: 'Châu Đại Dương' },
  { id: 'africa', label: 'Châu Phi' },
];

export const PLAN_GROUPS = [
  { id: 'Standard Fixed', label: 'Dung lượng cố định', note: 'Dùng đến khi hết dung lượng hoặc hết hạn.' },
  { id: 'Standard Unlimited Lite', label: 'Lite', note: '1 GB tốc độ thường mỗi 24 giờ, sau đó giới hạn 512 Kbps.' },
  { id: 'Standard Unlimited Essential', label: 'Essential', note: '1 GB tốc độ thường mỗi 24 giờ, sau đó giới hạn 1,25 Mbps.' },
  { id: 'Standard Unlimited Plus', label: 'Plus', note: '2 GB tốc độ thường mỗi 24 giờ, sau đó giới hạn 2 Mbps.' },
] as const;

const REGION_BY_ISO: Record<string, EsimRegion> = {
  JP: 'asia',
  KR: 'asia',
  TH: 'asia',
  CN: 'asia',
  TW: 'asia',
  SG: 'asia',
  MY: 'asia',
  ID: 'asia',
  PH: 'asia',
  HK: 'asia',
  IN: 'asia',
  KH: 'asia',
  ASIA: 'asia',
  GB: 'europe',
  FR: 'europe',
  DE: 'europe',
  IT: 'europe',
  ES: 'europe',
  EUROPE: 'europe',
  US: 'america',
  CA: 'america',
  AU: 'oceania',
  NZ: 'oceania',
  AE: 'asia',
  TR: 'asia',
  LA: 'asia',
  MO: 'asia',
  MV: 'asia',
  NL: 'europe',
  CH: 'europe',
  AT: 'europe',
  PT: 'europe',
  GR: 'europe',
  EG: 'africa',
  MX: 'america',
  BE: 'europe',
  IE: 'europe',
  CZ: 'europe',
  QA: 'asia',
  SA: 'asia',
  LK: 'asia',
  NP: 'asia',
  GE: 'asia',
  JO: 'asia',
  OM: 'asia',
  BH: 'asia',
  MA: 'africa',
  ZA: 'africa',
  HR: 'europe',
  SE: 'europe',
  NO: 'europe',
  DK: 'europe',
  IS: 'europe',
  BR: 'america',
  PL: 'europe',
  FI: 'europe',
  HU: 'europe',
  RO: 'europe',
  UA: 'europe',
  BG: 'europe',
  SK: 'europe',
  SI: 'europe',
  LT: 'europe',
  LV: 'europe',
  EE: 'europe',
  LU: 'europe',
  MT: 'europe',
  CY: 'europe',
  RS: 'europe',
  AL: 'europe',
  PK: 'asia',
  BD: 'asia',
  KZ: 'asia',
  UZ: 'asia',
  MN: 'asia',
  BN: 'asia',
  KG: 'asia',
  VN: 'asia',
  KW: 'asia',
  LB: 'asia',
  AR: 'america',
  CL: 'america',
  PE: 'america',
  CO: 'america',
  FJ: 'oceania',
  KE: 'africa',
  MU: 'africa',
};

const FEATURED_PHOTO: Record<string, string> = {
  JP: '/images/esim/dest/jp.jpg',
  KR: '/images/esim/dest/kr.jpg',
  TH: '/images/esim/dest/th.jpg',
  CN: '/images/esim/dest/cn.jpg',
  TW: '/images/esim/dest/tw.jpg',
  SG: '/images/esim/dest/sg.jpg',
  MY: '/images/esim/dest/my.jpg',
  ID: '/images/esim/dest/id.jpg',
  PH: '/images/esim/dest/ph.jpg',
  HK: '/images/esim/dest/hk.jpg',
  IN: '/images/esim/dest/in.jpg',
  KH: '/images/esim/dest/kh.jpg',
  US: '/images/esim/dest/us.jpg',
  CA: '/images/esim/dest/ca.jpg',
  GB: '/images/esim/dest/gb.jpg',
  FR: '/images/esim/dest/fr.jpg',
  DE: '/images/esim/dest/de.jpg',
  IT: '/images/esim/dest/it.jpg',
  ES: '/images/esim/dest/es.jpg',
  AU: '/images/esim/dest/au.jpg',
  NZ: '/images/esim/dest/nz.jpg',
  AE: '/images/esim/dest/ae.jpg',
  TR: '/images/esim/dest/tr.jpg',
  LA: '/images/esim/dest/la.jpg',
  MO: '/images/esim/dest/mo.jpg',
  NL: '/images/esim/dest/nl.jpg',
  CH: '/images/esim/dest/ch.jpg',
  AT: '/images/esim/dest/at.jpg',
  PT: '/images/esim/dest/pt.jpg',
  GR: '/images/esim/dest/gr.jpg',
  MV: '/images/esim/dest/mv.jpg',
  EG: '/images/esim/dest/eg.jpg',
  MX: '/images/esim/dest/mx.jpg',
  BE: '/images/esim/dest/be.jpg',
  IE: '/images/esim/dest/ie.jpg',
  CZ: '/images/esim/dest/cz.jpg',
  QA: '/images/esim/dest/qa.jpg',
  SA: '/images/esim/dest/sa.jpg',
  LK: '/images/esim/dest/lk.jpg',
  NP: '/images/esim/dest/np.jpg',
  GE: '/images/esim/dest/ge.jpg',
  JO: '/images/esim/dest/jo.jpg',
  OM: '/images/esim/dest/om.jpg',
  BH: '/images/esim/dest/bh.jpg',
  MA: '/images/esim/dest/ma.jpg',
  ZA: '/images/esim/dest/za.jpg',
  HR: '/images/esim/dest/hr.jpg',
  SE: '/images/esim/dest/se.jpg',
  NO: '/images/esim/dest/no.jpg',
  DK: '/images/esim/dest/dk.jpg',
  IS: '/images/esim/dest/is.jpg',
  BR: '/images/esim/dest/br.jpg',
  PL: '/images/esim/dest/pl.jpg',
  FI: '/images/esim/dest/fi.jpg',
  HU: '/images/esim/dest/hu.jpg',
  RO: '/images/esim/dest/ro.jpg',
  UA: '/images/esim/dest/ua.jpg',
  BG: '/images/esim/dest/bg.jpg',
  SK: '/images/esim/dest/sk.jpg',
  SI: '/images/esim/dest/si.jpg',
  LT: '/images/esim/dest/lt.jpg',
  LV: '/images/esim/dest/lv.jpg',
  EE: '/images/esim/dest/ee.jpg',
  LU: '/images/esim/dest/lu.jpg',
  MT: '/images/esim/dest/mt.jpg',
  CY: '/images/esim/dest/cy.jpg',
  RS: '/images/esim/dest/rs.jpg',
  AL: '/images/esim/dest/al.jpg',
  PK: '/images/esim/dest/pk.jpg',
  BD: '/images/esim/dest/bd.jpg',
  KZ: '/images/esim/dest/kz.jpg',
  UZ: '/images/esim/dest/uz.jpg',
  MN: '/images/esim/dest/mn.jpg',
  BN: '/images/esim/dest/bn.jpg',
  KG: '/images/esim/dest/kg.jpg',
  VN: '/images/esim/dest/vn.jpg',
  KW: '/images/esim/dest/kw.jpg',
  LB: '/images/esim/dest/lb.jpg',
  AR: '/images/esim/dest/ar.jpg',
  CL: '/images/esim/dest/cl.jpg',
  PE: '/images/esim/dest/pe.jpg',
  CO: '/images/esim/dest/co.jpg',
  FJ: '/images/esim/dest/fj.jpg',
  KE: '/images/esim/dest/ke.jpg',
  MU: '/images/esim/dest/mu.jpg',
  ASIA: '/images/esim/dest/asia.jpg',
  EUROPE: '/images/esim/dest/europe.jpg',
  WORLD: '/images/esim/dest/world.jpg',
};

export function destPhotoFor(iso: string, _remote?: string | null): string {
  return FEATURED_PHOTO[iso.toUpperCase()] ?? '/images/esim/dest/asia.jpg';
}

const DEST_GALLERY_KEYS: Record<string, string[]> = {
  JP: ['jp', 'jp-2', 'jp-3', 'jp-4'],
  KR: ['kr', 'kr-2', 'kr-3', 'kr-4'],
  TH: ['th', 'th-2', 'th-3', 'th-4'],
  CN: ['cn', 'cn-2', 'cn-3', 'cn-4'],
  TW: ['tw', 'tw-2', 'tw-3', 'tw-4'],
  SG: ['sg', 'sg-2', 'sg-3', 'sg-4'],
  MY: ['my', 'my-2', 'my-3', 'my-4'],
  ID: ['id', 'id-2', 'id-3', 'id-5'],
  PH: ['ph', 'ph-2', 'ph-3', 'ph-4'],
  HK: ['hk', 'hk-2', 'hk-3', 'hk-4'],
  IN: ['in', 'in-2', 'in-3', 'in-6'],
  KH: ['kh', 'kh-2', 'kh-3', 'kh-4'],
  US: ['us', 'us-2', 'us-3', 'us-4'],
  CA: ['ca', 'ca-2', 'ca-3', 'ca-4'],
  GB: ['gb', 'gb-2', 'gb-3', 'gb-4'],
  FR: ['fr', 'fr-2', 'fr-3', 'fr-4'],
  DE: ['de', 'de-2', 'de-3', 'de-4'],
  IT: ['it', 'it-2', 'it-3', 'it-4'],
  ES: ['es', 'es-2', 'es-3', 'es-4'],
  AU: ['au', 'au-2', 'au-4', 'au-3'],
  NZ: ['nz', 'nz-2', 'nz-4', 'nz-5'],
  AE: ['ae', 'ae-3', 'ae-4', 'ae-5'],
  TR: ['tr', 'tr-2', 'tr-3', 'tr-4'],
  NL: ['nl', 'nl-2', 'nl-3', 'nl-4'],
  CH: ['ch', 'ch-2', 'ch-3', 'ch-4'],
  AT: ['at', 'at-2', 'at-3', 'at-4'],
  PT: ['pt', 'pt-2', 'pt-3', 'pt-4'],
  GR: ['gr', 'gr-2', 'gr-3', 'gr-5'],
  MV: ['mv', 'mv-2', 'mv-3', 'mv-4'],
  EG: ['eg', 'eg-2', 'eg-4', 'eg-5'],
  MX: ['mx', 'mx-3', 'mx-4', 'mx-6'],
  LA: ['la', 'la-5', 'la-3', 'la-6'],
  MO: ['mo', 'mo-2', 'mo-3', 'mo-4'],
  BE: ['be', 'be-2', 'be-3', 'be-4'],
  IE: ['ie', 'ie-2', 'ie-3', 'ie-5'],
  CZ: ['cz', 'cz-2', 'cz-3', 'cz-4'],
  QA: ['qa', 'qa-2', 'qa-3', 'qa-4'],
  SA: ['sa', 'ae', 'qa', 'tr'],
  LK: ['lk', 'in', 'mv', 'th'],
  NP: ['np', 'in', 'cn', 'kh'],
  GE: ['ge', 'tr', 'ae', 'europe'],
  JO: ['jo', 'ae', 'eg', 'tr'],
  OM: ['om', 'ae', 'qa', 'sa'],
  BH: ['bh', 'ae', 'qa', 'sa'],
  MA: ['ma', 'eg', 'es', 'pt'],
  ZA: ['za', 'eg', 'au', 'br'],
  HR: ['hr', 'it', 'gr', 'at'],
  SE: ['se', 'no', 'dk', 'de'],
  NO: ['no', 'se', 'dk', 'is'],
  DK: ['dk', 'se', 'no', 'de'],
  IS: ['is', 'no', 'se', 'gb'],
  BR: ['br', 'mx', 'us', 'pt'],
  PL: ['pl', 'pl-2', 'pl-3', 'pl-4'],
  FI: ['fi', 'fi-2', 'fi-3', 'fi-4'],
  HU: ['hu', 'hu-2', 'hu-3', 'hu-4'],
  RO: ['ro', 'ro-2', 'ro-3', 'ro-4'],
  UA: ['ua', 'ua-2', 'ua-3', 'ua-4'],
  BG: ['bg', 'bg-2', 'bg-3', 'bg-4'],
  SK: ['sk', 'sk-2', 'sk-3', 'sk-4'],
  SI: ['si', 'si-2', 'si-3', 'si-4'],
  LT: ['lt', 'lt-2', 'lt-3', 'lt-4'],
  LV: ['lv', 'lv-2', 'lv-3', 'lv-4'],
  EE: ['ee', 'ee-2', 'ee-3', 'ee-4'],
  LU: ['lu', 'lu-2', 'lu-3', 'lu-4'],
  MT: ['mt', 'mt-2', 'mt-3', 'mt-4'],
  CY: ['cy', 'cy-2', 'cy-3', 'cy-4'],
  RS: ['rs', 'rs-2', 'rs-3', 'rs-4'],
  AL: ['al', 'al-2', 'al-3', 'al-4'],
  PK: ['pk', 'pk-2', 'pk-3', 'pk-4'],
  BD: ['bd', 'bd-2', 'bd-3', 'bd-4'],
  KZ: ['kz', 'kz-2', 'kz-3', 'kz-4'],
  UZ: ['uz', 'uz-2', 'uz-3', 'uz-4'],
  MN: ['mn', 'mn-2', 'mn-3', 'mn-4'],
  BN: ['bn', 'bn-2', 'bn-3', 'bn-4'],
  KG: ['kg', 'kg-2', 'kg-3', 'kg-4'],
  VN: ['vn', 'vn-2', 'vn-3', 'vn-4'],
  KW: ['kw', 'kw-2', 'kw-3', 'kw-4'],
  LB: ['lb', 'lb-2', 'lb-3', 'lb-4'],
  AR: ['ar', 'ar-2', 'ar-3', 'ar-4'],
  CL: ['cl', 'cl-2', 'cl-3', 'cl-4'],
  PE: ['pe', 'pe-2', 'pe-3', 'pe-4'],
  CO: ['co', 'co-2', 'co-3', 'co-4'],
  FJ: ['fj', 'fj-2', 'fj-3', 'fj-4'],
  KE: ['ke', 'ke-2', 'ke-3', 'ke-4'],
  MU: ['mu', 'mu-2', 'mu-3', 'mu-4'],
  ASIA: ['asia', 'jp', 'th', 'sg'],
  EUROPE: ['europe', 'gb', 'fr', 'it'],
  WORLD: ['world', 'asia', 'europe', 'us'],
};

function destGalleryKeys(iso: string): string[] {
  const key = iso.toUpperCase();
  return DEST_GALLERY_KEYS[key] ?? [iso.toLowerCase()];
}

function destFile(key: string): string {
  const upper = key.toUpperCase();
  return FEATURED_PHOTO[upper] ?? `/images/esim/dest/${key}.jpg`;
}

export function uniqueImageUrls(urls: Array<string | null | undefined>, limit = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of urls) {
    const value = url?.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}

export function destGalleryFor(iso: string): string[] {
  return uniqueImageUrls(destGalleryKeys(iso).map((key) => destFile(key)), 4);
}

export function offerGallery(offer: EsimPreviewOffer, _siblings: EsimPreviewOffer[] = []): string[] {
  return destGalleryFor(offer.countryIso);
}

export const EXPLORE_POPULAR_LIMIT = 10;

export interface EsimCountry {
  iso: string;
  name: string;
  region: EsimRegion | null;
  count: number;
  fromPrice: number;
  fromChargeCurrency?: string | null;
  fromChargeAmount?: string | null;
  operators: string[];
  speedLabel: string;
  photo: string | null;
}

export function foldEsimText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function isUnlimitedDataLabel(label: string): boolean {
  return /^(không giới hạn|unlimited)\b/i.test(label.trim());
}

export function dataAmountMb(label: string): number {
  if (isUnlimitedDataLabel(label)) return Number.POSITIVE_INFINITY;
  const amount = Number(label.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(amount)) return 0;
  return label.includes('MB') ? amount : amount * 1000;
}

export function durationDays(label: string): number {
  return Number(label.replace(/[^\d]/g, '')) || 0;
}

export function countriesFromOffers(offers: EsimPreviewOffer[]): EsimCountry[] {
  const byIso = new Map<string, EsimCountry>();
  for (const offer of offers) {
    const iso = (offer.countryIso || '').toUpperCase();
    if (!iso) continue;
    const current = byIso.get(iso);
    if (!current) {
      byIso.set(iso, {
        iso,
        name: offer.countryName || iso,
        region: REGION_BY_ISO[iso] ?? null,
        count: 1,
        fromPrice: offer.sellPriceVnd,
        fromChargeCurrency: offer.chargeCurrency ?? null,
        fromChargeAmount: offer.chargeAmount ?? null,
        operators: [...offer.operators],
        speedLabel: offer.speedLabel,
        photo: destPhotoFor(iso, offer.countryImageUrl || offer.photo),
      });
      continue;
    }
    current.count += 1;
    if (offer.sellPriceVnd < current.fromPrice) {
      current.fromPrice = offer.sellPriceVnd;
      current.fromChargeCurrency = offer.chargeCurrency ?? null;
      current.fromChargeAmount = offer.chargeAmount ?? null;
    }
    if (!current.photo || current.photo.startsWith('/images/')) {
      const nextPhoto = destPhotoFor(iso, offer.countryImageUrl || offer.photo);
      if (nextPhoto) current.photo = nextPhoto;
    }
    if (offer.speedLabel && !current.speedLabel) current.speedLabel = offer.speedLabel;
    for (const operator of offer.operators) {
      if (!current.operators.includes(operator)) current.operators.push(operator);
    }
    for (const network of offer.networks ?? []) {
      if (!current.operators.includes(network)) current.operators.push(network);
    }
  }
  return [...byIso.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

export function countryPlansHref(iso: string, fromQuery = ''): string {
  const base = `/esim/quoc-gia/${iso.toUpperCase()}`;
  return fromQuery ? `${base}?from=${encodeURIComponent(fromQuery)}` : base;
}

export function directoryHref(query = ''): string {
  const source = new URLSearchParams(query);
  const safe = new URLSearchParams();
  for (const key of ['q', 'region', 'letter', 'sort', 'page']) {
    const value = source.get(key);
    if (value) safe.set(key, value);
  }
  const next = safe.toString();
  return next ? `/esim/diem-den?${next}` : '/esim/diem-den';
}

export function sanitizeEsimBack(value: string | undefined): string | null {
  if (!value || value.includes('\\')) return null;
  let url: URL;
  try {
    url = new URL(value, 'https://cardon.local');
  } catch {
    return null;
  }
  if (url.origin !== 'https://cardon.local') return null;
  const allowed =
    url.pathname === '/esim/diem-den' || /^\/esim\/quoc-gia\/[A-Za-z]{2,8}$/.test(url.pathname);
  if (!allowed) return null;
  return `${url.pathname}${url.search}`;
}

export function featuredOffers(
  offers: EsimPreviewOffer[],
  mode: 'popular' | 'price' | 'data' | 'duration',
): EsimPreviewOffer[] {
  const fixed = offers.filter((offer) => offer.groupLabel === 'Standard Fixed');
  const pool = fixed.length > 0 ? fixed : offers;
  if (mode === 'popular') {
    const byCountry = new Map<string, EsimPreviewOffer[]>();
    for (const offer of [...pool].sort((a, b) => a.sellPriceVnd - b.sellPriceVnd)) {
      const list = byCountry.get(offer.countryIso) ?? [];
      list.push(offer);
      byCountry.set(offer.countryIso, list);
    }
    const groups = [...byCountry.values()];
    const picks: EsimPreviewOffer[] = [];
    const longest = groups.reduce((max, group) => Math.max(max, group.length), 0);
    // Desktop shows 2×5; mobile shows first 6 (3×2) via CSS grid + slice in UI.
    for (let index = 0; index < longest && picks.length < 10; index += 1) {
      for (const group of groups) {
        const offer = group[index];
        if (offer && picks.length < 10) picks.push(offer);
      }
    }
    return picks;
  }
  const sorted = [...pool].sort((a, b) => {
    if (mode === 'price') return a.sellPriceVnd - b.sellPriceVnd;
    if (mode === 'data') return dataAmountMb(b.dataLabel) - dataAmountMb(a.dataLabel);
    return durationDays(b.durationLabel) - durationDays(a.durationLabel);
  });
  return sorted.slice(0, 10);
}

export const DIRECTORY_PAGE_SIZE = 32;
export const POPULAR_ISO = ['JP', 'KR', 'TH', 'TW', 'SG', 'AE', 'TR', 'US', 'GB', 'EUROPE', 'ASIA', 'AU'] as const;
