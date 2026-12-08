'use client';

import { useEffect, useState } from 'react';
import { getSiteConfig, type PublicSiteConfig } from '@/lib/cms-api';

export function useSiteConfig() {
  const [config, setConfig] = useState<PublicSiteConfig | null>(null);

  useEffect(() => {
    void getSiteConfig().then(setConfig).catch(() => undefined);
  }, []);

  return config;
}

export function isDataServiceVisible(config: PublicSiteConfig | null | undefined): boolean {
  return config?.data?.ready === true;
}

export function isTopupServiceVisible(config: PublicSiteConfig | null | undefined): boolean {
  return config?.topup?.ready === true;
}

/** Company MST e-invoice form on checkout — follows admin MISA auto-issue switch. */
export function isCompanyInvoiceVisible(config: PublicSiteConfig | null | undefined): boolean {
  return config?.einvoice?.companyInvoiceReady === true || config?.einvoice?.enabled === true;
}

/** True when href points at the customer topup purchase surface (not news/articles). */
export function isTopupPurchaseHref(href: string | null | undefined): boolean {
  if (!href) return false;
  const path = href.split('?')[0]?.split('#')[0]?.toLowerCase() ?? '';
  return path === '/nap-cuoc' || path.startsWith('/nap-cuoc/');
}

export function filterHeaderMenuBySiteConfig<
  T extends { href: string },
>(items: T[], config: PublicSiteConfig | null | undefined): T[] {
  return items.filter((item) => {
    if (item.href === '/nap-data' || item.href.startsWith('/nap-data/')) {
      return isDataServiceVisible(config);
    }
    if (isTopupPurchaseHref(item.href)) {
      return isTopupServiceVisible(config);
    }
    return true;
  });
}

export function filterMobileNavBySiteConfig<
  T extends { url: string },
>(items: T[], config: PublicSiteConfig | null | undefined): T[] {
  return items.filter((item) => {
    if (item.url === '/nap-data' || item.url.startsWith('/nap-data/')) {
      return isDataServiceVisible(config);
    }
    if (isTopupPurchaseHref(item.url)) {
      return isTopupServiceVisible(config);
    }
    return true;
  });
}
