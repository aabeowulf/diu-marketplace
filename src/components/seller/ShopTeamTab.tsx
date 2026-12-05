'use client';

import { useState } from 'react';
import { apiRequest } from '@/lib/api-client';
import type {
  OwnershipTransferDTO,
  ShopInvitationDTO,
  ShopMemberDTO,
} from '@/lib/dto/allowlists';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { BannerNotice } from '@/components/ui/states';

export function ShopTeamTab({
  shopId,
  myRole,
  currentAccountId,
  members,
  invitations,
  transfers,
  onReload,
}: {
  shopId: string;
  myRole: string;
  currentAccountId: string;
  members: ShopMemberDTO[];
  invitations: ShopInvitationDTO[];
  transfers: OwnershipTransferDTO[];
  onReload: () => Promise<void>;
}) {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'MANAGER' | 'EDITOR'>('EDITOR');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const isOwner = myRole === 'OWNER';

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/invitations`, {
        method: 'POST',
        body: { email: inviteEmail, role: inviteRole },
      });
      setInviteEmail('');
      setMsg('Invitation issued (expiry derived from server policy).');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Invitation failed.');
    }
  }

  async function changeRole(membershipId: string, role: string) {
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/members/${membershipId}`, {
        method: 'PATCH',
        body: { role },
      });
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Role update failed.');
    }
  }

  async function removeMember(membershipId: string) {
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/members/${membershipId}`, { method: 'DELETE' });
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Remove failed.');
    }
  }

  async function initiateTransfer(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/ownership-transfers`, {
        method: 'POST',
        body: { targetAccountId, ...(transferNote.trim() ? { note: transferNote.trim() } : {}) },
      });
      setTargetAccountId('');
      setTransferNote('');
      setMsg('Pending ownership transfer initiated.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Transfer initiation failed.');
    }
  }

  async function acceptTransfer(transferId: string) {
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/ownership-transfers/${transferId}/accept`, {
        method: 'POST',
        body: { accept: true },
      });
      setMsg('Ownership transfer completed atomically.');
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Transfer acceptance failed.');
    }
  }

  async function cancelTransfer(transferId: string) {
    setErrMsg(null);
    try {
      await apiRequest(`/api/v1/shops/${shopId}/ownership-transfers/${transferId}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled by owner' },
      });
      await onReload();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Cancel failed.');
    }
  }

  return (
    <div className="space-y-6">
      {msg && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{msg}</p>}
      {errMsg && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{errMsg}</p>}

      <Card>
        <CardHeader><h2 className="text-base font-bold text-ink">Active Shop Members ({members.length})</h2></CardHeader>
        <CardBody className="space-y-2">
          {members.map((m) => (
            <div key={m.membershipId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-3 py-2 text-sm">
              <div>
                <span className="font-semibold text-ink">{m.displayName}</span>{' '}
                <Badge tone={m.role === 'OWNER' ? 'brand' : 'neutral'}>{m.role}</Badge>
              </div>
              {isOwner && m.role !== 'OWNER' && (
                <div className="flex gap-2">
                  <Select
                    value={m.role}
                    onChange={(e) => changeRole(m.membershipId, e.target.value)}
                    className="h-8 w-28 text-xs"
                  >
                    <option value="MANAGER">MANAGER</option>
                    <option value="EDITOR">EDITOR</option>
                  </Select>
                  <Button size="sm" variant="ghost" onClick={() => removeMember(m.membershipId)}>
                    Remove
                  </Button>
                </div>
              )}
            </div>
          ))}
        </CardBody>
      </Card>

      {isOwner && (
        <Card>
          <CardHeader><h2 className="text-base font-bold text-ink">Invite DIU Teammate (WF-05)</h2></CardHeader>
          <CardBody className="space-y-3">
            <form onSubmit={sendInvite} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <Input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@diu.edu.bd"
                className="sm:col-span-2"
              />
              <Select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as 'MANAGER' | 'EDITOR')}>
                <option value="EDITOR">EDITOR</option>
                <option value="MANAGER">MANAGER</option>
              </Select>
              <Button type="submit">Send Invite</Button>
            </form>
            {invitations.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {invitations.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-1.5 text-xs">
                    <span>{inv.invitedRole} • {inv.invitationStatus}</span>
                    {inv.invitationStatus === 'PENDING' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          setErrMsg(null);
                          try {
                            await apiRequest(`/api/v1/shops/${shopId}/invitations/${inv.id}`, { method: 'DELETE' });
                            await onReload();
                          } catch (err) {
                            setErrMsg(err instanceof Error ? err.message : 'Unable to revoke invitation.');
                          }
                        }}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader>
          <h2 className="text-base font-bold text-ink">Ownership Succession & Transfer (WF-06 / GAP-02 Provisional)</h2>
        </CardHeader>
        <CardBody className="space-y-4">
          <BannerNotice tone="warning" title="Provisional Aggregate Notice (GAP-02)">
            Pending ownership transfers use the isolated <code>ShopOwnershipTransfer</code> workflow pending final Founder/Security sign-off.
          </BannerNotice>

          {isOwner && (
            <form onSubmit={initiateTransfer} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Select value={targetAccountId} onChange={(e) => setTargetAccountId(e.target.value)} required>
                <option value="">Select eligible teammate...</option>
                {members
                  .filter((m) => m.accountId !== currentAccountId)
                  .map((m) => (
                    <option key={m.accountId} value={m.accountId}>
                      {m.displayName} ({m.role})
                    </option>
                  ))}
              </Select>
              <Input value={transferNote} onChange={(e) => setTransferNote(e.target.value)} placeholder="Succession note (optional)" />
              <Button type="submit" variant="secondary">Initiate Transfer</Button>
            </form>
          )}

          {transfers.map((tr) => (
            <div key={tr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas p-3 text-xs">
              <div>
                <Badge tone={tr.transferStatus === 'COMPLETED' ? 'success' : 'warning'}>{tr.transferStatus}</Badge>
                <span className="ml-2 text-ink-muted">Target: {tr.targetAccountId}</span>
              </div>
              {tr.transferStatus === 'PENDING' && (
                <div className="flex gap-2">
                  {tr.targetAccountId === currentAccountId && (
                    <Button size="sm" onClick={() => acceptTransfer(tr.id)}>Accept Ownership</Button>
                  )}
                  {isOwner && (
                    <Button size="sm" variant="ghost" onClick={() => cancelTransfer(tr.id)}>Cancel</Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
