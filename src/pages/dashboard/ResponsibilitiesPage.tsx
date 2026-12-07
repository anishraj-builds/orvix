import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { useAuth } from '../../context/AuthContext.tsx';

export const ResponsibilitiesPage: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<{
    responsibilities: Array<{
      id: string;
      title: string;
      outcome: string;
      criticality: string;
      clearance: string;
      owner_profile_id: string;
      backup_profile_id: string | null;
    }>;
    tasks: Array<{
      id: string;
      title: string;
      status: string;
      priority: string;
      estimated_hours: number;
      owner_profile_id: string;
    }>;
    resources: Array<{
      id: string;
      name: string;
      resource_type: string;
      secret_ref: string | null;
      clearance: string;
    }>;
  } | null>(null);

  useEffect(() => {
    apiFetch<NonNullable<typeof data>>('/api/knowledge').then(setData);
  }, []);

  if (!data || !user) {
    return <div className="h-48 bg-[#FFFFFF] dark:bg-[#252525] rounded-lg animate-pulse" />;
  }

  const myResps = data.responsibilities.filter(
    (r) => r.owner_profile_id === user.profile.id || r.backup_profile_id === user.profile.id
  );
  const shownResps = myResps.length > 0 ? myResps : data.responsibilities;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl uppercase">My Responsibilities & Living Handover Profile</h1>
        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
          Active ownership, backup duties, open tasks, and secret-manager references.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-bold">Assigned & Monitored Responsibilities</h2>
          {shownResps.length === 0 ? (
            <p className="text-xs text-[#737373]">No responsibilities recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
              {shownResps.map((r) => (
                <div key={r.id} className="py-3 space-y-1">
                  <div className="font-mono-tabular text-[11px] text-[#A66BFF]">
                    {r.criticality} Criticality · {r.clearance} ·{' '}
                    {r.owner_profile_id === user.profile.id ? 'Primary Owner' : 'Team Scope'}
                  </div>
                  <div className="font-semibold text-sm">{r.title}</div>
                  <p className="text-xs text-[#737373]">{r.outcome}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-bold">Tracked Tasks & Time Estimates</h2>
            <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
              {data.tasks.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold">{t.title}</div>
                    <div className="text-[#737373] font-mono-tabular">
                      {t.priority} · {t.status}
                    </div>
                  </div>
                  <span className="font-mono-tabular font-semibold">{t.estimated_hours}h</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-bold">Linked Resources (Secret Manager References Only)</h2>
            <div className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
              {data.resources.map((res) => (
                <div key={res.id} className="py-2.5 text-xs">
                  <div className="font-semibold">{res.name}</div>
                  <div className="font-mono-tabular text-[#737373]">
                    {res.resource_type} · {res.secret_ref || 'No secret ref'} · {res.clearance}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
