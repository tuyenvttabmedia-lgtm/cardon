import type { Metadata } from 'next';
import { Suspense } from 'react';
import { buildMetadata } from '@/lib/seo';
import AgentRegisterPageClient from './AgentRegisterPageClient';

export const metadata: Metadata = buildMetadata({
  title: 'Đăng ký đại lý',
  description: 'Đăng ký tài khoản đối tác B2B CardOn — API thẻ game, thẻ điện thoại, nạp cước.',
  path: '/dang-ky-dai-ly',
});

export default function AgentRegisterPage() {
  return (
    <Suspense fallback={<p className="site-container py-10 text-cardon-gray">Đang tải...</p>}>
      <AgentRegisterPageClient />
    </Suspense>
  );
}
