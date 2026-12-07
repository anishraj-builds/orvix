import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch } from '../../lib/api.ts';
import { Download } from 'lucide-react';

interface ReportsData {
  statusChart: Array<{ name: string; value: number }>;
  deptChart: Array<{ department: string; handovers: number }>;
  healthChecks: { day7: string; day30: string; day90: string };
  auditLogs: Array<{
    id: string;
    actor_nickname: string;
    action: string;
    target_type: string;
    created_at: string;
  }>;
}

export const ReportsPage: React.FC = () => {
  const [data, setData] = useState<ReportsData | null>(null);
  const [handovers, setHandovers] = useState<Array<{ id: string; handover_code: string; title: string; status: string }>>([]);

  useEffect(() => {
    Promise.all([
      apiFetch<ReportsData>('/api/reports/overview'),
      apiFetch<{ handovers: typeof handovers }>('/api/handovers'),
    ]).then(([rep, hRes]) => {
      setData(rep);
      setHandovers(hRes.handovers || []);
    });
  }, []);

  const downloadCert = async (id: string, code: string) => {
    const blob = await apiFetch<Blob>(`/api/handovers/${id}/certificate.pdf`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ORVIX-${code}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!data) {
    return <div className="h-64 bg-[#FFFFFF] dark:bg-[#252525] rounded-lg animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl uppercase">Reports & Insights</h1>
        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
          Charts computed from live database records · 7/30/90-day health checks · Pseudonymous PDF Certificates
        </p>
      </div>

      {/* 7 / 30 / 90-Day Health Checks */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs font-mono-tabular text-[#A66BFF]">7-DAY HEALTH CHECK</div>
          <div className="text-base font-bold mt-2">{data.healthChecks.day7}</div>
        </div>
        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs font-mono-tabular text-[#A66BFF]">30-DAY HEALTH CHECK</div>
          <div className="text-base font-bold mt-2">{data.healthChecks.day30}</div>
        </div>
        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <div className="text-xs font-mono-tabular text-[#A66BFF]">90-DAY HEALTH CHECK</div>
          <div className="text-base font-bold mt-2">{data.healthChecks.day90}</div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <h2 className="text-sm font-bold mb-4">Handovers by Status</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.statusChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="value" fill="#A66BFF" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
          <h2 className="text-sm font-bold mb-4">Handovers by Department</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.deptChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                <XAxis dataKey="department" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="handovers" fill="#171717" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Digital Handover Certificates */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
        <h2 className="text-sm font-bold">Digital Handover Certificates (Server-Generated Pseudonymous PDF)</h2>
        {handovers.length === 0 ? (
          <p className="text-xs text-[#737373]">Create a handover to export a Digital Handover Certificate.</p>
        ) : (
          <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
            {handovers.map((h) => (
              <div key={h.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono-tabular text-[#A66BFF] mr-2">{h.handover_code}</span>
                  <span className="font-semibold">{h.title}</span>
                  <span className="ml-2 text-[#737373]">({h.status})</span>
                </div>
                <button
                  type="button"
                  onClick={() => void downloadCert(h.id, h.handover_code)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E5E5E5] dark:border-[#363636] rounded hover:border-[#A66BFF]"
                >
                  <Download className="w-3.5 h-3.5" />
                  {h.status === 'Completed' ? 'Completion Certificate' : 'Status Report PDF'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Append-Only Audit Trail Viewer */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
        <h2 className="text-sm font-bold">Append-Only Audit Trail</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E5E5] dark:border-[#363636] text-[#737373]">
              <tr>
                <th className="py-2 pr-4">Timestamp</th>
                <th className="py-2 pr-4">Actor (Pseudonymous)</th>
                <th className="py-2 pr-4">Action</th>
                <th className="py-2">Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
              {data.auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-4 font-mono-tabular text-[#737373]">
                    {log.created_at.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="py-2 pr-4 font-semibold">{log.actor_nickname}</td>
                  <td className="py-2 pr-4 font-mono-tabular">{log.action}</td>
                  <td className="py-2 font-mono-tabular text-[#737373]">{log.target_type}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
