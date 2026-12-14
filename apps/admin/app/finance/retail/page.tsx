'use client';

import { Suspense, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  FinanceEsimRetailOutputPanel,
  FinanceRetailCardsPanel,
} from '@/components/finance/FinanceVatPanels';
import { TabStrip } from '@/components/ui/Navigation';

type RetailLane = 'cards' | 'esim';

function FinanceRetailTabs() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lane: RetailLane = searchParams.get('tab') === 'esim' ? 'esim' : 'cards';

  const selectLane = useCallback(
    (next: RetailLane) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === 'esim') params.set('tab', 'esim');
      else params.delete('tab');
      const qs = params.toString();
      router.replace(qs ? `/finance/retail?${qs}` : '/finance/retail', { scroll: false });
    },
    [router, searchParams],
  );

  return (
    <div className="space-y-4">
      <TabStrip
        ariaLabel="Loại HĐ bán lẻ"
        active={lane}
        onSelect={selectLane}
        items={[
          { id: 'cards', label: 'Thẻ / nạp' },
          { id: 'esim', label: 'eSIM' },
        ]}
      />
      {lane === 'esim' ? <FinanceEsimRetailOutputPanel /> : <FinanceRetailCardsPanel />}
    </div>
  );
}

export default function FinanceRetailPage() {
  return (
    <Suspense fallback={<div className="text-sm text-slate-500">Đang tải…</div>}>
      <FinanceRetailTabs />
    </Suspense>
  );
}
