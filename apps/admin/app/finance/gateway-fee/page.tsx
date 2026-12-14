'use client';

import { Suspense, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FinanceEsimPaypalPanel } from '@/components/finance/FinanceEsimPaypalPanel';
import { FinanceGatewayFeePanel } from '@/components/finance/FinanceVatPanels';
import { TabStrip } from '@/components/ui/Navigation';

type GatewayFeeTab = 'megapay' | 'paypal';

function FinanceGatewayFeeTabs() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab: GatewayFeeTab = searchParams.get('tab') === 'paypal' ? 'paypal' : 'megapay';

  const selectTab = useCallback(
    (next: GatewayFeeTab) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === 'paypal') params.set('tab', 'paypal');
      else params.delete('tab');
      const qs = params.toString();
      router.replace(qs ? `/finance/gateway-fee?${qs}` : '/finance/gateway-fee', { scroll: false });
    },
    [router, searchParams],
  );

  return (
    <div className="space-y-4">
      <TabStrip
        ariaLabel="Phí cổng thanh toán"
        active={tab}
        onSelect={selectTab}
        items={[
          { id: 'megapay', label: 'MegaPay / SePay' },
          { id: 'paypal', label: 'PayPal fee' },
        ]}
      />
      {tab === 'paypal' ? <FinanceEsimPaypalPanel /> : <FinanceGatewayFeePanel />}
    </div>
  );
}

export default function FinanceGatewayFeePage() {
  return (
    <Suspense fallback={<div className="text-sm text-slate-500">Đang tải…</div>}>
      <FinanceGatewayFeeTabs />
    </Suspense>
  );
}
