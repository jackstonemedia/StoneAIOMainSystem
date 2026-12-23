import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { appAuthUrl } from '../lib/appHost';
import {
  ArrowRight, Inbox, Users, CalendarCheck, Mail, Workflow, Bot, Check,
  FileText, Receipt, ShieldCheck, Sparkles, MessageSquareReply,
  CalendarClock, BellRing, HeartHandshake, Star,
} from 'lucide-react';
import { SUPPORT_URL } from '../lib/community';

/**
 * Stone AIO website — AI-helpers theme (2026-12-23).
 * Structure/quality bar inspired by modern product-led SaaS sites
 * (hero + product visual, capability strip, helper/feature stories,
 * timeline, support, big CTA) with Stone's own Graphite enterprise
 * identity. No copied assets/text. Honest: no invented stats, logos,
 * testimonials, SMS, or funnel claims. Product visuals are labeled
 * illustrations of real surfaces. Auth CTAs host-aware (www → app).
 */

const btnPrimary =
  'inline-flex items-center justify-center gap-2 bg-[var(--btn-bg)] text-[var(--btn-text)] px-7 py-3.5 rounded-full font-semibold hover:bg-[var(--btn-hover)] hover:-translate-y-0.5 transition-all shadow-[var(--shadow-card)]';
const btnGhost =
  'inline-flex items-center justify-center gap-2 bg-surface text-text-main border border-border px-7 py-3.5 rounded-full font-semibold hover:bg-surface-hover hover:-translate-y-0.5 transition-all';

const HELPERS = [
  { icon: MessageSquareReply, accent: 'var(--accent-blue)', name: 'Inbox helper', task: 'Drafts replies to new leads in your voice, with your openings and estimate link attached.', asks: 'Asks before anything sends.' },
  { icon: BellRing, accent: 'var(--accent-orange)', name: 'Follow-up helper', task: 'Chases quiet quotes and stale leads on schedule, so follow-up stops depending on your memory.', asks: 'You approve the recipe once; failures alert you.' },
  { icon: CalendarClock, accent: 'var(--accent-teal)', name: 'Booking helper', task: 'Offers real openings, books the job, and queues the reminder through your Gmail.', asks: 'Never double-books your calendar.' },
  { icon: FileText, accent: 'var(--accent-purple)', name: 'Estimate helper', task: 'Turns a deal into an estimate the client approves on a public link — approval creates the job.', asks: 'You set the numbers; it does the paperwork.' },
  { icon: Receipt, accent: 'var(--accent-green)', name: 'Invoice helper', task: 'Sends the invoice, watches for payment, and receipts the client when the card clears.', asks: 'Money settles to your Stripe, not ours.' },
  { icon: HeartHandshake, accent: 'var(--accent-amber)', name: 'Retention helper', task: 'Spots past customers going quiet and prepares reactivation and review requests.', asks: 'Drafts first — you decide who hears from you.' },
];

const CAPABILITIES = [
  'CRM & pipeline', 'Unified inbox', 'AI drafts & approvals', 'Calendar & booking',
  'Estimates & jobs', 'Customer invoicing', 'Email campaigns', 'Automations',
  'Lead capture kit', 'Follow-up recipes', 'Reactivation', 'Today next-actions',
];

const PLANS = [
  { name: 'Free', price: '$0', period: 'forever', desc: 'Explore the platform.', features: ['CRM & contacts', 'AI Agent included', 'Starter AI allowance', 'Community support'] },
  { name: 'Basic', price: '$19', period: '/month', desc: 'Solo service businesses getting organized.', features: ['Everything in Free', 'Everyday AI allowance', 'Calendar & booking'] },
  { name: 'Plus', price: '$49', period: '/month', desc: 'Growing businesses that live on follow-up.', features: ['Everything in Basic', 'Email marketing + automations', 'Higher AI allowance', 'Advanced analytics'] },
  { name: 'Complete', price: '$99', period: '/month', desc: 'Businesses running on Stone AIO.', features: ['Everything in Plus', 'Highest AI allowance', 'Team workspaces', 'AI included — no add-on fee'] },
];

const FAQ = [
  { q: 'Who is Stone AIO for?', a: 'Service-based businesses — home services, local services, agencies, appointment businesses — that win work by responding fast and following up until the job is booked and paid.' },
  { q: 'How does the free beta work?', a: 'Beta businesses get a special access link: 30 days of Complete-level access, no card required, extendable for active testers. You join the Discord community, use Stone on real work, and tell us what to fix. After 30 days you choose a paid plan or drop to Free — your data stays.' },
  { q: 'Does it send text messages?', a: 'Not at launch. Stone AIO is email-first: customer email sends and replies through your own Gmail, so customers see your address. We would rather do email properly than promise SMS badly.' },
  { q: 'What does the AI Agent actually do?', a: 'It reads your workspace — contacts, deals, conversations, calendar — drafts replies and follow-ups, prepares updates, and asks for your approval before anything risky is sent, changed, or deleted. Approve, Autonomy, and Read-only modes keep you in control.' },
  { q: 'What if it is not for me?', a: 'Cancel anytime. Your first paid charge is fully refundable within 14 days — ask in the Discord community and we handle it. Free beta access needs no refund because it costs nothing.' },
  { q: 'How do I get support?', a: 'The Discord community is the front door: questions, bugs, and feedback go straight to the team building Stone, and beta feedback visibly shapes what ships next.' },
];

function HelperOrb({ accent, icon: Icon, size = 'w-11 h-11' }: { accent: string; icon: typeof Bot; size?: string }) {
  return (
    <span className={`${size} shrink-0 rounded-2xl flex items-center justify-center border border-border`}
      style={{ background: `color-mix(in srgb, ${accent} 18%, var(--surface))`, color: accent }}>
      <Icon className="w-5 h-5" />
    </span>
  );
}

function FloatingHelper({ className, accent, icon, title, body, tag }: {
  className: string; accent: string; icon: typeof Bot; title: string; body: string; tag: string;
}) {
  return (
    <div className={`hidden lg:flex absolute z-10 w-64 items-start gap-3 rounded-3xl border border-border bg-surface/95 backdrop-blur p-4 shadow-[var(--shadow-luxury)] text-left ${className}`}>
      <HelperOrb accent={accent} icon={icon} size="w-10 h-10" />
      <div className="min-w-0">
        <p className="text-[13px] font-semibold leading-tight">{title}</p>
        <p className="text-xs text-text-muted leading-snug mt-1">{body}</p>
        <p className="text-[10px] font-bold uppercase tracking-widest mt-2" style={{ color: accent }}>{tag}</p>
      </div>
    </div>
  );
}

function ProductMock() {
  return (
    <div className="relative mx-auto mt-20 max-w-5xl text-left" aria-label="Illustration of the Stone AIO Today page with AI helpers">
      <div className="absolute -inset-10 rounded-[3rem] bg-[var(--glow-color)] blur-3xl" aria-hidden />
      <FloatingHelper className="-left-24 top-10 -rotate-2" accent="var(--accent-blue)" icon={MessageSquareReply}
        title="Inbox helper" body="Reply drafted with Thursday openings. Ready when you are." tag="Waiting for approval" />
      <FloatingHelper className="-right-24 top-40 rotate-2" accent="var(--accent-green)" icon={Receipt}
        title="Invoice helper" body="Payment cleared — receipt sent, deal marked paid." tag="Done · your Stripe" />
      <FloatingHelper className="-left-20 bottom-6 rotate-1" accent="var(--accent-orange)" icon={BellRing}
        title="Follow-up helper" body="Quote from Tuesday still quiet. Nudge prepared." tag="Scheduled today" />
      <div className="relative rounded-[1.75rem] border border-border bg-surface shadow-[var(--shadow-luxury)] overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-5 py-3.5">
          <span className="w-2.5 h-2.5 rounded-full bg-border" /><span className="w-2.5 h-2.5 rounded-full bg-border" /><span className="w-2.5 h-2.5 rounded-full bg-border" />
          <span className="ml-3 text-xs font-semibold text-text-muted">Today — your helpers, your next actions, in order</span>
          <span className="ml-auto text-[10px] uppercase tracking-widest text-text-muted">Illustration</span>
        </div>
        <div className="grid md:grid-cols-5">
          <div className="md:col-span-3 p-5 space-y-3">
            {[
              ['Reply waiting', 'New lead asked for a quote — draft ready for your approval', '2 min'],
              ['Quote follow-up due', 'Estimate sent Tuesday, no reply yet — recipe step ready', 'Today'],
              ['Appointment tomorrow', 'Reminder email queued through your Gmail', '9:00 AM'],
              ['Invoice paid', 'Card payment settled to your Stripe account', 'Done'],
            ].map(([t, d, when]) => (
              <div key={t} className="flex items-start justify-between gap-4 rounded-2xl border border-border bg-bg/40 px-4 py-3.5">
                <div><p className="text-sm font-semibold">{t}</p><p className="text-xs text-text-muted mt-0.5">{d}</p></div>
                <span className="text-[11px] font-semibold text-text-muted shrink-0">{when}</span>
              </div>
            ))}
          </div>
          <div className="md:col-span-2 border-t md:border-t-0 md:border-l border-border p-5">
            <div className="flex items-center gap-2.5 mb-3">
              <HelperOrb accent="var(--accent-purple)" icon={Bot} size="w-9 h-9" />
              <p className="text-sm font-semibold">AI Agent</p>
              <span className="ml-auto text-[10px] font-semibold uppercase tracking-widest text-text-muted">Approve mode</span>
            </div>
            <p className="text-sm text-text-muted leading-relaxed">
              “Drafted a reply to the new lead with your Thursday openings and the
              estimate link. Nothing sent yet — approve, edit, or skip?”
            </p>
            <div className="flex gap-2 mt-4">
              <span className="px-4 py-2 rounded-full bg-[var(--btn-bg)] text-[var(--btn-text)] text-xs font-semibold">Approve &amp; send</span>
              <span className="px-4 py-2 rounded-full border border-border text-xs font-semibold text-text-muted">Edit first</span>
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-text-muted mt-4">
              <ShieldCheck className="w-3.5 h-3.5" /> Sends, money, and deletes always ask first.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniPanel({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-[1.75rem] border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
      <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-4">{title}</p>
      <div className="space-y-3">
        {rows.map(([a, b]) => (
          <div key={a} className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-bg/40 px-4 py-3">
            <span className="text-sm font-medium">{a}</span>
            <span className="text-xs font-semibold text-text-muted shrink-0">{b}</span>
          </div>
        ))}
      </div>
      <p className="text-[10px] uppercase tracking-widest text-text-muted mt-4">Illustration</p>
    </div>
  );
}

const STORIES = [
  {
    kicker: 'Capture → Respond', accent: 'var(--accent-blue)',
    title: 'Every lead lands in one inbox, attached to a person',
    body: 'Website form, booking link, QR code, CSV import, or a reply in your Gmail — it becomes a contact with a timeline, a lead score explained from real activity, and a next step on Today. Your inbox helper drafts the first reply before the lead goes cold.',
    points: ['Lead Capture Kit for your own website', 'Unified inbox on the contact record', 'AI drafts the reply, you approve the send'],
    panel: { title: 'Inbox — new lead', rows: [['Quote request · website form', '2 min ago'], ['Draft reply prepared', 'Approve'], ['Lead score · explained', 'Hot']] as [string, string][] },
  },
  {
    kicker: 'Book → Sell', accent: 'var(--accent-teal)',
    title: 'From quote to paid invoice without leaving Stone',
    body: 'Appointments, deals, estimates the client approves on a public link, jobs, and customer invoices paid by card into your own Stripe account. The pipeline stage, the calendar, and the money finally agree with each other.',
    points: ['Booking connected to contacts and deals', 'Estimates → approved → job, automatically', 'Invoices pay out to your bank via Stripe'],
    panel: { title: 'Deal — kitchen remodel', rows: [['Estimate approved by client', 'Job created'], ['Appointment · Thu 9:00 AM', 'Reminder queued'], ['Invoice paid by card', 'Your Stripe']] as [string, string][] },
  },
  {
    kicker: 'Follow up → Retain', accent: 'var(--accent-orange)',
    title: 'Follow-up that runs itself — and tells you when it can’t',
    body: 'New-lead follow-up, quote reminders, appointment no-show recovery, review requests, reactivation. Recipes run on real triggers through your own Gmail, with honest delivery states and failure alerts instead of silent drops.',
    points: ['One-click recipes, preview before anything sends', 'Campaigns and sequences in your voice', 'Health and reactivation for past customers'],
    panel: { title: 'Recipes running', rows: [['New-lead follow-up', 'Active'], ['Quote reminder · step 2', 'Tomorrow'], ['Reactivation draft', 'Review']] as [string, string][] },
  },
];

export default function Landing() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    document.querySelector(hash)?.scrollIntoView();
  }, [hash]);

  return (
    <div className="min-h-screen bg-bg text-text-main font-sans overflow-x-clip">
      <div className="sticky top-4 z-50 px-4">
        <nav className="max-w-6xl mx-auto bg-surface/90 backdrop-blur-md border border-border rounded-full shadow-[var(--shadow-card)] px-5 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="stone-logo w-8 h-8 text-xs">S</div>
            <span className="font-semibold tracking-tight">Stone AIO</span>
          </div>
          <div className="hidden md:flex items-center gap-7 text-sm font-medium text-text-muted">
            <a href="#helpers" className="hover:text-text-main transition-colors">AI helpers</a>
            <a href="#how" className="hover:text-text-main transition-colors">How it works</a>
            <a href="#pricing" className="hover:text-text-main transition-colors">Pricing</a>
            <a href="#beta" className="hover:text-text-main transition-colors">Beta</a>
            <a href="#faq" className="hover:text-text-main transition-colors">FAQ</a>
          </div>
          <div className="flex items-center gap-3">
            <a href={appAuthUrl('/login')} className="text-sm font-medium text-text-muted hover:text-text-main transition-colors">Log in</a>
            <a href={appAuthUrl('/signup')} className="inline-flex items-center gap-2 bg-[var(--btn-bg)] text-[var(--btn-text)] px-4 py-2 rounded-full text-sm font-semibold hover:bg-[var(--btn-hover)] transition-all">
              Start free <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </nav>
      </div>

      <header className="px-6 pt-20 pb-24 text-center max-w-6xl mx-auto">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-border bg-surface text-xs font-semibold text-text-muted mb-8">
          <Sparkles className="w-3.5 h-3.5" /> Built for service-based businesses
        </div>
        <h1 className="text-5xl md:text-7xl font-black tracking-tight leading-[1.02] mb-6">
          Capture leads. Respond fast.<br className="hidden md:block" /> Never let work slip.
        </h1>
        <p className="text-lg md:text-xl text-text-muted max-w-3xl mx-auto leading-relaxed mb-10">
          Stone AIO gives your business a team of AI helpers — inbox, follow-up,
          booking, estimates, invoicing — working inside one operating system for
          the customer side of your business. They prepare the next action and
          ask before anything risky. One platform, not seven subscriptions.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <a href={appAuthUrl('/signup')} className={btnPrimary}>Start free <ArrowRight className="w-4 h-4" /></a>
          <a href="#beta" className={btnGhost}>Join the free beta</a>
        </div>
        <p className="text-xs text-text-muted mt-5">
          Free plan · Beta: 30 days Complete-level via special link, no card · AI included on every plan
        </p>
        <ProductMock />
      </header>

      <section className="border-y border-border bg-surface/50 py-7 px-6" aria-label="Everything in Stone AIO">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-center gap-2.5">
          {CAPABILITIES.map((c) => (
            <span key={c} className="px-4 py-1.5 rounded-full border border-border bg-bg text-[13px] font-semibold">{c}</span>
          ))}
        </div>
      </section>

      <section id="helpers" className="py-24 px-6 max-w-6xl mx-auto">
        <div className="text-center mb-14">
          <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">Meet your AI helpers</p>
          <h2 className="text-3xl md:text-5xl font-black tracking-tight">A helper for every job<br className="hidden md:block" /> that used to slip</h2>
          <p className="text-text-muted text-lg mt-5 max-w-2xl mx-auto">
            Not a chatbot bolted onto a CRM. Each helper works a real workflow in
            your workspace — and every send, charge, and delete waits for your word.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {HELPERS.map((h) => (
            <div key={h.name} className="rounded-[1.75rem] border border-border bg-surface p-7 shadow-[var(--shadow-card)] hover:-translate-y-1 transition-transform">
              <HelperOrb accent={h.accent} icon={h.icon} size="w-12 h-12" />
              <h3 className="font-bold text-lg mt-5 mb-2">{h.name}</h3>
              <p className="text-text-muted text-sm leading-relaxed">{h.task}</p>
              <p className="flex items-center gap-1.5 text-xs font-semibold mt-4" style={{ color: h.accent }}>
                <ShieldCheck className="w-3.5 h-3.5" /> {h.asks}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-8 rounded-[1.75rem] border border-border bg-surface p-7 md:p-9 flex flex-col md:flex-row items-start md:items-center gap-6">
          <HelperOrb accent="var(--accent-purple)" icon={Bot} size="w-14 h-14" />
          <div className="flex-1">
            <h3 className="font-bold text-xl mb-1.5">One AI Agent in charge of the team</h3>
            <p className="text-text-muted leading-relaxed">
              Ask it anything about your business, or let it run the helpers in
              Autonomy mode. Approve, Autonomy, and Read-only — you choose how
              much rope it gets, and you can take it back anytime.
            </p>
          </div>
          <a href={appAuthUrl('/signup')} className={btnPrimary}>Meet your Agent <ArrowRight className="w-4 h-4" /></a>
        </div>
      </section>

      <section id="how" className="py-24 px-6 bg-surface/40 border-y border-border">
        <div className="max-w-6xl mx-auto space-y-24">
          <div className="text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">How it works</p>
            <h2 className="text-3xl md:text-5xl font-black tracking-tight">Replace the scattered stack</h2>
            <p className="text-text-muted text-lg mt-5 max-w-2xl mx-auto">
              Capture, respond, qualify, book, follow up, retain — one record per
              customer, one timeline, helpers working every step.
            </p>
          </div>
          {STORIES.map((s, i) => (
            <div key={s.title} className={`grid md:grid-cols-2 gap-12 items-center ${i % 2 ? 'md:[direction:rtl]' : ''}`}>
              <div className="[direction:ltr]">
                <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: s.accent }}>{s.kicker}</p>
                <h3 className="text-3xl md:text-4xl font-black tracking-tight mb-4">{s.title}</h3>
                <p className="text-text-muted leading-relaxed mb-6">{s.body}</p>
                <ul className="space-y-2.5">
                  {s.points.map((p) => (
                    <li key={p} className="flex items-start gap-2.5 text-sm">
                      <span className="mt-0.5 rounded-full p-0.5" style={{ background: `color-mix(in srgb, ${s.accent} 20%, transparent)`, color: s.accent }}>
                        <Check className="w-3.5 h-3.5" />
                      </span>
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="[direction:ltr] relative">
                <div className="absolute -inset-6 rounded-[2.5rem] blur-2xl" style={{ background: `color-mix(in srgb, ${s.accent} 10%, transparent)` }} aria-hidden />
                <div className="relative"><MiniPanel title={s.panel.title} rows={s.panel.rows} /></div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="py-24 px-6 max-w-6xl mx-auto">
        <div className="text-center mb-14">
          <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">One platform</p>
          <h2 className="text-3xl md:text-5xl font-black tracking-tight">Everything connected,<br className="hidden md:block" /> nothing bolted on</h2>
        </div>
        <div className="grid md:grid-cols-3 gap-5">
          <div className="md:col-span-2 rounded-[1.75rem] border border-border bg-surface p-8 shadow-[var(--shadow-card)]">
            <Users className="w-7 h-7 mb-4 text-text-muted" />
            <h3 className="font-bold text-xl mb-2">CRM, pipeline &amp; one inbox</h3>
            <p className="text-text-muted leading-relaxed max-w-lg">
              Contacts, companies, deals, tags, conversations, and appointments on
              one timeline. When a helper acts, you see exactly what it saw and did.
            </p>
          </div>
          <div className="rounded-[1.75rem] border border-border bg-surface p-8 shadow-[var(--shadow-card)]">
            <CalendarCheck className="w-7 h-7 mb-4 text-text-muted" />
            <h3 className="font-bold text-lg mb-2">Calendar &amp; booking</h3>
            <p className="text-text-muted text-sm leading-relaxed">Public booking tied to contacts and deals — reminders through your Gmail.</p>
          </div>
          <div className="rounded-[1.75rem] border border-border bg-surface p-8 shadow-[var(--shadow-card)]">
            <Mail className="w-7 h-7 mb-4 text-text-muted" />
            <h3 className="font-bold text-lg mb-2">Email marketing</h3>
            <p className="text-text-muted text-sm leading-relaxed">AI-assisted campaigns and sequences sent through your own Gmail, in your voice.</p>
          </div>
          <div className="rounded-[1.75rem] border border-border bg-surface p-8 shadow-[var(--shadow-card)]">
            <Workflow className="w-7 h-7 mb-4 text-text-muted" />
            <h3 className="font-bold text-lg mb-2">Automations</h3>
            <p className="text-text-muted text-sm leading-relaxed">Recipes on real triggers, honest about delivery and failures — never silent.</p>
          </div>
          <div className="rounded-[1.75rem] border border-border bg-surface p-8 shadow-[var(--shadow-card)]">
            <Inbox className="w-7 h-7 mb-4 text-text-muted" />
            <h3 className="font-bold text-lg mb-2">Lead Capture Kit</h3>
            <p className="text-text-muted text-sm leading-relaxed">Form, widget, webhook, QR, and import — leads land on your surfaces, not ours.</p>
          </div>
        </div>
      </section>

      <section id="beta" className="py-24 px-6 bg-surface/40 border-y border-border">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-14">
            <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">Founding beta</p>
            <h2 className="text-3xl md:text-5xl font-black tracking-tight">What 30 free days<br className="hidden md:block" /> actually look like</h2>
            <p className="text-text-muted text-lg mt-5 max-w-2xl mx-auto">
              Complete-level access through a special link, no card, guided setup,
              and a Discord community where your feedback decides what ships next.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-5">
            {[
              ['Day 1', 'Already running', 'Import your contacts or capture your first lead, connect Gmail (or skip it), switch on one follow-up recipe. Your first win happens in one sitting.'],
              ['Week 1', 'Helpers on real work', 'Drafts approved, quotes followed up, jobs booked and invoiced. Tell us in Discord what feels off — beta feedback visibly shapes the roadmap.'],
              ['Day 30', 'Your call, your data', 'Active testers get extensions. Otherwise pick a paid plan or drop to Free — nothing is deleted, and your first paid charge is refundable for 14 days.'],
            ].map(([when, title, body]) => (
              <div key={when} className="rounded-[1.75rem] border border-border bg-bg p-8 shadow-[var(--shadow-card)]">
                <p className="inline-flex px-3 py-1 rounded-full border border-border bg-surface text-xs font-bold uppercase tracking-widest text-text-muted">{when}</p>
                <h3 className="font-bold text-xl mt-5 mb-2">{title}</h3>
                <p className="text-text-muted text-sm leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-12">
            <a href={appAuthUrl('/signup')} className={btnPrimary}>Create your account <ArrowRight className="w-4 h-4" /></a>
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className={btnGhost}>Join the Discord community</a>
          </div>
        </div>
      </section>

      <section id="pricing" className="py-24 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-14">
            <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">Pricing</p>
            <h2 className="text-3xl md:text-5xl font-black tracking-tight">One price. AI included.</h2>
            <p className="text-text-muted mt-5 max-w-2xl mx-auto text-lg">
              No per-seat surprises, no AI add-on stacked on top. Complete is $99/month
              total with the AI Agent and helpers included. First paid charge
              refundable within 14 days.
            </p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {PLANS.map((plan) => (
              <div key={plan.name}
                className={`rounded-[1.75rem] p-7 flex flex-col border bg-surface ${plan.name === 'Complete' ? 'border-text-muted shadow-[var(--shadow-luxury)] lg:-translate-y-2' : 'border-border shadow-[var(--shadow-card)]'}`}>
                {plan.name === 'Complete' && (
                  <p className="inline-flex self-start items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--btn-bg)] text-[var(--btn-text)] text-[10px] font-bold uppercase tracking-widest mb-3">
                    <Star className="w-3 h-3" /> Most complete
                  </p>
                )}
                <h3 className="text-lg font-bold">{plan.name}</h3>
                <p className="text-sm text-text-muted mt-1 mb-6">{plan.desc}</p>
                <div className="mb-6">
                  <span className="text-4xl font-black">{plan.price}</span>
                  <span className="text-text-muted text-sm"> {plan.period}</span>
                </div>
                <ul className="space-y-2.5 text-sm text-text-muted flex-1">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check className="w-4 h-4 shrink-0 mt-0.5" /><span>{feature}</span>
                    </li>
                  ))}
                </ul>
                <a href={appAuthUrl('/signup')} className="mt-8 text-center bg-[var(--btn-bg)] text-[var(--btn-text)] px-4 py-3 rounded-full text-sm font-semibold hover:bg-[var(--btn-hover)] transition-all">Start free</a>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 px-6 bg-surface/40 border-y border-border">
        <div className="max-w-6xl mx-auto grid md:grid-cols-2 gap-12 items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">Support</p>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight mb-4">Real people, in the open</h2>
            <p className="text-text-muted leading-relaxed mb-6">
              The Discord community is the front door — questions, bugs, and ideas go
              straight to the team building Stone. Beta testers get guided setup,
              visible credit for feedback, and a roadmap that listens.
            </p>
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className={btnGhost}>Join the Discord community</a>
          </div>
          <div className="grid sm:grid-cols-2 gap-5">
            {[
              ['Guided beta setup', 'First win in one sitting, with help.'],
              ['Feedback rewarded', 'Bugs and ideas get shoutouts and credit.'],
              ['Honest roadmap', 'What ships next is decided in public.'],
              ['14-day refund', 'First paid charge, no argument.'],
            ].map(([t, b]) => (
              <div key={t} className="rounded-[1.75rem] border border-border bg-bg p-6 shadow-[var(--shadow-card)]">
                <h3 className="font-bold mb-1.5">{t}</h3>
                <p className="text-text-muted text-sm leading-relaxed">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="py-24 px-6 max-w-3xl mx-auto">
        <h2 className="text-3xl md:text-5xl font-black tracking-tight text-center mb-12">Straight answers</h2>
        <div className="space-y-3">
          {FAQ.map((f) => (
            <details key={f.q} className="group rounded-3xl border border-border bg-surface px-6 py-5">
              <summary className="cursor-pointer font-semibold list-none flex items-center justify-between gap-4">
                {f.q}<span className="text-text-muted group-open:rotate-45 transition-transform text-xl leading-none">+</span>
              </summary>
              <p className="text-text-muted leading-relaxed mt-3 text-[15px]">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="px-6 pb-24">
        <div className="relative max-w-6xl mx-auto rounded-[2.5rem] border border-border bg-surface overflow-hidden px-6 py-20 text-center shadow-[var(--shadow-luxury)]">
          <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[36rem] h-64 rounded-full bg-[var(--glow-color)] blur-3xl" aria-hidden />
          <div className="relative">
            <div className="flex items-center justify-center gap-3 mb-8" aria-hidden>
              {HELPERS.slice(0, 5).map((h) => (
                <HelperOrb key={h.name} accent={h.accent} icon={h.icon} size="w-12 h-12" />
              ))}
            </div>
            <h2 className="text-3xl md:text-5xl font-black tracking-tight mb-5">
              Your next job is already<br className="hidden md:block" /> in your inbox somewhere.
            </h2>
            <p className="text-text-muted text-lg mb-9">Put your helpers on it. Follow up on time, get paid. Start free.</p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <a href={appAuthUrl('/signup')} className={btnPrimary}>Start free <ArrowRight className="w-4 h-4" /></a>
              <a href="#beta" className={btnGhost}>Join the free beta</a>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-border py-12 px-6">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-sm text-text-muted">
          <div className="flex items-center gap-2.5">
            <div className="stone-logo w-7 h-7 text-[9px]">S</div>
            <span className="font-semibold text-text-main">Stone AIO</span>
            <span>· Capture. Respond. Book. Get paid.</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <a href="#helpers" className="hover:text-text-main transition-colors">AI helpers</a>
            <a href="#pricing" className="hover:text-text-main transition-colors">Pricing</a>
            <a href="#beta" className="hover:text-text-main transition-colors">Beta</a>
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className="hover:text-text-main transition-colors">Support</a>
            <Link to="/terms" className="hover:text-text-main transition-colors">Terms</Link>
            <Link to="/privacy" className="hover:text-text-main transition-colors">Privacy</Link>
            <a href={appAuthUrl('/login')} className="hover:text-text-main transition-colors">Log in</a>
          </div>
          <p>© 2026 Stone AIO</p>
        </div>
      </footer>
    </div>
  );
}
