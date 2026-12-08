'use client';

import { useState } from 'react';
import { useT } from '@/components/i18n/LocaleProvider';
import { cn } from '@/lib/utils';

/**
 * Clamp long provider copy (esp. Global / Asia / Europe country lists) so the
 * detail hero right column stays compact. Single-country blurbs stay fully open.
 */
export function ExpandableText({
  text,
  className,
  /** Soft threshold — below this, never show the toggle. */
  threshold = 180,
  collapsedLines = 4,
}: {
  text: string;
  className?: string;
  threshold?: number;
  collapsedLines?: number;
}) {
  const t = useT();
  const trimmed = text.trim();
  const [expanded, setExpanded] = useState(false);
  const needsToggle = trimmed.length > threshold || trimmed.split(',').length > 12;

  if (!trimmed) return null;

  return (
    <div className={cn('min-w-0', className)}>
      <p
        className="text-sm leading-relaxed text-cardon-gray"
        style={
          needsToggle && !expanded
            ? {
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical' as const,
                WebkitLineClamp: collapsedLines,
                overflow: 'hidden',
              }
            : undefined
        }
      >
        {trimmed}
      </p>
      {needsToggle ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-1.5 text-sm font-semibold text-cardon-blue hover:underline"
          aria-expanded={expanded}
        >
          {expanded ? t('common.collapse') : t('common.expand')}
        </button>
      ) : null}
    </div>
  );
}
