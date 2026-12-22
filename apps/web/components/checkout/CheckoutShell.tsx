'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  PaymentMethodsEmpty,
  MobilePaymentMethodButton,
} from '@/components/checkout/PaymentPanel';
import {
  CardOrderSummaryPanel,
  TelcoOrderSummaryPanel,
} from '@/components/checkout/CheckoutSummaryPanels';
import {
  CompanyInvoiceFields,
  companyInvoicePayload,
  emptyCompanyInvoiceForm,
  validateCompanyInvoiceForm,
  type CompanyInvoiceFormValue,
} from '@/components/checkout/CompanyInvoiceFields';
import { QuantityInput, DEFAULT_MAX_QUANTITY } from '@/components/checkout/QuantityInput';
import { LoginRequiredModal } from '@/components/checkout/LoginRequiredModal';
import type { MessageKey } from '@/lib/i18n/messages';
import {
  CatalogDataPackageCard,
  CatalogDenomCard,
  CatalogLogoCard,
} from '@/components/catalog/CatalogSelectCard';
import { CatalogSelectorGrid } from '@/components/catalog/CatalogSelectorGrid';
import { CatalogDataPackageGrid } from '@/components/catalog/CatalogDataPackageGrid';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';
import { getActiveVariants, useProducts } from '@/hooks/useProducts';
import { useRetailMarket } from '@/hooks/useRetailMarket';
import { isCompanyInvoiceVisible } from '@/hooks/useSiteConfig';
import { VnOnlyMarketNotice } from '@/components/market/VnOnlyMarketNotice';
import { readBrowserLocale, stripLocalePrefix } from '@/lib/i18n/locale';
import { useLocale, useMoney, useT } from '@/components/i18n/LocaleProvider';
import { customerFacingError } from '@/lib/i18n/customer-error';
import { storefrontType } from '@/lib/storefront-type';
import { usePaymentMethods } from '@/hooks/usePaymentMethods';
import { buildCustomerPriceViewFromVariant } from '@/lib/customer-price';
import { denomSellPriceLabelForList } from '@/lib/denom-list-price';
import {
  clearPendingCheckout,
  loadPendingCheckout,
  savePendingCheckout,
} from '@/lib/checkout-persistence';
import { isInlineQrPayment, persistAndPathForQrPayment } from '@/lib/checkout-qr-flow';
import {
  collectClientDeviceInfo,
  normalizeVnPhone,
  validateCheckout,
} from '@/lib/checkout-validation';
import { getAccessToken, hasAuthSession } from '@/lib/auth-storage';
import {
  collectCatalogVariants,
  findProductForVariant,
  variantStillInCatalog,
} from '@/lib/catalog-variants';
import {
  cardCategoryFromPathname,
  homeCardServiceHref,
  type CheckoutShellMode,
} from '@/lib/checkout-services';
import { formatDataPackageCard } from '@/lib/data-variant-display';
import { getSiteConfig, type PublicSiteConfig } from '@/lib/cms-api';
import { storeOrderGuestEmail } from '@/lib/order-guest-email';
import {
  filterProductsByHomeCategory,
  pickFirstCardHomeCategoryWithProducts,
  type HomeCardCategory,
} from '@/lib/home-catalog';
import {
  carrierLabel,
  DATA_CARRIERS,
  detectTelcoFromPhone,
  matchCarrier,
  TOPUP_CARRIERS,
} from '@/lib/topup-flow';
import { ApiClientError, orderApi, paymentApi } from '@/services/api-client';
import { cn, generateIdempotencyKey } from '@/lib/utils';
import type { OrderAmountLimitDetails } from '@/lib/order-limit';
import { parseOrderAmountLimitError } from '@/lib/order-limit';
import {
  buildOrderLimitPreview,
  OrderAmountLimitAlert,
} from '@/components/checkout/OrderAmountLimitAlert';
import type { Payment, Product, ProductVariant } from '@/types/api';

const SepayPgCheckoutRedirect = dynamic(() =>
  import('@/components/checkout/SepayPgCheckoutRedirect').then((m) => m.SepayPgCheckoutRedirect),
);
const MegapayPgCheckoutOpen = dynamic(() =>
  import('@/components/checkout/MegapayPgCheckoutOpen').then((m) => m.MegapayPgCheckoutOpen),
);

function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <span className="step-badge">{n}</span>
      <h3 className="font-bold text-cardon-navy">{title}</h3>
    </div>
  );
}

function CheckoutSkeleton() {
  return (
    <div className="animate-pulse space-y-6 rounded-2xl border border-gray-200 bg-white p-4 md:p-6">
      <div className="h-4 w-32 rounded bg-gray-100" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-16 rounded-xl bg-gray-100" />
        ))}
      </div>
      <div className="h-4 w-28 rounded bg-gray-100" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[72px] rounded-xl bg-gray-100" />
        ))}
      </div>
    </div>
  );
}

function parseHomeCategory(value: string | null): HomeCardCategory | null {
  if (value === 'game' || value === 'phone') return value;
  return null;
}

function carrierLogo(products: Product[], mode: CheckoutShellMode, carrierId: string): string | null {
  const cat = mode === 'DATA' ? 'data' : 'topup';
  const match = filterProductsByHomeCategory(products, cat).find((p) => matchCarrier(p, carrierId));
  return match?.logoUrl ?? null;
}

export type CheckoutShellProps = {
  mode: CheckoutShellMode;
  initialCategory?: HomeCardCategory;
  title?: string;
  description?: string;
  anchorId?: string;
  serviceUnavailable?: React.ReactNode;
};

export function CheckoutShell(props: CheckoutShellProps) {
  return (
    <Suspense fallback={<CheckoutSkeleton />}>
      <CheckoutShellInner {...props} />
    </Suspense>
  );
}

function CheckoutShellInner({
  mode,
  initialCategory = 'game',
  title,
  description,
  anchorId = 'buy-card',
  serviceUnavailable,
}: CheckoutShellProps) {
  const router = useRouter();
  const pathname = stripLocalePrefix(usePathname() || '/').pathname;
  const t = useT();
  const { locale } = useLocale();
  const money = useMoney();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, refreshUser } = useAuth();
  const { products, loading, error } = useProducts();
  const retailMarket = useRetailMarket();
  const vnOnlyBlocked = retailMarket === 'INTL';
  const payInFlightRef = useRef(false);
  /** Stable across retries in the same pay attempt so POST /orders can dedupe. */
  const checkoutIdempotencyKeyRef = useRef<string | null>(null);
  const autoCatalogInitialized = useRef(false);

  /** Drop open gateway session so user can start a new order without waiting for expiry. */
  const clearOpenPaymentSession = useCallback(() => {
    setPayment(null);
    setPaidOrderMeta(null);
    checkoutIdempotencyKeyRef.current = null;
    payInFlightRef.current = false;
  }, []);

  const pathCategory = cardCategoryFromPathname(pathname);
  const [category, setCategory] = useState<HomeCardCategory>(
    pathCategory ?? initialCategory,
  );
  const [product, setProduct] = useState<Product | null>(null);
  const [variant, setVariant] = useState<ProductVariant | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [phone, setPhone] = useState('');
  const [carrierId, setCarrierId] = useState<string | null>(null);
  const [carrierManual, setCarrierManual] = useState(false);
  const [siteConfig, setSiteConfig] = useState<PublicSiteConfig | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [restoredOnce, setRestoredOnce] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [orderLimitError, setOrderLimitError] = useState<OrderAmountLimitDetails | null>(null);
  const [companyInvoice, setCompanyInvoice] = useState<CompanyInvoiceFormValue>(emptyCompanyInvoiceForm);
  const [companyInvoiceShowErrors, setCompanyInvoiceShowErrors] = useState(false);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [paidOrderMeta, setPaidOrderMeta] = useState<{
    orderId: string;
    orderCode: string;
    email: string;
  } | null>(null);

  const {
    methods: allPaymentMethods,
    feeBearerMode,
    showServiceFeeLine,
    paymentMethodCode,
    setPaymentMethodCode,
    selectedMethod,
    gateway,
    setGateway,
  } = usePaymentMethods();
  /** Cards/topup/data stay on MegaPay. eSIM VN uses SePay on its own pages. */
  const paymentMethods = useMemo(
    () => allPaymentMethods.filter((method) => method.gatewayCode === 'MEGAPAY' && method.enabled),
    [allPaymentMethods],
  );
  const hasPaymentMethods = paymentMethods.length > 0;

  useEffect(() => {
    if (paymentMethods.length === 0) return;
    if (paymentMethodCode && paymentMethods.some((m) => m.methodCode === paymentMethodCode)) {
      return;
    }
    setPaymentMethodCode(paymentMethods[0].methodCode);
  }, [paymentMethods, paymentMethodCode, setPaymentMethodCode]);

  const dataReady = siteConfig?.data?.ready ?? false;
  const topupReady = siteConfig?.topup?.ready ?? false;
  const telcoReady = mode === 'DATA' ? dataReady : mode === 'TOPUP' ? topupReady : true;
  const pendingCategory = mode === 'CARD' ? category : mode === 'TOPUP' ? 'topup' : 'data';
  const variantType = mode === 'CARD' ? 'CARD' : mode === 'TOPUP' ? 'TOPUP' : 'DATA';

  useEffect(() => {
    void getSiteConfig().then(setSiteConfig);
  }, []);

  const cardProducts = useMemo(
    () => filterProductsByHomeCategory(products, category),
    [products, category],
  );

  const telcoProducts = useMemo(
    () => filterProductsByHomeCategory(products, mode === 'DATA' ? 'data' : 'topup'),
    [products, mode],
  );

  const filteredProducts = useMemo(() => {
    if (mode === 'CARD') return cardProducts;
    if (!carrierId) return telcoProducts;
    return telcoProducts.filter((p) => matchCarrier(p, carrierId));
  }, [mode, cardProducts, telcoProducts, carrierId]);

  const variantOptions = useMemo(
    () => collectCatalogVariants(filteredProducts, variantType, product),
    [filteredProducts, variantType, product],
  );

  const carriers = mode === 'DATA' ? DATA_CARRIERS : TOPUP_CARRIERS;

  const resolvedCarrierId = useMemo(() => {
    if (carrierId) return carrierId;
    const owner = product ?? findProductForVariant(filteredProducts, variant?.id);
    if (!owner) return null;
    return carriers.find((c) => matchCarrier(owner, c.id))?.id ?? null;
  }, [carrierId, product, filteredProducts, variant?.id, carriers]);

  const checkoutProduct = useMemo(
    () => product ?? findProductForVariant(filteredProducts, variant?.id),
    [product, filteredProducts, variant?.id],
  );

  const orderQuantity = mode === 'CARD' ? quantity : 1;

  const pricing = useMemo(
    () =>
      variant
        ? buildCustomerPriceViewFromVariant(
            variant,
            orderQuantity,
            selectedMethod,
            feeBearerMode,
            showServiceFeeLine,
          )
        : null,
    [variant, orderQuantity, selectedMethod, feeBearerMode, showServiceFeeLine],
  );

  const orderLimitPreview = useMemo(() => {
    const limits = siteConfig?.orderLimits;
    if (!limits || !pricing) return null;
    const max = isAuthenticated
      ? limits.customerMaxOrderAmount
      : limits.guestMaxOrderAmount;
    if (!max || max <= 0) return null;
    if (pricing.totalPayment > max) {
      return buildOrderLimitPreview(max, pricing.totalPayment);
    }
    return null;
  }, [siteConfig, pricing, isAuthenticated]);

  const activeOrderLimit = orderLimitPreview ?? orderLimitError;
  const isOverOrderLimit = Boolean(orderLimitPreview);

  useEffect(() => {
    if (!orderLimitPreview) {
      setOrderLimitError(null);
    }
  }, [orderLimitPreview]);

  const packageLabel = variant && mode === 'DATA' ? formatDataPackageCard(variant).packageName : undefined;

  const handleCategoryChange = useCallback((next: HomeCardCategory) => {
    clearOpenPaymentSession();
    setCategory(next);
    setProduct(null);
    setVariant(null);
    setQuantity(1);
    setCheckoutError(null);
    setOrderLimitError(null);
  }, [clearOpenPaymentSession]);

  const handleProductChange = useCallback((p: Product) => {
    clearOpenPaymentSession();
    setProduct(p);
    setVariant(null);
    setCheckoutError(null);
    setOrderLimitError(null);
  }, [clearOpenPaymentSession]);

  const handleVariantChange = useCallback(
    (v: ProductVariant) => {
      clearOpenPaymentSession();
      setVariant(v);
      setOrderLimitError(null);
      const owner = findProductForVariant(filteredProducts, v.id);
      if (owner) {
        setProduct(owner);
        if (mode !== 'CARD') {
          const hint = carriers.find((c) => matchCarrier(owner, c.id));
          if (hint) setCarrierId(hint.id);
        }
      }
    },
    [clearOpenPaymentSession, filteredProducts, mode, carriers],
  );

  const handleCarrierChange = useCallback(
    (id: string) => {
      clearOpenPaymentSession();
      if (mode === 'TOPUP') setCarrierManual(true);
      setCarrierId(id);
      const match = telcoProducts.find((p) => matchCarrier(p, id)) ?? null;
      setProduct(match);
      setVariant(null);
      setCheckoutError(null);
      setOrderLimitError(null);
    },
    [clearOpenPaymentSession, mode, telcoProducts],
  );

  const handleQuantityChange = useCallback((next: number) => {
    clearOpenPaymentSession();
    setQuantity(next);
    setOrderLimitError(null);
  }, [clearOpenPaymentSession]);

  const handlePaymentMethodChange = useCallback(
    (code: string) => {
      clearOpenPaymentSession();
      setPaymentMethodCode(code);
      setOrderLimitError(null);
    },
    [clearOpenPaymentSession, setPaymentMethodCode],
  );

  useEffect(() => {
    if (!variant) return;
    if (!variantStillInCatalog(variantOptions, variant.id)) setVariant(null);
  }, [variant, variantOptions]);

  useEffect(() => {
    if (mode !== 'CARD') return;
    const fromPath = cardCategoryFromPathname(pathname);
    if (fromPath) {
      handleCategoryChange(fromPath);
      return;
    }
    const urlCategory = parseHomeCategory(searchParams.get('category'));
    if (urlCategory) handleCategoryChange(urlCategory);
    if (searchParams.get('section') === 'buy-card') {
      requestAnimationFrame(() => {
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [mode, pathname, searchParams, handleCategoryChange, anchorId]);

  useEffect(() => {
    if (mode !== 'CARD' || loading || products.length === 0 || autoCatalogInitialized.current) return;
    const shouldRestore =
      searchParams.get('checkout') === 'resume' || loadPendingCheckout() !== null;
    if (shouldRestore) return;

    const fromPath = cardCategoryFromPathname(pathname);
    if (fromPath) {
      setCategory(fromPath);
      autoCatalogInitialized.current = true;
      return;
    }

    let cat = pickFirstCardHomeCategoryWithProducts(products);
    const urlCategory = parseHomeCategory(searchParams.get('category'));
    if (urlCategory) cat = urlCategory;
    else if (filterProductsByHomeCategory(products, initialCategory).length > 0) {
      cat = initialCategory;
    }
    if (typeof window !== 'undefined' && window.location.hash === '#mua-the') {
      if (filterProductsByHomeCategory(products, 'game').length > 0) cat = 'game';
    }
    setCategory(cat);
    autoCatalogInitialized.current = true;
  }, [mode, loading, products, searchParams, pathname, initialCategory]);

  useEffect(() => {
    if (mode !== 'CARD' || loading || cardProducts.length === 0) return;
    if (product && cardProducts.some((p) => p.id === product.id)) return;
    setProduct(cardProducts[0]);
    setVariant(null);
  }, [mode, loading, cardProducts, product]);

  useEffect(() => {
    if (mode === 'CARD' || loading || telcoProducts.length === 0) return;
    if (product && carrierId && matchCarrier(product, carrierId)) return;

    const list = mode === 'DATA' ? DATA_CARRIERS : TOPUP_CARRIERS;
    const preferred =
      mode === 'TOPUP' && telcoProducts.some((p) => matchCarrier(p, 'viettel'))
        ? 'viettel'
        : list.find((c) => telcoProducts.some((p) => matchCarrier(p, c.id)))?.id;
    if (!preferred) return;

    setCarrierId(preferred);
    setProduct(telcoProducts.find((p) => matchCarrier(p, preferred)) ?? null);
    setVariant(null);
  }, [mode, loading, telcoProducts, product, carrierId]);

  useEffect(() => {
    if (mode !== 'TOPUP' || carrierManual || !phone.trim()) return;
    const detected = detectTelcoFromPhone(phone);
    if (!detected) return;
    const available = telcoProducts.some((p) => matchCarrier(p, detected));
    if (available) {
      setCarrierId(detected);
      setProduct(telcoProducts.find((p) => matchCarrier(p, detected)) ?? null);
      setVariant(null);
    }
  }, [mode, phone, carrierManual, telcoProducts]);

  useEffect(() => {
    if (restoredOnce || loading || products.length === 0) return;
    const pending = loadPendingCheckout();
    if (!pending || !isAuthenticated || pending.category !== pendingCategory) return;

    if (mode === 'CARD') {
      const cat = pending.category as HomeCardCategory;
      setCategory(cat);
      setQuantity(pending.quantity);
    } else {
      setPhone(pending.phone);
    }

    setGateway(pending.gateway);
    if (pending.paymentMethodCode) setPaymentMethodCode(pending.paymentMethodCode);

    const p = products.find((x) => x.id === pending.productId);
    if (p) {
      if (mode === 'CARD' && !filterProductsByHomeCategory([p], category).length) {
        clearPendingCheckout();
        return;
      }
      setProduct(p);
      if (mode !== 'CARD') {
        const hint = carriers.find((c) => matchCarrier(p, c.id));
        if (hint) setCarrierId(hint.id);
      }
      const v = getActiveVariants(p).find((item) => {
        if (item.id !== pending.variantId) return false;
        if (mode === 'CARD') return item.type === 'CARD';
        return true;
      });
      if (v) setVariant(v);
    }

    clearPendingCheckout();
    setRestoredOnce(true);
    autoCatalogInitialized.current = true;
    document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [
    loading,
    products,
    isAuthenticated,
    restoredOnce,
    pendingCategory,
    mode,
    carriers,
    anchorId,
    setGateway,
    setPaymentMethodCode,
  ]);

  async function handlePay() {
    if (vnOnlyBlocked) {
      setCheckoutError(t('market.vnOnly'));
      return;
    }
    if (mode !== 'CARD' && !telcoReady) {
      setCheckoutError(
        mode === 'TOPUP' ? t('checkout.topupPaused') : t('checkout.dataPaused'),
      );
      return;
    }
    if (payInFlightRef.current || checkoutLoading || payment) return;

    const validationError = validateCheckout({
      product: checkoutProduct,
      variant,
      quantity: orderQuantity,
      category: pendingCategory,
      phone,
      isAuthenticated,
    });

    if (validationError) {
      if (!isAuthenticated) {
        savePendingCheckout({
          category: pendingCategory,
          productId: checkoutProduct?.id ?? null,
          variantId: variant?.id ?? null,
          quantity: orderQuantity,
          phone,
          gateway: gateway ?? 'SEPAY',
          paymentMethodCode: paymentMethodCode ?? undefined,
        });
        setLoginModalOpen(true);
        return;
      }
      setCheckoutError(t(validationError));
      return;
    }

    const allowCompanyInvoice = isCompanyInvoiceVisible(siteConfig);
    const invoiceError = allowCompanyInvoice ? validateCompanyInvoiceForm(companyInvoice) : null;
    if (invoiceError) {
      setCompanyInvoiceShowErrors(true);
      setCheckoutError(t(invoiceError as MessageKey));
      return;
    }
    setCompanyInvoiceShowErrors(false);

    if (!hasAuthSession() || !getAccessToken()) {
      const me = await refreshUser();
      if (!me?.email || !getAccessToken()) {
        savePendingCheckout({
          category: pendingCategory,
          productId: checkoutProduct?.id ?? null,
          variantId: variant?.id ?? null,
          quantity: orderQuantity,
          phone,
          gateway: gateway ?? 'SEPAY',
          paymentMethodCode: paymentMethodCode ?? undefined,
        });
        setLoginModalOpen(true);
        setCheckoutError(t('checkout.sessionExpired'));
        return;
      }
    }

    if (!variant || !user?.email || !gateway || !paymentMethodCode || !hasPaymentMethods) {
      if (!hasPaymentMethods) setCheckoutError(t('checkout.noMethods'));
      return;
    }

    if (orderLimitPreview) {
      setOrderLimitError(orderLimitPreview);
      setCheckoutError(null);
      return;
    }

    if (mode !== 'CARD' && !resolvedCarrierId) return;

    payInFlightRef.current = true;
    setCheckoutLoading(true);
    setCheckoutError(null);
    setOrderLimitError(null);
    setPayment(null);
    setPaidOrderMeta(null);
    if (!checkoutIdempotencyKeyRef.current) {
      checkoutIdempotencyKeyRef.current = generateIdempotencyKey();
    }
    const orderIdempotencyKey = checkoutIdempotencyKeyRef.current;

    try {
      let order;
      const invoiceFields = allowCompanyInvoice ? companyInvoicePayload(companyInvoice) : {};
      if (mode === 'CARD') {
        order = await orderApi.create(
          {
            items: [{ variantId: variant.id, quantity: orderQuantity }],
            paymentMethodCode,
            clientDeviceInfo: collectClientDeviceInfo(),
            locale: readBrowserLocale(),
            ...invoiceFields,
          },
          orderIdempotencyKey,
        );
      } else {
        const normalizedPhone = normalizeVnPhone(phone);
        const note =
          mode === 'TOPUP'
            ? `Nạp số: ${normalizedPhone} | ${carrierLabel(resolvedCarrierId) ?? resolvedCarrierId}`
            : `Nạp data: ${normalizedPhone} | ${variant.sku || variant.name}`;
        order = await orderApi.create(
          {
            items: [{ variantId: variant.id, quantity: 1 }],
            guestPhone: normalizedPhone,
            customerNote: note,
            paymentMethodCode,
            clientDeviceInfo: collectClientDeviceInfo(),
            locale: readBrowserLocale(),
            ...invoiceFields,
          },
          orderIdempotencyKey,
        );
      }

      const pay = await paymentApi.create(
        { orderId: order.id, gateway },
        `pay:${order.id}:${gateway}`,
      );
      setPayment(pay);
      setPaidOrderMeta({
        orderId: order.id,
        orderCode: order.orderCode,
        email: user.email,
      });
      storeOrderGuestEmail(order.id, user.email);
      // Next intentional pay click starts a new checkout attempt.
      checkoutIdempotencyKeyRef.current = null;

      if (isInlineQrPayment(pay)) {
        router.push(
          persistAndPathForQrPayment({
            orderId: order.id,
            orderCode: order.orderCode,
            email: user.email,
            payment: pay,
          }),
        );
        return;
      }

      // MegaPay PG / SePay form checkout rendered below via payment state.
    } catch (err) {
      if (err instanceof ApiClientError) {
        const limitDetails = parseOrderAmountLimitError({
          code: err.code,
          message: err.message,
          limit: err.details?.limit,
          current: err.details?.current,
        });
        if (limitDetails) {
          setOrderLimitError(limitDetails);
          setCheckoutError(null);
        } else if (err.message.includes('guestEmail is required')) {
          savePendingCheckout({
            category: pendingCategory,
            productId: checkoutProduct?.id ?? null,
            variantId: variant?.id ?? null,
            quantity: orderQuantity,
            phone,
            gateway: gateway ?? 'SEPAY',
            paymentMethodCode: paymentMethodCode ?? undefined,
          });
          setLoginModalOpen(true);
          setCheckoutError(t('checkout.loginRequired'));
          setOrderLimitError(null);
        } else {
          setCheckoutError(customerFacingError(locale, err));
          setOrderLimitError(null);
        }
      } else {
        setCheckoutError(t('checkout.payFailed'));
        setOrderLimitError(null);
      }
    } finally {
      setCheckoutLoading(false);
      payInFlightRef.current = false;
    }
  }

  const gatewaySessionOpen = Boolean(payment);
  const payButtonLabel = checkoutLoading
    ? t('checkout.creating')
    : gatewaySessionOpen
      ? t('checkout.gatewayOpen')
      : isOverOrderLimit
      ? orderQuantity > 1
        ? t('checkout.reduceQty')
        : t('checkout.overLimit')
      : t('checkout.pay');
  const canPay =
    mode === 'CARD'
      ? Boolean(variant && hasPaymentMethods && paymentMethodCode)
      : Boolean(
          variant &&
            resolvedCarrierId &&
            phone.trim() &&
            telcoReady &&
            hasPaymentMethods &&
            paymentMethodCode,
        );
  const payDisabled =
    !canPay || isOverOrderLimit || checkoutLoading || vnOnlyBlocked || gatewaySessionOpen;

  const megapayResumeHref = useMemo(() => {
    if (mode === 'TOPUP') return `/nap-cuoc#${anchorId}`;
    if (mode === 'DATA') return `/nap-data#${anchorId}`;
    if (product?.slug && variant?.id) {
      const q = new URLSearchParams({
        slug: product.slug,
        variantId: variant.id,
        quantity: String(orderQuantity),
      });
      return `/checkout?${q.toString()}`;
    }
    return `${homeCardServiceHref(category)}#${anchorId}`;
  }, [mode, anchorId, product?.slug, variant?.id, orderQuantity, category]);

  const showMobileBar = Boolean(variant);
  const gridClass =
    mode === 'CARD'
      ? 'lg:grid-cols-[minmax(0,1fr)_360px]'
      : 'lg:grid-cols-[minmax(0,65%)_minmax(0,35%)]';

  return (
    <div className={cn(showMobileBar ? 'pb-4 md:pb-0' : undefined)}>
      <LoginRequiredModal open={loginModalOpen} onClose={() => setLoginModalOpen(false)} />

      <div className="space-y-4">
        {vnOnlyBlocked ? <VnOnlyMarketNotice /> : null}

        {(title || description) && (
          <div className="text-center">
            {title && <h2 className={storefrontType.sectionTitle}>{title}</h2>}
            {description && <p className="mt-1 text-sm text-cardon-gray">{description}</p>}
          </div>
        )}

        {serviceUnavailable}

        {loading && <CheckoutSkeleton />}
        {error && <p className="rounded-xl bg-red-50 p-4 text-red-700">{customerFacingError(locale, new Error(error))}</p>}

        {!loading && !error && (
          <div
            id={anchorId}
            className={cn('scroll-mt-24 grid gap-6 lg:items-start', gridClass)}
          >
            <div className="space-y-6 rounded-2xl border border-gray-200 bg-white p-4 shadow-card md:space-y-8 md:p-6">
              {mode === 'CARD' && (
                <section>
                  <StepTitle n={1} title={t('checkout.chooseCard')} />
                  {cardProducts.length === 0 ? (
                    <p className="text-sm text-cardon-gray">{t('product.noCatalog')}</p>
                  ) : (
                    <CatalogSelectorGrid>
                      {cardProducts.map((p) => (
                        <CatalogLogoCard
                          key={p.id}
                          name={p.name}
                          slug={p.slug}
                          logoUrl={p.logoUrl}
                          kind="card"
                          selected={product?.id === p.id}
                          onClick={() => handleProductChange(p)}
                        />
                      ))}
                    </CatalogSelectorGrid>
                  )}
                </section>
              )}

              {mode !== 'CARD' && (
                <div>
                  <StepTitle
                    n={1}
                    title={mode === 'TOPUP' ? t('checkout.phone') : t('checkout.phoneShort')}
                  />
                  <Input
                    type="tel"
                    value={phone}
                    onChange={(e) => {
                      clearOpenPaymentSession();
                      setPhone(e.target.value);
                      // Keep manual carrier override (sandbox test numbers often use mismatched prefixes).
                      if (mode === 'TOPUP' && !e.target.value.trim()) {
                        setCarrierManual(false);
                      }
                    }}
                    placeholder="0912345678"
                  />
                </div>
              )}

              {mode !== 'CARD' && (
                <div>
                  <StepTitle n={2} title={t('checkout.chooseCarrier')} />
                  <CatalogSelectorGrid>
                    {carriers.map((c) => {
                      const selected = carrierId === c.id;
                      const available = telcoProducts.some((p) => matchCarrier(p, c.id));
                      return (
                        <CatalogLogoCard
                          key={c.id}
                          name={c.label}
                          slug={c.id}
                          logoUrl={carrierLogo(products, mode, c.id)}
                          kind={mode === 'DATA' ? 'data' : 'topup'}
                          fallbackLabel={c.label}
                          selected={selected}
                          disabled={!available}
                          onClick={() => handleCarrierChange(c.id)}
                        />
                      );
                    })}
                  </CatalogSelectorGrid>
                </div>
              )}

              <section>
                {mode === 'CARD' && <StepTitle n={2} title={t('product.denom')} />}
                {mode === 'TOPUP' && <StepTitle n={3} title={t('product.denom')} />}
                {mode === 'DATA' && <StepTitle n={3} title={t('product.dataPlan')} />}

                {variantOptions.length === 0 ? (
                  <p className="text-sm text-cardon-gray">
                    {mode === 'DATA' ? t('product.noData') : t('product.noDenom')}
                  </p>
                ) : mode === 'DATA' ? (
                  <CatalogDataPackageGrid>
                    {variantOptions.map(({ variant: v }) => {
                      const card = formatDataPackageCard(v);
                      return (
                        <CatalogDataPackageCard
                          key={v.id}
                          packageName={card.packageName}
                          quotaLabel={card.quotaLabel}
                          faceValueLabel={card.faceValueLabel}
                          sellPriceLabel={card.sellPriceLabel}
                          selected={variant?.id === v.id}
                          onClick={() => handleVariantChange(v)}
                        />
                      );
                    })}
                  </CatalogDataPackageGrid>
                ) : (
                  <CatalogSelectorGrid>
                    {variantOptions.map(({ variant: v }) => (
                      <CatalogDenomCard
                        key={v.id}
                        faceValueLabel={money(v.faceValue)}
                        sellPriceLabel={denomSellPriceLabelForList(
                          parseFloat(v.faceValue),
                          parseFloat(v.sellPrice),
                          money,
                        )}
                        selected={variant?.id === v.id}
                        onClick={() => handleVariantChange(v)}
                      />
                    ))}
                  </CatalogSelectorGrid>
                )}
              </section>

              {mode === 'CARD' && (
                <div>
                  <StepTitle n={3} title={t('checkout.qtyCards')} />
                  <div className="flex flex-wrap items-center gap-4">
                    <QuantityInput
                      value={quantity}
                      min={1}
                      max={DEFAULT_MAX_QUANTITY}
                      onChange={handleQuantityChange}
                    />
                    <span className="text-sm text-cardon-green">{t('product.stock')}</span>
                  </div>
                </div>
              )}

              {isCompanyInvoiceVisible(siteConfig) ? (
                <CompanyInvoiceFields
                  value={companyInvoice}
                  onChange={setCompanyInvoice}
                  showErrors={companyInvoiceShowErrors}
                />
              ) : null}

              <div className="lg:hidden">
                {mode === 'CARD' ? (
                  <StepTitle n={4} title={t('checkout.pay')} />
                ) : (
                  <p className="mb-3 text-sm font-semibold text-cardon-navy">{t('product.payMethod')}</p>
                )}
                {hasPaymentMethods && paymentMethodCode ? (
                  <div className="grid gap-2">
                    {paymentMethods
                      .filter((m) => m.enabled)
                      .map((m) => (
                        <MobilePaymentMethodButton
                          key={m.methodCode}
                          method={m}
                          selected={paymentMethodCode === m.methodCode}
                          onSelect={() => handlePaymentMethodChange(m.methodCode)}
                        />
                      ))}
                  </div>
                ) : (
                  <PaymentMethodsEmpty />
                )}
                {activeOrderLimit && !checkoutError && (
                  <div className="mt-2">
                    <OrderAmountLimitAlert details={activeOrderLimit} />
                  </div>
                )}
                {checkoutError && !activeOrderLimit && (
                  <p className="mt-2 text-sm text-red-600">{checkoutError}</p>
                )}
                {gatewaySessionOpen ? (
                  <button
                    type="button"
                    className="mt-3 text-sm font-semibold text-cardon-blue hover:underline"
                    onClick={() => {
                      clearOpenPaymentSession();
                      setCheckoutError(null);
                    }}
                  >
                    {t('checkout.cancelGateway')}
                  </button>
                ) : null}
              </div>
            </div>

            <aside className="hidden lg:block">
              {mode === 'CARD' ? (
                <CardOrderSummaryPanel
                  product={checkoutProduct}
                  variant={variant}
                  quantity={quantity}
                  pricing={pricing}
                  paymentMethods={paymentMethods}
                  paymentMethodCode={paymentMethodCode}
                  onPaymentMethodChange={handlePaymentMethodChange}
                  feeBearerMode={feeBearerMode}
                  hasPaymentMethods={hasPaymentMethods}
                  loading={checkoutLoading}
                  error={checkoutError}
                  orderLimitError={activeOrderLimit}
                  onPay={handlePay}
                  payButtonLabel={payButtonLabel}
                  disabled={payDisabled}
                  isOverOrderLimit={isOverOrderLimit}
                />
              ) : (
                <TelcoOrderSummaryPanel
                  carrierLabel={carrierLabel(resolvedCarrierId)}
                  phone={phone}
                  variant={variant}
                  pricing={pricing}
                  paymentMethods={paymentMethods}
                  paymentMethodCode={paymentMethodCode}
                  onPaymentMethodChange={handlePaymentMethodChange}
                  feeBearerMode={feeBearerMode}
                  hasPaymentMethods={hasPaymentMethods}
                  loading={checkoutLoading}
                  error={checkoutError}
                  orderLimitError={activeOrderLimit}
                  onPay={handlePay}
                  payButtonLabel={payButtonLabel}
                  disabled={payDisabled}
                  isOverOrderLimit={isOverOrderLimit}
                  packageLabel={packageLabel}
                />
              )}
              {gatewaySessionOpen ? (
                <button
                  type="button"
                  className="mt-3 text-sm font-semibold text-cardon-blue hover:underline"
                  onClick={() => {
                    clearOpenPaymentSession();
                    setCheckoutError(null);
                  }}
                >
                  {t('checkout.cancelGateway')}
                </button>
              ) : null}
            </aside>
          </div>
        )}
      </div>

      {showMobileBar && (
        <div className="fixed bottom-16 left-0 right-0 z-40 border-t border-gray-200 bg-white px-3 py-2.5 shadow-lg lg:hidden">
          <div className="site-container flex items-center gap-2">
            {mode === 'CARD' ? (
              <QuantityInput
                compact
                value={quantity}
                min={1}
                max={DEFAULT_MAX_QUANTITY}
                onChange={handleQuantityChange}
                className="shrink-0"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="text-[10px] leading-tight text-cardon-gray">{t('common.total')}</p>
              <p className="truncate text-sm font-bold leading-tight text-cardon-danger">
                {pricing ? money(pricing.totalPayment) : '—'}
              </p>
            </div>
            <button
              type="button"
              className="btn-checkout !w-auto shrink-0 px-3.5 py-2.5 text-sm tracking-normal"
              disabled={payDisabled}
              onClick={() => void handlePay()}
            >
              {payButtonLabel}
            </button>
          </div>
          {gatewaySessionOpen ? (
            <div className="site-container pt-1.5">
              <button
                type="button"
                className="text-xs font-semibold text-cardon-blue hover:underline"
                onClick={() => {
                  clearOpenPaymentSession();
                  setCheckoutError(null);
                }}
              >
                {t('checkout.cancelGateway')}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {payment?.checkoutUrl && payment.checkoutFormFields && payment.gateway === 'SEPAY' && (
        <SepayPgCheckoutRedirect
          checkoutUrl={payment.checkoutUrl}
          checkoutFormFields={payment.checkoutFormFields}
        />
      )}
      {payment?.checkoutFormFields &&
        payment.checkoutClient &&
        payment.gateway === 'MEGAPAY' &&
        payment.displayMode !== 'qr_inline' && (
          <MegapayPgCheckoutOpen
            checkoutFormFields={payment.checkoutFormFields}
            checkoutClient={payment.checkoutClient}
            orderId={paidOrderMeta?.orderId ?? payment.orderId}
            orderCode={paidOrderMeta?.orderCode}
            email={paidOrderMeta?.email}
            paymentReference={payment.paymentReference}
            resumeHref={megapayResumeHref}
            amount={payment.amount}
          />
        )}
    </div>
  );
}
