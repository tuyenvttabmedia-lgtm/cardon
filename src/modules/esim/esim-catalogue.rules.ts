/** Airalo catalogue lifecycle and localhost publish rules. No provider HTTP. */

export const ESIM_CATALOG_LIFECYCLES = [
  'IMPORTED',
  'MAPPED',
  'REVIEW_REQUIRED',
  'PUBLISHED',
  'INACTIVE',
] as const;

export type EsimCatalogLifecycleName = (typeof ESIM_CATALOG_LIFECYCLES)[number];

/** CardOn floor sell when Airalo RRP is missing or too thin: NET × 1.3. */
export const AIRALO_SELL_MARKUP = 1.3;
/**
 * Keep Airalo RRP only when it is at least this multiple of NET (25% above).
 * Equal / below / thin RRP (under +25%) → fall back to {@link AIRALO_SELL_MARKUP}.
 */
export const AIRALO_RETAIL_MIN_MARKUP = 1.25;
export const DEFAULT_USD_VND_RATE = 26_000;

export const PUBLISH_COUNTRY_ISOS = [
  'JP',
  'KR',
  'TH',
  'CN',
  'TW',
  'SG',
  'MY',
  'ID',
  'PH',
  'HK',
  'AU',
  'US',
  'IN',
  'KH',
  'GB',
  'FR',
  'DE',
  'IT',
  'ES',
  'CA',
  'NZ',
  'AE',
  'TR',
  'NL',
  'CH',
  'AT',
  'PT',
  'GR',
  'MV',
  'EG',
  'MX',
  'LA',
  'MO',
  'BE',
  'IE',
  'CZ',
  'QA',
  // Popular tourist / pilgrimage destinations (VN outbound)
  'SA',
  'LK',
  'NP',
  'GE',
  'JO',
  'OM',
  'BH',
  'MA',
  'ZA',
  'HR',
  'SE',
  'NO',
  'DK',
  'IS',
  'BR',
  // Phase B — demand VN outbound (Europe / Asia / ME / LatAm / islands)
  'PL',
  'FI',
  'HU',
  'RO',
  'UA',
  'BG',
  'SK',
  'SI',
  'LT',
  'LV',
  'EE',
  'LU',
  'MT',
  'CY',
  'RS',
  'AL',
  'PK',
  'BD',
  'KZ',
  'UZ',
  'MN',
  'BN',
  'KG',
  'VN',
  'KW',
  'LB',
  'AR',
  'CL',
  'PE',
  'CO',
  'FJ',
  'KE',
  'MU',
] as const;

export const PUBLISH_REGION_KEYS = ['asia', 'europe', 'world'] as const;

export const COUNTRY_SLUGS: Record<string, string> = {
  JP: 'esim-nhat-ban',
  KR: 'esim-han-quoc',
  TH: 'esim-thai-lan',
  CN: 'esim-trung-quoc',
  TW: 'esim-dai-loan',
  SG: 'esim-singapore',
  MY: 'esim-malaysia',
  ID: 'esim-indonesia',
  PH: 'esim-philippines',
  HK: 'esim-hong-kong',
  AU: 'esim-uc',
  US: 'esim-my',
  IN: 'esim-an-do',
  KH: 'esim-campuchia',
  GB: 'esim-anh',
  FR: 'esim-phap',
  DE: 'esim-duc',
  IT: 'esim-italy',
  ES: 'esim-tay-ban-nha',
  CA: 'esim-canada',
  NZ: 'esim-new-zealand',
  AE: 'esim-uae',
  TR: 'esim-tho-nhi-ky',
  LA: 'esim-lao',
  MO: 'esim-macao',
  NL: 'esim-ha-lan',
  CH: 'esim-thuy-si',
  AT: 'esim-ao',
  PT: 'esim-bo-dao-nha',
  GR: 'esim-hy-lap',
  MV: 'esim-maldives',
  EG: 'esim-ai-cap',
  MX: 'esim-mexico',
  BE: 'esim-bi',
  IE: 'esim-ireland',
  CZ: 'esim-sec',
  QA: 'esim-qatar',
  SA: 'esim-arap-xe-ut',
  LK: 'esim-sri-lanka',
  NP: 'esim-nepal',
  GE: 'esim-georgia',
  JO: 'esim-jordan',
  OM: 'esim-oman',
  BH: 'esim-bahrain',
  MA: 'esim-morocco',
  ZA: 'esim-nam-phi',
  HR: 'esim-croatia',
  SE: 'esim-thuy-dien',
  NO: 'esim-na-uy',
  DK: 'esim-dan-mach',
  IS: 'esim-iceland',
  BR: 'esim-brazil',
  PL: 'esim-ba-lan',
  FI: 'esim-phan-lan',
  HU: 'esim-hungary',
  RO: 'esim-romania',
  UA: 'esim-ukraine',
  BG: 'esim-bulgaria',
  SK: 'esim-slovakia',
  SI: 'esim-slovenia',
  LT: 'esim-lithuania',
  LV: 'esim-latvia',
  EE: 'esim-estonia',
  LU: 'esim-luxembourg',
  MT: 'esim-malta',
  CY: 'esim-cyprus',
  RS: 'esim-serbia',
  AL: 'esim-albania',
  PK: 'esim-pakistan',
  BD: 'esim-bangladesh',
  KZ: 'esim-kazakhstan',
  UZ: 'esim-uzbekistan',
  MN: 'esim-mongolia',
  BN: 'esim-brunei',
  KG: 'esim-kyrgyzstan',
  VN: 'esim-viet-nam',
  KW: 'esim-kuwait',
  LB: 'esim-lebanon',
  AR: 'esim-argentina',
  CL: 'esim-chile',
  PE: 'esim-peru',
  CO: 'esim-colombia',
  FJ: 'esim-fiji',
  KE: 'esim-kenya',
  MU: 'esim-mauritius',
};

export const REGION_SLUGS = {
  asia: 'esim-chau-a',
  europe: 'esim-chau-au',
  world: 'esim-the-gioi',
} as const;

/** Local landmark photos — one unique file per destination. */
export const DEST_PHOTO_BY_KEY: Record<string, string> = {
  JP: '/images/esim/dest/jp.jpg',
  jp: '/images/esim/dest/jp.jpg',
  KR: '/images/esim/dest/kr.jpg',
  kr: '/images/esim/dest/kr.jpg',
  TH: '/images/esim/dest/th.jpg',
  th: '/images/esim/dest/th.jpg',
  CN: '/images/esim/dest/cn.jpg',
  cn: '/images/esim/dest/cn.jpg',
  TW: '/images/esim/dest/tw.jpg',
  tw: '/images/esim/dest/tw.jpg',
  SG: '/images/esim/dest/sg.jpg',
  sg: '/images/esim/dest/sg.jpg',
  MY: '/images/esim/dest/my.jpg',
  my: '/images/esim/dest/my.jpg',
  ID: '/images/esim/dest/id.jpg',
  id: '/images/esim/dest/id.jpg',
  PH: '/images/esim/dest/ph.jpg',
  ph: '/images/esim/dest/ph.jpg',
  HK: '/images/esim/dest/hk.jpg',
  hk: '/images/esim/dest/hk.jpg',
  AU: '/images/esim/dest/au.jpg',
  au: '/images/esim/dest/au.jpg',
  US: '/images/esim/dest/us.jpg',
  us: '/images/esim/dest/us.jpg',
  IN: '/images/esim/dest/in.jpg',
  in: '/images/esim/dest/in.jpg',
  KH: '/images/esim/dest/kh.jpg',
  kh: '/images/esim/dest/kh.jpg',
  GB: '/images/esim/dest/gb.jpg',
  gb: '/images/esim/dest/gb.jpg',
  FR: '/images/esim/dest/fr.jpg',
  fr: '/images/esim/dest/fr.jpg',
  DE: '/images/esim/dest/de.jpg',
  de: '/images/esim/dest/de.jpg',
  IT: '/images/esim/dest/it.jpg',
  it: '/images/esim/dest/it.jpg',
  ES: '/images/esim/dest/es.jpg',
  es: '/images/esim/dest/es.jpg',
  CA: '/images/esim/dest/ca.jpg',
  ca: '/images/esim/dest/ca.jpg',
  NZ: '/images/esim/dest/nz.jpg',
  nz: '/images/esim/dest/nz.jpg',
  AE: '/images/esim/dest/ae.jpg',
  ae: '/images/esim/dest/ae.jpg',
  TR: '/images/esim/dest/tr.jpg',
  tr: '/images/esim/dest/tr.jpg',
  LA: '/images/esim/dest/la.jpg',
  la: '/images/esim/dest/la.jpg',
  MO: '/images/esim/dest/mo.jpg',
  mo: '/images/esim/dest/mo.jpg',
  NL: '/images/esim/dest/nl.jpg',
  nl: '/images/esim/dest/nl.jpg',
  CH: '/images/esim/dest/ch.jpg',
  ch: '/images/esim/dest/ch.jpg',
  AT: '/images/esim/dest/at.jpg',
  at: '/images/esim/dest/at.jpg',
  PT: '/images/esim/dest/pt.jpg',
  pt: '/images/esim/dest/pt.jpg',
  GR: '/images/esim/dest/gr.jpg',
  gr: '/images/esim/dest/gr.jpg',
  MV: '/images/esim/dest/mv.jpg',
  mv: '/images/esim/dest/mv.jpg',
  EG: '/images/esim/dest/eg.jpg',
  eg: '/images/esim/dest/eg.jpg',
  MX: '/images/esim/dest/mx.jpg',
  mx: '/images/esim/dest/mx.jpg',
  BE: '/images/esim/dest/be.jpg',
  be: '/images/esim/dest/be.jpg',
  IE: '/images/esim/dest/ie.jpg',
  ie: '/images/esim/dest/ie.jpg',
  CZ: '/images/esim/dest/cz.jpg',
  cz: '/images/esim/dest/cz.jpg',
  QA: '/images/esim/dest/qa.jpg',
  qa: '/images/esim/dest/qa.jpg',
  SA: '/images/esim/dest/sa.jpg',
  sa: '/images/esim/dest/sa.jpg',
  LK: '/images/esim/dest/lk.jpg',
  lk: '/images/esim/dest/lk.jpg',
  NP: '/images/esim/dest/np.jpg',
  np: '/images/esim/dest/np.jpg',
  GE: '/images/esim/dest/ge.jpg',
  ge: '/images/esim/dest/ge.jpg',
  JO: '/images/esim/dest/jo.jpg',
  jo: '/images/esim/dest/jo.jpg',
  OM: '/images/esim/dest/om.jpg',
  om: '/images/esim/dest/om.jpg',
  BH: '/images/esim/dest/bh.jpg',
  bh: '/images/esim/dest/bh.jpg',
  MA: '/images/esim/dest/ma.jpg',
  ma: '/images/esim/dest/ma.jpg',
  ZA: '/images/esim/dest/za.jpg',
  za: '/images/esim/dest/za.jpg',
  HR: '/images/esim/dest/hr.jpg',
  hr: '/images/esim/dest/hr.jpg',
  SE: '/images/esim/dest/se.jpg',
  se: '/images/esim/dest/se.jpg',
  NO: '/images/esim/dest/no.jpg',
  no: '/images/esim/dest/no.jpg',
  DK: '/images/esim/dest/dk.jpg',
  dk: '/images/esim/dest/dk.jpg',
  IS: '/images/esim/dest/is.jpg',
  is: '/images/esim/dest/is.jpg',
  BR: '/images/esim/dest/br.jpg',
  br: '/images/esim/dest/br.jpg',
  PL: '/images/esim/dest/pl.jpg',
  pl: '/images/esim/dest/pl.jpg',
  FI: '/images/esim/dest/fi.jpg',
  fi: '/images/esim/dest/fi.jpg',
  HU: '/images/esim/dest/hu.jpg',
  hu: '/images/esim/dest/hu.jpg',
  RO: '/images/esim/dest/ro.jpg',
  ro: '/images/esim/dest/ro.jpg',
  UA: '/images/esim/dest/ua.jpg',
  ua: '/images/esim/dest/ua.jpg',
  BG: '/images/esim/dest/bg.jpg',
  bg: '/images/esim/dest/bg.jpg',
  SK: '/images/esim/dest/sk.jpg',
  sk: '/images/esim/dest/sk.jpg',
  SI: '/images/esim/dest/si.jpg',
  si: '/images/esim/dest/si.jpg',
  LT: '/images/esim/dest/lt.jpg',
  lt: '/images/esim/dest/lt.jpg',
  LV: '/images/esim/dest/lv.jpg',
  lv: '/images/esim/dest/lv.jpg',
  EE: '/images/esim/dest/ee.jpg',
  ee: '/images/esim/dest/ee.jpg',
  LU: '/images/esim/dest/lu.jpg',
  lu: '/images/esim/dest/lu.jpg',
  MT: '/images/esim/dest/mt.jpg',
  mt: '/images/esim/dest/mt.jpg',
  CY: '/images/esim/dest/cy.jpg',
  cy: '/images/esim/dest/cy.jpg',
  RS: '/images/esim/dest/rs.jpg',
  rs: '/images/esim/dest/rs.jpg',
  AL: '/images/esim/dest/al.jpg',
  al: '/images/esim/dest/al.jpg',
  PK: '/images/esim/dest/pk.jpg',
  pk: '/images/esim/dest/pk.jpg',
  BD: '/images/esim/dest/bd.jpg',
  bd: '/images/esim/dest/bd.jpg',
  KZ: '/images/esim/dest/kz.jpg',
  kz: '/images/esim/dest/kz.jpg',
  UZ: '/images/esim/dest/uz.jpg',
  uz: '/images/esim/dest/uz.jpg',
  MN: '/images/esim/dest/mn.jpg',
  mn: '/images/esim/dest/mn.jpg',
  BN: '/images/esim/dest/bn.jpg',
  bn: '/images/esim/dest/bn.jpg',
  KG: '/images/esim/dest/kg.jpg',
  kg: '/images/esim/dest/kg.jpg',
  VN: '/images/esim/dest/vn.jpg',
  vn: '/images/esim/dest/vn.jpg',
  KW: '/images/esim/dest/kw.jpg',
  kw: '/images/esim/dest/kw.jpg',
  LB: '/images/esim/dest/lb.jpg',
  lb: '/images/esim/dest/lb.jpg',
  AR: '/images/esim/dest/ar.jpg',
  ar: '/images/esim/dest/ar.jpg',
  CL: '/images/esim/dest/cl.jpg',
  cl: '/images/esim/dest/cl.jpg',
  PE: '/images/esim/dest/pe.jpg',
  pe: '/images/esim/dest/pe.jpg',
  CO: '/images/esim/dest/co.jpg',
  co: '/images/esim/dest/co.jpg',
  FJ: '/images/esim/dest/fj.jpg',
  fj: '/images/esim/dest/fj.jpg',
  KE: '/images/esim/dest/ke.jpg',
  ke: '/images/esim/dest/ke.jpg',
  MU: '/images/esim/dest/mu.jpg',
  mu: '/images/esim/dest/mu.jpg',
  ASIA: '/images/esim/dest/asia.jpg',
  asia: '/images/esim/dest/asia.jpg',
  EUROPE: '/images/esim/dest/europe.jpg',
  europe: '/images/esim/dest/europe.jpg',
  WORLD: '/images/esim/dest/world.jpg',
  world: '/images/esim/dest/world.jpg',
};

export function destPhotoPath(isoOrKey: string, fallback = '/images/esim/dest/asia.jpg'): string {
  const key = isoOrKey.trim();
  return DEST_PHOTO_BY_KEY[key] ?? DEST_PHOTO_BY_KEY[key.toUpperCase()] ?? DEST_PHOTO_BY_KEY[key.toLowerCase()] ?? fallback;
}

export const COUNTRY_NAMES_VI: Record<string, string> = {
  jp: 'Nhật Bản',
  JP: 'Nhật Bản',
  KR: 'Hàn Quốc',
  TH: 'Thái Lan',
  CN: 'Trung Quốc',
  TW: 'Đài Loan',
  SG: 'Singapore',
  MY: 'Malaysia',
  ID: 'Indonesia',
  PH: 'Philippines',
  HK: 'Hồng Kông',
  AU: 'Úc',
  US: 'Mỹ',
  IN: 'Ấn Độ',
  KH: 'Campuchia',
  GB: 'Anh',
  FR: 'Pháp',
  DE: 'Đức',
  IT: 'Italy',
  ES: 'Tây Ban Nha',
  CA: 'Canada',
  NZ: 'New Zealand',
  AE: 'UAE',
  ae: 'UAE',
  TR: 'Thổ Nhĩ Kỳ',
  tr: 'Thổ Nhĩ Kỳ',
  LA: 'Lào',
  la: 'Lào',
  MO: 'Macao',
  mo: 'Macao',
  NL: 'Hà Lan',
  nl: 'Hà Lan',
  CH: 'Thụy Sĩ',
  ch: 'Thụy Sĩ',
  AT: 'Áo',
  at: 'Áo',
  PT: 'Bồ Đào Nha',
  pt: 'Bồ Đào Nha',
  GR: 'Hy Lạp',
  gr: 'Hy Lạp',
  MV: 'Maldives',
  mv: 'Maldives',
  EG: 'Ai Cập',
  eg: 'Ai Cập',
  MX: 'Mexico',
  mx: 'Mexico',
  BE: 'Bỉ',
  be: 'Bỉ',
  IE: 'Ireland',
  ie: 'Ireland',
  CZ: 'Séc',
  cz: 'Séc',
  QA: 'Qatar',
  qa: 'Qatar',
  SA: 'Ả Rập Xê Út',
  sa: 'Ả Rập Xê Út',
  LK: 'Sri Lanka',
  lk: 'Sri Lanka',
  NP: 'Nepal',
  np: 'Nepal',
  GE: 'Georgia',
  ge: 'Georgia',
  JO: 'Jordan',
  jo: 'Jordan',
  OM: 'Oman',
  om: 'Oman',
  BH: 'Bahrain',
  bh: 'Bahrain',
  MA: 'Morocco',
  ma: 'Morocco',
  ZA: 'Nam Phi',
  za: 'Nam Phi',
  HR: 'Croatia',
  hr: 'Croatia',
  SE: 'Thụy Điển',
  se: 'Thụy Điển',
  NO: 'Na Uy',
  no: 'Na Uy',
  DK: 'Đan Mạch',
  dk: 'Đan Mạch',
  IS: 'Iceland',
  is: 'Iceland',
  BR: 'Brazil',
  br: 'Brazil',
  PL: 'Ba Lan',
  pl: 'Ba Lan',
  FI: 'Phần Lan',
  fi: 'Phần Lan',
  HU: 'Hungary',
  hu: 'Hungary',
  RO: 'Romania',
  ro: 'Romania',
  UA: 'Ukraine',
  ua: 'Ukraine',
  BG: 'Bulgaria',
  bg: 'Bulgaria',
  SK: 'Slovakia',
  sk: 'Slovakia',
  SI: 'Slovenia',
  si: 'Slovenia',
  LT: 'Lithuania',
  lt: 'Lithuania',
  LV: 'Latvia',
  lv: 'Latvia',
  EE: 'Estonia',
  ee: 'Estonia',
  LU: 'Luxembourg',
  lu: 'Luxembourg',
  MT: 'Malta',
  mt: 'Malta',
  CY: 'Síp',
  cy: 'Síp',
  RS: 'Serbia',
  rs: 'Serbia',
  AL: 'Albania',
  al: 'Albania',
  PK: 'Pakistan',
  pk: 'Pakistan',
  BD: 'Bangladesh',
  bd: 'Bangladesh',
  KZ: 'Kazakhstan',
  kz: 'Kazakhstan',
  UZ: 'Uzbekistan',
  uz: 'Uzbekistan',
  MN: 'Mông Cổ',
  mn: 'Mông Cổ',
  BN: 'Brunei',
  bn: 'Brunei',
  KG: 'Kyrgyzstan',
  kg: 'Kyrgyzstan',
  VN: 'Việt Nam',
  vn: 'Việt Nam',
  KW: 'Kuwait',
  kw: 'Kuwait',
  LB: 'Lebanon',
  lb: 'Lebanon',
  AR: 'Argentina',
  ar: 'Argentina',
  CL: 'Chile',
  cl: 'Chile',
  PE: 'Peru',
  pe: 'Peru',
  CO: 'Colombia',
  co: 'Colombia',
  FJ: 'Fiji',
  fj: 'Fiji',
  KE: 'Kenya',
  ke: 'Kenya',
  MU: 'Mauritius',
  mu: 'Mauritius',
  asia: 'Châu Á',
  europe: 'Châu Âu',
  world: 'Toàn cầu',
  WORLD: 'Toàn cầu',
};

/** Display names for locale=en. Same keys as the Vietnamese map. Not official plan titles. */
export const COUNTRY_NAMES_EN: Record<string, string> = {
  jp: 'Japan',
  JP: 'Japan',
  KR: 'South Korea',
  TH: 'Thailand',
  CN: 'China',
  TW: 'Taiwan',
  SG: 'Singapore',
  MY: 'Malaysia',
  ID: 'Indonesia',
  PH: 'Philippines',
  HK: 'Hong Kong',
  AU: 'Australia',
  US: 'United States',
  IN: 'India',
  KH: 'Cambodia',
  GB: 'United Kingdom',
  FR: 'France',
  DE: 'Germany',
  IT: 'Italy',
  ES: 'Spain',
  CA: 'Canada',
  NZ: 'New Zealand',
  AE: 'UAE',
  ae: 'UAE',
  TR: 'Turkey',
  tr: 'Turkey',
  LA: 'Laos',
  la: 'Laos',
  MO: 'Macao',
  mo: 'Macao',
  NL: 'Netherlands',
  nl: 'Netherlands',
  CH: 'Switzerland',
  ch: 'Switzerland',
  AT: 'Austria',
  at: 'Austria',
  PT: 'Portugal',
  pt: 'Portugal',
  GR: 'Greece',
  gr: 'Greece',
  MV: 'Maldives',
  mv: 'Maldives',
  EG: 'Egypt',
  eg: 'Egypt',
  MX: 'Mexico',
  mx: 'Mexico',
  BE: 'Belgium',
  be: 'Belgium',
  IE: 'Ireland',
  ie: 'Ireland',
  CZ: 'Czechia',
  cz: 'Czechia',
  QA: 'Qatar',
  qa: 'Qatar',
  SA: 'Saudi Arabia',
  sa: 'Saudi Arabia',
  LK: 'Sri Lanka',
  lk: 'Sri Lanka',
  NP: 'Nepal',
  np: 'Nepal',
  GE: 'Georgia',
  ge: 'Georgia',
  JO: 'Jordan',
  jo: 'Jordan',
  OM: 'Oman',
  om: 'Oman',
  BH: 'Bahrain',
  bh: 'Bahrain',
  MA: 'Morocco',
  ma: 'Morocco',
  ZA: 'South Africa',
  za: 'South Africa',
  HR: 'Croatia',
  hr: 'Croatia',
  SE: 'Sweden',
  se: 'Sweden',
  NO: 'Norway',
  no: 'Norway',
  DK: 'Denmark',
  dk: 'Denmark',
  IS: 'Iceland',
  is: 'Iceland',
  BR: 'Brazil',
  br: 'Brazil',
  PL: 'Poland',
  pl: 'Poland',
  FI: 'Finland',
  fi: 'Finland',
  HU: 'Hungary',
  hu: 'Hungary',
  RO: 'Romania',
  ro: 'Romania',
  UA: 'Ukraine',
  ua: 'Ukraine',
  BG: 'Bulgaria',
  bg: 'Bulgaria',
  SK: 'Slovakia',
  sk: 'Slovakia',
  SI: 'Slovenia',
  si: 'Slovenia',
  LT: 'Lithuania',
  lt: 'Lithuania',
  LV: 'Latvia',
  lv: 'Latvia',
  EE: 'Estonia',
  ee: 'Estonia',
  LU: 'Luxembourg',
  lu: 'Luxembourg',
  MT: 'Malta',
  mt: 'Malta',
  CY: 'Cyprus',
  cy: 'Cyprus',
  RS: 'Serbia',
  rs: 'Serbia',
  AL: 'Albania',
  al: 'Albania',
  PK: 'Pakistan',
  pk: 'Pakistan',
  BD: 'Bangladesh',
  bd: 'Bangladesh',
  KZ: 'Kazakhstan',
  kz: 'Kazakhstan',
  UZ: 'Uzbekistan',
  uz: 'Uzbekistan',
  MN: 'Mongolia',
  mn: 'Mongolia',
  BN: 'Brunei',
  bn: 'Brunei',
  KG: 'Kyrgyzstan',
  kg: 'Kyrgyzstan',
  VN: 'Vietnam',
  vn: 'Vietnam',
  KW: 'Kuwait',
  kw: 'Kuwait',
  LB: 'Lebanon',
  lb: 'Lebanon',
  AR: 'Argentina',
  ar: 'Argentina',
  CL: 'Chile',
  cl: 'Chile',
  PE: 'Peru',
  pe: 'Peru',
  CO: 'Colombia',
  co: 'Colombia',
  FJ: 'Fiji',
  fj: 'Fiji',
  KE: 'Kenya',
  ke: 'Kenya',
  MU: 'Mauritius',
  mu: 'Mauritius',
  asia: 'Asia',
  europe: 'Europe',
  world: 'Global',
  WORLD: 'Global',
};

export type StorefrontLocale = 'vi' | 'en';

export function storefrontLocale(value: unknown): StorefrontLocale {
  return value === 'en' ? 'en' : 'vi';
}

const ASIA_ISOS = new Set([
  'JP',
  'KR',
  'TH',
  'CN',
  'TW',
  'SG',
  'MY',
  'ID',
  'PH',
  'HK',
  'IN',
  'KH',
  'VN',
  'LA',
  'MM',
  'BN',
  'MO',
  'BD',
  'NP',
  'LK',
]);

const EUROPE_ISOS = new Set([
  'GB',
  'FR',
  'DE',
  'IT',
  'ES',
  'NL',
  'BE',
  'AT',
  'CH',
  'PT',
  'IE',
  'SE',
  'NO',
  'DK',
  'FI',
  'PL',
  'CZ',
  'GR',
  'HU',
  'RO',
  'BG',
  'HR',
  'SK',
  'SI',
  'LT',
  'LV',
  'EE',
  'LU',
  'MT',
  'CY',
]);

export function countryNameVi(key: string): string {
  return COUNTRY_NAMES_VI[key] ?? COUNTRY_NAMES_VI[key.toUpperCase()] ?? COUNTRY_NAMES_VI[key.toLowerCase()] ?? key;
}

export function sellPriceFromCostVnd(costVnd: number): number {
  if (!Number.isFinite(costVnd) || costVnd <= 0) return 0;
  return Math.ceil((costVnd * AIRALO_SELL_MARKUP) / 1000) * 1000;
}

/**
 * Sell pricing for Airalo packages (used by hourly catalogue import too):
 * - Keep Airalo RRP when RRP ≥ NET × 1.25 (ceil to 1.000₫).
 * - Otherwise (missing / equal / below / thin RRP) sell at NET × 1.3 (ceil to 1.000₫).
 */
export function sellPriceFromAiralo(costVnd: number, retailVnd?: number | null): number {
  const retail = Number(retailVnd);
  const cost = Number(costVnd);
  if (
    Number.isFinite(retail) &&
    retail > 0 &&
    Number.isFinite(cost) &&
    cost > 0 &&
    retail >= cost * AIRALO_RETAIL_MIN_MARKUP
  ) {
    return Math.ceil(retail / 1000) * 1000;
  }
  return sellPriceFromCostVnd(costVnd);
}

export function retailVndFromAiralo(input: {
  retailPriceVnd?: number | null;
  retailPriceUsd?: number | null;
  usdVndRate: number;
}): number {
  const vnd = Number(input.retailPriceVnd);
  if (Number.isFinite(vnd) && vnd > 0) return Math.round(vnd);
  const usd = Number(input.retailPriceUsd);
  const rate = Number(input.usdVndRate);
  if (Number.isFinite(usd) && usd > 0 && Number.isFinite(rate) && rate > 0) {
    return Math.round(usd * rate);
  }
  return 0;
}

export function costVndFromAiralo(input: {
  netPriceVnd?: number | null;
  netPriceUsd?: number | null;
  usdVndRate: number;
}): { costVnd: number; costCurrency: 'VND' | 'USD'; costAmount: number } {
  const vnd = Number(input.netPriceVnd);
  if (Number.isFinite(vnd) && vnd > 0) {
    return { costVnd: Math.round(vnd), costCurrency: 'VND', costAmount: vnd };
  }
  const usd = Number(input.netPriceUsd);
  const rate = Number(input.usdVndRate);
  if (Number.isFinite(usd) && usd > 0 && Number.isFinite(rate) && rate > 0) {
    return { costVnd: Math.round(usd * rate), costCurrency: 'USD', costAmount: usd };
  }
  return { costVnd: 0, costCurrency: 'USD', costAmount: 0 };
}

export function classifyValidityBucket(days: number): 'short' | 'standard' | 'long' | 'month' | 'other' {
  if (days >= 1 && days <= 5) return 'short';
  if (days >= 6 && days <= 8) return 'standard';
  if (days >= 10 && days <= 16) return 'long';
  if (days >= 20 && days <= 31) return 'month';
  return 'other';
}

export function detectFupClear(text: string): boolean {
  return /fair usage|fup|throttl|reduced speed|giới hạn tốc|chính sách công bằng|speed after|after high-speed/i.test(
    text,
  );
}

export function parseDataAmountMb(amount: unknown, data: unknown, isUnlimited: boolean): number {
  if (isUnlimited) return -1;
  const dataStr = String(data ?? '');
  const mbMatch = dataStr.match(/([\d.]+)\s*mb/i);
  if (mbMatch) return Math.round(Number(mbMatch[1]));
  const gbMatch = dataStr.match(/([\d.]+)\s*gb/i);
  if (gbMatch) return Math.round(Number(gbMatch[1]) * 1024);
  const n = Number(amount);
  // Airalo v2 `amount` is megabytes.
  if (Number.isFinite(n) && n > 0) return Math.round(n);
  return 0;
}

const KNOWN_ACTIVATION_POLICY =
  /first[-_ ]?us|on[-_ ]?usage|network|arriv|connect|install/i;

export function activationLabelVi(policy: string): string {
  const value = policy.trim().toLowerCase();
  if (!value) return 'Theo hướng dẫn kèm mã cài';
  if (/first[-_ ]?us|on[-_ ]?usage|network|arriv|connect/.test(value)) {
    return 'Thời hạn bắt đầu khi eSIM kết nối mạng lần đầu tại điểm đến — có thể cài trước khi bay';
  }
  if (/install/.test(value)) {
    return 'Thời hạn bắt đầu ngay khi cài eSIM lên máy — chỉ cài khi sẵn sàng dùng';
  }
  return policy.trim();
}

export function activationLabelFor(policy: string, locale: StorefrontLocale = 'vi'): string {
  if (locale !== 'en') return activationLabelVi(policy);
  const value = policy.trim().toLowerCase();
  if (!value) return 'Follow the steps that come with the install code';
  if (/first[-_ ]?us|on[-_ ]?usage|network|arriv|connect/.test(value)) {
    return 'Validity starts when the eSIM first connects at the destination — you can install before you fly';
  }
  if (/install/.test(value)) {
    return 'Validity starts as soon as the eSIM is installed — install only when you are ready to use it';
  }
  return policy.trim();
}

/** Prefer generated copy for known Airalo policies so stale DB labels cannot mislead customers. */
export function resolveActivationLabel(
  policy: string,
  locale: StorefrontLocale,
  storedLabel?: string,
): string {
  const generated = activationLabelFor(policy, locale);
  if (KNOWN_ACTIVATION_POLICY.test(policy.trim())) return generated;
  const stored = storedLabel?.trim();
  if (locale === 'vi' && stored) return stored;
  return generated;
}

export function formatStorefrontDataLabel(
  amountMb: number,
  unlimited: boolean,
  locale: StorefrontLocale,
): string {
  if (unlimited || amountMb < 0) return locale === 'en' ? 'Unlimited' : 'Không giới hạn';
  const amount =
    amountMb >= 1024 && amountMb % 1024 === 0
      ? `${amountMb / 1024} GB`
      : amountMb >= 1000 && amountMb % 1000 === 0
        ? `${amountMb / 1000} GB`
        : `${amountMb} MB`;
  // Fixed packs are a total pool over the validity window — not per day.
  return locale === 'en' ? `${amount} total` : `${amount} tổng`;
}

export function formatStorefrontDurationLabel(
  duration: number,
  unit: string | undefined,
  locale: StorefrontLocale,
): string {
  if (unit === 'day') {
    return locale === 'en' ? `${duration} days validity` : `${duration} ngày sử dụng`;
  }
  return `${duration} ${unit ?? ''}`.trim();
}

/** Clarify provider phrases like "5 GB - 30 ngày" so customers do not read them as per-day. */
export function clarifyDataDurationPhrase(text: string, locale: StorefrontLocale): string {
  const raw = text.trim();
  if (!raw) return '';
  if (locale === 'en') {
    return raw
      .replace(
        /(\d+(?:[.,]\d+)?)\s*(GB|MB)\s*[-–—/]\s*(\d+)\s*days?/gi,
        '$1 $2 total over $3 days',
      )
      .replace(
        /(\d+(?:[.,]\d+)?)\s*(GB|MB)\s*[-–—/]\s*(\d+)\s*ngày/gi,
        '$1 $2 total over $3 days',
      );
  }
  return raw
    .replace(
      /(\d+(?:[.,]\d+)?)\s*(GB|MB)\s*[-–—/]\s*(\d+)\s*ngày/gi,
      '$1 $2 tổng trong $3 ngày',
    )
    .replace(
      /(\d+(?:[.,]\d+)?)\s*(GB|MB)\s*[-–—/]\s*(\d+)\s*days?/gi,
      '$1 $2 tổng trong $3 ngày',
    );
}

export function resolveCountryName(
  destinationKey: string,
  countryIso: string,
  storedName: string | undefined,
  locale: StorefrontLocale,
): string {
  if (locale !== 'en') {
    return COUNTRY_NAMES_VI[destinationKey] ?? COUNTRY_NAMES_VI[countryIso] ?? storedName ?? countryIso;
  }
  return (
    COUNTRY_NAMES_EN[destinationKey] ??
    COUNTRY_NAMES_EN[destinationKey.toLowerCase()] ??
    COUNTRY_NAMES_EN[countryIso] ??
    COUNTRY_NAMES_EN[countryIso.toUpperCase()] ??
    COUNTRY_NAMES_EN[countryIso.toLowerCase()] ??
    countryIso
  );
}

const VI_COUNTRY_LABELS = [...new Set(Object.values(COUNTRY_NAMES_VI))].sort((a, b) => b.length - a.length);

/** Replaces a generated Vietnamese country label inside a stored title. Plan codes stay as stored. */
export function localizeStoredTitle(title: string, locale: StorefrontLocale): string {
  if (locale !== 'en' || !title) return title;
  let next = title;
  for (const viName of VI_COUNTRY_LABELS) {
    const sampleKey = Object.keys(COUNTRY_NAMES_VI).find((key) => COUNTRY_NAMES_VI[key] === viName);
    if (!sampleKey) continue;
    const enName =
      COUNTRY_NAMES_EN[sampleKey] ??
      COUNTRY_NAMES_EN[sampleKey.toUpperCase()] ??
      COUNTRY_NAMES_EN[sampleKey.toLowerCase()];
    if (!enName || enName === viName) continue;
    next = next.split(viName).join(enName);
  }
  next = next.replace(/Không giới hạn/g, 'Unlimited');
  next = next.replace(/\btổng\b/gi, 'total');
  next = next.replace(/(\d+)\s*ngày sử dụng/g, '$1 days validity');
  next = next.replace(/(\d+)\s*ngày/g, '$1 days');
  next = next.replace(/tổng trong/gi, 'total over');
  return next;
}

const VIETNAMESE_MARK = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

/**
 * Localizes generated labels such as "7 ngày".
 * A provider sentence that is still Vietnamese after that is omitted in English.
 */
export function displayProviderText(value: string, locale: StorefrontLocale): string {
  const text = value.trim();
  if (!text) return '';
  if (locale !== 'en') return text;
  const localized = localizeStoredTitle(text, 'en');
  return VIETNAMESE_MARK.test(localized) ? '' : localized;
}

export function presentStorefrontOfferText(input: {
  locale: StorefrontLocale;
  destinationKey: string;
  countryIso: string;
  storedCountryName?: string;
  dataAmountMb: number;
  unlimited: boolean;
  duration: number;
  durationUnit?: string;
  speedLabel: string;
  operators: string[];
  activationPolicy: string;
  storedActivationLabel?: string;
  title: string;
  productName: string;
  providerDescription: string;
}): {
  countryName: string;
  dataLabel: string;
  durationLabel: string;
  activationLabel: string;
  summary: string;
  title: string;
  productName: string;
} {
  const countryName = resolveCountryName(
    input.destinationKey,
    input.countryIso,
    input.storedCountryName,
    input.locale,
  );
  const dataLabel = formatStorefrontDataLabel(input.dataAmountMb, input.unlimited, input.locale);
  const durationLabel = formatStorefrontDurationLabel(input.duration, input.durationUnit, input.locale);
  const activationLabel = resolveActivationLabel(
    input.activationPolicy,
    input.locale,
    input.storedActivationLabel,
  );
  const planLead =
    input.unlimited || input.dataAmountMb < 0
      ? input.locale === 'en'
        ? `Unlimited data for ${durationLabel} in ${countryName}.`
        : `Data không giới hạn trong ${durationLabel} tại ${countryName}.`
      : input.locale === 'en'
        ? `${dataLabel} over ${durationLabel} in ${countryName} (not per day).`
        : `${dataLabel} trong ${durationLabel} tại ${countryName} (không phải dung lượng mỗi ngày).`;
  const parts = [planLead];
  if (input.speedLabel) {
    parts.push(input.locale === 'en' ? `Speed: ${input.speedLabel}.` : `Tốc độ: ${input.speedLabel}.`);
  }
  if (input.operators.length > 0) {
    const networks = input.operators.join(', ');
    parts.push(input.locale === 'en' ? `Network: ${networks}.` : `Nhà mạng: ${networks}.`);
  }
  if (activationLabel) parts.push(activationLabel);
  const providerDescription = clarifyDataDurationPhrase(
    displayProviderText(input.providerDescription, input.locale),
    input.locale,
  );
  if (providerDescription) parts.push(providerDescription);
  const clearTitle =
    dataLabel && durationLabel
      ? `${countryName} — ${dataLabel} · ${durationLabel}`
      : localizeStoredTitle(input.title, input.locale);
  return {
    countryName,
    dataLabel,
    durationLabel,
    activationLabel,
    summary: parts.join(' '),
    title: clearTitle,
    productName: localizeStoredTitle(input.productName, input.locale),
  };
}

export function inferDestinationKey(input: {
  countryIso: string;
  countries: string[];
  packageType: string;
  title: string;
}): string {
  const iso = input.countryIso.trim().toUpperCase();
  const countries = input.countries.map((code) => code.trim().toUpperCase()).filter(Boolean);
  const isRegional =
    countries.length > 1 ||
    input.packageType === 'global' ||
    /asia|europe|châu á|châu âu|regional/i.test(input.title);
  if (isRegional) {
    if (majorityIn(countries, ASIA_ISOS) || /asia|châu á/i.test(input.title)) return 'asia';
    if (majorityIn(countries, EUROPE_ISOS) || /europe|châu âu/i.test(input.title)) return 'europe';
  }
  if (iso) return iso.toLowerCase();
  return countries[0]?.toLowerCase() ?? 'unknown';
}

function majorityIn(codes: string[], set: Set<string>): boolean {
  if (codes.length === 0) return false;
  const hits = codes.filter((code) => set.has(code)).length;
  return hits / codes.length >= 0.6;
}

export function isPublishDestination(destinationKey: string): boolean {
  const key = destinationKey.trim().toLowerCase();
  if ((PUBLISH_REGION_KEYS as readonly string[]).includes(key)) return true;
  return (PUBLISH_COUNTRY_ISOS as readonly string[]).includes(key.toUpperCase());
}

export function slugForDestination(destinationKey: string): string | null {
  const key = destinationKey.trim().toLowerCase();
  if (key === 'asia' || key === 'europe' || key === 'world') return REGION_SLUGS[key];
  return COUNTRY_SLUGS[key.toUpperCase()] ?? null;
}

export function lifecycleForImportedRow(input: {
  mapped: boolean;
  costVnd: number;
  sellPriceVnd: number;
  selectedForPublish: boolean;
}): EsimCatalogLifecycleName {
  if (!input.mapped) return 'IMPORTED';
  if (input.costVnd <= 0 || input.sellPriceVnd <= 0) return 'REVIEW_REQUIRED';
  if (input.selectedForPublish) return 'PUBLISHED';
  return 'MAPPED';
}

/**
 * Sale channel rules for hourly Airalo /packages sync:
 * - Airalo presence = package still returned by GET /v2/packages
 * - CardOn PUBLISHED = admin chose to sell among present packages
 * - Missing from Airalo → must leave the sale channel (lifecycle INACTIVE)
 * - Product ACTIVE only when ≥1 ACTIVE variant remains
 */
export function variantShouldBeOnSale(lifecycle: EsimCatalogLifecycleName): boolean {
  return lifecycle === 'PUBLISHED';
}

export function productStatusFromActiveVariantCount(
  activeVariantCount: number,
): 'ACTIVE' | 'INACTIVE' {
  return activeVariantCount > 0 ? 'ACTIVE' : 'INACTIVE';
}

export function packageMissingFromRemote(input: {
  providerPackageId: string;
  remoteIds: ReadonlySet<string>;
}): boolean {
  return !input.remoteIds.has(input.providerPackageId);
}

export const AIRALO_REMOTE_REMOVED_REASON = 'Absent from Airalo /v2/packages sync';

export type SelectableAiraloPackage = {
  destinationKey: string;
  validityDays: number;
  isUnlimited: boolean;
  fupClear: boolean;
  dataAmountMb: number;
  packageType: string;
};

export function selectPublishablePackages<T extends SelectableAiraloPackage>(packages: T[]): T[] {
  const byDest = new Map<string, T[]>();
  for (const pkg of packages) {
    if (!isPublishDestination(pkg.destinationKey)) continue;
    if (pkg.packageType === 'topup') continue;
    if (pkg.isUnlimited && !pkg.fupClear) continue;
    const list = byDest.get(pkg.destinationKey) ?? [];
    list.push(pkg);
    byDest.set(pkg.destinationKey, list);
  }
  const selected: T[] = [];
  for (const list of byDest.values()) {
    selected.push(...pickForDestination(list));
  }
  return selected;
}

/** Phase A: richer shelf per destination (was 6–8). */
const MAX_PUBLISH_PER_DEST = 12;
/** Sparse-shelf floor used by unit tests / docs (fill loop targets MAX when stock allows). */
export const MIN_PUBLISH_PER_DEST = 8;

function pickForDestination<T extends SelectableAiraloPackage>(list: T[]): T[] {
  const buckets: Record<'short' | 'standard' | 'long' | 'month' | 'unlimited' | 'other', T[]> = {
    short: [],
    standard: [],
    long: [],
    month: [],
    unlimited: [],
    other: [],
  };
  for (const pkg of list) {
    if (pkg.isUnlimited) {
      if (pkg.fupClear) buckets.unlimited.push(pkg);
      continue;
    }
    buckets[classifyValidityBucket(pkg.validityDays)].push(pkg);
  }
  const out: T[] = [];
  const take = (item: T | null) => {
    if (item && !out.includes(item) && out.length < MAX_PUBLISH_PER_DEST) out.push(item);
  };
  take(pickBestData(buckets.standard));
  take(pickBestData(buckets.long));
  take(pickBestData(buckets.month));
  take(pickHighData(buckets.month, out));
  take(pickBestData(buckets.short));
  const weekUnlimited = buckets.unlimited.filter((pkg) => pkg.validityDays >= 6 && pkg.validityDays <= 10);
  const shortUnlimited = buckets.unlimited.filter((pkg) => pkg.validityDays <= 5);
  take(pickBestData(weekUnlimited.length > 0 ? weekUnlimited : buckets.unlimited));
  take(pickBestData(shortUnlimited));
  // Fill toward MAX when Airalo has more SKUs (MIN is the intended sparse-shelf floor).
  if (out.length < MAX_PUBLISH_PER_DEST) {
    const rest = [
      ...buckets.month,
      ...buckets.long,
      ...buckets.standard,
      ...buckets.short,
      ...buckets.other,
      ...buckets.unlimited,
    ].filter((pkg) => !out.includes(pkg));
    rest.sort((left, right) => highDataScore(left) - highDataScore(right) || left.validityDays - right.validityDays);
    for (const pkg of rest) {
      if (out.length >= MAX_PUBLISH_PER_DEST) break;
      take(pkg);
    }
  }
  return out.slice(0, MAX_PUBLISH_PER_DEST);
}

function pickBestData<T extends SelectableAiraloPackage>(items: T[]): T | null {
  if (items.length === 0) return null;
  return [...items].sort((left, right) => dataScore(left) - dataScore(right) || left.validityDays - right.validityDays)[0];
}

function pickHighData<T extends SelectableAiraloPackage>(items: T[], exclude: T[]): T | null {
  const rest = items.filter((pkg) => !exclude.includes(pkg));
  if (rest.length === 0) return null;
  return [...rest].sort((left, right) => highDataScore(left) - highDataScore(right) || left.validityDays - right.validityDays)[0];
}

function dataScore(pkg: SelectableAiraloPackage): number {
  const mb = pkg.dataAmountMb;
  if (mb >= 1024 && mb <= 5120) return 0;
  if (mb >= 512 && mb < 1024) return 1;
  return Math.abs(mb - 3072);
}

function highDataScore(pkg: SelectableAiraloPackage): number {
  const mb = pkg.dataAmountMb;
  if (mb >= 5120 && mb <= 10240) return 0;
  if (mb >= 10241 && mb <= 20480) return 1;
  return Math.abs(mb - 10240);
}

export function readMoney(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}
