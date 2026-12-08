import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, jsonSuccess, resolveRequestId } from '@/lib/envelope';
import { requireAdminCapability } from '@/lib/auth/session';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    await requireAdminCapability(req, 'roles:read');
    const db = getDb();

    const [roles, assignments] = await Promise.all([
      db.adminRole.findMany({
        include: {
          rolePermissions: { include: { adminPermission: true } },
        },
        orderBy: { roleKey: 'asc' },
      }),
      db.adminRoleAssignment.findMany({
        where: {
          revokedAt: null,
          OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }],
          adminRole: { isActive: true },
        },
        include: {
          account: { select: { id: true, displayName: true } },
          adminRole: { select: { roleKey: true, roleName: true } },
        },
        orderBy: { assignedAt: 'desc' },
        take: 100,
      }),
    ]);

    return jsonSuccess(
      {
        roles: roles.map((r) => ({
          id: r.id,
          roleKey: r.roleKey,
          roleName: r.roleName,
          isPrivileged: r.isPrivileged,
          permissions: r.rolePermissions.map((rp) => rp.adminPermission.permissionKey),
        })),
        assignments: assignments.map((a) => ({
          id: a.id,
          accountId: a.accountId,
          displayName: a.account.displayName,
          roleKey: a.adminRole.roleKey,
          roleName: a.adminRole.roleName,
          assignedAt: a.assignedAt.toISOString(),
        })),
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/admin/roles');
  }
}
