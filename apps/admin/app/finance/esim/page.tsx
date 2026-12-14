'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FinanceEsimRevenuePanel } from '@/components/finance/FinanceEsimRevenuePanel';

/** Legacy ?tab=paypal → Phí cổng TT. */
function FinanceEsimRevenuePageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (searchParams.get('tab') === 'paypal') {
      router.replace('/finance/gateway-fee?tab=paypal');
    }
  }, [router, searchParams]);

  if (searchParams.get('tab') === 'paypal') {
    return <div className="text-sm text-slate-500">Đang chuyển sang Phí cổng TT…</div>;
  }

  return <FinanceEsimRevenuePanel />;
}

export default function FinanceEsimPage() {
  return (
    <Suspense fallback={<div className="text-sm text-slate-500">Đang tải…</div>}>
      <FinanceEsimRevenuePageInner />
    </Suspense>
  );
}
