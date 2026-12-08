'use client';

import { useState } from 'react';
import { Package } from 'lucide-react';
import type { PublicMediaRefDTO } from '@/lib/dto/allowlists';

export function ProductGallery({
  title,
  media,
}: {
  title: string;
  media: PublicMediaRefDTO[];
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const current = media[activeIndex] ?? media[0];

  return (
    <div className="overflow-hidden rounded-[18px] border border-sand bg-surface shadow-[0_6px_24px_-12px_rgba(26,18,14,0.12)]">
      <div className="aspect-[16/10] w-full bg-subtle">
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={current.url}
            alt={current.altText || title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-ink-faint">
            <Package className="h-14 w-14 stroke-[1.5]" />
          </div>
        )}
      </div>

      {media.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-t border-border bg-canvas p-3">
          {media.map((m, i) => {
            const active = i === activeIndex;
            return (
              <button
                key={m.mediaAssetId}
                type="button"
                onClick={() => setActiveIndex(i)}
                aria-label={`View image ${i + 1} of ${title}`}
                className={`h-16 w-20 shrink-0 cursor-pointer overflow-hidden rounded-[6px] border transition-all ${
                  active
                    ? 'border-brand-600 ring-2 ring-brand-600/30'
                    : 'border-border opacity-80 hover:border-obsidian hover:opacity-100'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={m.thumbnailUrl}
                  alt={m.altText || `${title} preview ${i + 1}`}
                  className="h-full w-full object-cover"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
