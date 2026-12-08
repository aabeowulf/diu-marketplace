import Link from 'next/link';
import { FolderTree, Store, Tag } from 'lucide-react';
import { ensurePgliteMigrated, getDb } from '@/lib/db';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function CategoriesPage() {
  await ensurePgliteMigrated();
  const db = getDb();
  const [shopCategories, productCategories, tags] = await Promise.all([
    db.shopCategory.findMany({
      where: { categoryStatus: 'ACTIVE' },
      orderBy: { sortOrder: 'asc' },
    }),
    db.productCategory.findMany({
      where: { categoryStatus: 'ACTIVE' },
      include: { attributeDefinitions: { where: { isActive: true } } },
      orderBy: { sortOrder: 'asc' },
    }),
    db.productTag.findMany({
      where: { tagStatus: 'ACTIVE' },
      orderBy: { nameEn: 'asc' },
    }),
  ]);

  return (
    <div className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-[18px] border border-sand bg-surface/65 p-6">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-espresso sm:text-4xl">
            Categories &amp;{' '}
            <span className="font-editorial-serif font-semibold italic text-earthy">
              Discovery Tags
            </span>
          </h1>
          <p className="mt-1.5 text-base text-graphite">
            Explore structured product categories, shop specialties, and campus discovery tags.
          </p>
        </div>
        <span className="rounded-[8px] border border-sand bg-subtle px-3 py-1 font-mono text-xs font-semibold tracking-wider text-earthy uppercase">
          Taxonomy // Archive Index
        </span>
      </div>

      <section>
        <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold text-ink">
          <FolderTree className="h-5 w-5 text-brand-700" />
          Product Categories
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {productCategories.map((c, idx) => (
            <Link
              key={c.id}
              href={`/discover?category=${encodeURIComponent(c.categoryKey)}`}
              className="group block"
            >
              <Card className="h-full border border-border transition-colors group-hover:border-obsidian">
                <CardHeader className="flex items-center justify-between bg-canvas">
                  <div>
                    <span className="font-mono text-xs font-semibold text-ink-faint">
                      CAT-{String(idx + 1).padStart(2, '0')}
                    </span>
                    <h3 className="text-base font-bold text-ink group-hover:text-brand-700">
                      {c.nameEn}
                    </h3>
                    {c.nameBn && (
                      <p className="text-xs text-ink-faint">{c.nameBn}</p>
                    )}
                  </div>
                  <Badge tone="brand">Browse</Badge>
                </CardHeader>
                <CardBody>
                  {c.attributeDefinitions.length === 0 ? (
                    <p className="text-xs text-ink-faint">
                      General campus listing details
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {c.attributeDefinitions.map((a) => (
                        <Badge key={a.id} tone="neutral">
                          {a.labelEn}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardBody>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold text-ink">
          <Store className="h-5 w-5 text-brand-700" />
          Student Shop Specialties
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {shopCategories.map((c, idx) => (
            <Link
              key={c.id}
              href={`/shops?category=${encodeURIComponent(c.categoryKey)}`}
              className="group rounded-[8px] border border-border bg-surface p-4 transition-colors hover:border-obsidian hover:bg-brand-50/40"
            >
              <span className="font-mono text-xs text-ink-faint">
                {String(idx + 1).padStart(2, '0')}
              </span>
              <p className="mt-1 text-sm font-bold text-ink group-hover:text-brand-700">
                {c.nameEn}
              </p>
              {c.nameBn && (
                <p className="mt-0.5 text-xs text-ink-faint">{c.nameBn}</p>
              )}
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-bold text-ink">
          <Tag className="h-5 w-5 text-brand-700" />
          Public Product Tags
        </h2>
        <div className="flex flex-wrap gap-2">
          {tags.map((t) => (
            <Link
              key={t.id}
              href={`/discover?tag=${encodeURIComponent(t.tagKey)}`}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-obsidian hover:bg-brand-50 hover:text-brand-700"
            >
              <Tag className="h-3 w-3 text-brand-600" />
              {t.nameEn}
              {t.nameBn && (
                <span className="text-ink-faint">({t.nameBn})</span>
              )}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
