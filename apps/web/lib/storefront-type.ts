/**
 * Storefront type scale — homepage (`CardonHomePage` + `StorefrontHero`) is the source of truth.
 * Keep purchase hubs (eSIM / game / phone) on these tokens so titles don't drift larger.
 */
export const storefrontType = {
  /** Home / hub hero title (StorefrontHero). */
  heroTitle:
    'mt-3 max-w-xl text-[1.75rem] font-extrabold leading-[1.12] tracking-tight text-[#07142b] md:text-[2.15rem] xl:text-[2.35rem]',
  /** Home / hub hero subtitle. */
  heroSubtitle: 'mt-3 max-w-lg text-[17px] font-medium leading-snug text-[#1c2a44]',
  /** Section H2 on home (LogoSection, news, FAQ) and purchase hubs. */
  sectionTitle: 'text-xl font-bold text-cardon-navy md:text-2xl',
  /** In-page H1 under hub chrome / breadcrumb (not competing with hero). */
  pageTitle: 'text-xl font-bold leading-tight tracking-tight text-cardon-navy md:text-2xl',
  /** Page title on a dark photo banner (country eSIM). */
  pageTitleOnDark: 'text-xl font-bold leading-tight tracking-tight text-white md:text-2xl',
  sectionAction: 'shrink-0 text-sm font-semibold text-cardon-blue hover:underline',
  sectionLead: 'mt-1 max-w-2xl text-sm text-cardon-gray',
  /** Plan / SKU card title (featured grid, country plans, detail siblings). */
  cardTitle: 'text-sm font-bold leading-tight text-cardon-navy sm:text-base',
  /** Price on plan cards. */
  cardPrice: 'text-sm font-bold leading-tight text-cardon-blue sm:text-base',
  /** Destination / product tile name (home dest strip, explore list). */
  tileTitle: 'truncate text-[15px] font-extrabold leading-tight tracking-tight text-cardon-navy',
  /** “Từ …đ” under destination tiles. */
  tileFromPrice: 'mt-0.5 block truncate text-[12px] font-semibold leading-none text-cardon-blue',
  /** Small meta chips / labels. */
  meta: 'text-[11px] font-semibold',
  body: 'text-sm leading-relaxed text-cardon-gray',
} as const;
