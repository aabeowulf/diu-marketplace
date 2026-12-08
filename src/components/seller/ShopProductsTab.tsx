'use client';

import { useState } from 'react';
import { CheckCircle2, ImagePlus, Send, Upload, XCircle } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type {
  MediaAssetDTO,
  ProductManagementDTO,
  ProductRevisionDTO,
  PublicCategoryDTO,
} from '@/lib/dto/allowlists';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label, Select, Textarea } from '@/components/ui/input';

export function ShopProductsTab({
  shopId,
  myRole,
  products,
  categories,
  onReload,
}: {
  shopId: string;
  myRole: string;
  products: ProductManagementDTO[];
  categories: PublicCategoryDTO[];
  onReload: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [priceMode, setPriceMode] = useState<'FIXED_PRICE' | 'PRICE_ON_REQUEST'>('FIXED_PRICE');
  const [price, setPrice] = useState('');
  const [variantName, setVariantName] = useState('');
  const [uploadedMediaIds, setUploadedMediaIds] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);

  const [selectedProdId, setSelectedProdId] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<ProductRevisionDTO[]>([]);
  const [revTitle, setRevTitle] = useState('');
  const [revPrice, setRevPrice] = useState('');
  const [revReason, setRevReason] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const canPublish = myRole === 'OWNER' || myRole === 'MANAGER';

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const intentRes = await apiRequest<{
        mediaId: string;
        uploadUrl: string;
        uploadToken: string;
      }>('/api/v1/media/upload-intents', {
        method: 'POST',
        body: {
          shopId,
          fileName: file.name,
          contentType: file.type || 'image/png',
          sizeBytes: file.size,
        },
      });

      const putRes = await fetch(intentRes.data.uploadUrl, {
        method: 'PUT',
        headers: { 'x-upload-token': intentRes.data.uploadToken },
        body: file,
      });
      if (!putRes.ok) throw new Error('Quarantine upload failed.');

      const compRes = await apiRequest<MediaAssetDTO>(
        `/api/v1/media/${intentRes.data.mediaId}/complete`,
        {
          method: 'POST',
          body: { uploadToken: intentRes.data.uploadToken },
        }
      );

      setUploadedMediaIds((prev) => [...prev, compRes.data.id]);
      setStatusMsg(`Media scanned (${compRes.data.scanResult}) and approved (${compRes.data.assetStatus}).`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Media upload failed safety checks.');
    } finally {
      setUploading(false);
    }
  }

  async function createProduct(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/manage/products`, {
        method: 'POST',
        body: {
          title,
          shortDescription: shortDescription || title,
          description: description || undefined,
          categoryId: categoryId || categories[0]?.id,
          priceMode,
          ...(priceMode === 'FIXED_PRICE' ? { price } : {}),
          currency: 'BDT',
          ...(variantName.trim()
            ? { variants: [{ name: variantName.trim(), options: { Option: variantName.trim() } }] }
            : {}),
          ...(uploadedMediaIds.length ? { mediaAssetIds: uploadedMediaIds } : {}),
        },
      });
      setTitle('');
      setShortDescription('');
      setDescription('');
      setPrice('');
      setVariantName('');
      setUploadedMediaIds([]);
      setStatusMsg('Product draft created.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not create product.');
    }
  }

  async function togglePublish(p: ProductManagementDTO) {
    setErrMsg(null);
    try {
      const action = p.productStatus === 'PUBLISHED' ? 'unpublish' : 'publish';
      await apiRequest(`/api/v1/shops/${shopId}/products/${p.id}/${action}`, {
        method: 'POST',
        ifMatch: `"v${p.rowVersion}"`,
        body: action === 'publish' ? { confirm: true } : { reason: 'Seller unpublished' },
      });
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  async function loadRevisions(p: ProductManagementDTO) {
    setSelectedProdId(p.id);
    setRevTitle(p.title);
    setRevPrice(p.price ?? '');
    setErrMsg(null);
    try {
      const res = await apiRequest<ProductRevisionDTO[]>(
        `/api/v1/shops/${shopId}/products/${p.id}/revisions`
      );
      setRevisions(res.data);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to load revisions.');
    }
  }

  async function submitRevision(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProdId) return;
    const target = products.find((x) => x.id === selectedProdId);
    if (!target) return;
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/products/${target.id}/revisions`, {
        method: 'POST',
        body: {
          basePublishedVersion: target.publishedVersion,
          proposedSnapshot: {
            schemaVersion: 1,
            title: revTitle,
            ...(revPrice.trim() ? { priceMode: 'FIXED_PRICE', price: revPrice.trim(), currency: 'BDT' } : {}),
          },
        },
      });
      setStatusMsg('Revision proposal submitted for Owner/Manager approval.');
      await loadRevisions(target);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to submit revision.');
    }
  }

  async function decideRevision(revId: string, approve: boolean) {
    if (!selectedProdId) return;
    const target = products.find((x) => x.id === selectedProdId);
    if (!target) return;
    setErrMsg(null);
    try {
      await apiRequest(
        `/api/v1/shops/${shopId}/products/${target.id}/revisions/${revId}/${approve ? 'approve' : 'reject'}`,
        {
          method: 'POST',
          ifMatch: `"v${target.rowVersion}"`,
          body: { decisionReason: revReason.trim() || (approve ? 'Approved by reviewer' : 'Rejected by reviewer') },
        }
      );
      setRevReason('');
      await onReload();
      const res = await apiRequest<ProductRevisionDTO[]>(
        `/api/v1/shops/${shopId}/products/${target.id}/revisions`
      );
      setRevisions(res.data);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Decision failed.');
    }
  }

  return (
    <div className="space-y-6">
      {statusMsg && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{statusMsg}</p>}
      {errMsg && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{errMsg}</p>}

      <Card>
        <CardHeader>
          <h2 className="font-display text-base font-bold text-ink">Create Product Draft</h2>
        </CardHeader>
        <CardBody>
          <form onSubmit={createProduct} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pr-title">Product Title</Label>
              <Input id="pr-title" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Logitech MX Master 3S" />
            </div>
            <div>
              <Label htmlFor="pr-cat">Product Category</Label>
              <Select id="pr-cat" value={categoryId || categories[0]?.id || ''} onChange={(e) => setCategoryId(e.target.value)}>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor="pr-mode">Pricing Mode</Label>
              <Select id="pr-mode" value={priceMode} onChange={(e) => setPriceMode(e.target.value as 'FIXED_PRICE' | 'PRICE_ON_REQUEST')}>
                <option value="FIXED_PRICE">Fixed Price (BDT)</option>
                <option value="PRICE_ON_REQUEST">Price on Request</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="pr-price">Price (BDT)</Label>
              <Input id="pr-price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="1500.00" disabled={priceMode === 'PRICE_ON_REQUEST'} required={priceMode === 'FIXED_PRICE'} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="pr-short">Short Summary</Label>
              <Input id="pr-short" value={shortDescription} onChange={(e) => setShortDescription(e.target.value)} placeholder="1-line listing summary" />
            </div>
            <div>
              <Label htmlFor="pr-variant">Optional Variant Label (Price/Option Only)</Label>
              <Input id="pr-variant" value={variantName} onChange={(e) => setVariantName(e.target.value)} placeholder="e.g. Matte Black" />
            </div>
            <div>
              <Label htmlFor="pr-media">Upload Image (Quarantine -&gt; Malware Scan -&gt; Ready)</Label>
              <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border bg-canvas px-3 text-xs font-medium text-ink-muted hover:border-brand-400">
                <Upload className="h-4 w-4 text-brand-600" />
                {uploading ? 'Scanning & Processing...' : `Choose PNG/JPEG/WebP (${uploadedMediaIds.length} ready)`}
                <input id="pr-media" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleFileUpload} disabled={uploading} />
              </label>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="pr-desc">Full Description</Label>
              <Textarea id="pr-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={uploading}>Create Draft</Button>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader><h2 className="text-base font-bold text-ink">Shop Catalogue ({products.length})</h2></CardHeader>
        <CardBody className="space-y-3">
          {products.map((p) => (
            <div key={p.id} className="rounded-[8px] border border-border bg-canvas p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {p.media[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.media[0].thumbnailUrl} alt={p.title} className="h-12 w-12 rounded-lg border border-border object-cover" />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-white text-ink-faint">
                      <ImagePlus className="h-5 w-5" />
                    </div>
                  )}
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-ink">{p.title}</h3>
                      <Badge tone={p.productStatus === 'PUBLISHED' ? 'success' : 'warning'}>{p.productStatus}</Badge>
                      <span className="text-xs text-ink-faint">v{p.publishedVersion}</span>
                    </div>
                    <p className="text-xs text-ink-muted">
                      {p.priceMode === 'FIXED_PRICE' ? `৳ ${p.price}` : 'Price on Request'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => loadRevisions(p)}>
                    Revisions
                  </Button>
                  {canPublish && (
                    <Button size="sm" onClick={() => togglePublish(p)}>
                      {p.productStatus === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
                    </Button>
                  )}
                </div>
              </div>

              {selectedProdId === p.id && (
                <div className="mt-4 space-y-4 border-t border-border pt-4">
                  <form onSubmit={submitRevision} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Input value={revTitle} onChange={(e) => setRevTitle(e.target.value)} placeholder="Proposed title" required />
                    <Input value={revPrice} onChange={(e) => setRevPrice(e.target.value)} placeholder="Proposed price (e.g. 4200.00)" />
                    <Button type="submit" size="sm" variant="soft">
                      <Send className="h-3.5 w-3.5" />
                      Propose Revision
                    </Button>
                  </form>

                  <div className="space-y-2">
                    {revisions.map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-white p-3 text-xs">
                        <div>
                          <Badge tone={r.revisionStatus === 'APPROVED' ? 'success' : r.revisionStatus === 'PENDING' ? 'warning' : 'danger'}>
                            {r.revisionStatus}
                          </Badge>{' '}
                          <span className="font-semibold text-ink">
                            {String((r.proposedSnapshot as { title?: string }).title ?? 'Proposed update')}
                          </span>
                          <span className="ml-2 text-ink-faint">(base v{r.basePublishedVersion})</span>
                        </div>
                        {canPublish && r.revisionStatus === 'PENDING' && (
                          <div className="flex items-center gap-2">
                            <Input
                              value={revReason}
                              onChange={(e) => setRevReason(e.target.value)}
                              placeholder="Decision reason"
                              className="h-8 w-40 text-xs"
                            />
                            <Button size="sm" onClick={() => decideRevision(r.id, true)}>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </Button>
                            <Button size="sm" variant="danger" onClick={() => decideRevision(r.id, false)}>
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
