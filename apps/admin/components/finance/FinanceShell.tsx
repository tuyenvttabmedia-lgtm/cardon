'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { RequirePermission } from '@/components/layout/AdminShell';
import { Button, Input, Label } from '@/components/ui/Form';
import { SectionNav } from '@/components/ui/Navigation';
import { vi } from '@/lib/i18n/vi';
import {
  FinanceDateProvider,
  financeDefaultPresetForPath,
  isFinanceTodayDefaultPath,
  isFinanceYesterdayDefaultPath,
  useFinanceDates,
  type FinanceQuickPreset,
} from './FinanceDateContext';

const SECTIONS = [
  { href: '/finance/supplier', label: 'Đối soát eSale' },
  { href: '/finance/airalo', label: 'Đối soát Airalo' },
  { href: '/finance/retail', label: 'HĐ bán lẻ' },
  { href: '/finance/esim', label: 'Doanh thu eSIM' },
  { href: '/finance/gateway-fee', label: 'Phí cổng TT' },
  { href: '/finance/einvoice', label: 'HĐ điện tử MISA' },
  { href: '/finance/summary', label: 'Tổng hợp tháng' },
];

const DATE_PRESETS: Array<[FinanceQuickPreset, string]> = [
  ['today', vi.finance.filterToday],
  ['yesterday', vi.finance.filterYesterday],
  ['7d', vi.finance.filter7d],
  ['month', vi.finance.filterThisMonth],
  ['lastMonth', vi.finance.filterLastMonth],
];

function financeSubtitle(pathname: string): string {
  if (pathname === '/finance/airalo' || pathname.startsWith('/finance/airalo/')) {
    return 'Đầu vào NCC Airalo — giá vốn snapshot theo đơn eSIM hoàn tất. USD/VND tách, không FX trên báo cáo này.';
  }
  if (pathname === '/finance/esim' || pathname.startsWith('/finance/esim/')) {
    return 'Doanh thu eSIM theo cổng (SePay / PayPal SUCCESS). VND/USD tách. Không trộn VAT thẻ game.';
  }
  if (pathname === '/finance/gateway-fee' || pathname.startsWith('/finance/gateway-fee/')) {
    return 'Phí cổng thanh toán — MegaPay/SePay (HĐ phí) và đối soát PayPal fee CSV.';
  }
  if (pathname === '/finance/einvoice' || pathname.startsWith('/finance/einvoice/')) {
    return 'Hóa đơn điện tử MISA tự xuất cho đơn bán lẻ đã giao (thẻ, nạp, data, eSIM VND). Không gồm đại lý / đơn yêu cầu HĐ công ty.';
  }
  if (pathname === '/finance/retail' || pathname.startsWith('/finance/retail/')) {
    return 'Hóa đơn GTGT đầu ra bán lẻ — tab Thẻ (eSale) và tab eSIM. Không gồm đại lý.';
  }
  return 'Hóa đơn GTGT theo ngày — đối soát NCC · bán lẻ · phí cổng · tổng hợp. Không gồm đại lý.';
}

function FinanceDateBar() {
  const { dateFrom, dateTo, preset, applyPreset, setDateFrom, setDateTo } = useFinanceDates();

  return (
    <div className="flex flex-wrap items-end gap-2">
      {DATE_PRESETS.map(([key, label]) => (
        <Button
          key={key}
          size="sm"
          variant={preset === key ? 'primary' : 'secondary'}
          onClick={() => applyPreset(key)}
        >
          {label}
        </Button>
      ))}
      <div className="flex flex-wrap gap-2 md:ml-auto">
        <div>
          <Label className="text-xs">{vi.finance.dateFrom}</Label>
          <Input
            type="date"
            className="mt-1"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
        </div>
        <div>
          <Label className="text-xs">{vi.finance.dateTo}</Label>
          <Input
            type="date"
            className="mt-1"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}

/** Khi vào tab đối soát / HĐ đầu ra / hóa đơn MISA từ tab khác → reset về mốc mặc định của tab. */
function FinanceTabDateDefaultSync({ pathname }: { pathname: string }) {
  const { applyPreset } = useFinanceDates();
  const wantsYesterday = isFinanceYesterdayDefaultPath(pathname);
  const wantsToday = isFinanceTodayDefaultPath(pathname);
  const wasYesterdayTab = useRef(wantsYesterday);
  const wasTodayTab = useRef(wantsToday);

  useEffect(() => {
    if (wantsYesterday && !wasYesterdayTab.current) {
      applyPreset('yesterday');
    }
    if (wantsToday && !wasTodayTab.current) {
      applyPreset('today');
    }
    wasYesterdayTab.current = wantsYesterday;
    wasTodayTab.current = wantsToday;
  }, [wantsYesterday, wantsToday, applyPreset]);

  return null;
}

function FinanceNav() {
  const pathname = usePathname();
  return (
    <SectionNav
      ariaLabel="Tài chính"
      items={SECTIONS.map((s) => ({
        href: s.href,
        label: s.label,
        active: pathname === s.href || pathname.startsWith(`${s.href}/`),
      }))}
    />
  );
}

function FinanceShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="space-y-4">
      <FinanceTabDateDefaultSync pathname={pathname} />
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{vi.finance.title}</h1>
        <p className="mt-1 text-sm text-slate-500">{financeSubtitle(pathname)}</p>
      </div>
      <FinanceNav />
      <FinanceDateBar />
      {children}
    </div>
  );
}

export function FinanceShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const initialPreset = financeDefaultPresetForPath(pathname);

  return (
    <RequirePermission permission="finance.view">
      <FinanceDateProvider initialPreset={initialPreset}>
        <FinanceShellInner>{children}</FinanceShellInner>
      </FinanceDateProvider>
    </RequirePermission>
  );
}
