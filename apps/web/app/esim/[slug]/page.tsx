import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense } from 'react';
import { EsimDetailClient, EsimDetailSkeleton, EsimLoadError } from '@/components/esim/EsimDetailClient';
import { EsimOfferJsonLd } from '@/components/seo/EsimOfferJsonLd';
import { countryPlansHref } from '@/lib/esim-browse';
import {
  esimOfferCountryPath,
  esimOfferPath,
  esimOfferSeoDescription,
  esimOfferSeoTitle,
} from '@/lib/esim-seo';
import { getEsimOfferPage } from '@/lib/esim-offers';
import { readRequestLocale } from '@/lib/i18n/request-locale';

export const revalidate = 90;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const locale = await readRequestLocale();
  const result = await getEsimOfferPage(slug, locale);
  const { localizedMetadata } = await import('@/lib/seo');
  if (!result.ok) {
    return localizedMetadata({
      title: locale === 'en' ? 'Travel eSIM' : 'eSIM du lịch',
      path: `/esim/${slug}`,
      enTitle: 'Travel eSIM',
      robots: result.notFound ? 'noindex,follow' : undefined,
    });
  }
  const { offer } = result;
  return localizedMetadata({
    title: esimOfferSeoTitle(offer, 'vi'),
    description: esimOfferSeoDescription(offer, 'vi'),
    enTitle: esimOfferSeoTitle(offer, 'en'),
    enDescription: esimOfferSeoDescription(offer, 'en'),
    path: esimOfferPath(offer),
    ogImage: offer.countryImageUrl || offer.photo || undefined,
  });
}

async function EsimDetailLoader({ slug }: { slug: string }) {
  const locale = await readRequestLocale();
  const result = await getEsimOfferPage(slug, locale);
  if (!result.ok) {
    if (result.notFound) notFound();
    return <EsimLoadError message={result.error} />;
  }
  const { offer, siblings, salesOpen } = result;
  const plansHref = countryPlansHref(offer.countryIso);
  return (
    <>
      <EsimOfferJsonLd offer={offer} locale={locale} />
      <EsimDetailClient
        offer={offer}
        offers={siblings}
        plansHref={plansHref || esimOfferCountryPath(offer)}
        salesOpen={salesOpen}
      />
    </>
  );
}

export default async function EsimDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // Resolve legacy Airalo slugs outside Suspense so 301 is not swallowed by streaming.
  const locale = await readRequestLocale();
  const result = await getEsimOfferPage(slug, locale);
  if (result.ok && result.offer.legacyId && result.offer.legacyId !== result.offer.id) {
    const viaLegacy = slug.toLowerCase() === result.offer.legacyId.toLowerCase();
    if (viaLegacy) {
      permanentRedirect(esimOfferPath(result.offer));
    }
  }

  return (
    <div className="site-container py-6 md:py-8">
      <Suspense fallback={<EsimDetailSkeleton />}>
        <EsimDetailLoader slug={slug} />
      </Suspense>
    </div>
  );
}
