import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { getDb } from './db.ts';
import { hashToken } from './auth.ts';
import { expireScheduledCoverages } from './dal.ts';
import { registerApiRoutes } from './routes.ts';
import { DEMO_ORG_ID } from './seed.ts';

async function runTests() {
  // Ensure deterministic clean AI/email state for negative-path tests
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevEmailUrl = process.env.EMAIL_WEBHOOK_URL;
  delete process.env.GEMINI_API_KEY;
  delete process.env.EMAIL_WEBHOOK_URL;

  const db = getDb(':memory:');
  const app = express();
  app.use(express.json());
  registerApiRoutes(app, db);

  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const request = async (
    method: string,
    path: string,
    body?: unknown,
    cookie?: string
  ): Promise<{
    status: number;
    data: Record<string, any>;
    text?: string;
    cookie?: string;
    contentType: string;
    contentDisposition: string;
  }> => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        'X-Requested-With': 'XMLHttpRequest',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    const parsedCookie = setCookie ? setCookie.split(';')[0] : cookie;
    const contentType = res.headers.get('content-type') || '';
    const contentDisposition = res.headers.get('content-disposition') || '';
    if (contentType.includes('application/pdf')) {
      const buf = Buffer.from(await res.arrayBuffer());
      return {
        status: res.status,
        data: {},
        text: buf.toString('latin1'),
        cookie: parsedCookie,
        contentType,
        contentDisposition,
      };
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    return { status: res.status, data, cookie: parsedCookie, contentType, contentDisposition };
  };

  const post = (path: string, body: unknown, cookie?: string) => request('POST', path, body, cookie);
  const get = (path: string, cookie?: string) => request('GET', path, undefined, cookie);

  const makeSessionForSeededMember = (userId: string, orgId: string): string => {
    const rawSession = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 3600_000).toISOString();
    db.prepare(
      `INSERT INTO sessions (id, user_id, organization_id, token_hash, is_demo_sandbox, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).run(`ses_${crypto.randomUUID()}`, userId, orgId, hashToken(rawSession), expiresAt, new Date().toISOString());
    return `orvix_session=${rawSession}`;
  };

  let emailServer: http.Server | null = null;

  try {
    // 1. Cross-organization tenant isolation
    const userA = await post('/api/auth/signup', {
      email: 'alpha@org-a.invalid',
      password: 'StrongPassword123!',
      nickname: 'AlphaNode',
      organizationName: 'Organization Alpha',
      templateKey: 'startup',
      acceptedLegal: true,
    });
    assert.equal(userA.status, 201, 'User A signup should succeed');
    assert.equal(userA.data.role, 'Organization Admin', 'First org creator becomes admin');

    const hdoA = await post(
      '/api/handovers',
      { title: 'Alpha Secret Handover', reason: 'Founder leave', handoverType: 'Temporary' },
      userA.cookie
    );
    assert.equal(hdoA.status, 201);
    const codeA = hdoA.data.handoverCode as string;

    const userB = await post('/api/auth/signup', {
      email: 'beta@org-b.invalid',
      password: 'StrongPassword123!',
      nickname: 'BetaNode',
      organizationName: 'Organization Beta',
      templateKey: 'tech_club',
      acceptedLegal: true,
    });
    assert.equal(userB.status, 201);

    const crossLookup = await get(`/api/handovers/lookup/${codeA}`, userB.cookie);
    assert.equal(crossLookup.status, 404, 'Cross-organization handover lookup must fail safely');

    const orgBHandovers = await get('/api/handovers', userB.cookie);
    assert.equal(orgBHandovers.data.handovers.length, 0, 'Org B must see zero handovers from Org A');

    // 2. RBAC & self-elevation tests
    const inviteRes = await post('/api/admin/invitations', { invitedRole: 'Member' }, userA.cookie);
    assert.equal(inviteRes.status, 201);

    const memberA = await post('/api/auth/signup', {
      email: 'member@org-a.invalid',
      password: 'StrongPassword123!',
      nickname: 'GammaMember',
      mode: 'join_invite',
      inviteToken: inviteRes.data.inviteToken,
      acceptedLegal: true,
    });
    assert.equal(memberA.status, 201);
    assert.equal(memberA.data.role, 'Member', 'Invited member receives fixed invite role');

    assert.equal((await get('/api/admin/overview', memberA.cookie)).status, 403, 'Member cannot read admin console');
    assert.equal(
      (await post('/api/admin/invitations', { invitedRole: 'Organization Admin' }, memberA.cookie)).status,
      403,
      'Member cannot issue invitations'
    );
    assert.equal(
      (await post('/api/demo/switch-role', { previewRole: 'Organization Admin' }, memberA.cookie)).status,
      403,
      'Non-demo user cannot switch own role'
    );

    // 3. Pseudonymity check
    const dirRes = await get('/api/people', memberA.cookie);
    assert.ok(!JSON.stringify(dirRes.data).includes('alpha@org-a.invalid'), 'Private email must never appear in people directory');

    // 4. Demo sandbox cannot issue external invitations
    const demo = await post('/api/demo/enter', { previewRole: 'Organization Admin' });
    assert.equal(demo.status, 200);
    assert.equal(
      (await post('/api/admin/invitations', { invitedRole: 'Member' }, demo.cookie)).status,
      403,
      'Demo sandbox cannot issue invitations'
    );

    // 5. Same-org unrelated-department Member isolation + record-bound Access Passports
    // Seeded ORVIX Demo Corp:
    // - Cipher (usr_demo_cipher / prof_demo_cipher): Manager, dept_platform
    // - Pixel (usr_demo_pixel / prof_demo_pixel): Member, dept_platform, recipient of hdo_demo_1
    // - Vega or Kite? Let's invite a fresh Member in dept_partner inside DEMO_ORG_ID using Atlas
    const atlasCookie = makeSessionForSeededMember('usr_demo_atlas', DEMO_ORG_ID);
    const cipherCookie = makeSessionForSeededMember('usr_demo_cipher', DEMO_ORG_ID);
    const pixelCookie = makeSessionForSeededMember('usr_demo_pixel', DEMO_ORG_ID);

    const partnerInvite = await post(
      '/api/admin/invitations',
      { invitedRole: 'Member', departmentId: 'dept_partner' },
      atlasCookie
    );
    assert.equal(partnerInvite.status, 201);
    const partnerMember = await post('/api/auth/signup', {
      email: 'partner.member@orvix-demo.invalid',
      password: 'StrongPassword123!',
      nickname: 'PartnerWatcher',
      mode: 'join_invite',
      inviteToken: partnerInvite.data.inviteToken,
      acceptedLegal: true,
    });
    assert.equal(partnerMember.status, 201);

    // Partner member cannot open/lookup/export hdo_demo_1 (dept_platform, Echo -> Pixel)
    const hdo1Row = db.prepare(`SELECT id, handover_code FROM handovers WHERE id = 'hdo_demo_1'`).get() as {
      id: string;
      handover_code: string;
    };
    const partnerList = await get('/api/handovers', partnerMember.cookie);
    assert.ok(
      !partnerList.data.handovers.some((h: { id: string }) => h.id === 'hdo_demo_1'),
      'Unrelated-department Member must not receive hdo_demo_1 in /api/handovers'
    );
    const partnerLookup = await get(`/api/handovers/lookup/${hdo1Row.handover_code}`, partnerMember.cookie);
    assert.equal(partnerLookup.status, 403, 'Lookup by exact HDO code must still deny unauthorized Member');
    assert.equal(partnerLookup.data.restricted, true);
    assert.equal(partnerLookup.data.summary_text, undefined, 'Restricted lookup must omit sensitive fields');

    const partnerPdf = await get(`/api/handovers/hdo_demo_1/certificate.pdf`, partnerMember.cookie);
    assert.equal(partnerPdf.status, 403, 'PDF export must deny unauthorized Member');

    // Issue passport bound to an UNRELATED record (hdo_demo_2) -> must NOT unlock hdo_demo_1
    const partnerProfId = (db.prepare(`SELECT id FROM profiles WHERE nickname = 'PartnerWatcher'`).get() as { id: string }).id;
    const unrelatedPassport = await post(
      '/api/passports',
      {
        holderProfileId: partnerProfId,
        targetType: 'handover',
        targetId: 'hdo_demo_2',
        allowedActions: ['read'],
        scopeLabel: 'Wrong handover scope',
        daysValid: 2,
      },
      atlasCookie
    );
    assert.equal(unrelatedPassport.status, 201);
    assert.equal(
      (await get(`/api/handovers/lookup/${hdo1Row.handover_code}`, partnerMember.cookie)).status,
      403,
      'Passport bound to hdo_demo_2 must NOT unlock hdo_demo_1'
    );

    // Issue explicit hdo_demo_1-bound passport -> unlocks hdo_demo_1, then revoke -> immediately blocks
    const validPassport = await post(
      '/api/passports',
      {
        holderProfileId: partnerProfId,
        targetType: 'handover',
        targetId: 'hdo_demo_1',
        allowedActions: ['read'],
        scopeLabel: 'Audit review read access to hdo_demo_1',
        daysValid: 5,
      },
      atlasCookie
    );
    assert.equal(validPassport.status, 201);
    assert.equal(
      (await get(`/api/handovers/lookup/${hdo1Row.handover_code}`, partnerMember.cookie)).status,
      200,
      'Explicit hdo_demo_1-bound passport must grant read access'
    );

    // Revoke immediately
    const revokeRes = await post(`/api/passports/${validPassport.data.id}/revoke`, {}, atlasCookie);
    assert.equal(revokeRes.status, 200);
    assert.equal(
      (await get(`/api/handovers/lookup/${hdo1Row.handover_code}`, partnerMember.cookie)).status,
      403,
      'Revoking Access Passport must block access immediately'
    );

    // Expired passport check
    const expiringPassport = await post(
      '/api/passports',
      {
        holderProfileId: partnerProfId,
        targetType: 'handover',
        targetId: 'hdo_demo_1',
        allowedActions: ['read'],
        scopeLabel: 'Short-lived review',
        daysValid: 1,
      },
      atlasCookie
    );
    db.prepare(`UPDATE access_passports SET expires_at = ? WHERE id = ?`).run(
      new Date(Date.now() - 60_000).toISOString(),
      expiringPassport.data.id
    );
    assert.equal(
      (await get(`/api/handovers/lookup/${hdo1Row.handover_code}`, partnerMember.cookie)).status,
      403,
      'Expired Access Passport must not grant access'
    );

    // 6. Successor self-verification blocked + seeded blocked hdo_demo_1 resolution -> Completion Certificate
    const selfPassLegacy = await post('/api/successor/verify/ver_1', { submissionText: 'Attempt self-pass', passed: true }, pixelCookie);
    assert.equal(selfPassLegacy.status, 403, 'Successor must not self-pass via legacy endpoint');

    const selfReviewAttempt = await post(
      '/api/successor/verify/ver_1/review',
      { passed: true, reviewNote: 'Self-review attempt' },
      pixelCookie
    );
    assert.equal(selfReviewAttempt.status, 403, 'Successor cannot self-review ver_1');

    // Attempt early approval while blockers exist -> 409
    const blockedApprove = await post('/api/handovers/hdo_demo_1/respond', { action: 'approve' }, cipherCookie);
    assert.equal(blockedApprove.status, 409, 'Blocked handover must reject approval');

    // Pre-completion PDF must explicitly state NOT a Completion Certificate
    const prePdf = await get('/api/handovers/hdo_demo_1/certificate.pdf', cipherCookie);
    assert.equal(prePdf.status, 200);
    assert.ok(
      prePdf.contentDisposition.includes('StatusReport.pdf') &&
        prePdf.text?.includes('Pre-Completion Status Report') &&
        !prePdf.text?.includes('Digital Handover Completion Certificate'),
      'Pre-completion PDF must not pose as a Completion Certificate'
    );

    // Resolve Blocker 1: Manager verifies critical dep_1
    assert.equal((await post('/api/dependencies/dep_1/verify', { status: 'Verified' }, cipherCookie)).status, 200);
    // Resolve Blocker 2: Issue bound passport for Pixel on hdo_demo_1
    assert.equal(
      (
        await post(
          '/api/passports',
          {
            holderProfileId: 'prof_demo_pixel',
            targetType: 'handover',
            targetId: 'hdo_demo_1',
            allowedActions: ['read', 'verify'],
            scopeLabel: 'Failover transition scoped passport',
            daysValid: 14,
          },
          cipherCookie
        )
      ).status,
      201
    );
    // Resolve Blocker 3: Independent reviewer (Cipher) passes ver_1
    assert.equal(
      (
        await post(
          '/api/successor/verify/ver_1/review',
          { passed: true, reviewNote: 'Verified replica promotion steps in staging.' },
          cipherCookie
        )
      ).status,
      200
    );

    // Lifecycle transitions: Evidence Submitted -> Reviewed -> Approved -> Completed
    assert.equal((await post('/api/handovers/hdo_demo_1/respond', { action: 'review_pass' }, cipherCookie)).status, 200);
    assert.equal((await post('/api/handovers/hdo_demo_1/respond', { action: 'approve' }, cipherCookie)).status, 200);
    const complete1 = await post('/api/handovers/hdo_demo_1/respond', { action: 'complete' }, cipherCookie);
    assert.equal(complete1.status, 200);
    assert.equal(complete1.data.status, 'Completed');

    // Idempotent repeat complete
    const completeRepeat = await post('/api/handovers/hdo_demo_1/respond', { action: 'complete' }, cipherCookie);
    assert.equal(completeRepeat.status, 200);
    assert.equal(completeRepeat.data.alreadyCompleted, true, 'Repeat complete must be idempotent');

    // Temporary coverage record created + scheduled expiry works
    const covRow = db
      .prepare(`SELECT id, status FROM temporary_coverages WHERE handover_id = 'hdo_demo_1'`)
      .get() as { id: string; status: string } | undefined;
    assert.ok(covRow && covRow.status === 'Active', 'Temporary handover completion creates Active coverage row');
    db.prepare(`UPDATE temporary_coverages SET ends_at = ? WHERE id = ?`).run(
      new Date(Date.now() - 60_000).toISOString(),
      covRow.id
    );
    const expiredCount = expireScheduledCoverages(db, DEMO_ORG_ID);
    assert.equal(expiredCount, 1, 'Expired temporary coverage must transition automatically');

    // Completed PDF must be a Completion Certificate
    const certPdf = await get('/api/handovers/hdo_demo_1/certificate.pdf', cipherCookie);
    assert.equal(certPdf.status, 200);
    assert.ok(
      certPdf.contentDisposition.includes('Certificate.pdf') &&
        certPdf.text?.includes('Digital Handover Completion Certificate'),
      'Completed handover PDF must be titled Digital Handover Completion Certificate'
    );

    // 7. Permanent handover atomically reassigns ownership to successor
    const permRespId = `resp_perm_${crypto.randomUUID()}`;
    const permCapId = `cap_perm_${crypto.randomUUID()}`;
    const permTaskId = `tsk_perm_${crypto.randomUUID()}`;
    const permVerTaskId = `vt_perm_${crypto.randomUUID()}`;
    const alphaProfileId = (db.prepare(`SELECT id FROM profiles WHERE nickname = 'AlphaNode'`).get() as { id: string }).id;
    const gammaProfileId = (db.prepare(`SELECT id FROM profiles WHERE nickname = 'GammaMember'`).get() as { id: string }).id;
    const orgAId = (db.prepare(`SELECT organization_id FROM profiles WHERE id = ?`).get(alphaProfileId) as { organization_id: string }).organization_id;
    const nowIso = new Date().toISOString();
    const dueIso = new Date(Date.now() + 30 * 86400000).toISOString();

    db.prepare(
      `INSERT INTO responsibilities (id, organization_id, title, outcome, criticality, clearance, owner_profile_id, created_at)
       VALUES (?, ?, 'Permanent Ops Ownership', 'Run ops cleanly', 'High', 'Internal', ?, ?)`
    ).run(permRespId, orgAId, alphaProfileId, nowIso);
    db.prepare(
      `INSERT INTO responsibility_capsules (id, organization_id, responsibility_id, title, outcome, owner_profile_id, instructions, approved_contacts_json, access_policy, evidence_state, freshness_status, review_due_date, version, updated_at, created_at)
       VALUES (?, ?, ?, 'Permanent Ops Capsule', 'Run ops cleanly', ?, 'Step 1: Verify health; Step 2: Rotate logs.', '["AlphaNode"]', 'Internal', 'Verified', 'Current', ?, 1, ?, ?)`
    ).run(permCapId, orgAId, permRespId, alphaProfileId, dueIso, nowIso, nowIso);
    db.prepare(
      `INSERT INTO tasks (id, organization_id, responsibility_id, owner_profile_id, title, status, priority, estimated_hours, created_at)
       VALUES (?, ?, ?, ?, 'Open Permanent Task', 'Open', 'High', 1, ?)`
    ).run(permTaskId, orgAId, permRespId, alphaProfileId, nowIso);
    db.prepare(
      `INSERT INTO verification_tasks (id, organization_id, capsule_id, capsule_version, successor_profile_id, task_type, prompt, acceptance_criteria, is_mandatory, status, created_at)
       VALUES (?, ?, ?, 1, ?, 'Reverse Handover', 'Explain permanent ops verification steps.', 'Matches capsule checklist', 1, 'Pending', ?)`
    ).run(permVerTaskId, orgAId, permCapId, gammaProfileId, nowIso);

    const permHdo = await post(
      '/api/handovers',
      {
        title: 'Permanent Ops Handover',
        reason: 'Graduation',
        handoverType: 'Permanent',
        recipientProfileId: gammaProfileId,
        capsuleIds: [permCapId],
        responsibilityIds: [permRespId],
        taskIds: [permTaskId],
        shareNow: true,
      },
      userA.cookie
    );
    assert.equal(permHdo.status, 201);
    const permId = permHdo.data.id as string;
    assert.equal(
      (await post(`/api/successor/verify/${permVerTaskId}/submit`, { submissionText: 'Verified health endpoint and log rotation schedule cleanly.' }, memberA.cookie)).status,
      200
    );
    assert.equal(
      (await post(`/api/successor/verify/${permVerTaskId}/review`, { passed: true, reviewNote: 'Verified independently' }, userA.cookie)).status,
      200
    );
    assert.equal((await post(`/api/handovers/${permId}/respond`, { action: 'accept' }, memberA.cookie)).status, 200);
    assert.equal((await post(`/api/handovers/${permId}/respond`, { action: 'submit_evidence' }, memberA.cookie)).status, 200);
    assert.equal((await post(`/api/handovers/${permId}/respond`, { action: 'review_pass' }, userA.cookie)).status, 200);
    assert.equal((await post(`/api/handovers/${permId}/respond`, { action: 'approve' }, userA.cookie)).status, 200);
    assert.equal((await post(`/api/handovers/${permId}/respond`, { action: 'complete' }, userA.cookie)).status, 200);

    const reassignedResp = db.prepare(`SELECT owner_profile_id FROM responsibilities WHERE id = ?`).get(permRespId) as { owner_profile_id: string };
    const reassignedTask = db.prepare(`SELECT owner_profile_id FROM tasks WHERE id = ?`).get(permTaskId) as { owner_profile_id: string };
    assert.equal(reassignedResp.owner_profile_id, gammaProfileId, 'Permanent handover must reassign responsibility owner');
    assert.equal(reassignedTask.owner_profile_id, gammaProfileId, 'Permanent handover must reassign open task owner');

    // 8. NEXUS unavailability when GEMINI_API_KEY missing
    const aiPrep = await post('/api/ai/prepare-handover', { topic: 'Failover' }, cipherCookie);
    assert.equal(aiPrep.status, 503, 'NEXUS must return 503 when Gemini key is unconfigured');
    assert.ok(String(aiPrep.data.message).includes('NEXUS is unavailable'));

    // 9. Password recovery unavailable vs single-use token flow
    const noEmailRecover = await post('/api/auth/recover', { email: 'alpha@org-a.invalid' });
    assert.equal(noEmailRecover.status, 503, 'Recovery must return 503 when EMAIL_WEBHOOK_URL is unset');

    let capturedToken = '';
    emailServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const parsed = JSON.parse(raw) as { resetUrl?: string };
        const urlObj = new URL(parsed.resetUrl || '');
        capturedToken = urlObj.searchParams.get('resetToken') || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => emailServer!.listen(0, () => resolve()));
    const emailPort = (emailServer.address() as { port: number }).port;
    process.env.EMAIL_WEBHOOK_URL = `http://127.0.0.1:${emailPort}/send`;

    const emailRecover = await post('/api/auth/recover', { email: 'alpha@org-a.invalid' });
    assert.equal(emailRecover.status, 200);
    assert.ok(capturedToken.length > 10, 'Recovery email delivery should carry single-use token');

    const resetOk = await post('/api/auth/reset-password', {
      token: capturedToken,
      newPassword: 'UpdatedStrongPassword99!',
    });
    assert.equal(resetOk.status, 200, 'Single-use token must reset password');

    const resetReuse = await post('/api/auth/reset-password', {
      token: capturedToken,
      newPassword: 'AnotherPassword99!',
    });
    assert.equal(resetReuse.status, 400, 'Reusing single-use reset token must be rejected');

    console.log('ALL ORVIX SECURITY, PASSPORT, LIFECYCLE & RECOVERY TESTS PASSED (9/9)');
  } finally {
    if (prevGeminiKey !== undefined) process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevEmailUrl !== undefined) process.env.EMAIL_WEBHOOK_URL = prevEmailUrl;
    else delete process.env.EMAIL_WEBHOOK_URL;
    emailServer?.close();
    server.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
