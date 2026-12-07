import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api.ts';
import { Shield, UserPlus, Lock } from 'lucide-react';

interface AdminData {
  members: Array<{
    id: string;
    user_id: string;
    member_code: string;
    nickname: string;
    job_designation: string;
    clearance: string;
    role: string;
  }>;
  invitations: Array<{
    id: string;
    invited_role: string;
    expires_at: string;
    used_at: string | null;
  }>;
  securityEvents: Array<{
    id: string;
    actor_nickname: string;
    action: string;
    created_at: string;
  }>;
}

const ROLES = [
  'Organization Head',
  'Organization Admin',
  'Transition Admin',
  'Manager',
  'Team Leader',
  'Member',
];

export const AdminPage: React.FC = () => {
  const [data, setData] = useState<AdminData | null>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState('Member');
  const [newInviteToken, setNewInviteToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await apiFetch<AdminData>('/api/admin/overview');
      setData(res);
      setDenied(null);
    } catch (err) {
      setDenied((err as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const createInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNewInviteToken(null);
    try {
      const res = await apiFetch<{ inviteToken: string }>('/api/admin/invitations', {
        method: 'POST',
        body: JSON.stringify({ invitedRole: inviteRole }),
      });
      setNewInviteToken(res.inviteToken);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const changeRole = async (targetUserId: string, newRole: string) => {
    setError(null);
    try {
      await apiFetch('/api/admin/roles', {
        method: 'POST',
        body: JSON.stringify({ targetUserId, newRole }),
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (denied) {
    return (
      <div className="p-8 bg-[#FFFFFF] dark:bg-[#252525] border border-[#DC2626] rounded-lg space-y-2 max-w-xl">
        <div className="flex items-center gap-2 text-sm font-bold text-[#DC2626]">
          <Lock className="w-4 h-4" />
          Permission Denied
        </div>
        <p className="text-xs text-[#525252] dark:text-[#D4D4D4]">{denied}</p>
      </div>
    );
  }

  if (!data) {
    return <div className="h-64 bg-[#FFFFFF] dark:bg-[#252525] rounded-lg animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl uppercase flex items-center gap-2">
          <Shield className="w-6 h-6 text-[#A66BFF]" />
          Governance & Administration
        </h1>
        <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
          Role assignments (stored in user_roles) · Single-use expiring invitations · Security events
        </p>
      </div>

      {error && (
        <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] dark:bg-[#3A1616] rounded-md">{error}</div>
      )}

      {/* Invitation Generator */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold">
          <UserPlus className="w-4 h-4 text-[#A66BFF]" />
          Issue Single-Use Expiring Invitation
        </div>
        <form onSubmit={createInvite} className="flex flex-wrap items-center gap-3">
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value)}
            className="px-3 py-2 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md"
          >
            Generate Invitation Token
          </button>
        </form>
        {newInviteToken && (
          <div className="p-3 bg-[#FAFAF7] dark:bg-[#171717] border border-[#A66BFF] rounded text-xs font-mono-tabular">
            One-time invitation token (stored hashed on server): <span className="font-bold">{newInviteToken}</span>
          </div>
        )}
      </section>

      {/* Member Roles */}
      <section className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg space-y-3">
        <h2 className="text-sm font-bold">Organization Members & Verified Access Roles</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E5E5] dark:border-[#363636] text-[#737373]">
              <tr>
                <th className="py-2 pr-4">Nickname</th>
                <th className="py-2 pr-4">Member ID</th>
                <th className="py-2 pr-4">Clearance</th>
                <th className="py-2">Verified Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E5E5] dark:divide-[#363636]">
              {data.members.map((m) => (
                <tr key={m.id}>
                  <td className="py-2.5 pr-4 font-semibold">{m.nickname}</td>
                  <td className="py-2.5 pr-4 font-mono-tabular text-[#737373]">{m.member_code}</td>
                  <td className="py-2.5 pr-4 font-mono-tabular">{m.clearance}</td>
                  <td className="py-2.5">
                    <select
                      value={m.role}
                      onChange={(e) => void changeRole(m.user_id, e.target.value)}
                      className="px-2 py-1 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
