import crypto from 'node:crypto';
import type { Express, Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  clearSessionCookie,
  hashPassword,
  hashToken,
  loadAuthContext,
  rateLimit,
  setSessionCookie,
  validateNickname,
  verifyCsrf,
  verifyPassword,
} from './auth.ts';
import {
  appendAuditLog,
  canAccessClearance,
  canAccessHandover,
  computeHandoverReadiness,
  createNotification,
  expireScheduledCoverages,
  generateHandoverCode,
  generatePassportCode,
  hasPassportForRecord,
  isAdminRole,
  isManagerOrAbove,
  recommendBackups,
  runMinimumViableContinuity,
  runNegativeSpaceEngine,
  runSurvivalSimulation,
  runTimeConstrainedKnapsack,
  transitionHandoverState,
  triggerHandoverRegression,
} from './dal.ts';
import {
  approvePreparedHandover,
  executeNexusTool,
  getAiConfig,
  NEXUS_TOOL_CATALOG,
  prepareHandoverWithNexus,
} from './ai.ts';
import { buildHandoverCertificatePdf } from './pdf.ts';
import { DEMO_ORG_ID, ensureDemoOrganizationSeeded, seedTemplateSampleData } from './seed.ts';
import type {
  AccessRole,
  AuthenticatedContext,
  ClearanceLevel,
  ExperienceFamily,
  OrgTemplateKey,
} from './types.ts';

interface AuthedRequest extends Request {
  authCtx?: AuthenticatedContext;
}

const DEFAULT_AVATAR = JSON.stringify({
  presetId: 1,
  primaryColor: '#FFF21A',
  accentColor: '#A66BFF',
  bgColor: '#171717',
  expression: 'calm',
  accessory: 'visor',
});

const TEMPLATE_FAMILY_MAP: Record<OrgTemplateKey, ExperienceFamily> = {
  company: 'corporate',
  government: 'corporate',
  college: 'education',
  tech_club: 'education',
  ngo: 'education',
  startup: 'startup',
};

function isEmailProviderConfigured(): boolean {
  const url = process.env.EMAIL_WEBHOOK_URL;
  return Boolean(url && url.trim() !== '');
}

export function registerApiRoutes(app: Express, db: DatabaseSync): void {
  ensureDemoOrganizationSeeded(db);

  app.use('/api', verifyCsrf);

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const ctx = loadAuthContext(db, req);
    if (!ctx) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    req.authCtx = ctx;
    next();
  };

  // --- Public Templates & Auth ---
  app.get('/api/templates', (_req, res) => {
    const rows = db.prepare(`SELECT * FROM organization_templates`).all() as Array<{
      key: string;
      name: string;
      experience_family: string;
      description: string;
      terminology_json: string;
    }>;
    res.json({
      templates: rows.map((r) => ({
        ...r,
        terminology: JSON.parse(r.terminology_json),
      })),
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const ctx = loadAuthContext(db, req);
    if (!ctx) {
      res.json({ authenticated: false, user: null });
      return;
    }
    res.json({
      authenticated: true,
      user: {
        userId: ctx.userId,
        organization: ctx.organization,
        profile: ctx.profile,
        role: ctx.role,
        isDemoSandbox: ctx.isDemoSandbox,
        demoRolePreview: ctx.demoRolePreview,
      },
    });
  });

  app.get('/api/auth/recovery-status', (_req, res) => {
    const available = isEmailProviderConfigured();
    res.json({
      available,
      reason: available
        ? 'Email recovery delivery is configured.'
        : 'Password recovery is unavailable because no outbound email provider (EMAIL_WEBHOOK_URL) is configured on this server.',
    });
  });

  app.post('/api/auth/signup', rateLimit('auth_signup', 15, 60_000), async (req, res) => {
    try {
      const {
        email,
        password,
        legalName,
        nickname,
        mode,
        organizationName,
        templateKey,
        inviteToken,
        acceptedLegal,
        purpose,
      } = req.body as Record<string, unknown>;

      if (!acceptedLegal) {
        res.status(400).json({ error: 'You must accept the Terms & Conditions and Privacy Policy.' });
        return;
      }
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Valid email address is required.' });
        return;
      }
      const rawPassword = String(password || '');
      if (rawPassword.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }
      const nickCheck = validateNickname(String(nickname || 'Nova'));
      if (!nickCheck.ok || !nickCheck.clean) {
        res.status(400).json({ error: nickCheck.error });
        return;
      }

      const existingUser = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail);
      if (existingUser) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const { hash, salt } = await hashPassword(rawPassword);
      const userId = `usr_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      let orgId = '';
      let assignedRole: AccessRole = 'Member';
      let deptId: string | null = null;
      let inviteRow:
        | { id: string; organization_id: string; invited_role: AccessRole; department_id: string | null }
        | undefined;

      if (mode === 'join_invite') {
        const rawInv = String(inviteToken || '').trim();
        if (!rawInv) {
          res.status(400).json({ error: 'Invitation token is required.' });
          return;
        }
        const invHash = hashToken(rawInv);
        inviteRow = db
          .prepare(
            `SELECT id, organization_id, invited_role, department_id FROM invitations
             WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`
          )
          .get(invHash, nowIso) as typeof inviteRow;

        if (!inviteRow) {
          res.status(400).json({ error: 'Invalid, expired, or already-used invitation token.' });
          return;
        }
        orgId = inviteRow.organization_id;
        assignedRole = inviteRow.invited_role;
        deptId = inviteRow.department_id;
      } else {
        const cleanOrgName = String(organizationName || '').trim();
        if (cleanOrgName.length < 2) {
          res.status(400).json({ error: 'Organization name must be at least 2 characters.' });
          return;
        }
        const tpl = String(templateKey || 'company') as OrgTemplateKey;
        const family = TEMPLATE_FAMILY_MAP[tpl] || 'corporate';
        orgId = `org_${crypto.randomUUID()}`;
        assignedRole = 'Organization Admin';
        db.prepare(
          `INSERT INTO organizations (id, name, template_key, experience_family, is_demo, created_at)
           VALUES (?, ?, ?, ?, 0, ?)`
        ).run(orgId, cleanOrgName, tpl, family, nowIso);
      }

      const dupNick = db
        .prepare(`SELECT id FROM profiles WHERE organization_id = ? AND LOWER(nickname) = LOWER(?)`)
        .get(orgId, nickCheck.clean);
      const finalNickname = dupNick
        ? `${nickCheck.clean}_${crypto.randomBytes(2).toString('hex')}`
        : nickCheck.clean;

      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)`
      ).run(userId, cleanEmail, hash, salt, nowIso);

      const profileId = `prof_${crypto.randomUUID()}`;
      const memberCode = `MEM-${crypto.randomInt(200, 999)}`;
      db.prepare(
        `INSERT INTO profiles (id, organization_id, user_id, member_code, nickname, job_designation, department_id, clearance, avatar_json, avatar_completed, is_demo_visitor, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
      ).run(
        profileId,
        orgId,
        userId,
        memberCode,
        finalNickname,
        assignedRole === 'Organization Admin' ? 'Workspace Founder / Admin' : 'Team Member',
        deptId,
        assignedRole === 'Organization Admin' ? 'Department-restricted' : 'Internal',
        DEFAULT_AVATAR,
        nowIso
      );

      db.prepare(
        `INSERT INTO private_identities (id, organization_id, user_id, legal_name, personal_email, employee_ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `priv_${crypto.randomUUID()}`,
        orgId,
        userId,
        String(legalName || finalNickname).trim() || finalNickname,
        cleanEmail,
        memberCode,
        nowIso
      );

      db.prepare(
        `INSERT INTO user_roles (id, organization_id, user_id, role, granted_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        `role_${crypto.randomUUID()}`,
        orgId,
        userId,
        assignedRole,
        mode === 'join_invite' ? 'invitation' : 'org_creator',
        nowIso
      );

      db.prepare(
        `INSERT INTO memberships (id, organization_id, user_id, status, purpose, created_at)
         VALUES (?, ?, ?, 'active', ?, ?)`
      ).run(`mem_${crypto.randomUUID()}`, orgId, userId, String(purpose || 'workspace'), nowIso);

      db.prepare(
        `INSERT INTO legal_acceptances (id, user_id, organization_id, terms_version, privacy_version, accepted_at)
         VALUES (?, ?, ?, '2026-12-draft', '2026-12-draft', ?)`
      ).run(`leg_${crypto.randomUUID()}`, userId, orgId, nowIso);

      if (inviteRow) {
        db.prepare(`UPDATE invitations SET used_at = ?, used_by_user_id = ? WHERE id = ?`).run(
          nowIso,
          userId,
          inviteRow.id
        );
      }

      const rawSession = crypto.randomBytes(32).toString('hex');
      const sessionId = `ses_${crypto.randomUUID()}`;
      const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
      db.prepare(
        `INSERT INTO sessions (id, user_id, organization_id, token_hash, is_demo_sandbox, expires_at, created_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)`
      ).run(sessionId, userId, orgId, hashToken(rawSession), expiresAt, nowIso);

      appendAuditLog(db, orgId, userId, finalNickname, 'USER_SIGNED_UP', 'user', userId, {
        assignedRole,
        mode: mode || 'create_org',
      });

      setSessionCookie(res, rawSession);
      res.status(201).json({ ok: true, nickname: finalNickname, role: assignedRole });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', rateLimit('auth_login', 20, 60_000), async (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPassword = String(password || '');
      if (!cleanEmail || !rawPassword) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const user = db
        .prepare(`SELECT id, email, password_hash, password_salt FROM users WHERE email = ?`)
        .get(cleanEmail) as
        | { id: string; email: string; password_hash: string; password_salt: string }
        | undefined;

      if (!user || !(await verifyPassword(rawPassword, user.password_hash, user.password_salt))) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }

      const mem = db
        .prepare(`SELECT organization_id FROM memberships WHERE user_id = ? AND status = 'active' LIMIT 1`)
        .get(user.id) as { organization_id: string } | undefined;

      if (!mem) {
        res.status(403).json({ error: 'No active organization membership found.' });
        return;
      }

      const profile = db
        .prepare(`SELECT nickname FROM profiles WHERE organization_id = ? AND user_id = ?`)
        .get(mem.organization_id, user.id) as { nickname: string } | undefined;

      const rawSession = crypto.randomBytes(32).toString('hex');
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
      db.prepare(
        `INSERT INTO sessions (id, user_id, organization_id, token_hash, is_demo_sandbox, expires_at, created_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)`
      ).run(`ses_${crypto.randomUUID()}`, user.id, mem.organization_id, hashToken(rawSession), expiresAt, nowIso);

      appendAuditLog(db, mem.organization_id, user.id, profile?.nickname || 'Member', 'USER_SIGNED_IN', 'session', null);
      setSessionCookie(res, rawSession);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/recover', rateLimit('auth_recover', 8, 60_000), async (req, res) => {
    if (!isEmailProviderConfigured()) {
      res.status(503).json({
        ok: false,
        available: false,
        error:
          'Password recovery is unavailable because no outbound email provider (EMAIL_WEBHOOK_URL) is configured on this server.',
      });
      return;
    }

    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }

    const user = db.prepare(`SELECT id FROM users WHERE email = ?`).get(cleanEmail) as { id: string } | undefined;
    if (user) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const expires = new Date(Date.now() + 30 * 60_000).toISOString();
      db.prepare(`UPDATE users SET recovery_token_hash = ?, recovery_expires_at = ? WHERE id = ?`).run(
        hashToken(rawToken),
        expires,
        user.id
      );

      const appUrl = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
      const resetUrl = `${appUrl}/gateway?resetToken=${encodeURIComponent(rawToken)}`;
      try {
        const delivery = await fetch(process.env.EMAIL_WEBHOOK_URL!, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: process.env.EMAIL_FROM || 'no-reply@orvix.local',
            to: cleanEmail,
            subject: 'ORVIX Password Recovery (Expires in 30 minutes)',
            text: `Use this single-use link or token to reset your ORVIX password within 30 minutes:\n${resetUrl}\nToken: ${rawToken}`,
            resetUrl,
          }),
        });
        if (!delivery.ok) {
          res.status(502).json({
            ok: false,
            error: `Email delivery provider returned status ${delivery.status}.`,
          });
          return;
        }
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: `Email delivery failed: ${(err as Error).message}`,
        });
        return;
      }
    }

    res.json({
      ok: true,
      available: true,
      message: 'If an account matches that email, a single-use password reset link (valid 30 minutes) was sent.',
    });
  });

  app.post('/api/auth/reset-password', rateLimit('auth_reset', 10, 60_000), async (req, res) => {
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!rawToken || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid reset token and new password (min 8 chars) are required.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const user = db
      .prepare(`SELECT id FROM users WHERE recovery_token_hash = ? AND recovery_expires_at > ?`)
      .get(hashToken(rawToken), nowIso) as { id: string } | undefined;

    if (!user) {
      res.status(400).json({ error: 'Invalid, expired, or already-used recovery token.' });
      return;
    }

    const { hash, salt } = await hashPassword(newPassword);
    db.prepare(
      `UPDATE users SET password_hash = ?, password_salt = ?, recovery_token_hash = NULL, recovery_expires_at = NULL WHERE id = ?`
    ).run(hash, salt, user.id);

    // Revoke existing sessions after password reset
    db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(user.id);

    res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
  });

  app.post('/api/auth/logout', (req, res) => {
    const ctx = loadAuthContext(db, req);
    if (ctx) {
      db.prepare(`DELETE FROM sessions WHERE id = ?`).run(ctx.sessionId);
      appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'USER_SIGNED_OUT', 'session', ctx.sessionId);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // --- Instant Demo Sandbox Entry ---
  app.post('/api/demo/enter', rateLimit('demo_enter', 30, 60_000), async (req, res) => {
    try {
      ensureDemoOrganizationSeeded(db);
      const requestedPreview = String(req.body?.previewRole || 'Organization Admin') as AccessRole | 'Successor';
      const allowedPreviews: Array<AccessRole | 'Successor'> = [
        'Organization Admin',
        'Manager',
        'Member',
        'Successor',
      ];
      const previewRole = allowedPreviews.includes(requestedPreview)
        ? requestedPreview
        : 'Organization Admin';

      const visitorId = `usr_demo_vis_${crypto.randomBytes(6).toString('hex')}`;
      const profileId = `prof_demo_vis_${crypto.randomBytes(6).toString('hex')}`;
      const code = `VIS-${crypto.randomInt(100, 999)}`;
      const nickname = `Visitor_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const nowIso = new Date().toISOString();
      const { hash, salt } = await hashPassword(crypto.randomBytes(16).toString('hex'));

      db.prepare(
        `INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)`
      ).run(visitorId, `${visitorId}@sandbox.orvix.invalid`, hash, salt, nowIso);

      db.prepare(
        `INSERT INTO profiles (id, organization_id, user_id, member_code, nickname, job_designation, department_id, clearance, skills_json, availability_status, workload_pct, avatar_json, avatar_completed, is_demo_visitor, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'dept_platform', 'Department-restricted', '["Continuity Review","Operations"]', 'Available', 40, ?, 1, 1, ?)`
      ).run(profileId, DEMO_ORG_ID, visitorId, code, nickname, `Sandbox Preview (${previewRole})`, DEFAULT_AVATAR, nowIso);

      db.prepare(
        `INSERT INTO user_roles (id, organization_id, user_id, role, granted_by, created_at)
         VALUES (?, ?, ?, ?, 'demo_sandbox', ?)`
      ).run(`role_${profileId}`, DEMO_ORG_ID, visitorId, previewRole === 'Successor' ? 'Member' : previewRole, nowIso);

      db.prepare(
        `INSERT INTO memberships (id, organization_id, user_id, status, purpose, created_at)
         VALUES (?, ?, ?, 'active', 'demo_sandbox', ?)`
      ).run(`mem_${profileId}`, DEMO_ORG_ID, visitorId, nowIso);

      const rawSession = crypto.randomBytes(32).toString('hex');
      const sessionId = `ses_${crypto.randomUUID()}`;
      const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();
      db.prepare(
        `INSERT INTO sessions (id, user_id, organization_id, token_hash, is_demo_sandbox, demo_role_preview, expires_at, created_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(sessionId, visitorId, DEMO_ORG_ID, hashToken(rawSession), previewRole, expiresAt, nowIso);

      appendAuditLog(db, DEMO_ORG_ID, visitorId, nickname, 'DEMO_SANDBOX_ENTERED', 'session', sessionId, {
        previewRole,
      });

      setSessionCookie(res, rawSession);
      res.json({ ok: true, previewRole, nickname });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/demo/switch-role', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!ctx.isDemoSandbox) {
      res.status(403).json({ error: 'Role switching is restricted to the Demo Sandbox.' });
      return;
    }
    const requestedPreview = String(req.body?.previewRole || 'Member') as AccessRole | 'Successor';
    const allowed: Array<AccessRole | 'Successor'> = ['Organization Admin', 'Manager', 'Member', 'Successor'];
    if (!allowed.includes(requestedPreview)) {
      res.status(400).json({ error: 'Invalid preview role.' });
      return;
    }
    const dbRole = requestedPreview === 'Successor' ? 'Member' : requestedPreview;
    db.prepare(`UPDATE sessions SET demo_role_preview = ? WHERE id = ?`).run(requestedPreview, ctx.sessionId);
    db.prepare(`UPDATE user_roles SET role = ? WHERE organization_id = ? AND user_id = ?`).run(
      dbRole,
      ctx.organizationId,
      ctx.userId
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'DEMO_ROLE_PREVIEW_SWITCHED', 'session', ctx.sessionId, {
      previewRole: requestedPreview,
    });
    res.json({ ok: true, previewRole: requestedPreview });
  });

  app.post('/api/workspace/load-sample', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (ctx.organization.is_demo) {
      res.status(400).json({ error: 'Demo organization is already pre-populated.' });
      return;
    }
    const result = seedTemplateSampleData(
      db,
      ctx.organizationId,
      ctx.organization.experience_family,
      ctx.profile.id,
      ctx.profile.nickname
    );
    res.json({ ok: true, ...result });
  });

  // --- Avatar Studio & Profile ---
  app.put('/api/profile/avatar', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { nickname, jobDesignation, avatarConfig, skills, availabilityStatus } = req.body as {
      nickname?: string;
      jobDesignation?: string;
      avatarConfig?: unknown;
      skills?: string[];
      availabilityStatus?: string;
    };

    const nextNick = nickname ? validateNickname(nickname) : { ok: true, clean: ctx.profile.nickname };
    if (!nextNick.ok || !nextNick.clean) {
      res.status(400).json({ error: nextNick.error });
      return;
    }

    const dup = db
      .prepare(`SELECT id FROM profiles WHERE organization_id = ? AND LOWER(nickname) = LOWER(?) AND id != ?`)
      .get(ctx.organizationId, nextNick.clean, ctx.profile.id);
    if (dup) {
      res.status(409).json({ error: 'This nickname is already taken in your organization.' });
      return;
    }

    db.prepare(
      `UPDATE profiles SET nickname = ?, job_designation = ?, avatar_json = ?, skills_json = ?, availability_status = ?, avatar_completed = 1
       WHERE id = ? AND organization_id = ?`
    ).run(
      nextNick.clean,
      String(jobDesignation || ctx.profile.job_designation).slice(0, 60),
      avatarConfig ? JSON.stringify(avatarConfig) : ctx.profile.avatar_json,
      skills ? JSON.stringify(skills.slice(0, 10)) : ctx.profile.skills_json,
      String(availabilityStatus || ctx.profile.availability_status),
      ctx.profile.id,
      ctx.organizationId
    );

    appendAuditLog(db, ctx.organizationId, ctx.userId, nextNick.clean, 'PROFILE_AVATAR_UPDATED', 'profile', ctx.profile.id);
    res.json({ ok: true, nickname: nextNick.clean });
  });

  // --- Home & Overview (Task-Led + Record-Filtered) ---
  app.get('/api/home', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    expireScheduledCoverages(db, ctx.organizationId);

    const profiles = db
      .prepare(`SELECT id, nickname, member_code FROM profiles WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; nickname: string; member_code: string }>;
    const pMap = new Map(profiles.map((p) => [p.id, `${p.nickname} (${p.member_code})`]));

    const rawHandovers = db
      .prepare(`SELECT * FROM handovers WHERE organization_id = ? ORDER BY updated_at DESC`)
      .all(ctx.organizationId) as Array<{
      id: string;
      organization_id: string;
      handover_code: string;
      title: string;
      status: string;
      urgency: string;
      handover_type: string;
      owner_profile_id: string;
      recipient_profile_id: string | null;
      reviewer_profile_id: string | null;
      approver_profile_id: string | null;
      department_id: string | null;
    }>;

    const authorizedHandovers = rawHandovers.filter((h) => canAccessHandover(db, ctx, h, 'read'));
    const enriched = authorizedHandovers.map((h) => {
      const readiness = computeHandoverReadiness(db, ctx.organizationId, h.id);
      return {
        id: h.id,
        handover_code: h.handover_code,
        title: h.title,
        status: h.status,
        urgency: h.urgency,
        handover_type: h.handover_type,
        ownerName: pMap.get(h.owner_profile_id) || 'Owner',
        recipientName: h.recipient_profile_id ? pMap.get(h.recipient_profile_id) || 'Successor' : 'Unassigned',
        isMine: h.owner_profile_id === ctx.profile.id || h.recipient_profile_id === ctx.profile.id,
        readinessScore: readiness.score,
        blockers: readiness.blockers,
        blockersDetailed: readiness.blockersDetailed,
      };
    });

    const myHandovers = enriched.filter((h) => h.isMine || ctx.isDemoSandbox).slice(0, 5);
    const awaitingMyReview = enriched.filter(
      (h) =>
        (h.status === 'Evidence Submitted' ||
          h.status === 'Reviewed' ||
          h.status === 'Pending Review') &&
        (isManagerOrAbove(ctx.role) || ctx.isDemoSandbox)
    );
    const blockedTransfers = enriched.filter(
      (h) => h.status !== 'Completed' && h.status !== 'Cancelled' && h.blockersDetailed.length > 0
    );

    const capsules = (
      db
        .prepare(`SELECT id, title, evidence_state, freshness_status, access_policy, owner_profile_id, successor_profile_id FROM responsibility_capsules WHERE organization_id = ?`)
        .all(ctx.organizationId) as Array<{
        id: string;
        title: string;
        evidence_state: string;
        freshness_status: string;
        access_policy: ClearanceLevel;
        owner_profile_id: string;
        successor_profile_id: string | null;
      }>
    ).filter((c) =>
      canAccessClearance(
        ctx,
        c.access_policy,
        null,
        c.owner_profile_id,
        c.successor_profile_id,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'responsibility_capsule', c.id, 'read')
      )
    );

    const tasks = db
      .prepare(`SELECT * FROM tasks WHERE organization_id = ? AND owner_profile_id = ?`)
      .all(ctx.organizationId, ctx.profile.id) as Array<Record<string, unknown>>;

    const notifications = db
      .prepare(`SELECT * FROM notifications WHERE organization_id = ? AND recipient_profile_id = ? ORDER BY created_at DESC LIMIT 8`)
      .all(ctx.organizationId, ctx.profile.id);

    const gaps = runNegativeSpaceEngine(db, ctx.organizationId);
    const avgReadiness = enriched.length
      ? Math.round(enriched.reduce((a, b) => a + b.readinessScore, 0) / enriched.length)
      : 0;

    res.json({
      metrics: {
        activeHandovers: enriched.filter((h) => h.status !== 'Completed' && h.status !== 'Cancelled' && h.status !== 'Archived').length,
        verifiedCapsules: capsules.filter((c) => c.evidence_state === 'Verified').length,
        totalCapsules: capsules.length,
        avgReadiness,
        openGaps: gaps.length,
        myOpenTasks: tasks.filter((t) => t.status !== 'Completed').length,
      },
      myHandovers,
      awaitingMyReview,
      blockedTransfers,
      continuityPulse: {
        status: gaps.some((g) => g.severity === 'Critical') ? 'Attention Needed' : capsules.length === 0 ? 'Awaiting Setup' : 'Healthy',
        criticalGapCount: gaps.filter((g) => g.severity === 'Critical').length,
        outdatedCount: capsules.filter((c) => c.freshness_status === 'Outdated').length,
      },
      pendingActivity: awaitingMyReview[0] || blockedTransfers[0] || myHandovers[0] || null,
      topGap: gaps[0] || null,
      notifications,
      aiConfigured: getAiConfig().configured,
    });
  });

  // --- Universal Search (Record-level permission filtered + explicit restricted fields) ---
  app.get('/api/search', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const q = String(req.query.q || '').trim().toLowerCase();
    if (!q) {
      res.json({ results: [] });
      return;
    }

    const results: Array<{
      id: string;
      kind: string;
      title: string;
      subtitle: string;
      link: string;
      restricted: boolean;
      targetType: string;
    }> = [];

    const handovers = db
      .prepare(`SELECT * FROM handovers WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{
      id: string;
      organization_id: string;
      handover_code: string;
      title: string;
      status: string;
      department_id: string | null;
      owner_profile_id: string;
      recipient_profile_id: string | null;
      reviewer_profile_id: string | null;
      approver_profile_id: string | null;
    }>;

    for (const h of handovers) {
      const allowed = canAccessHandover(db, ctx, h, 'read');
      const matches = allowed
        ? h.handover_code.toLowerCase().includes(q) ||
          h.title.toLowerCase().includes(q) ||
          h.status.toLowerCase().includes(q)
        : h.handover_code.toLowerCase().includes(q);
      if (matches) {
        results.push({
          id: h.id,
          kind: 'Handover',
          title: allowed ? `${h.handover_code} · ${h.title}` : `${h.handover_code} · Restricted Handover`,
          subtitle: allowed ? `Status: ${h.status}` : 'Restricted — request scoped Access Passport to open',
          link: '/app/handovers',
          restricted: !allowed,
          targetType: 'handover',
        });
      }
    }

    const profiles = db
      .prepare(`SELECT id, nickname, member_code, job_designation FROM profiles WHERE organization_id = ? AND is_demo_visitor = 0`)
      .all(ctx.organizationId) as Array<{ id: string; nickname: string; member_code: string; job_designation: string }>;
    for (const p of profiles) {
      if (p.nickname.toLowerCase().includes(q) || p.member_code.toLowerCase().includes(q) || p.job_designation.toLowerCase().includes(q)) {
        results.push({
          id: p.id,
          kind: 'Member',
          title: `${p.nickname} (${p.member_code})`,
          subtitle: p.job_designation,
          link: '/app/people',
          restricted: false,
          targetType: 'profile',
        });
      }
    }

    const assets = db
      .prepare(`SELECT id, title, category, clearance, author_profile_id FROM knowledge_assets WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; title: string; category: string; clearance: ClearanceLevel; author_profile_id: string }>;
    for (const a of assets) {
      const allowed = canAccessClearance(
        ctx,
        a.clearance,
        null,
        a.author_profile_id,
        null,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'knowledge_asset', a.id, 'read')
      );
      if ((allowed && (a.title.toLowerCase().includes(q) || a.category.toLowerCase().includes(q))) || (!allowed && a.category.toLowerCase().includes(q))) {
        results.push({
          id: a.id,
          kind: 'Knowledge Asset',
          title: allowed ? a.title : `Protected Knowledge Record (${a.category})`,
          subtitle: allowed ? `${a.category} · ${a.clearance}` : `${a.clearance} — request access to open`,
          link: '/app/knowledge',
          restricted: !allowed,
          targetType: 'knowledge_asset',
        });
      }
    }

    const resps = db
      .prepare(`SELECT id, title, criticality, clearance, department_id, owner_profile_id FROM responsibilities WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; title: string; criticality: string; clearance: ClearanceLevel; department_id: string | null; owner_profile_id: string }>;
    for (const r of resps) {
      const allowed = canAccessClearance(
        ctx,
        r.clearance,
        r.department_id,
        r.owner_profile_id,
        null,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'responsibility', r.id, 'read')
      );
      if (allowed && r.title.toLowerCase().includes(q)) {
        results.push({
          id: r.id,
          kind: 'Responsibility',
          title: r.title,
          subtitle: `${r.criticality} criticality · ${r.clearance}`,
          link: '/app/responsibilities',
          restricted: false,
          targetType: 'responsibility',
        });
      }
    }

    res.json({ results: results.slice(0, 20) });
  });

  // --- Handover Hub, Lifecycle, Coverages & Certificates ---
  app.get('/api/handovers', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    expireScheduledCoverages(db, ctx.organizationId);

    const rows = db
      .prepare(`SELECT * FROM handovers WHERE organization_id = ? ORDER BY updated_at DESC`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const profiles = db
      .prepare(`SELECT id, nickname, member_code, avatar_json FROM profiles WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; nickname: string; member_code: string; avatar_json: string }>;
    const pMap = new Map(profiles.map((p) => [p.id, p]));

    const allDeps = db
      .prepare(`SELECT * FROM dependencies WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{
      id: string;
      source_id: string;
      target_id: string;
      dependency_kind: string;
      is_critical: number;
      status: string;
    }>;

    const allVerTasks = db
      .prepare(`SELECT * FROM verification_tasks WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const allPassports = db
      .prepare(
        `SELECT id, passport_code, holder_profile_id, target_type, target_id, allowed_actions_json, scope_label, status, expires_at, revoked_at
         FROM access_passports WHERE organization_id = ?`
      )
      .all(ctx.organizationId) as Array<{
      id: string;
      passport_code: string;
      holder_profile_id: string;
      target_type: string;
      target_id: string | null;
      allowed_actions_json: string;
      scope_label: string;
      status: string;
      expires_at: string;
      revoked_at: string | null;
    }>;

    const coverages = db
      .prepare(`SELECT * FROM temporary_coverages WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const emergencyInbox = db
      .prepare(
        `SELECT a.*, h.handover_code, h.title as handover_title, h.status as handover_status, h.mode as handover_mode
         FROM approvals a
         JOIN handovers h ON a.entity_id = h.id
         WHERE a.organization_id = ? AND a.entity_type = 'handover' AND a.status = 'Pending'`
      )
      .all(ctx.organizationId);

    // Strictly filter handovers by record-level authorization (omit unauthorized handovers from full details)
    const authorizedRows = rows.filter((h) =>
      canAccessHandover(db, ctx, h as unknown as Parameters<typeof canAccessHandover>[2], 'read')
    );

    const enriched = authorizedRows.map((h) => {
      const readiness = computeHandoverReadiness(db, ctx.organizationId, String(h.id));
      const events = db
        .prepare(`SELECT * FROM handover_events WHERE organization_id = ? AND handover_id = ? ORDER BY created_at DESC`)
        .all(ctx.organizationId, String(h.id));
      const capIds = JSON.parse(String(h.capsule_ids_json || '[]')) as string[];
      const respIds = JSON.parse(String(h.responsibility_ids_json || '[]')) as string[];

      const linkedDeps = allDeps.filter(
        (d) => respIds.includes(d.source_id) || respIds.includes(d.target_id)
      );
      const linkedVerTasks = allVerTasks.filter((vt) => capIds.includes(String(vt.capsule_id)));
      const boundPassports = allPassports.filter(
        (p) =>
          (p.target_type === 'handover' && p.target_id === String(h.id)) ||
          (p.target_type === 'responsibility_capsule' && p.target_id && capIds.includes(p.target_id))
      );
      const coverage = coverages.find((c) => String(c.handover_id) === String(h.id)) || null;

      return {
        ...h,
        restricted: false,
        capsuleIds: capIds,
        responsibilityIds: respIds,
        taskIds: JSON.parse(String(h.task_ids_json || '[]')),
        capsuleSnapshots: JSON.parse(String(h.capsule_snapshots_json || '[]')),
        priorities: JSON.parse(String(h.priorities_json || '[]')),
        ownerProfile: pMap.get(String(h.owner_profile_id)) || null,
        recipientProfile: h.recipient_profile_id ? pMap.get(String(h.recipient_profile_id)) || null : null,
        reviewerProfile: h.reviewer_profile_id ? pMap.get(String(h.reviewer_profile_id)) || null : null,
        approverProfile: h.approver_profile_id ? pMap.get(String(h.approver_profile_id)) || null : null,
        readiness,
        events,
        linkedDependencies: linkedDeps,
        linkedVerificationTasks: linkedVerTasks,
        boundPassports,
        coverage,
      };
    });

    res.json({
      handovers: enriched,
      emergencyInbox: isManagerOrAbove(ctx.role) ? emergencyInbox : [],
    });
  });

  app.get('/api/handovers/lookup/:code', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const code = String(req.params.code || '').trim().toUpperCase();
    const row = db
      .prepare(`SELECT * FROM handovers WHERE handover_code = ? AND organization_id = ?`)
      .get(code, ctx.organizationId) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Handover ID not found in your authorized organization.' });
      return;
    }

    const allowed = canAccessHandover(
      db,
      ctx,
      row as unknown as Parameters<typeof canAccessHandover>[2],
      'read'
    );
    if (!allowed) {
      // Explicit restricted metadata with zero sensitive payload
      res.status(403).json({
        error: 'Access denied. Possessing a Handover ID or QR code does not grant authorization.',
        restricted: true,
        canRequestAccess: true,
        targetType: 'handover',
        targetId: row.id,
        handoverCode: row.handover_code,
      });
      return;
    }

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'HANDOVER_LOOKED_UP', 'handover', String(row.id), {
      handoverCode: code,
    });
    res.json({
      restricted: false,
      handover: row,
      readiness: computeHandoverReadiness(db, ctx.organizationId, String(row.id)),
    });
  });

  app.post('/api/handovers', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const {
      title,
      reason,
      handoverType,
      mode,
      urgency,
      durationLabel,
      coverageStartAt,
      coverageEndAt,
      escalationProfileId,
      recipientProfileId,
      reviewerProfileId,
      availableHours,
      capsuleIds,
      responsibilityIds,
      taskIds,
      priorities,
      summaryText,
      speakingScript,
      messageDraft,
      targetOwnerProfileId,
      shareNow,
    } = req.body as Record<string, unknown>;

    if (!title || !reason) {
      res.status(400).json({ error: 'Title and handover reason are required.' });
      return;
    }

    const effectiveMode = String(mode || 'standard');
    if (effectiveMode === 'emergency' && !isManagerOrAbove(ctx.role)) {
      res.status(403).json({ error: 'Only Managers or Admins can initiate Emergency handovers.' });
      return;
    }

    const ownerId =
      effectiveMode === 'emergency' && targetOwnerProfileId
        ? String(targetOwnerProfileId)
        : ctx.profile.id;

    // Validate owner & recipient belong to the same organization
    const ownerProfile = db
      .prepare(`SELECT id, department_id FROM profiles WHERE id = ? AND organization_id = ?`)
      .get(ownerId, ctx.organizationId) as { id: string; department_id: string | null } | undefined;
    if (!ownerProfile) {
      res.status(400).json({ error: 'Invalid owner profile for this organization.' });
      return;
    }

    if (recipientProfileId) {
      const recExists = db
        .prepare(`SELECT id FROM profiles WHERE id = ? AND organization_id = ?`)
        .get(String(recipientProfileId), ctx.organizationId);
      if (!recExists) {
        res.status(400).json({ error: 'Recipient must belong to the same organization.' });
        return;
      }
      if (String(recipientProfileId) === ownerId) {
        res.status(400).json({ error: 'Successor recipient cannot be the same as the outgoing owner.' });
        return;
      }
    }

    if (reviewerProfileId && recipientProfileId && String(reviewerProfileId) === String(recipientProfileId)) {
      res.status(400).json({ error: 'Independent reviewer cannot be the same person as the successor.' });
      return;
    }

    // Scope capsules to owner/authorized org records
    const ownerCapsules = db
      .prepare(`SELECT id, responsibility_id, title, evidence_state, version FROM responsibility_capsules WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{
      id: string;
      responsibility_id: string;
      title: string;
      evidence_state: string;
      version: number;
    }>;

    let selectedCaps = Array.isArray(capsuleIds) && capsuleIds.length > 0
      ? ownerCapsules.filter((c) => capsuleIds.map(String).includes(c.id))
      : ownerCapsules.filter((c) => (effectiveMode === 'emergency' ? c.evidence_state === 'Verified' : true));

    if (effectiveMode === 'emergency') {
      selectedCaps = selectedCaps.filter((c) => c.evidence_state === 'Verified');
    }

    const selectedCapIds = selectedCaps.map((c) => c.id);
    const capsuleSnapshots = selectedCaps.map((c) => ({ capsuleId: c.id, version: c.version }));

    const selectedRespIds = Array.isArray(responsibilityIds) && responsibilityIds.length > 0
      ? responsibilityIds.map(String)
      : Array.from(new Set(selectedCaps.map((c) => c.responsibility_id)));

    const orgTasks = db
      .prepare(`SELECT id, responsibility_id, title, priority, estimated_hours FROM tasks WHERE organization_id = ? AND status != 'Completed'`)
      .all(ctx.organizationId) as Array<{
      id: string;
      responsibility_id: string | null;
      title: string;
      priority: string;
      estimated_hours: number;
    }>;

    const scopedTasks =
      Array.isArray(taskIds) && taskIds.length > 0
        ? orgTasks.filter((t) => taskIds.map(String).includes(t.id))
        : orgTasks.filter((t) => t.responsibility_id && selectedRespIds.includes(t.responsibility_id));

    let unresolvedRiskNote = '';
    let requiredHours = scopedTasks.reduce((a, b) => a + (b.estimated_hours || 1), 0);
    let computedPriorities =
      Array.isArray(priorities) && priorities.length > 0
        ? priorities.map(String)
        : scopedTasks.map((t) => t.title);

    if (effectiveMode === 'time_constrained' && Number(availableHours) > 0) {
      const knap = runTimeConstrainedKnapsack(
        scopedTasks.length > 0 ? scopedTasks : orgTasks,
        Number(availableHours)
      );
      computedPriorities = knap.selected.map((s) => `${s.title} (${s.hours}h · ${s.priority})`);
      unresolvedRiskNote = knap.honestRiskNote;
      requiredHours = knap.totalRequiredHours;
    }

    const id = `hdo_${crypto.randomUUID()}`;
    const handoverCode = generateHandoverCode(db);
    const nowIso = new Date().toISOString();
    const shouldShare = Boolean(shareNow && recipientProfileId && selectedCapIds.length > 0);
    const initialStatus = shouldShare ? 'Shared' : 'Draft';

    db.prepare(
      `INSERT INTO handovers (
        id, organization_id, handover_code, title, reason, handover_type, mode, urgency, duration_label,
        available_hours, required_hours, owner_profile_id, recipient_profile_id, reviewer_profile_id,
        department_id, status, summary_text, speaking_script, message_draft, unresolved_risk_note,
        capsule_ids_json, responsibility_ids_json, task_ids_json, capsule_snapshots_json, priorities_json,
        coverage_start_at, coverage_end_at, escalation_profile_id, provenance, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USER_ENTERED', ?, ?)`
    ).run(
      id,
      ctx.organizationId,
      handoverCode,
      String(title).trim(),
      String(reason).trim(),
      String(handoverType || 'Temporary'),
      effectiveMode,
      String(urgency || 'Normal'),
      String(durationLabel || 'Permanent'),
      availableHours ? Number(availableHours) : null,
      requiredHours,
      ownerId,
      recipientProfileId ? String(recipientProfileId) : null,
      reviewerProfileId ? String(reviewerProfileId) : null,
      ownerProfile.department_id || ctx.profile.department_id,
      initialStatus,
      String(summaryText || `${effectiveMode.toUpperCase()} handover covering ${selectedCapIds.length} capsule(s).`),
      String(speakingScript || `Walking through ${title}: verify critical dependencies and open tasks first.`),
      String(messageDraft || `Handover ${handoverCode} ("${title}") has been assigned to you in ORVIX.`),
      unresolvedRiskNote,
      JSON.stringify(selectedCapIds),
      JSON.stringify(selectedRespIds),
      JSON.stringify(scopedTasks.map((t) => t.id)),
      JSON.stringify(capsuleSnapshots),
      JSON.stringify(computedPriorities),
      coverageStartAt ? String(coverageStartAt) : null,
      coverageEndAt ? String(coverageEndAt) : null,
      escalationProfileId ? String(escalationProfileId) : null,
      nowIso,
      nowIso
    );

    if (recipientProfileId) {
      db.prepare(
        `INSERT INTO handover_recipients (id, organization_id, handover_id, recipient_profile_id, status)
         VALUES (?, ?, ?, ?, 'Pending')`
      ).run(crypto.randomUUID(), ctx.organizationId, id, String(recipientProfileId));

      createNotification(
        db,
        ctx.organizationId,
        String(recipientProfileId),
        `New handover assigned (${handoverCode})`,
        `${ctx.profile.nickname} created "${String(title)}" (${initialStatus}).`,
        '/app/handovers'
      );
    }

    if (effectiveMode === 'emergency') {
      db.prepare(
        `INSERT INTO approvals (id, organization_id, entity_type, entity_id, approver_role, status, created_at)
         VALUES (?, ?, 'handover', ?, 'Transition Admin', 'Pending', ?)`
      ).run(crypto.randomUUID(), ctx.organizationId, id, nowIso);
    }

    db.prepare(
      `INSERT INTO handover_events (id, organization_id, handover_id, actor_profile_id, event_type, note, created_at)
       VALUES (?, ?, ?, ?, 'CREATED', ?, ?)`
    ).run(
      crypto.randomUUID(),
      ctx.organizationId,
      id,
      ctx.profile.id,
      `Created ${effectiveMode} handover ${handoverCode} in status ${initialStatus}.`,
      nowIso
    );

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'HANDOVER_CREATED', 'handover', id, {
      handoverCode,
      mode: effectiveMode,
      initialStatus,
    });

    res.status(201).json({
      ok: true,
      id,
      handoverCode,
      status: initialStatus,
      readiness: computeHandoverReadiness(db, ctx.organizationId, id),
    });
  });

  app.post('/api/handovers/:id/respond', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const handoverId = String(req.params.id);
    const { action, note } = req.body as { action?: string; note?: string };
    const result = transitionHandoverState(db, ctx, handoverId, String(action || ''), note);
    if (!result.ok) {
      res.status(result.statusCode).json({
        error: result.error,
        blockers: result.blockers,
        blockersDetailed: result.blockersDetailed,
      });
      return;
    }
    res.json({
      ok: true,
      status: result.status,
      alreadyCompleted: Boolean(result.alreadyCompleted),
    });
  });

  app.get('/api/handovers/:id/certificate.pdf', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const handoverId = String(req.params.id);
      const handover = db
        .prepare(`SELECT * FROM handovers WHERE id = ? AND organization_id = ?`)
        .get(handoverId, ctx.organizationId) as Record<string, unknown> | undefined;

      if (!handover) {
        res.status(404).json({ error: 'Handover not found.' });
        return;
      }

      if (
        !canAccessHandover(
          db,
          ctx,
          handover as unknown as Parameters<typeof canAccessHandover>[2],
          'read'
        )
      ) {
        res.status(403).json({
          error: 'Access denied: you are not authorized to export this handover record.',
          restricted: true,
        });
        return;
      }

      const profiles = db
        .prepare(`SELECT id, nickname, member_code FROM profiles WHERE organization_id = ?`)
        .all(ctx.organizationId) as Array<{ id: string; nickname: string; member_code: string }>;
      const pMap = new Map(profiles.map((p) => [p.id, p]));

      const owner = pMap.get(String(handover.owner_profile_id));
      const recipient = handover.recipient_profile_id
        ? pMap.get(String(handover.recipient_profile_id))
        : undefined;
      const reviewer = handover.reviewer_profile_id
        ? pMap.get(String(handover.reviewer_profile_id))
        : undefined;
      const approver = handover.approver_profile_id
        ? pMap.get(String(handover.approver_profile_id))
        : undefined;

      const readiness = computeHandoverReadiness(db, ctx.organizationId, handoverId);

      const capIds = JSON.parse(String(handover.capsule_ids_json || '[]')) as string[];
      const capTitles = capIds.length
        ? (db
            .prepare(
              `SELECT id, title FROM responsibility_capsules WHERE organization_id = ? AND id IN (${capIds
                .map(() => '?')
                .join(',')})`
            )
            .all(ctx.organizationId, ...capIds) as Array<{ id: string; title: string }>)
        : [];
      const titleMap = new Map(capTitles.map((c) => [c.id, c.title]));
      const pinnedCapsules = readiness.pinnedCapsules.map((p) => ({
        title: titleMap.get(p.capsuleId) || p.capsuleId,
        version: p.version,
      }));

      const respIds = JSON.parse(String(handover.responsibility_ids_json || '[]')) as string[];
      const respRows = respIds.length
        ? (db
            .prepare(
              `SELECT title FROM responsibilities WHERE organization_id = ? AND id IN (${respIds
                .map(() => '?')
                .join(',')})`
            )
            .all(ctx.organizationId, ...respIds) as Array<{ title: string }>)
        : [];

      const pdfBuf = await buildHandoverCertificatePdf({
        organizationName: ctx.organization.name,
        handoverCode: String(handover.handover_code),
        title: String(handover.title),
        handoverType: String(handover.handover_type),
        status: String(handover.status),
        ownerNickname: owner?.nickname || 'Unassigned',
        ownerCode: owner?.member_code || 'N/A',
        recipientNickname: recipient?.nickname || 'Pending Assignment',
        recipientCode: recipient?.member_code || 'N/A',
        reviewerNickname: reviewer ? `${reviewer.nickname} (${reviewer.member_code})` : undefined,
        approverNickname: approver ? `${approver.nickname} (${approver.member_code})` : undefined,
        approvedAt: handover.approved_at ? String(handover.approved_at) : null,
        completedAt: handover.completed_at ? String(handover.completed_at) : null,
        pinnedCapsules,
        responsibilityTitles: respRows.map((r) => r.title),
        readiness,
        generatedAt: new Date().toISOString(),
        provenance: String(handover.provenance || 'USER_ENTERED'),
      });

      appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'CERTIFICATE_EXPORTED', 'handover', handoverId, {
        handoverCode: handover.handover_code,
        isCompleted: handover.status === 'Completed',
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="ORVIX-${String(handover.handover_code)}-${handover.status === 'Completed' ? 'Certificate' : 'StatusReport'}.pdf"`
      );
      res.send(pdfBuf);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/dependencies/:id/verify', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isManagerOrAbove(ctx.role) && ctx.role !== 'Team Leader') {
      res.status(403).json({ error: 'Only Team Leaders, Managers, or Admins can verify critical dependencies.' });
      return;
    }
    const depId = String(req.params.id);
    const nextStatus = req.body?.status === 'Resolved' ? 'Resolved' : 'Verified';
    const result = db
      .prepare(`UPDATE dependencies SET status = ? WHERE id = ? AND organization_id = ?`)
      .run(nextStatus, depId, ctx.organizationId);
    if (!result.changes) {
      res.status(404).json({ error: 'Dependency not found in organization.' });
      return;
    }
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'DEPENDENCY_VERIFIED', 'dependency', depId, {
      status: nextStatus,
    });
    res.json({ ok: true, status: nextStatus });
  });

  // --- Knowledge Space, Capsules, Decisions, Graph ---
  app.get('/api/knowledge', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    expireScheduledCoverages(db, ctx.organizationId);

    const capsules = db
      .prepare(`SELECT * FROM responsibility_capsules WHERE organization_id = ? ORDER BY updated_at DESC`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const filteredCapsules = capsules.map((c) => {
      const capId = String(c.id);
      const allowed = canAccessClearance(
        ctx,
        String(c.access_policy) as ClearanceLevel,
        null,
        String(c.owner_profile_id),
        c.successor_profile_id ? String(c.successor_profile_id) : null,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'responsibility_capsule', capId, 'read')
      );
      return {
        ...c,
        pendingActivities: allowed ? JSON.parse(String(c.pending_activities_json || '[]')) : [],
        approvedContacts: allowed ? JSON.parse(String(c.approved_contacts_json || '[]')) : [],
        exceptions: allowed ? JSON.parse(String(c.exceptions_json || '[]')) : [],
        instructions: allowed ? c.instructions : '[Confidential — request a bound Access Passport to inspect]',
        restricted: !allowed,
      };
    });

    const assets = db
      .prepare(`SELECT * FROM knowledge_assets WHERE organization_id = ? ORDER BY updated_at DESC`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const filteredAssets = assets.map((a) => {
      const assetId = String(a.id);
      const allowed = canAccessClearance(
        ctx,
        String(a.clearance) as ClearanceLevel,
        null,
        String(a.author_profile_id),
        null,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'knowledge_asset', assetId, 'read')
      );
      return {
        ...a,
        tags: allowed ? JSON.parse(String(a.tags_json || '[]')) : [],
        content_summary: allowed ? a.content_summary : '[Clearance restricted — request access to view]',
        restricted: !allowed,
      };
    });

    const decisions = db
      .prepare(`SELECT * FROM decisions WHERE organization_id = ? ORDER BY decided_at DESC`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const responsibilities = (
      db
        .prepare(`SELECT * FROM responsibilities WHERE organization_id = ? ORDER BY created_at DESC`)
        .all(ctx.organizationId) as Array<Record<string, unknown>>
    ).map((r) => {
      const allowed = canAccessClearance(
        ctx,
        String(r.clearance) as ClearanceLevel,
        r.department_id ? String(r.department_id) : null,
        String(r.owner_profile_id),
        r.backup_profile_id ? String(r.backup_profile_id) : null,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'responsibility', String(r.id), 'read')
      );
      return allowed
        ? { ...r, restricted: false }
        : {
            id: r.id,
            title: 'Restricted Responsibility',
            outcome: '[Clearance restricted]',
            criticality: r.criticality,
            clearance: r.clearance,
            owner_profile_id: r.owner_profile_id,
            backup_profile_id: r.backup_profile_id,
            restricted: true,
          };
    });

    const tasks = db
      .prepare(`SELECT * FROM tasks WHERE organization_id = ? ORDER BY created_at DESC`)
      .all(ctx.organizationId);

    const dependencies = db
      .prepare(`SELECT * FROM dependencies WHERE organization_id = ?`)
      .all(ctx.organizationId);

    const resources = (
      db
        .prepare(`SELECT * FROM resources WHERE organization_id = ?`)
        .all(ctx.organizationId) as Array<Record<string, unknown>>
    ).map((resRow) => {
      const allowed = canAccessClearance(
        ctx,
        String(resRow.clearance) as ClearanceLevel,
        null,
        null,
        null,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'resource', String(resRow.id), 'read')
      );
      return allowed
        ? { ...resRow, restricted: false }
        : {
            ...resRow,
            secret_ref: '[Restricted — request bound Access Passport]',
            restricted: true,
          };
    });

    const risks = db
      .prepare(`SELECT * FROM risks WHERE organization_id = ?`)
      .all(ctx.organizationId);

    res.json({
      capsules: filteredCapsules,
      assets: filteredAssets,
      decisions: decisions.map((d) => ({
        ...d,
        alternatives: JSON.parse(String(d.alternatives_json || '[]')),
        failedApproaches: JSON.parse(String(d.failed_approaches_json || '[]')),
      })),
      responsibilities,
      tasks,
      dependencies,
      resources,
      risks,
    });
  });

  app.post('/api/capsules', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { title, outcome, instructions, approvedContacts, decisionReasoning, accessPolicy } = req.body as Record<string, unknown>;
    if (!title || !outcome || !instructions) {
      res.status(400).json({ error: 'Title, outcome, and instructions are required.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const respId = `resp_${crypto.randomUUID()}`;
    const capId = `cap_${crypto.randomUUID()}`;

    db.prepare(
      `INSERT INTO responsibilities (id, organization_id, department_id, title, outcome, criticality, clearance, owner_profile_id, provenance, created_at)
       VALUES (?, ?, ?, ?, ?, 'High', ?, ?, 'USER_ENTERED', ?)`
    ).run(respId, ctx.organizationId, ctx.profile.department_id, String(title), String(outcome), String(accessPolicy || 'Internal'), ctx.profile.id, nowIso);

    db.prepare(
      `INSERT INTO responsibility_capsules (id, organization_id, responsibility_id, title, outcome, owner_profile_id, instructions, approved_contacts_json, decision_reasoning, access_policy, evidence_state, freshness_status, review_due_date, version, provenance, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unverified', 'Current', ?, 1, 'USER_ENTERED', ?, ?)`
    ).run(
      capId,
      ctx.organizationId,
      respId,
      String(title),
      String(outcome),
      ctx.profile.id,
      String(instructions),
      JSON.stringify(Array.isArray(approvedContacts) ? approvedContacts : []),
      String(decisionReasoning || ''),
      String(accessPolicy || 'Internal'),
      new Date(Date.now() + 30 * 86400000).toISOString(),
      nowIso,
      nowIso
    );

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'CAPSULE_CREATED', 'responsibility_capsule', capId);
    res.status(201).json({ ok: true, id: capId, responsibilityId: respId });
  });

  app.put('/api/capsules/:id', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const capId = String(req.params.id);
    const { instructions, evidenceState, regressionReason } = req.body as {
      instructions?: string;
      evidenceState?: string;
      regressionReason?: string;
    };

    const existing = db
      .prepare(`SELECT * FROM responsibility_capsules WHERE id = ? AND organization_id = ?`)
      .get(capId, ctx.organizationId) as
      | { id: string; owner_profile_id: string; access_policy: ClearanceLevel; version: number; instructions: string; evidence_state: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Responsibility capsule not found.' });
      return;
    }

    if (existing.owner_profile_id !== ctx.profile.id && !isManagerOrAbove(ctx.role)) {
      res.status(403).json({ error: 'Only the capsule owner or a Manager/Admin can modify capsule instructions.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const nextVersion = existing.version + 1;
    db.prepare(
      `UPDATE responsibility_capsules SET instructions = ?, evidence_state = ?, version = ?, updated_at = ?, last_verified_at = ?
       WHERE id = ? AND organization_id = ?`
    ).run(
      instructions ?? existing.instructions,
      evidenceState ?? existing.evidence_state,
      nextVersion,
      nowIso,
      evidenceState === 'Verified' ? nowIso : null,
      capId,
      ctx.organizationId
    );

    const reopened = triggerHandoverRegression(
      db,
      ctx.organizationId,
      capId,
      regressionReason || `Capsule updated to v${nextVersion} — affected verifications reopened.`,
      ctx.profile.id,
      ctx.profile.nickname
    );

    res.json({ ok: true, version: nextVersion, reopenedVerifications: reopened });
  });

  app.post('/api/assets', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { title, category, fileType, contentSummary, tags, clearance, responsibilityId } = req.body as Record<string, unknown>;
    const allowedTypes = ['PDF', 'DOCX', 'XLSX', 'TXT', 'LINK'];
    const cleanType = String(fileType || 'TXT').toUpperCase();
    if (!allowedTypes.includes(cleanType)) {
      res.status(400).json({ error: 'Unsupported asset type. Allowed: PDF, DOCX, XLSX, TXT, LINK.' });
      return;
    }
    if (!title || !contentSummary) {
      res.status(400).json({ error: 'Title and summary are required.' });
      return;
    }

    const id = `ast_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO knowledge_assets (id, organization_id, responsibility_id, title, category, file_type, content_summary, tags_json, clearance, evidence_state, freshness_status, review_due_date, version, author_profile_id, provenance, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Evidence attached', 'Current', ?, 1, ?, 'USER_ENTERED', ?, ?)`
    ).run(
      id,
      ctx.organizationId,
      responsibilityId ? String(responsibilityId) : null,
      String(title).trim(),
      String(category || 'SOP'),
      cleanType,
      String(contentSummary).trim(),
      JSON.stringify(Array.isArray(tags) ? tags : []),
      String(clearance || 'Internal'),
      new Date(Date.now() + 45 * 86400000).toISOString(),
      ctx.profile.id,
      nowIso,
      nowIso
    );

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'ASSET_CREATED', 'knowledge_asset', id);
    res.status(201).json({ ok: true, id });
  });

  app.post('/api/assets/:id/verify', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isManagerOrAbove(ctx.role) && ctx.role !== 'Team Leader') {
      res.status(403).json({ error: 'Verifying knowledge assets requires Team Leader, Manager, or Admin role.' });
      return;
    }
    const assetId = String(req.params.id);
    const { evidenceState } = req.body as { evidenceState?: string };
    const nextState = evidenceState || 'Verified';
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE knowledge_assets SET evidence_state = ?, freshness_status = ?, last_verified_at = ?, updated_at = ?
       WHERE id = ? AND organization_id = ?`
    ).run(
      nextState,
      nextState === 'Outdated' ? 'Outdated' : 'Current',
      nextState === 'Verified' ? nowIso : null,
      nowIso,
      assetId,
      ctx.organizationId
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'ASSET_VERIFIED', 'knowledge_asset', assetId, {
      evidenceState: nextState,
    });
    res.json({ ok: true });
  });

  app.post('/api/decisions', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { title, context, chosenApproach, alternatives, failedApproaches, outcome, responsibilityId } = req.body as Record<string, unknown>;
    if (!title || !chosenApproach) {
      res.status(400).json({ error: 'Decision title and chosen approach are required.' });
      return;
    }
    const id = `dec_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO decisions (id, organization_id, responsibility_id, title, context, chosen_approach, alternatives_json, failed_approaches_json, approver_profile_id, outcome, decided_at, provenance)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USER_ENTERED')`
    ).run(
      id,
      ctx.organizationId,
      responsibilityId ? String(responsibilityId) : null,
      String(title),
      String(context || ''),
      String(chosenApproach),
      JSON.stringify(Array.isArray(alternatives) ? alternatives : []),
      JSON.stringify(Array.isArray(failedApproaches) ? failedApproaches : []),
      ctx.profile.id,
      String(outcome || 'Recorded in Organizational Black Box'),
      new Date().toISOString()
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'DECISION_RECORDED', 'decision', id);
    res.status(201).json({ ok: true, id });
  });

  app.get('/api/graph', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const profiles = db
      .prepare(`SELECT id, nickname, member_code, job_designation FROM profiles WHERE organization_id = ? AND is_demo_visitor = 0`)
      .all(ctx.organizationId) as Array<{ id: string; nickname: string; member_code: string; job_designation: string }>;
    const resps = db
      .prepare(`SELECT id, title, criticality, owner_profile_id, backup_profile_id, clearance, department_id FROM responsibilities WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{
      id: string;
      title: string;
      criticality: string;
      owner_profile_id: string;
      backup_profile_id: string | null;
      clearance: ClearanceLevel;
      department_id: string | null;
    }>;
    const deps = db
      .prepare(`SELECT id, source_id, target_id, dependency_kind, is_critical FROM dependencies WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; source_id: string; target_id: string; dependency_kind: string; is_critical: number }>;

    const nodes: Array<{ id: string; label: string; kind: string; meta: string; x: number; y: number }> = [];
    const edges: Array<{ id: string; source: string; target: string; label: string; critical?: boolean }> = [];

    profiles.slice(0, 8).forEach((p, idx) => {
      nodes.push({
        id: p.id,
        label: p.nickname,
        kind: 'member',
        meta: `${p.member_code} · ${p.job_designation}`,
        x: 60 + (idx % 4) * 240,
        y: 40 + Math.floor(idx / 4) * 260,
      });
    });

    resps.forEach((r, idx) => {
      const allowed = canAccessClearance(
        ctx,
        r.clearance,
        r.department_id,
        r.owner_profile_id,
        r.backup_profile_id,
        hasPassportForRecord(db, ctx.organizationId, ctx.profile.id, 'responsibility', r.id, 'read')
      );
      nodes.push({
        id: r.id,
        label: allowed ? r.title : 'Restricted Responsibility',
        kind: 'responsibility',
        meta: `${r.criticality} · ${r.clearance}`,
        x: 100 + idx * 210,
        y: 170,
      });
      if (r.owner_profile_id) {
        edges.push({ id: `e_own_${r.id}`, source: r.owner_profile_id, target: r.id, label: 'Owner' });
      }
      if (r.backup_profile_id) {
        edges.push({ id: `e_bak_${r.id}`, source: r.backup_profile_id, target: r.id, label: 'Backup' });
      }
    });

    deps.forEach((d) => {
      edges.push({
        id: d.id,
        source: d.source_id,
        target: d.target_id,
        label: d.dependency_kind,
        critical: d.is_critical === 1,
      });
    });

    res.json({ nodes, edges });
  });

  // --- People & Teams (Pseudonymous Directory) ---
  app.get('/api/people', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const departments = db
      .prepare(`SELECT id, name FROM departments WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; name: string }>;
    const deptMap = new Map(departments.map((d) => [d.id, d.name]));

    const profiles = db
      .prepare(
        `SELECT p.id, p.member_code, p.nickname, p.job_designation, p.department_id, p.clearance, p.skills_json, p.availability_status, p.workload_pct, p.avatar_json, r.role
         FROM profiles p
         JOIN user_roles r ON p.user_id = r.user_id AND p.organization_id = r.organization_id
         WHERE p.organization_id = ? AND p.is_demo_visitor = 0`
      )
      .all(ctx.organizationId) as Array<{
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
      role: AccessRole;
    }>;

    const recommendations = recommendBackups(db, ctx.organizationId, ctx.profile.id, ctx.profile.department_id);

    res.json({
      departments,
      members: profiles.map((m) => ({
        ...m,
        departmentName: m.department_id ? deptMap.get(m.department_id) || 'General' : 'General',
        skills: JSON.parse(m.skills_json || '[]'),
        avatar: JSON.parse(m.avatar_json),
      })),
      backupRecommendations: recommendations,
    });
  });

  app.post('/api/people/disclose', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (ctx.role !== 'Organization Head' && ctx.role !== 'Transition Admin') {
      res.status(403).json({
        error: 'Identity disclosure requires Organization Head or Transition Admin authorization.',
      });
      return;
    }
    const { targetProfileId, justification } = req.body as { targetProfileId?: string; justification?: string };
    if (!targetProfileId || !justification || justification.trim().length < 8) {
      res.status(400).json({ error: 'Target member and audit justification (min 8 chars) are required.' });
      return;
    }

    const profile = db
      .prepare(`SELECT user_id, nickname, member_code FROM profiles WHERE id = ? AND organization_id = ?`)
      .get(targetProfileId, ctx.organizationId) as { user_id: string; nickname: string; member_code: string } | undefined;
    if (!profile) {
      res.status(404).json({ error: 'Member not found in organization.' });
      return;
    }

    const identity = db
      .prepare(`SELECT legal_name, personal_email, employee_ref FROM private_identities WHERE user_id = ? AND organization_id = ?`)
      .get(profile.user_id, ctx.organizationId) as { legal_name: string; personal_email: string; employee_ref: string } | undefined;

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'IDENTITY_DISCLOSED', 'private_identity', targetProfileId, {
      targetNickname: profile.nickname,
      justification: justification.trim(),
    });

    res.json({
      ok: true,
      disclosed: identity || null,
      auditedNotice: 'This disclosure has been permanently recorded in the append-only audit log.',
    });
  });

  // --- Continuity Intelligence ---
  app.get('/api/intelligence/overview', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const gaps = runNegativeSpaceEngine(db, ctx.organizationId);
    const mvc = runMinimumViableContinuity(db, ctx.organizationId);
    const simulations = db
      .prepare(`SELECT * FROM simulation_runs WHERE organization_id = ? ORDER BY created_at DESC LIMIT 6`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;
    const handovers = (
      db
        .prepare(`SELECT * FROM handovers WHERE organization_id = ?`)
        .all(ctx.organizationId) as Array<{
        id: string;
        organization_id: string;
        handover_code: string;
        title: string;
        status: string;
        owner_profile_id: string;
        recipient_profile_id: string | null;
        reviewer_profile_id: string | null;
        approver_profile_id: string | null;
        department_id: string | null;
      }>
    ).filter((h) => canAccessHandover(db, ctx, h, 'read'));

    const readinessScores = handovers.map((h) => ({
      handoverId: h.id,
      handoverCode: h.handover_code,
      title: h.title,
      status: h.status,
      ...computeHandoverReadiness(db, ctx.organizationId, h.id),
    }));

    const continuityScore = readinessScores.length
      ? Math.round(readinessScores.reduce((a, b) => a + b.score, 0) / readinessScores.length)
      : 0;

    res.json({
      continuityScore,
      gaps,
      minimumViableContinuity: mvc,
      readinessScores,
      simulationHistory: simulations.map((s) => ({
        ...s,
        result: JSON.parse(String(s.result_json)),
      })),
    });
  });

  app.post('/api/intelligence/simulate', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { targetProfileId, absenceType } = req.body as { targetProfileId?: string; absenceType?: string };
    if (!targetProfileId) {
      res.status(400).json({ error: 'Select a team member to simulate.' });
      return;
    }
    const result = runSurvivalSimulation(
      db,
      ctx.organizationId,
      targetProfileId,
      absenceType || 'Sudden Departure',
      ctx.profile.id
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'SURVIVAL_SIMULATION_RUN', 'profile', targetProfileId, {
      absenceType: absenceType || 'Sudden Departure',
    });
    res.json({ ok: true, simulation: result });
  });

  app.post('/api/intelligence/knapsack', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const availableHours = Math.max(0.5, Number(req.body?.availableHours || 4));
    const tasks = db
      .prepare(
        `SELECT t.id, t.title, t.priority, t.estimated_hours, p.nickname as owner_nickname
         FROM tasks t
         LEFT JOIN profiles p ON t.owner_profile_id = p.id
         WHERE t.organization_id = ? AND t.status != 'Completed'`
      )
      .all(ctx.organizationId) as Array<{
      id: string;
      title: string;
      priority: string;
      estimated_hours: number;
      owner_nickname: string;
    }>;
    res.json({ ok: true, plan: runTimeConstrainedKnapsack(tasks, availableHours) });
  });

  // --- Successor, Independent Review Verification Lab & Record-Bound Access Passports ---
  app.get('/api/successor/workspace', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    expireScheduledCoverages(db, ctx.organizationId);

    const plans = db
      .prepare(`SELECT * FROM onboarding_plans WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; successor_profile_id: string; duration_days: number; shadow_period_days: number; handover_id: string }>;
    const items = db
      .prepare(`SELECT * FROM onboarding_items WHERE organization_id = ? ORDER BY day_target ASC`)
      .all(ctx.organizationId);

    const allTasks = db
      .prepare(
        `SELECT vt.*, p.nickname as successor_nickname, rc.title as capsule_title, rc.version as current_capsule_version
         FROM verification_tasks vt
         LEFT JOIN profiles p ON vt.successor_profile_id = p.id
         LEFT JOIN responsibility_capsules rc ON vt.capsule_id = rc.id
         WHERE vt.organization_id = ? ORDER BY vt.created_at DESC`
      )
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const verificationTasks = isManagerOrAbove(ctx.role) || ctx.isDemoSandbox
      ? allTasks
      : allTasks.filter((t) => !t.successor_profile_id || t.successor_profile_id === ctx.profile.id);

    const verificationResults = db
      .prepare(
        `SELECT vr.*, rp.nickname as reviewer_nickname, sp.nickname as successor_nickname
         FROM verification_results vr
         LEFT JOIN profiles rp ON vr.reviewer_profile_id = rp.id
         LEFT JOIN profiles sp ON vr.successor_profile_id = sp.id
         WHERE vr.organization_id = ? ORDER BY vr.created_at DESC`
      )
      .all(ctx.organizationId);

    const allPassports = db
      .prepare(
        `SELECT p.*, pr.nickname as holder_nickname, pr.member_code as holder_code
         FROM access_passports p
         JOIN profiles pr ON p.holder_profile_id = pr.id
         WHERE p.organization_id = ? ORDER BY p.created_at DESC`
      )
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const passports = isManagerOrAbove(ctx.role)
      ? allPassports
      : allPassports.filter((p) => p.holder_profile_id === ctx.profile.id);

    const allRequests = db
      .prepare(
        `SELECT ar.*, pr.nickname as requester_nickname
         FROM access_requests ar
         JOIN profiles pr ON ar.requester_profile_id = pr.id
         WHERE ar.organization_id = ? ORDER BY ar.created_at DESC`
      )
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    const accessRequests = isAdminRole(ctx.role)
      ? allRequests
      : allRequests.filter((r) => r.requester_profile_id === ctx.profile.id);

    res.json({
      plans,
      onboardingItems: items,
      verificationTasks,
      verificationResults,
      passports: passports.map((p) => ({
        ...p,
        allowedActions: JSON.parse(String(p.allowed_actions_json || '["read"]')),
      })),
      accessRequests,
    });
  });

  app.patch('/api/successor/onboarding/:itemId', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const itemId = String(req.params.itemId);
    const completed = req.body?.completed ? 1 : 0;
    db.prepare(`UPDATE onboarding_items SET completed = ? WHERE id = ? AND organization_id = ?`).run(
      completed,
      itemId,
      ctx.organizationId
    );
    res.json({ ok: true });
  });

  // Successor evidence submission ONLY — NEVER marks Passed!
  app.post('/api/successor/verify/:taskId/submit', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const taskId = String(req.params.taskId);
    const { submissionText } = req.body as { submissionText?: string };
    if (!submissionText || submissionText.trim().length < 10) {
      res.status(400).json({ error: 'Evidence or Reverse Handover explanation (min 10 chars) is required.' });
      return;
    }

    const task = db
      .prepare(`SELECT * FROM verification_tasks WHERE id = ? AND organization_id = ?`)
      .get(taskId, ctx.organizationId) as
      | { id: string; successor_profile_id: string | null }
      | undefined;

    if (!task) {
      res.status(404).json({ error: 'Verification task not found.' });
      return;
    }

    if (task.successor_profile_id && task.successor_profile_id !== ctx.profile.id && !ctx.isDemoSandbox && !isAdminRole(ctx.role)) {
      res.status(403).json({ error: 'Only the assigned successor can submit evidence for this task.' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE verification_tasks
       SET status = 'Evidence Submitted', evidence_submission_text = ?, evidence_submitted_by = ?, evidence_submitted_at = ?
       WHERE id = ? AND organization_id = ?`
    ).run(submissionText.trim(), ctx.profile.id, nowIso, taskId, ctx.organizationId);

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'VERIFICATION_EVIDENCE_SUBMITTED', 'verification_task', taskId);
    res.json({ ok: true, status: 'Evidence Submitted' });
  });

  // Independent Reviewer verification assessment (reviewer !== successor)
  app.post('/api/successor/verify/:taskId/review', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isManagerOrAbove(ctx.role) && ctx.role !== 'Team Leader') {
      res.status(403).json({ error: 'Independent review requires Team Leader, Manager, or Admin role.' });
      return;
    }
    const taskId = String(req.params.taskId);
    const { passed, reviewNote, gapFingerprints, suggestedFix } = req.body as {
      passed?: boolean;
      reviewNote?: string;
      gapFingerprints?: string[];
      suggestedFix?: string;
    };

    const task = db
      .prepare(`SELECT * FROM verification_tasks WHERE id = ? AND organization_id = ?`)
      .get(taskId, ctx.organizationId) as
      | {
          id: string;
          capsule_id: string;
          successor_profile_id: string | null;
          evidence_submission_text: string | null;
          evidence_submitted_by: string | null;
        }
      | undefined;

    if (!task) {
      res.status(404).json({ error: 'Verification task not found.' });
      return;
    }

    const actualSuccessorId = task.successor_profile_id || task.evidence_submitted_by || '';
    if (actualSuccessorId && actualSuccessorId === ctx.profile.id) {
      res.status(403).json({
        error: 'Policy violation: the successor cannot review or approve their own verification task.',
      });
      return;
    }

    const cap = db
      .prepare(`SELECT version FROM responsibility_capsules WHERE id = ? AND organization_id = ?`)
      .get(task.capsule_id, ctx.organizationId) as { version: number } | undefined;

    const nextStatus = passed ? 'Passed' : 'Failed';
    const nowIso = new Date().toISOString();
    const submission = (reviewNote || task.evidence_submission_text || '').trim();
    if (!submission) {
      res.status(400).json({ error: 'Successor evidence or reviewer assessment note is required.' });
      return;
    }

    db.prepare(
      `UPDATE verification_tasks SET status = ?, capsule_version = ? WHERE id = ? AND organization_id = ?`
    ).run(nextStatus, cap?.version || 1, taskId, ctx.organizationId);

    db.prepare(
      `INSERT INTO verification_results (id, organization_id, verification_task_id, successor_profile_id, submission_text, passed, reviewer_profile_id, gap_fingerprints_json, suggested_fix, reviewed_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      ctx.organizationId,
      taskId,
      actualSuccessorId || ctx.profile.id,
      submission,
      passed ? 1 : 0,
      ctx.profile.id,
      JSON.stringify(Array.isArray(gapFingerprints) ? gapFingerprints : []),
      suggestedFix || (passed ? 'Independent reviewer confirmed capability.' : 'Remediate gap fingerprint items.'),
      nowIso,
      nowIso
    );

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'VERIFICATION_REVIEWED', 'verification_task', taskId, {
      nextStatus,
      reviewerProfileId: ctx.profile.id,
      gapFingerprints: gapFingerprints || [],
    });

    res.json({ ok: true, status: nextStatus });
  });

  // Keep legacy endpoint safely blocking successor self-pass
  app.post('/api/successor/verify/:taskId', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (req.body?.passed) {
      res.status(403).json({
        error: 'Direct self-pass is disabled. Submit evidence via /submit and have an independent reviewer assess via /review.',
      });
      return;
    }
    const taskId = String(req.params.taskId);
    const { submissionText } = req.body as { submissionText?: string };
    if (!submissionText || submissionText.trim().length < 10) {
      res.status(400).json({ error: 'Evidence text (min 10 chars) is required.' });
      return;
    }
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE verification_tasks SET status = 'Evidence Submitted', evidence_submission_text = ?, evidence_submitted_by = ?, evidence_submitted_at = ?
       WHERE id = ? AND organization_id = ?`
    ).run(submissionText.trim(), ctx.profile.id, nowIso, taskId, ctx.organizationId);
    res.json({ ok: true, status: 'Evidence Submitted' });
  });

  app.post('/api/passports', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isManagerOrAbove(ctx.role)) {
      res.status(403).json({ error: 'Issuing an Access Passport requires Manager or Admin approval.' });
      return;
    }
    const { holderProfileId, targetType, targetId, allowedActions, scopeLabel, clearance, daysValid } = req.body as Record<string, unknown>;
    if (!holderProfileId || !targetType || !targetId || !scopeLabel) {
      res.status(400).json({ error: 'Holder, explicit targetType, targetId, and scope label are required.' });
      return;
    }

    const holder = db
      .prepare(`SELECT id FROM profiles WHERE id = ? AND organization_id = ?`)
      .get(String(holderProfileId), ctx.organizationId);
    if (!holder) {
      res.status(400).json({ error: 'Passport holder must belong to the same organization.' });
      return;
    }

    // Verify target record belongs to same organization
    const tType = String(targetType);
    const tId = String(targetId);
    const tableMap: Record<string, string> = {
      handover: 'handovers',
      responsibility_capsule: 'responsibility_capsules',
      knowledge_asset: 'knowledge_assets',
      responsibility: 'responsibilities',
      resource: 'resources',
    };
    const tableName = tableMap[tType];
    if (!tableName) {
      res.status(400).json({ error: 'Invalid targetType for Access Passport.' });
      return;
    }
    const targetExists = db
      .prepare(`SELECT id FROM ${tableName} WHERE id = ? AND organization_id = ?`)
      .get(tId, ctx.organizationId);
    if (!targetExists) {
      res.status(404).json({ error: 'Target record not found in your organization.' });
      return;
    }

    const actions =
      Array.isArray(allowedActions) && allowedActions.length > 0
        ? allowedActions.map(String)
        : ['read'];

    const id = `pas_${crypto.randomUUID()}`;
    const code = generatePassportCode(db);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + Math.max(1, Number(daysValid || 7)) * 86400000).toISOString();

    db.prepare(
      `INSERT INTO access_passports (id, organization_id, passport_code, holder_profile_id, target_type, target_id, allowed_actions_json, scope_label, clearance, approved_by_profile_id, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)`
    ).run(
      id,
      ctx.organizationId,
      code,
      String(holderProfileId),
      tType,
      tId,
      JSON.stringify(actions),
      String(scopeLabel),
      String(clearance || 'Department-restricted'),
      ctx.profile.id,
      expiresAt,
      nowIso
    );

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'ACCESS_PASSPORT_ISSUED', 'access_passport', id, {
      code,
      targetType: tType,
      targetId: tId,
      allowedActions: actions,
      scopeLabel,
    });
    res.status(201).json({ ok: true, id, passportCode: code });
  });

  app.post('/api/passports/:id/revoke', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isManagerOrAbove(ctx.role)) {
      res.status(403).json({ error: 'Revoking an Access Passport requires Manager or Admin role.' });
      return;
    }
    const id = String(req.params.id);
    const nowIso = new Date().toISOString();
    db.prepare(`UPDATE access_passports SET status = 'Revoked', revoked_at = ? WHERE id = ? AND organization_id = ?`).run(
      nowIso,
      id,
      ctx.organizationId
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'ACCESS_PASSPORT_REVOKED', 'access_passport', id);
    res.json({ ok: true });
  });

  app.post('/api/access-requests', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { targetType, targetId, targetLabel, justification } = req.body as Record<string, unknown>;
    if (!targetId || !justification) {
      res.status(400).json({ error: 'Target and justification are required.' });
      return;
    }
    const id = `areq_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO access_requests (id, organization_id, requester_profile_id, target_type, target_id, target_label, justification, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`
    ).run(
      id,
      ctx.organizationId,
      ctx.profile.id,
      String(targetType || 'handover'),
      String(targetId),
      String(targetLabel || 'Restricted record'),
      String(justification),
      new Date().toISOString()
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'ACCESS_REQUESTED', String(targetType || 'record'), String(targetId));
    res.status(201).json({ ok: true, id });
  });

  app.post('/api/access-requests/:id/decide', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isAdminRole(ctx.role)) {
      res.status(403).json({ error: 'Only Admins or Transition Admins can approve access requests.' });
      return;
    }
    const reqId = String(req.params.id);
    const decision = req.body?.decision === 'Approved' ? 'Approved' : 'Denied';
    const ar = db
      .prepare(`SELECT * FROM access_requests WHERE id = ? AND organization_id = ?`)
      .get(reqId, ctx.organizationId) as
      | { id: string; requester_profile_id: string; target_type: string; target_id: string; target_label: string }
      | undefined;

    if (!ar) {
      res.status(404).json({ error: 'Access request not found.' });
      return;
    }

    db.prepare(
      `UPDATE access_requests SET status = ?, reviewed_by_profile_id = ? WHERE id = ? AND organization_id = ?`
    ).run(decision, ctx.profile.id, reqId, ctx.organizationId);

    // If approved, automatically issue a scoped 7-day read passport bound to the requested record
    if (decision === 'Approved') {
      db.prepare(
        `INSERT INTO access_passports (id, organization_id, passport_code, holder_profile_id, target_type, target_id, allowed_actions_json, scope_label, clearance, approved_by_profile_id, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, '["read"]', ?, 'Department-restricted', ?, 'Active', ?, ?)`
      ).run(
        `pas_${crypto.randomUUID()}`,
        ctx.organizationId,
        generatePassportCode(db),
        ar.requester_profile_id,
        ar.target_type,
        ar.target_id,
        ar.target_label,
        ctx.profile.id,
        new Date(Date.now() + 7 * 86400000).toISOString(),
        new Date().toISOString()
      );
    }

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'ACCESS_REQUEST_DECIDED', 'access_request', reqId, {
      decision,
    });
    res.json({ ok: true });
  });

  // --- NEXUS AI (Gemini + Prepare Handover + Scoped Execution History) ---
  app.get('/api/ai/status', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const cfg = getAiConfig();
    const rawExecutions = db
      .prepare(`SELECT * FROM ai_tool_executions WHERE organization_id = ? ORDER BY created_at DESC LIMIT 20`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;

    // Scope execution history strictly to caller's own runs unless Manager/Admin
    const scopedExecutions = (
      isManagerOrAbove(ctx.role)
        ? rawExecutions
        : rawExecutions.filter((e) => e.profile_id === ctx.profile.id)
    ).slice(0, 15);

    res.json({
      configured: cfg.configured,
      model: cfg.model,
      tools: NEXUS_TOOL_CATALOG,
      executions: scopedExecutions.map((e) => ({
        ...e,
        input: JSON.parse(String(e.input_json || '{}')),
        output: JSON.parse(String(e.output_json || '{}')),
      })),
    });
  });

  app.post('/api/ai/run', requireAuth, rateLimit('ai_run', 20, 60_000), async (req: AuthedRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const { toolName, params, userPrompt } = req.body as {
        toolName?: string;
        params?: Record<string, unknown>;
        userPrompt?: string;
      };
      const result = await executeNexusTool(
        db,
        ctx,
        toolName || 'generate_daily_briefing',
        params || {},
        userPrompt
      );
      if (result.status === 'unconfigured') {
        res.status(503).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ status: 'error', message: (err as Error).message });
    }
  });

  app.post('/api/ai/prepare-handover', requireAuth, rateLimit('ai_prepare', 15, 60_000), async (req: AuthedRequest, res) => {
    try {
      const ctx = req.authCtx!;
      const { handoverId, responsibilityId, topic } = req.body as {
        handoverId?: string;
        responsibilityId?: string;
        topic?: string;
      };
      const result = await prepareHandoverWithNexus(db, ctx, { handoverId, responsibilityId, topic });
      if (result.status === 'unavailable') {
        res.status(503).json(result);
        return;
      }
      if (result.status === 'forbidden') {
        res.status(403).json({ error: result.message });
        return;
      }
      if (result.status === 'error') {
        res.status(400).json({ error: result.message });
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/ai/prepare-handover/approve', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { executionId, draft } = req.body as { executionId?: string; draft?: Record<string, unknown> };
    if (!executionId) {
      res.status(400).json({ error: 'executionId is required.' });
      return;
    }
    const result = approvePreparedHandover(db, ctx, executionId, draft || {});
    if (!result.ok) {
      res.status(result.statusCode).json({ error: result.error });
      return;
    }
    res.status(result.statusCode).json({
      ok: true,
      handoverId: result.handoverId,
      handoverCode: result.handoverCode,
      link: `/app/handovers?lookup=${encodeURIComponent(result.handoverCode || '')}`,
    });
  });

  app.post('/api/ai/executions/:id/approve', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const execId = String(req.params.id);
    const exec = db
      .prepare(`SELECT profile_id FROM ai_tool_executions WHERE id = ? AND organization_id = ?`)
      .get(execId, ctx.organizationId) as { profile_id: string } | undefined;
    if (!exec) {
      res.status(404).json({ error: 'AI execution not found.' });
      return;
    }
    if (exec.profile_id !== ctx.profile.id && !isManagerOrAbove(ctx.role)) {
      res.status(403).json({ error: 'Not authorized to review this AI execution.' });
      return;
    }
    const approve = req.body?.approve !== false;
    const status = approve ? 'approved' : 'rejected';
    db.prepare(
      `UPDATE ai_tool_executions SET approval_status = ? WHERE id = ? AND organization_id = ?`
    ).run(status, execId, ctx.organizationId);
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'AI_ACTION_REVIEWED', 'ai_tool_execution', execId, {
      status,
    });
    res.json({ ok: true, approvalStatus: status });
  });

  // --- Template-Specific Modules ---
  app.get('/api/template-records', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const rows = db
      .prepare(`SELECT * FROM template_records WHERE organization_id = ? ORDER BY created_at DESC`)
      .all(ctx.organizationId) as Array<Record<string, unknown>>;
    res.json({
      experienceFamily: ctx.organization.experience_family,
      records: rows.map((r) => ({ ...r, payload: JSON.parse(String(r.payload_json || '{}')) })),
    });
  });

  app.post('/api/template-records', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const { moduleKey, title, payload } = req.body as {
      moduleKey?: string;
      title?: string;
      payload?: Record<string, unknown>;
    };
    if (!moduleKey || !title) {
      res.status(400).json({ error: 'Module key and title are required.' });
      return;
    }
    const id = `trec_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO template_records (id, organization_id, experience_family, module_key, title, payload_json, author_profile_id, provenance, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'USER_ENTERED', ?)`
    ).run(
      id,
      ctx.organizationId,
      ctx.organization.experience_family,
      moduleKey,
      title,
      JSON.stringify(payload || {}),
      ctx.profile.id,
      new Date().toISOString()
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'TEMPLATE_RECORD_CREATED', 'template_record', id, {
      moduleKey,
    });
    res.status(201).json({ ok: true, id });
  });

  // --- Reports, Governance, Notifications & Admin ---
  app.get('/api/reports/overview', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    const allHandovers = db
      .prepare(`SELECT * FROM handovers WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{
      id: string;
      organization_id: string;
      status: string;
      urgency: string;
      handover_type: string;
      department_id: string | null;
      owner_profile_id: string;
      recipient_profile_id: string | null;
      reviewer_profile_id: string | null;
      approver_profile_id: string | null;
    }>;

    // Scope reports to authorized handovers for the caller
    const handovers = allHandovers.filter((h) => canAccessHandover(db, ctx, h, 'read'));

    const departments = db
      .prepare(`SELECT id, name FROM departments WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{ id: string; name: string }>;
    const capsules = db
      .prepare(`SELECT freshness_status, evidence_state, access_policy, owner_profile_id, successor_profile_id FROM responsibility_capsules WHERE organization_id = ?`)
      .all(ctx.organizationId) as Array<{
      freshness_status: string;
      evidence_state: string;
      access_policy: ClearanceLevel;
      owner_profile_id: string;
      successor_profile_id: string | null;
    }>;
    const authorizedCapsules = capsules.filter((c) =>
      canAccessClearance(ctx, c.access_policy, null, c.owner_profile_id, c.successor_profile_id)
    );

    const auditLogs = isAdminRole(ctx.role)
      ? db
          .prepare(`SELECT * FROM audit_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT 40`)
          .all(ctx.organizationId)
      : db
          .prepare(`SELECT * FROM audit_logs WHERE organization_id = ? AND actor_user_id = ? ORDER BY created_at DESC LIMIT 40`)
          .all(ctx.organizationId, ctx.userId);

    const statusCounts: Record<string, number> = {};
    for (const h of handovers) {
      statusCounts[h.status] = (statusCounts[h.status] || 0) + 1;
    }

    const deptHealth = departments.map((d) => ({
      department: d.name,
      handovers: handovers.filter((h) => h.department_id === d.id).length,
    }));

    const healthChecks = {
      day7: `${authorizedCapsules.filter((c) => c.freshness_status === 'Current').length}/${authorizedCapsules.length} authorized capsules current`,
      day30: `${handovers.filter((h) => h.status === 'Accepted' || h.status === 'Completed').length}/${handovers.length} authorized handovers accepted or completed`,
      day90: `${authorizedCapsules.filter((c) => c.evidence_state === 'Verified').length}/${authorizedCapsules.length} authorized capsules evidence-verified`,
    };

    res.json({
      statusChart: Object.entries(statusCounts).map(([name, value]) => ({ name, value })),
      deptChart: deptHealth,
      healthChecks,
      auditLogs,
    });
  });

  app.get('/api/admin/overview', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isAdminRole(ctx.role)) {
      res.status(403).json({ error: 'Permission denied: Administration requires Organization Admin or Transition Admin role.' });
      return;
    }

    const members = db
      .prepare(
        `SELECT p.id, p.user_id, p.member_code, p.nickname, p.job_designation, p.clearance, r.role
         FROM profiles p
         JOIN user_roles r ON p.user_id = r.user_id AND p.organization_id = r.organization_id
         WHERE p.organization_id = ? AND p.is_demo_visitor = 0`
      )
      .all(ctx.organizationId);

    const invitations = db
      .prepare(`SELECT id, invited_role, expires_at, used_at, created_at FROM invitations WHERE organization_id = ? ORDER BY created_at DESC`)
      .all(ctx.organizationId);

    const departments = db
      .prepare(`SELECT * FROM departments WHERE organization_id = ?`)
      .all(ctx.organizationId);

    const securityEvents = db
      .prepare(`SELECT * FROM audit_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT 30`)
      .all(ctx.organizationId);

    res.json({ members, invitations, departments, securityEvents });
  });

  app.post('/api/admin/invitations', requireAuth, rateLimit('admin_invite', 15, 60_000), (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isAdminRole(ctx.role)) {
      res.status(403).json({ error: 'Only admins can create invitations.' });
      return;
    }
    if (ctx.isDemoSandbox) {
      res.status(403).json({ error: 'Demo sandbox visitors cannot issue external invitations.' });
      return;
    }
    const { invitedRole, departmentId } = req.body as { invitedRole?: AccessRole; departmentId?: string };
    const role: AccessRole = invitedRole || 'Member';
    const rawToken = `ORV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 72 * 3600_000).toISOString();

    db.prepare(
      `INSERT INTO invitations (id, organization_id, token_hash, invited_role, department_id, created_by_user_id, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      crypto.randomUUID(),
      ctx.organizationId,
      hashToken(rawToken),
      role,
      departmentId || null,
      ctx.userId,
      expiresAt,
      nowIso
    );

    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'INVITATION_CREATED', 'invitation', null, {
      invitedRole: role,
    });
    res.status(201).json({ ok: true, inviteToken: rawToken, expiresAt });
  });

  app.post('/api/admin/roles', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    if (!isAdminRole(ctx.role)) {
      res.status(403).json({ error: 'Only authorized admins can change member roles.' });
      return;
    }
    const { targetUserId, newRole } = req.body as { targetUserId?: string; newRole?: AccessRole };
    if (!targetUserId || !newRole) {
      res.status(400).json({ error: 'Target user and role are required.' });
      return;
    }
    if (targetUserId === ctx.userId) {
      res.status(403).json({ error: 'Users cannot self-assign or elevate their own role.' });
      return;
    }
    db.prepare(`UPDATE user_roles SET role = ?, granted_by = ? WHERE organization_id = ? AND user_id = ?`).run(
      newRole,
      ctx.userId,
      ctx.organizationId,
      targetUserId
    );
    appendAuditLog(db, ctx.organizationId, ctx.userId, ctx.profile.nickname, 'ROLE_CHANGED', 'user_role', targetUserId, {
      newRole,
    });
    res.json({ ok: true });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const ctx = req.authCtx!;
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND organization_id = ? AND recipient_profile_id = ?`).run(
      String(req.params.id),
      ctx.organizationId,
      ctx.profile.id
    );
    res.json({ ok: true });
  });
}
