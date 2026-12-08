'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Store } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { PublicCategoryDTO, ShopManagementDTO } from '@/lib/dto/allowlists';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { BannerNotice } from '@/components/ui/states';

export default function CreateShopPage() {
  const router = useRouter();
  const [categories, setCategories] = useState<PublicCategoryDTO[]>([]);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<PublicCategoryDTO[]>('/api/v1/categories/shops?limit=50')
      .then((res) => {
        setCategories(res.data);
        if (res.data[0]) setCategoryId(res.data[0].id);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load shop categories.');
      });
  }, []);

  function autoSlug(val: string) {
    setName(val);
    setSlug(
      val
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 50)
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ShopManagementDTO>('/api/v1/shops', {
        method: 'POST',
        body: {
          name,
          slug,
          categoryId,
          ...(description.trim() ? { description: description.trim() } : {}),
        },
      });
      router.push(`/dashboard/shops/${res.data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create shop.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <DashboardShell
      title="Create a Campus Shop"
      subtitle="Requires verified DIU student eligibility. One currently owned shop per student."
    >
      <Card>
        <CardHeader>
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            <Store className="h-5 w-5 text-brand-600" />
            New Shop Draft
          </h2>
        </CardHeader>
        <CardBody>
          <form onSubmit={handleSubmit} className="space-y-4">
            <BannerNotice tone="info" title="Publication Rules">
              Your shop starts as a private Draft. Add at least one public contact method to publish your storefront, and publish at least one listing to appear in public directories.
            </BannerNotice>

            <div>
              <Label htmlFor="shop-name">Shop Display Name</Label>
              <Input
                id="shop-name"
                required
                value={name}
                onChange={(e) => autoSlug(e.target.value)}
                placeholder="e.g. Ashulia Hardware Hub"
              />
            </div>

            <div>
              <Label htmlFor="shop-slug">Shop URL Slug</Label>
              <Input
                id="shop-slug"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                placeholder="ashulia-hardware-hub"
              />
              <p className="mt-1 text-xs text-ink-faint">Public URL: /shops/{slug || 'your-slug'}</p>
            </div>

            <div>
              <Label htmlFor="shop-cat">Primary Shop Category</Label>
              <Select
                id="shop-cat"
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameEn}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="shop-desc">Description</Label>
              <Textarea
                id="shop-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what your shop offers to DIU students..."
              />
            </div>

            {error && <p className="text-xs font-medium text-red-600">{error}</p>}
            <Button type="submit" disabled={loading}>
              {loading ? 'Creating Shop...' : 'Create Shop Draft'}
            </Button>
          </form>
        </CardBody>
      </Card>
    </DashboardShell>
  );
}
