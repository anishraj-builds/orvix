import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { AvatarSvg } from '../../components/AvatarSvg.tsx';
import { ShieldAlert } from 'lucide-react';

interface MemberItem {
  id: string;
  member_code: string;
  nickname: string;
  job_designation: string;
  departmentName: string;
  clearance: string;
  skills: string[];
  availability_status: string;
  workload_pct: number;
  avatar: unknown;
  role: string;
}

export const PeopleTeamsPage: React.FC = () => {
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [backups, setBackups] = useState<
    Array<{ profileId: string; nickname: string; memberCode: string; matchScore: number; explanation: string }>
  >([]);
  const [deptFilter, setDeptFilter] = useState('All');
  const [discloseTarget, setDiscloseTarget] = useState('');
  const [discloseReason, setDiscloseReason] = useState('');
  const [discloseResult, setDiscloseResult] = useState<string | null>(null);
  const [discloseError, setDiscloseError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ members: MemberItem[]; backupRecommendations: typeof backups }>('/api/people').then(
      (res) => {
        setMembers(res.members);
        setBackups(res.backupRecommendations);
      }
    );
  }, []);

  const depts = ['All', ...Array.from(new Set(members.map((m) => m.departmentName)))];
  const filtered =
    deptFilter === 'All' ? members : members.filter((m) => m.departmentName === deptFilter);

  const handleDisclose = async (e: React.FormEvent) => {
    e.preventDefault();
    setDiscloseError(null);
    setDiscloseResult(null);
    try {
      const res = await apiFetch<{
        disclosed: { legal_name: string; personal_email: string; employee_ref: string } | null;
        auditedNotice: string;
      }>('/api/people/disclose', {
        method: 'POST',
        body: JSON.stringify({ targetProfileId: discloseTarget, justification: discloseReason }),
      });
      setDiscloseResult(
        res.disclosed
          ? `${res.disclosed.legal_name} · ${res.disclosed.personal_email} (${res.auditedNotice})`
          : 'No private identity record found.'
      );
    } catch (err) {
      setDiscloseError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl uppercase">People & Teams</h1>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            Pseudonymous Avatar Directory · Deterministic Backup Matching · Audited Identity Disclosure
          </p>
        </div>

        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
        >
          {depts.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {/* Pseudonymous Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((m) => (
          <div
            key={m.id}
            className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3"
          >
            <div className="flex items-center gap-3">
              <AvatarSvg config={m.avatar as never} size={44} />
              <div>
                <div className="font-bold text-sm">{m.nickname}</div>
                <div className="font-mono-tabular text-[11px] text-[#737373]">
                  {m.member_code} · {m.role}
                </div>
              </div>
            </div>
            <div className="text-xs text-[#525252] dark:text-[#D4D4D4]">
              {m.job_designation} · {m.departmentName}
            </div>
            <div className="flex items-center justify-between text-xs font-mono-tabular pt-2 border-t border-[#E5E5E5] dark:border-[#363636]">
              <span>{m.availability_status}</span>
              <span>Workload: {m.workload_pct}%</span>
            </div>
            {m.skills.length > 0 && (
              <div className="text-[11px] text-[#737373]">Skills: {m.skills.join(' · ')}</div>
            )}
          </div>
        ))}
      </div>

      {/* Deterministic Backup Recommendations */}
      <section className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
        <h2 className="text-sm font-bold">Explainable Backup Recommendations (For Your Responsibilities)</h2>
        <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
          {backups.slice(0, 4).map((b) => (
            <div key={b.profileId} className="py-2.5 flex items-center justify-between text-xs gap-4">
              <div>
                <span className="font-semibold">
                  {b.nickname} ({b.memberCode})
                </span>
                <span className="text-[#737373] ml-2">{b.explanation}</span>
              </div>
              <span className="font-mono-tabular font-bold text-[#A66BFF]">{b.matchScore}% match</span>
            </div>
          ))}
        </div>
      </section>

      {/* Audited Identity Disclosure */}
      <section className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#D97706]">
          <ShieldAlert className="w-4 h-4" />
          Audited Identity Disclosure (Organization Head or Transition Admin Only)
        </div>
        <form onSubmit={handleDisclose} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={discloseTarget}
            onChange={(e) => setDiscloseTarget(e.target.value)}
            required
            className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          >
            <option value="">Select member...</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nickname} ({m.member_code})
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            minLength={8}
            value={discloseReason}
            onChange={(e) => setDiscloseReason(e.target.value)}
            placeholder="Mandatory audit justification (min 8 chars)"
            className="sm:col-span-2 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          />
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold bg-[#171717] text-[#FFF21A] rounded-md"
          >
            Disclose & Log
          </button>
        </form>
        {discloseError && <p className="text-xs text-[#DC2626]">{discloseError}</p>}
        {discloseResult && <p className="text-xs text-[#16A34A] font-mono-tabular">{discloseResult}</p>}
      </section>
    </div>
  );
};
