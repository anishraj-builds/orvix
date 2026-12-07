import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { OrvixLogo } from '../components/OrvixLogo.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  ArrowRight,
  Building2,
  GraduationCap,
  Rocket,
  ShieldCheck,
  Sparkles,
  GitBranch,
  ChevronDown,
  ChevronUp,
  Sun,
  Moon,
} from 'lucide-react';

const NINE_QUESTIONS = [
  'What knowledge could be lost when a person leaves or becomes unavailable?',
  'Which responsibilities are affected?',
  'Which dependencies could fail?',
  'What information is missing?',
  'What is the minimum a successor needs to know?',
  'Is the successor authorized to access it?',
  'Can the successor actually perform the work?',
  'Can the organization keep functioning?',
  'Does a completed handover stay valid when things change?',
];

const JOURNEY_STEPS = [
  {
    stage: '01. Prepare',
    title: 'Capture Responsibility Capsules',
    detail:
      'Auto-gather authorized tasks, dependencies, contacts, and decision reasoning into transferable Responsibility Capsules.',
  },
  {
    stage: '02. Review',
    title: 'Detect Negative Space Gaps',
    detail:
      'Deterministic checks flag missing backups, outdated runbooks, and unverified evidence before transfer begins.',
  },
  {
    stage: '03. Share',
    title: 'Issue Non-Sequential Handover ID',
    detail:
      'Generate an HDO-XXXX-XXXX identifier and QR link that require authentication and clearance on every lookup.',
  },
  {
    stage: '04. Accept',
    title: 'Successor Onboarding & Passports',
    detail:
      'Successors follow a 30-day roadmap with time-boxed, revocable Access Passports instead of permanent privilege sprawl.',
  },
  {
    stage: '05. Verify',
    title: 'Practical & Reverse Verification',
    detail:
      'Successors prove capability through scenario checks and Reverse Handover explanations before sign-off.',
  },
];

const FAQS = [
  {
    q: 'Does possessing a Handover ID or QR code grant access?',
    a: 'No. Handover IDs (HDO-XXXX-XXXX) identify records only. Every lookup re-checks authentication, organization scope, and clearance boundaries.',
  },
  {
    q: 'Are real employee names and emails exposed in handover exports?',
    a: 'Ordinary views, reports, PDF certificates, and Gemini prompts use pseudonymous nicknames and member codes only. Real identity records live separately behind audited disclosure controls.',
  },
  {
    q: 'Does NEXUS AI ever fabricate Readiness Scores or approval decisions?',
    a: 'No. Readiness Scores, Negative Space gaps, and Survival Simulations are computed deterministically from stored database records. Gemini assists with grounded summaries and requires human approval before modifying data.',
  },
  {
    q: 'What happens in Experience the Platform demo mode?',
    a: 'It opens a temporary sandbox inside ORVIX Demo Corp using clearly labeled fictional data. You can preview Admin, Manager, Member, and Successor views without creating an account.',
  },
];

export const LandingPage: React.FC = () => {
  const { user, refreshUser, darkMode, toggleDarkMode } = useAuth();
  const navigate = useNavigate();
  const [activeJourney, setActiveJourney] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [enteringDemo, setEnteringDemo] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const handleExperienceDemo = async () => {
    setEnteringDemo(true);
    setDemoError(null);
    try {
      await apiFetch('/api/demo/enter', {
        method: 'POST',
        body: JSON.stringify({ previewRole: 'Organization Admin' }),
      });
      await refreshUser();
      navigate('/app');
    } catch (err) {
      setDemoError((err as Error).message);
    } finally {
      setEnteringDemo(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAF7] dark:bg-[#171717] text-[#171717] dark:text-[#FAFAF7]">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-40 bg-[#FFF21A] border-b border-[#171717]/15">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <Link to="/" className="whitespace-nowrap shrink-0">
            <OrvixLogo variant="onYellow" />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-[#171717]">
            <a href="#problem" className="hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Problem
            </a>
            <a href="#journey" className="hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Journey
            </a>
            <a href="#experiences" className="hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Experiences
            </a>
            <a href="#security" className="hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Security
            </a>
            <a href="#faq" className="hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle theme"
              className="p-2 rounded-md border border-[#171717]/20 text-[#171717] hover:bg-[#171717]/10"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link
              to={user ? '/app' : '/gateway'}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wide bg-[#171717] text-[#FFF21A] rounded-md hover:opacity-90 whitespace-nowrap shrink-0"
            >
              {user ? 'Open Dashboard' : 'Enter Workspace'}
            </Link>
          </div>
        </div>
      </header>

      {/* Full-Width Lemon Yellow Hero */}
      <section className="bg-[#FFF21A] text-[#171717] border-b border-[#171717]/15">
        <div className="max-w-7xl mx-auto px-6 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#171717]/75">
              Universal Digital Handover System · Powered by NEXUS AI
            </p>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl uppercase leading-[0.95] text-balance">
              KNOWLEDGE NEVER LEAVES.
              <span className="block mt-2">RESPONSIBILITIES CONTINUE.</span>
            </h1>
            <p className="text-base sm:text-lg max-w-xl font-medium text-[#171717]/85 leading-relaxed">
              People remain private. Knowledge remains alive. Responsibilities continue. Transfer operational context across leave, turnover, and leadership changes without exposing personal identities.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                to={user ? '/app' : '/gateway'}
                className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-bold uppercase tracking-wide bg-[#171717] text-[#FFF21A] rounded-md hover:opacity-90 whitespace-nowrap shrink-0"
              >
                Enter Your Workspace
                <ArrowRight className="w-4 h-4" />
              </Link>
              <button
                type="button"
                onClick={handleExperienceDemo}
                disabled={enteringDemo}
                className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-bold uppercase tracking-wide border-2 border-[#171717] text-[#171717] rounded-md hover:bg-[#171717] hover:text-[#FFF21A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {enteringDemo ? 'Launching Sandbox...' : 'Experience the Platform'}
              </button>
            </div>
            {demoError && (
              <p className="text-xs font-semibold text-[#DC2626]">{demoError}</p>
            )}
          </div>

          {/* Original Electric Lavender 3D-Style Interconnected Capsule Visual */}
          <div className="lg:col-span-5">
            <div className="relative bg-[#171717] rounded-2xl p-6 border-2 border-[#171717] shadow-[10px_10px_0px_0px_#A66BFF]">
              <svg
                viewBox="0 0 420 320"
                className="w-full h-auto"
                role="img"
                aria-label="Interconnected lavender continuity capsules transferring operational knowledge between pseudonymous members"
              >
                <defs>
                  <linearGradient id="lavGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#C49BFF" />
                    <stop offset="50%" stopColor="#A66BFF" />
                    <stop offset="100%" stopColor="#5B21B6" />
                  </linearGradient>
                  <linearGradient id="lavDark" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#A66BFF" />
                    <stop offset="100%" stopColor="#4C1D95" />
                  </linearGradient>
                </defs>

                {/* Subtle grid lines */}
                <line x1="40" y1="80" x2="380" y2="80" stroke="#333333" strokeDasharray="4 4" />
                <line x1="40" y1="160" x2="380" y2="160" stroke="#333333" strokeDasharray="4 4" />
                <line x1="40" y1="240" x2="380" y2="240" stroke="#333333" strokeDasharray="4 4" />

                {/* Connecting knowledge streams */}
                <path
                  d="M110 92 C190 92, 200 164, 285 164"
                  stroke="#FFF21A"
                  strokeWidth="3"
                  fill="none"
                  strokeDasharray="6 4"
                />
                <path
                  d="M115 224 C195 224, 210 164, 285 164"
                  stroke="#A66BFF"
                  strokeWidth="3"
                  fill="none"
                />
                <circle cx="200" cy="128" r="5" fill="#FFF21A" />
                <circle cx="204" cy="196" r="5" fill="#C49BFF" />

                {/* Top-left 3D Capsule: Outgoing Custodian */}
                <g className="animate-orvix-float">
                  <rect x="36" y="54" width="144" height="72" rx="36" fill="url(#lavGrad)" />
                  <ellipse cx="108" cy="68" rx="48" ry="8" fill="#E9D5FF" fillOpacity="0.35" />
                  <circle cx="72" cy="90" r="16" fill="#171717" />
                  <circle cx="72" cy="90" r="6" fill="#FFF21A" />
                  <text x="98" y="86" fill="#171717" fontSize="12" fontWeight="700">ECHO</text>
                  <text x="98" y="102" fill="#171717" fontSize="9" fontFamily="monospace">CUSTODIAN</text>
                </g>

                {/* Bottom-left 3D Capsule: Knowledge Vault */}
                <g>
                  <rect x="44" y="188" width="148" height="68" rx="34" fill="url(#lavDark)" />
                  <circle cx="78" cy="222" r="14" fill="#FFF21A" />
                  <rect x="73" y="217" width="10" height="10" rx="2" fill="#171717" />
                  <text x="102" y="218" fill="#FAFAF7" fontSize="11" fontWeight="700">CAPSULE</text>
                  <text x="102" y="233" fill="#E9D5FF" fontSize="9" fontFamily="monospace">VERIFIED SOP</text>
                </g>

                {/* Right 3D Capsule: Verified Successor */}
                <g>
                  <rect x="244" y="124" width="146" height="82" rx="41" fill="url(#lavGrad)" stroke="#FFF21A" strokeWidth="2.5" />
                  <ellipse cx="317" cy="140" rx="46" ry="9" fill="#F3E8FF" fillOpacity="0.4" />
                  <circle cx="282" cy="165" r="17" fill="#171717" />
                  <circle cx="282" cy="165" r="7" fill="#A66BFF" />
                  <text x="308" y="160" fill="#171717" fontSize="12" fontWeight="700">PIXEL</text>
                  <text x="308" y="176" fill="#171717" fontSize="9" fontFamily="monospace">SUCCESSOR</text>
                </g>
              </svg>
              <div className="mt-4 pt-3 border-t border-[#333333] flex items-center justify-between text-xs text-[#E5E5E5] font-mono-tabular">
                <span>HDO-4A7K-9W2M · READY</span>
                <span className="text-[#FFF21A]">ZERO PII EXPOSED</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: The Knowledge-Loss Problem */}
      <section id="problem" className="max-w-7xl mx-auto px-6 py-20 border-b border-[#E5E5E5] dark:border-[#363636]">
        <div className="max-w-3xl mb-12">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#A66BFF] mb-2">
            01. The Continuity Problem
          </p>
          <h2 className="font-display text-3xl sm:text-4xl uppercase tracking-tight mb-4">
            Nine Questions Every Team Fails When Someone Leaves
          </h2>
          <p className="text-base text-[#525252] dark:text-[#A3A3A3]">
            ORVIX is not a task manager, file dump, or HR portal. It is built to answer the nine operational continuity questions before a transition breaks production or club momentum.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {NINE_QUESTIONS.map((q, idx) => (
            <div
              key={q}
              className="p-6 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg"
            >
              <span className="font-mono-tabular text-xs font-semibold text-[#A66BFF]">
                0{idx + 1}
              </span>
              <p className="mt-2 text-sm font-semibold leading-snug">{q}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 2: Animated Handover Journey */}
      <section id="journey" className="max-w-7xl mx-auto px-6 py-20 border-b border-[#E5E5E5] dark:border-[#363636]">
        <div className="mb-10">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#A66BFF] mb-2">
            02. The Handover Journey
          </p>
          <h2 className="font-display text-3xl sm:text-4xl uppercase tracking-tight">
            Prepare → Review → Share → Accept → Verify
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 flex flex-col gap-2">
            {JOURNEY_STEPS.map((step, idx) => (
              <button
                key={step.stage}
                type="button"
                onClick={() => setActiveJourney(idx)}
                className={`text-left p-4 rounded-lg border transition-colors ${
                  activeJourney === idx
                    ? 'bg-[#171717] text-[#FFF21A] border-[#171717]'
                    : 'bg-[#FFFFFF] dark:bg-[#252525] border-[#E5E5E5] dark:border-[#363636] hover:border-[#A66BFF]'
                }`}
              >
                <div className="font-mono-tabular text-xs opacity-80">{step.stage}</div>
                <div className="font-semibold text-sm mt-0.5">{step.title}</div>
              </button>
            ))}
          </div>

          <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-8">
            <div className="font-mono-tabular text-xs text-[#A66BFF] mb-2">
              {JOURNEY_STEPS[activeJourney].stage}
            </div>
            <h3 className="font-display text-2xl uppercase mb-3">
              {JOURNEY_STEPS[activeJourney].title}
            </h3>
            <p className="text-base text-[#525252] dark:text-[#D4D4D4] leading-relaxed mb-6">
              {JOURNEY_STEPS[activeJourney].detail}
            </p>
            <div className="pt-4 border-t border-[#E5E5E5] dark:border-[#363636] flex items-center justify-between text-xs text-[#737373] dark:text-[#A3A3A3]">
              <span>Supports temporary leave & permanent transitions</span>
              <span className="font-mono-tabular">Audit-logged at every step</span>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3 & 4: How ORVIX Works & Three Organization Experiences */}
      <section id="experiences" className="max-w-7xl mx-auto px-6 py-20 border-b border-[#E5E5E5] dark:border-[#363636]">
        <div className="mb-12">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#A66BFF] mb-2">
            03. One Platform, Three Experience Families
          </p>
          <h2 className="font-display text-3xl sm:text-4xl uppercase tracking-tight">
            Six Selectable Templates, One Shared Engine
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-7 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg flex flex-col justify-between">
            <div>
              <Building2 className="w-6 h-6 text-[#A66BFF] mb-4" />
              <div className="text-xs font-mono-tabular text-[#737373] mb-1">
                Company · Government Department
              </div>
              <h3 className="text-xl font-bold mb-3">Corporate & Public</h3>
              <p className="text-sm text-[#525252] dark:text-[#D4D4D4] leading-relaxed mb-4">
                Hierarchical approval workflows, confidential handover rooms, access transfer checklists, and formal escalation paths.
              </p>
            </div>
            <div className="pt-4 border-t border-[#E5E5E5] dark:border-[#363636] text-xs font-semibold">
              Signature: Hierarchical Approval Workflow
            </div>
          </div>

          <div className="p-7 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg flex flex-col justify-between">
            <div>
              <GraduationCap className="w-6 h-6 text-[#A66BFF] mb-4" />
              <div className="text-xs font-mono-tabular text-[#737373] mb-1">
                College · Technical Club · NGO
              </div>
              <h3 className="text-xl font-bold mb-3">Education & Community</h3>
              <p className="text-sm text-[#525252] dark:text-[#D4D4D4] leading-relaxed mb-4">
                Batch-to-batch leadership transfer, faculty/mentor oversight, hackathon runbooks, event replay, and legacy timelines.
              </p>
            </div>
            <div className="pt-4 border-t border-[#E5E5E5] dark:border-[#363636] text-xs font-semibold">
              Signature: Club Legacy & Knowledge Bridge
            </div>
          </div>

          <div className="p-7 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg flex flex-col justify-between">
            <div>
              <Rocket className="w-6 h-6 text-[#A66BFF] mb-4" />
              <div className="text-xs font-mono-tabular text-[#737373] mb-1">
                Startup · Lean Ops
              </div>
              <h3 className="text-xl font-bold mb-3">Startups & Small Business</h3>
              <p className="text-sm text-[#525252] dark:text-[#D4D4D4] leading-relaxed mb-4">
                One-click handover, multi-role tracking, customer continuity notes, quick backup assignment, and founder exit planning.
              </p>
            </div>
            <div className="pt-4 border-t border-[#E5E5E5] dark:border-[#363636] text-xs font-semibold">
              Signature: AI Founder Brain
            </div>
          </div>
        </div>
      </section>

      {/* Section 5, 6, 7: Smart Handover, NEXUS AI & Knowledge Constellation */}
      <section className="max-w-7xl mx-auto px-6 py-20 border-b border-[#E5E5E5] dark:border-[#363636]">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="p-8 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A66BFF] mb-2">
              <GitBranch className="w-4 h-4" />
              Smart Handover & Continuity Intelligence
            </div>
            <h3 className="font-display text-2xl uppercase mb-3">
              Deterministic Readiness & Survival Simulation
            </h3>
            <p className="text-sm text-[#525252] dark:text-[#D4D4D4] leading-relaxed mb-4">
              Run Standard, Time-Constrained (knapsack-prioritized), or Emergency handovers. ORVIX computes Readiness Scores (0–100) from real stored records, blocks approval on critical dependency failures, and simulates absence impact across your dependency graph.
            </p>
            <ul className="space-y-2 text-xs text-[#525252] dark:text-[#A3A3A3]">
              <li>· Non-sequential HDO-XXXX-XXXX identifiers + authenticated QR codes</li>
              <li>· Negative Space Engine detects 12 categories of missing operational proof</li>
              <li>· Regression testing automatically reopens verifications when procedures change</li>
            </ul>
          </div>

          <div className="p-8 bg-[#171717] text-[#FAFAF7] border border-[#363636] rounded-lg">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A66BFF] mb-2">
              <Sparkles className="w-4 h-4" />
              NEXUS AI (Google Gemini)
            </div>
            <h3 className="font-display text-2xl uppercase mb-3">
              Permission-Aware Intelligence With Human Gates
            </h3>
            <p className="text-sm text-[#D4D4D4] leading-relaxed mb-4">
              NEXUS AI summarizes Responsibility Capsules, drafts transition scripts, and explains gaps strictly from your clearance-filtered workspace data. Sensitive mutations always pause for human approval, and unconfigured environments state so honestly.
            </p>
            <ul className="space-y-2 text-xs text-[#A3A3A3]">
              <li>· Receives pseudonymous identifiers only — never legal names or secrets</li>
              <li>· AI-generated items start Unverified until confirmed by an owner</li>
              <li>· Server-side Gemini proxy with typed, organization-scoped tool schemas</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Section 8: Privacy & Security Overview */}
      <section id="security" className="max-w-7xl mx-auto px-6 py-20 border-b border-[#E5E5E5] dark:border-[#363636]">
        <div className="flex flex-col md:flex-row gap-8 items-start justify-between">
          <div className="max-w-xl">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-[#A66BFF] mb-2">
              <ShieldCheck className="w-4 h-4" />
              Privacy & Security Architecture
            </div>
            <h2 className="font-display text-3xl uppercase tracking-tight mb-4">
              People Remain Private. Access Stays Scoped.
            </h2>
            <p className="text-sm text-[#525252] dark:text-[#D4D4D4] leading-relaxed">
              Roles live outside user profiles and cannot be self-assigned. Every API query enforces organization isolation, time-boxed Access Passports expire cleanly, and every sensitive read or disclosure writes to an append-only audit log.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full md:w-auto">
            <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
              <div className="font-semibold text-sm mb-1">Pseudonymous Views</div>
              <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                Ordinary views show avatars, nicknames, and member codes — never emails or legal names.
              </p>
            </div>
            <div className="p-5 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg">
              <div className="font-semibold text-sm mb-1">Revocable Passports</div>
              <p className="text-xs text-[#737373] dark:text-[#A3A3A3]">
                Temporary access expires automatically or revokes immediately server-side.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 9: FAQ */}
      <section id="faq" className="max-w-4xl mx-auto px-6 py-20">
        <h2 className="font-display text-3xl uppercase tracking-tight mb-8 text-center">
          Frequently Asked Questions
        </h2>
        <div className="space-y-3">
          {FAQS.map((item, idx) => (
            <div
              key={item.q}
              className="bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg"
            >
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full px-6 py-4 flex items-center justify-between text-left font-semibold text-sm"
              >
                <span>{item.q}</span>
                {openFaq === idx ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
              </button>
              {openFaq === idx && (
                <div className="px-6 pb-5 text-sm text-[#525252] dark:text-[#D4D4D4] leading-relaxed">
                  {item.a}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="bg-[#FFF21A] text-[#171717] py-16 px-6 text-center border-t border-[#171717]/15">
        <div className="max-w-3xl mx-auto space-y-5">
          <h2 className="font-display text-3xl sm:text-4xl uppercase">
            Keep Critical Work Running Without Exposing People.
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              to="/gateway"
              className="px-6 py-3 text-sm font-bold uppercase bg-[#171717] text-[#FFF21A] rounded-md hover:opacity-90"
            >
              Enter Your Workspace
            </Link>
            <button
              type="button"
              onClick={handleExperienceDemo}
              className="px-6 py-3 text-sm font-bold uppercase border-2 border-[#171717] text-[#171717] rounded-md hover:bg-[#171717] hover:text-[#FFF21A]"
            >
              Experience the Platform
            </button>
          </div>
        </div>
      </section>

      {/* Quiet Charcoal Footer with Essential Legal Pages */}
      <footer className="bg-[#171717] text-[#FAFAF7] py-12 px-6">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
          <div className="space-y-2">
            <OrvixLogo variant="light" />
            <p className="text-xs text-[#A3A3A3]">
              ORVIX — Universal Digital Handover System. Knowledge never leaves. Responsibilities continue.
            </p>
          </div>

          <nav aria-label="Legal and compliance links" className="flex flex-wrap items-center gap-5 text-xs text-[#A3A3A3]">
            <Link to="/legal/terms" className="hover:text-[#FFF21A]">
              Terms & Conditions
            </Link>
            <Link to="/legal/privacy" className="hover:text-[#FFF21A]">
              Privacy Policy
            </Link>
            <Link to="/legal/security" className="hover:text-[#FFF21A]">
              Security & Pseudonymity
            </Link>
            <Link to="/legal/cookies" className="hover:text-[#FFF21A]">
              Cookie Notice
            </Link>
            <Link to="/legal/acceptable-use" className="hover:text-[#FFF21A]">
              Acceptable Use & Help
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
};
