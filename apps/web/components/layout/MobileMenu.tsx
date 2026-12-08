'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { useBarePath, useLocale, useT } from '@/components/i18n/LocaleProvider';
import { CustomerProductLogo } from '@/components/product/CustomerProductLogo';
import { useProducts } from '@/hooks/useProducts';
import { ACCOUNT_PATHS } from '@/lib/account-routes';
import { isOptimizableImageSrc, optimizerImageSrc } from '@/lib/assets';
import { resolveMenuLabel } from '@/lib/i18n/theme-labels';
import { cn } from '@/lib/utils';
import type { Product } from '@/types/api';

interface MenuItem {
  label: string;
  href: string;
  labelEn?: string;
  navKey?: string;
}

type AccordionKind = 'game' | 'phone';

function menuKind(item: MenuItem): AccordionKind | null {
  const href = (item.href || '').toLowerCase();
  if (href.includes('/the-game') || item.navKey === 'nav.game') return 'game';
  if (href.includes('/the-dien-thoai') || item.navKey === 'nav.phone') return 'phone';
  return null;
}

function MenuIcon({ kind, href }: { kind: AccordionKind | 'default'; href: string }) {
  const path = href.toLowerCase();
  if (kind === 'game' || path.includes('/the-game')) return <IconGamepad />;
  if (kind === 'phone' || path.includes('/the-dien-thoai')) return <IconPhone />;
  if (path.includes('/esim')) return <IconGlobe />;
  if (path.includes('/nap-cuoc')) return <IconBolt />;
  if (path.includes('/nap-data')) return <IconSignal />;
  if (path.includes('/tin-tuc') || path.includes('huong-dan')) return <IconNews />;
  if (path.includes('tra-cuu') || path.includes('don')) return <IconSearch />;
  if (path.includes('lien-he') || path.includes('hotline') || path.startsWith('tel:')) return <IconHeadset />;
  if (path === '/' || path === '') return <IconHome />;
  return <IconLink />;
}

function iconWrap(children: ReactNode, tone: string) {
  return (
    <span
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full [&_svg]:h-[18px] [&_svg]:w-[18px]',
        tone,
      )}
    >
      {children}
    </span>
  );
}

export function MobileMenu({
  open,
  onClose,
  items,
  isAuthenticated,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  items: MenuItem[];
  isAuthenticated: boolean;
  onLogout: () => void;
}) {
  const pathname = useBarePath();
  const { locale } = useLocale();
  const t = useT();
  const { products } = useProducts();
  const [openKind, setOpenKind] = useState<AccordionKind | null>(null);

  const gameProducts = useMemo(
    () => products.filter((p) => p.homeService === 'GAME_CARD').slice(0, 12),
    [products],
  );
  const phoneProducts = useMemo(
    () => products.filter((p) => p.homeService === 'PHONE_CARD').slice(0, 12),
    [products],
  );

  if (!open) return null;

  function toggle(kind: AccordionKind) {
    setOpenKind((prev) => (prev === kind ? null : kind));
  }

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-[59] bg-black/40 lg:hidden"
        aria-label={t('nav.closeMenu')}
        onClick={onClose}
      />
      <div className="fixed inset-x-0 top-14 z-[60] px-2 lg:hidden">
        <div className="overflow-hidden rounded-2xl border border-cardon-border bg-white shadow-xl">
          <nav className="flex max-h-[min(70vh,32rem)] flex-col overflow-y-auto py-1">
            {items.flatMap((item) => {
              const kind = menuKind(item);
              const isBuyCards =
                item.navKey === 'nav.buyCards' ||
                (item.href || '').includes('#mua-the') ||
                /mua\s*th[eẻ]/i.test(item.label);

              if (isBuyCards && !kind) {
                return [
                  <AccordionRow
                    key={`${item.href}-game`}
                    kind="game"
                    label={t('nav.game')}
                    products={gameProducts}
                    openKind={openKind}
                    onToggle={toggle}
                    onClose={onClose}
                  />,
                  <AccordionRow
                    key={`${item.href}-phone`}
                    kind="phone"
                    label={t('nav.phone')}
                    products={phoneProducts}
                    openKind={openKind}
                    onToggle={toggle}
                    onClose={onClose}
                  />,
                ];
              }

              if (kind) {
                return [
                  <AccordionRow
                    key={`${item.href}-${item.label}`}
                    kind={kind}
                    label={resolveMenuLabel(locale, item)}
                    products={kind === 'game' ? gameProducts : phoneProducts}
                    openKind={openKind}
                    onToggle={toggle}
                    onClose={onClose}
                  />,
                ];
              }

              const isEsim =
                item.navKey === 'nav.esim' || (item.href || '').toLowerCase().includes('/esim');

              return [
                <Link
                  key={`${item.href}-${item.label}`}
                  href={item.href}
                  onClick={onClose}
                  className={cn(
                    'flex items-center gap-3 border-b border-gray-100 px-3 py-3 last:border-b-0',
                    isEsim
                      ? 'bg-gradient-to-r from-[#fff4ea] to-white hover:from-[#ffedd5]'
                      : 'hover:bg-cardon-light',
                  )}
                >
                  {iconWrap(
                    <MenuIcon kind="default" href={item.href} />,
                    isEsim ? 'bg-[#fff4ea] text-[#d97706] ring-1 ring-amber-200/80' : 'bg-slate-100 text-cardon-navy',
                  )}
                  <span
                    className={cn(
                      'min-w-0 flex-1 text-sm',
                      isEsim ? 'font-extrabold text-cardon-navy' : 'font-semibold text-cardon-navy',
                    )}
                  >
                    {resolveMenuLabel(locale, item)}
                  </span>
                  {isEsim ? (
                    <span className="shrink-0 rounded-full bg-[#d97706] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      Hot
                    </span>
                  ) : null}
                </Link>,
              ];
            })}
          </nav>
          <div className="border-t border-cardon-border p-3">
            {isAuthenticated ? (
              <div className="space-y-2">
                <Link
                  href={ACCOUNT_PATHS.profile}
                  onClick={onClose}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-cardon-blue py-3 text-sm font-semibold text-white"
                >
                  {t('account.center')}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLogout();
                  }}
                  className="block w-full rounded-xl border border-red-200 py-2.5 text-center text-sm font-semibold text-red-600 hover:bg-red-50"
                >
                  {t('nav.logout')}
                </button>
              </div>
            ) : (
              <Link
                href={`/login${pathname !== '/' ? `?redirect=${encodeURIComponent(pathname)}` : ''}`}
                onClick={onClose}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-cardon-blue py-3 text-sm font-semibold text-white"
              >
                <IconUser />
                {t('nav.login')}
              </Link>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function AccordionRow({
  kind,
  label,
  products,
  openKind,
  onToggle,
  onClose,
}: {
  kind: AccordionKind;
  label: string;
  products: Product[];
  openKind: AccordionKind | null;
  onToggle: (kind: AccordionKind) => void;
  onClose: () => void;
}) {
  const t = useT();
  const expanded = openKind === kind;
  const hubHref = kind === 'game' ? '/the-game' : '/the-dien-thoai';
  return (
    <div className="border-b border-gray-100 last:border-b-0">
      <button
        type="button"
        className={cn(
          'flex w-full items-center gap-3 px-3 py-3 text-left',
          expanded ? 'bg-slate-50' : 'bg-white',
        )}
        aria-expanded={expanded}
        onClick={() => onToggle(kind)}
      >
        {iconWrap(
          <MenuIcon kind={kind} href={hubHref} />,
          kind === 'game' ? 'bg-[#f0e8ff] text-[#7c3aed]' : 'bg-[#e8f5ef] text-cardon-blue',
        )}
        <span className="min-w-0 flex-1 text-sm font-bold text-cardon-navy">{label}</span>
        <span className="shrink-0 text-xs font-semibold text-cardon-gray">
          {products.length > 0 ? `${products.length} loại` : t('common.viewAll')}
        </span>
        <Chevron up={expanded} />
      </button>
      {expanded ? (
        <div className="grid grid-cols-2 gap-2 bg-slate-50/80 px-3 pb-3">
          {products.length === 0 ? (
            <Link
              href={hubHref}
              onClick={onClose}
              className="col-span-2 rounded-xl border border-dashed border-cardon-border bg-white px-3 py-3 text-center text-sm font-semibold text-cardon-blue"
            >
              {t('common.viewAll')} →
            </Link>
          ) : (
            products.map((product) => (
              <ProductSubLink key={product.id} product={product} href={hubHref} onClose={onClose} />
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

function ProductSubLink({
  product,
  href,
  onClose,
}: {
  product: Product;
  href: string;
  onClose: () => void;
}) {
  const logo = optimizerImageSrc(product.logoUrl) ?? product.logoUrl;
  return (
    <Link
      href={href}
      onClick={onClose}
      className="flex items-center gap-2 rounded-xl border border-cardon-border bg-white px-2.5 py-2 shadow-sm"
    >
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-50 [&_img]:max-h-7 [&_img]:max-w-7">
        {logo && isOptimizableImageSrc(logo) ? (
          <Image src={logo} alt="" width={28} height={28} className="h-7 w-7 object-contain" />
        ) : (
          <CustomerProductLogo name={product.name} slug={product.slug} logoUrl={product.logoUrl} />
        )}
      </span>
      <span className="min-w-0 truncate text-xs font-semibold text-cardon-navy">{product.name}</span>
    </Link>
  );
}

function Chevron({ up }: { up: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn('h-4 w-4 shrink-0 text-cardon-gray transition-transform', up ? 'rotate-180' : '')}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function IconHome() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="m3 10 9-7 9 7" />
      <path d="M5 10v10h14V10" />
    </svg>
  );
}
function IconGamepad() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M6 12h4M8 10v4M15 13h.01M18 11h.01" />
      <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258A4 4 0 0 0 17.32 5z" />
    </svg>
  );
}
function IconPhone() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <rect width="14" height="20" x="5" y="2" rx="2" />
      <path d="M12 18h.01" />
    </svg>
  );
}
function IconGlobe() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" />
    </svg>
  );
}
function IconBolt() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
    </svg>
  );
}
function IconSignal() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M2 20h.01M7 20v-4M12 20v-8M17 20V8M22 20V4" />
    </svg>
  );
}
function IconNews() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Z" />
      <path d="M18 14h-8M15 18h-5M10 6h8v4h-8V6Z" />
    </svg>
  );
}
function IconSearch() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  );
}
function IconHeadset() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M4 13a8 8 0 0 1 16 0" />
      <rect x="3" y="13" width="4" height="6" rx="1.5" />
      <rect x="17" y="13" width="4" height="6" rx="1.5" />
    </svg>
  );
}
function IconLink() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M10 13a5 5 0 0 0 7.07 0l1.41-1.41a5 5 0 0 0-7.07-7.07L10 5.93" />
      <path d="M14 11a5 5 0 0 0-7.07 0L5.52 12.4a5 5 0 0 0 7.07 7.07L14 18.07" />
    </svg>
  );
}
function IconUser() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-3.5 4-5 8-5s6.5 1.5 8 5" />
    </svg>
  );
}
