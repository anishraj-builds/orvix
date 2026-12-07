import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { OrvixLogo } from '../components/OrvixLogo.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  Building2,
  Landmark,
  GraduationCap,
  Cpu,
  HeartHandshake,
  Rocket,
  ArrowLeft,
  ArrowRight,
  Check,
  AlertTriangle,
} from 'lucide-react';

const TEMPLATES = [
  { key: 'company', name: 'Company', family: 'Corporate & Public', icon: Building2, desc: 'Department approval chains & confidential rooms' },
  { key: 'government', name: 'Government Department', family: 'Corporate & Public', icon: Landmark, desc: 'Public-sector clearance & formal audit trails' },
  { key: 'college', name: 'College', family: 'Education & Community', icon: GraduationCap, desc: 'Semester & faculty mentor handover continuity' },
  { key: 'tech_club', name: 'Technical Club', family: 'Education & Community', icon: Cpu, desc: 'Batch-to-batch leadership & hackathon bridge' },
  { key: 'ngo', name: 'NGO', family: 'Education & Community', icon: HeartHandshake, desc: 'Program stewardship & volunteer continuity' },
  { key: 'startup', name: 'Startup', family: 'Startups & Small Business', icon: Rocket, desc: 'One-click handover & AI Founder Brain' },
];

const CHANGE_REASONS = [
  { key: 'transferring', label: 'Transferring my work', preview: 'Guided capsule extraction → backup selection → Readiness Score check → recipient acceptance.' },
  { key: 'taking_over', label: 'Taking over work', preview: 'Recipient inbox → 30-day onboarding roadmap → Practical Verification Lab → sign-off.' },
  { key: 'sudden_departure', label: 'Someone left suddenly', preview: 'Manager Emergency mode → verified knowledge only → temporary owners → standard approval gate.' },
  { key: 'team_changing', label: 'Team structure changing', preview: 'Survival Simulator impact map → Minimum Viable Continuity plan → task redistribution.' },
  { key: 'preserve_knowledge', label: 'Preserve institutional knowledge', preview: 'Knowledge Vault → Organizational Black Box decisions → freshness verification cadence.' },
  { key: 'monitor_continuity', label: 'Monitor continuity health', preview: 'Continuity Intelligence → Negative Space gap radar → 7/30/90-day health checks.' },
];

export const GatewayPage: React.FC = () => {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlResetToken = searchParams.get('resetToken') || '';

  const [step, setStep] = useState<1 | 2 | 3 | 4>(urlResetToken ? 4 : 1);
  const [templateKey, setTemplateKey] = useState('company');
  const [changeReason, setChangeReason] = useState('transferring');
  const [entryMode, setEntryMode] = useState<'create_org' | 'join_invite' | 'login' | 'demo'>(
    urlResetToken ? 'login' : 'create_org'
  );

  // Auth form fields
  const [authTab, setAuthTab] = useState<'signup' | 'login' | 'recover'>(
    urlResetToken ? 'recover' : 'signup'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(urlResetToken);
  const [newPassword, setNewPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [recoveryAvailable, setRecoveryAvailable] = useState<boolean | null>(null);
  const [recoveryReason, setRecoveryReason] = useState<string>('');

  useEffect(() => {
    if (authTab !== 'recover' && !urlResetToken) return;
    apiFetch<{ available: boolean; reason: string }>('/api/auth/recovery-status')
      .then((res) => {
        setRecoveryAvailable(res.available);
        setRecoveryReason(res.reason);
      })
      .catch(() => {
        setRecoveryAvailable(false);
        setRecoveryReason('Password recovery is unavailable on this server.');
      });
  }, [authTab, urlResetToken]);

  const handleDemoSandbox = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/demo/enter', {
        method: 'POST',
        body: JSON.stringify({ previewRole: 'Organization Admin' }),
      });
      await refreshUser();
      navigate('/app');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSubmitting(true);
    try {
      if (authTab === 'recover') {
        if (resetToken.trim()) {
          const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({ token: resetToken.trim(), newPassword }),
          });
          setInfoMsg(res.message);
          setResetToken('');
          setNewPassword('');
          setAuthTab('login');
        } else {
          const res = await apiFetch<{ message: string }>('/api/auth/recover', {
            method: 'POST',
            body: JSON.stringify({ email }),
          });
          setInfoMsg(res.message);
        }
        setSubmitting(false);
        return;
      }

      if (authTab === 'login') {
        await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
      } else {
        await apiFetch('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            nickname,
            mode: entryMode === 'join_invite' ? 'join_invite' : 'create_org',
            organizationName,
            templateKey,
            inviteToken,
            acceptedLegal,
            purpose: changeReason,
          }),
        });
      }

      await refreshUser();
      navigate('/app');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedPreview = CHANGE_REASONS.find((c) => c.key === changeReason) || CHANGE_REASONS[0];

  return (
    <div className="min-h-screen bg-[#FAFAF7] dark:bg-[#171717] text-[#171717] dark:text-[#FAFAF7] flex flex-col">
      <header className="border-b border-[#E5E5E5] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#252525]">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-6">
          <Link to="/">
            <OrvixLogo />
          </Link>
          <div className="font-mono-tabular text-xs text-[#737373]">
            Responsibility Gateway · Step {step} of 4
          </div>
          <Link to="/" className="text-xs font-medium hover:underline">
            Back to Home
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10">
        {/* Progress bar */}
        <div className="grid grid-cols-4 gap-2 mb-8">
          {[1, 2, 3, 4].map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => num < step && setStep(num as 1 | 2 | 3 | 4)}
              className={`h-2 rounded-full transition-colors ${
                num <= step ? 'bg-[#A66BFF]' : 'bg-[#E5E5E5] dark:bg-[#363636]'
              }`}
              aria-label={`Gateway step ${num}`}
            />
          ))}
        </div>

        <div className="bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-6 sm:p-8">
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl uppercase">1. Select Organization Type</h1>
                <p className="text-sm text-[#737373] dark:text-[#A3A3A3] mt-1">
                  Tailors designations, workflow templates, and continuity modules without changing security controls.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {TEMPLATES.map((t) => {
                  const Icon = t.icon;
                  const active = templateKey === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setTemplateKey(t.key)}
                      className={`text-left p-4 rounded-lg border transition-colors ${
                        active
                          ? 'border-[#171717] bg-[#FFF21A] text-[#171717]'
                          : 'border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]'
                      }`}
                    >
                      <Icon className="w-5 h-5 mb-2" />
                      <div className="font-semibold text-sm">{t.name}</div>
                      <div className="text-[11px] opacity-75 mt-0.5">{t.family}</div>
                      <p className="text-xs opacity-80 mt-2">{t.desc}</p>
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md"
                >
                  Continue
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl uppercase">2. What Is Changing?</h1>
                <p className="text-sm text-[#737373] dark:text-[#A3A3A3] mt-1">
                  Selecting a focus highlights relevant workflows after sign-in. It never grants extra permissions.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {CHANGE_REASONS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setChangeReason(r.key)}
                    className={`text-left p-4 rounded-lg border transition-colors ${
                      changeReason === r.key
                        ? 'border-[#A66BFF] bg-[#EFE6FF] dark:bg-[#2D2244]'
                        : 'border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]'
                    }`}
                  >
                    <div className="font-semibold text-sm">{r.label}</div>
                  </button>
                ))}
              </div>
              <div className="p-4 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md">
                <div className="text-xs font-mono-tabular text-[#A66BFF] mb-1">Non-Confidential Workflow Preview</div>
                <p className="text-sm">{selectedPreview.preview}</p>
              </div>
              <div className="flex justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md"
                >
                  Continue
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl uppercase">3. How Do You Enter?</h1>
                <p className="text-sm text-[#737373] dark:text-[#A3A3A3] mt-1">
                  Create a new workspace, accept an invitation, sign into an existing account, or launch the demo sandbox.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('create_org');
                    setAuthTab('signup');
                    setStep(4);
                  }}
                  className="text-left p-5 rounded-lg border border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]"
                >
                  <div className="font-semibold text-sm">Create an Organization</div>
                  <p className="text-xs text-[#737373] mt-1">
                    First member becomes verified Organization Admin via server function.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('join_invite');
                    setAuthTab('signup');
                    setStep(4);
                  }}
                  className="text-left p-5 rounded-lg border border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]"
                >
                  <div className="font-semibold text-sm">Join With Invitation Token</div>
                  <p className="text-xs text-[#737373] mt-1">
                    Enter your single-use hashed invitation code to join with your assigned role.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('login');
                    setAuthTab('login');
                    setStep(4);
                  }}
                  className="text-left p-5 rounded-lg border border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]"
                >
                  <div className="font-semibold text-sm">Sign In / Access Assigned Handover</div>
                  <p className="text-xs text-[#737373] mt-1">
                    Authenticate to inspect handovers or capsules assigned to your profile.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={handleDemoSandbox}
                  disabled={submitting}
                  className="text-left p-5 rounded-lg border-2 border-[#171717] bg-[#FFF21A] text-[#171717] hover:opacity-90"
                >
                  <div className="font-bold text-sm">Explore ORVIX Demo Corp</div>
                  <p className="text-xs text-[#171717]/80 mt-1">
                    Instant sandbox with fictional demonstration data and switchable role previews.
                  </p>
                </button>
              </div>
              {error && (
                <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] rounded-md">{error}</div>
              )}
              <div className="flex justify-start">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E5E5] dark:border-[#363636] pb-4">
                <h1 className="font-display text-2xl uppercase">4. Authenticate</h1>
                <div className="flex items-center gap-1 p-1 bg-[#FAFAF7] dark:bg-[#171717] rounded-md border border-[#E5E5E5] dark:border-[#363636]">
                  {(['signup', 'login', 'recover'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setAuthTab(tab);
                        setError(null);
                        setInfoMsg(null);
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors ${
                        authTab === tab
                          ? 'bg-[#171717] text-[#FFF21A]'
                          : 'text-[#737373] hover:text-[#171717] dark:hover:text-[#FAFAF7]'
                      }`}
                    >
                      {tab === 'signup' ? 'Sign Up' : tab === 'login' ? 'Sign In' : 'Recover'}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-4">
                {authTab === 'recover' && recoveryAvailable === false && !resetToken && (
                  <div className="p-4 bg-[#FFFBEB] dark:bg-[#3A2B12] border border-[#D97706]/40 rounded-md flex items-start gap-2 text-xs text-[#D97706]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Password Recovery Unavailable</div>
                      <p className="mt-1 text-[#525252] dark:text-[#D4D4D4]">{recoveryReason}</p>
                    </div>
                  </div>
                )}

                {authTab === 'signup' && entryMode === 'create_org' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Organization Name</label>
                    <input
                      type="text"
                      required
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="e.g. Horizon Robotics Guild"
                      className="w-full px-3 py-2 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                    />
                    <p className="text-[11px] text-[#737373] mt-1">
                      Template: {TEMPLATES.find((t) => t.key === templateKey)?.name}
                    </p>
                  </div>
                )}

                {authTab === 'signup' && entryMode === 'join_invite' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Invitation Token</label>
                    <input
                      type="text"
                      required
                      value={inviteToken}
                      onChange={(e) => setInviteToken(e.target.value)}
                      placeholder="ORV-XXXXXXXXXXXX"
                      className="w-full px-3 py-2 text-sm font-mono-tabular bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                    />
                  </div>
                )}

                {authTab === 'signup' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Pseudonymous Nickname</label>
                    <input
                      type="text"
                      required
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="e.g. Nova, Atlas, Helix"
                      className="w-full px-3 py-2 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                    />
                  </div>
                )}

                {!(authTab === 'recover' && resetToken.trim().length > 0) && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Email Address</label>
                    <input
                      type="email"
                      required={authTab !== 'recover' || Boolean(recoveryAvailable)}
                      disabled={authTab === 'recover' && recoveryAvailable === false}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@organization.org"
                      className="w-full px-3 py-2 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md disabled:opacity-50"
                    />
                  </div>
                )}

                {authTab === 'recover' && (recoveryAvailable || resetToken.trim().length > 0) && (
                  <div className="space-y-3 pt-1 border-t border-[#E5E5E5] dark:border-[#363636]">
                    <div>
                      <label className="block text-xs font-semibold mb-1">
                        Single-Use Reset Token (if already delivered)
                      </label>
                      <input
                        type="text"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Paste token from recovery email"
                        className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                      />
                    </div>
                    {resetToken.trim() && (
                      <div>
                        <label className="block text-xs font-semibold mb-1">
                          New Password (minimum 8 characters)
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                        />
                      </div>
                    )}
                  </div>
                )}

                {authTab !== 'recover' && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">
                      Password {authTab === 'signup' && '(minimum 8 characters)'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                    />
                  </div>
                )}

                {authTab === 'signup' && (
                  <label className="flex items-start gap-2.5 text-xs text-[#525252] dark:text-[#D4D4D4] pt-1">
                    <input
                      type="checkbox"
                      checked={acceptedLegal}
                      onChange={(e) => setAcceptedLegal(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I accept the{' '}
                      <Link to="/legal/terms" className="underline text-[#A66BFF]">
                        Terms &amp; Conditions
                      </Link>{' '}
                      and{' '}
                      <Link to="/legal/privacy" className="underline text-[#A66BFF]">
                        Privacy Policy
                      </Link>{' '}
                      (recorded with timestamp in legal_acceptances).
                    </span>
                  </label>
                )}

                {error && (
                  <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 rounded-md">
                    {error}
                  </div>
                )}
                {infoMsg && (
                  <div className="p-3 text-xs text-[#16A34A] bg-[#F0FDF4] dark:bg-[#14331C] border border-[#16A34A]/30 rounded-md">
                    {infoMsg}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#E5E5E5] dark:border-[#363636] rounded-md"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || (authTab === 'recover' && recoveryAvailable === false && !resetToken.trim())}
                    className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold uppercase bg-[#FFF21A] text-[#171717] rounded-md hover:opacity-90 disabled:opacity-50"
                  >
                    <Check className="w-4 h-4" />
                    {submitting
                      ? 'Verifying...'
                      : authTab === 'signup'
                      ? 'Create Workspace & Continue'
                      : authTab === 'login'
                      ? 'Sign In'
                      : resetToken.trim()
                      ? 'Set New Password'
                      : 'Send Recovery Email'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
