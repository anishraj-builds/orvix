import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { AlertTriangle, Activity, ShieldCheck } from 'lucide-react';

interface IntelligenceData {
  continuityScore: number;
  gaps: Array<{
    responsibilityTitle: string;
    category: string;
    description: string;
    detectionSource: string;
    severity: string;
    suggestedQuestion: string;
  }>;
  minimumViableContinuity: {
    minimumResponderCount: number;
    responders: string[];
    uncoveredCriticalItems: string[];
    continuityPlan: Array<{
      responsibility: string;
      criticality: string;
      assignedResponder: string;
      clearance: string;
      mandatoryCompliance: boolean;
    }>;
  };
  readinessScores: Array<{
    handoverId: string;
    handoverCode: string;
    title: string;
    score: number;
    band: string;
    eligibleForApproval: boolean;
    blockers: string[];
    blockersDetailed?: Array<{ code: string; message: string; resolverRole: string; resolverName: string }>;
  }>;
}

export const ContinuityIntelligencePage: React.FC = () => {
  const [data, setData] = useState<IntelligenceData | null>(null);
  const [members, setMembers] = useState<Array<{ id: string; nickname: string; member_code: string }>>([]);
  const [simTarget, setSimTarget] = useState('');
  const [simType, setSimType] = useState('Sudden Departure');
  const [simResult, setSimResult] = useState<{
    label: string;
    directCount: number;
    cascadingCount: number;
    singlePointOfFailureCount: number;
    affectedResponsibilities: Array<{
      title: string;
      criticality: string;
      hasBackup: boolean;
      backupNickname: string | null;
      riskLabel: string;
    }>;
    cascadingDependencies: Array<{ title: string; depth: number; kind: string }>;
    backupGaps?: string[];
    assumptions?: string[];
    recommendations: string[];
  } | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<IntelligenceData>('/api/intelligence/overview'),
      apiFetch<{ members: typeof members }>('/api/people'),
    ]).then(([intel, ppl]) => {
      setData(intel);
      setMembers(ppl.members);
      if (ppl.members.length > 0) setSimTarget(ppl.members[0].id);
    });
  }, []);

  const runSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simTarget) return;
    const res = await apiFetch<{ simulation: NonNullable<typeof simResult> }>('/api/intelligence/simulate', {
      method: 'POST',
      body: JSON.stringify({ targetProfileId: simTarget, absenceType: simType }),
    });
    setSimResult(res.simulation);
  };

  if (!data) {
    return <div className="h-64 bg-[#FFFFFF] dark:bg-[#252525] rounded-lg animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl uppercase">Continuity Intelligence</h1>
        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
          Deterministic algorithms computed from stored workspace records — never AI guesses.
        </p>
      </div>

      {/* Top Deterministic Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs text-[#737373]">Organization Continuity Score</div>
          <div className="font-mono-tabular text-4xl font-bold text-[#A66BFF] mt-2">
            {data.continuityScore}/100
          </div>
          <div className="text-xs text-[#737373] mt-1">Weighted across authorized handovers</div>
        </div>
        <div className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs text-[#737373]">Negative Space Gaps Detected</div>
          <div className="font-mono-tabular text-4xl font-bold mt-2">{data.gaps.length}</div>
          <div className="text-xs text-[#737373] mt-1">
            {data.gaps.filter((g) => g.severity === 'Critical').length} critical blockers
          </div>
        </div>
        <div className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs text-[#737373]">Minimum Viable Continuity Set</div>
          <div className="font-mono-tabular text-4xl font-bold mt-2">
            {data.minimumViableContinuity.minimumResponderCount}
          </div>
          <div className="text-xs text-[#737373] mt-1">Minimum responders keeping critical work live</div>
        </div>
      </div>

      {/* Handover Readiness Breakdown */}
      {data.readinessScores.length > 0 && (
        <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
          <h2 className="text-base font-bold">Deterministic Readiness Scores &amp; Blockers</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {data.readinessScores.map((r) => (
              <div key={r.handoverId} className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-1.5">
                <div className="flex items-center justify-between font-mono-tabular">
                  <span className="font-semibold text-[#A66BFF]">{r.handoverCode}</span>
                  <span className="font-bold">{r.score}/100 · {r.band}</span>
                </div>
                <div className="font-semibold text-sm">{r.title}</div>
                {r.blockersDetailed && r.blockersDetailed.length > 0 ? (
                  <ul className="space-y-1 text-[#DC2626] pt-1">
                    {r.blockersDetailed.map((b) => (
                      <li key={b.code}>
                        · {b.message} <span className="font-semibold">({b.resolverName})</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-[#16A34A]">Zero critical blockers</div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Organizational Survival Simulator */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-5">
        <div className="flex items-center gap-2">
          <Activity className="w-5 h-5 text-[#A66BFF]" />
          <div>
            <h2 className="text-base font-bold">Organizational Survival Simulator (Read-Only BFS/DFS)</h2>
            <p className="text-xs text-[#737373]">
              Simulates removing a member to detect Single Points of Failure, backup/passport gaps, and cascading dependency risks. Never alters accounts.
            </p>
          </div>
        </div>

        <form onSubmit={runSimulation} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={simTarget}
            onChange={(e) => setSimTarget(e.target.value)}
            className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nickname} ({m.member_code})
              </option>
            ))}
          </select>
          <select
            value={simType}
            onChange={(e) => setSimType(e.target.value)}
            className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          >
            <option value="Sudden Departure">Sudden Departure</option>
            <option value="Extended Medical Leave">Extended Medical Leave</option>
            <option value="Emergency Unavailability">Emergency Unavailability</option>
          </select>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md"
          >
            Run Absence Simulation
          </button>
        </form>

        {simResult && (
          <div className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-4 text-xs">
            <div className="font-mono-tabular font-bold text-[#D97706]">{simResult.label}</div>
            <div className="grid grid-cols-3 gap-4">
              <div>Direct Impact: <span className="font-mono-tabular font-bold">{simResult.directCount}</span></div>
              <div>Cascading: <span className="font-mono-tabular font-bold">{simResult.cascadingCount}</span></div>
              <div>SPOFs: <span className="font-mono-tabular font-bold text-[#DC2626]">{simResult.singlePointOfFailureCount}</span></div>
            </div>
            {simResult.affectedResponsibilities.map((a) => (
              <div key={a.title} className="p-2.5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded">
                <div className="font-semibold">{a.title}</div>
                <div className="text-[#737373] mt-0.5">
                  {a.riskLabel} {a.backupNickname ? `· Backup: ${a.backupNickname}` : ''}
                </div>
              </div>
            ))}
            {simResult.backupGaps && simResult.backupGaps.length > 0 && (
              <div>
                <div className="font-semibold text-[#DC2626] mb-1">Backup &amp; Access Readiness Gaps</div>
                <ul className="list-disc list-inside space-y-1 text-[#525252] dark:text-[#D4D4D4]">
                  {simResult.backupGaps.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </div>
            )}
            {simResult.assumptions && simResult.assumptions.length > 0 && (
              <div>
                <div className="font-semibold mb-1">Simulation Assumptions &amp; Scope</div>
                <ul className="list-disc list-inside space-y-1 text-[#737373]">
                  {simResult.assumptions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <div className="font-semibold mb-1">Recommended Mitigations</div>
              <ul className="list-disc list-inside space-y-1 text-[#525252] dark:text-[#D4D4D4]">
                {simResult.recommendations.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Knowledge Negative Space Engine & Gap Radar */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-4">
        <h2 className="text-base font-bold">Knowledge Negative Space Engine (Confirmed Gaps)</h2>
        {data.gaps.length === 0 ? (
          <p className="text-xs text-[#16A34A]">All evaluated outcomes have full prerequisite coverage.</p>
        ) : (
          <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
            {data.gaps.map((g, idx) => (
              <div key={`${g.responsibilityTitle}-${idx}`} className="py-3 space-y-1 text-xs">
                <div className="flex items-center gap-2 font-mono-tabular">
                  <AlertTriangle className={`w-3.5 h-3.5 ${g.severity === 'Critical' ? 'text-[#DC2626]' : 'text-[#D97706]'}`} />
                  <span className="font-semibold">{g.category.toUpperCase()}</span>
                  <span className="text-[#737373]">· {g.severity} · {g.detectionSource}</span>
                </div>
                <div className="font-semibold text-sm">{g.responsibilityTitle}</div>
                <p className="text-[#525252] dark:text-[#D4D4D4]">{g.description}</p>
                <p className="text-[#A66BFF]">Targeted Question: {g.suggestedQuestion}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Minimum Viable Continuity Plan */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold">
          <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
          Minimum Viable Continuity Planner
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E5E5] dark:border-[#363636] text-[#737373]">
              <tr>
                <th className="py-2 pr-4">Responsibility</th>
                <th className="py-2 pr-4">Criticality</th>
                <th className="py-2 pr-4">Minimum Responder</th>
                <th className="py-2">Clearance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
              {data.minimumViableContinuity.continuityPlan.map((row) => (
                <tr key={row.responsibility}>
                  <td className="py-2.5 pr-4 font-semibold">{row.responsibility}</td>
                  <td className="py-2.5 pr-4 font-mono-tabular">{row.criticality}</td>
                  <td className="py-2.5 pr-4">{row.assignedResponder}</td>
                  <td className="py-2.5 font-mono-tabular">{row.clearance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
