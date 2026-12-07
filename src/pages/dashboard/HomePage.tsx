import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { AvatarSvg } from '../../components/AvatarSvg.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  ArrowRight,
  Plus,
  Search,
  Sparkles,
  Activity,
  Database,
  Building2,
  GraduationCap,
  Rocket,
  AlertTriangle,
  CheckCircle2,
  Clock,
} from 'lucide-react';

interface HomeHandoverSummary {
  id: string;
  handover_code: string;
  title: string;
  status: string;
  urgency: string;
  handover_type: string;
  ownerName: string;
  recipientName: string;
  readinessScore: number;
  blockersDetailed: Array<{
    code: string;
    message: string;
    resolverRole: string;
    resolverName: string;
  }>;
}

interface HomeData {
  metrics: {
    activeHandovers: number;
    verifiedCapsules: number;
    totalCapsules: number;
    avgReadiness: number;
    openGaps: number;
    myOpenTasks: number;
  };
  myHandovers: HomeHandoverSummary[];
  awaitingMyReview: HomeHandoverSummary[];
  blockedTransfers: HomeHandoverSummary[];
  continuityPulse: {
    status: string;
    criticalGapCount: number;
    outdatedCount: number;
  };
  pendingActivity: {
    id: string;
    handover_code: string;
    title: string;
    status: string;
    urgency: string;
  } | null;
  topGap: {
    responsibilityTitle: string;
    category: string;
    description: string;
    suggestedQuestion: string;
  } | null;
  aiConfigured: boolean;
}

export const HomePage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [templateTitle, setTemplateTitle] = useState('');
  const [templateNote, setTemplateNote] = useState('');
  const [templateRecords, setTemplateRecords] = useState<
    Array<{ id: string; module_key: string; title: string; provenance: string; created_at: string }>
  >([]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [homeRes, tplRes] = await Promise.all([
        apiFetch<HomeData>('/api/home'),
        apiFetch<{ records: typeof templateRecords }>('/api/template-records'),
      ]);
      setData(homeRes);
      setTemplateRecords(tplRes.records || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [user?.organization.id]);

  const handleLoadSample = async () => {
    setSeeding(true);
    try {
      await apiFetch('/api/workspace/load-sample', { method: 'POST', body: JSON.stringify({}) });
      await loadData();
    } finally {
      setSeeding(false);
    }
  };

  const handleTemplateQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateTitle.trim() || !user) return;
    const modKey =
      user.organization.experience_family === 'corporate'
        ? 'confidential_room'
        : user.organization.experience_family === 'education'
        ? 'club_legacy_timeline'
        : 'founder_brain';
    await apiFetch('/api/template-records', {
      method: 'POST',
      body: JSON.stringify({
        moduleKey: modKey,
        title: templateTitle.trim(),
        payload: { note: templateNote.trim() },
      }),
    });
    setTemplateTitle('');
    setTemplateNote('');
    await loadData();
  };

  if (loading || !data || !user) {
    return (
      <div className="space-y-6">
        <div className="h-24 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-28 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg animate-pulse" />
          <div className="h-28 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg animate-pulse" />
          <div className="h-28 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  const family = user.organization.experience_family;
  const isEmptyWorkspace = data.metrics.totalCapsules === 0 && data.metrics.activeHandovers === 0;

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-[#E5E5E5] dark:border-[#363636]">
        <div className="flex items-center gap-4">
          <AvatarSvg config={user.profile.avatar_json} size={56} />
          <div>
            <div className="text-xs font-mono-tabular text-[#737373] dark:text-[#A3A3A3]">
              {user.profile.member_code} · {user.role} · {user.organization.name}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl uppercase tracking-tight mt-0.5">
              Welcome, {user.profile.nickname}
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/app/ai"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border border-[#A66BFF] text-[#171717] dark:text-[#FAFAF7] rounded-md hover:bg-[#EFE6FF] dark:hover:bg-[#2D2244] whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 text-[#A66BFF]" />
            Prepare with NEXUS
          </Link>
          <Link
            to="/app/handovers?new=1"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Handover
          </Link>
        </div>
      </section>

      {/* Prominent Universal Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (quickSearch.trim()) {
            navigate(`/app/handovers?lookup=${encodeURIComponent(quickSearch.trim())}`);
          }
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={quickSearch}
            onChange={(e) => setQuickSearch(e.target.value)}
            placeholder="Lookup Handover ID (HDO-XXXX-XXXX) or jump to record..."
            className="w-full pl-10 pr-4 py-3 text-sm bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg"
          />
        </div>
        <button
          type="submit"
          className="px-5 py-3 text-xs font-semibold bg-[#171717] dark:bg-[#FAFAF7] text-[#FAFAF7] dark:text-[#171717] rounded-lg whitespace-nowrap"
        >
          Lookup ID
        </button>
      </form>

      {/* Empty State with Load Sample Data for Education / Startup Templates */}
      {isEmptyWorkspace && (
        <div className="p-8 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="text-xs font-mono-tabular text-[#A66BFF]">
              {family.toUpperCase()} WORKSPACE · EMPTY STATE
            </div>
            <h2 className="text-lg font-bold">Ready for your first Responsibility Capsule</h2>
            <p className="text-sm text-[#737373] dark:text-[#A3A3A3]">
              Education and Startup workspaces open cleanly with zero mock records. Create your own capsule or load clearly labeled synthetic sample data to explore workflows immediately.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Seeding...' : 'Load Sample Data'}
            </button>
            <Link
              to="/app/knowledge"
              className="px-4 py-2.5 text-xs font-semibold border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            >
              Create First Capsule
            </Link>
          </div>
        </div>
      )}

      {/* Task-Led Home Sections */}
      {!isEmptyWorkspace && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* My Handovers */}
          <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#A66BFF]" />
                My Handovers
              </h2>
              <span className="font-mono-tabular text-xs text-[#737373]">{data.myHandovers.length}</span>
            </div>
            {data.myHandovers.length === 0 ? (
              <p className="text-xs text-[#737373]">No active handovers directly assigned to your profile.</p>
            ) : (
              <div className="space-y-2.5">
                {data.myHandovers.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono-tabular">
                      <span className="text-[#A66BFF] font-semibold">{h.handover_code}</span>
                      <span>{h.status}</span>
                    </div>
                    <div className="font-semibold">{h.title}</div>
                    <div className="text-[#737373]">
                      {h.ownerName} → {h.recipientName}
                    </div>
                    <Link
                      to={`/app/handovers?lookup=${encodeURIComponent(h.handover_code)}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#171717] dark:text-[#FFF21A] hover:underline pt-1"
                    >
                      Open Handover <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Awaiting My Review */}
          <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                Awaiting My Review
              </h2>
              <span className="font-mono-tabular text-xs text-[#737373]">{data.awaitingMyReview.length}</span>
            </div>
            {data.awaitingMyReview.length === 0 ? (
              <p className="text-xs text-[#737373]">No handovers currently queued for review or approval.</p>
            ) : (
              <div className="space-y-2.5">
                {data.awaitingMyReview.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono-tabular">
                      <span className="text-[#A66BFF] font-semibold">{h.handover_code}</span>
                      <span className="font-semibold text-[#D97706]">{h.status}</span>
                    </div>
                    <div className="font-semibold">{h.title}</div>
                    <div className="text-[#737373]">Readiness: {h.readinessScore}/100</div>
                    <Link
                      to={`/app/handovers?lookup=${encodeURIComponent(h.handover_code)}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#171717] dark:text-[#FFF21A] hover:underline pt-1"
                    >
                      Review &amp; Sign Off <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Blocked Transfers */}
          <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#DC2626]" />
                Blocked Transfers
              </h2>
              <span className="font-mono-tabular text-xs text-[#DC2626] font-bold">
                {data.blockedTransfers.length}
              </span>
            </div>
            {data.blockedTransfers.length === 0 ? (
              <p className="text-xs text-[#16A34A]">Zero blocked handovers in your authorized scope.</p>
            ) : (
              <div className="space-y-2.5">
                {data.blockedTransfers.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 bg-[#FEF2F2]/60 dark:bg-[#3A1616]/40 border border-[#DC2626]/30 rounded-md space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono-tabular">
                      <span className="font-semibold">{h.handover_code}</span>
                      <span className="text-[#DC2626] font-semibold">{h.readinessScore}/100</span>
                    </div>
                    <div className="font-semibold">{h.title}</div>
                    <ul className="space-y-0.5 text-[11px] text-[#525252] dark:text-[#D4D4D4]">
                      {h.blockersDetailed.slice(0, 2).map((b) => (
                        <li key={b.code}>
                          · {b.message} <span className="font-semibold">({b.resolverName})</span>
                        </li>
                      ))}
                    </ul>
                    <Link
                      to={`/app/handovers?lookup=${encodeURIComponent(h.handover_code)}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#DC2626] hover:underline pt-0.5"
                    >
                      Resolve Blockers <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3 Real Metrics + Continuity Pulse */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs text-[#737373] dark:text-[#A3A3A3]">Active Handovers</div>
          <div className="font-mono-tabular text-3xl font-bold mt-2">{data.metrics.activeHandovers}</div>
          <div className="text-xs text-[#737373] mt-1">{data.metrics.myOpenTasks} open tasks assigned</div>
        </div>

        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs text-[#737373] dark:text-[#A3A3A3]">Verified Capsules</div>
          <div className="font-mono-tabular text-3xl font-bold mt-2">
            {data.metrics.verifiedCapsules}/{data.metrics.totalCapsules}
          </div>
          <div className="text-xs text-[#737373] mt-1">Evidence-linked units</div>
        </div>

        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs text-[#737373] dark:text-[#A3A3A3]">Avg Readiness Score</div>
          <div className="font-mono-tabular text-3xl font-bold mt-2 text-[#A66BFF]">
            {data.metrics.avgReadiness}/100
          </div>
          <div className="text-xs text-[#737373] mt-1">Deterministic calculation</div>
        </div>

        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="flex items-center justify-between text-xs text-[#737373] dark:text-[#A3A3A3]">
            <span>Continuity Pulse</span>
            <Activity className="w-4 h-4 text-[#A66BFF]" />
          </div>
          <div
            className={`text-xl font-bold mt-2 ${
              data.continuityPulse.status === 'Healthy'
                ? 'text-[#16A34A]'
                : data.continuityPulse.status === 'Attention Needed'
                ? 'text-[#D97706]'
                : 'text-[#737373]'
            }`}
          >
            {data.continuityPulse.status}
          </div>
          <div className="text-xs text-[#737373] mt-1">
            {data.continuityPulse.criticalGapCount} critical gap(s) · {data.continuityPulse.outdatedCount} outdated
          </div>
        </div>
      </div>

      {/* Contextual Negative Space Suggestion */}
      <div className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#A66BFF] mb-1">
            <Sparkles className="w-3.5 h-3.5" />
            CONTEXTUAL CONTINUITY INSIGHT · {data.aiConfigured ? 'NEXUS READY' : 'DETERMINISTIC ENGINE'}
          </div>
          {data.topGap ? (
            <>
              <h2 className="text-base font-bold">{data.topGap.responsibilityTitle}</h2>
              <p className="text-xs text-[#525252] dark:text-[#D4D4D4] mt-1">{data.topGap.description}</p>
            </>
          ) : (
            <p className="text-xs text-[#737373]">No negative-space gaps detected across current capsules.</p>
          )}
        </div>
        <Link
          to="/app/intelligence"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A66BFF] hover:underline shrink-0"
        >
          Inspect Continuity Intelligence
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Template Signature Module (Corporate / Education / Startup) */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {family === 'corporate' && <Building2 className="w-5 h-5 text-[#A66BFF]" />}
            {family === 'education' && <GraduationCap className="w-5 h-5 text-[#A66BFF]" />}
            {family === 'startup' && <Rocket className="w-5 h-5 text-[#A66BFF]" />}
            <div>
              <h2 className="text-base font-bold">
                {family === 'corporate'
                  ? 'Corporate & Public: Hierarchical Approval & Confidential Rooms'
                  : family === 'education'
                  ? 'Education & Community: Club Legacy & Knowledge Bridge'
                  : 'Startups: AI Founder Brain & Rapid Continuity'}
              </h2>
              <p className="text-xs text-[#737373]">
                {family === 'corporate'
                  ? 'Full hierarchical approval workflow, department vaults, confidential rooms, and bound Access Passports.'
                  : 'Template-specific continuity log persisted directly to your organization workspace (optional template track).'}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleTemplateQuickSave} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={templateTitle}
            onChange={(e) => setTemplateTitle(e.target.value)}
            placeholder={
              family === 'corporate'
                ? 'Log confidential room or escalation checkpoint...'
                : family === 'education'
                ? 'Add batch legacy milestone or event replay note...'
                : 'Capture Founder Brain product or customer context...'
            }
            className="md:col-span-5 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          />
          <input
            type="text"
            value={templateNote}
            onChange={(e) => setTemplateNote(e.target.value)}
            placeholder="Key decision, approver, or cohort note..."
            className="md:col-span-5 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          />
          <button
            type="submit"
            className="md:col-span-2 px-4 py-2 text-xs font-semibold bg-[#171717] text-[#FFF21A] rounded-md"
          >
            Save Entry
          </button>
        </form>

        {templateRecords.length > 0 && (
          <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
            {templateRecords.slice(0, 4).map((rec) => (
              <div key={rec.id} className="py-2.5 flex items-center justify-between text-xs">
                <span className="font-semibold">{rec.title}</span>
                <span className="font-mono-tabular text-[#737373]">
                  {rec.module_key} · {rec.provenance}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
