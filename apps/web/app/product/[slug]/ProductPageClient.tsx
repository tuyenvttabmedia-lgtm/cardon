'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CatalogDenomCard } from '@/components/catalog/CatalogSelectCard';
import { CatalogSelectorGrid } from '@/components/catalog/CatalogSelectorGrid';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { findProductBySlug, getActiveVariants, useProducts } from '@/hooks/useProducts';
import { useRetailMarket } from '@/hooks/useRetailMarket';
import { VnOnlyMarketNotice } from '@/components/market/VnOnlyMarketNotice';
import { useLocale, useMoney, useT } from '@/components/i18n/LocaleProvider';
import { customerFacingError } from '@/lib/i18n/customer-error';
import { denomSellPriceLabelForList } from '@/lib/denom-list-price';
import type { Product } from '@/types/api';

export default function ProductPageClient({
  slug,
  initialProduct = null,
}: {
  slug: string;
  /** Server-fetched product so H1/description exist in SSR HTML for crawlers. */
  initialProduct?: Product | null;
}) {
  const t = useT();
  const { locale } = useLocale();
  const money = useMoney();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { products, loading, error } = useProducts();
  const vnOnlyBlocked = useRetailMarket() === 'INTL';
  const fromCatalog = findProductBySlug(products, slug);
  const product = fromCatalog ?? initialProduct ?? null;
  const variants = product ? getActiveVariants(product) : [];

  const initialVariantId = searchParams.get('variant') ?? variants[0]?.id ?? '';
  const [variantId, setVariantId] = useState(initialVariantId);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!variantId && variants[0]?.id) {
      setVariantId(variants[0].id);
    }
  }, [variantId, variants]);

  const selectedVariant = useMemo(
    () => variants.find((v) => v.id === variantId) ?? variants[0],
    [variants, variantId],
  );

  const lineTotal = selectedVariant
    ? parseFloat(selectedVariant.sellPrice) * quantity
    : 0;

  if (loading && !product) return <p>{t('product.loading')}</p>;
  if (error && !product) return <p className="text-red-600">{customerFacingError(locale, new Error(error))}</p>;
  if (!product) return <p>{t('product.missing')}</p>;

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="rounded-3xl border border-gray-200 bg-white p-8">
        <p className="text-sm text-brand-600">{product.category?.name ?? t('product.category')}</p>
        <h1 className="mt-2 text-3xl font-bold">{product.name}</h1>
        {product.description && (
          <p className="mt-4 text-gray-600">{product.description}</p>
        )}
      </div>

      <div className="rounded-3xl border border-gray-200 bg-white p-8">
        <h2 className="text-lg font-semibold">{t('product.denom')}</h2>
        <CatalogSelectorGrid className="mt-4">
          {variants.map((variant) => (
            <CatalogDenomCard
              key={variant.id}
              faceValueLabel={variant.name}
              sellPriceLabel={denomSellPriceLabelForList(
                parseFloat(variant.faceValue),
                parseFloat(variant.sellPrice),
                money,
              )}
              selected={selectedVariant?.id === variant.id}
              onClick={() => setVariantId(variant.id)}
            />
          ))}
        </CatalogSelectorGrid>

        <label className="mt-6 block text-sm font-medium text-gray-700">
          {t('product.qty')}
          <Input
            className="mt-1"
            type="number"
            min={1}
            max={10}
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>

        <div className="mt-6 flex items-center justify-between border-t border-gray-100 pt-4">
          <span className="text-gray-600">{t('product.subtotal')}</span>
          <span className="text-2xl font-bold text-brand-600">{money(lineTotal)}</span>
        </div>

        {vnOnlyBlocked ? (
          <div className="mt-6">
            <VnOnlyMarketNotice />
          </div>
        ) : null}

        <Button
          className="mt-6 w-full"
          size="lg"
          disabled={!selectedVariant || vnOnlyBlocked}
          onClick={() => {
            if (!selectedVariant || vnOnlyBlocked) return;
            const params = new URLSearchParams({
              variantId: selectedVariant.id,
              quantity: String(quantity),
              slug: product.slug,
            });
            router.push(`/checkout?${params}`);
          }}
        >
          {t('product.buy')}
        </Button>
      </div>
    </div>
  );
}
