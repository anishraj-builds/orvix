import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  appendAuditLog,
  computeHandoverReadiness,
  generateHandoverCode,
  generatePassportCode,
} from './dal.ts';
import type { AvatarConfig, ExperienceFamily } from './types.ts';

export const DEMO_ORG_ID = 'org_orvix_demo_corp';

function makeAvatar(
  presetId: number,
  primaryColor: string,
  accentColor: string,
  bgColor: string,
  expression: AvatarConfig['expression'] = 'calm',
  accessory: AvatarConfig['accessory'] = 'visor'
): string {
  return JSON.stringify({
    presetId,
    primaryColor,
    accentColor,
    bgColor,
    expression,
    accessory,
  } satisfies AvatarConfig);
}

export function seedTemplatesCatalog(db: DatabaseSync): void {
  const templates = [
    {
      key: 'company',
      name: 'Company',
      experience_family: 'corporate',
      description:
        'Structured corporate transitions with hierarchical approvals, access passports, and compliance sign-off.',
      terminology: {
        unitLabel: 'Department',
        leadLabel: 'Department Head',
        transferLabel: 'Corporate Handover',
        signatureModule: 'Hierarchical Approval Workflow',
      },
    },
    {
      key: 'government',
      name: 'Government Department',
      experience_family: 'corporate',
      description:
        'Public-sector continuity with strict clearance tiers, escalation chains, and formal audit trails.',
      terminology: {
        unitLabel: 'Division',
        leadLabel: 'Division Director',
        transferLabel: 'Official Handover',
        signatureModule: 'Hierarchical Approval Workflow',
      },
    },
    {
      key: 'college',
      name: 'College',
      experience_family: 'education',
      description:
        'Semester and academic cohort handovers with faculty mentor oversight and project continuity.',
      terminology: {
        unitLabel: 'Faculty / Lab',
        leadLabel: 'Faculty Mentor',
        transferLabel: 'Batch Handover',
        signatureModule: 'Club Legacy & Knowledge Bridge',
      },
    },
    {
      key: 'tech_club',
      name: 'Technical Club',
      experience_family: 'education',
      description:
        'Batch-to-batch leadership transfer, hackathon runbooks, event replay, and senior-to-junior knowledge bridges.',
      terminology: {
        unitLabel: 'Guild / Chapter',
        leadLabel: 'Club Lead',
        transferLabel: 'Legacy Transfer',
        signatureModule: 'Club Legacy & Knowledge Bridge',
      },
    },
    {
      key: 'ngo',
      name: 'NGO',
      experience_family: 'education',
      description:
        'Volunteer and coordinator handovers preserving donor context, field protocols, and community partnerships.',
      terminology: {
        unitLabel: 'Program',
        leadLabel: 'Program Coordinator',
        transferLabel: 'Stewardship Transfer',
        signatureModule: 'Club Legacy & Knowledge Bridge',
      },
    },
    {
      key: 'startup',
      name: 'Startup',
      experience_family: 'startup',
      description:
        'Fast one-click handover, AI Founder Brain, multi-role tracking, and rapid customer continuity.',
      terminology: {
        unitLabel: 'Pod',
        leadLabel: 'Founder / Lead',
        transferLabel: 'Rapid Handover',
        signatureModule: 'AI Founder Brain',
      },
    },
  ];

  const stmt = db.prepare(
    `INSERT OR REPLACE INTO organization_templates (key, name, experience_family, description, terminology_json)
     VALUES (?, ?, ?, ?, ?)`
  );
  for (const t of templates) {
    stmt.run(t.key, t.name, t.experience_family, t.description, JSON.stringify(t.terminology));
  }
}

export function ensureDemoOrganizationSeeded(db: DatabaseSync): void {
  seedTemplatesCatalog(db);

  const existing = db
    .prepare(`SELECT id FROM organizations WHERE id = ?`)
    .get(DEMO_ORG_ID);
  if (existing) return;

  const now = new Date();
  const iso = (daysOffset = 0) =>
    new Date(now.getTime() + daysOffset * 86400000).toISOString();

  db.prepare(
    `INSERT INTO organizations (id, name, template_key, experience_family, is_demo, created_at)
     VALUES (?, ?, 'company', 'corporate', 1, ?)`
  ).run(DEMO_ORG_ID, 'ORVIX Demo Corp', iso(-45));

  const depts = [
    { id: 'dept_platform', name: 'Platform Reliability' },
    { id: 'dept_treasury', name: 'Treasury & Procurement' },
    { id: 'dept_security', name: 'Security Governance' },
    { id: 'dept_partner', name: 'Partner Operations' },
  ];
  for (const d of depts) {
    db.prepare(
      `INSERT INTO departments (id, organization_id, name, created_at) VALUES (?, ?, ?, ?)`
    ).run(d.id, DEMO_ORG_ID, d.name, iso(-45));
  }

  // 1 Admin, 3 Managers, 8 Employees = 12 members
  const members: Array<{
    userId: string;
    profileId: string;
    code: string;
    nickname: string;
    role: string;
    designation: string;
    deptId: string;
    clearance: string;
    skills: string[];
    avail: string;
    workload: number;
    avatar: string;
  }> = [
    {
      userId: 'usr_demo_atlas',
      profileId: 'prof_demo_atlas',
      code: 'MEM-101',
      nickname: 'Atlas',
      role: 'Organization Admin',
      designation: 'Continuity Systems Admin',
      deptId: 'dept_security',
      clearance: 'Confidential',
      skills: ['Governance', 'Access Control', 'Audit'],
      avail: 'Available',
      workload: 55,
      avatar: makeAvatar(1, '#FFF21A', '#A66BFF', '#171717', 'calm', 'visor'),
    },
    {
      userId: 'usr_demo_cipher',
      profileId: 'prof_demo_cipher',
      code: 'MEM-102',
      nickname: 'Cipher',
      role: 'Manager',
      designation: 'Reliability Engineering Lead',
      deptId: 'dept_platform',
      clearance: 'Department-restricted',
      skills: ['Kubernetes', 'Incident Response', 'Databases', 'SRE'],
      avail: 'Available',
      workload: 72,
      avatar: makeAvatar(2, '#A66BFF', '#FFF21A', '#252525', 'focused', 'antenna'),
    },
    {
      userId: 'usr_demo_nova',
      profileId: 'prof_demo_nova',
      code: 'MEM-103',
      nickname: 'Nova',
      role: 'Manager',
      designation: 'Treasury Operations Manager',
      deptId: 'dept_treasury',
      clearance: 'Confidential',
      skills: ['Payroll', 'Vendor Contracts', 'Compliance', 'ERP'],
      avail: 'Busy',
      workload: 84,
      avatar: makeAvatar(3, '#FFF21A', '#171717', '#A66BFF', 'calm', 'halo'),
    },
    {
      userId: 'usr_demo_orbit',
      profileId: 'prof_demo_orbit',
      code: 'MEM-104',
      nickname: 'Orbit',
      role: 'Manager',
      designation: 'Partner Success Lead',
      deptId: 'dept_partner',
      clearance: 'Department-restricted',
      skills: ['SLA Management', 'Escalations', 'Onboarding', 'Contracts'],
      avail: 'Available',
      workload: 60,
      avatar: makeAvatar(4, '#A66BFF', '#FAFAF7', '#171717', 'curious', 'node'),
    },
    {
      userId: 'usr_demo_echo',
      profileId: 'prof_demo_echo',
      code: 'MEM-105',
      nickname: 'Echo',
      role: 'Team Leader',
      designation: 'Database Custodian',
      deptId: 'dept_platform',
      clearance: 'Confidential',
      skills: ['PostgreSQL', 'Backups', 'Kubernetes', 'Terraform'],
      avail: 'On Leave Soon',
      workload: 78,
      avatar: makeAvatar(5, '#FFF21A', '#A66BFF', '#252525', 'alert', 'visor'),
    },
    {
      userId: 'usr_demo_pixel',
      profileId: 'prof_demo_pixel',
      code: 'MEM-106',
      nickname: 'Pixel',
      role: 'Member',
      designation: 'Cloud Infrastructure Engineer',
      deptId: 'dept_platform',
      clearance: 'Department-restricted',
      skills: ['Kubernetes', 'Terraform', 'Observability', 'Databases'],
      avail: 'Available',
      workload: 45,
      avatar: makeAvatar(6, '#A66BFF', '#FFF21A', '#171717', 'curious', 'antenna'),
    },
    {
      userId: 'usr_demo_ember',
      profileId: 'prof_demo_ember',
      code: 'MEM-107',
      nickname: 'Ember',
      role: 'Member',
      designation: 'Procurement Analyst',
      deptId: 'dept_treasury',
      clearance: 'Department-restricted',
      skills: ['Vendor Contracts', 'ERP', 'Invoicing'],
      avail: 'Available',
      workload: 52,
      avatar: makeAvatar(7, '#FFF21A', '#252525', '#A66BFF', 'calm', 'none'),
    },
    {
      userId: 'usr_demo_vector',
      profileId: 'prof_demo_vector',
      code: 'MEM-108',
      nickname: 'Vector',
      role: 'Transition Admin',
      designation: 'People Transition Lead',
      deptId: 'dept_security',
      clearance: 'Confidential',
      skills: ['Compliance', 'Verification', 'Access Audits'],
      avail: 'Available',
      workload: 48,
      avatar: makeAvatar(8, '#A66BFF', '#171717', '#FFF21A', 'focused', 'halo'),
    },
    {
      userId: 'usr_demo_helix',
      profileId: 'prof_demo_helix',
      code: 'MEM-109',
      nickname: 'Helix',
      role: 'Member',
      designation: 'Security Operations Specialist',
      deptId: 'dept_security',
      clearance: 'Confidential',
      skills: ['IAM', 'Key Rotation', 'Audit', 'Incident Response'],
      avail: 'Available',
      workload: 62,
      avatar: makeAvatar(9, '#171717', '#FFF21A', '#A66BFF', 'focused', 'visor'),
    },
    {
      userId: 'usr_demo_flux',
      profileId: 'prof_demo_flux',
      code: 'MEM-110',
      nickname: 'Flux',
      role: 'Team Leader',
      designation: 'Partner Integration Architect',
      deptId: 'dept_partner',
      clearance: 'Internal',
      skills: ['API Webhooks', 'SLA Management', 'Onboarding'],
      avail: 'Available',
      workload: 66,
      avatar: makeAvatar(10, '#FFF21A', '#A66BFF', '#171717', 'curious', 'node'),
    },
    {
      userId: 'usr_demo_kite',
      profileId: 'prof_demo_kite',
      code: 'MEM-111',
      nickname: 'Kite',
      role: 'Member',
      designation: 'Finance Reconciliation Specialist',
      deptId: 'dept_treasury',
      clearance: 'Internal',
      skills: ['Payroll', 'Invoicing', 'Reconciliation'],
      avail: 'Available',
      workload: 40,
      avatar: makeAvatar(11, '#A66BFF', '#FFF21A', '#252525', 'calm', 'none'),
    },
    {
      userId: 'usr_demo_sage',
      profileId: 'prof_demo_sage',
      code: 'MEM-112',
      nickname: 'Sage',
      role: 'Member',
      designation: 'Account Escalation Coordinator',
      deptId: 'dept_partner',
      clearance: 'Internal',
      skills: ['Escalations', 'Onboarding', 'Documentation'],
      avail: 'Available',
      workload: 38,
      avatar: makeAvatar(12, '#FFF21A', '#171717', '#252525', 'calm', 'halo'),
    },
  ];

  const demoSalt = crypto.randomBytes(16).toString('hex');
  const demoHash = crypto.scryptSync('DemoOnly!NotForLogin', demoSalt, 64).toString('hex');

  for (const m of members) {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)`
    ).run(m.userId, `${m.nickname.toLowerCase()}@demo.orvix.invalid`, demoHash, demoSalt, iso(-45));

    db.prepare(
      `INSERT INTO profiles (id, organization_id, user_id, member_code, nickname, job_designation, department_id, clearance, skills_json, availability_status, workload_pct, avatar_json, avatar_completed, is_demo_visitor, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
    ).run(
      m.profileId,
      DEMO_ORG_ID,
      m.userId,
      m.code,
      m.nickname,
      m.designation,
      m.deptId,
      m.clearance,
      JSON.stringify(m.skills),
      m.avail,
      m.workload,
      m.avatar,
      iso(-45)
    );

    db.prepare(
      `INSERT INTO private_identities (id, organization_id, user_id, legal_name, personal_email, employee_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `priv_${m.profileId}`,
      DEMO_ORG_ID,
      m.userId,
      `Fictional Demo Identity (${m.code})`,
      `${m.code.toLowerCase()}@private-demo.invalid`,
      m.code,
      iso(-45)
    );

    db.prepare(
      `INSERT INTO user_roles (id, organization_id, user_id, role, granted_by, created_at)
       VALUES (?, ?, ?, ?, 'system_seed', ?)`
    ).run(`role_${m.profileId}`, DEMO_ORG_ID, m.userId, m.role, iso(-45));

    db.prepare(
      `INSERT INTO memberships (id, organization_id, user_id, status, purpose, created_at)
       VALUES (?, ?, ?, 'active', 'seed', ?)`
    ).run(`mem_${m.profileId}`, DEMO_ORG_ID, m.userId, iso(-45));
  }

  // Responsibilities
  const resps = [
    {
      id: 'resp_db_failover',
      deptId: 'dept_platform',
      title: 'Primary Cluster Failover & Point-in-Time Recovery',
      outcome: 'Restore production database within 15 minutes during regional outage without data loss.',
      criticality: 'Critical',
      clearance: 'Department-restricted',
      owner: 'prof_demo_echo',
      backup: 'prof_demo_pixel',
    },
    {
      id: 'resp_payroll_cycle',
      deptId: 'dept_treasury',
      title: 'Bi-Weekly Vendor & Contractor Settlement Run',
      outcome: 'Execute verified settlement approvals before Friday 16:00 UTC cutoff.',
      criticality: 'Critical',
      clearance: 'Confidential',
      owner: 'prof_demo_nova',
      backup: 'prof_demo_ember',
    },
    {
      id: 'resp_key_rotation',
      deptId: 'dept_security',
      title: 'Quarterly KMS & Service Token Rotation',
      outcome: 'Rotate all signing certificates and webhook secrets with zero service interruption.',
      criticality: 'High',
      clearance: 'Confidential',
      owner: 'prof_demo_helix',
      backup: null,
    },
    {
      id: 'resp_partner_sla',
      deptId: 'dept_partner',
      title: 'Tier-1 Partner Webhook SLA Escalation',
      outcome: 'Triage integration latency alerts and coordinate sandbox recovery with partner engineers.',
      criticality: 'High',
      clearance: 'Internal',
      owner: 'prof_demo_flux',
      backup: 'prof_demo_sage',
    },
    {
      id: 'resp_audit_pack',
      deptId: 'dept_security',
      title: 'Monthly Access & Role Attestation Review',
      outcome: 'Audit temporary Access Passports and verify clearance boundaries across all departments.',
      criticality: 'Medium',
      clearance: 'Department-restricted',
      owner: 'prof_demo_vector',
      backup: 'prof_demo_atlas',
    },
  ];

  for (const r of resps) {
    db.prepare(
      `INSERT INTO responsibilities (id, organization_id, department_id, title, outcome, criticality, clearance, owner_profile_id, backup_profile_id, provenance, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNTHETIC_DEMO', ?)`
    ).run(r.id, DEMO_ORG_ID, r.deptId, r.title, r.outcome, r.criticality, r.clearance, r.owner, r.backup, iso(-30));
  }

  // Capsules
  const capsules = [
    {
      id: 'cap_db_failover',
      respId: 'resp_db_failover',
      title: 'Cluster Failover & WAL Recovery Capsule',
      outcome: 'Restore production database within 15 minutes during regional outage.',
      owner: 'prof_demo_echo',
      successor: 'prof_demo_pixel',
      instructions:
        '1. Confirm primary region heartbeat failure via Monitoring Console.\n2. Verify replica lag < 500ms before promotion.\n3. Run promote-replica command with change ticket ID.\n4. Update DNS CNAME weight and validate connection pool health.',
      pending: ['Verify failover drill checklist for Region B', 'Confirm new standby read-replica alert threshold'],
      contacts: ['Cipher (Reliability Lead)', 'On-call Storage Escalation Desk'],
      reasoning: 'Manual promotion gate prevents split-brain writes during transient network partitions.',
      exceptions: ['If replica lag exceeds 5s, pause promotion and snapshot WAL segment first.'],
      policy: 'Department-restricted',
      evidence: 'Verified',
      freshness: 'Current',
      dueDays: 35,
    },
    {
      id: 'cap_payroll_cycle',
      respId: 'resp_payroll_cycle',
      title: 'Vendor & Contractor Settlement Capsule',
      outcome: 'Execute verified bi-weekly settlement batch without missed cutoffs.',
      owner: 'prof_demo_nova',
      successor: 'prof_demo_ember',
      instructions:
        '1. Export approved invoice queue from ERP Ledger.\n2. Cross-check tax hold flags and bank IBAN checksums.\n3. Submit dual-control authorization batch before 14:00 UTC.',
      pending: ['Reconcile Q4 cloud infrastructure invoice discrepancy'],
      contacts: ['Kite (Reconciliation)', 'Treasury Dual-Sign Desk'],
      reasoning: 'Two-person verification stopped duplicate disbursements in earlier cycles.',
      exceptions: ['Invoices above threshold require Organization Head counter-sign.'],
      policy: 'Confidential',
      evidence: 'Evidence attached',
      freshness: 'Review required',
      dueDays: 5,
    },
    {
      id: 'cap_key_rotation',
      respId: 'resp_key_rotation',
      title: 'KMS & Webhook Signing Rotation Capsule',
      outcome: 'Zero-downtime dual-key rotation every 90 days.',
      owner: 'prof_demo_helix',
      successor: 'prof_demo_atlas',
      instructions:
        '1. Publish secondary public verification key 48h prior.\n2. Switch signing active key reference in Secret Vault.\n3. Monitor partner webhook signatures for 24h before retiring old key.',
      pending: ['Schedule next 90-day rotation window'],
      contacts: ['Flux (Partner Integration)'],
      reasoning: 'Dual-key overlap window avoids breaking external partner signature checks.',
      exceptions: ['Emergency revocation skips 48h window and triggers immediate partner broadcast.'],
      policy: 'Confidential',
      evidence: 'Verified',
      freshness: 'Current',
      dueDays: 42,
    },
    {
      id: 'cap_partner_sla',
      respId: 'resp_partner_sla',
      title: 'Partner Webhook SLA Escalation Capsule',
      outcome: 'Maintain 99.9% webhook delivery adherence for Tier-1 partners.',
      owner: 'prof_demo_flux',
      successor: 'prof_demo_sage',
      instructions:
        '1. Inspect dead-letter queue depth in Partner Console.\n2. Replay transient 5xx payloads after partner endpoint confirms healthy.\n3. Log root cause summary within 4 hours.',
      pending: ['Complete Partner Sandbox v2 migration guide'],
      contacts: ['Orbit (Partner Success Lead)'],
      reasoning: 'Automated exponential backoff caused queue spikes; curated replay prevents duplicates.',
      exceptions: ['Never replay payment-confirmation events without idempotency key verification.'],
      policy: 'Internal',
      evidence: 'Unverified',
      freshness: 'Outdated',
      dueDays: -4,
    },
  ];

  for (const c of capsules) {
    db.prepare(
      `INSERT INTO responsibility_capsules (
        id, organization_id, responsibility_id, title, outcome, owner_profile_id, successor_profile_id,
        instructions, pending_activities_json, approved_contacts_json, decision_reasoning, exceptions_json,
        access_policy, evidence_state, freshness_status, review_due_date, last_verified_at, version, provenance, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 2, 'SYNTHETIC_DEMO', ?, ?)`
    ).run(
      c.id,
      DEMO_ORG_ID,
      c.respId,
      c.title,
      c.outcome,
      c.owner,
      c.successor,
      c.instructions,
      JSON.stringify(c.pending),
      JSON.stringify(c.contacts),
      c.reasoning,
      JSON.stringify(c.exceptions),
      c.policy,
      c.evidence,
      c.freshness,
      iso(c.dueDays),
      c.evidence === 'Verified' ? iso(-7) : null,
      iso(-3),
      iso(-28)
    );
  }

  // Tasks
  const tasks = [
    { id: 'tsk_1', respId: 'resp_db_failover', owner: 'prof_demo_echo', title: 'Run failover rehearsal on staging replica', status: 'In Progress', priority: 'Critical', hours: 3 },
    { id: 'tsk_2', respId: 'resp_db_failover', owner: 'prof_demo_echo', title: 'Update alert routing playbook for standby node', status: 'Open', priority: 'High', hours: 1.5 },
    { id: 'tsk_3', respId: 'resp_payroll_cycle', owner: 'prof_demo_nova', title: 'Approve Q4 contractor settlement batch', status: 'Open', priority: 'Critical', hours: 2 },
    { id: 'tsk_4', respId: 'resp_partner_sla', owner: 'prof_demo_flux', title: 'Document webhook replay idempotency guardrails', status: 'Open', priority: 'High', hours: 2.5 },
    { id: 'tsk_5', respId: 'resp_key_rotation', owner: 'prof_demo_helix', title: 'Verify dual-key grace period telemetry', status: 'Completed', priority: 'Medium', hours: 1 },
  ];
  for (const t of tasks) {
    db.prepare(
      `INSERT INTO tasks (id, organization_id, responsibility_id, owner_profile_id, title, status, priority, due_date, estimated_hours, provenance, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNTHETIC_DEMO', ?)`
    ).run(t.id, DEMO_ORG_ID, t.respId, t.owner, t.title, t.status, t.priority, iso(4), t.hours, iso(-10));
  }

  // Dependencies
  const deps = [
    { id: 'dep_1', src: 'resp_db_failover', tgt: 'resp_partner_sla', kind: 'Runtime Data Feed', crit: 1, status: 'Active' },
    { id: 'dep_2', src: 'resp_key_rotation', tgt: 'resp_partner_sla', kind: 'Signing Credentials', crit: 1, status: 'Active' },
    { id: 'dep_3', src: 'resp_audit_pack', tgt: 'resp_payroll_cycle', kind: 'Compliance Sign-off', crit: 0, status: 'Verified' },
  ];
  for (const d of deps) {
    db.prepare(
      `INSERT INTO dependencies (id, organization_id, source_type, source_id, target_type, target_id, dependency_kind, is_critical, status, created_at)
       VALUES (?, ?, 'responsibility', ?, 'responsibility', ?, ?, ?, ?, ?)`
    ).run(d.id, DEMO_ORG_ID, d.src, d.tgt, d.kind, d.crit, d.status, iso(-20));
  }

  // Resources (secret references only, never raw keys)
  const resources = [
    { id: 'res_1', respId: 'resp_db_failover', name: 'Production DB Cluster Console', type: 'Infrastructure', ref: 'vault://prod/db-failover-role', clearance: 'Department-restricted' },
    { id: 'res_2', respId: 'resp_payroll_cycle', name: 'ERP Settlement Batch Portal', type: 'Finance System', ref: 'vault://treasury/erp-batch-signer', clearance: 'Confidential' },
    { id: 'res_3', respId: 'resp_key_rotation', name: 'KMS Key Vault Admin Policy', type: 'Security Vault', ref: 'vault://sec/kms-rotation-policy', clearance: 'Confidential' },
    { id: 'res_4', respId: 'resp_partner_sla', name: 'Partner Webhook Dead-Letter Queue', type: 'Operations Queue', ref: 'vault://ops/dlq-replay-cli', clearance: 'Internal' },
  ];
  for (const r of resources) {
    db.prepare(
      `INSERT INTO resources (id, organization_id, responsibility_id, name, resource_type, secret_ref, clearance, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(r.id, DEMO_ORG_ID, r.respId, r.name, r.type, r.ref, r.clearance, iso(-25));
  }

  // Decisions (Organizational Black Box)
  const decisions = [
    {
      id: 'dec_1',
      respId: 'resp_db_failover',
      title: 'Require manual promotion confirmation instead of automatic DNS failover',
      context: 'Transient packet loss between availability zones triggered a false-positive promotion in an earlier drill.',
      chosen: 'Operator-confirmed promotion via Change Ticket + automated pre-flight lag check.',
      alts: ['Fully automatic multi-region failover', 'Active-active multi-master writes'],
      failed: ['Unbounded auto-failover caused split-brain reconciliation overhead'],
      approver: 'prof_demo_cipher',
      outcome: 'Zero split-brain incidents across 4 subsequent regional drills.',
    },
    {
      id: 'dec_2',
      respId: 'resp_key_rotation',
      title: 'Adopt 48-hour dual-key overlap for partner webhook verification',
      context: 'Immediate key swap broke downstream partner verification pipelines running cached keys.',
      chosen: 'Publish secondary verification key 48 hours prior to switching primary signer.',
      alts: ['Synchronized partner maintenance window', 'Longer 1-year static keys'],
      failed: ['Hard midnight cutover caused 14% webhook rejection spikes'],
      approver: 'prof_demo_atlas',
      outcome: '100% continuous webhook verification across last 3 quarterly rotations.',
    },
  ];
  for (const d of decisions) {
    db.prepare(
      `INSERT INTO decisions (id, organization_id, responsibility_id, title, context, chosen_approach, alternatives_json, failed_approaches_json, approver_profile_id, outcome, decided_at, provenance)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNTHETIC_DEMO')`
    ).run(
      d.id,
      DEMO_ORG_ID,
      d.respId,
      d.title,
      d.context,
      d.chosen,
      JSON.stringify(d.alts),
      JSON.stringify(d.failed),
      d.approver,
      d.outcome,
      iso(-18)
    );
  }

  // Risks
  db.prepare(
    `INSERT INTO risks (id, organization_id, responsibility_id, title, severity, mitigation, status, provenance, created_at)
     VALUES ('rsk_1', ?, 'resp_key_rotation', 'Single-person dependency on KMS rotation schedule', 'High', 'Assign Atlas or Helix cross-training shadow session before next rotation.', 'Open', 'SYNTHETIC_DEMO', ?)`
  ).run(DEMO_ORG_ID, iso(-12));

  db.prepare(
    `INSERT INTO risks (id, organization_id, responsibility_id, title, severity, mitigation, status, provenance, created_at)
     VALUES ('rsk_2', ?, 'resp_partner_sla', 'Partner Sandbox v2 runbook is marked Outdated', 'Medium', 'Flux and Sage scheduled runbook refresh with live verification.', 'Open', 'SYNTHETIC_DEMO', ?)`
  ).run(DEMO_ORG_ID, iso(-6));

  // Knowledge Assets
  const assets = [
    {
      id: 'ast_1',
      respId: 'resp_db_failover',
      title: 'Regional Failover & WAL Replay Runbook (SOP-104)',
      cat: 'SOP',
      fileType: 'PDF',
      summary: 'Step-by-step failover procedure, replica lag thresholds, DNS weight switch, and post-recovery checks.',
      tags: ['database', 'failover', 'sre'],
      clearance: 'Department-restricted',
      evState: 'Verified',
      freshness: 'Current',
      due: 45,
      author: 'prof_demo_echo',
    },
    {
      id: 'ast_2',
      respId: 'resp_payroll_cycle',
      title: 'Treasury Settlement Cutoff & Dual-Control Policy',
      cat: 'Compliance',
      fileType: 'DOCX',
      summary: 'Covers invoice verification thresholds, IBAN validation, and escalation when approvers are unavailable.',
      tags: ['treasury', 'settlement', 'approval'],
      clearance: 'Confidential',
      evState: 'Evidence attached',
      freshness: 'Review required',
      due: 7,
      author: 'prof_demo_nova',
    },
    {
      id: 'ast_3',
      respId: 'resp_partner_sla',
      title: 'Partner Webhook DLQ Replay Matrix',
      cat: 'Architecture',
      fileType: 'XLSX',
      summary: 'Partner endpoint timeout mapping, idempotency verification rules, and escalation contacts.',
      tags: ['webhooks', 'partners', 'sla'],
      clearance: 'Internal',
      evState: 'Unverified',
      freshness: 'Outdated',
      due: -5,
      author: 'prof_demo_flux',
    },
    {
      id: 'ast_4',
      respId: 'resp_audit_pack',
      title: 'Quarterly Access Passport Governance Guide',
      cat: 'Security',
      fileType: 'TXT',
      summary: 'Rules for issuing time-boxed access passports, revocation procedures, and audit verification.',
      tags: ['security', 'passports', 'governance'],
      clearance: 'Organization-wide',
      evState: 'Verified',
      freshness: 'Current',
      due: 60,
      author: 'prof_demo_atlas',
    },
  ];
  for (const a of assets) {
    db.prepare(
      `INSERT INTO knowledge_assets (id, organization_id, responsibility_id, title, category, file_type, content_summary, tags_json, clearance, evidence_state, freshness_status, review_due_date, last_verified_at, version, author_profile_id, provenance, updated_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'SYNTHETIC_DEMO', ?, ?)`
    ).run(
      a.id,
      DEMO_ORG_ID,
      a.respId,
      a.title,
      a.cat,
      a.fileType,
      a.summary,
      JSON.stringify(a.tags),
      a.clearance,
      a.evState,
      a.freshness,
      iso(a.due),
      a.evState === 'Verified' ? iso(-10) : null,
      a.author,
      iso(-4),
      iso(-22)
    );
  }

  // 4 Handovers
  const handovers = [
    {
      id: 'hdo_demo_1',
      code: generateHandoverCode(db),
      title: 'Database Failover & Replication Stewardship',
      reason: 'Scheduled extended leave (3 weeks)',
      type: 'Temporary',
      mode: 'standard',
      urgency: 'High',
      duration: '21 days',
      owner: 'prof_demo_echo',
      recipient: 'prof_demo_pixel',
      reviewer: 'prof_demo_cipher',
      approver: 'prof_demo_atlas',
      dept: 'dept_platform',
      status: 'Evidence Submitted',
      summary: 'Temporary transfer of primary database failover and replica health oversight from Echo to Pixel during 3-week leave. Currently blocked until critical dependency dep_1 is verified, Pixel receives a handover-bound Access Passport, and Cipher passes the mandatory verification check.',
      script: 'Hi Pixel, I am transferring primary failover stewardship to you for the next 3 weeks. Verify the replica lag threshold before any promotion and attach your staging rehearsal log.',
      msg: 'Handover assigned: Database Failover Stewardship. Resolve blockers before completion sign-off.',
      capsules: ['cap_db_failover'],
      resps: ['resp_db_failover'],
      tasks: ['tsk_1', 'tsk_2'],
      snapshots: [{ capsuleId: 'cap_db_failover', version: 2 }],
      priorities: ['Verify critical dependency Runtime Data Feed', 'Issue handover-bound Access Passport to Pixel', 'Independent review pass by Cipher'],
      approvedAt: null,
      completedAt: null,
    },
    {
      id: 'hdo_demo_2',
      code: generateHandoverCode(db),
      title: 'Treasury Settlement Cycle Coverage',
      reason: 'Department leadership transition',
      type: 'Permanent',
      mode: 'emergency',
      urgency: 'Critical',
      duration: 'Permanent',
      owner: 'prof_demo_nova',
      recipient: 'prof_demo_ember',
      reviewer: 'prof_demo_atlas',
      approver: 'prof_demo_vector',
      dept: 'dept_treasury',
      status: 'Reviewed',
      summary: 'Permanent responsibility transfer of bi-weekly settlement batch execution and invoice reconciliation queued in the Emergency/Hierarchical Approval Inbox.',
      script: 'Ember, as Treasury transitions, this handover covers our Friday 16:00 UTC settlement cutoff and dual-control checks.',
      msg: 'Reviewed: Treasury Settlement Cycle Coverage awaits Transition Admin approval.',
      capsules: ['cap_payroll_cycle'],
      resps: ['resp_payroll_cycle'],
      tasks: ['tsk_3'],
      snapshots: [{ capsuleId: 'cap_payroll_cycle', version: 2 }],
      priorities: ['Attach Q4 settlement confirmation log', 'Complete dual-control verification task'],
      approvedAt: null,
      completedAt: null,
    },
    {
      id: 'hdo_demo_3',
      code: generateHandoverCode(db),
      title: 'Partner Webhook SLA Escalation Transfer',
      reason: 'Cross-team project rotation',
      type: 'Permanent',
      mode: 'time_constrained',
      urgency: 'Normal',
      duration: 'Permanent',
      owner: 'prof_demo_flux',
      recipient: 'prof_demo_sage',
      reviewer: 'prof_demo_orbit',
      approver: 'prof_demo_orbit',
      dept: 'dept_partner',
      status: 'Accepted',
      summary: 'Transferring Tier-1 webhook escalation triage and DLQ replay guardrails under time-constrained handover mode.',
      script: 'Sage, focus first on the idempotency rule before replaying any dead-letter webhook payload.',
      msg: 'Accepted handover: Partner Webhook SLA Escalation Transfer. Complete Reverse Handover check this week.',
      capsules: ['cap_partner_sla'],
      resps: ['resp_partner_sla'],
      tasks: ['tsk_4'],
      snapshots: [{ capsuleId: 'cap_partner_sla', version: 2 }],
      priorities: ['Refresh outdated Partner Sandbox v2 guide', 'Complete Reverse Handover check'],
      approvedAt: null,
      completedAt: null,
    },
    {
      id: 'hdo_demo_4',
      code: generateHandoverCode(db),
      title: 'Monthly Access Attestation Governance',
      reason: 'Role elevation handoff',
      type: 'Permanent',
      mode: 'standard',
      urgency: 'Low',
      duration: 'Permanent',
      owner: 'prof_demo_helix',
      recipient: 'prof_demo_vector',
      reviewer: 'prof_demo_atlas',
      approver: 'prof_demo_atlas',
      dept: 'dept_security',
      status: 'Completed',
      summary: 'Completed transfer of monthly Access Passport governance and KMS key rotation attestation reviews.',
      script: 'Vector, monthly passport audit workflow is verified and ready for ongoing cadence.',
      msg: 'Completed handover: Monthly Access Attestation Governance.',
      capsules: ['cap_key_rotation'],
      resps: ['resp_key_rotation'],
      tasks: ['tsk_5'],
      snapshots: [{ capsuleId: 'cap_key_rotation', version: 2 }],
      priorities: ['Quarterly audit log review'],
      approvedAt: iso(-2),
      completedAt: iso(-1),
    },
  ];

  for (const h of handovers) {
    db.prepare(
      `INSERT INTO handovers (
        id, organization_id, handover_code, title, reason, handover_type, mode, urgency, duration_label,
        owner_profile_id, recipient_profile_id, reviewer_profile_id, approver_profile_id, department_id, status,
        summary_text, speaking_script, message_draft, capsule_ids_json, responsibility_ids_json, task_ids_json,
        capsule_snapshots_json, priorities_json, approved_at, completed_at, completed_by_profile_id,
        provenance, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNTHETIC_DEMO', ?, ?)`
    ).run(
      h.id,
      DEMO_ORG_ID,
      h.code,
      h.title,
      h.reason,
      h.type,
      h.mode,
      h.urgency,
      h.duration,
      h.owner,
      h.recipient,
      h.reviewer,
      h.approver,
      h.dept,
      h.status,
      h.summary,
      h.script,
      h.msg,
      JSON.stringify(h.capsules),
      JSON.stringify(h.resps),
      JSON.stringify(h.tasks),
      JSON.stringify(h.snapshots),
      JSON.stringify(h.priorities),
      h.approvedAt,
      h.completedAt,
      h.completedAt ? h.approver : null,
      iso(-10),
      iso(-1)
    );

    db.prepare(
      `INSERT INTO handover_recipients (id, organization_id, handover_id, recipient_profile_id, status)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      `hrec_${h.id}`,
      DEMO_ORG_ID,
      h.id,
      h.recipient,
      h.status === 'Accepted' || h.status === 'Evidence Submitted' || h.status === 'Reviewed' || h.status === 'Completed'
        ? 'Accepted'
        : 'Pending'
    );

    db.prepare(
      `INSERT INTO handover_events (id, organization_id, handover_id, actor_profile_id, event_type, note, created_at)
       VALUES (?, ?, ?, ?, 'CREATED', ?, ?)`
    ).run(`hev_${h.id}_1`, DEMO_ORG_ID, h.id, h.owner, `Initiated ${h.type} handover (${h.code}).`, iso(-10));
  }

  // Verification tasks (pinned to capsule_version = 2)
  const verTasks = [
    {
      id: 'ver_1',
      capId: 'cap_db_failover',
      capVer: 2,
      succ: 'prof_demo_pixel',
      type: 'Scenario Question',
      prompt: 'Replica lag spikes to 8.2s during a primary brownout. Describe the exact safe recovery step before promotion.',
      criteria: 'Must require pausing promotion and snapshotting WAL segment before failover when lag > 5s.',
      evidence: 'Submitted staging drill log #DRL-209 confirming WAL snapshot prior to promotion when replica lag exceeded 5s.',
      submittedBy: 'prof_demo_pixel',
      mandatory: 1,
      status: 'Evidence Submitted',
    },
    {
      id: 'ver_2',
      capId: 'cap_payroll_cycle',
      capVer: 2,
      succ: 'prof_demo_ember',
      type: 'Reverse Handover',
      prompt: 'Explain back the dual-control threshold rule and what happens if IBAN checksum fails.',
      criteria: 'Must state Friday 14:00 UTC dual-sign cutoff and Organization Head counter-sign escalation.',
      evidence: null,
      submittedBy: null,
      mandatory: 1,
      status: 'Pending',
    },
    {
      id: 'ver_3',
      capId: 'cap_partner_sla',
      capVer: 2,
      succ: 'prof_demo_sage',
      type: 'Sample Task',
      prompt: 'Identify which dead-letter webhook events require idempotency validation before replay.',
      criteria: 'Must identify payment-confirmation payloads as requiring idempotency key checks.',
      evidence: null,
      submittedBy: null,
      mandatory: 1,
      status: 'Pending',
    },
    {
      id: 'ver_4',
      capId: 'cap_key_rotation',
      capVer: 2,
      succ: 'prof_demo_vector',
      type: 'Reverse Handover',
      prompt: 'Walk through the 48-hour dual-key overlap sequence and emergency revocation protocol.',
      criteria: 'Verify zero-downtime key publication and webhook signature telemetry check.',
      evidence: 'Completed live dual-key staging verification with Helix observing.',
      submittedBy: 'prof_demo_vector',
      mandatory: 1,
      status: 'Passed',
    },
  ];
  for (const v of verTasks) {
    db.prepare(
      `INSERT INTO verification_tasks (
        id, organization_id, capsule_id, capsule_version, successor_profile_id, task_type, prompt,
        acceptance_criteria, evidence_submission_text, evidence_submitted_by, evidence_submitted_at,
        is_mandatory, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      v.id,
      DEMO_ORG_ID,
      v.capId,
      v.capVer,
      v.succ,
      v.type,
      v.prompt,
      v.criteria,
      v.evidence,
      v.submittedBy,
      v.evidence ? iso(-2) : null,
      v.mandatory,
      v.status,
      iso(-5)
    );
  }

  db.prepare(
    `INSERT INTO verification_results (id, organization_id, verification_task_id, successor_profile_id, submission_text, passed, reviewer_profile_id, gap_fingerprints_json, suggested_fix, reviewed_at, created_at)
     VALUES ('vres_4', ?, 'ver_4', 'prof_demo_vector', 'Completed live dual-key staging verification with Helix observing.', 1, 'prof_demo_atlas', '[]', 'Independent reviewer Atlas confirmed zero-downtime rotation.', ?, ?)`
  ).run(DEMO_ORG_ID, iso(-2), iso(-2));

  // Approvals
  db.prepare(
    `INSERT INTO approvals (id, organization_id, entity_type, entity_id, approver_role, approver_profile_id, status, created_at)
     VALUES ('apr_demo_1', ?, 'handover', 'hdo_demo_2', 'Transition Admin', 'prof_demo_vector', 'Pending', ?)`
  ).run(DEMO_ORG_ID, iso(-3));

  // Access Passports (explicitly record-bound)
  db.prepare(
    `INSERT INTO access_passports (id, organization_id, passport_code, holder_profile_id, target_type, target_id, allowed_actions_json, scope_label, clearance, approved_by_profile_id, status, expires_at, created_at)
     VALUES ('pas_demo_1', ?, ?, 'prof_demo_vector', 'handover', 'hdo_demo_4', '["read","verify"]', 'KMS Rotation Attestation Room (hdo_demo_4)', 'Confidential', 'prof_demo_atlas', 'Active', ?, ?)`
  ).run(DEMO_ORG_ID, generatePassportCode(db), iso(14), iso(-2));

  // Onboarding Plan (30-day)
  db.prepare(
    `INSERT INTO onboarding_plans (id, organization_id, handover_id, successor_profile_id, duration_days, shadow_period_days, created_at)
     VALUES ('onb_demo_1', ?, 'hdo_demo_1', 'prof_demo_pixel', 30, 7, ?)`
  ).run(DEMO_ORG_ID, iso(-4));

  const onbItems = [
    { id: 'oni_1', stage: 'Orientation', title: 'Review Cluster Failover Capsule & Decision Timeline', day: 2, done: 1 },
    { id: 'oni_2', stage: 'Procedures', title: 'Complete Staging Replica Promotion Drill with Echo', day: 5, done: 1 },
    { id: 'oni_3', stage: 'Shadow Period', title: 'Shadow Echo during weekly standby check', day: 10, done: 0 },
    { id: 'oni_4', stage: 'Final Verification', title: 'Pass Reverse Handover explanation with Cipher', day: 21, done: 0 },
  ];
  for (const item of onbItems) {
    db.prepare(
      `INSERT INTO onboarding_items (id, organization_id, plan_id, stage, title, day_target, completed)
       VALUES (?, ?, 'onb_demo_1', ?, ?, ?, ?)`
    ).run(item.id, DEMO_ORG_ID, item.stage, item.title, item.day, item.done);
  }

  // Compute initial Readiness Scores
  for (const h of handovers) {
    const r = computeHandoverReadiness(db, DEMO_ORG_ID, h.id);
    db.prepare(
      `INSERT INTO readiness_scores (id, organization_id, handover_id, score, band, breakdown_json, blockers_json, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `rds_${h.id}`,
      DEMO_ORG_ID,
      h.id,
      r.score,
      r.band,
      JSON.stringify(r.components),
      JSON.stringify(r.blockers),
      iso(-1)
    );
  }

  // Template-specific sample Corporate record
  db.prepare(
    `INSERT INTO template_records (id, organization_id, experience_family, module_key, title, payload_json, author_profile_id, provenance, created_at)
     VALUES ('trec_corp_1', ?, 'corporate', 'confidential_room', 'Q4 Vendor Settlement Transition Room', ?, 'prof_demo_nova', 'SYNTHETIC_DEMO', ?)`
  ).run(
    DEMO_ORG_ID,
    JSON.stringify({ clearance: 'Confidential', participants: ['Nova', 'Ember', 'Vector'], status: 'Active' }),
    iso(-3)
  );

  appendAuditLog(db, DEMO_ORG_ID, 'usr_demo_atlas', 'Atlas', 'DEMO_SEEDED', 'organization', DEMO_ORG_ID, {
    note: 'Seeded ORVIX Demo Corp synthetic dataset',
  });
}

export function seedTemplateSampleData(
  db: DatabaseSync,
  organizationId: string,
  experienceFamily: ExperienceFamily,
  ownerProfileId: string,
  actorNickname: string
): { seededCount: number } {
  const existingCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM responsibilities WHERE organization_id = ?`)
      .get(organizationId) as { c: number }
  ).c;

  if (existingCount > 0) {
    return { seededCount: 0 };
  }

  const now = new Date();
  const iso = (days = 0) => new Date(now.getTime() + days * 86400000).toISOString();

  if (experienceFamily === 'education') {
    const deptId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO departments (id, organization_id, name, created_at) VALUES (?, ?, 'Robotics & Hackathon Guild', ?)`
    ).run(deptId, organizationId, iso());

    const respId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO responsibilities (id, organization_id, department_id, title, outcome, criticality, clearance, owner_profile_id, provenance, created_at)
       VALUES (?, ?, ?, 'Annual Campus Hackathon Operations & Sponsor Bridge', 'Transition incoming student lead before graduation with vendor, venue, and judging rubrics intact.', 'Critical', 'Internal', ?, 'SYNTHETIC_DEMO', ?)`
    ).run(respId, organizationId, deptId, ownerProfileId, iso());

    const capId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO responsibility_capsules (id, organization_id, responsibility_id, title, outcome, owner_profile_id, instructions, pending_activities_json, approved_contacts_json, decision_reasoning, exceptions_json, access_policy, evidence_state, freshness_status, review_due_date, version, provenance, updated_at, created_at)
       VALUES (?, ?, ?, 'Hackathon Logistics & Judge Rubric Capsule', 'Deliver 48-hour campus hackathon without losing venue permits or hardware kit inventory.', ?, '1. Lock main auditorium permit 6 weeks ahead.\n2. Audit microcontroller loan kit inventory.\n3. Share judging rubric template with faculty mentor.', ?, ?, 'Previous single-track judging created bottlenecks; dual-track rubric resolved wait times.', ?, 'Internal', 'Evidence attached', 'Current', ?, 1, 'SYNTHETIC_DEMO', ?, ?)`
    ).run(
      capId,
      organizationId,
      respId,
      ownerProfileId,
      JSON.stringify(['Confirm faculty advisor sign-off', 'Inventory 18 hardware starter kits']),
      JSON.stringify(['Faculty Mentor Desk', 'Campus Facilities Office']),
      JSON.stringify(['If auditorium unavailable, switch to Engineering Annex Room B.']),
      iso(20),
      iso(),
      iso()
    );

    db.prepare(
      `INSERT INTO handovers (id, organization_id, handover_code, title, reason, handover_type, mode, urgency, duration_label, owner_profile_id, department_id, status, summary_text, capsule_ids_json, priorities_json, provenance, created_at, updated_at)
       VALUES (?, ?, ?, 'Senior-to-Junior Club Leadership Handover', 'Annual cohort graduation', 'Permanent', 'standard', 'High', 'Permanent', ?, ?, 'Draft', 'Batch-to-batch transfer covering hackathon operations, club knowledge library, and faculty oversight.', ?, ?, 'SYNTHETIC_DEMO', ?, ?)`
    ).run(
      crypto.randomUUID(),
      organizationId,
      generateHandoverCode(db),
      ownerProfileId,
      deptId,
      JSON.stringify([capId]),
      JSON.stringify(['Assign incoming Junior Lead', 'Complete Project DNA rebuild guide']),
      iso(),
      iso()
    );

    db.prepare(
      `INSERT INTO template_records (id, organization_id, experience_family, module_key, title, payload_json, author_profile_id, provenance, created_at)
       VALUES (?, ?, 'education', 'club_legacy_timeline', '2025-2026 Robotics Guild Batch Handover', ?, ?, 'SYNTHETIC_DEMO', ?)`
    ).run(
      crypto.randomUUID(),
      organizationId,
      JSON.stringify({ cohort: 'Batch 2026', highlight: 'Dual-track judging format reduced delay by 40 minutes.' }),
      ownerProfileId,
      iso()
    );

    appendAuditLog(db, organizationId, null, actorNickname, 'SAMPLE_DATA_LOADED', 'organization', organizationId, {
      experienceFamily,
    });
    return { seededCount: 4 };
  }

  // Startup template sample
  const deptId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO departments (id, organization_id, name, created_at) VALUES (?, ?, 'Core Product & Founder Ops', ?)`
  ).run(deptId, organizationId, iso());

  const respId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO responsibilities (id, organization_id, department_id, title, outcome, criticality, clearance, owner_profile_id, provenance, created_at)
     VALUES (?, ?, ?, 'Release Pipeline & Key Design Partner Relationships', 'Ensure zero disruption to weekly customer deploys and top 5 design partner check-ins.', 'Critical', 'Department-restricted', ?, 'SYNTHETIC_DEMO', ?)`
  ).run(respId, organizationId, deptId, ownerProfileId, iso());

  const capId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO responsibility_capsules (id, organization_id, responsibility_id, title, outcome, owner_profile_id, instructions, pending_activities_json, approved_contacts_json, decision_reasoning, exceptions_json, access_policy, evidence_state, freshness_status, review_due_date, version, provenance, updated_at, created_at)
     VALUES (?, ?, ?, 'Founder Brain: Weekly Release & Customer Continuity', 'Keep deploys smooth and design partners informed during founder absence.', ?, '1. Run pre-release smoke checklist.\n2. Post release notes in partner channel.\n3. Escalate billing anomalies directly via secret vault reference.', ?, ?, 'Kept release cadence weekly to limit blast radius.', ?, 'Department-restricted', 'Evidence attached', 'Current', ?, 1, 'SYNTHETIC_DEMO', ?, ?)`
  ).run(
    capId,
    organizationId,
    respId,
    ownerProfileId,
    JSON.stringify(['Tag v1.4 release candidate', 'Send Thursday design partner check-in']),
    JSON.stringify(['Design Partner Lead', 'Cloud Billing Contact']),
    JSON.stringify(['Freeze Friday deploys if error rate > 1%.']),
    iso(14),
    iso(),
    iso()
  );

  db.prepare(
    `INSERT INTO handovers (id, organization_id, handover_code, title, reason, handover_type, mode, urgency, duration_label, owner_profile_id, department_id, status, summary_text, capsule_ids_json, priorities_json, provenance, created_at, updated_at)
     VALUES (?, ?, ?, 'One-Click Founder Absence Coverage', 'Founder travel / temporary coverage', 'Temporary', 'standard', 'High', '7 days', ?, ?, 'Draft', 'Rapid founder context handover covering deploy gate, partner commitments, and emergency billing access.', ?, ?, 'SYNTHETIC_DEMO', ?, ?)`
  ).run(
    crypto.randomUUID(),
    organizationId,
    generateHandoverCode(db),
    ownerProfileId,
    deptId,
    JSON.stringify([capId]),
    JSON.stringify(['Assign temporary co-pilot', 'Issue 7-day release Access Passport']),
    iso(),
    iso()
  );

  db.prepare(
    `INSERT INTO template_records (id, organization_id, experience_family, module_key, title, payload_json, author_profile_id, provenance, created_at)
     VALUES (?, ?, 'startup', 'founder_brain', 'Design Partner Onboarding Playbook', ?, ?, 'SYNTHETIC_DEMO', ?)`
  ).run(
    crypto.randomUUID(),
    organizationId,
    JSON.stringify({ multiRoleTags: ['Product', 'Customer Success', 'Release Ops'] }),
    ownerProfileId,
    iso()
  );

  appendAuditLog(db, organizationId, null, actorNickname, 'SAMPLE_DATA_LOADED', 'organization', organizationId, {
    experienceFamily,
  });
  return { seededCount: 4 };
}
