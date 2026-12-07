import React, { useEffect, useState } from 'react';
import { ReactFlow, Background, Controls, type Node, type Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { apiFetch } from '../../lib/api.ts';
import { Plus, Lock, CheckCircle2, RefreshCw, GitCommit, Table as TableIcon, Share2 } from 'lucide-react';

interface Capsule {
  id: string;
  title: string;
  outcome: string;
  instructions: string;
  approvedContacts: string[];
  decision_reasoning: string;
  access_policy: string;
  evidence_state: string;
  freshness_status: string;
  review_due_date: string;
  version: number;
  provenance: string;
  restricted: boolean;
}

interface Asset {
  id: string;
  title: string;
  category: string;
  file_type: string;
  content_summary: string;
  tags: string[];
  clearance: string;
  evidence_state: string;
  freshness_status: string;
  review_due_date: string;
  provenance: string;
  restricted: boolean;
}

interface Decision {
  id: string;
  title: string;
  context: string;
  chosen_approach: string;
  alternatives: string[];
  failedApproaches: string[];
  outcome: string;
  decided_at: string;
  provenance: string;
}

export const KnowledgeSpacePage: React.FC = () => {
  const [tab, setTab] = useState<'capsules' | 'vault' | 'decisions' | 'graph'>('capsules');
  const [capsules, setCapsules] = useState<Capsule[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [graphNodes, setGraphNodes] = useState<Node[]>([]);
  const [graphEdges, setGraphEdges] = useState<Edge[]>([]);
  const [rawGraphNodes, setRawGraphNodes] = useState<Array<{ id: string; label: string; kind: string; meta: string }>>([]);
  const [tableView, setTableView] = useState(false);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // Forms
  const [newCapTitle, setNewCapTitle] = useState('');
  const [newCapOutcome, setNewCapOutcome] = useState('');
  const [newCapInst, setNewCapInst] = useState('');
  const [editingCap, setEditingCap] = useState<Capsule | null>(null);
  const [editInst, setEditInst] = useState('');
  const [editReason, setEditReason] = useState('');

  const [newAssetTitle, setNewAssetTitle] = useState('');
  const [newAssetType, setNewAssetType] = useState('PDF');
  const [newAssetClearance, setNewAssetClearance] = useState('Internal');
  const [newAssetSummary, setNewAssetSummary] = useState('');

  const [newDecTitle, setNewDecTitle] = useState('');
  const [newDecChosen, setNewDecChosen] = useState('');
  const [newDecFailed, setNewDecFailed] = useState('');

  const loadAll = async () => {
    const [kRes, gRes] = await Promise.all([
      apiFetch<{ capsules: Capsule[]; assets: Asset[]; decisions: Decision[] }>('/api/knowledge'),
      apiFetch<{
        nodes: Array<{ id: string; label: string; kind: string; meta: string; x: number; y: number }>;
        edges: Array<{ id: string; source: string; target: string; label: string; critical?: boolean }>;
      }>('/api/graph'),
    ]);
    setCapsules(kRes.capsules);
    setAssets(kRes.assets);
    setDecisions(kRes.decisions);
    setRawGraphNodes(gRes.nodes);
    setGraphNodes(
      gRes.nodes.map((n) => ({
        id: n.id,
        position: { x: n.x, y: n.y },
        data: { label: `${n.label} (${n.kind})` },
        style: {
          background: n.kind === 'member' ? '#171717' : '#A66BFF',
          color: n.kind === 'member' ? '#FFF21A' : '#171717',
          border: '1px solid #171717',
          borderRadius: 8,
          fontSize: 11,
          fontWeight: 600,
          padding: '8px 10px',
          width: 175,
        },
      }))
    );
    setGraphEdges(
      gRes.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        animated: Boolean(e.critical),
        style: { stroke: e.critical ? '#DC2626' : '#A66BFF' },
      }))
    );
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const createCapsule = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/capsules', {
      method: 'POST',
      body: JSON.stringify({
        title: newCapTitle,
        outcome: newCapOutcome,
        instructions: newCapInst,
        approvedContacts: ['Team Lead Desk'],
      }),
    });
    setNewCapTitle('');
    setNewCapOutcome('');
    setNewCapInst('');
    setNotice('Responsibility Capsule created.');
    await loadAll();
  };

  const saveCapsuleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCap) return;
    const res = await apiFetch<{ reopenedVerifications: number }>(`/api/capsules/${editingCap.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        instructions: editInst,
        regressionReason: editReason || 'Instructions updated in Knowledge Space',
      }),
    });
    setEditingCap(null);
    setNotice(
      `Capsule updated. Handover regression check reopened ${res.reopenedVerifications} dependent verification task(s).`
    );
    await loadAll();
  };

  const createAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/assets', {
      method: 'POST',
      body: JSON.stringify({
        title: newAssetTitle,
        fileType: newAssetType,
        clearance: newAssetClearance,
        contentSummary: newAssetSummary,
      }),
    });
    setNewAssetTitle('');
    setNewAssetSummary('');
    setNotice('Knowledge Vault item saved.');
    await loadAll();
  };

  const verifyAsset = async (id: string, state: string) => {
    await apiFetch(`/api/assets/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ evidenceState: state }),
    });
    setNotice(`Asset marked ${state}.`);
    await loadAll();
  };

  const requestAssetAccess = async (asset: Asset) => {
    await apiFetch('/api/access-requests', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'knowledge_asset',
        targetId: asset.id,
        targetLabel: asset.title,
        justification: 'Clearance upgrade requested from Knowledge Vault',
      }),
    });
    setNotice(`Access request submitted for "${asset.title}".`);
  };

  const createDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/decisions', {
      method: 'POST',
      body: JSON.stringify({
        title: newDecTitle,
        chosenApproach: newDecChosen,
        failedApproaches: newDecFailed ? [newDecFailed] : [],
      }),
    });
    setNewDecTitle('');
    setNewDecChosen('');
    setNewDecFailed('');
    setNotice('Decision recorded in Organizational Black Box.');
    await loadAll();
  };

  const filteredAssets = assets.filter(
    (a) =>
      !search.trim() ||
      a.title.toLowerCase().includes(search.toLowerCase()) ||
      a.category.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl uppercase">Knowledge Space</h1>
          <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
            Responsibility Capsules · Evidence-Linked Vault · Organizational Black Box · Dependency Graph
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          {(
            [
              { id: 'capsules', label: 'Capsules' },
              { id: 'vault', label: 'Knowledge Vault' },
              { id: 'decisions', label: 'Decision Timeline' },
              { id: 'graph', label: 'Knowledge Graph' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === t.id ? 'bg-[#171717] text-[#FFF21A]' : 'text-[#737373]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="p-3 text-xs text-[#16A34A] bg-[#F0FDF4] dark:bg-[#14331C] border border-[#16A34A]/30 rounded-md">
          {notice}
        </div>
      )}

      {tab === 'capsules' && (
        <div className="space-y-6">
          <form
            onSubmit={createCapsule}
            className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3"
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-[#A66BFF]">
              New Responsibility Capsule
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={newCapTitle}
                onChange={(e) => setNewCapTitle(e.target.value)}
                placeholder="Capsule title (e.g. Production TLS Renewal)"
                className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <input
                type="text"
                required
                value={newCapOutcome}
                onChange={(e) => setNewCapOutcome(e.target.value)}
                placeholder="Required operational outcome"
                className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
            </div>
            <textarea
              required
              rows={2}
              value={newCapInst}
              onChange={(e) => setNewCapInst(e.target.value)}
              placeholder="Step-by-step instructions (never include raw passwords or API keys; use vault:// references)..."
              className="w-full px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Capsule
            </button>
          </form>

          {editingCap && (
            <form
              onSubmit={saveCapsuleEdit}
              className="p-5 bg-[#EFE6FF] dark:bg-[#2D2244] border border-[#A66BFF] rounded-lg space-y-3"
            >
              <div className="text-xs font-bold">
                Editing: {editingCap.title} (Triggers Handover Regression Check)
              </div>
              <textarea
                rows={3}
                value={editInst}
                onChange={(e) => setEditInst(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <input
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Reason for procedure update (logged in audit trail)..."
                className="w-full px-3 py-2 text-xs bg-[#FFFFFF] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <div className="flex gap-2">
                <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-[#171717] text-[#FFF21A] rounded">
                  Save & Run Regression
                </button>
                <button type="button" onClick={() => setEditingCap(null)} className="px-3 py-1.5 text-xs border rounded">
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {capsules.map((c) => (
              <div
                key={c.id}
                className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono-tabular text-[11px] text-[#737373]">
                      v{c.version} · {c.access_policy} · {c.evidence_state} · {c.freshness_status} · {c.provenance}
                    </div>
                    <h3 className="font-bold text-base mt-1">{c.title}</h3>
                  </div>
                  {!c.restricted && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCap(c);
                        setEditInst(c.instructions);
                        setEditReason('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border border-[#E5E5E5] dark:border-[#363636] rounded hover:border-[#A66BFF]"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Update
                    </button>
                  )}
                </div>
                <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">{c.outcome}</p>
                <pre className="p-3 text-xs whitespace-pre-wrap font-sans bg-[#FAFAF7] dark:bg-[#171717] rounded border border-[#E5E5E5] dark:border-[#363636]">
                  {c.instructions}
                </pre>
                {c.approvedContacts.length > 0 && (
                  <div className="text-[11px] text-[#737373]">
                    Approved contacts: {c.approvedContacts.join(', ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'vault' && (
        <div className="space-y-5">
          <form
            onSubmit={createAsset}
            className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg grid grid-cols-1 sm:grid-cols-4 gap-3"
          >
            <input
              type="text"
              required
              value={newAssetTitle}
              onChange={(e) => setNewAssetTitle(e.target.value)}
              placeholder="Document or SOP title"
              className="sm:col-span-2 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            />
            <select
              value={newAssetType}
              onChange={(e) => setNewAssetType(e.target.value)}
              className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            >
              <option value="PDF">PDF</option>
              <option value="DOCX">DOCX</option>
              <option value="XLSX">XLSX</option>
              <option value="TXT">TXT</option>
              <option value="LINK">Approved Link</option>
            </select>
            <select
              value={newAssetClearance}
              onChange={(e) => setNewAssetClearance(e.target.value)}
              className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            >
              <option value="Organization-wide">Organization-wide</option>
              <option value="Internal">Internal</option>
              <option value="Department-restricted">Department-restricted</option>
              <option value="Confidential">Confidential</option>
            </select>
            <input
              type="text"
              required
              value={newAssetSummary}
              onChange={(e) => setNewAssetSummary(e.target.value)}
              placeholder="Knowledge summary or approved vault reference..."
              className="sm:col-span-3 px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            />
            <button
              type="submit"
              className="px-4 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md"
            >
              Add to Vault
            </button>
          </form>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter Knowledge Vault by title or category..."
            className="w-full px-3.5 py-2 text-xs bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          />

          <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636] bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
            {filteredAssets.map((a) => (
              <div key={a.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-mono-tabular text-[11px] text-[#737373]">
                    {a.file_type} · {a.category} · {a.clearance} · {a.evidence_state} · {a.freshness_status} · {a.provenance}
                  </div>
                  <div className="font-semibold text-sm flex items-center gap-1.5">
                    {a.restricted && <Lock className="w-3.5 h-3.5 text-[#D97706]" />}
                    {a.title}
                  </div>
                  <p className="text-xs text-[#525252] dark:text-[#A3A3A3]">{a.content_summary}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {a.restricted ? (
                    <button
                      type="button"
                      onClick={() => void requestAssetAccess(a)}
                      className="px-3 py-1.5 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded"
                    >
                      Request Access
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void verifyAsset(a.id, 'Verified')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-[#16A34A] text-[#16A34A] rounded"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => void verifyAsset(a.id, 'Outdated')}
                        className="px-2.5 py-1 text-[11px] border border-[#E5E5E5] dark:border-[#363636] rounded"
                      >
                        Flag Outdated
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'decisions' && (
        <div className="space-y-5">
          <form
            onSubmit={createDecision}
            className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3"
          >
            <div className="text-xs font-semibold uppercase tracking-wider text-[#A66BFF]">
              Organizational Black Box — Log Decision & Failed Alternatives
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={newDecTitle}
                onChange={(e) => setNewDecTitle(e.target.value)}
                placeholder="Decision title"
                className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <input
                type="text"
                required
                value={newDecChosen}
                onChange={(e) => setNewDecChosen(e.target.value)}
                placeholder="Chosen approach"
                className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
              <input
                type="text"
                value={newDecFailed}
                onChange={(e) => setNewDecFailed(e.target.value)}
                placeholder="Approach that failed previously"
                className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
              />
            </div>
            <button type="submit" className="px-4 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md">
              Record Decision
            </button>
          </form>

          <div className="space-y-3">
            {decisions.map((d) => (
              <div
                key={d.id}
                className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-2"
              >
                <div className="flex items-center gap-2 font-mono-tabular text-[11px] text-[#737373]">
                  <GitCommit className="w-3.5 h-3.5 text-[#A66BFF]" />
                  <span>{d.decided_at.slice(0, 10)} · {d.provenance}</span>
                </div>
                <h3 className="font-bold text-sm">{d.title}</h3>
                <p className="text-xs text-[#525252] dark:text-[#D4D4D4]">
                  <span className="font-semibold">Chosen:</span> {d.chosen_approach}
                </p>
                {d.failedApproaches.length > 0 && (
                  <p className="text-xs text-[#DC2626]">
                    <span className="font-semibold">Failed earlier:</span> {d.failedApproaches.join('; ')}
                  </p>
                )}
                <p className="text-xs text-[#16A34A]">Outcome: {d.outcome}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'graph' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#737373]">
              Interactive dependency constellation filtered by your clearance before rendering.
            </p>
            <button
              type="button"
              onClick={() => setTableView((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#E5E5E5] dark:border-[#363636] rounded-md"
            >
              {tableView ? <Share2 className="w-3.5 h-3.5" /> : <TableIcon className="w-3.5 h-3.5" />}
              {tableView ? 'Show Graph View' : 'Accessible Table View'}
            </button>
          </div>

          {tableView ? (
            <div className="bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E5E5] dark:border-[#363636] text-[#737373]">
                  <tr>
                    <th className="p-3">Node</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
                  {rawGraphNodes.map((n) => (
                    <tr key={n.id}>
                      <td className="p-3 font-semibold">{n.label}</td>
                      <td className="p-3 font-mono-tabular">{n.kind}</td>
                      <td className="p-3 text-[#737373]">{n.meta}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-[460px] bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg overflow-hidden">
              <ReactFlow nodes={graphNodes} edges={graphEdges} fitView>
                <Background />
                <Controls />
              </ReactFlow>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
