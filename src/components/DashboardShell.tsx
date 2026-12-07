import React, { useState, useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { OrvixLogo } from './OrvixLogo.tsx';
import { AvatarSvg } from './AvatarSvg.tsx';
import { AvatarStudio } from './AvatarStudio.tsx';
import { NexusAiOrb } from './NexusAiOrb.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  Home,
  Repeat,
  BookOpen,
  CheckSquare,
  Users,
  Activity,
  Compass,
  BarChart3,
  Shield,
  Sparkles,
  Search,
  Bell,
  HelpCircle,
  Sun,
  Moon,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Lock,
} from 'lucide-react';

interface SearchResult {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  link: string;
  restricted: boolean;
  targetType: string;
}

export const DashboardShell: React.FC = () => {
  const { user, loading, refreshUser, logout, darkMode, toggleDarkMode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    Array<{ id: string; title: string; body: string; is_read: number; created_at: string }>
  >([]);
  const [accessRequestMsg, setAccessRequestMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      navigate('/gateway');
    }
  }, [loading, user, navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ notifications: typeof notifications }>('/api/home')
      .then((res) => setNotifications(res.notifications || []))
      .catch(() => undefined);
  }, [user, location.pathname]);

  useEffect(() => {
    if (!paletteOpen || !searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(searchQuery)}`)
        .then((res) => setSearchResults(res.results))
        .catch(() => setSearchResults([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [paletteOpen, searchQuery]);

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#FAFAF7] dark:bg-[#171717] flex items-center justify-center p-6">
        <div className="space-y-3 w-full max-w-md">
          <div className="h-6 bg-[#E5E5E5] dark:bg-[#252525] rounded animate-pulse w-1/2" />
          <div className="h-28 bg-[#E5E5E5] dark:bg-[#252525] rounded animate-pulse" />
        </div>
      </div>
    );
  }

  // First-time onboarding: force Avatar Studio completion before accessing workspace
  if (!user.profile.avatar_completed && !user.isDemoSandbox) {
    return (
      <div className="min-h-screen bg-[#FAFAF7] dark:bg-[#171717] p-6 sm:p-10">
        <div className="max-w-3xl mx-auto bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-6 sm:p-8">
          <div className="mb-6">
            <OrvixLogo />
            <h1 className="font-display text-2xl uppercase mt-4">Avatar Studio — Pseudonymous Setup</h1>
            <p className="text-sm text-[#737373] dark:text-[#A3A3A3] mt-1">
              Choose your expressive SVG avatar and confirm your organization-unique nickname. Your legal identity remains isolated.
            </p>
          </div>
          <AvatarStudio
            initialNickname={user.profile.nickname}
            initialDesignation={user.profile.job_designation}
            initialAvatarJson={user.profile.avatar_json}
            onSaved={() => void refreshUser()}
          />
        </div>
      </div>
    );
  }

  const isAdmin = ['Organization Head', 'Organization Admin', 'Transition Admin'].includes(user.role);

  const navItems = [
    { to: '/app', label: 'Home', icon: Home, end: true },
    { to: '/app/handovers', label: 'Handover Hub', icon: Repeat },
    { to: '/app/knowledge', label: 'Knowledge Space', icon: BookOpen },
    { to: '/app/responsibilities', label: 'My Responsibilities', icon: CheckSquare },
    { to: '/app/people', label: 'People & Teams', icon: Users },
    { to: '/app/intelligence', label: 'Continuity Intelligence', icon: Activity },
    { to: '/app/successor', label: 'Successor & Passports', icon: Compass },
    { to: '/app/ai', label: 'NEXUS AI', icon: Sparkles },
    { to: '/app/reports', label: 'Reports & Insights', icon: BarChart3 },
    ...(isAdmin ? [{ to: '/app/admin', label: 'Administration', icon: Shield }] : []),
  ];

  const handleDemoRoleSwitch = async (role: string) => {
    await apiFetch('/api/demo/switch-role', {
      method: 'POST',
      body: JSON.stringify({ previewRole: role }),
    });
    await refreshUser();
  };

  const handleRequestAccess = async (item: SearchResult) => {
    await apiFetch('/api/access-requests', {
      method: 'POST',
      body: JSON.stringify({
        targetType: item.targetType,
        targetId: item.id,
        targetLabel: item.title,
        justification: 'Requested via Universal Search lookup',
      }),
    });
    setAccessRequestMsg(`Access request queued for "${item.title}".`);
  };

  const currentBreadcrumb =
    navItems.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)))?.label ||
    'Workspace';

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="min-h-screen bg-[#FAFAF7] dark:bg-[#171717] text-[#171717] dark:text-[#FAFAF7] flex flex-col">
      {/* Permanent Demo Banner */}
      {user.organization.is_demo === 1 && (
        <div className="bg-[#FFF21A] text-[#171717] px-4 py-2 border-b border-[#171717]/15 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold">
          <span>
            Fictional demonstration data · {user.organization.name} ({user.isDemoSandbox ? 'Visitor Sandbox' : 'Demo Tenant'})
          </span>
          {user.isDemoSandbox && (
            <div className="flex items-center gap-2">
              <span className="opacity-80">Preview Role:</span>
              {(['Organization Admin', 'Manager', 'Member', 'Successor'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => void handleDemoRoleSwitch(r)}
                  className={`px-2 py-0.5 rounded border text-[11px] whitespace-nowrap ${
                    (user.demoRolePreview || user.role) === r
                      ? 'bg-[#171717] text-[#FFF21A] border-[#171717]'
                      : 'border-[#171717]/30 hover:bg-[#171717]/10'
                  }`}
                >
                  {r === 'Organization Admin' ? 'Admin' : r}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Charcoal Sidebar (Desktop) */}
        <aside
          className={`hidden md:flex flex-col bg-[#171717] text-[#FAFAF7] border-r border-[#333333] transition-all shrink-0 ${
            collapsed ? 'w-16' : 'w-64'
          }`}
        >
          <div className="p-4 flex items-center justify-between border-b border-[#2B2B2B]">
            {!collapsed && (
              <Link to="/">
                <OrvixLogo variant="light" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label="Toggle sidebar"
              className="p-1.5 rounded hover:bg-[#252525] text-[#A3A3A3] hover:text-[#FAFAF7]"
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#FFF21A] text-[#171717]'
                        : 'text-[#D4D4D4] hover:bg-[#252525] hover:text-[#FAFAF7]'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              );
            })}
          </nav>

          {!collapsed && (
            <div className="p-4 border-t border-[#2B2B2B] text-[11px] text-[#A3A3A3] space-y-1">
              <div className="font-semibold text-[#FAFAF7] truncate">{user.organization.name}</div>
              <div className="font-mono-tabular uppercase">
                {user.organization.experience_family} · {user.role}
              </div>
            </div>
          )}
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div className="w-64 bg-[#171717] text-[#FAFAF7] p-4 flex flex-col">
              <div className="flex items-center justify-between mb-6">
                <OrvixLogo variant="light" />
                <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1 flex-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2.5 rounded-md text-xs font-semibold ${
                          isActive ? 'bg-[#FFF21A] text-[#171717]' : 'text-[#D4D4D4]'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
            </div>
            <div className="flex-1 bg-black/50" onClick={() => setMobileOpen(false)} />
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar Contract: Breadcrumb + Search + Account Menu */}
          <header className="h-14 px-4 sm:px-6 bg-[#FFFFFF] dark:bg-[#252525] border-b border-[#E5E5E5] dark:border-[#363636] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="md:hidden p-1.5 rounded border border-[#E5E5E5] dark:border-[#363636]"
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="text-xs sm:text-sm font-semibold truncate">
                <span className="text-[#737373] dark:text-[#A3A3A3]">{user.organization.name}</span>
                <span className="mx-2 text-[#737373]">/</span>
                <span>{currentBreadcrumb}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md text-[#737373] hover:border-[#A66BFF] whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Universal Search</span>
                <kbd className="hidden lg:inline font-mono-tabular text-[10px] px-1 border border-[#E5E5E5] dark:border-[#363636] rounded">
                  Ctrl+K
                </kbd>
              </button>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((v) => !v);
                    setHelpOpen(false);
                  }}
                  aria-label="Notifications"
                  className="p-2 rounded-md border border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF] relative"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 text-[10px] font-bold bg-[#FFF21A] text-[#171717] rounded-full flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg shadow-xl p-3 z-50 space-y-2">
                    <div className="text-xs font-semibold pb-2 border-b border-[#E5E5E5] dark:border-[#363636]">
                      Notifications
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-xs text-[#737373] py-2">No pending alerts.</p>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className="p-2 rounded bg-[#FAFAF7] dark:bg-[#171717] text-xs space-y-1">
                          <div className="font-semibold">{n.title}</div>
                          <div className="text-[#737373]">{n.body}</div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Help & Legal Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setHelpOpen((v) => !v);
                    setNotifOpen(false);
                  }}
                  aria-label="Help and Legal Center"
                  className="p-2 rounded-md border border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]"
                >
                  <HelpCircle className="w-4 h-4" />
                </button>
                {helpOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg shadow-xl p-2 z-50 text-xs space-y-1">
                    <div className="px-2 py-1 font-semibold text-[#737373]">Help & Legal Center</div>
                    <Link to="/legal/acceptable-use" className="block px-2 py-1.5 rounded hover:bg-[#FAFAF7] dark:hover:bg-[#171717]">
                      Acceptable Use & Guide
                    </Link>
                    <Link to="/legal/terms" className="block px-2 py-1.5 rounded hover:bg-[#FAFAF7] dark:hover:bg-[#171717]">
                      Terms & Conditions
                    </Link>
                    <Link to="/legal/privacy" className="block px-2 py-1.5 rounded hover:bg-[#FAFAF7] dark:hover:bg-[#171717]">
                      Privacy Policy
                    </Link>
                    <Link to="/legal/security" className="block px-2 py-1.5 rounded hover:bg-[#FAFAF7] dark:hover:bg-[#171717]">
                      Security & Pseudonymity
                    </Link>
                    <Link to="/legal/cookies" className="block px-2 py-1.5 rounded hover:bg-[#FAFAF7] dark:hover:bg-[#171717]">
                      Cookie Notice
                    </Link>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleDarkMode}
                aria-label="Toggle dark mode"
                className="p-2 rounded-md border border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setAvatarModalOpen(true)}
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-md border border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]"
                title="Edit pseudonymous avatar"
              >
                <AvatarSvg config={user.profile.avatar_json} size={26} />
                <span className="hidden sm:inline text-xs font-semibold">{user.profile.nickname}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
                aria-label="Sign out"
                className="p-2 rounded-md border border-[#E5E5E5] dark:border-[#363636] hover:border-[#DC2626] text-[#737373] hover:text-[#DC2626]"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Main Workspace Content */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            <Outlet />
          </main>
        </div>
      </div>

      {/* Command Palette / Universal Search Modal */}
      {paletteOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-20 px-4">
          <div className="w-full max-w-xl bg-[#FFFFFF] dark:bg-[#252525] border border-[#171717] dark:border-[#A66BFF] rounded-lg shadow-2xl overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[#E5E5E5] dark:border-[#363636]">
              <Search className="w-4 h-4 text-[#737373]" />
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search HDO-XXXX-XXXX, nickname, responsibility, or knowledge asset..."
                className="flex-1 bg-transparent text-sm outline-none"
              />
              <button type="button" onClick={() => setPaletteOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {accessRequestMsg && (
              <div className="px-4 py-2 text-xs bg-[#EFE6FF] dark:bg-[#2D2244] text-[#171717] dark:text-[#FAFAF7]">
                {accessRequestMsg}
              </div>
            )}

            <div className="max-h-80 overflow-y-auto divide-y divide-[#E5E5E5] dark:divide-[#363636]">
              {!searchQuery.trim() ? (
                <div className="p-4 text-xs text-[#737373]">
                  Type to search across authorized organization records. Items above your clearance show a Request Access action.
                </div>
              ) : searchResults.length === 0 ? (
                <div className="p-4 text-xs text-[#737373]">No matching authorized records found.</div>
              ) : (
                searchResults.map((item) => (
                  <div key={`${item.kind}-${item.id}`} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold flex items-center gap-1.5">
                        {item.restricted && <Lock className="w-3.5 h-3.5 text-[#D97706]" />}
                        {item.title}
                      </div>
                      <div className="text-[#737373] mt-0.5">
                        {item.kind} · {item.subtitle}
                      </div>
                    </div>
                    {item.restricted ? (
                      <button
                        type="button"
                        onClick={() => void handleRequestAccess(item)}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-[#FFF21A] text-[#171717] rounded shrink-0"
                      >
                        Request Access
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setPaletteOpen(false);
                          navigate(item.link);
                        }}
                        className="px-2.5 py-1 text-[11px] font-semibold border border-[#E5E5E5] dark:border-[#363636] rounded hover:border-[#A66BFF] shrink-0"
                      >
                        Open
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Avatar Studio Edit Modal */}
      {avatarModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-xl uppercase">Avatar Studio</h2>
              <button type="button" onClick={() => setAvatarModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <AvatarStudio
              initialNickname={user.profile.nickname}
              initialDesignation={user.profile.job_designation}
              initialAvatarJson={user.profile.avatar_json}
              initialSkills={JSON.parse(user.profile.skills_json || '[]')}
              onSaved={() => {
                setAvatarModalOpen(false);
                void refreshUser();
              }}
              onCancel={() => setAvatarModalOpen(false)}
            />
          </div>
        </div>
      )}

      <NexusAiOrb onOpenFullWorkspace={() => navigate('/app/ai')} />
    </div>
  );
};
