import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api.ts';
import {
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Send,
  FileText,
  ExternalLink,
  HelpCircle,
} from 'lucide-react';

interface AuthorizedCitation {
  label: string;
  recordType: string;
  recordId: string;
  path: string;
}

interface PreparedHandoverDraft {
  title: string;
  summary: string;
  scope: string[];
  priorities: string[];
  successorActions: string[];
  accessRequirements: string[];
  unresolvedRisks: string[];
  evidenceLinks: string[];
  insufficientEvidence: boolean;
  missingInformation: string[];
  targetedQuestions: string[];
  speakingScript: string;
  messageDraft: string;
  capsuleIds: string[];
  responsibilityIds: string[];
  taskIds: string[];
  linkedHandoverId?: string | null;
}

interface AiExecution {
  id: string;
  tool_name: string;
  requires_approval: number;
  approval_status: string;
  created_at: string;
  input: { userPrompt?: string };
  output: {
    aiSummary?: string;
    citations?: AuthorizedCitation[];
    draft?: PreparedHandoverDraft;
  };
}

export const NexusAiPage: React.FC = () => {
  const [configured, setConfigured] = useState<boolean>(true);
  const [model, setModel] = useState<string>('');
  const [tools, setTools] = useState<string[]>([]);
  const [executions, setExecutions] = useState<AiExecution[]>([]);

  // Context selectors for "Prepare this handover"
  const [handovers, setHandovers] = useState<Array<{ id: string; handover_code: string; title: string }>>([]);
  const [responsibilities, setResponsibilities] = useState<Array<{ id: string; title: string; restricted?: boolean }>>([]);
  const [prepHandoverId, setPrepHandoverId] = useState('');
  const [prepResponsibilityId, setPrepResponsibilityId] = useState('');
  const [prepTopic, setPrepTopic] = useState('');
  const [preparing, setPreparing] = useState(false);

  // Prepared draft editor state
  const [prepExecutionId, setPrepExecutionId] = useState<string | null>(null);
  const [prepCitations, setPrepCitations] = useState<AuthorizedCitation[]>([]);
  const [prepMethod, setPrepMethod] = useState<string>('');
  const [editedDraft, setEditedDraft] = useState<PreparedHandoverDraft | null>(null);
  const [approvingDraft, setApprovingDraft] = useState(false);
  const [savedHandover, setSavedHandover] = useState<{ handoverCode: string; link: string } | null>(null);

  // General tool runner state
  const [selectedTool, setSelectedTool] = useState('generate_daily_briefing');
  const [prompt, setPrompt] = useState('');
  const [explainNew, setExplainNew] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const [aiRes, hRes, kRes] = await Promise.all([
      apiFetch<{
        configured: boolean;
        model: string;
        tools: string[];
        executions: AiExecution[];
      }>('/api/ai/status'),
      apiFetch<{ handovers: Array<{ id: string; handover_code: string; title: string }> }>('/api/handovers'),
      apiFetch<{ responsibilities: Array<{ id: string; title: string; restricted?: boolean }> }>('/api/knowledge'),
    ]);
    setConfigured(aiRes.configured);
    setModel(aiRes.model);
    setTools(aiRes.tools || []);
    setExecutions(aiRes.executions || []);
    setHandovers(hRes.handovers || []);
    setResponsibilities((kRes.responsibilities || []).filter((r) => !r.restricted));
  };

  useEffect(() => {
    void load();
  }, []);

  const handlePrepareHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    setPreparing(true);
    setError(null);
    setSavedHandover(null);
    try {
      const res = await apiFetch<{
        status: string;
        message: string;
        executionId?: string;
        draft?: PreparedHandoverDraft;
        citations?: AuthorizedCitation[];
        retrievalMethod?: string;
      }>('/api/ai/prepare-handover', {
        method: 'POST',
        body: JSON.stringify({
          handoverId: prepHandoverId || undefined,
          responsibilityId: prepResponsibilityId || undefined,
          topic: prepTopic.trim() || undefined,
        }),
      });
      if (res.draft && res.executionId) {
        setPrepExecutionId(res.executionId);
        setEditedDraft(res.draft);
        setPrepCitations(res.citations || []);
        setPrepMethod(res.retrievalMethod || '');
      }
      await load();
    } catch (err) {
      const errObj = err as Error & { status?: number };
      if (errObj.status === 503) {
        setConfigured(false);
      }
      setError(errObj.message);
    } finally {
      setPreparing(false);
    }
  };

  const handleApprovePrepared = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prepExecutionId || !editedDraft) return;
    setApprovingDraft(true);
    setError(null);
    try {
      const res = await apiFetch<{ handoverCode: string; link: string }>('/api/ai/prepare-handover/approve', {
        method: 'POST',
        body: JSON.stringify({
          executionId: prepExecutionId,
          draft: editedDraft,
        }),
      });
      setSavedHandover({ handoverCode: res.handoverCode, link: res.link });
      setPrepExecutionId(null);
      setEditedDraft(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setApprovingDraft(false);
    }
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      await apiFetch('/api/ai/run', {
        method: 'POST',
        body: JSON.stringify({
          toolName: selectedTool,
          userPrompt: explainNew ? `Explain Like I'm New: ${prompt}` : prompt,
        }),
      });
      setPrompt('');
      await load();
    } catch (err) {
      const errObj = err as Error & { status?: number };
      if (errObj.status === 503) setConfigured(false);
      setError(errObj.message);
    } finally {
      setRunning(false);
    }
  };

  const handleReview = async (id: string, approve: boolean) => {
    await apiFetch(`/api/ai/executions/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approve }),
    });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl uppercase flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-[#A66BFF]" />
            NEXUS AI Workspace
          </h1>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            Pseudonymous, clearance-filtered Gemini tools · Model:{' '}
            <span className="font-mono-tabular">{model || 'Configured via GEMINI_MODEL'}</span>
          </p>
        </div>
      </div>

      {!configured ? (
        <div
          role="status"
          className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#D97706] rounded-lg space-y-2"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-[#D97706]">
            <AlertTriangle className="w-5 h-5" />
            NEXUS is unavailable
          </div>
          <p className="text-xs text-[#525252] dark:text-[#D4D4D4] leading-relaxed">
            Configure <span className="font-mono-tabular">GEMINI_API_KEY</span> and{' '}
            <span className="font-mono-tabular">GEMINI_MODEL</span> in your server environment secrets to activate
            NEXUS &ldquo;Prepare this handover&rdquo; drafts and live AI briefings. AI actions remain disabled and no
            mock responses are generated.
          </p>
        </div>
      ) : (
        <>
          {/* Primary Workflow: Prepare This Handover */}
          <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border-2 border-[#A66BFF]/50 rounded-lg space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#A66BFF]" />
                  Prepare This Handover
                </h2>
                <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                  Retrieves authorized records via SQLite keyword & server-enforced clearance queries, produces an
                  editable handover package with clickable citations, and saves only after human approval.
                </p>
              </div>
            </div>

            <form onSubmit={handlePrepareHandover} className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Existing Handover (Optional)</label>
                <select
                  value={prepHandoverId}
                  onChange={(e) => setPrepHandoverId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                >
                  <option value="">Prepare fresh draft from scope</option>
                  {handovers.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.handover_code} · {h.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Responsibility Focus (Optional)</label>
                <select
                  value={prepResponsibilityId}
                  onChange={(e) => setPrepResponsibilityId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                >
                  <option value="">All authorized responsibilities in scope</option>
                  {responsibilities.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Focus Note / Context</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={prepTopic}
                    onChange={(e) => setPrepTopic(e.target.value)}
                    placeholder="e.g. Failover checklist for Pixel..."
                    className="flex-1 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  />
                  <button
                    type="submit"
                    disabled={preparing}
                    className="px-4 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md disabled:opacity-50 whitespace-nowrap"
                  >
                    {preparing ? 'Preparing...' : 'Prepare Handover'}
                  </button>
                </div>
              </div>
            </form>

            {savedHandover && (
              <div className="p-3 bg-[#F0FDF4] dark:bg-[#14331C] border border-[#16A34A]/40 rounded-md flex items-center justify-between text-xs">
                <span className="text-[#16A34A] font-semibold">
                  Human-approved handover saved ({savedHandover.handoverCode}).
                </span>
                <Link to={savedHandover.link} className="inline-flex items-center gap-1 font-bold underline">
                  Open in Handover Hub <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}

            {/* Editable Prepared Draft Review Form */}
            {editedDraft && prepExecutionId && (
              <form
                onSubmit={handleApprovePrepared}
                className="p-5 bg-[#FAFAF7] dark:bg-[#171717] border border-[#A66BFF] rounded-lg space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E5E5] dark:border-[#363636] pb-3">
                  <div>
                    <div className="text-xs font-mono-tabular text-[#A66BFF] font-bold">
                      AI_SUGGESTED DRAFT · HUMAN REVIEW &amp; APPROVAL REQUIRED
                    </div>
                    {prepMethod && <div className="text-[11px] text-[#737373]">{prepMethod}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditedDraft(null);
                      setPrepExecutionId(null);
                    }}
                    className="text-xs text-[#737373] hover:underline"
                  >
                    Discard Preview
                  </button>
                </div>

                {editedDraft.insufficientEvidence && (
                  <div className="p-3 bg-[#FFFBEB] dark:bg-[#3A2B12] border border-[#D97706]/40 rounded-md space-y-2 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-[#D97706]">
                      <HelpCircle className="w-4 h-4" />
                      Insufficient Evidence Detected — Human Clarification Needed
                    </div>
                    {editedDraft.missingInformation.length > 0 && (
                      <div>
                        <span className="font-semibold">Missing Information:</span>
                        <ul className="list-disc list-inside mt-0.5 text-[#525252] dark:text-[#D4D4D4]">
                          {editedDraft.missingInformation.map((m) => (
                            <li key={m}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {editedDraft.targetedQuestions.length > 0 && (
                      <div>
                        <span className="font-semibold">Targeted Questions:</span>
                        <ul className="list-disc list-inside mt-0.5 text-[#525252] dark:text-[#D4D4D4]">
                          {editedDraft.targetedQuestions.map((q) => (
                            <li key={q}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {prepCitations.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold">Authorized Source Citations (Clickable)</div>
                    <div className="flex flex-wrap gap-2">
                      {prepCitations.map((c) => (
                        <Link
                          key={`${c.recordType}-${c.recordId}`}
                          to={c.path}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono-tabular bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded hover:border-[#A66BFF]"
                        >
                          {c.label}
                          <ExternalLink className="w-3 h-3 text-[#A66BFF]" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-3">
                    <div>
                      <label className="block font-semibold mb-1">Handover Title (Editable)</label>
                      <input
                        type="text"
                        required
                        value={editedDraft.title}
                        onChange={(e) => setEditedDraft({ ...editedDraft, title: e.target.value })}
                        className="w-full px-3 py-2 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Executive Summary (Editable)</label>
                      <textarea
                        rows={3}
                        required
                        value={editedDraft.summary}
                        onChange={(e) => setEditedDraft({ ...editedDraft, summary: e.target.value })}
                        className="w-full px-3 py-2 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Priorities (One per line, Editable)</label>
                      <textarea
                        rows={3}
                        value={editedDraft.priorities.join('\n')}
                        onChange={(e) =>
                          setEditedDraft({
                            ...editedDraft,
                            priorities: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                          })
                        }
                        className="w-full px-3 py-2 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Unresolved Risks (One per line, Editable)</label>
                      <textarea
                        rows={2}
                        value={editedDraft.unresolvedRisks.join('\n')}
                        onChange={(e) =>
                          setEditedDraft({
                            ...editedDraft,
                            unresolvedRisks: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                          })
                        }
                        className="w-full px-3 py-2 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      />
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block font-semibold mb-1">Speaking Script (Editable)</label>
                      <textarea
                        rows={3}
                        value={editedDraft.speakingScript}
                        onChange={(e) => setEditedDraft({ ...editedDraft, speakingScript: e.target.value })}
                        className="w-full px-3 py-2 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Successor Message Draft (Editable)</label>
                      <textarea
                        rows={2}
                        value={editedDraft.messageDraft}
                        onChange={(e) => setEditedDraft({ ...editedDraft, messageDraft: e.target.value })}
                        className="w-full px-3 py-2 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      />
                    </div>
                    <div className="p-3 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded space-y-2">
                      <div>
                        <span className="font-semibold">Scope:</span> {editedDraft.scope.join('; ') || 'Pinned workspace scope'}
                      </div>
                      <div>
                        <span className="font-semibold">Successor Actions:</span>{' '}
                        {editedDraft.successorActions.join('; ') || 'Complete mandatory verification checks'}
                      </div>
                      <div>
                        <span className="font-semibold">Access Requirements:</span>{' '}
                        {editedDraft.accessRequirements.join('; ') || 'Scoped Access Passport required'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-2 border-t border-[#E5E5E5] dark:border-[#363636]">
                  <button
                    type="submit"
                    disabled={approvingDraft}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {approvingDraft
                      ? 'Saving Draft...'
                      : editedDraft.linkedHandoverId
                      ? 'Approve & Update Handover'
                      : 'Approve & Save Handover Draft'}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* General Typed Backend Tool Runner */}
          <form
            onSubmit={handleRun}
            className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Typed Backend Tool</label>
                <select
                  value={selectedTool}
                  onChange={(e) => setSelectedTool(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                >
                  {tools.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={explainNew}
                    onChange={(e) => setExplainNew(e.target.checked)}
                  />
                  Explain Like I&apos;m New mode (plain-language breakdown)
                </label>
              </div>
            </div>

            <div className="flex gap-3">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask NEXUS AI to summarize authorized records or inspect missing info..."
                className="flex-1 px-3.5 py-2.5 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <button
                type="submit"
                disabled={running}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold uppercase bg-[#A66BFF] text-[#171717] rounded-md disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {running ? 'Running...' : 'Execute Tool'}
              </button>
            </div>
            {error && <p className="text-xs text-[#DC2626]">{error}</p>}
          </form>
        </>
      )}

      {error && !configured && <p className="text-xs text-[#DC2626]">{error}</p>}

      {/* Task History & Pending Approvals */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold">Audited AI Executions &amp; Approval Queue</h2>
        {executions.length === 0 ? (
          <div className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg text-xs text-[#737373]">
            No AI tool executions recorded in your authorized scope yet.
          </div>
        ) : (
          executions.map((ex) => (
            <div
              key={ex.id}
              className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                <span className="text-[#A66BFF] font-semibold">
                  {ex.tool_name} · {ex.approval_status === 'approved' ? 'USER_VERIFIED' : 'AI_SUGGESTED'}
                </span>
                <span className="text-[#737373]">
                  Status: {ex.approval_status} · {ex.created_at.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
              {ex.input.userPrompt && (
                <div className="text-xs text-[#737373]">Prompt: {ex.input.userPrompt}</div>
              )}
              <div className="text-xs whitespace-pre-wrap leading-relaxed bg-[#FAFAF7] dark:bg-[#171717] p-3 rounded border border-[#E5E5E5] dark:border-[#363636]">
                {ex.output.aiSummary || ex.output.draft?.summary || 'Completed'}
              </div>

              {ex.output.citations && ex.output.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {ex.output.citations.map((c) => (
                    <Link
                      key={`${ex.id}-${c.recordId}`}
                      to={c.path}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono-tabular border border-[#E5E5E5] dark:border-[#363636] rounded hover:border-[#A66BFF]"
                    >
                      {c.label}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </Link>
                  ))}
                </div>
              )}

              {ex.requires_approval === 1 && ex.approval_status === 'pending' && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleReview(ex.id, true)}
                    className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve Output
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReview(ex.id, false)}
                    className="inline-flex items-center gap-1 px-3 py-1 text-xs border border-[#E5E5E5] dark:border-[#363636] rounded"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
};
