'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api-client';
import type { ApplicantEligibilityCaseDTO, EligibilitySummaryDTO } from '@/lib/dto/allowlists';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { BannerNotice, ErrorState, LoadingSkeleton } from '@/components/ui/states';

export default function EligibilityPage() {
  const [summary, setSummary] = useState<EligibilitySummaryDTO | null>(null);
  const [cases, setCases] = useState<ApplicantEligibilityCaseDTO[]>([]);
  const [caseType, setCaseType] = useState('INSTITUTIONAL_EMAIL');
  const [evidenceToken, setEvidenceToken] = useState('');
  const [clarifyCaseId, setClarifyCaseId] = useState('');
  const [clarifyMsg, setClarifyMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, casesRes] = await Promise.all([
        apiRequest<EligibilitySummaryDTO>('/api/v1/me/eligibility'),
        apiRequest<ApplicantEligibilityCaseDTO[]>('/api/v1/me/eligibility/cases'),
      ]);
      setSummary(sumRes.data);
      setCases(casesRes.data);
      const openCase = casesRes.data.find(
        (c) => !['ELIGIBLE', 'WITHDRAWN'].includes(c.caseStatus)
      );
      setClarifyCaseId(openCase?.id ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load eligibility.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, []);

  async function openCase(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/v1/me/eligibility/cases', {
        method: 'POST',
        body: {
          caseType,
          ...(evidenceToken.trim() ? { evidenceReferences: [evidenceToken.trim()] } : {}),
        },
      });
      setEvidenceToken('');
      setFeedback('Eligibility case opened for reviewer verification.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open case.');
    }
  }

  async function submitClarification(e: React.FormEvent) {
    e.preventDefault();
    if (!clarifyCaseId) return;
    setFeedback(null);
    try {
      await apiRequest(`/api/v1/me/eligibility/cases/${clarifyCaseId}/clarifications`, {
        method: 'POST',
        body: { message: clarifyMsg },
      });
      setClarifyMsg('');
      setFeedback('Clarification submitted to eligibility reviewers.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit clarification.');
    }
  }

  return (
    <DashboardShell
      title="DIU Student Eligibility"
      subtitle="Email confirmation verifies address ownership only. Creating or joining a shop requires verified DIU student eligibility."
    >
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <div className="space-y-6">
          {error && <ErrorState message={error} onRetry={load} />}
          {feedback && (
            <BannerNotice tone="success" title="Submitted">
              {feedback}
            </BannerNotice>
          )}

          {summary && (
            <Card>
              <CardBody className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="text-xs font-semibold uppercase text-ink-faint">Current Status</p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-xl font-bold text-ink">{summary.currentStatus}</span>
                    <Badge tone={summary.isEligible ? 'success' : 'warning'}>
                      {summary.isEligible ? 'Can Own Shop' : 'Not Yet Eligible'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">{summary.nextAction}</p>
                </div>
                {summary.validUntil && (
                  <p className="text-xs text-ink-faint">
                    Valid until: {new Date(summary.validUntil).toLocaleDateString()}
                  </p>
                )}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader>
              <h2 className="text-base font-bold text-ink">Open New Eligibility Review Case</h2>
            </CardHeader>
            <CardBody>
              <form onSubmit={openCase} className="space-y-4">
                <div>
                  <Label htmlFor="elig-route">Verification Route</Label>
                  <Select
                    id="elig-route"
                    value={caseType}
                    onChange={(e) => setCaseType(e.target.value)}
                  >
                    <option value="INSTITUTIONAL_EMAIL">DIU Institutional Email Review</option>
                    <option value="MANUAL_EXCEPTION">Manual Student Verification Review</option>
                    <option value="AUTHORIZED_INTEGRATION">Institutional Source Check (Pending DIU API)</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="elig-ref">Optional Opaque Evidence Token</Label>
                  <Input
                    id="elig-ref"
                    value={evidenceToken}
                    onChange={(e) => setEvidenceToken(e.target.value)}
                    placeholder="e.g. evref_demo_semester_card"
                  />
                </div>
                <Button type="submit">Open Eligibility Case</Button>
              </form>
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="text-base font-bold text-ink">My Eligibility Cases ({cases.length})</h2>
            </CardHeader>
            <CardBody className="space-y-4">
              {cases.map((c) => (
                <div key={c.id} className="rounded-xl border border-border bg-canvas p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone={c.caseStatus === 'ELIGIBLE' ? 'success' : 'warning'}>
                        {c.caseStatus}
                      </Badge>
                      <span className="text-xs font-medium text-ink-muted">{c.verificationRoute}</span>
                    </div>
                    <span className="text-xs text-ink-faint">
                      Opened {new Date(c.openedAt).toLocaleDateString()}
                    </span>
                  </div>
                  {c.latestDecision && (
                    <p className="mt-2 text-xs text-ink-muted">
                      Latest decision: <strong>{c.latestDecision.decision}</strong> ({c.latestDecision.reasonCode})
                    </p>
                  )}
                  {c.clarifications.length > 0 && (
                    <div className="mt-3 space-y-1 border-t border-border pt-2">
                      <p className="text-xs font-semibold text-ink">Your Clarifications:</p>
                      {c.clarifications.map((m) => (
                        <p key={m.id} className="text-xs text-ink-muted">
                          • {m.messageText}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {Boolean(clarifyCaseId) && (
                <form onSubmit={submitClarification} className="space-y-3 border-t border-border pt-4">
                  <Label htmlFor="clarify-msg">Submit Clarification on Active Case</Label>
                  <Textarea
                    id="clarify-msg"
                    required
                    value={clarifyMsg}
                    onChange={(e) => setClarifyMsg(e.target.value)}
                    placeholder="Explain your DIU enrollment status or respond to reviewer question..."
                  />
                  <Button type="submit" variant="secondary">
                    Send Clarification
                  </Button>
                </form>
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </DashboardShell>
  );
}
