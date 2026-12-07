export type ExperienceFamily = 'corporate' | 'education' | 'startup';

export type OrgTemplateKey =
  | 'company'
  | 'government'
  | 'college'
  | 'tech_club'
  | 'ngo'
  | 'startup';

export type AccessRole =
  | 'Organization Head'
  | 'Organization Admin'
  | 'Transition Admin'
  | 'Manager'
  | 'Team Leader'
  | 'Member';

export type ClearanceLevel =
  | 'Organization-wide'
  | 'Internal'
  | 'Department-restricted'
  | 'Confidential'
  | 'Highly restricted';

export type Provenance =
  | 'SYNTHETIC_DEMO'
  | 'USER_ENTERED'
  | 'AI_SUGGESTED'
  | 'USER_VERIFIED';

export type HandoverStatus =
  | 'Draft'
  | 'Shared'
  | 'Accepted'
  | 'Evidence Submitted'
  | 'Reviewed'
  | 'Approved'
  | 'Completed'
  | 'Clarification Requested'
  | 'Declined'
  | 'Changes Requested'
  | 'Rejected'
  | 'Cancelled'
  | 'Pending Review'
  | 'Archived'
  | 'Expired';

export type EvidenceState =
  | 'Unverified'
  | 'Evidence attached'
  | 'Under review'
  | 'Verified'
  | 'Outdated'
  | 'Conflicting';

export type FreshnessStatus =
  | 'Current'
  | 'Review required'
  | 'Outdated'
  | 'Unverified';

export interface AvatarConfig {
  presetId: number;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  expression: 'calm' | 'focused' | 'alert' | 'curious';
  accessory: 'none' | 'visor' | 'antenna' | 'halo' | 'node';
}

export interface OrganizationRecord {
  id: string;
  name: string;
  template_key: OrgTemplateKey;
  experience_family: ExperienceFamily;
  is_demo: number;
  created_at: string;
}

export interface PseudonymousProfile {
  id: string;
  organization_id: string;
  user_id: string;
  member_code: string;
  nickname: string;
  job_designation: string;
  department_id: string | null;
  team_id: string | null;
  clearance: ClearanceLevel;
  skills_json: string;
  availability_status: string;
  workload_pct: number;
  avatar_json: string;
  avatar_completed: number;
  is_demo_visitor: number;
  created_at: string;
}

export interface UserRoleRecord {
  id: string;
  organization_id: string;
  user_id: string;
  role: AccessRole;
  granted_by: string | null;
  created_at: string;
}

export interface AuthenticatedContext {
  sessionId: string;
  userId: string;
  organizationId: string;
  organization: OrganizationRecord;
  profile: PseudonymousProfile;
  role: AccessRole;
  isDemoSandbox: boolean;
  demoRolePreview: AccessRole | 'Successor' | null;
}

export interface ReadinessBlockerDetail {
  code: string;
  message: string;
  resolverRole: string;
  resolverName: string;
}

export interface ReadinessBreakdown {
  score: number;
  band: 'Critical' | 'High risk' | 'In progress' | 'Nearly ready' | 'Eligible for approval';
  eligibleForApproval: boolean;
  blockers: string[];
  blockersDetailed: ReadinessBlockerDetail[];
  successorProfileId: string | null;
  pinnedCapsules: Array<{ capsuleId: string; version: number }>;
  components: {
    knowledgeCompleteness: { score: number; weight: number };
    evidenceVerification: { score: number; weight: number };
    dependencyCoverage: { score: number; weight: number };
    resourcePermissionReadiness: { score: number; weight: number };
    successorCapability: { score: number; weight: number };
    riskResolution: { score: number; weight: number };
  };
}
