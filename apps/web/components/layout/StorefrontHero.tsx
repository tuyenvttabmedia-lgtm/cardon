'use client';

import Image from 'next/image';
import type { FormEvent, ReactNode } from 'react';
import { useT } from '@/components/i18n/LocaleProvider';
import { isOptimizableImageSrc, optimizerImageSrc, resolveAssetUrl } from '@/lib/assets';
import { cn } from '@/lib/utils';

export type StorefrontHeroProps = {
  /** Background image URL (CMS or bundled default). */
  backgroundUrl?: string | null;
  badge?: string;
  /** Visual title. Use headingLevel="h1" on home; hubs keep SEO H1 in HubSeoJsonLd. */
  title: string;
  subtitle?: string;
  headingLevel?: 'h1' | 'p';
  /**
   * `home` — tall banner, soft bleed into category cards.
   * `hub` — same visual language, but clipped so the body never sits under the header/hero text.
   */
  variant?: 'home' | 'hub';
  /** Hide photo + spacer below `lg` (keep title/subtitle). Used on purchase hubs. */
  hideBackgroundOnMobile?: boolean;
  search?: {
    id: string;
    value: string;
    placeholder: string;
    label: string;
    onChange: (value: string) => void;
    onSubmit: (event: FormEvent) => void;
  };
  /** Chips / popular links under the search (or under subtitle when no search). */
  belowSearch?: ReactNode;
  className?: string;
  children?: ReactNode;
};

/**
 * Full-bleed hero shared by home and purchase hubs.
 * Same-origin /uploads heroes go through next/image so mobile gets a resized AVIF/WebP
 * instead of the full 2k CMS file (main LCP win).
 */
export function StorefrontHero({
  backgroundUrl,
  badge,
  title,
  subtitle,
  headingLevel = 'p',
  variant = 'home',
  hideBackgroundOnMobile = false,
  search,
  belowSearch,
  className,
  children,
}: StorefrontHeroProps) {
  const t = useT();
  const rawSrc = resolveAssetUrl(backgroundUrl);
  const optimizedSrc = optimizerImageSrc(backgroundUrl);
  const useOptimizer = Boolean(
    optimizedSrc && isOptimizableImageSrc(optimizedSrc) && !optimizedSrc.startsWith('/images/'),
  );
  // Bundled /images/* are already small — serve directly. CMS /uploads need the optimizer.
  const staticSrc = rawSrc;
  const badgeText = badge ?? t('home.badge');
  const TitleTag = headingLevel;
  const isHub = variant === 'hub';

  return (
    <section
      className={cn(
        'home-hero-banner relative',
        isHub && 'home-hero-banner--hub',
        hideBackgroundOnMobile && 'home-hero-banner--no-mobile-bg',
        className,
      )}
    >
      <div className="home-hero-spacer" aria-hidden />
      {staticSrc || optimizedSrc ? (
        <div className="home-hero-media" aria-hidden>
          {useOptimizer && optimizedSrc ? (
            <Image
              src={optimizedSrc}
              alt=""
              fill
              priority
              quality={65}
              sizes="(max-width: 768px) 100vw, (max-width: 1280px) 100vw, 1600px"
              className="object-cover object-top"
            />
          ) : staticSrc ? (
            // eslint-disable-next-line @next/next/no-img-element -- small bundled public assets
            <img
              src={staticSrc}
              alt=""
              width={2068}
              height={550}
              decoding="async"
              fetchPriority="high"
              className="h-full w-full object-cover object-top"
            />
          ) : null}
        </div>
      ) : null}
      <div className="site-container relative z-10 pb-2">
        <div className="relative max-w-xl lg:max-w-[30rem]">
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-x-3 -inset-y-2 -z-10 rounded-[28px] bg-[linear-gradient(90deg,rgba(255,255,255,0.82)_0%,rgba(255,255,255,0.66)_70%,rgba(255,255,255,0)_100%)]"
          />
          {badgeText ? (
            <p className="inline-flex w-fit rounded-full bg-white px-3 py-1 text-xs font-semibold text-cardon-blue shadow-sm">
              {badgeText}
            </p>
          ) : null}
          <TitleTag
            className={cn(
              'mt-3 max-w-xl text-[1.75rem] font-extrabold leading-[1.12] tracking-tight text-[#07142b] md:text-[2.15rem] xl:text-[2.35rem]',
              !badgeText && 'mt-0',
            )}
          >
            {title}
          </TitleTag>
          {subtitle ? (
            <p className="mt-3 max-w-lg text-[17px] font-medium leading-snug text-[#1c2a44]">
              {subtitle}
            </p>
          ) : null}
          {search ? (
            <form onSubmit={search.onSubmit} className="relative mt-4 max-w-lg">
              <label className="sr-only" htmlFor={search.id}>
                {search.label}
              </label>
              <input
                id={search.id}
                value={search.value}
                onChange={(event) => search.onChange(event.target.value)}
                placeholder={search.placeholder}
                className="h-14 w-full rounded-full border border-white bg-white pl-5 pr-16 text-base text-[#07142b] shadow-md outline-none ring-1 ring-black/5 placeholder:text-slate-500 focus-visible:ring-2 focus-visible:ring-cardon-blue"
              />
              <button
                type="submit"
                aria-label={t('nav.search')}
                className="absolute top-1.5 right-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-cardon-blue text-white hover:bg-cardon-navy focus-visible:ring-2 focus-visible:ring-cardon-blue"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden>
                  <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="2" />
                  <path d="M16 16.5 20 20.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            </form>
          ) : null}
          {belowSearch}
          {children}
        </div>
      </div>
    </section>
  );
}
