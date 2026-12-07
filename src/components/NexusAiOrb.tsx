import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api.ts';
import { Sparkles, X, Mic, Send, CheckCircle2, AlertTriangle, ShieldAlert, ExternalLink } from 'lucide-react';

type OrbState = 'idle' | 'thinking' | 'awaiting_approval' | 'done' | 'error';

interface Citation {
  label: string;
  recordType: string;
  recordId: string;
  path: string;
}

interface AiRunResult {
  status: 'ok' | 'unconfigured' | 'awaiting_approval' | 'error';
  message: string;
  aiSummary?: string;
  requiresApproval?: boolean;
  executionId?: string;
  citations?: Citation[];
}

export const NexusAiOrb: React.FC<{ onOpenFullWorkspace?: () => void }> = ({
  onOpenFullWorkspace,
}) => {
  const [open, setOpen] = useState(false);
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [modelName, setModelName] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const [toolName, setToolName] = useState('generate_daily_briefing');
  const [explainSimple, setExplainSimple] = useState(false);
  const [result, setResult] = useState<AiRunResult | null>(null);
  const [listening, setListening] = useState(false);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
          .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => unknown })
          .webkitSpeechRecognition
      : undefined;

  useEffect(() => {
    if (!open || configured !== null) return;
    apiFetch<{ configured: boolean; model: string }>('/api/ai/status')
      .then((res) => {
        setConfigured(res.configured);
        setModelName(res.model);
      })
      .catch(() => setConfigured(false));
  }, [open, configured]);

  const runTool = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setOrbState('thinking');
    setResult(null);
    try {
      const effectivePrompt = explainSimple
        ? `Explain Like I'm New: ${prompt || 'Summarize current handover priorities simply.'}`
        : prompt;
      const res = await apiFetch<AiRunResult>('/api/ai/run', {
        method: 'POST',
        body: JSON.stringify({
          toolName,
          userPrompt: effectivePrompt,
        }),
      });
      setResult(res);
      setOrbState(res.requiresApproval ? 'awaiting_approval' : 'done');
    } catch (err) {
      const errObj = err as Error & { status?: number; data?: AiRunResult };
      if (errObj.status === 503 && errObj.data) {
        setConfigured(false);
        setResult(errObj.data);
        setOrbState('error');
      } else {
        setResult({ status: 'error', message: errObj.message });
        setOrbState('error');
      }
    }
  };

  const handleApproval = async (approve: boolean) => {
    if (!result?.executionId) return;
    await apiFetch(`/api/ai/executions/${result.executionId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approve }),
    });
    setOrbState('done');
    setResult({
      ...result,
      requiresApproval: false,
      message: approve ? 'Draft approved and logged.' : 'Draft rejected and logged.',
    });
  };

  const startVoiceCapture = () => {
    if (!SpeechRecognitionCtor) return;
    const recognition = new SpeechRecognitionCtor() as {
      lang: string;
      interimResults: boolean;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onend: () => void;
      start: () => void;
    };
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript || '';
      setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open NEXUS AI panel"
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 px-4 py-3 rounded-full bg-[#A66BFF] text-[#171717] font-semibold text-xs shadow-lg border-2 border-[#171717] hover:scale-[1.02] motion-reduce:transform-none transition-transform"
      >
        <Sparkles className={`w-4 h-4 ${orbState === 'thinking' ? 'animate-spin motion-reduce:animate-none' : ''}`} />
        <span className="whitespace-nowrap">
          NEXUS AI ·{' '}
          {configured === false
            ? 'Unavailable'
            : orbState === 'idle'
            ? 'Ready'
            : orbState === 'thinking'
            ? 'Thinking'
            : orbState === 'awaiting_approval'
            ? 'Approval'
            : orbState === 'done'
            ? 'Done'
            : 'Check'}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="NEXUS AI Contextual Assistant"
          className="fixed bottom-20 right-5 z-50 w-[92vw] max-w-md bg-[#FFFFFF] dark:bg-[#252525] border border-[#171717] dark:border-[#A66BFF] rounded-xl shadow-2xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#171717] text-[#FAFAF7] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#A66BFF]" aria-hidden="true" />
              <span className="font-semibold text-xs uppercase tracking-wider">NEXUS AI</span>
              {modelName && (
                <span className="font-mono-tabular text-[11px] text-[#A3A3A3]">· {modelName}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {onOpenFullWorkspace && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullWorkspace();
                  }}
                  className="text-[11px] text-[#FFF21A] hover:underline"
                >
                  Full Workspace
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} aria-label="Close NEXUS AI">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 space-y-3 max-h-[65vh] overflow-y-auto">
            {configured === false ? (
              <div className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#D97706]/50 rounded-lg space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#D97706]">
                  <AlertTriangle className="w-4 h-4" />
                  NEXUS is unavailable
                </div>
                <p className="text-xs text-[#525252] dark:text-[#A3A3A3] leading-relaxed">
                  No active <span className="font-mono-tabular">GEMINI_API_KEY</span> or valid{' '}
                  <span className="font-mono-tabular">GEMINI_MODEL</span> is configured on the server. AI actions are
                  disabled rather than simulated. Deterministic Continuity Intelligence remains fully operational.
                </p>
              </div>
            ) : (
              <form onSubmit={runTool} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Authorized Tool</label>
                  <select
                    value={toolName}
                    onChange={(e) => setToolName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  >
                    <option value="prepare_handover">Prepare This Handover (Requires Approval)</option>
                    <option value="generate_daily_briefing">Daily Continuity Briefing</option>
                    <option value="identify_missing_information">Identify Missing Information</option>
                    <option value="search_authorized_knowledge">Search Authorized Knowledge</option>
                    <option value="recommend_successor">Recommend Backup / Successor</option>
                    <option value="calculate_readiness_score">Explain Readiness Score</option>
                    <option value="draft_handover_plan">Draft Handover Plan (Requires Approval)</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-semibold">Prompt (Pseudonymous Context Only)</label>
                    <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={explainSimple}
                        onChange={(e) => setExplainSimple(e.target.checked)}
                      />
                      Explain Like I&apos;m New
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="Ask about gaps, handovers, or transitions..."
                      className="flex-1 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                    />
                    {SpeechRecognitionCtor && (
                      <button
                        type="button"
                        onClick={startVoiceCapture}
                        aria-label="Voice prompt capture"
                        className={`px-2.5 py-2 border rounded-md ${
                          listening ? 'bg-[#FFF21A] text-[#171717]' : 'border-[#E5E5E5] dark:border-[#363636]'
                        }`}
                      >
                        <Mic className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={orbState === 'thinking'}
                      aria-label="Run NEXUS AI tool"
                      className="px-3 py-2 bg-[#A66BFF] text-[#171717] font-semibold text-xs rounded-md hover:opacity-90 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </form>
            )}

            {result && (
              <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>{result.status === 'error' ? 'Error' : 'AI_SUGGESTED Output'}</span>
                  <span className="font-mono-tabular text-[11px] text-[#737373]">Unverified until reviewed</span>
                </div>
                {result.aiSummary ? (
                  <div className="whitespace-pre-wrap leading-relaxed text-[#171717] dark:text-[#E5E5E5]">
                    {result.aiSummary}
                  </div>
                ) : (
                  <div className="text-[#D97706]">{result.message}</div>
                )}

                {result.citations && result.citations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {result.citations.map((c) => (
                      <Link
                        key={`${c.recordType}-${c.recordId}`}
                        to={c.path}
                        onClick={() => setOpen(false)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono-tabular border border-[#E5E5E5] dark:border-[#363636] rounded hover:border-[#A66BFF]"
                      >
                        {c.label}
                        <ExternalLink className="w-2.5 h-2.5" />
                      </Link>
                    ))}
                  </div>
                )}

                {result.requiresApproval && (
                  <div className="pt-2 border-t border-[#E5E5E5] dark:border-[#363636] flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#D97706]">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Human approval required
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleApproval(false)}
                        className="px-2.5 py-1 border border-[#E5E5E5] dark:border-[#363636] rounded text-[11px]"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApproval(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FFF21A] text-[#171717] font-semibold rounded text-[11px]"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Approve
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
