import type { ReactNode } from 'react';
import Link from 'next/link';
import { storefrontType } from '@/lib/storefront-type';
import { cn } from '@/lib/utils';

/** Homepage-matching section title row for catalog hubs. */
export function StorefrontSectionHeading({
  title,
  href,
  action,
  icon,
  as: Tag = 'h2',
  className,
  lead,
}: {
  title: ReactNode;
  href?: string;
  action?: string;
  icon?: ReactNode;
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
  lead?: ReactNode;
}) {
  return (
    <div className={cn('mb-0', className)}>
      <div className="flex items-center justify-between gap-3">
        <Tag className={cn(storefrontType.sectionTitle, 'flex min-w-0 items-center gap-2.5')}>
          {icon ? <span className="inline-flex shrink-0 text-cardon-blue">{icon}</span> : null}
          {title}
        </Tag>
        {href && action ? (
          <Link href={href} className={storefrontType.sectionAction}>
            {action} →
          </Link>
        ) : null}
      </div>
      {lead ? <p className={storefrontType.sectionLead}>{lead}</p> : null}
    </div>
  );
}
