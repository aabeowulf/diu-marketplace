'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  FileText,
  Gavel,
  GraduationCap,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { BannerNotice, ErrorState, LoadingSkeleton } from '@/components/ui/states';

type AdminTab = 'overview' | 'eligibility' | 'moderation' | 'policies' | 'audit' | 'jobs';

interface PlatformStats {
  counts: {
    activeAccounts: number;
    eligibleStudents: number;
    publishedShops: number;
    publishedProducts: number;
    openModerationCases: number;
    pendingEligibilityCases: number;
  };
  engagementTotals: { shopViews: number; productViews: number; contactClicks: number };
}

interface EligibilityCaseRow {
  id: string;
  displayName: string;
  primaryEmail: string | null;
  caseStatus: string;
  verificationRoute: string;
  openedAt: string;
}

interface ModerationCaseRow {
  id: string;
  caseStatus: string;
  priority: string;
  targetType: string;
  targetId: string;
  reportCount: number;
}

interface AppealRow {
  id: string;
  caseId: string;
  appealStatus: string;
  appealReason: string;
}

interface PolicyRow {
  id: string;
  policyKey: string;
  policyValue: Record<string, unknown>;
  version: number;
}

interface AuditRow {
  id: string;
  actionKey: string;
  targetType: string;
  outcome: string;
  actorRoleSnapshot: string | null;
  eventAt: string;
}

interface JobRow {
  id: string;
  jobType: string;
  jobStatus: string;
  attemptCount: number;
  lastErrorCode: string | null;
}

export default function AdminDashboardPage() {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [eligCases, setEligCases] = useState<EligibilityCaseRow[]>([]);
  const [modCases, setModCases] = useState<ModerationCaseRow[]>([]);
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [rolesInfo, setRolesInfo] = useState<{ roles: Array<{ roleKey: string; roleName: string; permissions: string[] }> } | null>(null);

  const [decisionReason, setDecisionReason] = useState('VERIFIED_DIU_STUDENT');
  const [modActionNote, setModActionNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const results = await Promise.allSettled([
        apiRequest<PlatformStats>('/api/v1/admin/analytics/platform'),
        apiRequest<EligibilityCaseRow[]>('/api/v1/admin/eligibility/cases?limit=30'),
        apiRequest<ModerationCaseRow[]>('/api/v1/admin/moderation/cases?limit=30'),
        apiRequest<AppealRow[]>('/api/v1/admin/moderation/appeals?limit=20'),
        apiRequest<PolicyRow[]>('/api/v1/admin/policies?limit=30'),
        apiRequest<AuditRow[]>('/api/v1/admin/audit-events?limit=30'),
        apiRequest<JobRow[]>('/api/v1/admin/jobs?limit=30'),
        apiRequest<{ roles: Array<{ roleKey: string; roleName: string; permissions: string[] }> }>('/api/v1/admin/roles'),
      ]);

      const [st, el, mc, ap, po, au, jb, rl] = results;
      const anyFulfilled = results.some((r) => r.status === 'fulfilled');
      if (!anyFulfilled) {
        const firstErr = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
        throw firstErr?.reason ?? new Error('MFA-verified platform administration role is required.');
      }

      if (st.status === 'fulfilled') setStats(st.value.data);
      if (el.status === 'fulfilled') setEligCases(el.value.data);
      if (mc.status === 'fulfilled') setModCases(mc.value.data);
      if (ap.status === 'fulfilled') setAppeals(ap.value.data);
      if (po.status === 'fulfilled') setPolicies(po.value.data);
      if (au.status === 'fulfilled') setAuditEvents(au.value.data);
      if (jb.status === 'fulfilled') setJobs(jb.value.data);
      if (rl.status === 'fulfilled') setRolesInfo(rl.value.data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'MFA-verified platform administration role is required.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void Promise.resolve().then(() => loadAll());
  }, []);

  async function decideEligibility(caseId: string, decision: 'ELIGIBLE' | 'INELIGIBLE') {
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/api/v1/admin/eligibility/cases/${caseId}/decision`, {
        method: 'POST',
        body: { decision, reasonCode: decisionReason || 'REVIEWER_DECISION' },
      });
      setNotice(`Recorded ${decision} for case ${caseId}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed.');
    }
  }

  async function applyModeration(caseId: string, actionType: 'HIDE' | 'RESTORE') {
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/api/v1/admin/moderation/cases/${caseId}/actions`, {
        method: 'POST',
        body: {
          actionType,
          reasonCode: actionType === 'HIDE' ? 'POLICY_VIOLATION' : 'APPEAL_OR_REVIEW_RESTORED',
          explanation: modActionNote.trim() || `Moderator applied ${actionType}`,
          targetVersion: 1,
        },
      });
      setModActionNote('');
      setNotice(`Applied ${actionType} on case ${caseId}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  async function decideAppeal(appealId: string, outcome: 'UPHELD' | 'OVERTURNED') {
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/api/v1/admin/moderation/appeals/${appealId}/decision`, {
        method: 'POST',
        body: { outcome, reason: `Moderator decided appeal: ${outcome}` },
      });
      setNotice(`Appeal ${outcome}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Appeal decision failed.');
    }
  }

  async function replayJob(jobId: string) {
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/api/v1/admin/jobs/${jobId}/replay`, {
        method: 'POST',
        body: { reason: 'Admin operational replay' },
      });
      setNotice(`Replayed job ${jobId}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Job replay failed.');
    }
  }

  const navTabs: Array<{ key: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'overview', label: 'Overview & RBAC', icon: ShieldCheck },
    { key: 'eligibility', label: `Eligibility (${eligCases.length})`, icon: GraduationCap },
    { key: 'moderation', label: `Moderation (${modCases.length})`, icon: Gavel },
    { key: 'policies', label: 'Policies', icon: Settings },
    { key: 'audit', label: 'Audit Trail', icon: FileText },
    { key: 'jobs', label: 'Jobs & Outbox', icon: Activity },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="aurora-espresso mb-6 overflow-hidden rounded-[18px] border border-roast p-6 text-[#F6F1EA] shadow-[0_16px_36px_-16px_rgba(26,18,14,0.4)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#F6F1EA] sm:text-3xl">
              Platform Administration Console
            </h1>
            <p className="mt-1 text-sm text-sand/85">
              Enforces server-side RBAC capabilities, MFA checks, step-up verification, and append-only audit trails.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-[6px] border border-sand/30 bg-roast/65 px-2.5 py-1 font-mono text-xs font-semibold text-sand uppercase">
              MFA &amp; Audit-Protected
            </span>
            <Badge className="border-leather/60 bg-leather font-semibold text-espresso">
              4 Capability Families
            </Badge>
          </div>
        </div>
      </div>

      <div className="glass-sand mb-6 flex flex-wrap gap-1.5 rounded-[16px] p-2">
        {navTabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-[10px] px-3 py-2 text-xs font-semibold transition-colors ${
                tab === t.key
                  ? 'border border-roast bg-espresso text-[#F6F1EA]'
                  : 'text-ink-muted hover:bg-subtle hover:text-ink'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : (
        <div className="space-y-6">
          {notice && <BannerNotice tone="success" title="Action Recorded">{notice}</BannerNotice>}

          {tab === 'overview' && stats && (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
                <Card><CardBody className="p-4"><p className="font-mono text-xs text-ink-faint">Active Accounts</p><p className="tabular-price mt-1 text-2xl font-bold">{stats.counts.activeAccounts}</p></CardBody></Card>
                <Card><CardBody className="p-4"><p className="font-mono text-xs text-ink-faint">Eligible Students</p><p className="tabular-price mt-1 text-2xl font-bold text-emerald-700">{stats.counts.eligibleStudents}</p></CardBody></Card>
                <Card><CardBody className="p-4"><p className="font-mono text-xs text-ink-faint">Published Shops</p><p className="tabular-price mt-1 text-2xl font-bold">{stats.counts.publishedShops}</p></CardBody></Card>
                <Card><CardBody className="p-4"><p className="font-mono text-xs text-ink-faint">Published Products</p><p className="tabular-price mt-1 text-2xl font-bold">{stats.counts.publishedProducts}</p></CardBody></Card>
                <Card><CardBody className="p-4"><p className="font-mono text-xs text-ink-faint">Pending Eligibility</p><p className="tabular-price mt-1 text-2xl font-bold text-amber-700">{stats.counts.pendingEligibilityCases}</p></CardBody></Card>
                <Card><CardBody className="p-4"><p className="font-mono text-xs text-ink-faint">Open Moderation</p><p className="tabular-price mt-1 text-2xl font-bold text-red-700">{stats.counts.openModerationCases}</p></CardBody></Card>
              </div>

              {rolesInfo && (
                <Card>
                  <CardHeader>
                    <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink">
                      <Users className="h-4 w-4 text-brand-700" />
                      Admin RBAC Capability Families
                    </h2>
                  </CardHeader>
                  <CardBody className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {rolesInfo.roles.map((r) => (
                      <div key={r.roleKey} className="rounded-lg border border-border bg-canvas p-3">
                        <p className="text-sm font-bold text-ink">{r.roleName}</p>
                        <p className="text-xs text-ink-faint">{r.roleKey}</p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {r.permissions.map((p) => (
                            <Badge key={p} tone="neutral">{p}</Badge>
                          ))}
                        </div>
                      </div>
                    ))}
                  </CardBody>
                </Card>
              )}
            </>
          )}

          {tab === 'eligibility' && (
            <Card>
              <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-ink">Eligibility Review Queue</h2>
                <Select value={decisionReason} onChange={(e) => setDecisionReason(e.target.value)} className="w-60 text-xs">
                  <option value="VERIFIED_DIU_STUDENT">VERIFIED_DIU_STUDENT</option>
                  <option value="INVALID_DOCUMENTATION">INVALID_DOCUMENTATION</option>
                  <option value="GRADUATED_OR_INACTIVE">GRADUATED_OR_INACTIVE</option>
                </Select>
              </CardHeader>
              <CardBody className="space-y-3">
                {eligCases.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-canvas p-3 text-sm">
                    <div>
                      <p className="font-bold text-ink">{c.displayName} <span className="font-normal text-ink-muted">({c.primaryEmail ?? 'no primary email'})</span></p>
                      <p className="text-xs text-ink-faint">Route: {c.verificationRoute} • Status: <strong>{c.caseStatus}</strong></p>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => decideEligibility(c.id, 'ELIGIBLE')}>Approve Eligible</Button>
                      <Button size="sm" variant="danger" onClick={() => decideEligibility(c.id, 'INELIGIBLE')}>Mark Ineligible</Button>
                    </div>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          {tab === 'moderation' && (
            <div className="space-y-6">
              <Card>
                <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-ink">Moderation Cases</h2>
                  <Input
                    value={modActionNote}
                    onChange={(e) => setModActionNote(e.target.value)}
                    placeholder="Action explanation..."
                    className="w-64 text-xs"
                  />
                </CardHeader>
                <CardBody className="space-y-3">
                  {modCases.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-canvas p-3 text-sm">
                      <div>
                        <Badge tone="danger">{c.priority}</Badge>{' '}
                        <Badge tone="neutral">{c.caseStatus}</Badge>{' '}
                        <span className="font-semibold">{c.targetType}</span>
                        <span className="ml-2 text-xs text-ink-faint">{c.reportCount} report(s)</span>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="danger" onClick={() => applyModeration(c.id, 'HIDE')}>Hide Target</Button>
                        <Button size="sm" variant="secondary" onClick={() => applyModeration(c.id, 'RESTORE')}>Restore Target</Button>
                      </div>
                    </div>
                  ))}
                </CardBody>
              </Card>

              <Card>
                <CardHeader><h2 className="text-base font-bold text-ink">Moderation Appeals</h2></CardHeader>
                <CardBody className="space-y-3">
                  {appeals.map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-canvas p-3 text-xs">
                      <div>
                        <Badge tone="warning">{a.appealStatus}</Badge>
                        <p className="mt-1 text-sm text-ink">{a.appealReason}</p>
                      </div>
                      {a.appealStatus === 'SUBMITTED' && (
                        <div className="flex gap-2">
                          <Button size="sm" onClick={() => decideAppeal(a.id, 'OVERTURNED')}>Overturn & Restore</Button>
                          <Button size="sm" variant="secondary" onClick={() => decideAppeal(a.id, 'UPHELD')}>Uphold</Button>
                        </div>
                      )}
                    </div>
                  ))}
                </CardBody>
              </Card>
            </div>
          )}

          {tab === 'policies' && (
            <Card>
              <CardHeader><h2 className="font-display text-base font-bold text-ink">Versioned Platform Policies</h2></CardHeader>
              <CardBody className="space-y-2">
                {policies.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between rounded-lg border border-border bg-canvas px-4 py-2.5 text-sm">
                    <div>
                      <span className="font-mono font-semibold text-ink">{p.policyKey}</span>
                      <span className="ml-2 text-xs text-ink-faint">v{p.version}</span>
                    </div>
                    <code className="text-xs text-ink-muted">{JSON.stringify(p.policyValue)}</code>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          {tab === 'audit' && (
            <Card>
              <CardHeader><h2 className="font-display text-base font-bold text-ink">Append-Only Audit Trail</h2></CardHeader>
              <CardBody>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-ink-faint">
                        <th className="py-2 pr-3">Action</th>
                        <th className="py-2 pr-3">Target</th>
                        <th className="py-2 pr-3">Role</th>
                        <th className="py-2 pr-3">Outcome</th>
                        <th className="py-2">Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditEvents.map((e) => (
                        <tr key={e.id} className="border-b border-border/50">
                          <td className="py-2 pr-3 font-mono font-semibold text-ink">{e.actionKey}</td>
                          <td className="py-2 pr-3">{e.targetType}</td>
                          <td className="py-2 pr-3">{e.actorRoleSnapshot ?? 'USER'}</td>
                          <td className="py-2 pr-3"><Badge tone={e.outcome === 'SUCCESS' ? 'success' : 'danger'}>{e.outcome}</Badge></td>
                          <td className="py-2 text-ink-faint">{new Date(e.eventAt).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardBody>
            </Card>
          )}

          {tab === 'jobs' && (
            <Card>
              <CardHeader><h2 className="font-display text-base font-bold text-ink">Operational Jobs &amp; Dead-Letter Queue</h2></CardHeader>
              <CardBody className="space-y-2">
                {jobs.length === 0 ? (
                  <p className="text-sm text-ink-muted">No background job executions recorded yet.</p>
                ) : (
                  jobs.map((j) => (
                    <div key={j.id} className="flex items-center justify-between rounded-lg border border-border bg-canvas px-4 py-2.5 text-xs">
                      <div>
                        <span className="font-mono font-semibold text-ink">{j.jobType}</span>{' '}
                        <Badge tone={j.jobStatus === 'SUCCEEDED' ? 'success' : j.jobStatus === 'DEAD_LETTERED' ? 'danger' : 'warning'}>
                          {j.jobStatus}
                        </Badge>{' '}
                        <span className="text-ink-faint">Attempts: {j.attemptCount}</span>
                      </div>
                      {(j.jobStatus === 'DEAD_LETTERED' || j.jobStatus === 'FAILED') && (
                        <Button size="sm" variant="secondary" onClick={() => replayJob(j.id)}>
                          Replay Job
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </CardBody>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
