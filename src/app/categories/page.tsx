import Link from 'next/link';
import { FolderTree, Tag } from 'lucide-react';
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
      <div>
        <h1 className="text-2xl font-bold text-ink">Categories & Controlled Tags</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Shop categories and product categories follow separate controlled taxonomies (D-16 T19–T24).
        </p>
      </div>

      <section>
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-ink">
          <FolderTree className="h-5 w-5 text-brand-600" />
          Product Categories & Typed Attributes
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {productCategories.map((c) => (
            <Link key={c.id} href={`/discover?category=${encodeURIComponent(c.categoryKey)}`}>
              <Card className="h-full transition-colors hover:border-brand-300">
                <CardHeader className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink">{c.nameEn}</h3>
                    {c.nameBn && <p className="text-xs text-ink-faint">{c.nameBn}</p>}
                  </div>
                  <Badge tone="brand">{c.categoryKey}</Badge>
                </CardHeader>
                <CardBody>
                  {c.attributeDefinitions.length === 0 ? (
                    <p className="text-xs text-ink-faint">Standard listing attributes</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {c.attributeDefinitions.map((a) => (
                        <Badge key={a.id} tone="neutral">
                          {a.labelEn} ({a.valueType})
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
        <h2 className="mb-4 text-lg font-bold text-ink">Shop Categories</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {shopCategories.map((c) => (
            <Link
              key={c.id}
              href={`/shops?category=${encodeURIComponent(c.categoryKey)}`}
              className="rounded-xl border border-border bg-white p-4 text-center hover:border-brand-300"
            >
              <p className="text-sm font-semibold text-ink">{c.nameEn}</p>
              {c.nameBn && <p className="mt-0.5 text-xs text-ink-faint">{c.nameBn}</p>}
            </Link>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-ink">
          <Tag className="h-5 w-5 text-brand-600" />
          Public Product Tags
        </h2>
        <div className="flex flex-wrap gap-2">
          {tags.map((t) => (
            <Link
              key={t.id}
              href={`/discover?tag=${encodeURIComponent(t.tagKey)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-sm font-medium text-ink hover:border-brand-300 hover:bg-brand-50"
            >
              <Tag className="h-3.5 w-3.5 text-brand-600" />
              {t.nameEn}
              {t.nameBn && <span className="text-xs text-ink-faint">({t.nameBn})</span>}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
