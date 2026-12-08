'use client';

import { useState } from 'react';
import { apiRequest } from '@/lib/api-client';
import type { PublicCategoryDTO, ShopManagementDTO } from '@/lib/dto/allowlists';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label, Select, Textarea } from '@/components/ui/input';

export function ShopProfileTab({
  shop,
  etag,
  categories,
  onReload,
}: {
  shop: ShopManagementDTO;
  etag: string | null;
  categories: PublicCategoryDTO[];
  onReload: () => Promise<void>;
}) {
  const [name, setName] = useState(shop.displayName);
  const [tagline, setTagline] = useState(shop.tagline ?? '');
  const [description, setDescription] = useState(shop.description ?? '');
  const [brandColor, setBrandColor] = useState(shop.brandColor ?? '#6B4A2E');
  const [categoryId, setCategoryId] = useState(shop.primaryCategoryId ?? '');

  const [contactType, setContactType] = useState('WHATSAPP');
  const [contactValue, setContactValue] = useState('');
  const [contactLabel, setContactLabel] = useState('');

  const [locType, setLocType] = useState(shop.location?.locationType ?? 'CAMPUS_AREA');
  const [locLabel, setLocLabel] = useState(shop.location?.label ?? '');
  const [newSlug, setNewSlug] = useState(shop.slug);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const canEdit = shop.myRole === 'OWNER' || shop.myRole === 'MANAGER';
  const isOwner = shop.myRole === 'OWNER';

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shop.id}/manage/profile`, {
        method: 'PATCH',
        ifMatch: etag ?? undefined,
        body: {
          name,
          tagline: tagline || null,
          description: description || null,
          brandColor,
          ...(categoryId ? { categoryId } : {}),
        },
      });
      setNotice('Shop profile updated.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function addContact(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shop.id}/contacts`, {
        method: 'POST',
        body: {
          type: contactType,
          value: contactValue,
          ...(contactLabel.trim() ? { label: contactLabel.trim() } : {}),
        },
      });
      setContactValue('');
      setContactLabel('');
      setNotice('Contact method added.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not add contact.');
    }
  }

  async function removeContact(contactId: string) {
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shop.id}/contacts/${contactId}`, { method: 'DELETE' });
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not remove contact.');
    }
  }

  async function saveLocation(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shop.id}/public-location`, {
        method: 'PUT',
        body: { locationType: locType, label: locLabel },
      });
      setNotice('Coarse public campus location saved.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not save location.');
    }
  }

  async function runLifecycle(action: 'publish' | 'pause' | 'resume' | 'restore') {
    setErrMsg(null);
    setNotice(null);
    try {
      const body =
        action === 'pause'
          ? { reason: 'Owner paused shop' }
          : action === 'restore'
            ? { confirmation: 'RESTORE' }
            : { confirm: true };
      await apiRequest(`/api/v1/shops/${shop.id}/${action}`, {
        method: 'POST',
        ifMatch: etag ?? undefined,
        body,
      });
      setNotice(`Shop action "${action}" completed.`);
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : `Failed to ${action} shop.`);
    }
  }

  async function changeSlug(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shop.id}/slug-change`, {
        method: 'POST',
        ifMatch: etag ?? undefined,
        body: { newSlug },
      });
      setNotice('Canonical slug updated; old slug redirects automatically.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Slug update failed.');
    }
  }

  async function requestDeletion(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shop.id}/deletion-requests`, {
        method: 'POST',
        body: { confirmation: deleteConfirm, reason: 'Owner requested deletion' },
      });
      setDeleteConfirm('');
      setNotice('Shop entered 30-day recoverable deletion window.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Deletion request failed.');
    }
  }

  return (
    <div className="space-y-6">
      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{notice}</p>}
      {errMsg && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{errMsg}</p>}

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-ink">Lifecycle &amp; Storefront Status</h2>
            <p className="text-xs text-ink-muted">
              Status: <strong>{shop.shopStatus}</strong> · State: <strong>{shop.conceptualD17State}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canEdit && shop.shopStatus === 'DRAFT' && (
              <Button size="sm" onClick={() => runLifecycle('publish')}>Publish Shop</Button>
            )}
            {isOwner && shop.shopStatus === 'PUBLISHED' && (
              <Button size="sm" variant="secondary" onClick={() => runLifecycle('pause')}>Pause Shop</Button>
            )}
            {canEdit && shop.shopStatus === 'PAUSED' && (
              <Button size="sm" onClick={() => runLifecycle('resume')}>Resume Shop</Button>
            )}
            {isOwner && shop.shopStatus === 'DELETION_PENDING' && (
              <Button size="sm" onClick={() => runLifecycle('restore')}>Restore Shop</Button>
            )}
          </div>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader><h2 className="text-base font-bold text-ink">Shop Profile & Branding</h2></CardHeader>
        <CardBody>
          <form onSubmit={saveProfile} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="sp-name">Display Name</Label>
              <Input id="sp-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} required />
            </div>
            <div>
              <Label htmlFor="sp-cat">Primary Category</Label>
              <Select id="sp-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={!canEdit}>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
              </Select>
            </div>
            <div>
              <Label htmlFor="sp-tag">Tagline</Label>
              <Input id="sp-tag" value={tagline} onChange={(e) => setTagline(e.target.value)} disabled={!canEdit} />
            </div>
            <div>
              <Label htmlFor="sp-color">Brand Accent Color</Label>
              <Input id="sp-color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} disabled={!canEdit} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="sp-desc">Description</Label>
              <Textarea id="sp-desc" value={description} onChange={(e) => setDescription(e.target.value)} disabled={!canEdit} />
            </div>
            {canEdit && (
              <div className="sm:col-span-2">
                <Button type="submit">Save Profile Changes</Button>
              </div>
            )}
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader><h2 className="text-base font-bold text-ink">Public Contact Methods</h2></CardHeader>
        <CardBody className="space-y-4">
          <div className="space-y-2">
            {shop.contacts.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3 py-2 text-sm">
                <div>
                  <Badge tone="brand">{c.channelType}</Badge>{' '}
                  <span className="font-medium text-ink">{c.destination}</span>
                  {c.label && <span className="ml-2 text-xs text-ink-faint">({c.label})</span>}
                </div>
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => removeContact(c.id)}>Remove</Button>
                )}
              </div>
            ))}
          </div>
          {canEdit && (
            <form onSubmit={addContact} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <Select aria-label="Contact channel type" value={contactType} onChange={(e) => setContactType(e.target.value)}>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="PHONE">Phone</option>
                <option value="EMAIL">Email</option>
                <option value="MESSENGER">Messenger</option>
                <option value="INSTAGRAM">Instagram</option>
                <option value="WEBSITE">Website</option>
              </Select>
              <Input aria-label="Contact destination" required value={contactValue} onChange={(e) => setContactValue(e.target.value)} placeholder="+88017..." />
              <Input aria-label="Contact display label (optional)" value={contactLabel} onChange={(e) => setContactLabel(e.target.value)} placeholder="Label (optional)" />
              <Button type="submit" variant="secondary">Add Contact</Button>
            </form>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader><h2 className="text-base font-bold text-ink">Coarse Campus Location (No Residential Addresses)</h2></CardHeader>
        <CardBody>
          <form onSubmit={saveLocation} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select aria-label="Campus location type" value={locType} onChange={(e) => setLocType(e.target.value)} disabled={!canEdit}>
              <option value="CAMPUS_AREA">Campus Area</option>
              <option value="PUBLIC_PICKUP_LANDMARK">Public Pickup Landmark</option>
              <option value="ONLINE_ONLY">Online Only</option>
            </Select>
            <Input aria-label="Campus location label" value={locLabel} onChange={(e) => setLocLabel(e.target.value)} placeholder="e.g. AB-4 Main Gate, DSC" disabled={!canEdit} required />
            {canEdit && <Button type="submit" variant="secondary">Update Location</Button>}
          </form>
        </CardBody>
      </Card>

      {isOwner && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card>
            <CardHeader><h2 className="text-base font-bold text-ink">Change Shop Slug</h2></CardHeader>
            <CardBody>
              <form onSubmit={changeSlug} className="flex gap-2">
                <Input aria-label="Shop slug" value={newSlug} onChange={(e) => setNewSlug(e.target.value.toLowerCase())} required />
                <Button type="submit" variant="secondary">Update Slug</Button>
              </form>
            </CardBody>
          </Card>

          <Card className="border-red-200">
            <CardHeader><h2 className="text-base font-bold text-red-700">Recoverable Deletion (30 Days)</h2></CardHeader>
            <CardBody>
              <form onSubmit={requestDeletion} className="flex gap-2">
                <Input
                  aria-label="Confirm deletion by typing DELETE"
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder='Type "DELETE" to confirm'
                  required
                />
                <Button type="submit" variant="danger">Delete Shop</Button>
              </form>
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
