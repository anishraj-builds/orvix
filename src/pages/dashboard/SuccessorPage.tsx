import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { KeyRound, CheckSquare, ShieldOff, Send, CheckCircle2, ShieldAlert } from 'lucide-react';

interface SuccessorData {
  onboardingItems: Array<{
    id: string;
    stage: string;
    title: string;
    day_target: number;
    completed: number;
  }>;
  verificationTasks: Array<{
    id: string;
    capsule_id: string;
    capsule_title?: string;
    capsule_version?: number;
    current_capsule_version?: number;
    task_type: string;
    prompt: string;
    acceptance_criteria?: string;
    successor_profile_id: string | null;
    successor_nickname?: string | null;
    evidence_submission_text?: string | null;
    evidence_submitted_at?: string | null;
    is_mandatory: number;
    status: string;
    reopen_reason: string | null;
  }>;
  verificationResults: Array<{
    id: string;
    verification_task_id: string;
    successor_nickname?: string;
    reviewer_nickname?: string;
    passed: number;
    gap_fingerprints_json: string;
    suggested_fix: string;
    reviewed_at: string;
  }>;
  passports: Array<{
    id: string;
    passport_code: string;
    holder_nickname: string;
    holder_code: string;
    target_type: string;
    target_id: string | null;
    allowedActions: string[];
    scope_label: string;
    clearance: string;
    status: string;
    expires_at: string;
  }>;
  accessRequests: Array<{
    id: string;
    requester_nickname: string;
    target_label: string;
    justification: string;
    status: string;
  }>;
}

interface TargetRecordOption {
  id: string;
  label: string;
}

const GAP_FINGERPRINTS = [
  'knowledge',
  'skill',
  'permission',
  'dependency',
  'context',
  'resource',
  'ownership',
];

export const SuccessorPage: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<SuccessorData | null>(null);
  const [members, setMembers] = useState<Array<{ id: string; nickname: string; member_code: string }>>([]);
  const [targetCatalog, setTargetCatalog] = useState<Record<string, TargetRecordOption[]>>({
    handover: [],
    responsibility_capsule: [],
    knowledge_asset: [],
    responsibility: [],
    resource: [],
  });

  const [verifyText, setVerifyText] = useState<Record<string, string>>({});
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const [verifyFingerprints, setVerifyFingerprints] = useState<string[]>(['knowledge']);

  // Bound Access Passport form state
  const [passportHolder, setPassportHolder] = useState('');
  const [passportTargetType, setPassportTargetType] = useState<
    'handover' | 'responsibility_capsule' | 'knowledge_asset' | 'responsibility' | 'resource'
  >('handover');
  const [passportTargetId, setPassportTargetId] = useState('');
  const [passportAllowVerify, setPassportAllowVerify] = useState(false);
  const [passportScope, setPassportScope] = useState('');
  const [passportDays, setPassportDays] = useState('7');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const [sRes, pRes, hRes, kRes] = await Promise.all([
      apiFetch<SuccessorData>('/api/successor/workspace'),
      apiFetch<{ members: typeof members }>('/api/people'),
      apiFetch<{ handovers: Array<{ id: string; handover_code: string; title: string }> }>('/api/handovers'),
      apiFetch<{
        capsules: Array<{ id: string; title: string }>;
        assets: Array<{ id: string; title: string }>;
        responsibilities: Array<{ id: string; title: string }>;
        resources: Array<{ id: string; name: string }>;
      }>('/api/knowledge'),
    ]);
    setData(sRes);
    setMembers(pRes.members);
    if (pRes.members.length > 0 && !passportHolder) {
      setPassportHolder(pRes.members[0].id);
    }
    const nextCatalog: Record<string, TargetRecordOption[]> = {
      handover: (hRes.handovers || []).map((h) => ({ id: h.id, label: `${h.handover_code} · ${h.title}` })),
      responsibility_capsule: (kRes.capsules || []).map((c) => ({ id: c.id, label: c.title })),
      knowledge_asset: (kRes.assets || []).map((a) => ({ id: a.id, label: a.title })),
      responsibility: (kRes.responsibilities || []).map((r) => ({ id: r.id, label: r.title })),
      resource: (kRes.resources || []).map((r) => ({ id: r.id, label: r.name })),
    };
    setTargetCatalog(nextCatalog);
    if (!passportTargetId && nextCatalog.handover.length > 0) {
      setPassportTargetId(nextCatalog.handover[0].id);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleTargetTypeChange = (nextType: typeof passportTargetType) => {
    setPassportTargetType(nextType);
    const list = targetCatalog[nextType] || [];
    setPassportTargetId(list[0]?.id || '');
  };

  const toggleOnboarding = async (id: string, current: number) => {
    await apiFetch(`/api/successor/onboarding/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: current === 0 }),
    });
    await load();
  };

  const submitEvidence = async (taskId: string) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/successor/verify/${taskId}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          submissionText: verifyText[taskId] || '',
        }),
      });
      setNotice('Evidence submitted for independent reviewer assessment.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitIndependentReview = async (taskId: string, passed: boolean) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/successor/verify/${taskId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          passed,
          reviewNote: reviewNote[taskId] || '',
          gapFingerprints: passed ? [] : verifyFingerprints,
        }),
      });
      setNotice(
        passed
          ? 'Independent reviewer passed this verification check.'
          : 'Reviewer flagged gap fingerprint(s) and marked check Failed.'
      );
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const issuePassport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const selectedTarget = (targetCatalog[passportTargetType] || []).find(
        (x) => x.id === passportTargetId
      );
      const res = await apiFetch<{ passportCode: string }>('/api/passports', {
        method: 'POST',
        body: JSON.stringify({
          holderProfileId: passportHolder,
          targetType: passportTargetType,
          targetId: passportTargetId,
          allowedActions: passportAllowVerify ? ['read', 'verify'] : ['read'],
          scopeLabel: passportScope.trim() || selectedTarget?.label || `${passportTargetType}:${passportTargetId}`,
          daysValid: Number(passportDays) || 7,
        }),
      });
      setPassportScope('');
      setNotice(`Issued record-bound Access Passport ${res.passportCode}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const revokePassport = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/api/passports/${id}/revoke`, { method: 'POST', body: JSON.stringify({}) });
      setNotice('Access Passport revoked immediately server-side.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const decideAccessRequest = async (id: string, decision: 'Approved' | 'Denied') => {
    setError(null);
    try {
      await apiFetch(`/api/access-requests/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!data) {
    return <div className="h-64 bg-[#FFFFFF] dark:bg-[#252525] rounded-lg animate-pulse" />;
  }

  const canReviewRole =
    user &&
    ['Organization Head', 'Organization Admin', 'Transition Admin', 'Manager', 'Team Leader'].includes(
      user.role
    );
  const canIssuePassports =
    user && ['Organization Head', 'Organization Admin', 'Transition Admin', 'Manager'].includes(user.role);
  const currentTargetOptions = targetCatalog[passportTargetType] || [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl uppercase">Successor Workspace &amp; Access Passports</h1>
        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
          30-Day Onboarding Roadmap · Two-Step Independent Verification Lab · Record-Bound Revocable Access Passports
        </p>
      </div>

      {error && (
        <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] dark:bg-[#3A1616] rounded-md">{error}</div>
      )}
      {notice && (
        <div className="p-3 text-xs text-[#16A34A] bg-[#F0FDF4] dark:bg-[#14331C] rounded-md">{notice}</div>
      )}

      {/* 30-Day Onboarding Roadmap */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <CheckSquare className="w-4 h-4 text-[#A66BFF]" />
          Successor 30-Day Onboarding Roadmap
        </div>
        {data.onboardingItems.length === 0 ? (
          <p className="text-xs text-[#737373]">No active onboarding milestones assigned yet.</p>
        ) : (
          <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
            {data.onboardingItems.map((item) => (
              <label key={item.id} className="py-3 flex items-center justify-between gap-4 cursor-pointer text-xs">
                <span className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={item.completed === 1}
                    onChange={() => void toggleOnboarding(item.id, item.completed)}
                  />
                  <span className={item.completed ? 'line-through text-[#737373]' : 'font-semibold'}>
                    {item.title}
                  </span>
                </span>
                <span className="font-mono-tabular text-[#737373]">
                  {item.stage} · Day {item.day_target}
                </span>
              </label>
            ))}
          </div>
        )}
      </section>

      {/* Practical Verification Lab (Strict Separation: Successor Submits vs Independent Reviewer Assesses) */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-4">
        <div>
          <h2 className="text-sm font-bold">Practical Verification Lab &amp; Reverse Handover</h2>
          <p className="text-xs text-[#737373]">
            Two-step independence enforced server-side: successors submit evidence, and a separate reviewer assesses it. Passing never grants confidential access on its own.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#737373]">Gap Fingerprint Tags (when reviewer fails):</span>
          {GAP_FINGERPRINTS.map((fp) => (
            <button
              key={fp}
              type="button"
              onClick={() =>
                setVerifyFingerprints((prev) =>
                  prev.includes(fp) ? prev.filter((x) => x !== fp) : [...prev, fp]
                )
              }
              className={`px-2 py-0.5 rounded border text-[11px] ${
                verifyFingerprints.includes(fp)
                  ? 'bg-[#171717] text-[#FFF21A] border-[#171717]'
                  : 'border-[#E5E5E5] dark:border-[#363636]'
              }`}
            >
              {fp}
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {data.verificationTasks.map((t) => {
            const isAssignedSuccessor = Boolean(
              t.successor_profile_id && user && t.successor_profile_id === user.profile.id
            );
            const canActAsIndependentReviewer = Boolean(canReviewRole && !isAssignedSuccessor);

            return (
              <div
                key={t.id}
                className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                  <span className="text-[#A66BFF]">
                    {t.task_type} {t.is_mandatory ? '· Mandatory' : ''}
                    {t.capsule_title ? ` · ${t.capsule_title} (v${t.capsule_version || 1})` : ''}
                    {t.successor_nickname ? ` · Successor: ${t.successor_nickname}` : ''}
                  </span>
                  <span
                    className={
                      t.status === 'Passed'
                        ? 'text-[#16A34A] font-semibold'
                        : t.status === 'Failed' || t.status === 'Reopened'
                        ? 'text-[#DC2626] font-semibold'
                        : 'text-[#D97706] font-semibold'
                    }
                  >
                    {t.status}
                  </span>
                </div>

                <p className="text-xs font-semibold">{t.prompt}</p>
                {t.acceptance_criteria && (
                  <p className="text-[11px] text-[#737373]">Acceptance Criteria: {t.acceptance_criteria}</p>
                )}
                {t.reopen_reason && (
                  <p className="text-[11px] text-[#D97706]">Reopened reason: {t.reopen_reason}</p>
                )}

                {t.evidence_submission_text && (
                  <div className="p-2.5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded text-xs">
                    <div className="font-mono-tabular text-[11px] text-[#737373] mb-1">
                      Submitted Evidence {t.evidence_submitted_at ? `(${t.evidence_submitted_at.slice(0, 10)})` : ''}
                    </div>
                    <p>{t.evidence_submission_text}</p>
                  </div>
                )}

                {/* Step 1: Successor Evidence Submission */}
                <div className="space-y-2 pt-1">
                  <label className="block text-[11px] font-semibold text-[#737373]">
                    Step 1 — Successor Evidence / Reverse Handover Explanation
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <textarea
                      rows={2}
                      value={verifyText[t.id] || ''}
                      onChange={(e) => setVerifyText({ ...verifyText, [t.id]: e.target.value })}
                      placeholder="Explain the procedure back in your own words or attach verifiable log reference (min 10 chars)..."
                      className="flex-1 px-3 py-2 text-xs bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                    />
                    <button
                      type="button"
                      onClick={() => void submitEvidence(t.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded self-end"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Submit Evidence
                    </button>
                  </div>
                </div>

                {/* Step 2: Independent Reviewer Assessment */}
                <div className="pt-2 border-t border-[#E5E5E5] dark:border-[#363636] space-y-2">
                  <div className="text-[11px] font-semibold text-[#737373]">
                    Step 2 — Independent Reviewer Assessment (Cannot Be Successor)
                  </div>
                  {isAssignedSuccessor ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#D97706]">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      You are the assigned successor for this check — self-approval is blocked by policy.
                    </div>
                  ) : !canActAsIndependentReviewer ? (
                    <div className="text-[11px] text-[#737373]">
                      Team Leader, Manager, or Admin role required to record independent verification assessment.
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={reviewNote[t.id] || ''}
                        onChange={(e) => setReviewNote({ ...reviewNote, [t.id]: e.target.value })}
                        placeholder="Reviewer observation / verification notes..."
                        className="flex-1 px-3 py-1.5 text-xs bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      />
                      <button
                        type="button"
                        onClick={() => void submitIndependentReview(t.id, true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#16A34A] text-white rounded"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Reviewer: Pass
                      </button>
                      <button
                        type="button"
                        onClick={() => void submitIndependentReview(t.id, false)}
                        className="px-3 py-1.5 text-xs font-semibold border border-[#DC2626] text-[#DC2626] rounded"
                      >
                        Flag Gap Fingerprint (Fail)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Record-Bound Access Passports */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <KeyRound className="w-4 h-4 text-[#A66BFF]" />
          Record-Bound Access Passports (Instant Revocation)
        </div>

        {canIssuePassports && (
          <form onSubmit={issuePassport} className="grid grid-cols-1 md:grid-cols-6 gap-3">
            <select
              value={passportHolder}
              onChange={(e) => setPassportHolder(e.target.value)}
              aria-label="Passport Holder"
              className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nickname} ({m.member_code})
                </option>
              ))}
            </select>

            <select
              value={passportTargetType}
              onChange={(e) => handleTargetTypeChange(e.target.value as typeof passportTargetType)}
              aria-label="Target Record Type"
              className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            >
              <option value="handover">Handover</option>
              <option value="responsibility_capsule">Responsibility Capsule</option>
              <option value="knowledge_asset">Knowledge Asset</option>
              <option value="responsibility">Responsibility</option>
              <option value="resource">Protected Resource</option>
            </select>

            <select
              value={passportTargetId}
              onChange={(e) => setPassportTargetId(e.target.value)}
              aria-label="Explicit Target Record"
              required
              className="md:col-span-2 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            >
              {currentTargetOptions.length === 0 ? (
                <option value="">No records of this type</option>
              ) : (
                currentTargetOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))
              )}
            </select>

            <input
              type="text"
              value={passportScope}
              onChange={(e) => setPassportScope(e.target.value)}
              placeholder="Optional scope note"
              className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            />

            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="30"
                value={passportDays}
                onChange={(e) => setPassportDays(e.target.value)}
                aria-label="Days Valid"
                className="w-14 px-2 py-2 text-xs font-mono-tabular bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <button
                type="submit"
                disabled={!passportTargetId}
                className="flex-1 px-3 py-2 text-xs font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md disabled:opacity-50"
              >
                Issue
              </button>
            </div>

            <label className="md:col-span-6 inline-flex items-center gap-2 text-xs text-[#737373]">
              <input
                type="checkbox"
                checked={passportAllowVerify}
                onChange={(e) => setPassportAllowVerify(e.target.checked)}
              />
              Grant <span className="font-mono-tabular">[&apos;read&apos;, &apos;verify&apos;]</span> actions (unchecked grants <span className="font-mono-tabular">[&apos;read&apos;]</span> only)
            </label>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.passports.map((p) => (
            <div
              key={p.id}
              className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md flex items-center justify-between gap-4"
            >
              <div className="space-y-1 text-xs">
                <div className="font-mono-tabular font-bold text-[#A66BFF]">
                  {p.passport_code} · {p.status}
                </div>
                <div className="font-semibold">
                  {p.holder_nickname} ({p.holder_code})
                </div>
                <div className="text-[#737373]">{p.scope_label}</div>
                <div className="font-mono-tabular text-[11px] text-[#737373]">
                  Bound: {p.target_type} ({p.target_id || 'none'}) · Actions: {p.allowedActions.join(', ')}
                </div>
                <div className="font-mono-tabular text-[11px] text-[#737373]">
                  Expires {p.expires_at.slice(0, 10)}
                </div>
                {canIssuePassports && p.status === 'Active' && (
                  <button
                    type="button"
                    onClick={() => void revokePassport(p.id)}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#DC2626] font-semibold hover:underline"
                  >
                    <ShieldOff className="w-3 h-3" />
                    Revoke Instantly
                  </button>
                )}
              </div>
              <div className="p-1.5 bg-white rounded border border-[#E5E5E5] shrink-0">
                <QRCodeSVG value={p.passport_code} size={52} />
              </div>
            </div>
          ))}
        </div>

        {data.accessRequests.length > 0 && (
          <div className="pt-4 border-t border-[#E5E5E5] dark:border-[#363636] space-y-2">
            <div className="text-xs font-semibold">Clearance Access Requests</div>
            {data.accessRequests.map((ar) => (
              <div key={ar.id} className="flex items-center justify-between text-xs py-1.5">
                <span>
                  <span className="font-semibold">{ar.requester_nickname}</span> requested{' '}
                  <span className="font-semibold">{ar.target_label}</span> · {ar.status}
                </span>
                {ar.status === 'Pending' && canIssuePassports && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void decideAccessRequest(ar.id, 'Approved')}
                      className="px-2 py-1 bg-[#FFF21A] text-[#171717] font-semibold rounded text-[11px]"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => void decideAccessRequest(ar.id, 'Denied')}
                      className="px-2 py-1 border border-[#E5E5E5] dark:border-[#363636] rounded text-[11px]"
                    >
                      Deny
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
