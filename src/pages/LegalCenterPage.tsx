import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { OrvixLogo } from '../components/OrvixLogo.tsx';
import { ArrowLeft, ShieldAlert, FileText, Lock, Cookie, HelpCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

type LegalSlug = 'terms' | 'privacy' | 'security' | 'cookies' | 'acceptable-use';

const LEGAL_SECTIONS: Record<
  LegalSlug,
  {
    title: string;
    updated: string;
    icon: React.ReactNode;
    intro: string;
    clauses: Array<{ heading: string; body: string }>;
  }
> = {
  terms: {
    title: 'Terms & Conditions',
    updated: 'December 2026 · Draft Template',
    icon: <FileText className="w-5 h-5 text-[#A66BFF]" />,
    intro:
      'These Terms & Conditions govern access to ORVIX — Universal Digital Handover System. By creating an account or entering an organization workspace, you agree to use ORVIX strictly for legitimate knowledge transfer and operational continuity.',
    clauses: [
      {
        heading: '1. Organizational Ownership & Scope',
        body: 'Responsibility Capsules, SOPs, Decision Timelines, and Knowledge Vault entries created within an organization tenant belong to that organization. Access is governed strictly by server-verified organization membership, assigned role, and clearance level.',
      },
      {
        heading: '2. AI-Suggested Content & Human Verification',
        body: 'NEXUS AI (powered by Google Gemini when configured) generates summaries, gap prompts, and draft capsules labeled AI_SUGGESTED. AI output can be incomplete or inaccurate and must be reviewed and verified by an authorized human before approval or operational reliance.',
      },
      {
        heading: '3. Demonstration Sandbox Boundaries',
        body: 'The "Experience the Platform" demo opens ORVIX Demo Corp using fictional synthetic records (SYNTHETIC_DEMO). Demo visitors cannot send external invitations or persist production data.',
      },
      {
        heading: '4. Warranties & Legal Review Notice',
        body: 'This document is provided as an operational draft template and does not constitute legal advice. Have qualified legal counsel review these terms prior to processing real employee or customer records.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    updated: 'December 2026 · Draft Template',
    icon: <Lock className="w-5 h-5 text-[#A66BFF]" />,
    intro:
      'ORVIX separates operational knowledge from personal identity by design. Ordinary workspace views display pseudonymous identifiers only.',
    clauses: [
      {
        heading: '1. Separation of Private & Pseudonymous Records',
        body: 'Ordinary profiles contain your chosen avatar, unique nickname, member code, and verified role. Legal names and contact emails reside in an isolated private_identities table inaccessible to general searches, exports, or managers.',
      },
      {
        heading: '2. Audited Identity Disclosure',
        body: 'Real identity fields can only be accessed through an explicit Identity Disclosure action restricted to Organization Head or Transition Admin roles with a mandatory written justification logged to the append-only audit trail.',
      },
      {
        heading: '3. Gemini AI Data Minimization',
        body: 'When NEXUS AI is active, only pseudonymous identifiers (nicknames, member codes) and clearance-authorized operational text within your organization are transmitted to Google Gemini. Private identity records and secret references are never included.',
      },
      {
        heading: '4. Consent & Retention',
        body: 'Account registration records your acceptance of these policies with a timestamp in legal_acceptances. Organizations control retention and archival of operational handover records.',
      },
    ],
  },
  security: {
    title: 'Security & Pseudonymity Disclosure',
    updated: 'December 2026 · Draft Template',
    icon: <ShieldAlert className="w-5 h-5 text-[#A66BFF]" />,
    intro:
      'ORVIX enforces authorization in server-side middleware and database queries rather than UI hiding, while remaining transparent about architectural boundaries.',
    clauses: [
      {
        heading: '1. Honest Limits of Pseudonymity',
        body: 'Pseudonymity reduces casual personal exposure in handover artifacts, reports, and AI prompts. However, pseudonymity is not complete anonymity in small teams where colleagues already know who holds a specific responsibility or shift.',
      },
      {
        heading: '2. Role & Clearance Boundaries',
        body: 'Roles live in user_roles separate from profile settings and cannot be self-assigned. Handover IDs (HDO-XXXX-XXXX) and Access Passport QR codes identify records only; every lookup re-verifies authentication, organization scope, and clearance.',
      },
      {
        heading: '3. Secrets & Credentials Prohibition',
        body: 'Never paste passwords, API keys, or private tokens into Knowledge Vault entries or Capsules. Store references to your organization secret manager (e.g., vault://...) only.',
      },
      {
        heading: '4. No Unverified Compliance Claims',
        body: 'ORVIX does not claim formal SOC 2, ISO 27001, or government security certification unless independently audited and validated for your deployment.',
      },
    ],
  },
  cookies: {
    title: 'Cookie & Local Storage Notice',
    updated: 'December 2026 · Draft Template',
    icon: <Cookie className="w-5 h-5 text-[#A66BFF]" />,
    intro:
      'ORVIX uses minimal browser storage strictly required to maintain authenticated sessions and user accessibility preferences.',
    clauses: [
      {
        heading: '1. Essential Session Cookie',
        body: 'The orvix_session cookie is an HttpOnly, Secure, SameSite=None, Partitioned cookie carrying an opaque session token verified against the server sessions table. Client scripts cannot read it.',
      },
      {
        heading: '2. Local Preferences',
        body: 'Light/Dark theme selection (orvix_theme) and your acknowledgment of this cookie notice (orvix_cookie_notice_v1) are stored in browser storage for convenience.',
      },
      {
        heading: '3. Zero Ad or Behavioral Tracking',
        body: 'ORVIX includes no third-party advertising trackers, behavioral profiling pixels, or cross-site analytics cookies.',
      },
    ],
  },
  'acceptable-use': {
    title: 'Acceptable Use & Help Center',
    updated: 'December 2026 · Draft Template',
    icon: <HelpCircle className="w-5 h-5 text-[#A66BFF]" />,
    intro:
      'Guidelines for preparing accurate Responsibility Capsules, running Survival Simulations, and using NEXUS AI safely.',
    clauses: [
      {
        heading: '1. Acceptable Operational Content',
        body: 'Use ORVIX to document procedures, escalation contacts, decision reasoning, dependencies, and verification tasks. Do not upload malware, raw secret keys, or unrelated personal files.',
      },
      {
        heading: '2. Quick Workflow Guide',
        body: '1) Create or update Responsibility Capsules with clear instructions and evidence. 2) Launch a Smart Handover (Standard, Time-Constrained, or Emergency). 3) Complete Successor Verification tasks before final sign-off. 4) Run Continuity Intelligence simulations regularly to detect single points of failure.',
      },
      {
        heading: '3. Reporting & Support',
        body: 'Inside any workspace, contact your Organization Admin or Transition Admin for clearance updates, Access Passports, or audited identity disclosure requests.',
      },
    ],
  },
};

export const LegalCenterPage: React.FC = () => {
  const { doc } = useParams<{ doc: string }>();
  const { user } = useAuth();
  const slug: LegalSlug =
    doc && doc in LEGAL_SECTIONS ? (doc as LegalSlug) : 'terms';
  const current = LEGAL_SECTIONS[slug];

  return (
    <div className="min-h-screen bg-[#FAFAF7] dark:bg-[#171717] text-[#171717] dark:text-[#FAFAF7]">
      <header className="border-b border-[#E5E5E5] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#252525]">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <Link to="/" className="whitespace-nowrap shrink-0">
            <OrvixLogo />
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#737373] dark:text-[#A3A3A3]">
            {(Object.keys(LEGAL_SECTIONS) as LegalSlug[]).map((key) => (
              <Link
                key={key}
                to={`/legal/${key}`}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  key === slug
                    ? 'text-[#171717] dark:text-[#FFF21A] font-semibold underline underline-offset-4'
                    : 'hover:text-[#171717] dark:hover:text-[#FAFAF7]'
                }`}
              >
                {LEGAL_SECTIONS[key].title.split('&')[0].trim()}
              </Link>
            ))}
          </nav>
          <Link
            to={user ? '/app' : '/gateway'}
            className="px-4 py-2 text-xs font-semibold bg-[#FFF21A] text-[#171717] rounded-md hover:opacity-90 whitespace-nowrap shrink-0"
          >
            {user ? 'Back to Workspace' : 'Enter Workspace'}
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-12">
        <div className="mb-6">
          <Link
            to={user ? '/app' : '/'}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#737373] dark:text-[#A3A3A3] hover:text-[#171717] dark:hover:text-[#FAFAF7]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {user ? 'Return to Dashboard' : 'Return to Home'}
          </Link>
        </div>

        <div className="bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg p-8">
          <div className="flex items-center gap-3 mb-2">
            {current.icon}
            <span className="font-mono-tabular text-xs text-[#737373] dark:text-[#A3A3A3]">
              {current.updated}
            </span>
          </div>
          <h1 className="font-display text-3xl uppercase tracking-tight mb-4">
            {current.title}
          </h1>
          <div className="p-4 mb-8 bg-[#FAFAF7] dark:bg-[#171717] border border-[#E5E5E5] dark:border-[#363636] rounded-md text-xs text-[#737373] dark:text-[#A3A3A3]">
            Template Notice: This page is a structured operational template and not legal advice. Qualified legal counsel must review and adapt it before processing real customer or employee data.
          </div>

          <p className="text-base leading-relaxed mb-8 text-[#171717] dark:text-[#E5E5E5]">
            {current.intro}
          </p>

          <div className="space-y-6">
            {current.clauses.map((c) => (
              <section key={c.heading} className="pt-6 border-t border-[#E5E5E5] dark:border-[#363636]">
                <h2 className="text-base font-semibold mb-2">{c.heading}</h2>
                <p className="text-sm leading-relaxed text-[#525252] dark:text-[#D4D4D4]">{c.body}</p>
              </section>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
};
