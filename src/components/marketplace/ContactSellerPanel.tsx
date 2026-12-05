'use client';

import { useState } from 'react';
import { Check, Copy, ExternalLink, Flag, Mail, MessageCircle, Phone } from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { PublicContactDTO } from '@/lib/dto/allowlists';
import { Button } from '../ui/button';
import { Badge, Card, CardBody, CardHeader } from '../ui/card';
import { Textarea, Label, Select } from '../ui/input';

function buildActionHref(contact: PublicContactDTO): string | null {
  const v = contact.destination.trim();
  switch (contact.channelType) {
    case 'WHATSAPP':
      return `https://wa.me/${v.replace(/[^0-9]/g, '')}`;
    case 'PHONE':
      return `tel:${v}`;
    case 'EMAIL':
      return `mailto:${v}`;
    case 'INSTAGRAM':
      return /^https?:\/\//i.test(v) ? v : `https://instagram.com/${v.replace(/^@/, '')}`;
    case 'MESSENGER':
    case 'WEBSITE':
      return /^https?:\/\//i.test(v) ? v : `https://${v}`;
    default:
      return null;
  }
}

function channelIcon(type: string) {
  switch (type) {
    case 'WHATSAPP':
    case 'MESSENGER':
      return <MessageCircle className="h-4 w-4 text-emerald-600" />;
    case 'PHONE':
      return <Phone className="h-4 w-4 text-brand-600" />;
    case 'EMAIL':
      return <Mail className="h-4 w-4 text-sky-600" />;
    default:
      return <ExternalLink className="h-4 w-4 text-ink-muted" />;
  }
}

export function ContactSellerPanel({
  shopId,
  shopName,
  productId,
  surface,
  contacts,
}: {
  shopId: string;
  shopName: string;
  productId?: string;
  surface: 'SHOP_PAGE' | 'PRODUCT_PAGE';
  contacts: PublicContactDTO[];
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activatedNote, setActivatedNote] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState('MISLEADING_PRICE');
  const [details, setDetails] = useState('');
  const [reportState, setReportState] = useState<'idle' | 'submitting' | 'sent' | 'error'>('idle');
  const [reportError, setReportError] = useState('');

  async function trackContactActivation(contact: PublicContactDTO) {
    try {
      await apiRequest(`/api/v1/shops/${shopId}/contact-clicks`, {
        method: 'POST',
        body: {
          contactMethodId: contact.id,
          context: { surface, ...(productId ? { productId } : {}) },
        },
      });
      setActivatedNote(`Opened ${contact.channelType} contact for ${shopName}.`);
    } catch {
      // Non-blocking: never block buyer from contacting seller
    }
  }

  async function handleCopy(contact: PublicContactDTO) {
    await navigator.clipboard?.writeText(contact.destination);
    setCopiedId(contact.id);
    await trackContactActivation(contact);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    setReportState('submitting');
    setReportError('');
    try {
      await apiRequest('/api/v1/reports', {
        method: 'POST',
        body: {
          targetType: productId ? 'PRODUCT' : 'SHOP',
          targetId: productId ?? shopId,
          reasonCode,
          ...(details.trim() ? { details: details.trim() } : {}),
        },
      });
      setReportState('sent');
      setDetails('');
    } catch (err) {
      setReportState('error');
      setReportError(
        err instanceof Error ? err.message : 'Please sign in to submit a moderation report.'
      );
    }
  }

  return (
    <Card id="contact" className="border-brand-200">
      <CardHeader className="flex items-center justify-between bg-brand-50/50">
        <div>
          <h2 className="text-base font-bold text-ink">Contact Seller Directly</h2>
          <p className="text-xs text-ink-muted">
            No cart or checkout — inspect on campus and deal directly with {shopName}.
          </p>
        </div>
        <Badge tone="brand">No Middleman</Badge>
      </CardHeader>
      <CardBody className="space-y-3">
        {contacts.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No public contact methods are currently active for this shop.
          </p>
        ) : (
          <div className="space-y-2.5">
            {contacts.map((c) => {
              const href = buildActionHref(c);
              return (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    {channelIcon(c.channelType)}
                    <div>
                      <p className="text-xs font-semibold text-ink">
                        {c.label || c.channelType}
                      </p>
                      <p className="text-sm font-medium text-ink-muted">
                        {c.destination}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopy(c)}
                    >
                      {copiedId === c.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </Button>
                    {href && (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackContactActivation(c)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
                      >
                        Open
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {activatedNote && (
          <p className="text-xs font-medium text-emerald-700">{activatedNote}</p>
        )}

        <div className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setReportOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-faint hover:text-red-600 cursor-pointer"
          >
            <Flag className="h-3.5 w-3.5" />
            Report listing or suspicious contact
          </button>

          {reportOpen && (
            <form onSubmit={handleSubmitReport} className="mt-3 space-y-3 rounded-lg border border-border bg-canvas p-3">
              <div>
                <Label htmlFor="report-reason">Reason</Label>
                <Select
                  id="report-reason"
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                >
                  <option value="MISLEADING_PRICE">Misleading price or description</option>
                  <option value="PROHIBITED_ITEM">Prohibited campus item</option>
                  <option value="IMPERSONATION">Shop impersonation</option>
                  <option value="UNSAFE_CONTACT">Unsafe or invalid contact</option>
                  <option value="SPAM_OR_SCAM">Spam or scam attempt</option>
                  <option value="OTHER">Other policy concern</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="report-details">Details (optional)</Label>
                <Textarea
                  id="report-details"
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Provide factual context for moderators..."
                  className="min-h-[70px]"
                />
              </div>
              {reportState === 'error' && (
                <p className="text-xs text-red-600">{reportError}</p>
              )}
              {reportState === 'sent' && (
                <p className="text-xs font-medium text-emerald-700">
                  Report submitted to DIU Marketplace moderators.
                </p>
              )}
              <Button type="submit" size="sm" variant="danger" disabled={reportState === 'submitting'}>
                {reportState === 'submitting' ? 'Submitting...' : 'Submit Report'}
              </Button>
            </form>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
