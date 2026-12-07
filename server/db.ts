import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let dbInstance: DatabaseSync | null = null;

export function getDb(dbPath?: string): DatabaseSync {
  if (dbInstance && !dbPath) {
    return dbInstance;
  }

  const resolvedPath =
    dbPath || path.resolve(process.cwd(), 'data', 'orvix.sqlite');
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);

  if (!dbPath) {
    dbInstance = db;
  }
  return db;
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      recovery_token_hash TEXT,
      recovery_expires_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      template_key TEXT NOT NULL,
      experience_family TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organization_templates (
      key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      experience_family TEXT NOT NULL,
      description TEXT NOT NULL,
      terminology_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      name TEXT NOT NULL,
      lead_profile_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      department_id TEXT,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      member_code TEXT NOT NULL,
      nickname TEXT NOT NULL,
      job_designation TEXT NOT NULL DEFAULT 'Specialist',
      department_id TEXT,
      team_id TEXT,
      clearance TEXT NOT NULL DEFAULT 'Internal',
      skills_json TEXT NOT NULL DEFAULT '[]',
      availability_status TEXT NOT NULL DEFAULT 'Available',
      workload_pct INTEGER NOT NULL DEFAULT 50,
      avatar_json TEXT NOT NULL,
      avatar_completed INTEGER NOT NULL DEFAULT 0,
      is_demo_visitor INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(organization_id, nickname),
      UNIQUE(organization_id, user_id),
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS private_identities (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      legal_name TEXT NOT NULL,
      personal_email TEXT NOT NULL,
      employee_ref TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(organization_id, user_id),
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      granted_by TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(organization_id, user_id),
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      role TEXT NOT NULL,
      permission_key TEXT NOT NULL,
      UNIQUE(organization_id, role, permission_key),
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS memberships (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      purpose TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(organization_id, user_id),
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      invited_role TEXT NOT NULL,
      department_id TEXT,
      created_by_user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      used_by_user_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS legal_acceptances (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      organization_id TEXT,
      terms_version TEXT NOT NULL,
      privacy_version TEXT NOT NULL,
      accepted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      is_demo_sandbox INTEGER NOT NULL DEFAULT 0,
      demo_role_preview TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS responsibilities (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      department_id TEXT,
      title TEXT NOT NULL,
      outcome TEXT NOT NULL,
      criticality TEXT NOT NULL DEFAULT 'High',
      clearance TEXT NOT NULL DEFAULT 'Internal',
      owner_profile_id TEXT NOT NULL,
      backup_profile_id TEXT,
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS responsibility_assignments (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT NOT NULL,
      profile_id TEXT NOT NULL,
      assignment_type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS responsibility_capsules (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT NOT NULL,
      title TEXT NOT NULL,
      outcome TEXT NOT NULL,
      owner_profile_id TEXT NOT NULL,
      successor_profile_id TEXT,
      instructions TEXT NOT NULL,
      pending_activities_json TEXT NOT NULL DEFAULT '[]',
      approved_contacts_json TEXT NOT NULL DEFAULT '[]',
      decision_reasoning TEXT NOT NULL DEFAULT '',
      exceptions_json TEXT NOT NULL DEFAULT '[]',
      access_policy TEXT NOT NULL DEFAULT 'Department-restricted',
      evidence_state TEXT NOT NULL DEFAULT 'Unverified',
      freshness_status TEXT NOT NULL DEFAULT 'Current',
      review_due_date TEXT NOT NULL,
      last_verified_at TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT,
      owner_profile_id TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open',
      priority TEXT NOT NULL DEFAULT 'High',
      due_date TEXT,
      estimated_hours REAL NOT NULL DEFAULT 2,
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dependencies (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      dependency_kind TEXT NOT NULL,
      is_critical INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT,
      name TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      secret_ref TEXT,
      clearance TEXT NOT NULL DEFAULT 'Internal',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT,
      title TEXT NOT NULL,
      context TEXT NOT NULL,
      chosen_approach TEXT NOT NULL,
      alternatives_json TEXT NOT NULL DEFAULT '[]',
      failed_approaches_json TEXT NOT NULL DEFAULT '[]',
      approver_profile_id TEXT NOT NULL,
      outcome TEXT NOT NULL,
      decided_at TEXT NOT NULL,
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS risks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT,
      title TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'Medium',
      mitigation TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open',
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_assets (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      file_type TEXT NOT NULL,
      content_summary TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      clearance TEXT NOT NULL DEFAULT 'Internal',
      evidence_state TEXT NOT NULL DEFAULT 'Unverified',
      freshness_status TEXT NOT NULL DEFAULT 'Current',
      review_due_date TEXT NOT NULL,
      last_verified_at TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      author_profile_id TEXT NOT NULL,
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      updated_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_versions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      change_note TEXT NOT NULL,
      editor_profile_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS evidence_items (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      capsule_id TEXT,
      asset_id TEXT,
      title TEXT NOT NULL,
      evidence_url_or_ref TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'Evidence attached',
      submitted_by_profile_id TEXT NOT NULL,
      verified_by_profile_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_gaps (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      detection_source TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'High',
      status TEXT NOT NULL DEFAULT 'Open',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_questions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      gap_id TEXT,
      question_text TEXT NOT NULL,
      answer_text TEXT,
      answered_by_profile_id TEXT,
      provenance TEXT NOT NULL DEFAULT 'AI_SUGGESTED',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS handovers (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      handover_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      reason TEXT NOT NULL,
      handover_type TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'standard',
      urgency TEXT NOT NULL DEFAULT 'Normal',
      duration_label TEXT NOT NULL DEFAULT 'Permanent',
      available_hours REAL,
      required_hours REAL,
      owner_profile_id TEXT NOT NULL,
      recipient_profile_id TEXT,
      reviewer_profile_id TEXT,
      approver_profile_id TEXT,
      department_id TEXT,
      status TEXT NOT NULL DEFAULT 'Draft',
      summary_text TEXT NOT NULL DEFAULT '',
      speaking_script TEXT NOT NULL DEFAULT '',
      message_draft TEXT NOT NULL DEFAULT '',
      unresolved_risk_note TEXT NOT NULL DEFAULT '',
      capsule_ids_json TEXT NOT NULL DEFAULT '[]',
      responsibility_ids_json TEXT NOT NULL DEFAULT '[]',
      task_ids_json TEXT NOT NULL DEFAULT '[]',
      capsule_snapshots_json TEXT NOT NULL DEFAULT '[]',
      priorities_json TEXT NOT NULL DEFAULT '[]',
      parent_handover_id TEXT,
      coverage_start_at TEXT,
      coverage_end_at TEXT,
      escalation_profile_id TEXT,
      approved_at TEXT,
      completed_at TEXT,
      completed_by_profile_id TEXT,
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS handover_recipients (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      handover_id TEXT NOT NULL,
      recipient_profile_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      clarification_note TEXT,
      responded_at TEXT,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS handover_events (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      handover_id TEXT NOT NULL,
      actor_profile_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS successor_assignments (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      responsibility_id TEXT NOT NULL,
      successor_profile_id TEXT NOT NULL,
      assigned_by_profile_id TEXT NOT NULL,
      is_temporary INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS temporary_coverages (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      handover_id TEXT NOT NULL,
      owner_profile_id TEXT NOT NULL,
      covering_profile_id TEXT NOT NULL,
      escalation_profile_id TEXT,
      responsibility_ids_json TEXT NOT NULL DEFAULT '[]',
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      expired_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS onboarding_plans (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      handover_id TEXT,
      successor_profile_id TEXT NOT NULL,
      duration_days INTEGER NOT NULL DEFAULT 30,
      shadow_period_days INTEGER NOT NULL DEFAULT 7,
      signed_off_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS onboarding_items (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      stage TEXT NOT NULL,
      title TEXT NOT NULL,
      day_target INTEGER NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS verification_tasks (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      capsule_id TEXT NOT NULL,
      capsule_version INTEGER NOT NULL DEFAULT 1,
      successor_profile_id TEXT,
      task_type TEXT NOT NULL,
      prompt TEXT NOT NULL,
      acceptance_criteria TEXT NOT NULL DEFAULT '',
      evidence_submission_text TEXT,
      evidence_submitted_by TEXT,
      evidence_submitted_at TEXT,
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Pending',
      reopen_reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS verification_results (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      verification_task_id TEXT NOT NULL,
      successor_profile_id TEXT NOT NULL,
      submission_text TEXT NOT NULL,
      passed INTEGER NOT NULL DEFAULT 0,
      reviewer_profile_id TEXT,
      gap_fingerprints_json TEXT NOT NULL DEFAULT '[]',
      suggested_fix TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS readiness_scores (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      handover_id TEXT NOT NULL,
      score INTEGER NOT NULL,
      band TEXT NOT NULL,
      breakdown_json TEXT NOT NULL,
      blockers_json TEXT NOT NULL,
      computed_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS simulation_runs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      target_profile_id TEXT NOT NULL,
      absence_type TEXT NOT NULL,
      affected_count INTEGER NOT NULL,
      result_json TEXT NOT NULL,
      run_by_profile_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS access_passports (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      passport_code TEXT NOT NULL UNIQUE,
      holder_profile_id TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT 'handover',
      target_id TEXT,
      allowed_actions_json TEXT NOT NULL DEFAULT '["read"]',
      scope_label TEXT NOT NULL,
      clearance TEXT NOT NULL,
      approved_by_profile_id TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS access_requests (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      requester_profile_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      target_label TEXT NOT NULL,
      justification TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      reviewed_by_profile_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      approver_role TEXT NOT NULL,
      approver_profile_id TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      comment TEXT,
      decided_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      recipient_profile_id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_path TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_sessions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      profile_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_tool_executions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      session_id TEXT,
      profile_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      input_json TEXT NOT NULL,
      output_json TEXT NOT NULL,
      requires_approval INTEGER NOT NULL DEFAULT 0,
      approval_status TEXT NOT NULL DEFAULT 'executed',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS template_records (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      experience_family TEXT NOT NULL,
      module_key TEXT NOT NULL,
      title TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      author_profile_id TEXT NOT NULL,
      provenance TEXT NOT NULL DEFAULT 'USER_ENTERED',
      created_at TEXT NOT NULL,
      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      actor_user_id TEXT,
      actor_nickname TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_profiles_org ON profiles(organization_id);
    CREATE INDEX IF NOT EXISTS idx_handovers_org ON handovers(organization_id);
    CREATE INDEX IF NOT EXISTS idx_capsules_org ON responsibility_capsules(organization_id);
    CREATE INDEX IF NOT EXISTS idx_assets_org ON knowledge_assets(organization_id);
    CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_logs(organization_id, created_at);
  `);

  // Safe idempotent migrations if an existing SQLite DB was present from earlier run
  ensureColumn(db, 'access_passports', 'target_type', `TEXT NOT NULL DEFAULT 'handover'`);
  ensureColumn(db, 'access_passports', 'target_id', `TEXT`);
  ensureColumn(db, 'access_passports', 'allowed_actions_json', `TEXT NOT NULL DEFAULT '["read"]'`);

  ensureColumn(db, 'handovers', 'reviewer_profile_id', `TEXT`);
  ensureColumn(db, 'handovers', 'approver_profile_id', `TEXT`);
  ensureColumn(db, 'handovers', 'responsibility_ids_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'handovers', 'task_ids_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'handovers', 'capsule_snapshots_json', `TEXT NOT NULL DEFAULT '[]'`);
  ensureColumn(db, 'handovers', 'coverage_start_at', `TEXT`);
  ensureColumn(db, 'handovers', 'coverage_end_at', `TEXT`);
  ensureColumn(db, 'handovers', 'escalation_profile_id', `TEXT`);
  ensureColumn(db, 'handovers', 'approved_at', `TEXT`);
  ensureColumn(db, 'handovers', 'completed_at', `TEXT`);
  ensureColumn(db, 'handovers', 'completed_by_profile_id', `TEXT`);

  ensureColumn(db, 'verification_tasks', 'capsule_version', `INTEGER NOT NULL DEFAULT 1`);
  ensureColumn(db, 'verification_tasks', 'acceptance_criteria', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn(db, 'verification_tasks', 'evidence_submission_text', `TEXT`);
  ensureColumn(db, 'verification_tasks', 'evidence_submitted_by', `TEXT`);
  ensureColumn(db, 'verification_tasks', 'evidence_submitted_at', `TEXT`);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_passports_holder ON access_passports(organization_id, holder_profile_id, target_type, target_id);
  `);
}
