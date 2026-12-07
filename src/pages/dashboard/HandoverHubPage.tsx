import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { AvatarSvg } from '../../components/AvatarSvg.tsx';
import {
  Plus,
  Search,
  Download,
  Check,
  AlertTriangle,
  MessageSquare,
  X,
  Clock,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Send,
  KeyRound,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';

interface HandoverItem {
  id: string;
  handover_code: string;
  title: string;
  reason: string;
  handover_type: string;
  mode: string;
  urgency: string;
  duration_label: string;
  status: string;
  summary_text: string;
  speaking_script: string;
  message_draft: string;
  unresolved_risk_note: string;
  provenance: string;
  priorities: string[];
  capsuleIds: string[];
  responsibilityIds: string[];
  ownerProfile: { id: string; nickname: string; member_code: string; avatar_json: string } | null;
  recipientProfile: { id: string; nickname: string; member_code: string; avatar_json: string } | null;
  reviewerProfile: { id: string; nickname: string; member_code: string; avatar_json: string } | null;
  approverProfile: { id: string; nickname: string; member_code: string; avatar_json: string } | null;
  readiness: {
    score: number;
    band: string;
    eligibleForApproval: boolean;
    blockers: string[];
    blockersDetailed?: Array<{
      code: string;
      message: string;
      resolverRole: string;
      resolverName: string;
    }>;
    pinnedCapsules?: Array<{ capsuleId: string; version: number }>;
    components: Record<string, { score: number; weight: number }>;
  };
  events: Array<{ id: string; event_type: string; note: string; created_at: string }>;
  linkedDependencies?: Array<{
    id: string;
    dependency_kind: string;
    is_critical: number;
    status: string;
  }>;
  linkedVerificationTasks?: Array<{
    id: string;
    task_type: string;
    prompt: string;
    is_mandatory: number;
    status: string;
    capsule_version?: number;
  }>;
  boundPassports?: Array<{
    id: string;
    passport_code: string;
    holder_profile_id: string;
    target_type: string;
    status: string;
    expires_at: string;
  }>;
  coverage?: {
    id: string;
    starts_at: string;
    ends_at: string;
    status: string;
  } | null;
}

interface EmergencyInboxItem {
  id: string;
  entity_id: string;
  handover_code: string;
  handover_title: string;
  handover_status: string;
  handover_mode: string;
  approver_role: string;
}

interface BackupRec {
  profileId: string;
  nickname: string;
  memberCode: string;
  jobDesignation: string;
  matchScore: number;
  explanation: string;
}

interface CapsuleOption {
  id: string;
  title: string;
  evidence_state: string;
  version: number;
  restricted?: boolean;
}

const STATUS_FILTERS = [
  'All',
  'Draft',
  'Shared',
  'Accepted',
  'Evidence Submitted',
  'Reviewed',
  'Approved',
  'Completed',
  'Clarification Requested',
  'Changes Requested',
];

export const HandoverHubPage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [handovers, setHandovers] = useState<HandoverItem[]>([]);
  const [emergencyInbox, setEmergencyInbox] = useState<EmergencyInboxItem[]>([]);
  const [selected, setSelected] = useState<HandoverItem | null>(null);
  const [statusFilter, setStatusFilter] = useState('All');
  const [lookupCode, setLookupCode] = useState(searchParams.get('lookup') || '');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [restrictedLookup, setRestrictedLookup] = useState<{
    targetId: string;
    handoverCode: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [transitionNote, setTransitionNote] = useState('');

  // Accessible 4-Step Smart Handover Wizard Modal
  const [wizardOpen, setWizardOpen] = useState(searchParams.get('new') === '1');
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [wTitle, setWTitle] = useState('');
  const [wReason, setWReason] = useState('');
  const [wType, setWType] = useState<'Temporary' | 'Permanent'>('Temporary');
  const [wMode, setWMode] = useState<'standard' | 'time_constrained' | 'emergency'>('standard');
  const [wUrgency, setWUrgency] = useState('High');
  const [wDuration, setWDuration] = useState('14 days');
  const [wCovStart, setWCovStart] = useState('');
  const [wCovEnd, setWCovEnd] = useState('');
  const [wHours, setWHours] = useState('4');
  const [wRecipient, setWRecipient] = useState('');
  const [wReviewer, setWReviewer] = useState('');
  const [wCapsules, setWCapsules] = useState<string[]>([]);
  const [capsuleOptions, setCapsuleOptions] = useState<CapsuleOption[]>([]);
  const [backups, setBackups] = useState<BackupRec[]>([]);
  const [knapsackPreview, setKnapsackPreview] = useState<{
    algorithmLabel?: string;
    coveragePct: number;
    honestRiskNote: string;
    selected: Array<{ title: string; hours: number; priority: string; selectionReason?: string }>;
    deferred: Array<{
      title: string;
      hours: number;
      priority: string;
      deferralReason?: string;
      ownerLabel?: string;
    }>;
  } | null>(null);
  const [creating, setCreating] = useState(false);

  const wizardTriggerRef = useRef<HTMLButtonElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);

  const loadHandovers = async (selectCode?: string) => {
    setLoading(true);
    try {
      const [hRes, pRes, kRes] = await Promise.all([
        apiFetch<{ handovers: HandoverItem[]; emergencyInbox?: EmergencyInboxItem[] }>('/api/handovers'),
        apiFetch<{ backupRecommendations: BackupRec[] }>('/api/people'),
        apiFetch<{ capsules: CapsuleOption[] }>('/api/knowledge'),
      ]);
      setHandovers(hRes.handovers);
      setEmergencyInbox(hRes.emergencyInbox || []);
      setBackups(pRes.backupRecommendations || []);
      setCapsuleOptions((kRes.capsules || []).filter((c) => !c.restricted));

      const targetCode = selectCode || searchParams.get('lookup');
      if (targetCode) {
        const matched = hRes.handovers.find(
          (x) => x.handover_code.toUpperCase() === targetCode.trim().toUpperCase()
        );
        if (matched) {
          setSelected(matched);
          return;
        }
      }
      if (hRes.handovers.length > 0 && !selected) {
        setSelected(hRes.handovers[0]);
      } else if (selected) {
        const updated = hRes.handovers.find((x) => x.id === selected.id);
        if (updated) setSelected(updated);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadHandovers();
  }, []);

  // Accessible Modal focus trap + Escape close + focus restoration
  useEffect(() => {
    if (!wizardOpen) return;
    const modalEl = modalRef.current;
    const previousFocus = document.activeElement as HTMLElement | null;

    const focusTimer = setTimeout(() => {
      const firstInput = modalEl?.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      firstInput?.focus();
    }, 20);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setWizardOpen(false);
        return;
      }
      if (e.key === 'Tab' && modalEl) {
        const focusables = Array.from(
          modalEl.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      (wizardTriggerRef.current || previousFocus)?.focus?.();
    };
  }, [wizardOpen]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setRestrictedLookup(null);
    if (!lookupCode.trim()) return;
    try {
      const res = await apiFetch<{ handover: { id: string } }>(
        `/api/handovers/lookup/${encodeURIComponent(lookupCode.trim())}`
      );
      const found = handovers.find((h) => h.id === res.handover.id);
      if (found) setSelected(found);
    } catch (err) {
      const errObj = err as Error & {
        status?: number;
        data?: { restricted?: boolean; canRequestAccess?: boolean; targetId?: string; handoverCode?: string };
      };
      setLookupError(errObj.message);
      if (errObj.status === 403 && errObj.data?.canRequestAccess && errObj.data.targetId) {
        setRestrictedLookup({
          targetId: errObj.data.targetId,
          handoverCode: errObj.data.handoverCode || lookupCode.trim().toUpperCase(),
        });
      }
    }
  };

  const handleRequestRestrictedAccess = async () => {
    if (!restrictedLookup) return;
    await apiFetch('/api/access-requests', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'handover',
        targetId: restrictedLookup.targetId,
        targetLabel: `Handover ${restrictedLookup.handoverCode}`,
        justification: 'Requesting scoped temporary read passport via Handover Hub lookup.',
      }),
    });
    setRestrictedLookup(null);
    setLookupError(null);
    setActionMsg(`Access request queued for ${restrictedLookup.handoverCode}.`);
  };

  const handlePreviewKnapsack = async () => {
    const res = await apiFetch<{ plan: typeof knapsackPreview }>('/api/intelligence/knapsack', {
      method: 'POST',
      body: JSON.stringify({ availableHours: Number(wHours) || 4 }),
    });
    setKnapsackPreview(res.plan);
  };

  const handleCreateHandover = async (shareNow: boolean) => {
    setCreating(true);
    setActionError(null);
    try {
      const created = await apiFetch<{ handoverCode: string }>('/api/handovers', {
        method: 'POST',
        body: JSON.stringify({
          title: wTitle,
          reason: wReason,
          handoverType: wType,
          mode: wMode,
          urgency: wUrgency,
          durationLabel: wType === 'Permanent' ? 'Permanent' : wDuration,
          coverageStartAt: wType === 'Temporary' && wCovStart ? new Date(wCovStart).toISOString() : undefined,
          coverageEndAt: wType === 'Temporary' && wCovEnd ? new Date(wCovEnd).toISOString() : undefined,
          availableHours: wMode === 'time_constrained' ? Number(wHours) : undefined,
          recipientProfileId: wRecipient || undefined,
          reviewerProfileId: wReviewer || undefined,
          capsuleIds: wCapsules.length > 0 ? wCapsules : undefined,
          shareNow,
        }),
      });
      setWizardOpen(false);
      setWizardStep(1);
      setWTitle('');
      setWReason('');
      setWCapsules([]);
      setActionMsg(
        `Handover ${created.handoverCode} created (${shareNow && wRecipient ? 'Shared' : 'Draft'}).`
      );
      await loadHandovers(created.handoverCode);
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleRespond = async (action: string, targetId?: string) => {
    const id = targetId || selected?.id;
    if (!id) return;
    setActionError(null);
    setActionMsg(null);
    try {
      const res = await apiFetch<{ status: string; alreadyCompleted?: boolean }>(`/api/handovers/${id}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action, note: transitionNote.trim() || undefined }),
      });
      setTransitionNote('');
      setActionMsg(
        res.alreadyCompleted
          ? `Handover was already Completed (no duplicate reassignment).`
          : `Handover transitioned to ${res.status}.`
      );
      await loadHandovers();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleVerifyDep = async (depId: string) => {
    setActionError(null);
    try {
      await apiFetch(`/api/dependencies/${depId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ status: 'Verified' }),
      });
      setActionMsg('Dependency marked Verified and Readiness recalculated.');
      await loadHandovers();
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleDownloadPdf = async () => {
    if (!selected) return;
    const blob = await apiFetch<Blob>(`/api/handovers/${selected.id}/certificate.pdf`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ORVIX-${selected.handover_code}-${
      selected.status === 'Completed' ? 'Certificate' : 'StatusReport'
    }.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered =
    statusFilter === 'All' ? handovers : handovers.filter((h) => h.status === statusFilter);

  const canVerifyDeps =
    user &&
    ['Organization Head', 'Organization Admin', 'Transition Admin', 'Manager', 'Team Leader'].includes(
      user.role
    );
  const isMgrOrAdmin =
    user && ['Organization Head', 'Organization Admin', 'Transition Admin', 'Manager'].includes(user.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl uppercase">Handover Hub</h1>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            Server-enforced lifecycle · Non-sequential HDO-XXXX-XXXX identifiers · Blocker &amp; Certificate Controls
          </p>
        </div>
        <button
          ref={wizardTriggerRef}
          type="button"
          onClick={() => {
            setWizardStep(1);
            setWizardOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Smart Handover Wizard
        </button>
      </div>

      {/* Emergency / Approval Inbox for Managers & Admins */}
      {emergencyInbox.length > 0 && (
        <section className="p-4 bg-[#FFFBEB] dark:bg-[#3A2B12] border border-[#D97706]/50 rounded-lg space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#D97706]">
            <ShieldAlert className="w-4 h-4" />
            Emergency &amp; Hierarchical Approval Inbox ({emergencyInbox.length})
          </div>
          <div className="space-y-2">
            {emergencyInbox.map((item) => (
              <div
                key={item.id}
                className="p-3 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <span className="font-mono-tabular font-bold text-[#A66BFF] mr-2">{item.handover_code}</span>
                  <span className="font-semibold">{item.handover_title}</span>
                  <span className="text-[#737373] ml-2">
                    ({item.handover_status} · Gate: {item.approver_role})
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRespond('approve', item.entity_id)}
                    className="inline-flex items-center gap-1 px-3 py-1 bg-[#FFF21A] text-[#171717] font-semibold rounded"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRespond('reject', item.entity_id)}
                    className="inline-flex items-center gap-1 px-3 py-1 border border-[#DC2626] text-[#DC2626] font-semibold rounded"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ID Lookup & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-[#171717] text-[#FFF21A]'
                  : 'text-[#737373] hover:text-[#171717] dark:hover:text-[#FAFAF7]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <form onSubmit={handleLookup} className="flex gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="Lookup HDO-XXXX-XXXX"
              className="pl-8 pr-3 py-2 text-xs font-mono-tabular bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            />
          </div>
          <button
            type="submit"
            className="px-3 py-2 text-xs font-semibold border border-[#E5E5E5] dark:border-[#363636] rounded-md hover:border-[#A66BFF]"
          >
            Verify ID
          </button>
        </form>
      </div>

      {lookupError && (
        <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 rounded-md flex items-center justify-between gap-3">
          <span>{lookupError}</span>
          {restrictedLookup && (
            <button
              type="button"
              onClick={() => void handleRequestRestrictedAccess()}
              className="px-3 py-1 bg-[#171717] text-[#FFF21A] font-semibold rounded text-[11px] shrink-0"
            >
              Request Access Passport
            </button>
          )}
        </div>
      )}
      {actionError && (
        <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 rounded-md">
          {actionError}
        </div>
      )}
      {actionMsg && (
        <div className="p-3 text-xs text-[#16A34A] bg-[#F0FDF4] dark:bg-[#14331C] border border-[#16A34A]/30 rounded-md">
          {actionMsg}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="p-10 text-center bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <p className="text-sm font-semibold">No authorized handovers match this filter.</p>
          <p className="text-xs text-[#737373] mt-1">
            Launch the Smart Handover Wizard to initiate a standard, time-constrained, or emergency handover.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Handover List */}
          <div className="lg:col-span-5 space-y-2">
            {filtered.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setSelected(h)}
                className={`w-full text-left p-4 rounded-lg border transition-colors ${
                  selected?.id === h.id
                    ? 'bg-[#FFFFFF] dark:bg-[#252525] border-[#A66BFF]'
                    : 'bg-[#FFFFFF] dark:bg-[#252525] border-[#E5E5E5] dark:border-[#363636] hover:border-[#737373]'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-mono-tabular text-[#737373]">
                  <span>{h.handover_code}</span>
                  <span
                    className={
                      h.status === 'Completed'
                        ? 'text-[#16A34A] font-semibold'
                        : h.readiness.blockersDetailed && h.readiness.blockersDetailed.length > 0
                        ? 'text-[#DC2626] font-semibold'
                        : ''
                    }
                  >
                    {h.status} · {h.readiness.score}/100
                  </span>
                </div>
                <div className="font-semibold text-sm mt-1">{h.title}</div>
                <div className="text-xs text-[#737373] mt-1">
                  {h.ownerProfile?.nickname || 'Owner'} → {h.recipientProfile?.nickname || 'Unassigned'} · {h.handover_type}
                </div>
              </button>
            ))}
          </div>

          {/* Detail Inspector */}
          {selected && (
            <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[#E5E5E5] dark:border-[#363636]">
                <div>
                  <div className="font-mono-tabular text-xs text-[#A66BFF]">
                    {selected.handover_code} · {selected.status} · {selected.mode.toUpperCase()} · {selected.provenance}
                  </div>
                  <h2 className="text-xl font-bold mt-1">{selected.title}</h2>
                  <p className="text-xs text-[#737373] mt-1">
                    {selected.reason} · {selected.duration_label} · Urgency: {selected.urgency}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="p-2 bg-white rounded border border-[#E5E5E5]">
                    <QRCodeSVG
                      value={`${window.location.origin}/app/handovers?lookup=${selected.handover_code}`}
                      size={64}
                    />
                  </div>
                </div>
              </div>

              {/* Parties & Sign-Off Chain */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] rounded-md flex items-center gap-3">
                  <AvatarSvg config={selected.ownerProfile?.avatar_json} size={36} />
                  <div>
                    <div className="text-[11px] text-[#737373]">Outgoing Custodian</div>
                    <div className="text-xs font-semibold">
                      {selected.ownerProfile?.nickname} ({selected.ownerProfile?.member_code})
                    </div>
                  </div>
                </div>
                <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] rounded-md flex items-center gap-3">
                  <AvatarSvg config={selected.recipientProfile?.avatar_json} size={36} />
                  <div>
                    <div className="text-[11px] text-[#737373]">Designated Successor</div>
                    <div className="text-xs font-semibold">
                      {selected.recipientProfile
                        ? `${selected.recipientProfile.nickname} (${selected.recipientProfile.member_code})`
                        : 'Pending Assignment'}
                    </div>
                  </div>
                </div>
              </div>

              {(selected.reviewerProfile || selected.approverProfile || selected.coverage) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-2.5 bg-[#FAFAF7] dark:bg-[#171717] rounded">
                    <div className="text-[11px] text-[#737373]">Independent Reviewer</div>
                    <div className="font-semibold">
                      {selected.reviewerProfile ? selected.reviewerProfile.nickname : 'Pending'}
                    </div>
                  </div>
                  <div className="p-2.5 bg-[#FAFAF7] dark:bg-[#171717] rounded">
                    <div className="text-[11px] text-[#737373]">Approver Sign-Off</div>
                    <div className="font-semibold">
                      {selected.approverProfile ? selected.approverProfile.nickname : 'Pending'}
                    </div>
                  </div>
                  {selected.coverage && (
                    <div className="p-2.5 bg-[#FAFAF7] dark:bg-[#171717] rounded">
                      <div className="text-[11px] text-[#737373]">Temporary Coverage ({selected.coverage.status})</div>
                      <div className="font-mono-tabular">
                        {selected.coverage.starts_at.slice(0, 10)} → {selected.coverage.ends_at.slice(0, 10)}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Readiness Breakdown & Explicit Blockers */}
              <div className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Deterministic Readiness Score</span>
                  <span className="font-mono-tabular text-sm font-bold text-[#A66BFF]">
                    {selected.readiness.score}/100 · {selected.readiness.band}
                  </span>
                </div>
                {selected.readiness.blockersDetailed && selected.readiness.blockersDetailed.length > 0 ? (
                  <div className="space-y-1.5">
                    {selected.readiness.blockersDetailed.map((b) => (
                      <div
                        key={b.code}
                        className="p-2 bg-[#FEF2F2]/70 dark:bg-[#3A1616]/50 border border-[#DC2626]/20 rounded flex items-start gap-2 text-xs text-[#DC2626]"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <div>
                          <div>{b.message}</div>
                          <div className="text-[11px] text-[#525252] dark:text-[#D4D4D4]">
                            Resolve via: <span className="font-semibold">{b.resolverName}</span> ({b.resolverRole})
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-[#16A34A] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Zero active blockers — eligible for approval/completion.
                  </div>
                )}

                {selected.unresolved_risk_note && (
                  <div className="text-xs text-[#D97706] flex items-start gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{selected.unresolved_risk_note}</span>
                  </div>
                )}
              </div>

              {/* Linked Dependencies, Verification Checks & Bound Passports */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-2">
                  <div className="font-semibold">Linked Dependencies</div>
                  {!selected.linkedDependencies || selected.linkedDependencies.length === 0 ? (
                    <div className="text-[#737373]">No critical dependency edges linked.</div>
                  ) : (
                    selected.linkedDependencies.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-2">
                        <span>
                          {d.dependency_kind} {d.is_critical ? '(Critical)' : ''} ·{' '}
                          <span className={d.status === 'Verified' ? 'text-[#16A34A]' : 'text-[#DC2626] font-semibold'}>
                            {d.status}
                          </span>
                        </span>
                        {canVerifyDeps && d.status !== 'Verified' && d.status !== 'Resolved' && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyDep(d.id)}
                            className="px-2 py-0.5 text-[11px] font-semibold bg-[#FFF21A] text-[#171717] rounded"
                          >
                            Verify
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Bound Passports &amp; Verification</span>
                    <Link to="/app/successor" className="text-[11px] text-[#A66BFF] hover:underline">
                      Open Lab
                    </Link>
                  </div>
                  <div className="text-[11px] text-[#737373]">
                    Passports: {selected.boundPassports?.filter((p) => p.status === 'Active').length || 0} active bound
                    · Verifications:{' '}
                    {selected.linkedVerificationTasks?.filter((v) => v.status === 'Passed').length || 0}/
                    {selected.linkedVerificationTasks?.length || 0} passed
                  </div>
                  {selected.boundPassports && selected.boundPassports.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selected.boundPassports.map((p) => (
                        <span
                          key={p.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono-tabular bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                        >
                          <KeyRound className="w-3 h-3 text-[#A66BFF]" />
                          {p.passport_code} ({p.status})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Summary & Speaking Script */}
              <div className="space-y-3 text-xs">
                <div>
                  <div className="font-semibold mb-1">Summary &amp; Next Priorities</div>
                  <p className="text-[#525252] dark:text-[#D4D4D4] leading-relaxed">{selected.summary_text}</p>
                  {selected.priorities.length > 0 && (
                    <ul className="mt-2 space-y-1 list-disc list-inside text-[#525252] dark:text-[#D4D4D4]">
                      {selected.priorities.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] rounded-md">
                  <div className="font-semibold mb-1">Speaking Script</div>
                  <p className="text-[#525252] dark:text-[#D4D4D4] italic">&ldquo;{selected.speaking_script}&rdquo;</p>
                </div>
              </div>

              {/* Full Lifecycle Controls */}
              <div className="pt-4 border-t border-[#E5E5E5] dark:border-[#363636] space-y-3">
                <input
                  type="text"
                  value={transitionNote}
                  onChange={(e) => setTransitionNote(e.target.value)}
                  placeholder="Optional audit note for transition (clarification question, evidence ref, sign-off comment)..."
                  className="w-full px-3 py-1.5 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    {['Draft', 'Clarification Requested', 'Changes Requested', 'Declined'].includes(
                      selected.status
                    ) && (
                      <button
                        type="button"
                        onClick={() => void handleRespond('share')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded-md"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Share with Successor
                      </button>
                    )}

                    {['Shared', 'Clarification Requested'].includes(selected.status) && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleRespond('accept')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded-md"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRespond('decline')}
                          className="px-3 py-1.5 text-xs font-semibold border border-[#DC2626] text-[#DC2626] rounded-md"
                        >
                          Decline
                        </button>
                      </>
                    )}

                    {['Accepted', 'Clarification Requested', 'Changes Requested'].includes(selected.status) && (
                      <button
                        type="button"
                        onClick={() => void handleRespond('submit_evidence')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#A66BFF] text-[#171717] rounded-md"
                      >
                        Submit Evidence
                      </button>
                    )}

                    {['Evidence Submitted', 'Pending Review', 'Accepted'].includes(selected.status) && isMgrOrAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleRespond('review_pass')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#16A34A] text-white rounded-md"
                        >
                          Review: Pass
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRespond('review_request_changes')}
                          className="px-3 py-1.5 text-xs font-semibold border border-[#D97706] text-[#D97706] rounded-md"
                        >
                          Request Changes
                        </button>
                      </>
                    )}

                    {['Reviewed', 'Pending Review', 'Evidence Submitted'].includes(selected.status) && isMgrOrAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleRespond('approve')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded-md"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve Sign-Off
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRespond('reject')}
                          className="px-3 py-1.5 text-xs font-semibold border border-[#DC2626] text-[#DC2626] rounded-md"
                        >
                          Reject
                        </button>
                      </>
                    )}

                    {selected.status === 'Approved' && (
                      <button
                        type="button"
                        onClick={() => void handleRespond('complete')}
                        className="px-4 py-1.5 text-xs font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md"
                      >
                        Complete Transfer
                      </button>
                    )}

                    {['Shared', 'Accepted', 'Evidence Submitted', 'Reviewed'].includes(selected.status) && (
                      <button
                        type="button"
                        onClick={() => void handleRespond('clarify')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Clarify
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#E5E5E5] dark:border-[#363636] rounded-md hover:border-[#A66BFF]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {selected.status === 'Completed'
                      ? 'Completion Certificate PDF'
                      : 'Pre-Completion Status Report PDF'}
                  </button>
                </div>
              </div>

              {/* Chain Event History */}
              <div className="pt-3 border-t border-[#E5E5E5] dark:border-[#363636]">
                <div className="text-xs font-semibold mb-2">Linked Handover Event Chain</div>
                <div className="space-y-1.5">
                  {selected.events.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between text-[11px] text-[#737373]">
                      <span>
                        {ev.event_type} · {ev.note}
                      </span>
                      <span className="font-mono-tabular">{ev.created_at.slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Accessible 4-Step Smart Handover Wizard Modal */}
      {wizardOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWizardOpen(false);
          }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="wizard-dialog-title"
            className="w-full max-w-2xl bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-6 max-h-[90vh] overflow-y-auto space-y-5 motion-reduce:transition-none"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E5E5] dark:border-[#363636]">
              <div>
                <h2 id="wizard-dialog-title" className="font-display text-xl uppercase">
                  Smart Handover Wizard · Step {wizardStep} of 4
                </h2>
                <p className="text-[11px] text-[#737373]">
                  {wizardStep === 1
                    ? '1. Reason and mode'
                    : wizardStep === 2
                    ? '2. Successor and scope'
                    : wizardStep === 3
                    ? '3. Evidence and schedule'
                    : '4. Review and share'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close wizard"
                onClick={() => setWizardOpen(false)}
                className="p-1.5 rounded hover:bg-[#E5E5E5]/40 dark:hover:bg-[#363636]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {wizardStep === 1 && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'standard', label: 'Standard' },
                      { id: 'time_constrained', label: 'Time-Constrained' },
                      { id: 'emergency', label: 'Emergency Mode' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setWMode(m.id)}
                      className={`py-2 px-3 text-xs font-semibold rounded-md border ${
                        wMode === m.id
                          ? 'bg-[#171717] text-[#FFF21A] border-[#171717]'
                          : 'border-[#E5E5E5] dark:border-[#363636]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {wMode === 'emergency' && (
                  <div className="p-3 bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 rounded-md text-xs text-[#DC2626] flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Emergency Mode assembles already-verified capsules only and queues a mandatory Transition Admin
                      approval gate. Security controls are never bypassed.
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold mb-1">Handover Title</label>
                  <input
                    type="text"
                    required
                    value={wTitle}
                    onChange={(e) => setWTitle(e.target.value)}
                    placeholder="e.g. Q1 Infrastructure On-Call Transition"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Reason</label>
                    <input
                      type="text"
                      required
                      value={wReason}
                      onChange={(e) => setWReason(e.target.value)}
                      placeholder="Leave, rotation, graduation, ownership transfer"
                      className="w-full px-3 py-2 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Type &amp; Urgency</label>
                    <div className="flex gap-2">
                      <select
                        value={wType}
                        onChange={(e) => setWType(e.target.value as 'Temporary' | 'Permanent')}
                        className="flex-1 px-2.5 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                      >
                        <option value="Temporary">Temporary</option>
                        <option value="Permanent">Permanent</option>
                      </select>
                      <select
                        value={wUrgency}
                        onChange={(e) => setWUrgency(e.target.value)}
                        className="flex-1 px-2.5 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                      >
                        <option value="Normal">Normal</option>
                        <option value="High">High</option>
                        <option value="Critical">Critical</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E5E5] dark:border-[#363636]">
                  <button
                    type="button"
                    disabled={!wTitle.trim() || !wReason.trim()}
                    onClick={() => setWizardStep(2)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md disabled:opacity-50"
                  >
                    Next: Successor &amp; Scope <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {wizardStep === 2 && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Designated Successor (Ranked by Deterministic Backup Match)
                  </label>
                  <select
                    value={wRecipient}
                    onChange={(e) => setWRecipient(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  >
                    <option value="">Assign later (Save as Draft)</option>
                    {backups.map((b) => (
                      <option key={b.profileId} value={b.profileId}>
                        {b.nickname} ({b.memberCode}) · Match {b.matchScore}% · {b.explanation}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Independent Reviewer (Cannot Match Successor)
                  </label>
                  <select
                    value={wReviewer}
                    onChange={(e) => setWReviewer(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  >
                    <option value="">Assign Manager / Admin reviewer at review time</option>
                    {backups
                      .filter((b) => b.profileId !== wRecipient)
                      .map((b) => (
                        <option key={b.profileId} value={b.profileId}>
                          {b.nickname} ({b.memberCode}) · {b.jobDesignation}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Pin Responsibility Capsules to Handover Scope ({wCapsules.length} selected)
                  </label>
                  <div className="max-h-40 overflow-y-auto border border-[#E5E5E5] dark:border-[#363636] rounded-md divide-y divide-[#E5E5E5] dark:divide-[#363636]">
                    {capsuleOptions.map((c) => (
                      <label key={c.id} className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer">
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={wCapsules.includes(c.id)}
                            onChange={(e) =>
                              setWCapsules((prev) =>
                                e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                              )
                            }
                          />
                          <span className="font-medium">{c.title}</span>
                        </span>
                        <span className="font-mono-tabular text-[11px] text-[#737373]">
                          v{c.version} · {c.evidence_state}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="flex justify-between pt-3 border-t border-[#E5E5E5] dark:border-[#363636]">
                  <button
                    type="button"
                    onClick={() => setWizardStep(1)}
                    className="inline-flex items-center gap-1 px-4 py-2 text-xs border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setWizardStep(3)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md"
                  >
                    Next: Evidence &amp; Schedule <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {wizardStep === 3 && (
              <div className="space-y-4">
                {wType === 'Temporary' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Expected Duration</label>
                      <input
                        type="text"
                        value={wDuration}
                        onChange={(e) => setWDuration(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Coverage Start (Optional)</label>
                      <input
                        type="date"
                        value={wCovStart}
                        onChange={(e) => setWCovStart(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Coverage End (Optional)</label>
                      <input
                        type="date"
                        value={wCovEnd}
                        onChange={(e) => setWCovEnd(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                      />
                    </div>
                  </div>
                )}

                {wMode === 'time_constrained' && (
                  <div className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-3">
                    <div className="flex items-end gap-3">
                      <div className="flex-1">
                        <label className="block text-xs font-semibold mb-1">Available Hours Budget</label>
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={wHours}
                          onChange={(e) => setWHours(e.target.value)}
                          className="w-full px-3 py-1.5 text-xs font-mono-tabular bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handlePreviewKnapsack}
                        className="px-3 py-1.5 text-xs font-semibold bg-[#A66BFF] text-[#171717] rounded-md"
                      >
                        Run Value-Density Planner
                      </button>
                    </div>
                    {knapsackPreview && (
                      <div className="text-xs space-y-2">
                        <div className="font-mono-tabular text-[11px] text-[#737373]">
                          {knapsackPreview.algorithmLabel || 'Greedy Value-Density Heuristic'}
                        </div>
                        <div className="font-semibold text-[#D97706]">{knapsackPreview.honestRiskNote}</div>
                        <div>
                          <span className="font-semibold">Included ({knapsackPreview.selected.length}):</span>{' '}
                          {knapsackPreview.selected.map((s) => s.title).join(', ') || 'None'}
                        </div>
                        {knapsackPreview.deferred.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-semibold text-[#DC2626]">
                              Deferred Items ({knapsackPreview.deferred.length}):
                            </div>
                            {knapsackPreview.deferred.map((d) => (
                              <div key={d.title} className="text-[11px] text-[#737373]">
                                · {d.title} — {d.deferralReason} (Owner: {d.ownerLabel})
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded text-xs">
                  <div className="font-semibold mb-1">Capsule Version Pinning</div>
                  <p className="text-[#737373]">
                    Sharing pins the current capsule version snapshot. Editing instructions later triggers regression
                    reopening rather than silently marking outdated checks valid.
                  </p>
                </div>

                <div className="flex justify-between pt-3 border-t border-[#E5E5E5] dark:border-[#363636]">
                  <button
                    type="button"
                    onClick={() => setWizardStep(2)}
                    className="inline-flex items-center gap-1 px-4 py-2 text-xs border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setWizardStep(4)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md"
                  >
                    Next: Review &amp; Share <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {wizardStep === 4 && (
              <div className="space-y-4">
                <div className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md space-y-2 text-xs">
                  <div className="font-bold text-sm">{wTitle}</div>
                  <div>
                    <span className="text-[#737373]">Mode &amp; Type:</span> {wMode} · {wType} · Urgency: {wUrgency}
                  </div>
                  <div>
                    <span className="text-[#737373]">Reason:</span> {wReason}
                  </div>
                  <div>
                    <span className="text-[#737373]">Pinned Capsules:</span>{' '}
                    {wCapsules.length > 0 ? `${wCapsules.length} explicit capsule(s)` : 'Auto-scoped authorized capsules'}
                  </div>
                  <div>
                    <span className="text-[#737373]">Successor:</span>{' '}
                    {backups.find((b) => b.profileId === wRecipient)?.nickname || 'Unassigned (Draft only)'}
                  </div>
                </div>

                <div className="flex flex-wrap justify-between gap-3 pt-3 border-t border-[#E5E5E5] dark:border-[#363636]">
                  <button
                    type="button"
                    onClick={() => setWizardStep(3)}
                    className="inline-flex items-center gap-1 px-4 py-2 text-xs border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleCreateHandover(false)}
                      className="px-4 py-2 text-xs font-semibold border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                    >
                      Save as Draft
                    </button>
                    <button
                      type="button"
                      disabled={creating || !wRecipient}
                      onClick={() => void handleCreateHandover(true)}
                      className="px-5 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md disabled:opacity-50"
                    >
                      {creating ? 'Issuing HDO ID...' : 'Create & Share Now'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
