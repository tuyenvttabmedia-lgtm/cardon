import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EsimCatalogLifecycle } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { SettingsStoreService } from '../settings/services/settings-store.service';
import { ESIM_AIRALO_PROVIDER_CODE } from './esim.constants';
import {
  clarifyDataDurationPhrase,
  displayProviderText,
  presentStorefrontOfferText,
  storefrontLocale,
  type StorefrontLocale,
} from './esim-catalogue.rules';
import { evaluateEsimSale, esimSaleFlagsFromRuntime } from './esim-policy';
import { displayChargeForOffer } from './esim-checkout-options';
import { marketFromEsimPackage } from './esim-market.rules';
import { MANUAL_USD_VND_SOURCE, selectCheckoutFx } from '../fx/fx-rate.rules';
import { assignEsimSeoSlugs, buildEsimOfferSeoBase } from './esim-offer-seo';
import { toShelfOffers } from './esim-storefront-shelf';

export const ESIM_JAPAN_PRODUCT_SLUG = 'esim-nhat-ban';
export const ESIM_KOREA_PRODUCT_SLUG = 'esim-han-quoc';

/** In-process TTL for public browse payloads (972+ SKUs). Not a money path. */
const STOREFRONT_CACHE_TTL_MS = 90_000;

type StorefrontCacheEntry = {
  at: number;
  salesOpen: boolean;
  fullOffers: EsimPublicOffer[];
  shelfOffers: EsimPublicOffer[];
};

export interface EsimPublicOffer {
  /** Public SEO URL slug (`han-quoc-2gb-15-ngay`). */
  id: string;
  /** Legacy Airalo-style slug (`kr-jang-15days-2gb`) for redirects. */
  legacyId: string;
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
  market: 'VN' | 'INTL';
  chargeCurrency: 'VND' | 'USD' | null;
  chargeAmount: string | null;
  fxRate: string | null;
  countryIso: string;
  countryName: string;
  testData: false;
  photo: string | null;
  operatorInfo: string[];
  shortInfo: string;
  otherInfo: string;
  activationPolicy: string;
  activationLabel: string;
  apnType: string;
  apnValue: string;
  isRoaming: boolean;
  rechargeable: boolean;
  networks: string[];
  countryImageUrl: string;
  operatorImageUrl: string;
  fairUsagePolicy: string;
}

interface CatalogueFacts {
  publicSlug?: string;
  providerDescription?: string;
  countryIso?: string;
  countryName?: string;
  dataAmountMb?: number;
  duration?: number;
  durationUnit?: string;
  unlimited?: boolean;
  speed?: string[];
  operators?: string[];
  group?: string;
  shortInfo?: string;
  operatorInfo?: string[];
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

export interface EsimStorefrontCatalog {
  salesOpen: boolean;
  offers: EsimPublicOffer[];
}

type EsimOfferDraft = EsimPublicOffer & { seoBase: string };

@Injectable()
export class EsimPublicCatalogService {
  private readonly storefrontCache = new Map<string, StorefrontCacheEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsStoreService,
    private readonly config: ConfigService,
  ) {}

  salesOpen(): boolean {
    return evaluateEsimSale(
      esimSaleFlagsFromRuntime(
        (key) => this.config.get(key),
        this.settings.resolveSystemConfig().customerEsimEnabled === true,
      ),
    ).ok;
  }

  /** Default browse payload is shelf (lean). Pass view=full only for ops/debug. */
  async listStorefront(
    locale?: string,
    view: 'shelf' | 'full' = 'shelf',
  ): Promise<EsimStorefrontCatalog> {
    const packed = await this.loadStorefront(locale);
    return {
      salesOpen: packed.salesOpen,
      offers: view === 'full' ? packed.fullOffers : packed.shelfOffers,
    };
  }

  async getStorefrontOffer(
    slug: string,
    locale?: string,
  ): Promise<{ salesOpen: boolean; offer: EsimPublicOffer; siblings: EsimPublicOffer[] } | null> {
    const key = slug.trim().toLowerCase();
    if (!key) return null;
    const packed = await this.loadStorefront(locale);
    const offer =
      packed.fullOffers.find(
        (row) => row.id.toLowerCase() === key || row.legacyId.toLowerCase() === key,
      ) ?? null;
    if (!offer) return null;
    const siblings = packed.shelfOffers.filter(
      (row) => row.countryIso.toUpperCase() === offer.countryIso.toUpperCase(),
    );
    return { salesOpen: packed.salesOpen, offer, siblings };
  }

  async listPublicOffers(locale?: string): Promise<EsimPublicOffer[]> {
    return (await this.loadStorefront(locale)).fullOffers;
  }

  private async loadStorefront(locale?: string): Promise<StorefrontCacheEntry> {
    const language = storefrontLocale(locale);
    const cached = this.storefrontCache.get(language);
    const now = Date.now();
    if (cached && now - cached.at < STOREFRONT_CACHE_TTL_MS) {
      return { ...cached, salesOpen: this.salesOpen() };
    }
    const fullOffers = await this.buildPublicOffers(language);
    const entry: StorefrontCacheEntry = {
      at: now,
      salesOpen: this.salesOpen(),
      fullOffers,
      shelfOffers: toShelfOffers(fullOffers),
    };
    this.storefrontCache.set(language, entry);
    return entry;
  }

  private async buildPublicOffers(language: StorefrontLocale): Promise<EsimPublicOffer[]> {
    const fxRate = await this.currentCheckoutFxRate();
    const rows = await this.prisma.esimAiraloPackage.findMany({
      where: {
        lifecycle: EsimCatalogLifecycle.PUBLISHED,
        variant: {
          status: 'ACTIVE',
          deletedAt: null,
          type: 'ESIM',
          product: { homeService: 'ESIM', status: 'ACTIVE', deletedAt: null },
          providerMappings: {
            some: {
              status: 'ACTIVE',
              availability: 'AVAILABLE',
              provider: { code: ESIM_AIRALO_PROVIDER_CODE, deletedAt: null },
            },
          },
        },
      },
      include: {
        variant: {
          include: {
            product: { select: { id: true, slug: true, name: true } },
          },
        },
      },
    });

    const drafted = rows
      .map((row) =>
        row.variant
          ? this.toOfferDraft(
              row.variant.product,
              row.variant,
              {
                countryIso: row.countryIso,
                destinationKey: row.destinationKey,
              },
              language,
              fxRate,
            )
          : null,
      )
      .filter((offer): offer is EsimOfferDraft => offer !== null);

    const seoByLegacy = assignEsimSeoSlugs(
      drafted.map((offer) => ({
        publicSlug: offer.legacyId,
        base: offer.seoBase,
      })),
    );

    return drafted
      .map((offer) => {
        const { seoBase: _seoBase, ...rest } = offer;
        return {
          ...rest,
          id: seoByLegacy.get(offer.legacyId) ?? offer.legacyId,
        };
      })
      .sort(
        (a, b) =>
          a.countryIso.localeCompare(b.countryIso) ||
          a.title.localeCompare(b.title, language === 'en' ? 'en' : 'vi'),
      );
  }

  private toOfferDraft(
    product: { id: string; slug: string; name: string },
    variant: { id: string; sku: string; name: string; sellPrice: { toString(): string }; metadata: unknown },
    row: { countryIso: string; destinationKey: string },
    locale: StorefrontLocale,
    fxRate: string | null,
  ): EsimOfferDraft | null {
    const facts = readFacts(variant.metadata);
    if (!facts?.publicSlug) return null;
    const sellPriceVnd = Math.round(Number(variant.sellPrice.toString()));
    if (!Number.isFinite(sellPriceVnd) || sellPriceVnd <= 0) return null;
    const charge = displayChargeForOffer({
      market: marketFromEsimPackage(row),
      sellPriceVnd,
      fxRate,
    });
    const speedLabel = (facts.speed ?? []).join('/');
    const operators = hideSupplierTokens(facts.operators);
    const providerDescription = hideSupplierBrand(facts.shortInfo || facts.providerDescription || '');
    const countryIso = facts.countryIso ?? displayIso(row.destinationKey, row.countryIso);
    const copy = presentStorefrontOfferText({
      locale,
      destinationKey: row.destinationKey,
      countryIso,
      storedCountryName: facts.countryName,
      dataAmountMb: facts.dataAmountMb ?? 0,
      unlimited: facts.unlimited === true || (facts.dataAmountMb ?? 0) < 0,
      duration: facts.duration ?? 0,
      durationUnit: facts.durationUnit,
      speedLabel,
      operators,
      activationPolicy: facts.activationPolicy ?? '',
      storedActivationLabel: facts.activationLabel,
      title: variant.name,
      productName: product.name,
      providerDescription,
    });
    const seoBase = buildEsimOfferSeoBase({
      destinationKey: row.destinationKey,
      countryIso,
      dataAmountMb: facts.dataAmountMb,
      unlimited: facts.unlimited === true || (facts.dataAmountMb ?? 0) < 0,
      duration: facts.duration,
      durationUnit: facts.durationUnit,
    });
    return {
      id: facts.publicSlug,
      legacyId: facts.publicSlug,
      seoBase,
      variantId: variant.id,
      productId: product.id,
      productSlug: product.slug,
      productName: copy.productName,
      sku: variant.sku,
      title: copy.title,
      providerDescription: clarifyDataDurationPhrase(
        displayProviderText(providerDescription, locale),
        locale,
      ),
      summary: copy.summary,
      dataLabel: copy.dataLabel,
      durationLabel: copy.durationLabel,
      speedLabel,
      operators,
      groupLabel: facts.group ?? '',
      sellPriceVnd,
      market: charge.market,
      chargeCurrency: charge.chargeCurrency,
      chargeAmount: charge.chargeAmount,
      fxRate: charge.fxRate,
      countryIso,
      countryName: copy.countryName,
      testData: false,
      photo: facts.countryImageUrl || null,
      operatorInfo: hideSupplierTokens(facts.operatorInfo)
        .map((item) => displayProviderText(item, locale))
        .filter(Boolean),
      shortInfo: clarifyDataDurationPhrase(
        displayProviderText(hideSupplierBrand(facts.shortInfo ?? ''), locale),
        locale,
      ),
      otherInfo: clarifyDataDurationPhrase(
        displayProviderText(hideSupplierBrand(facts.otherInfo ?? ''), locale),
        locale,
      ),
      activationPolicy: facts.activationPolicy ?? '',
      activationLabel: copy.activationLabel,
      apnType: facts.apnType ?? '',
      apnValue: facts.apnValue ?? '',
      isRoaming: facts.isRoaming === true,
      rechargeable: facts.rechargeable === true,
      networks: hideSupplierTokens(facts.networks),
      countryImageUrl: facts.countryImageUrl ?? '',
      operatorImageUrl: facts.operatorImageUrl ?? '',
      fairUsagePolicy: displayProviderText(hideSupplierBrand(facts.fairUsagePolicy ?? ''), locale),
    };
  }

  /** Same EFFECTIVE rate quote() uses. The Airalo import rate is not a checkout rate. */
  private async currentCheckoutFxRate(): Promise<string | null> {
    const rows = await this.prisma.fxRate.findMany({
      where: { sourceCode: MANUAL_USD_VND_SOURCE },
      include: { source: true },
    });
    const selected = selectCheckoutFx(
      rows.map((rate) => ({
        id: rate.id,
        status: rate.status,
        rate: rate.rate,
        observedAt: rate.observedAt,
        effectiveFrom: rate.effectiveFrom,
        effectiveTo: rate.effectiveTo,
        maxStalenessSeconds: rate.source.maxStalenessSeconds,
        baseCurrency: rate.source.baseCurrency,
        quoteCurrency: rate.source.quoteCurrency,
      })),
      new Date(),
    );
    return selected.ok ? selected.rate.toString() : null;
  }
}

function hideSupplierBrand(value: string): string {
  return value.replace(/Airalo/gi, 'CardOn');
}

function hideSupplierTokens(values: string[] | undefined): string[] {
  return (values ?? [])
    .map((value) => value.replace(/Airalo/gi, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function displayIso(destinationKey: string, countryIso: string): string {
  if (destinationKey === 'asia') return 'ASIA';
  if (destinationKey === 'europe') return 'EUROPE';
  return countryIso.toUpperCase() || destinationKey.toUpperCase();
}

function readFacts(metadata: unknown): CatalogueFacts | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const catalogue = (metadata as { catalogue?: unknown }).catalogue;
  if (!catalogue || typeof catalogue !== 'object') return null;
  return catalogue as CatalogueFacts;
}

