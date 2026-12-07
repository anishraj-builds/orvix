import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AccessRole,
  AuthenticatedContext,
  ClearanceLevel,
  HandoverStatus,
  ReadinessBlockerDetail,
  ReadinessBreakdown,
} from './types.ts';

const UNAMBIGUOUS_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const ROLE_HIERARCHY: Record<AccessRole, number> = {
  'Organization Head': 6,
  'Organization Admin': 5,
  'Transition Admin': 4,
  Manager: 3,
  'Team Leader': 2,
  Member: 1,
};

const CLEARANCE_RANK: Record<ClearanceLevel, number> = {
  'Organization-wide': 1,
  Internal: 2,
  'Department-restricted': 3,
  Confidential: 4,
  'Highly restricted': 5,
};

export function hasRole(ctx: AuthenticatedContext, allowed: AccessRole[]): boolean {
  return allowed.includes(ctx.role);
}

export function isAdminRole(role: AccessRole): boolean {
  return (
    role === 'Organization Head' ||
    role === 'Organization Admin' ||
    role === 'Transition Admin'
  );
}

export function isManagerOrAbove(role: AccessRole): boolean {
  return ROLE_HIERARCHY[role] >= ROLE_HIERARCHY['Manager'];
}

export function getActivePassportsForHolder(
  db: DatabaseSync,
  organizationId: string,
  holderProfileId: string
): Array<{
  id: string;
  target_type: string;
  target_id: string | null;
  allowed_actions: string[];
  clearance: string;
  expires_at: string;
}> {
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(
      `SELECT id, target_type, target_id, allowed_actions_json, clearance, expires_at
       FROM access_passports
       WHERE organization_id = ? AND holder_profile_id = ? AND status = 'Active' AND revoked_at IS NULL AND expires_at > ?`
    )
    .all(organizationId, holderProfileId, nowIso) as Array<{
    id: string;
    target_type: string;
    target_id: string | null;
    allowed_actions_json: string;
    clearance: string;
    expires_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    target_type: r.target_type || 'handover',
    target_id: r.target_id,
    allowed_actions: JSON.parse(r.allowed_actions_json || '["read"]') as string[],
    clearance: r.clearance,
    expires_at: r.expires_at,
  }));
}

export function hasPassportForRecord(
  db: DatabaseSync,
  organizationId: string,
  holderProfileId: string,
  targetType: string,
  targetId: string,
  requiredAction = 'read'
): boolean {
  const passports = getActivePassportsForHolder(db, organizationId, holderProfileId);
  for (const p of passports) {
    const actionMatch =
      p.allowed_actions.includes(requiredAction) ||
      p.allowed_actions.includes('*') ||
      p.allowed_actions.includes('admin');
    if (!actionMatch) continue;

    if (p.target_type === targetType && p.target_id === targetId) {
      return true;
    }

    // If passport is bound to a specific handover, allow read on its explicitly pinned capsules/responsibilities
    if (
      p.target_type === 'handover' &&
      p.target_id &&
      (targetType === 'responsibility_capsule' ||
        targetType === 'responsibility' ||
        targetType === 'knowledge_asset')
    ) {
      const hdo = db
        .prepare(
          `SELECT capsule_ids_json, responsibility_ids_json FROM handovers WHERE id = ? AND organization_id = ?`
        )
        .get(p.target_id, organizationId) as
        | { capsule_ids_json: string; responsibility_ids_json: string }
        | undefined;
      if (hdo) {
        const capIds = JSON.parse(hdo.capsule_ids_json || '[]') as string[];
        const respIds = JSON.parse(hdo.responsibility_ids_json || '[]') as string[];
        if (targetType === 'responsibility_capsule' && capIds.includes(targetId)) return true;
        if (targetType === 'responsibility' && respIds.includes(targetId)) return true;
      }
    }
  }
  return false;
}

export function canAccessClearance(
  ctx: AuthenticatedContext,
  itemClearance: ClearanceLevel,
  itemDepartmentId?: string | null,
  ownerProfileId?: string | null,
  recipientProfileId?: string | null,
  hasBoundPassport?: boolean
): boolean {
  if (ownerProfileId && ownerProfileId === ctx.profile.id) return true;
  if (recipientProfileId && recipientProfileId === ctx.profile.id) return true;
  if (hasBoundPassport) return true;

  const userRank = CLEARANCE_RANK[ctx.profile.clearance] ?? 2;
  const itemRank = CLEARANCE_RANK[itemClearance] ?? 2;

  // Non-negotiable rule: admins cannot automatically read all Confidential / Highly restricted docs unless their own clearance matches and role permits
  if (itemClearance === 'Highly restricted' || itemClearance === 'Confidential') {
    if (ctx.role === 'Organization Head' || ctx.role === 'Transition Admin') {
      return userRank >= itemRank && (!itemDepartmentId || itemDepartmentId === ctx.profile.department_id || ctx.role === 'Organization Head');
    }
    return false;
  }

  if (itemClearance === 'Department-restricted') {
    if (ctx.role === 'Organization Head' || ctx.role === 'Transition Admin') return true;
    return Boolean(itemDepartmentId && ctx.profile.department_id && itemDepartmentId === ctx.profile.department_id);
  }

  return userRank >= itemRank || itemClearance === 'Organization-wide';
}

export function canAccessHandover(
  db: DatabaseSync,
  ctx: AuthenticatedContext,
  handover: {
    id: string;
    organization_id: string;
    owner_profile_id: string;
    recipient_profile_id: string | null;
    reviewer_profile_id?: string | null;
    approver_profile_id?: string | null;
    department_id: string | null;
  },
  requiredAction = 'read'
): boolean {
  if (handover.organization_id !== ctx.organizationId) return false;
  if (handover.owner_profile_id === ctx.profile.id) return true;
  if (handover.recipient_profile_id && handover.recipient_profile_id === ctx.profile.id) return true;
  if (handover.reviewer_profile_id && handover.reviewer_profile_id === ctx.profile.id) return true;
  if (handover.approver_profile_id && handover.approver_profile_id === ctx.profile.id) return true;

  if (hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'handover', handover.id, requiredAction)) {
    return true;
  }

  if (ctx.role === 'Organization Head' || ctx.role === 'Transition Admin') {
    return true;
  }

  // Same department Managers or Organization Admins can oversee department handovers
  if (
    (ctx.role === 'Organization Admin' || ctx.role === 'Manager') &&
    handover.department_id &&
    ctx.profile.department_id === handover.department_id
  ) {
    return true;
  }

  // Handover with no department assigned is visible to Org Admin
  if (ctx.role === 'Organization Admin' && !handover.department_id) {
    return true;
  }

  return false;
}

export function generateHandoverCode(db: DatabaseSync): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const bytes = crypto.randomBytes(8);
    let partA = '';
    let partB = '';
    for (let i = 0; i < 4; i++) {
      partA += UNAMBIGUOUS_ALPHABET[bytes[i] % UNAMBIGUOUS_ALPHABET.length];
      partB += UNAMBIGUOUS_ALPHABET[bytes[i + 4] % UNAMBIGUOUS_ALPHABET.length];
    }
    const candidate = `HDO-${partA}-${partB}`;
    const exists = db
      .prepare('SELECT id FROM handovers WHERE handover_code = ?')
      .get(candidate);
    if (!exists) return candidate;
  }
  throw new Error('Failed to generate unique handover code');
}

export function generatePassportCode(db: DatabaseSync): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += UNAMBIGUOUS_ALPHABET[bytes[i] % UNAMBIGUOUS_ALPHABET.length];
    }
    const candidate = `PAS-${code}`;
    const exists = db
      .prepare('SELECT id FROM access_passports WHERE passport_code = ?')
      .get(candidate);
    if (!exists) return candidate;
  }
  throw new Error('Failed to generate unique passport code');
}

export function appendAuditLog(
  db: DatabaseSync,
  organizationId: string,
  actorUserId: string | null,
  actorNickname: string,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown> = {}
): void {
  db.prepare(
    `INSERT INTO audit_logs (id, organization_id, actor_user_id, actor_nickname, action, target_type, target_id, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    organizationId,
    actorUserId,
    actorNickname,
    action,
    targetType,
    targetId,
    JSON.stringify(details),
    new Date().toISOString()
  );
}

export function createNotification(
  db: DatabaseSync,
  organizationId: string,
  recipientProfileId: string,
  title: string,
  body: string,
  linkPath?: string
): void {
  db.prepare(
    `INSERT INTO notifications (id, organization_id, recipient_profile_id, title, body, link_path, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    crypto.randomUUID(),
    organizationId,
    recipientProfileId,
    title,
    body,
    linkPath ?? null,
    new Date().toISOString()
  );
}

export function expireScheduledCoverages(db: DatabaseSync, organizationId?: string): number {
  const nowIso = new Date().toISOString();
  const rows = organizationId
    ? (db
        .prepare(
          `SELECT id, organization_id, handover_id, covering_profile_id
           FROM temporary_coverages
           WHERE organization_id = ? AND status = 'Active' AND ends_at <= ?`
        )
        .all(organizationId, nowIso) as Array<{
        id: string;
        organization_id: string;
        handover_id: string;
        covering_profile_id: string;
      }>)
    : (db
        .prepare(
          `SELECT id, organization_id, handover_id, covering_profile_id
           FROM temporary_coverages
           WHERE status = 'Active' AND ends_at <= ?`
        )
        .all(nowIso) as Array<{
        id: string;
        organization_id: string;
        handover_id: string;
        covering_profile_id: string;
      }>);

  for (const row of rows) {
    db.prepare(
      `UPDATE temporary_coverages SET status = 'Expired', expired_at = ? WHERE id = ?`
    ).run(nowIso, row.id);
    db.prepare(
      `UPDATE successor_assignments SET status = 'Expired'
       WHERE organization_id = ? AND successor_profile_id = ? AND is_temporary = 1 AND status = 'Active'`
    ).run(row.organization_id, row.covering_profile_id);
    appendAuditLog(
      db,
      row.organization_id,
      null,
      'System Scheduler',
      'TEMPORARY_COVERAGE_EXPIRED',
      'temporary_coverage',
      row.id,
      { handoverId: row.handover_id, expiredAt: nowIso }
    );
  }
  return rows.length;
}

export function computeHandoverReadiness(
  db: DatabaseSync,
  organizationId: string,
  handoverId: string
): ReadinessBreakdown {
  const handover = db
    .prepare(`SELECT * FROM handovers WHERE id = ? AND organization_id = ?`)
    .get(handoverId, organizationId) as
    | {
        id: string;
        owner_profile_id: string;
        recipient_profile_id: string | null;
        reviewer_profile_id?: string | null;
        approver_profile_id?: string | null;
        capsule_ids_json: string;
        responsibility_ids_json?: string;
        capsule_snapshots_json?: string;
        mode: string;
        status: string;
      }
    | undefined;

  if (!handover) {
    throw new Error('Handover not found in organization');
  }

  const profiles = db
    .prepare(`SELECT id, nickname, member_code, department_id, clearance FROM profiles WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    nickname: string;
    member_code: string;
    department_id: string | null;
    clearance: ClearanceLevel;
  }>;
  const profileMap = new Map(profiles.map((p) => [p.id, p]));

  const capsuleIds = JSON.parse(handover.capsule_ids_json || '[]') as string[];
  const explicitRespIds = JSON.parse(handover.responsibility_ids_json || '[]') as string[];
  const pinnedSnapshots = JSON.parse(handover.capsule_snapshots_json || '[]') as Array<{
    capsuleId: string;
    version: number;
  }>;
  const snapshotMap = new Map(pinnedSnapshots.map((s) => [s.capsuleId, s.version]));

  const capsules = capsuleIds.length
    ? (db
        .prepare(
          `SELECT * FROM responsibility_capsules WHERE organization_id = ? AND id IN (${capsuleIds
            .map(() => '?')
            .join(',')})`
        )
        .all(organizationId, ...capsuleIds) as Array<{
        id: string;
        title: string;
        responsibility_id: string;
        instructions: string;
        approved_contacts_json: string;
        evidence_state: string;
        freshness_status: string;
        access_policy: ClearanceLevel;
        successor_profile_id: string | null;
        version: number;
      }>)
    : (db
        .prepare(
          `SELECT * FROM responsibility_capsules WHERE organization_id = ? AND owner_profile_id = ?`
        )
        .all(organizationId, handover.owner_profile_id) as Array<{
        id: string;
        title: string;
        responsibility_id: string;
        instructions: string;
        approved_contacts_json: string;
        evidence_state: string;
        freshness_status: string;
        access_policy: ClearanceLevel;
        successor_profile_id: string | null;
        version: number;
      }>);

  const respIds = Array.from(new Set([...explicitRespIds, ...capsules.map((c) => c.responsibility_id)]));
  const pinnedCapsules = capsules.map((c) => ({
    capsuleId: c.id,
    version: snapshotMap.get(c.id) ?? c.version,
  }));

  // 1. Knowledge completeness (20%)
  let knowledgePts = 0;
  const outdatedCapsules = capsules.filter((c) => c.freshness_status === 'Outdated');
  const staleSnapshots = capsules.filter((c) => {
    const pinnedVer = snapshotMap.get(c.id);
    return pinnedVer !== undefined && pinnedVer !== c.version;
  });
  if (capsules.length > 0) {
    const completeCaps = capsules.filter(
      (c) =>
        c.instructions.trim().length > 30 &&
        JSON.parse(c.approved_contacts_json || '[]').length > 0 &&
        c.freshness_status !== 'Outdated'
    ).length;
    knowledgePts = Math.round((completeCaps / capsules.length) * 100);
  }

  // 2. Evidence verification (15%)
  let evidencePts = 0;
  if (capsules.length > 0) {
    const verifiedCaps = capsules.filter((c) => c.evidence_state === 'Verified').length;
    const attachedCaps = capsules.filter(
      (c) => c.evidence_state === 'Evidence attached' || c.evidence_state === 'Under review'
    ).length;
    evidencePts = Math.round(((verifiedCaps + attachedCaps * 0.5) / capsules.length) * 100);
  }

  // 3. Dependency coverage (15%) & critical blockers
  const deps = db
    .prepare(`SELECT * FROM dependencies WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    source_id: string;
    target_id: string;
    dependency_kind: string;
    is_critical: number;
    status: string;
  }>;
  const relevantDeps = deps.filter(
    (d) => respIds.includes(d.source_id) || respIds.includes(d.target_id)
  );
  const unresolvedCriticalDeps = relevantDeps.filter(
    (d) => d.is_critical === 1 && d.status !== 'Resolved' && d.status !== 'Verified'
  );
  let depPts = 100;
  if (relevantDeps.length > 0) {
    const covered = relevantDeps.filter(
      (d) => d.status === 'Verified' || d.status === 'Resolved'
    ).length;
    depPts = Math.round((covered / relevantDeps.length) * 100);
    if (unresolvedCriticalDeps.length > 0) {
      depPts = Math.max(15, depPts - unresolvedCriticalDeps.length * 25);
    }
  }

  // 4. Resource & permission readiness (15%) — bound strictly to successor + handover/capsule records
  const successorProfile = handover.recipient_profile_id
    ? profileMap.get(handover.recipient_profile_id)
    : undefined;
  const resources = db
    .prepare(`SELECT id, responsibility_id, name, clearance FROM resources WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    responsibility_id: string | null;
    name: string;
    clearance: ClearanceLevel;
  }>;
  const neededResources = resources.filter(
    (r) => r.responsibility_id && respIds.includes(r.responsibility_id)
  );

  const restrictedCapsOrRes =
    capsules.some((c) => CLEARANCE_RANK[c.access_policy] >= CLEARANCE_RANK['Department-restricted']) ||
    neededResources.some((r) => CLEARANCE_RANK[r.clearance] >= CLEARANCE_RANK['Department-restricted']);

  let hasBoundAccess = false;
  if (handover.recipient_profile_id) {
    const hasHandoverPassport = hasPassportForRecord(
      db,
      organizationId,
      handover.recipient_profile_id,
      'handover',
      handover.id,
      'read'
    );
    const hasCapsulePassports =
      capsules.length > 0 &&
      capsules.every((c) =>
        hasPassportForRecord(
          db,
          organizationId,
          handover.recipient_profile_id!,
          'responsibility_capsule',
          c.id,
          'read'
        )
      );
    const hasResourcePassports =
      neededResources.length > 0 &&
      neededResources.every((r) =>
        hasPassportForRecord(
          db,
          organizationId,
          handover.recipient_profile_id!,
          'resource',
          r.id,
          'read'
        )
      );
    hasBoundAccess = hasHandoverPassport || hasCapsulePassports || hasResourcePassports;
  }

  let permPts = 25;
  let missingBoundPassport = false;
  if (handover.recipient_profile_id) {
    if (!restrictedCapsOrRes && neededResources.length === 0) {
      permPts = 95;
    } else if (hasBoundAccess) {
      permPts = 100;
    } else {
      permPts = 45;
      missingBoundPassport = true;
    }
  }

  // 5. Successor practical capability (25%) — evaluated strictly for assigned successor against pinned/current capsule versions
  const verTasks = capsules.length
    ? (db
        .prepare(
          `SELECT * FROM verification_tasks WHERE organization_id = ? AND capsule_id IN (${capsules
            .map(() => '?')
            .join(',')})`
        )
        .all(organizationId, ...capsules.map((c) => c.id)) as Array<{
        id: string;
        capsule_id: string;
        capsule_version: number;
        successor_profile_id: string | null;
        is_mandatory: number;
        status: string;
        reopen_reason: string | null;
      }>)
    : [];

  const relevantVerTasks = verTasks.filter(
    (v) =>
      !handover.recipient_profile_id ||
      !v.successor_profile_id ||
      v.successor_profile_id === handover.recipient_profile_id
  );

  const verResults = handover.recipient_profile_id
    ? (db
        .prepare(
          `SELECT verification_task_id, successor_profile_id, reviewer_profile_id, passed
           FROM verification_results
           WHERE organization_id = ? AND successor_profile_id = ? AND passed = 1`
        )
        .all(organizationId, handover.recipient_profile_id) as Array<{
        verification_task_id: string;
        successor_profile_id: string;
        reviewer_profile_id: string | null;
        passed: number;
      }>)
    : [];

  const capVersionMap = new Map(capsules.map((c) => [c.id, snapshotMap.get(c.id) ?? c.version]));
  const isTaskIndependentlyPassed = (v: (typeof relevantVerTasks)[number]) => {
    if (v.status !== 'Passed') return false;
    const expectedVer = capVersionMap.get(v.capsule_id) ?? 1;
    if ((v.capsule_version || 1) !== expectedVer) return false;
    // Check latest passed verification_results has an independent reviewer !== successor (or seeded verified baseline)
    const matchingRes = verResults.filter((r) => r.verification_task_id === v.id);
    if (matchingRes.length === 0) {
      // Seeded passed task without separate result row only counts if v.successor_profile_id matches
      return Boolean(handover.recipient_profile_id && v.successor_profile_id === handover.recipient_profile_id);
    }
    return matchingRes.some(
      (r) => !r.reviewer_profile_id || r.reviewer_profile_id !== handover.recipient_profile_id
    );
  };

  const incompleteMandatoryVer = relevantVerTasks.filter(
    (v) => v.is_mandatory === 1 && !isTaskIndependentlyPassed(v)
  );
  const failedOrReopenedMandatory = incompleteMandatoryVer.filter(
    (v) => v.status === 'Failed' || v.status === 'Reopened'
  );
  const pendingMandatory = incompleteMandatoryVer.filter(
    (v) => v.status !== 'Failed' && v.status !== 'Reopened'
  );

  let capPts = 0;
  if (!handover.recipient_profile_id) {
    capPts = 0;
  } else if (relevantVerTasks.length > 0) {
    const passedCount = relevantVerTasks.filter(isTaskIndependentlyPassed).length;
    capPts = Math.round((passedCount / relevantVerTasks.length) * 100);
  } else {
    capPts = 40;
  }

  // 6. Risk resolution (10%)
  const openRisks = db
    .prepare(`SELECT * FROM risks WHERE organization_id = ? AND status = 'Open'`)
    .all(organizationId) as Array<{ responsibility_id: string | null; severity: string }>;
  const relevantRisks = openRisks.filter(
    (r) => !r.responsibility_id || respIds.includes(r.responsibility_id)
  );
  const riskPts = Math.max(0, 100 - relevantRisks.length * 25);

  // Approvals check
  const approvals = db
    .prepare(
      `SELECT id, approver_role, approver_profile_id, status FROM approvals WHERE organization_id = ? AND entity_type = 'handover' AND entity_id = ?`
    )
    .all(organizationId, handover.id) as Array<{
    id: string;
    approver_role: string;
    approver_profile_id: string | null;
    status: string;
  }>;
  const pendingApprovals = approvals.filter((a) => a.status !== 'Approved');

  const ownerProfile = profileMap.get(handover.owner_profile_id);
  const reviewerProfile = handover.reviewer_profile_id
    ? profileMap.get(handover.reviewer_profile_id)
    : undefined;

  const blockersDetailed: ReadinessBlockerDetail[] = [];

  if (!handover.recipient_profile_id) {
    blockersDetailed.push({
      code: 'MISSING_SUCCESSOR',
      message: 'No successor assigned to this handover.',
      resolverRole: 'Handover Owner / Manager',
      resolverName: ownerProfile?.nickname || 'Owner',
    });
  }
  if (capsules.length === 0) {
    blockersDetailed.push({
      code: 'EMPTY_SCOPE',
      message: 'No Responsibility Capsules pinned to handover scope.',
      resolverRole: 'Handover Owner',
      resolverName: ownerProfile?.nickname || 'Owner',
    });
  }
  if (staleSnapshots.length > 0) {
    blockersDetailed.push({
      code: 'STALE_CAPSULE_SNAPSHOT',
      message: `${staleSnapshots.length} pinned capsule(s) updated since handover share — successor re-verification required.`,
      resolverRole: 'Independent Reviewer',
      resolverName: reviewerProfile?.nickname || 'Manager / Transition Admin',
    });
  }
  if (unresolvedCriticalDeps.length > 0) {
    blockersDetailed.push({
      code: 'CRITICAL_DEPENDENCY',
      message: `${unresolvedCriticalDeps.length} critical dependency (${unresolvedCriticalDeps.map((d) => d.dependency_kind).join(', ')}) unverified or unresolved.`,
      resolverRole: 'Owner / Platform Manager',
      resolverName: ownerProfile?.nickname || 'Manager',
    });
  }
  if (missingBoundPassport) {
    blockersDetailed.push({
      code: 'MISSING_ACCESS_PASSPORT',
      message: `Successor ${successorProfile?.nickname || ''} lacks an active, non-expired Access Passport bound to this handover or its protected capsules.`,
      resolverRole: 'Manager / Organization Admin',
      resolverName: 'Manager or Admin',
    });
  }
  if (failedOrReopenedMandatory.length > 0) {
    blockersDetailed.push({
      code: 'FAILED_OR_REOPENED_VERIFICATION',
      message: `${failedOrReopenedMandatory.length} mandatory verification check(s) failed or reopened.`,
      resolverRole: 'Successor + Independent Reviewer',
      resolverName: `${successorProfile?.nickname || 'Successor'} -> ${reviewerProfile?.nickname || 'Reviewer'}`,
    });
  } else if (pendingMandatory.length > 0) {
    blockersDetailed.push({
      code: 'PENDING_MANDATORY_VERIFICATION',
      message: `${pendingMandatory.length} mandatory successor verification check(s) awaiting independent reviewer pass.`,
      resolverRole: 'Independent Reviewer (cannot be successor)',
      resolverName: reviewerProfile?.nickname || 'Manager / Transition Admin',
    });
  }
  if (outdatedCapsules.length > 0) {
    blockersDetailed.push({
      code: 'OUTDATED_CAPSULE',
      message: `${outdatedCapsules.length} capsule(s) marked Outdated — verify current instructions before sign-off.`,
      resolverRole: 'Handover Owner / Reviewer',
      resolverName: ownerProfile?.nickname || 'Owner',
    });
  }
  if (pendingApprovals.length > 0) {
    const firstApp = pendingApprovals[0];
    const appName = firstApp.approver_profile_id
      ? profileMap.get(firstApp.approver_profile_id)?.nickname || firstApp.approver_role
      : firstApp.approver_role;
    blockersDetailed.push({
      code: 'PENDING_APPROVAL',
      message: `${pendingApprovals.length} mandatory ${firstApp.approver_role} approval(s) pending.`,
      resolverRole: firstApp.approver_role,
      resolverName: appName,
    });
  }

  const weighted = Math.round(
    knowledgePts * 0.2 +
      evidencePts * 0.15 +
      depPts * 0.15 +
      permPts * 0.15 +
      capPts * 0.25 +
      riskPts * 0.1
  );

  let band: ReadinessBreakdown['band'] = 'Critical';
  if (weighted >= 85) band = 'Eligible for approval';
  else if (weighted >= 80) band = 'Nearly ready';
  else if (weighted >= 60) band = 'In progress';
  else if (weighted >= 40) band = 'High risk';

  const blockers = blockersDetailed.map((b) => `${b.message} (Resolve via: ${b.resolverName})`);
  const eligibleForApproval = weighted >= 85 && blockersDetailed.length === 0;

  return {
    score: weighted,
    band,
    eligibleForApproval,
    blockers,
    blockersDetailed,
    successorProfileId: handover.recipient_profile_id,
    pinnedCapsules,
    components: {
      knowledgeCompleteness: { score: knowledgePts, weight: 20 },
      evidenceVerification: { score: evidencePts, weight: 15 },
      dependencyCoverage: { score: depPts, weight: 15 },
      resourcePermissionReadiness: { score: permPts, weight: 15 },
      successorCapability: { score: capPts, weight: 25 },
      riskResolution: { score: riskPts, weight: 10 },
    },
  };
}

export function transitionHandoverState(
  db: DatabaseSync,
  ctx: AuthenticatedContext,
  handoverId: string,
  action: string,
  note?: string
): {
  statusCode: number;
  ok: boolean;
  error?: string;
  status?: HandoverStatus;
  alreadyCompleted?: boolean;
  blockers?: string[];
  blockersDetailed?: ReadinessBlockerDetail[];
} {
  const handover = db
    .prepare(`SELECT * FROM handovers WHERE id = ? AND organization_id = ?`)
    .get(handoverId, ctx.organizationId) as
    | {
        id: string;
        organization_id: string;
        handover_code: string;
        title: string;
        handover_type: string;
        mode: string;
        duration_label: string;
        owner_profile_id: string;
        recipient_profile_id: string | null;
        reviewer_profile_id: string | null;
        approver_profile_id: string | null;
        escalation_profile_id: string | null;
        coverage_start_at: string | null;
        coverage_end_at: string | null;
        capsule_ids_json: string;
        responsibility_ids_json: string;
        task_ids_json: string;
        capsule_snapshots_json: string;
        status: HandoverStatus;
      }
    | undefined;

  if (!handover) {
    return { statusCode: 404, ok: false, error: 'Handover not found in organization.' };
  }

  const isOwner = handover.owner_profile_id === ctx.profile.id;
  const isRecipient = handover.recipient_profile_id === ctx.profile.id;
  const isAdminOrMgr = isManagerOrAbove(ctx.role);
  const nowIso = new Date().toISOString();

  if (action === 'complete' && handover.status === 'Completed') {
    return { statusCode: 200, ok: true, status: 'Completed', alreadyCompleted: true };
  }

  if (handover.status === 'Completed' || handover.status === 'Cancelled' || handover.status === 'Rejected') {
    return {
      statusCode: 409,
      ok: false,
      error: `Handover is already in terminal state "${handover.status}".`,
    };
  }

  let nextStatus: HandoverStatus = handover.status;

  if (action === 'share') {
    if (!isOwner && !isAdminOrMgr) {
      return { statusCode: 403, ok: false, error: 'Only the handover owner or manager can share this handover.' };
    }
    if (!['Draft', 'Clarification Requested', 'Changes Requested', 'Declined'].includes(handover.status)) {
      return { statusCode: 409, ok: false, error: `Cannot share handover from status "${handover.status}".` };
    }
    if (!handover.recipient_profile_id) {
      return { statusCode: 400, ok: false, error: 'Assign a successor recipient before sharing.' };
    }
    const capIds = JSON.parse(handover.capsule_ids_json || '[]') as string[];
    if (capIds.length === 0) {
      return { statusCode: 400, ok: false, error: 'Select at least one Responsibility Capsule before sharing.' };
    }
    // Pin current capsule versions
    const caps = db
      .prepare(
        `SELECT id, version FROM responsibility_capsules WHERE organization_id = ? AND id IN (${capIds
          .map(() => '?')
          .join(',')})`
      )
      .all(ctx.organizationId, ...capIds) as Array<{ id: string; version: number }>;
    const snapshots = caps.map((c) => ({ capsuleId: c.id, version: c.version }));
    db.prepare(`UPDATE handovers SET capsule_snapshots_json = ? WHERE id = ? AND organization_id = ?`).run(
      JSON.stringify(snapshots),
      handoverId,
      ctx.organizationId
    );
    nextStatus = 'Shared';
  } else if (action === 'accept') {
    if (!isRecipient && !isAdminRole(ctx.role)) {
      return { statusCode: 403, ok: false, error: 'Only the designated successor can accept this handover.' };
    }
    if (!['Shared', 'Clarification Requested'].includes(handover.status)) {
      return { statusCode: 409, ok: false, error: `Cannot accept handover from status "${handover.status}".` };
    }
    nextStatus = 'Accepted';
  } else if (action === 'decline') {
    if (!isRecipient) {
      return { statusCode: 403, ok: false, error: 'Only the designated successor can decline this handover.' };
    }
    if (!['Shared', 'Clarification Requested'].includes(handover.status)) {
      return { statusCode: 409, ok: false, error: `Cannot decline handover from status "${handover.status}".` };
    }
    nextStatus = 'Declined';
  } else if (action === 'clarify') {
    if (!isRecipient && !isOwner && !isAdminOrMgr) {
      return { statusCode: 403, ok: false, error: 'Not authorized to request clarification on this handover.' };
    }
    if (!['Shared', 'Accepted', 'Evidence Submitted', 'Reviewed', 'Pending Review'].includes(handover.status)) {
      return { statusCode: 409, ok: false, error: `Cannot request clarification from status "${handover.status}".` };
    }
    nextStatus = 'Clarification Requested';
  } else if (action === 'submit_evidence') {
    if (!isRecipient && !isOwner && !isAdminRole(ctx.role)) {
      return { statusCode: 403, ok: false, error: 'Only the assigned successor or owner can submit handover evidence.' };
    }
    if (!['Accepted', 'Clarification Requested', 'Changes Requested'].includes(handover.status)) {
      return { statusCode: 409, ok: false, error: `Handover must be Accepted before submitting evidence (current: "${handover.status}").` };
    }
    nextStatus = 'Evidence Submitted';
  } else if (action === 'review_pass' || action === 'review_request_changes') {
    if (isRecipient) {
      return { statusCode: 403, ok: false, error: 'Successor cannot self-review their own handover evidence.' };
    }
    if (!isAdminOrMgr && ctx.profile.id !== handover.reviewer_profile_id && !isOwner) {
      return { statusCode: 403, ok: false, error: 'Only an independent reviewer, manager, or owner can review handover evidence.' };
    }
    if (!['Evidence Submitted', 'Pending Review', 'Accepted'].includes(handover.status)) {
      return { statusCode: 409, ok: false, error: `Cannot review handover from status "${handover.status}".` };
    }
    nextStatus = action === 'review_pass' ? 'Reviewed' : 'Changes Requested';
    if (action === 'review_pass') {
      db.prepare(`UPDATE handovers SET reviewer_profile_id = ? WHERE id = ? AND organization_id = ?`).run(
        ctx.profile.id,
        handoverId,
        ctx.organizationId
      );
    }
  } else if (action === 'approve' || action === 'reject') {
    if (isRecipient) {
      return { statusCode: 403, ok: false, error: 'Successor cannot approve their own handover.' };
    }
    if (!isAdminOrMgr && ctx.profile.id !== handover.approver_profile_id) {
      return { statusCode: 403, ok: false, error: 'Approval requires Manager, Transition Admin, or Organization Admin role.' };
    }
    if (!['Reviewed', 'Pending Review', 'Evidence Submitted'].includes(handover.status)) {
      return { statusCode: 409, ok: false, error: `Handover must be Reviewed before approval (current: "${handover.status}").` };
    }
    if (action === 'reject') {
      nextStatus = 'Rejected';
      db.prepare(
        `UPDATE approvals SET status = 'Rejected', approver_profile_id = ?, comment = ?, decided_at = ?
         WHERE entity_type = 'handover' AND entity_id = ? AND organization_id = ?`
      ).run(ctx.profile.id, note || 'Rejected during review', nowIso, handoverId, ctx.organizationId);
    } else {
      const readiness = computeHandoverReadiness(db, ctx.organizationId, handoverId);
      // Allow emergency gate approval if only PENDING_APPROVAL blocker remains, OR require non-approval blockers resolved before Approved
      const nonApprovalBlockers = readiness.blockersDetailed.filter((b) => b.code !== 'PENDING_APPROVAL');
      if (nonApprovalBlockers.length > 0 || readiness.score < 85) {
        return {
          statusCode: 409,
          ok: false,
          error: `Approval blocked: readiness is ${readiness.score}/100 (requires >=85) and ${nonApprovalBlockers.length} blocker(s) remain.`,
          blockers: nonApprovalBlockers.map((b) => `${b.message} (Resolve via: ${b.resolverName})`),
          blockersDetailed: nonApprovalBlockers,
        };
      }
      db.prepare(
        `UPDATE approvals SET status = 'Approved', approver_profile_id = ?, comment = ?, decided_at = ?
         WHERE entity_type = 'handover' AND entity_id = ? AND organization_id = ?`
      ).run(ctx.profile.id, note || 'Approved', nowIso, handoverId, ctx.organizationId);
      db.prepare(`UPDATE handovers SET approver_profile_id = ?, approved_at = ? WHERE id = ? AND organization_id = ?`).run(
        ctx.profile.id,
        nowIso,
        handoverId,
        ctx.organizationId
      );
      nextStatus = 'Approved';
    }
  } else if (action === 'cancel') {
    if (!isOwner && !isAdminRole(ctx.role)) {
      return { statusCode: 403, ok: false, error: 'Only the owner or an admin can cancel a handover.' };
    }
    nextStatus = 'Cancelled';
  } else if (action === 'complete') {
    if (isRecipient) {
      return { statusCode: 403, ok: false, error: 'Successor cannot self-complete a handover without manager/owner sign-off.' };
    }
    if (!isOwner && !isAdminOrMgr) {
      return { statusCode: 403, ok: false, error: 'Only the handover owner, manager, or admin can complete the transfer.' };
    }
    if (handover.status !== 'Approved') {
      return {
        statusCode: 409,
        ok: false,
        error: `Handover must reach "Approved" before completion (current status: "${handover.status}").`,
      };
    }

    const readiness = computeHandoverReadiness(db, ctx.organizationId, handoverId);
    if (!readiness.eligibleForApproval) {
      return {
        statusCode: 409,
        ok: false,
        error: 'Handover blocked from completion due to readiness threshold or active blockers.',
        blockers: readiness.blockers,
        blockersDetailed: readiness.blockersDetailed,
      };
    }

    const atomicResult = completeHandoverTransaction(db, ctx, handover, readiness, note);
    return atomicResult;
  } else {
    return { statusCode: 400, ok: false, error: `Unsupported handover action "${action}".` };
  }

  db.prepare(`UPDATE handovers SET status = ?, updated_at = ? WHERE id = ? AND organization_id = ?`).run(
    nextStatus,
    nowIso,
    handoverId,
    ctx.organizationId
  );
  db.prepare(
    `UPDATE handover_recipients SET status = ?, clarification_note = COALESCE(?, clarification_note), responded_at = ?
     WHERE handover_id = ? AND organization_id = ?`
  ).run(nextStatus, note || null, nowIso, handoverId, ctx.organizationId);

  db.prepare(
    `INSERT INTO handover_events (id, organization_id, handover_id, actor_profile_id, event_type, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    ctx.organizationId,
    handoverId,
    ctx.profile.id,
    `STATUS_${nextStatus.toUpperCase().replace(/\s+/g, '_')}`,
    note || `Transitioned to ${nextStatus}`,
    nowIso
  );

  appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'HANDOVER_STATE_CHANGED', 'handover', handoverId, {
    action,
    previousStatus: handover.status,
    nextStatus,
  });

  return { statusCode: 200, ok: true, status: nextStatus };
}

function parseDurationDays(label: string): number {
  const match = label.match(/(\d+)/);
  if (!match) return 14;
  return Math.max(1, Math.min(365, Number(match[1])));
}

export function completeHandoverTransaction(
  db: DatabaseSync,
  ctx: AuthenticatedContext,
  handover: {
    id: string;
    organization_id: string;
    handover_code: string;
    handover_type: string;
    duration_label: string;
    owner_profile_id: string;
    recipient_profile_id: string | null;
    escalation_profile_id: string | null;
    coverage_start_at: string | null;
    coverage_end_at: string | null;
    capsule_ids_json: string;
    responsibility_ids_json: string;
    task_ids_json: string;
    status: HandoverStatus;
  },
  readiness: ReadinessBreakdown,
  note?: string
): {
  statusCode: number;
  ok: boolean;
  error?: string;
  status?: HandoverStatus;
  alreadyCompleted?: boolean;
} {
  if (!handover.recipient_profile_id) {
    return { statusCode: 409, ok: false, error: 'Cannot complete handover without an assigned successor.' };
  }

  const nowIso = new Date().toISOString();
  const capIds = JSON.parse(handover.capsule_ids_json || '[]') as string[];
  const explicitRespIds = JSON.parse(handover.responsibility_ids_json || '[]') as string[];
  const explicitTaskIds = JSON.parse(handover.task_ids_json || '[]') as string[];

  db.exec('BEGIN IMMEDIATE;');
  try {
    const freshRow = db
      .prepare(`SELECT status FROM handovers WHERE id = ? AND organization_id = ?`)
      .get(handover.id, ctx.organizationId) as { status: string } | undefined;

    if (!freshRow) {
      db.exec('ROLLBACK;');
      return { statusCode: 404, ok: false, error: 'Handover not found.' };
    }
    if (freshRow.status === 'Completed') {
      db.exec('ROLLBACK;');
      return { statusCode: 200, ok: true, status: 'Completed', alreadyCompleted: true };
    }

    // Gather responsibilities linked to capsules + explicit responsibilityIds
    const capRespRows = capIds.length
      ? (db
          .prepare(
            `SELECT responsibility_id FROM responsibility_capsules WHERE organization_id = ? AND id IN (${capIds
              .map(() => '?')
              .join(',')})`
          )
          .all(ctx.organizationId, ...capIds) as Array<{ responsibility_id: string }>)
      : [];
    const respIds = Array.from(new Set([...explicitRespIds, ...capRespRows.map((r) => r.responsibility_id)]));

    if (handover.handover_type === 'Permanent') {
      // Permanent handover atomically reassigns responsibilities, capsules, and open tasks to successor
      for (const rId of respIds) {
        db.prepare(
          `UPDATE responsibilities SET owner_profile_id = ? WHERE id = ? AND organization_id = ?`
        ).run(handover.recipient_profile_id, rId, ctx.organizationId);
        db.prepare(
          `INSERT INTO successor_assignments (id, organization_id, responsibility_id, successor_profile_id, assigned_by_profile_id, is_temporary, status, created_at)
           VALUES (?, ?, ?, ?, ?, 0, 'Completed', ?)`
        ).run(crypto.randomUUID(), ctx.organizationId, rId, handover.recipient_profile_id, ctx.profile.id, nowIso);
      }
      for (const cId of capIds) {
        db.prepare(
          `UPDATE responsibility_capsules SET owner_profile_id = ?, updated_at = ? WHERE id = ? AND organization_id = ?`
        ).run(handover.recipient_profile_id, nowIso, cId, ctx.organizationId);
      }
      if (explicitTaskIds.length > 0) {
        for (const tId of explicitTaskIds) {
          db.prepare(
            `UPDATE tasks SET owner_profile_id = ? WHERE id = ? AND organization_id = ? AND status != 'Completed'`
          ).run(handover.recipient_profile_id, tId, ctx.organizationId);
        }
      } else if (respIds.length > 0) {
        db.prepare(
          `UPDATE tasks SET owner_profile_id = ? WHERE organization_id = ? AND status != 'Completed' AND responsibility_id IN (${respIds
            .map(() => '?')
            .join(',')})`
        ).run(handover.recipient_profile_id, ctx.organizationId, ...respIds);
      }
    } else {
      // Temporary handover preserves owner and creates a scheduled temporary_coverages record
      const startsAt = handover.coverage_start_at || nowIso;
      const endsAt =
        handover.coverage_end_at ||
        new Date(Date.now() + parseDurationDays(handover.duration_label) * 86400000).toISOString();
      db.prepare(
        `INSERT INTO temporary_coverages (id, organization_id, handover_id, owner_profile_id, covering_profile_id, escalation_profile_id, responsibility_ids_json, starts_at, ends_at, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)`
      ).run(
        `cov_${crypto.randomUUID()}`,
        ctx.organizationId,
        handover.id,
        handover.owner_profile_id,
        handover.recipient_profile_id,
        handover.escalation_profile_id || ctx.profile.id,
        JSON.stringify(respIds),
        startsAt,
        endsAt,
        nowIso
      );
      for (const rId of respIds) {
        db.prepare(
          `INSERT INTO successor_assignments (id, organization_id, responsibility_id, successor_profile_id, assigned_by_profile_id, is_temporary, status, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 'Active', ?)`
        ).run(crypto.randomUUID(), ctx.organizationId, rId, handover.recipient_profile_id, ctx.profile.id, nowIso);
      }
    }

    db.prepare(
      `UPDATE handovers SET status = 'Completed', completed_at = ?, completed_by_profile_id = ?, updated_at = ?
       WHERE id = ? AND organization_id = ?`
    ).run(nowIso, ctx.profile.id, nowIso, handover.id, ctx.organizationId);

    db.prepare(
      `UPDATE handover_recipients SET status = 'Completed', responded_at = ?
       WHERE handover_id = ? AND organization_id = ?`
    ).run(nowIso, handover.id, ctx.organizationId);

    db.prepare(
      `INSERT INTO readiness_scores (id, organization_id, handover_id, score, band, breakdown_json, blockers_json, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      ctx.organizationId,
      handover.id,
      readiness.score,
      readiness.band,
      JSON.stringify(readiness.components),
      JSON.stringify(readiness.blockers),
      nowIso
    );

    db.prepare(
      `INSERT INTO handover_events (id, organization_id, handover_id, actor_profile_id, event_type, note, created_at)
       VALUES (?, ?, ?, ?, 'STATUS_COMPLETED', ?, ?)`
    ).run(
      crypto.randomUUID(),
      ctx.organizationId,
      handover.id,
      ctx.profile.id,
      note ||
        `${handover.handover_type} handover completed atomically (${handover.handover_type === 'Permanent' ? 'ownership reassigned' : 'temporary coverage scheduled'}).`,
      nowIso
    );

    appendAuditLog(
      db,
      ctx.organizationId,
      ctx.userId,
      ctx.profile.nickname,
      'HANDOVER_COMPLETED',
      'handover',
      handover.id,
      {
        handoverCode: handover.handover_code,
        handoverType: handover.handover_type,
        reassignedResponsibilities: handover.handover_type === 'Permanent' ? respIds.length : 0,
        score: readiness.score,
      }
    );

    db.exec('COMMIT;');
    return { statusCode: 200, ok: true, status: 'Completed' };
  } catch (err) {
    db.exec('ROLLBACK;');
    return { statusCode: 500, ok: false, error: (err as Error).message };
  }
}

export function runNegativeSpaceEngine(db: DatabaseSync, organizationId: string) {
  const responsibilities = db
    .prepare(`SELECT * FROM responsibilities WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    title: string;
    owner_profile_id: string | null;
    backup_profile_id: string | null;
  }>;
  const capsules = db
    .prepare(`SELECT * FROM responsibility_capsules WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    responsibility_id: string;
    instructions: string;
    approved_contacts_json: string;
    evidence_state: string;
    freshness_status: string;
  }>;
  const decisions = db
    .prepare(`SELECT responsibility_id FROM decisions WHERE organization_id = ?`)
    .all(organizationId) as Array<{ responsibility_id: string | null }>;
  const resources = db
    .prepare(`SELECT responsibility_id FROM resources WHERE organization_id = ?`)
    .all(organizationId) as Array<{ responsibility_id: string | null }>;
  const deps = db
    .prepare(`SELECT * FROM dependencies WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    source_id: string;
    target_id: string;
    is_critical: number;
    status: string;
  }>;

  const detected: Array<{
    responsibilityId: string;
    responsibilityTitle: string;
    category: string;
    description: string;
    detectionSource: 'confirmed';
    severity: 'Critical' | 'High' | 'Medium';
    suggestedQuestion: string;
  }> = [];

  for (const r of responsibilities) {
    if (!r.owner_profile_id) {
      detected.push({
        responsibilityId: r.id,
        responsibilityTitle: r.title,
        category: 'missing owner',
        description: `Responsibility "${r.title}" has no primary owner assigned.`,
        detectionSource: 'confirmed',
        severity: 'Critical',
        suggestedQuestion: `Who is the accountable primary owner for "${r.title}"?`,
      });
    }
    if (!r.backup_profile_id) {
      detected.push({
        responsibilityId: r.id,
        responsibilityTitle: r.title,
        category: 'single-person dependency',
        description: `"${r.title}" has no designated backup owner (Single Point of Failure).`,
        detectionSource: 'confirmed',
        severity: 'Critical',
        suggestedQuestion: `Which teammate has overlapping clearance to serve as backup for "${r.title}"?`,
      });
    }

    const cap = capsules.find((c) => c.responsibility_id === r.id);
    if (!cap || cap.instructions.trim().length < 40) {
      detected.push({
        responsibilityId: r.id,
        responsibilityTitle: r.title,
        category: 'procedure',
        description: `Missing or incomplete operational runbook in Responsibility Capsule for "${r.title}".`,
        detectionSource: 'confirmed',
        severity: 'High',
        suggestedQuestion: `What are the step-by-step execution instructions and failure recovery steps for "${r.title}"?`,
      });
    }
    if (cap) {
      const contacts = JSON.parse(cap.approved_contacts_json || '[]') as unknown[];
      if (contacts.length === 0) {
        detected.push({
          responsibilityId: r.id,
          responsibilityTitle: r.title,
          category: 'contact',
          description: `No approved escalation contacts recorded for "${r.title}".`,
          detectionSource: 'confirmed',
          severity: 'Medium',
          suggestedQuestion: `Which external or internal contacts are authorized for escalations on "${r.title}"?`,
        });
      }
      if (cap.evidence_state === 'Unverified' || cap.evidence_state === 'Outdated') {
        detected.push({
          responsibilityId: r.id,
          responsibilityTitle: r.title,
          category: cap.evidence_state === 'Outdated' ? 'outdated' : 'evidence',
          description: `Evidence for "${r.title}" is currently ${cap.evidence_state}.`,
          detectionSource: 'confirmed',
          severity: 'High',
          suggestedQuestion: `What verifiable proof or recent log confirms the instructions for "${r.title}" still work?`,
        });
      }
    }

    const hasDecision = decisions.some((d) => d.responsibility_id === r.id);
    if (!hasDecision) {
      detected.push({
        responsibilityId: r.id,
        responsibilityTitle: r.title,
        category: 'decision',
        description: `No historical decision reasoning recorded in Organizational Black Box for "${r.title}".`,
        detectionSource: 'confirmed',
        severity: 'Medium',
        suggestedQuestion: `Why was the current workflow chosen for "${r.title}" and what alternatives failed previously?`,
      });
    }

    const hasResource = resources.some((res) => res.responsibility_id === r.id);
    if (!hasResource) {
      detected.push({
        responsibilityId: r.id,
        responsibilityTitle: r.title,
        category: 'resource',
        description: `No system, repository, or secret-reference resource linked to "${r.title}".`,
        detectionSource: 'confirmed',
        severity: 'Medium',
        suggestedQuestion: `Which systems or secret-manager references does a successor need access to for "${r.title}"?`,
      });
    }

    const unresolvedDep = deps.find(
      (d) => (d.source_id === r.id || d.target_id === r.id) && d.is_critical === 1 && d.status !== 'Verified' && d.status !== 'Resolved'
    );
    if (unresolvedDep) {
      detected.push({
        responsibilityId: r.id,
        responsibilityTitle: r.title,
        category: 'dependency',
        description: `Critical dependency linked to "${r.title}" is unverified (${unresolvedDep.status}).`,
        detectionSource: 'confirmed',
        severity: 'Critical',
        suggestedQuestion: `How is the critical dependency on "${r.title}" mitigated if the upstream input pauses?`,
      });
    }
  }

  return detected;
}

export function runSurvivalSimulation(
  db: DatabaseSync,
  organizationId: string,
  targetProfileId: string,
  absenceType: string,
  runByProfileId: string
) {
  const target = db
    .prepare(`SELECT * FROM profiles WHERE id = ? AND organization_id = ?`)
    .get(targetProfileId, organizationId) as
    | { id: string; nickname: string; member_code: string; department_id: string | null }
    | undefined;
  if (!target) {
    throw new Error('Target member not found in organization');
  }

  const responsibilities = db
    .prepare(`SELECT * FROM responsibilities WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    title: string;
    criticality: string;
    owner_profile_id: string;
    backup_profile_id: string | null;
    clearance: string;
  }>;

  const dependencies = db
    .prepare(`SELECT * FROM dependencies WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    source_id: string;
    target_id: string;
    dependency_kind: string;
    is_critical: number;
    status: string;
  }>;

  const profiles = db
    .prepare(`SELECT id, nickname, member_code, availability_status, workload_pct FROM profiles WHERE organization_id = ?`)
    .all(organizationId) as Array<{
    id: string;
    nickname: string;
    member_code: string;
    availability_status: string;
    workload_pct: number;
  }>;

  const nowIso = new Date().toISOString();
  const activePassports = db
    .prepare(
      `SELECT holder_profile_id, target_type, target_id FROM access_passports
       WHERE organization_id = ? AND status = 'Active' AND revoked_at IS NULL AND expires_at > ?`
    )
    .all(organizationId, nowIso) as Array<{ holder_profile_id: string; target_type: string; target_id: string | null }>;

  const directResp = responsibilities.filter((r) => r.owner_profile_id === targetProfileId);
  const visited = new Set<string>(directResp.map((r) => r.id));
  const queue = directResp.map((r) => ({ id: r.id, depth: 0 }));
  const cascading: Array<{ id: string; title: string; depth: number; kind: string; status: string }> = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dep of dependencies) {
      const nextId =
        dep.source_id === current.id
          ? dep.target_id
          : dep.target_id === current.id
          ? dep.source_id
          : null;
      if (nextId && !visited.has(nextId)) {
        visited.add(nextId);
        const match = responsibilities.find((r) => r.id === nextId);
        if (match) {
          cascading.push({
            id: match.id,
            title: match.title,
            depth: current.depth + 1,
            kind: dep.dependency_kind,
            status: dep.status,
          });
          queue.push({ id: nextId, depth: current.depth + 1 });
        }
      }
    }
  }

  const backupGaps: string[] = [];
  const affectedItems = directResp.map((r) => {
    const backup = r.backup_profile_id
      ? profiles.find((p) => p.id === r.backup_profile_id)
      : null;
    const backupHasPassport = backup
      ? activePassports.some((ap) => ap.holder_profile_id === backup.id)
      : false;
    if (!backup) {
      backupGaps.push(`${r.title}: no backup owner assigned.`);
    } else if (backup.availability_status !== 'Available') {
      backupGaps.push(`${r.title}: backup ${backup.nickname} is currently "${backup.availability_status}".`);
    } else if (!backupHasPassport && (r.clearance === 'Confidential' || r.clearance === 'Department-restricted')) {
      backupGaps.push(`${r.title}: backup ${backup.nickname} lacks an active scoped Access Passport.`);
    }
    return {
      responsibilityId: r.id,
      title: r.title,
      criticality: r.criticality,
      hasBackup: Boolean(backup),
      backupNickname: backup ? `${backup.nickname} (${backup.member_code})` : null,
      riskLabel: backup ? 'Mitigated (Backup exists)' : 'Simulated Single Point of Failure',
    };
  });

  const spofCount = affectedItems.filter((a) => !a.hasBackup).length;
  const recommendations: string[] = [];
  if (spofCount > 0) {
    recommendations.push(
      `Assign verified backups for ${spofCount} unbacked responsibility item(s) held by ${target.nickname}.`
    );
  }
  if (cascading.length > 0) {
    recommendations.push(
      `Notify owners of ${cascading.length} downstream dependent workstream(s) and issue scoped Access Passports if ${absenceType} exceeds 48 hours.`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      `Backup coverage is present for ${target.nickname}; run a 15-minute Reverse Handover check before absence.`
    );
  }

  const assumptions = [
    `Scope restricted to ${directResp.length} recorded primary responsibility item(s) and ${dependencies.length} recorded dependency edge(s).`,
    `Assumes unrecorded informal dependencies or tacit chats outside ORVIX capsules are not included.`,
    `Absence type "${absenceType}" is evaluated read-only without changing active accounts, roles, or coverages.`,
  ];

  const result = {
    label: 'SIMULATED RISK — Read-only analysis (no accounts modified)',
    readOnly: true,
    target: { id: target.id, nickname: target.nickname, memberCode: target.member_code },
    absenceType,
    directCount: directResp.length,
    cascadingCount: cascading.length,
    singlePointOfFailureCount: spofCount,
    affectedResponsibilities: affectedItems,
    cascadingDependencies: cascading,
    backupGaps,
    assumptions,
    recommendations,
  };

  db.prepare(
    `INSERT INTO simulation_runs (id, organization_id, target_profile_id, absence_type, affected_count, result_json, run_by_profile_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    organizationId,
    targetProfileId,
    absenceType,
    directResp.length + cascading.length,
    JSON.stringify(result),
    runByProfileId,
    new Date().toISOString()
  );

  return result;
}

export function runTimeConstrainedKnapsack(
  tasks: Array<{
    id: string;
    title: string;
    priority: string;
    estimated_hours: number;
    owner_nickname?: string;
    isMandatory?: boolean;
    hasDependency?: boolean;
  }>,
  availableHours: number
) {
  const priorityScore: Record<string, number> = {
    Critical: 100,
    High: 70,
    Medium: 40,
    Low: 15,
  };
  const scored = tasks.map((t) => {
    const isMandatory = Boolean(t.isMandatory || t.priority === 'Critical');
    const value = (priorityScore[t.priority] ?? 30) + (t.hasDependency ? 35 : 0);
    const hours = Math.max(0.5, Number(t.estimated_hours) || 1);
    return {
      ...t,
      isMandatory,
      value,
      hours,
      ratio: Number((value / hours).toFixed(2)),
    };
  });

  // Step 1: Mandatory prerequisites first, ordered by value density; Step 2: remaining by Greedy Value-Density Heuristic
  const mandatoryItems = scored.filter((s) => s.isMandatory).sort((a, b) => b.ratio - a.ratio);
  const optionalItems = scored.filter((s) => !s.isMandatory).sort((a, b) => b.ratio - a.ratio);
  const ordered = [...mandatoryItems, ...optionalItems];

  const selected: Array<(typeof scored)[number] & { selectionReason: string }> = [];
  const deferred: Array<(typeof scored)[number] & { deferralReason: string; ownerLabel: string }> = [];
  let usedHours = 0;

  for (const item of ordered) {
    if (usedHours + item.hours <= availableHours) {
      selected.push({
        ...item,
        selectionReason: item.isMandatory
          ? 'Mandatory prerequisite scheduled first'
          : `Greedy Value-Density Heuristic (density ${item.ratio} pts/hr)`,
      });
      usedHours += item.hours;
    } else {
      deferred.push({
        ...item,
        deferralReason: `Exceeds remaining time budget (${(availableHours - usedHours).toFixed(1)}h left, needs ${item.hours}h)`,
        ownerLabel: item.owner_nickname || 'Current Owner',
      });
    }
  }

  const totalValue = scored.reduce((acc, s) => acc + s.value, 0) || 1;
  const coveredValue = selected.reduce((acc, s) => acc + s.value, 0);
  const coveragePct = Math.round((coveredValue / totalValue) * 100);
  const totalRequiredHours = scored.reduce((acc, s) => acc + s.hours, 0);

  return {
    algorithmLabel: 'Greedy Value-Density Heuristic (mandatory prerequisites scheduled first)',
    availableHours,
    totalRequiredHours,
    usedHours,
    coveragePct,
    selected,
    deferred,
    honestRiskNote:
      deferred.length > 0
        ? `Greedy Value-Density Heuristic covers ${coveragePct}% of weighted criticality (${selected.length}/${scored.length} activities within ${availableHours}h). ${deferred.length} deferred item(s) remain unhanded over and carry active operational risk.`
        : `All ${scored.length} activities fit within ${availableHours}h available.`,
  };
}

export function recommendBackups(
  db: DatabaseSync,
  organizationId: string,
  ownerProfileId: string,
  departmentId: string | null
) {
  const profiles = db
    .prepare(
      `SELECT id, member_code, nickname, job_designation, department_id, clearance, skills_json, availability_status, workload_pct, avatar_json
       FROM profiles WHERE organization_id = ? AND id != ? AND is_demo_visitor = 0`
    )
    .all(organizationId, ownerProfileId) as Array<{
    id: string;
    member_code: string;
    nickname: string;
    job_designation: string;
    department_id: string | null;
    clearance: string;
    skills_json: string;
    availability_status: string;
    workload_pct: number;
    avatar_json: string;
  }>;

  const owner = db
    .prepare(`SELECT skills_json, department_id FROM profiles WHERE id = ? AND organization_id = ?`)
    .get(ownerProfileId, organizationId) as
    | { skills_json: string; department_id: string | null }
    | undefined;

  const ownerSkills = new Set<string>(
    owner ? (JSON.parse(owner.skills_json || '[]') as string[]).map((s) => s.toLowerCase()) : []
  );

  return profiles
    .map((p) => {
      const skills = JSON.parse(p.skills_json || '[]') as string[];
      const matchingSkills = skills.filter((s) => ownerSkills.has(s.toLowerCase()));
      const sameDept = departmentId && p.department_id === departmentId ? 25 : 0;
      const availScore = p.availability_status === 'Available' ? 30 : p.availability_status === 'Busy' ? 10 : 0;
      const headroomScore = Math.max(0, Math.round((100 - p.workload_pct) * 0.25));
      const skillScore = Math.min(35, matchingSkills.length * 15);
      const totalScore = Math.min(100, sameDept + availScore + headroomScore + skillScore);

      const reasons: string[] = [];
      if (sameDept > 0) reasons.push('Same department');
      if (matchingSkills.length > 0) reasons.push(`Shared skills: ${matchingSkills.join(', ')}`);
      reasons.push(`Workload ${p.workload_pct}% (${p.availability_status})`);

      return {
        profileId: p.id,
        memberCode: p.member_code,
        nickname: p.nickname,
        jobDesignation: p.job_designation,
        clearance: p.clearance,
        workloadPct: p.workload_pct,
        availabilityStatus: p.availability_status,
        avatarJson: p.avatar_json,
        matchScore: totalScore,
        explanation: reasons.join(' · '),
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}

export function runMinimumViableContinuity(db: DatabaseSync, organizationId: string) {
  const criticalResps = db
    .prepare(
      `SELECT id, title, criticality, owner_profile_id, backup_profile_id, clearance
       FROM responsibilities WHERE organization_id = ?`
    )
    .all(organizationId) as Array<{
    id: string;
    title: string;
    criticality: string;
    owner_profile_id: string;
    backup_profile_id: string | null;
    clearance: string;
  }>;

  const profiles = db
    .prepare(`SELECT id, nickname, member_code FROM profiles WHERE organization_id = ?`)
    .all(organizationId) as Array<{ id: string; nickname: string; member_code: string }>;

  const nameMap = new Map(profiles.map((p) => [p.id, `${p.nickname} (${p.member_code})`]));
  const essentialProfiles = new Set<string>();
  const uncovered: string[] = [];
  const continuityMap: Array<{
    responsibility: string;
    criticality: string;
    assignedResponder: string;
    clearance: string;
    mandatoryCompliance: boolean;
  }> = [];

  for (const r of criticalResps) {
    const responderId = r.backup_profile_id || r.owner_profile_id;
    if (responderId) {
      essentialProfiles.add(responderId);
    } else {
      uncovered.push(r.title);
    }
    continuityMap.push({
      responsibility: r.title,
      criticality: r.criticality,
      assignedResponder: responderId ? nameMap.get(responderId) || responderId : 'Unassigned',
      clearance: r.clearance,
      mandatoryCompliance: r.criticality === 'Critical' || r.clearance === 'Confidential',
    });
  }

  return {
    minimumResponderCount: essentialProfiles.size,
    responders: Array.from(essentialProfiles).map((id) => nameMap.get(id) || id),
    uncoveredCriticalItems: uncovered,
    continuityPlan: continuityMap,
  };
}

export function triggerHandoverRegression(
  db: DatabaseSync,
  organizationId: string,
  capsuleId: string,
  reason: string,
  actorProfileId: string,
  actorNickname: string
): number {
  const capsule = db
    .prepare(`SELECT id, responsibility_id, title, version FROM responsibility_capsules WHERE id = ? AND organization_id = ?`)
    .get(capsuleId, organizationId) as
    | { id: string; responsibility_id: string; title: string; version: number }
    | undefined;
  if (!capsule) return 0;

  // Traverse direct dependencies only for affected capsules
  const deps = db
    .prepare(
      `SELECT source_id, target_id FROM dependencies WHERE organization_id = ? AND (source_id = ? OR target_id = ?)`
    )
    .all(organizationId, capsule.responsibility_id, capsule.responsibility_id) as Array<{
    source_id: string;
    target_id: string;
  }>;

  const affectedRespIds = new Set<string>([capsule.responsibility_id]);
  for (const d of deps) {
    affectedRespIds.add(d.source_id);
    affectedRespIds.add(d.target_id);
  }

  const affectedCapsules = db
    .prepare(
      `SELECT id FROM responsibility_capsules WHERE organization_id = ? AND responsibility_id IN (${Array.from(
        affectedRespIds
      )
        .map(() => '?')
        .join(',')})`
    )
    .all(organizationId, ...Array.from(affectedRespIds)) as Array<{ id: string }>;

  let reopenedCount = 0;
  for (const c of affectedCapsules) {
    const result = db
      .prepare(
        `UPDATE verification_tasks SET status = 'Reopened', reopen_reason = ?
         WHERE organization_id = ? AND capsule_id = ? AND status = 'Passed'`
      )
      .run(reason, organizationId, c.id);
    reopenedCount += Number(result.changes || 0);
  }

  if (reopenedCount > 0) {
    appendAuditLog(
      db,
      organizationId,
      actorProfileId,
      actorNickname,
      'HANDOVER_REGRESSION_REOPENED',
      'responsibility_capsule',
      capsuleId,
      { reason, reopenedCount, capsuleVersion: capsule.version }
    );
  }

  return reopenedCount;
}
