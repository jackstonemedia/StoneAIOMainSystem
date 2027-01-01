import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { appAuthUrl } from '../lib/appHost';
import {
  ArrowRight, ArrowLeft, ChevronDown, Play, Check, Inbox, BellRing,
  CalendarClock, FileText, Receipt, Workflow, Sparkles, Megaphone, Wallet,
  LayoutGrid, ShieldCheck, Menu,
} from '../components/shared/icons';
import { SUPPORT_URL } from '../lib/community';

/**
 * Stone AIO website — one-to-one layout/color/type recreation of the
 * reference structure Jack chose (2026-12-23), with every child/playground
 * visual swapped for original AI-agent astronauts (SVG, drawn in code).
 * No copied text, assets, logo, or photos. Stone copy is honest: no fake
 * stats, reviews, logos, testimonials, or SMS claims.
 * Measured reference: cream #FBFAF9/#FCF9F2, ink #1C1917, muted #79716B,
 * blue #066DFE, orange #FFA211, coral #FC5F35, green #1EBD66,
 * H1 68/68 ls-4, H2 60/66 ls-3.6, buttons radius10 blue gradient.
 */

const INK = '#1c1917';
const MUTED = '#79716b';
const BLUE = '#066dfe';
const CREAM = '#fcf9f2';
const PAPER = '#fbfaf9';
const LINE = '#e9e4db';

const btnBlue =
  'inline-flex items-center justify-center gap-2 text-white font-medium rounded-[10px] shadow-[0_2px_10px_rgba(6,109,254,.35),inset_0_1px_0_rgba(255,255,255,.35)] hover:-translate-y-0.5 hover:shadow-[0_6px_18px_rgba(6,109,254,.4)] transition-all';
const btnStyle = { background: 'linear-gradient(180deg,#2b83ff 0%,#066dfe 55%,#0560e0 100%)' } as const;
const h2cls = 'font-bold text-[38px] leading-[1.08] tracking-[-0.055em] md:text-[60px] md:leading-[66px] md:tracking-[-3.6px]';
const wrap = 'mx-auto w-full max-w-[1216px] px-5 md:px-8';

/* ---------- Little human astronaut AI agent (original SVG) ---------- */
function Astronaut({ suit = BLUE, skin = '#f2c49b', hair = '#3a2a20', pose = 'wave', className = '' }: {
  suit?: string; skin?: string; hair?: string; pose?: 'wave' | 'tablet' | 'point' | 'float'; className?: string;
}) {
  const armR = pose === 'wave' ? 'rotate(-128 148 118)' : pose === 'point' ? 'rotate(-72 148 118)' : 'rotate(-38 148 118)';
  const armL = pose === 'tablet' ? 'rotate(42 52 118)' : pose === 'float' ? 'rotate(24 52 118)' : 'rotate(14 52 118)';
  return (
    <svg viewBox="0 0 200 244" className={className} role="img" aria-label="Stone AIO astronaut AI agent">
      {/* backpack */}
      <rect x="34" y="92" width="132" height="92" rx="26" fill={suit} opacity="0.18" />
      <rect x="40" y="98" width="120" height="80" rx="22" fill="#fff" stroke={LINE} strokeWidth="2" />
      <circle cx="58" cy="116" r="6" fill={suit} /><circle cx="142" cy="116" r="6" fill="#ffa211" />
      {/* legs */}
      <path d="M78 176 q-6 34 -12 48" stroke="#ddd6ca" strokeWidth="27" strokeLinecap="round" fill="none" />
      <path d="M122 176 q8 32 16 46" stroke="#ddd6ca" strokeWidth="27" strokeLinecap="round" fill="none" />
      <path d="M78 176 q-6 34 -12 48" stroke="#fff" strokeWidth="21" strokeLinecap="round" fill="none" />
      <path d="M122 176 q8 32 16 46" stroke="#fff" strokeWidth="21" strokeLinecap="round" fill="none" />
      <ellipse cx="62" cy="230" rx="17" ry="9" fill={suit} />
      <ellipse cx="142" cy="228" rx="17" ry="9" fill={suit} />
      {/* arms */}
      <g transform={armL}><path d="M56 116 q-26 22 -30 52" stroke="#ddd6ca" strokeWidth="25" strokeLinecap="round" fill="none" /><path d="M56 116 q-26 22 -30 52" stroke="#fff" strokeWidth="19" strokeLinecap="round" fill="none" /><circle cx="25" cy="172" r="11" fill={suit} /></g>
      <g transform={armR}><path d="M144 116 q26 22 30 52" stroke="#ddd6ca" strokeWidth="25" strokeLinecap="round" fill="none" /><path d="M144 116 q26 22 30 52" stroke="#fff" strokeWidth="19" strokeLinecap="round" fill="none" /><circle cx="175" cy="172" r="11" fill={suit} /></g>
      {/* torso suit */}
      <path d="M58 104 q42 -18 84 0 l6 66 q-48 16 -96 0 z" fill="#fff" stroke={LINE} strokeWidth="2" />
      <path d="M58 104 q42 -18 84 0 l2 20 q-44 -14 -88 0 z" fill={suit} />
      <rect x="82" y="134" width="36" height="28" rx="7" fill={PAPER} stroke={LINE} strokeWidth="2" />
      <circle cx="92" cy="144" r="4" fill="#1ebd66" /><circle cx="104" cy="144" r="4" fill="#ffa211" /><circle cx="92" cy="155" r="4" fill={BLUE} />
      <rect x="100" y="152" width="12" height="5" rx="2.5" fill={MUTED} opacity=".5" />
      {/* helmet */}
      <circle cx="100" cy="58" r="52" fill="#eaf4ff" opacity=".75" />
      <circle cx="100" cy="62" r="38" fill={skin} />
      <path d="M62 58 q4 -34 38 -34 q34 0 38 34 q-10 -18 -38 -18 q-28 0 -38 18z" fill={hair} />
      <circle cx="86" cy="64" r="4.5" fill={INK} /><circle cx="114" cy="64" r="4.5" fill={INK} />
      <path d="M88 80 q12 10 24 0" stroke={INK} strokeWidth="3.5" strokeLinecap="round" fill="none" />
      <circle cx="74" cy="76" r="6" fill="#fc5f35" opacity=".35" /><circle cx="126" cy="76" r="6" fill="#fc5f35" opacity=".35" />
      <circle cx="100" cy="58" r="52" fill="none" stroke="#fff" strokeWidth="7" />
      <circle cx="100" cy="58" r="52" fill="none" stroke={LINE} strokeWidth="2" />
      <path d="M66 30 q14 -14 34 -15" stroke="#fff" strokeWidth="7" strokeLinecap="round" fill="none" opacity=".9" />
      <line x1="100" y1="6" x2="100" y2="-2" stroke={suit} strokeWidth="4" strokeLinecap="round" />
      <circle cx="100" cy="4" r="6" fill="#ffa211" />
      {pose === 'tablet' && (
        <g transform="rotate(-8 100 168)"><rect x="66" y="142" width="68" height="50" rx="8" fill={INK} /><rect x="72" y="148" width="56" height="38" rx="5" fill="#edf6ff" /><rect x="78" y="155" width="34" height="6" rx="3" fill={BLUE} /><rect x="78" y="166" width="44" height="5" rx="2.5" fill={MUTED} opacity=".55" /><rect x="78" y="175" width="26" height="5" rx="2.5" fill="#1ebd66" /></g>
      )}
    </svg>
  );
}

const TABS = [
  { id: 'inbox', label: 'Inbox', icon: Inbox, title: 'Today — replies waiting on you', rows: [['New lead · quote request', 'Draft ready', BLUE], ['Estimate sent Tuesday', 'Follow-up due', '#fc5f35'], ['Appointment tomorrow 9:00', 'Reminder queued', '#8e40cc'], ['Invoice paid by card', 'Your Stripe', '#1ebd66']] },
  { id: 'followup', label: 'Follow-up', icon: BellRing, title: 'Follow-up recipes running', rows: [['New-lead follow-up', 'Active', '#1ebd66'], ['Quote reminder · step 2', 'Tomorrow', BLUE], ['No-show recovery', 'Draft first', '#ffa211'], ['Reactivation', 'Review', '#8e40cc']] },
  { id: 'booking', label: 'Booking', icon: CalendarClock, title: 'Calendar — real openings only', rows: [['Thu 9:00 · estimate visit', 'Booked', BLUE], ['Thu 11:30 · open', 'Offered', '#1ebd66'], ['Fri 8:00 · job start', 'Crew assigned', '#fc5f35'], ['Reminder email', 'Your Gmail', '#8e40cc']] },
  { id: 'estimates', label: 'Estimates', icon: FileText, title: 'Estimates clients approve online', rows: [['Kitchen remodel estimate', 'Approved', '#1ebd66'], ['Approval created the job', 'Automatic', BLUE], ['Deck repair estimate', 'Viewed', '#ffa211'], ['Follow-up prepared', 'Approve', '#fc5f35']] },
  { id: 'invoices', label: 'Invoices', icon: Receipt, title: 'Invoices paid to your bank', rows: [['Invoice #1042', 'Paid', '#1ebd66'], ['Card payment', 'Your Stripe', BLUE], ['Receipt sent', 'Automatic', '#8e40cc'], ['Overdue invoice', 'Nudge drafted', '#fc5f35']] },
  { id: 'automations', label: 'Automations', icon: Workflow, title: 'Automations that report back', rows: [['Lead captured → draft reply', 'Running', '#1ebd66'], ['Quote quiet 3 days → nudge', 'Running', BLUE], ['Job done → review request', 'Draft first', '#ffa211'], ['Failure alerts', 'Never silent', '#fc5f35']] },
  { id: 'ai', label: 'AI', icon: Sparkles, title: 'AI Agent — Approve mode', rows: [['“Drafted the reply. Send it?”', 'Waiting', '#8e40cc'], ['Sends & money', 'Ask first', BLUE], ['Autonomy mode', 'You grant it', '#1ebd66'], ['Read-only mode', 'Always available', '#ffa211']] },
] as const;

const KNOW = [
  { label: 'Capture', icon: Megaphone, suit: '#fc5f35', head: 'Every lead, one inbox', body: 'Website form, booking, QR, import, or Gmail reply — a contact with a timeline and a next step.', pose: 'wave' as const },
  { label: 'Respond', icon: Inbox, suit: BLUE, head: 'Replies drafted in your voice', body: 'Your inbox astronaut prepares the answer with real openings. You approve before anything sends.', pose: 'tablet' as const },
  { label: 'Book & sell', icon: CalendarClock, suit: '#8e40cc', head: 'Quote to paid, one record', body: 'Appointments, deals, estimates, jobs, and invoices that agree with each other.', pose: 'point' as const },
  { label: 'Follow up', icon: BellRing, suit: '#ffa211', head: 'Follow-up on schedule', body: 'Recipes chase quiet quotes and stale leads through your Gmail — failures alert you.', pose: 'float' as const },
  { label: 'Get paid', icon: Wallet, suit: '#1ebd66', head: 'Money to your Stripe', body: 'Customer invoices pay into your own account, with receipts handled for you.', pose: 'tablet' as const },
  { label: 'AI Agent', icon: Sparkles, suit: '#0f7cdb', head: 'One agent running the crew', body: 'Approve, Autonomy, or Read-only. You choose how much rope it gets.', pose: 'wave' as const },
];

const PLANS = [
  { name: 'Free', price: '$0', period: 'forever', desc: 'Explore the platform.', features: ['CRM & contacts', 'AI Agent included', 'Starter AI allowance', 'Community support'] },
  { name: 'Basic', price: '$19', period: '/month', desc: 'Solo service businesses getting organized.', features: ['Everything in Free', 'Everyday AI allowance', 'Calendar & booking'] },
  { name: 'Plus', price: '$49', period: '/month', desc: 'Growing businesses that live on follow-up.', features: ['Everything in Basic', 'Email marketing + automations', 'Higher AI allowance'] },
  { name: 'Complete', price: '$99', period: '/month', desc: 'Businesses running on Stone AIO.', features: ['Everything in Plus', 'Highest AI allowance', 'Team workspaces', 'AI included — no add-on fee'] },
];

const FAQ = [
  { q: 'Who is Stone AIO for?', a: 'Service-based businesses — home services, local services, agencies, appointment businesses — that win work by responding fast and following up until the job is booked and paid.' },
  { q: 'How does the free beta work?', a: 'Beta businesses get a special access link: 30 days of Complete-level access, no card required, extendable for active testers. You join the Discord community, use Stone on real work, and tell us what to fix. After 30 days you choose a paid plan or drop to Free — your data stays.' },
  { q: 'Does it send text messages?', a: 'Not at launch. Stone AIO is email-first: customer email sends and replies through your own Gmail, so customers see your address.' },
  { q: 'What does the AI Agent actually do?', a: 'It reads your workspace, drafts replies and follow-ups, prepares updates, and asks for your approval before anything risky is sent, changed, or deleted.' },
  { q: 'What if it is not for me?', a: 'Cancel anytime. Your first paid charge is fully refundable within 14 days. Free beta access costs nothing.' },
  { q: 'How do I get support?', a: 'The Discord community is the front door: questions, bugs, and feedback go straight to the team building Stone.' },
];

function Kicker({ icon: Icon, color, children }: { icon: typeof Megaphone; color: string; children: string }) {
  return (
    <p className="flex items-center justify-center gap-2 text-[17px] font-medium" style={{ color }}>
      <Icon className="w-5 h-5" /> {children}
    </p>
  );
}

function NoteCard({ quote, who, pin }: { quote: string; who: string; pin: string }) {
  return (
    <div className="relative mt-10 max-w-[340px] -rotate-2 rounded-md bg-[#fffbee] px-6 py-6 shadow-[0_10px_30px_rgba(28,25,23,.12)]">
      <span className="absolute -top-2.5 left-1/2 h-5 w-5 -translate-x-1/2 rounded-full shadow" style={{ background: pin }} aria-hidden />
      <p className="text-[19px] italic leading-snug" style={{ color: INK }}>“{quote}”</p>
      <p className="mt-4 text-[15px] font-medium" style={{ color: INK }}>{who}</p>
      <p className="text-[15px]" style={{ color: MUTED }}>Your astronaut crew, on the record</p>
    </div>
  );
}

function BentoCard({ title, body, children, className = '' }: { title: string; body: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl p-8 md:p-10 transition-transform hover:-translate-y-1 ${className}`} style={{ background: PAPER }}>
      <h3 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]" style={{ color: INK }}>{title}</h3>
      <p className="mt-3 max-w-md text-[17px] leading-relaxed" style={{ color: MUTED }}>{body}</p>
      {children}
    </div>
  );
}

export default function Landing() {
  const { hash } = useLocation();
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS[0]);
  const [know, setKnow] = useState(KNOW[1]);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { if (hash) document.querySelector(hash)?.scrollIntoView(); }, [hash]);

  return (
    <div className="min-h-screen overflow-x-clip font-sans" style={{ background: '#fff', color: INK }}>
      <style>{`@keyframes floaty{0%,100%{transform:translateY(0) rotate(var(--r,0deg))}50%{transform:translateY(-12px) rotate(var(--r,0deg))}} .floaty{animation:floaty 5s ease-in-out infinite} @media (prefers-reduced-motion:reduce){.floaty{animation:none}}`}</style>

      {/* blue banner */}
      <a href="#beta" className="relative flex items-center justify-center gap-2 px-4 py-2.5 text-center text-[14px] font-semibold text-white md:text-[15px]" style={{ background: BLUE }}>
        Founding beta is open — 30 days of Complete, free, no card <ArrowRight className="h-4 w-4 shrink-0" />
      </a>

      {/* nav */}
      <div className="sticky top-0 z-50" style={{ background: CREAM }}>
        <nav className={`${wrap} flex h-[72px] items-center justify-between`} style={{ borderBottom: `1px solid ${LINE}` }}>
          <a href="/" className="flex items-center gap-2">
            <Astronaut suit={BLUE} pose="wave" className="h-10 w-8" />
            <span className="text-[22px] font-bold tracking-[-0.04em]" style={{ color: '#10243e' }}>stone aio</span>
          </a>
          <div className="hidden items-center gap-7 text-[16px] lg:flex" style={{ color: '#57534e' }}>
            {[['Platform', '#features'], ['Switch to Stone', '#beta'], ['Built for', '#built'], ['Pricing', '#pricing'], ['Resources', '#faq']].map(([l, href]) => (
              <a key={l} href={href} className="flex items-center gap-1 hover:text-black">{l}<ChevronDown className="h-4 w-4 opacity-60" /></a>
            ))}
          </div>
          <div className="flex items-center gap-4">
            <a href={appAuthUrl('/signup')} className={`${btnBlue} px-5 py-2.5 text-[16px]`} style={btnStyle}>Start free</a>
            <a href={appAuthUrl('/login')} className="hidden text-[16px] font-medium sm:block" style={{ color: BLUE }}>Log in</a>
            <button type="button" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)} className="lg:hidden"><Menu className="h-6 w-6" style={{ color: INK }} /></button>
          </div>
        </nav>
      </div>

      {menuOpen && (
        <nav aria-label="Mobile" className="lg:hidden" style={{ background: CREAM }}>
          <div className={`${wrap} flex flex-col gap-1 pb-5`}>
            {[['Platform', '#features'], ['Switch to Stone', '#beta'], ['Built for', '#built'], ['Pricing', '#pricing'], ['Resources', '#faq']].map(([l, href]) => (
              <a key={l} href={href} onClick={() => setMenuOpen(false)} className="py-2 text-[16px] font-medium" style={{ color: INK }}>{l}</a>
            ))}
          </div>
        </nav>
      )}

      {/* hero */}
      <header className="relative" style={{ background: CREAM }}>
        <Astronaut suit="#fc5f35" skin="#8a5a3b" hair="#171210" pose="wave" className="floaty absolute left-[2%] top-[210px] hidden w-[150px] xl:block" />
        <Astronaut suit="#1ebd66" skin="#f2c49b" hair="#6b4423" pose="tablet" className="floaty absolute right-[2%] top-[150px] hidden w-[150px] xl:block" />
        <Astronaut suit="#8e40cc" skin="#c98a5e" hair="#241a12" pose="float" className="floaty absolute left-[7%] top-[430px] hidden w-[110px] xl:block" />
        <div className={`${wrap} pb-16 pt-12 text-center md:pt-16`}>
          <div className="inline-flex items-center gap-3 rounded-full border bg-white/60 py-1.5 pl-2 pr-5" style={{ borderColor: LINE }}>
            <span className="flex -space-x-2">
              {[BLUE, '#fc5f35', '#ffa211', '#1ebd66'].map((c) => (
                <span key={c} className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border-2 border-white" style={{ background: '#edf6ff' }}>
                  <Astronaut suit={c} pose="wave" className="mt-2 h-9 w-8" />
                </span>
              ))}
            </span>
            <span className="text-[15px]" style={{ color: '#57534e' }}>Built for service-based businesses</span>
          </div>
          <h1 className="mx-auto mt-8 max-w-[900px] text-[42px] font-bold leading-[1.02] tracking-[-0.055em] md:text-[68px] md:leading-[68px] md:tracking-[-4px]" style={{ color: INK }}>
            Capture leads. Respond fast. Never let work slip.
          </h1>
          <p className="mx-auto mt-6 max-w-[760px] text-[17px] leading-relaxed md:text-[18px]" style={{ color: '#44403c' }}>
            Stone AIO is the all-in-one operating system for service businesses —
            CRM, inbox, booking, estimates, invoicing, and a crew of AI astronaut
            agents that prepare every next step and ask before anything risky.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a href={appAuthUrl('/signup')} className={`${btnBlue} h-12 px-7 text-[16px]`} style={btnStyle}>Start free</a>
            <a href="#beta" className="inline-flex h-12 items-center rounded-[10px] border bg-white px-7 text-[16px] font-medium transition-all hover:-translate-y-0.5" style={{ borderColor: LINE, color: INK }}>Join the free beta</a>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 text-[15px]" style={{ color: INK }}>
            <span><strong>AI included on every plan</strong> · 14-day refund on your first paid charge</span>
          </div>

          {/* tab pill bar */}
          <div className="mt-14 flex items-center justify-center gap-3">
            <button aria-label="Previous" onClick={() => setTab(TABS[(TABS.indexOf(tab) + TABS.length - 1) % TABS.length])} className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full border bg-white md:flex" style={{ borderColor: LINE, color: MUTED }}><ArrowLeft className="h-5 w-5" /></button>
            <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full border bg-white/70 p-1.5" style={{ borderColor: LINE }} role="tablist" aria-label="Platform areas">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab.id === t.id} onClick={() => setTab(t)}
                  className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-[16px] font-medium transition-all ${tab.id === t.id ? 'bg-white shadow-[0_2px_10px_rgba(28,25,23,.14)]' : ''}`}
                  style={{ color: tab.id === t.id ? BLUE : MUTED }}>
                  <t.icon className="h-5 w-5" /> {t.label}
                </button>
              ))}
            </div>
            <button aria-label="Next" onClick={() => setTab(TABS[(TABS.indexOf(tab) + 1) % TABS.length])} className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full border bg-white md:flex" style={{ borderColor: LINE, color: INK }}><ArrowRight className="h-5 w-5" /></button>
          </div>

          {/* product shot */}
          <div className="relative mx-auto mt-8 max-w-[1080px] overflow-hidden rounded-[20px] border bg-white text-left shadow-[0_24px_70px_rgba(28,25,23,.14)]" style={{ borderColor: LINE }}>
            <div className="flex items-center gap-2 border-b px-5 py-3.5" style={{ borderColor: LINE, background: PAPER }}>
              <span className="h-3 w-3 rounded-full bg-[#fc5f35]" /><span className="h-3 w-3 rounded-full bg-[#ffa211]" /><span className="h-3 w-3 rounded-full bg-[#1ebd66]" />
              <span className="ml-3 text-[14px] font-medium" style={{ color: MUTED }}>{tab.title}</span>
              <span className="ml-auto text-[11px] font-semibold uppercase tracking-widest" style={{ color: MUTED }}>Illustration</span>
            </div>
            <div className="grid md:grid-cols-5">
              <div className="space-y-3 p-5 md:col-span-3 md:p-7">
                {tab.rows.map(([a, b, c]) => (
                  <div key={a} className="flex items-center justify-between gap-4 rounded-2xl border px-5 py-4" style={{ borderColor: LINE, background: PAPER }}>
                    <span className="flex items-center gap-3 text-[16px] font-medium"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c }} />{a}</span>
                    <span className="shrink-0 rounded-full px-3 py-1 text-[13px] font-semibold" style={{ background: `${c}1f`, color: c }}>{b}</span>
                  </div>
                ))}
              </div>
              <div className="relative flex flex-col items-center justify-center p-6 md:col-span-2" style={{ background: '#fff8ec' }}>
                <Astronaut suit={BLUE} pose="tablet" className="floaty w-[150px]" />
                <p className="mt-2 max-w-[260px] text-center text-[15px] leading-relaxed" style={{ color: '#44403c' }}>
                  “Drafted it, checked the calendar, queued the reminder. Nothing sent — your call.”
                </p>
                <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[14px] font-semibold shadow" style={{ color: INK }}>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full" style={{ background: '#cee7fe' }}><Play className="h-3.5 w-3.5" fill={BLUE} color={BLUE} /></span>
                  See the crew work <span className="font-normal" style={{ color: MUTED }}>in the beta</span>
                </span>
              </div>
            </div>
          </div>

          <p className="mx-auto mt-14 max-w-[420px] text-[17px] leading-relaxed" style={{ color: MUTED }}>
            Built for the trades and local services that run on <span className="font-semibold" style={{ color: BLUE }}>follow-up</span>
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-10 gap-y-4 text-[19px] font-bold tracking-[-0.02em]" style={{ color: '#a8a29e' }}>
            {['HVAC', 'Plumbing', 'Electrical', 'Cleaning', 'Landscaping', 'Roofing', 'Remodeling'].map((t) => <span key={t}>{t}</span>)}
          </div>
        </div>
      </header>

      {/* get to know */}
      <section id="features" className="py-24 md:py-32">
        <div className={wrap}>
          <div className="grid gap-10 md:grid-cols-2">
            <h2 className={h2cls}>Get to know<br />Stone AIO</h2>
            <div className="md:pt-4">
              <p className="max-w-[520px] text-[18px] leading-relaxed" style={{ color: MUTED }}>
                Replace multiple broken tools with Stone — the platform designed to
                make owners, crews, and customers happier, with AI astronauts
                working every workflow.
              </p>
              <a href="#pricing" className="mt-4 inline-flex items-center gap-2 text-[16px] font-medium" style={{ color: BLUE }}>Platform overview <ArrowRight className="h-4 w-4" /></a>
            </div>
          </div>
          <div className="mt-16 grid gap-12 lg:grid-cols-5">
            <div className="lg:col-span-2">
              {KNOW.map((k) => (
                <button key={k.label} onClick={() => setKnow(k)} className="flex w-full items-center justify-between border-b py-5 text-left" style={{ borderColor: LINE }}>
                  <span className="flex items-center gap-3 text-[19px] font-medium" style={{ color: know.label === k.label ? INK : '#44403c' }}>
                    <k.icon className="h-5 w-5" style={{ color: know.label === k.label ? k.suit : MUTED }} /> {k.label}
                  </span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full border" style={{ borderColor: LINE, background: know.label === k.label ? k.suit : '#fff', color: know.label === k.label ? '#fff' : MUTED }}>
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </button>
              ))}
            </div>
            <div className="relative overflow-hidden rounded-2xl p-8 md:p-12 lg:col-span-3" style={{ background: '#fff8ec' }}>
              <div className="grid items-center gap-8 md:grid-cols-2">
                <div>
                  <h3 className="text-[30px] font-bold leading-tight tracking-[-0.03em]">{know.head}</h3>
                  <p className="mt-4 text-[17px] leading-relaxed" style={{ color: MUTED }}>{know.body}</p>
                  <p className="mt-5 flex items-center gap-2 text-[15px] font-semibold" style={{ color: know.suit }}>
                    <ShieldCheck className="h-4 w-4" /> Asks before anything risky
                  </p>
                </div>
                <Astronaut key={know.label} suit={know.suit} pose={know.pose} className="floaty mx-auto w-[210px]" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* split statement */}
      <section className="py-10 md:py-16">
        <div className={`${wrap} grid items-center gap-14 md:grid-cols-2`}>
          <div className="relative mx-auto w-full max-w-[460px]">
            <div className="rounded-[28px] border-[10px] p-8" style={{ borderColor: '#f59e0b', background: '#fff8ec' }}>
              <Astronaut suit="#fc5f35" skin="#8a5a3b" hair="#171210" pose="wave" className="floaty mx-auto w-[240px]" />
            </div>
            <p className="mt-5 flex items-center justify-center gap-2 text-[16px] font-semibold" style={{ color: '#9a3412' }}>
              <Play className="h-4 w-4" fill="#9a3412" /> Meet the crew in the beta
            </p>
          </div>
          <div>
            <h2 className={h2cls}>Hear what your<br />helpers are doing</h2>
            <p className="mt-7 max-w-[560px] text-[26px] font-semibold leading-snug tracking-[-0.02em] md:text-[30px]" style={{ color: '#44403c' }}>
              “New lead drafted, quote followed up, invoice paid to your Stripe.
              Nothing sent without your word — that’s the whole job.”
            </p>
            <p className="mt-7 text-[15px] font-medium">Your AI Agent</p>
            <p className="text-[15px]" style={{ color: MUTED }}>Approve mode, reporting for duty</p>
          </div>
        </div>
      </section>

      {/* capture bento */}
      <section className="py-24 md:py-32">
        <div className={wrap}>
          <Kicker icon={Megaphone} color="#fc5f35">Capture</Kicker>
          <h2 className={`${h2cls} mx-auto mt-5 max-w-[820px] text-center`}>Make your follow-up as good as the big brands</h2>
          <p className="mx-auto mt-5 max-w-[560px] text-center text-[18px] leading-relaxed" style={{ color: MUTED }}>
            Easy capture on your own website and booking link. More leads answered, more jobs booked.
          </p>
          <div className="mt-16 grid gap-5 lg:grid-cols-3">
            <BentoCard className="lg:col-span-2" title="Don’t let another lead slip through the cracks"
              body="Capture every inquiry, track every interaction, and scale from one truck to a full crew — with a draft reply ready before the lead goes cold.">
              <NoteCard quote="I no longer worry about not getting back to interested customers in time" who="The follow-up astronaut" pin="#fc5f35" />
            </BentoCard>
            <BentoCard title="Lead Capture Kit" body="Form, widget, webhook, QR code, and import — on your surfaces, never a Stone-branded funnel.">
              <Astronaut suit="#fc5f35" pose="point" className="floaty mx-auto mt-8 w-[150px]" />
            </BentoCard>
          </div>
        </div>
      </section>

      {/* finances bento */}
      <section className="py-10 md:py-16">
        <div className={wrap}>
          <Kicker icon={Wallet} color="#1ebd66">Finances</Kicker>
          <h2 className={`${h2cls} mx-auto mt-5 max-w-[820px] text-center`}>Your business’s entire financial picture</h2>
          <p className="mx-auto mt-5 max-w-[560px] text-center text-[18px] leading-relaxed" style={{ color: MUTED }}>
            Say goodbye to a scattered stack of tools and consolidate quotes, jobs, and invoices into one place.
          </p>
          <div className="mt-16 grid gap-5 lg:grid-cols-3">
            <BentoCard className="lg:col-span-2" title="Payment collection on autopilot"
              body="Invoices go out through your Gmail, clients pay by card into your own Stripe account, and receipts handle themselves.">
              <NoteCard quote="Quotes approved, jobs created, invoices paid — I just approve" who="The invoice astronaut" pin="#1ebd66" />
            </BentoCard>
            <div className="rounded-2xl p-8 md:p-10" style={{ background: PAPER }}>
              <h3 className="text-[30px] font-bold leading-tight tracking-[-0.03em]">“I cut the scattered stack down to just 1”</h3>
              <p className="mt-4 text-[17px] leading-relaxed" style={{ color: MUTED }}>CRM, inbox, calendar, estimates, invoicing, automations, and AI — one platform, one price, AI included.</p>
              <a href="#pricing" className="mt-5 inline-flex items-center gap-2 text-[16px] font-medium" style={{ color: '#1ebd66' }}>See pricing <ArrowRight className="h-4 w-4" /></a>
            </div>
          </div>
          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <BentoCard title="Estimates that close themselves" body="Clients approve on a public link; approval creates the job and queues the next step." />
            <BentoCard title="Honest delivery states" body="Sent, viewed, approved, overdue, paid — never a silent drop or a fake green check." />
            <BentoCard title="Fast, accurate invoicing" body="Send the invoice, watch for payment, receipt the client when the card clears." />
          </div>
        </div>
      </section>

      {/* operations bento */}
      <section className="py-24 md:py-32">
        <div className={wrap}>
          <Kicker icon={LayoutGrid} color="#8e40cc">Operations</Kicker>
          <h2 className={`${h2cls} mx-auto mt-5 max-w-[820px] text-center`}>Run your business with ease</h2>
          <p className="mx-auto mt-5 max-w-[560px] text-center text-[18px] leading-relaxed" style={{ color: MUTED }}>
            The entire toolkit, purpose-built to make owners and customers happier.
          </p>
          <div className="mt-16 grid gap-5 md:grid-cols-3">
            <BentoCard title="Calendar & booking" body="Real openings, no double-booking, reminders through your Gmail.">
              <Astronaut suit="#8e40cc" pose="tablet" className="floaty mx-auto mt-8 w-[130px]" />
            </BentoCard>
            <BentoCard title="Automations & recipes" body="New-lead follow-up, quote reminders, no-show recovery, reactivation — preview before anything sends.">
              <Astronaut suit="#ffa211" pose="float" className="floaty mx-auto mt-8 w-[130px]" />
            </BentoCard>
            <BentoCard title="Reporting" body="Pipeline, revenue, and follow-up truth from real records — not vanity numbers.">
              <Astronaut suit={BLUE} pose="point" className="floaty mx-auto mt-8 w-[130px]" />
            </BentoCard>
          </div>
          <BentoCard className="mt-5" title="One timeline per customer"
            body="Contacts, companies, deals, conversations, appointments, and every astronaut action on a single record. When a helper acts, you see exactly what it saw and did." />
        </div>
      </section>

      {/* AI crew */}
      <section className="py-10 md:py-16">
        <div className={wrap}>
          <div className="overflow-hidden rounded-[24px] px-6 py-16 text-center md:px-16" style={{ background: '#edf6ff' }}>
            <Kicker icon={Sparkles} color={BLUE}>Introducing your crew</Kicker>
            <h2 className={`${h2cls} mx-auto mt-5 max-w-[860px]`}>Meet the AI astronauts built for service businesses</h2>
            <p className="mx-auto mt-5 max-w-[680px] text-[18px] leading-relaxed" style={{ color: MUTED }}>
              They draft replies, chase quotes, book jobs, and send invoices —
              the capacity of another hire, with approvals that keep you in charge.
            </p>
            <div className="mt-12 flex flex-wrap items-end justify-center gap-2 md:gap-6">
              {([['#fc5f35', 'wave', '#8a5a3b'], [BLUE, 'tablet', '#f2c49b'], ['#1ebd66', 'point', '#c98a5e'], ['#8e40cc', 'float', '#f2c49b'], ['#ffa211', 'wave', '#8a5a3b']] as const).map(([suit, pose, skin], i) => (
                <Astronaut key={suit} suit={suit} pose={pose} skin={skin} className={`floaty ${i === 2 ? 'w-[190px]' : 'w-[140px]'} hidden sm:block`} />
              ))}
              <Astronaut suit={BLUE} pose="tablet" className="floaty w-[170px] sm:hidden" />
            </div>
            <div className="mx-auto mt-10 max-w-[620px] rounded-2xl bg-white p-6 text-left shadow-[0_16px_44px_rgba(6,109,254,.14)]">
              <p className="text-[16px] leading-relaxed" style={{ color: '#44403c' }}>
                <strong style={{ color: INK }}>AI Agent:</strong> “Drafted a reply to the new lead with your
                Thursday openings and the estimate link. Nothing sent yet — approve, edit, or skip?”
              </p>
              <div className="mt-4 flex gap-2">
                <span className={`${btnBlue} px-4 py-2 text-[14px]`} style={btnStyle}>Approve &amp; send</span>
                <span className="inline-flex items-center rounded-[10px] border px-4 py-2 text-[14px] font-medium" style={{ borderColor: LINE, color: MUTED }}>Edit first</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* built for sizes */}
      <section id="built" className="py-24 md:py-32">
        <div className={wrap}>
          <div className="grid gap-10 md:grid-cols-2">
            <h2 className={h2cls}>Built for service<br />businesses of all sizes</h2>
            <div className="md:pt-4">
              <p className="max-w-[520px] text-[18px] leading-relaxed" style={{ color: MUTED }}>
                Stone simplifies operations for solo owners, growing crews, and
                multi-location teams alike.
              </p>
              <a href="#pricing" className="mt-4 inline-flex items-center gap-2 text-[16px] font-medium" style={{ color: BLUE }}>Platform overview <ArrowRight className="h-4 w-4" /></a>
            </div>
          </div>
          <div className="mt-16 grid gap-5 md:grid-cols-3">
            {([['Solo owners', BLUE, 'wave'], ['Growing crews', '#fc5f35', 'tablet'], ['Multi-location', '#1ebd66', 'point']] as const).map(([label, suit, pose]) => (
              <div key={label} className="group overflow-hidden rounded-2xl transition-transform hover:-translate-y-1" style={{ background: PAPER }}>
                <div className="flex h-[240px] items-end justify-center pt-8" style={{ background: suit === BLUE ? '#edf6ff' : suit === '#fc5f35' ? '#fff1ec' : '#eafaf1' }}>
                  <Astronaut suit={suit} pose={pose} className="floaty w-[150px]" />
                </div>
                <div className="flex items-center justify-between p-7">
                  <h3 className="text-[30px] font-bold tracking-[-0.03em]">{label}</h3>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full border" style={{ borderColor: LINE, color: MUTED }}><ArrowRight className="h-4 w-4" /></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 30 days */}
      <section id="beta" className="py-10 md:py-16">
        <div className={wrap}>
          <p className="text-center text-[17px] font-medium" style={{ color: MUTED }}>New software shouldn’t take a year to implement</p>
          <h2 className={`${h2cls} mx-auto mt-4 max-w-[900px] text-center`}>Here’s what you can get done with Stone in just 30 days</h2>
          <div className="mt-16 overflow-hidden rounded-[20px] border bg-white shadow-[0_18px_50px_rgba(28,25,23,.08)]" style={{ borderColor: LINE }}>
            <div className="grid gap-8 p-8 md:grid-cols-3 md:p-10">
              {[
                ['Today', 'Get started', ['Import contacts or capture your first lead', 'Connect Gmail — or skip it, your call', 'Switch on one follow-up recipe'], true],
                ['Day 5', 'Get comfortable', ['New leads answered with approved drafts', 'Estimates approved, jobs created', 'Invoices paid to your Stripe'], false],
                ['Day 30', 'Your call, your data', ['Active testers get extensions', 'Pick a plan or drop to Free', 'Your data stays if you drop to Free'], false],
              ].map(([when, title, items, active]) => (
                <div key={when as string} className="rounded-2xl p-6" style={{ background: active ? '#edf6ff' : 'transparent' }}>
                  <p className="text-[14px] font-semibold" style={{ color: MUTED }}>{when as string}</p>
                  <h3 className="mt-1 text-[19px] font-semibold">{title as string}</h3>
                  <ul className="mt-4 space-y-2.5 text-[16px] leading-relaxed" style={{ color: '#44403c' }}>
                    {(items as string[]).map((i) => <li key={i} className="flex gap-2.5"><span style={{ color: BLUE }}>•</span>{i}</li>)}
                  </ul>
                </div>
              ))}
            </div>
            <div className="relative mx-8 mb-8 overflow-hidden rounded-2xl md:mx-10 md:mb-10" style={{ background: 'linear-gradient(180deg,#f5faff,#edf6ff)' }}>
              <svg viewBox="0 0 1100 260" className="block h-[220px] w-full" preserveAspectRatio="none" aria-hidden>
                {Array.from({ length: 12 }).map((_, i) => <line key={i} x1={i * 100} y1="0" x2={i * 100} y2="260" stroke="#dbeafe" strokeWidth="1" />)}
                <path d="M0 225 C 300 205, 700 120, 1100 18 L1100 260 L0 260 Z" fill="rgba(6,109,254,.22)" />
                <path d="M0 225 C 300 205, 700 120, 1100 18" fill="none" stroke={BLUE} strokeWidth="4" />
                <circle cx="70" cy="218" r="8" fill="#fff" stroke={BLUE} strokeWidth="4" />
              </svg>
              <span className="absolute bottom-5 left-6 rounded-full px-5 py-2.5 text-[15px] font-semibold text-white shadow" style={{ background: BLUE }}>
                Day one. Already running.
              </span>
              <Astronaut suit={BLUE} pose="float" className="floaty absolute right-8 top-4 hidden w-[92px] md:block" />
            </div>
          </div>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a href={appAuthUrl('/signup')} className={`${btnBlue} h-12 px-7 text-[16px]`} style={btnStyle}>Create your account</a>
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center rounded-[10px] border bg-white px-7 text-[16px] font-medium hover:-translate-y-0.5 transition-all" style={{ borderColor: LINE }}>Join the Discord community</a>
          </div>
        </div>
      </section>

      {/* pricing */}
      <section id="pricing" className="py-24 md:py-32">
        <div className={wrap}>
          <Kicker icon={Wallet} color={BLUE}>Pricing</Kicker>
          <h2 className={`${h2cls} mt-5 text-center`}>One price. AI included.</h2>
          <p className="mx-auto mt-5 max-w-[620px] text-center text-[18px] leading-relaxed" style={{ color: MUTED }}>
            No per-seat surprises, no AI add-on stacked on top. Complete is $99/month
            total with the AI Agent and crew included. First paid charge refundable within 14 days.
          </p>
          <div className="mt-16 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => (
              <div key={plan.name} className="flex flex-col rounded-2xl border p-8 transition-transform hover:-translate-y-1"
                style={{ background: PAPER, borderColor: plan.name === 'Complete' ? BLUE : 'transparent', boxShadow: plan.name === 'Complete' ? '0 18px 44px rgba(6,109,254,.16)' : 'none' }}>
                {plan.name === 'Complete' && <p className="mb-3 inline-flex self-start rounded-full px-3 py-1 text-[12px] font-bold uppercase tracking-widest text-white" style={{ background: BLUE }}>Most complete</p>}
                <h3 className="text-[20px] font-semibold">{plan.name}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed" style={{ color: MUTED }}>{plan.desc}</p>
                <p className="mt-6"><span className="text-[42px] font-bold tracking-[-0.04em] tabular-nums">{plan.price}</span><span className="text-[15px]" style={{ color: MUTED }}> {plan.period}</span></p>
                <ul className="mt-6 flex-1 space-y-2.5 text-[15px]" style={{ color: '#44403c' }}>
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full" style={{ background: BLUE }}><Check className="h-3 w-3 text-white" strokeWidth={3.5} /></span>{f}
                    </li>
                  ))}
                </ul>
                <a href={appAuthUrl('/signup')} className={`${btnBlue} mt-8 px-4 py-3 text-[15px]`} style={btnStyle}>Start free</a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* support */}
      <section className="py-10 md:py-16">
        <div className={`${wrap} grid items-center gap-14 md:grid-cols-2`}>
          <div className="relative mx-auto w-full max-w-[480px] rounded-[28px] p-10" style={{ background: '#fff8ec' }}>
            <div className="flex items-end justify-center gap-3">
              <Astronaut suit="#ffa211" pose="wave" skin="#8a5a3b" className="floaty w-[140px]" />
              <Astronaut suit={BLUE} pose="tablet" className="floaty w-[170px]" />
            </div>
          </div>
          <div>
            <h2 className={h2cls}>Real support from people who care</h2>
            <p className="mt-5 text-[18px]" style={{ color: MUTED }}>The Discord community is the front door — straight to the team building Stone.</p>
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-2 text-[16px] font-medium" style={{ color: BLUE }}>Join the community <ArrowRight className="h-4 w-4" /></a>
            <div className="mt-9 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {['Guided beta setup', 'Feedback rewarded in public', 'Honest, open roadmap', '14-day first-charge refund'].map((i) => (
                <p key={i} className="flex items-center gap-2.5 text-[16px] font-medium">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full" style={{ background: BLUE }}><Check className="h-3 w-3 text-white" strokeWidth={3.5} /></span>{i}
                </p>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* faq */}
      <section id="faq" className="py-24 md:py-32">
        <div className="mx-auto w-full max-w-[820px] px-5">
          <h2 className={`${h2cls} text-center`}>Straight answers</h2>
          <div className="mt-12 space-y-3">
            {FAQ.map((f) => (
              <details key={f.q} className="group rounded-2xl px-7 py-5" style={{ background: PAPER }}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[18px] font-semibold">
                  {f.q}<span className="text-[24px] font-normal leading-none transition-transform group-open:rotate-45" style={{ color: MUTED }}>+</span>
                </summary>
                <p className="mt-3 text-[16px] leading-relaxed" style={{ color: MUTED }}>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* final CTA */}
      <section style={{ background: CREAM }}>
        <div className={`${wrap} relative py-24 text-center md:py-32`}>
          <Astronaut suit="#fc5f35" pose="wave" skin="#8a5a3b" className="floaty absolute left-[4%] top-24 hidden w-[130px] lg:block" />
          <Astronaut suit="#1ebd66" pose="point" className="floaty absolute right-[4%] top-24 hidden w-[130px] lg:block" />
          <h2 className={`${h2cls} mx-auto max-w-[900px]`}>Start free and run your business from one place.</h2>
          <a href={appAuthUrl('/signup')} className={`${btnBlue} mt-10 h-12 px-8 text-[16px]`} style={btnStyle}>Start free</a>
          <p className="mt-14 flex items-center justify-center gap-3 text-[15px]" style={{ color: MUTED }}>
            Ask the crew about Stone
            {[BLUE, '#fc5f35', '#1ebd66'].map((c) => (
              <span key={c} className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-[10px] border bg-white" style={{ borderColor: LINE }}>
                <Astronaut suit={c} pose="wave" className="mt-2 h-10 w-8" />
              </span>
            ))}
          </p>
        </div>
      </section>

      {/* footer */}
      <footer className="border-t py-16" style={{ borderColor: LINE }}>
        <div className={wrap}>
          <div className="grid grid-cols-2 gap-10 md:grid-cols-3 lg:grid-cols-6">
            {[
              ['Built for', ['Solo owners', 'Growing crews', 'Multi-location', 'Home services', 'Local services']],
              ['Capture', ['Lead Capture Kit', 'Booking', 'Inbox', 'Follow-up recipes', 'Reactivation']],
              ['Operations', ['CRM & pipeline', 'Calendar', 'Automations', 'Email marketing', 'Reporting']],
              ['Finances', ['Estimates', 'Jobs', 'Invoices', 'Your Stripe payouts']],
              ['AI crew', ['AI Agent', 'Inbox astronaut', 'Follow-up astronaut', 'Invoice astronaut']],
              ['Company', ['Pricing', 'Beta', 'Support', 'Terms', 'Privacy']],
            ].map(([head, items]) => (
              <div key={head as string}>
                <h3 className="text-[16px] font-semibold">{head as string}</h3>
                <ul className="mt-4 space-y-3 text-[15px]" style={{ color: MUTED }}>
                  {(items as string[]).map((i) => (
                    <li key={i}>
                      {i === 'Terms' ? <Link to="/terms" className="hover:text-black">Terms</Link>
                        : i === 'Privacy' ? <Link to="/privacy" className="hover:text-black">Privacy</Link>
                        : i === 'Pricing' ? <a href="#pricing" className="hover:text-black">Pricing</a>
                        : i === 'Beta' ? <a href="#beta" className="hover:text-black">Beta</a>
                        : i === 'Support' ? <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className="hover:text-black">Support</a>
                        : <a href="#features" className="hover:text-black">{i}</a>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="mt-16 flex flex-wrap items-center justify-between gap-6 border-t pt-8" style={{ borderColor: LINE }}>
            <span className="flex items-center gap-2">
              <Astronaut suit={BLUE} pose="wave" className="h-10 w-8" />
              <span className="text-[22px] font-bold tracking-[-0.04em]" style={{ color: '#10243e' }}>stone aio</span>
            </span>
            <a href={appAuthUrl('/login')} className="inline-flex items-center gap-2.5 text-[15px] font-medium" style={{ color: '#44403c' }}>
              <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border" style={{ borderColor: LINE }}><ArrowRight className="h-4 w-4" /></span> Log in
            </a>
          </div>
          <p className="mt-8 text-[14px]" style={{ color: MUTED }}>© 2026 Stone AIO · Capture. Respond. Book. Get paid.</p>
        </div>
      </footer>
    </div>
  );
}
