'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Flag,
  Mail,
  MessageCircle,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { PublicContactDTO } from '@/lib/dto/allowlists';
import { Button } from '../ui/button';
import { Badge, Card, CardBody, CardHeader } from '../ui/card';
import { Label, Select, Textarea } from '../ui/input';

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
      return /^https?:\/\//i.test(v)
        ? v
        : `https://instagram.com/${v.replace(/^@/, '')}`;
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
      return <MessageCircle className="h-4 w-4 text-emerald-700" />;
    case 'PHONE':
      return <Phone className="h-4 w-4 text-brand-700" />;
    case 'EMAIL':
      return <Mail className="h-4 w-4 text-sky-700" />;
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
  const [reportState, setReportState] = useState<
    'idle' | 'submitting' | 'sent' | 'error'
  >('idle');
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
      setActivatedNote(
        `Opened ${contact.channelType} contact for ${shopName}.`
      );
    } catch {
      // Non-blocking: never prevent buyer from contacting seller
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
        err instanceof Error
          ? err.message
          : 'Please sign in to submit a moderation report.'
      );
    }
  }

  return (
    <Card id="contact" className="overflow-hidden border-sand">
      <CardHeader className="aurora-espresso flex items-start justify-between gap-3 border-b border-roast text-[#F6F1EA]">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-[#F6F1EA]">
            Contact Seller Directly
          </h2>
          <p className="mt-0.5 text-xs text-sand/85">
            Inspect on campus and arrange hand-off directly with {shopName}.
          </p>
        </div>
        <Badge className="shrink-0 border-leather/60 bg-leather font-semibold text-espresso">
          No Middleman
        </Badge>
      </CardHeader>

      <CardBody className="space-y-4">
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
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-border bg-canvas px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {channelIcon(c.channelType)}
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold uppercase tracking-wide text-ink-faint">
                        {c.label || c.channelType}
                      </p>
                      <p className="truncate font-mono text-sm font-medium text-ink">
                        {c.destination}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopy(c)}
                    >
                      {copiedId === c.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-700" />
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
                        className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-roast bg-espresso px-3 text-xs font-semibold text-[#F6F1EA] transition-all hover:bg-roast active:translate-y-[1px]"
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

        <div className="flex items-start gap-2 rounded-[6px] border border-border bg-subtle/60 px-3 py-2.5 text-xs text-ink-muted">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>
            Campus safety rule: meet in daytime public DIU Ashulia zones such as Knowledge Tower, Student Hub, or AB4. Never pay advances before inspecting.
          </span>
        </div>

        {activatedNote && (
          <p className="font-mono text-xs font-medium text-emerald-800">
            {activatedNote}
          </p>
        )}

        <div className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setReportOpen((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-faint hover:text-red-700"
          >
            <Flag className="h-3.5 w-3.5" />
            Report listing or suspicious contact
          </button>

          {reportOpen && (
            <form
              onSubmit={handleSubmitReport}
              className="mt-3 space-y-3 rounded-[6px] border border-border bg-canvas p-3"
            >
              <div>
                <Label htmlFor="report-reason">Reason</Label>
                <Select
                  id="report-reason"
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                >
                  <option value="MISLEADING_PRICE">
                    Misleading price or description
                  </option>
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
                <p className="text-xs font-medium text-red-700">{reportError}</p>
              )}
              {reportState === 'sent' && (
                <p className="text-xs font-medium text-emerald-800">
                  Report submitted to DIU Marketplace moderators.
                </p>
              )}
              <Button
                type="submit"
                size="sm"
                variant="danger"
                disabled={reportState === 'submitting'}
              >
                {reportState === 'submitting' ? 'Submitting...' : 'Submit Report'}
              </Button>
            </form>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
