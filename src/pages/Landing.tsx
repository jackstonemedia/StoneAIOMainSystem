import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { appAuthUrl } from '../lib/appHost';
import {
  ArrowRight, Inbox, Users, CalendarCheck, Mail, Workflow, Bot, Check,
  FileText, Receipt, ShieldCheck, Sparkles,
} from 'lucide-react';
import { SUPPORT_URL } from '../lib/community';

/**
 * Stone AIO website (redesigned 2026-12-23).
 * Enterprise, graphite-coherent, honest: no invented stats, logos,
 * testimonials, SMS, or funnel claims. Product visual is a labeled
 * illustration of the real Today + AI-approval surfaces. Auth CTAs are
 * host-aware (www → app.stoneaio.com). Buttons use btn tokens so text
 * stays readable on Graphite's near-white primary.
 */

const btnPrimary =
  'inline-flex items-center justify-center gap-2 bg-[var(--btn-bg)] text-[var(--btn-text)] px-7 py-3.5 rounded-xl font-semibold hover:bg-[var(--btn-hover)] transition-all';
const btnGhost =
  'inline-flex items-center justify-center gap-2 bg-surface text-text-main border border-border px-7 py-3.5 rounded-xl font-semibold hover:bg-surface-hover transition-colors';

const STORIES = [
  {
    icon: Inbox, kicker: 'Capture → Respond',
    title: 'Every lead lands in one inbox, attached to a person',
    body: 'Website form, booking link, QR code, CSV import, or a reply in your Gmail — it becomes a contact with a timeline, a lead score explained from real activity, and a next step on Today. No lead lives in a tab you forgot to open.',
    points: ['Lead Capture Kit for your own website', 'Unified inbox on the contact record', 'AI drafts the reply, you approve the send'],
  },
  {
    icon: CalendarCheck, kicker: 'Book → Sell',
    title: 'From quote to paid invoice without leaving Stone',
    body: 'Appointments, deals, estimates the client approves on a public link, jobs, and customer invoices paid by card into your own Stripe account. The pipeline stage, the calendar, and the money finally agree with each other.',
    points: ['Booking connected to contacts and deals', 'Estimates → approved → job, automatically', 'Invoices pay out to your bank via Stripe'],
  },
  {
    icon: Workflow, kicker: 'Follow up → Retain',
    title: 'Follow-up that runs itself — and tells you when it can’t',
    body: 'New-lead follow-up, quote reminders, appointment no-show recovery, review requests, reactivation. Recipes run on real triggers through your own Gmail, with honest delivery states and failure alerts instead of silent drops.',
    points: ['One-click recipes, preview before anything sends', 'Campaigns and sequences in your voice', 'Health and reactivation for past customers'],
  },
];

const FEATURES = [
  { icon: Users, title: 'CRM & pipeline', body: 'Contacts, companies, deals, tags, and timelines in one record.' },
  { icon: Inbox, title: 'One inbox', body: 'Customer email and website chats, attached to the contact.' },
  { icon: CalendarCheck, title: 'Calendar & booking', body: 'Appointments and public booking tied to deals.' },
  { icon: Mail, title: 'Email marketing', body: 'AI-assisted campaigns sent through your own Gmail.' },
  { icon: Workflow, title: 'Automations', body: 'Recipes on real triggers, honest about failures.' },
  { icon: FileText, title: 'Estimates & jobs', body: 'Client-approved estimates become scheduled work.' },
  { icon: Receipt, title: 'Customer invoicing', body: 'Card payments settle to your Stripe, not ours.' },
  { icon: Bot, title: 'AI Agent', body: 'Reads your workspace, prepares actions, asks first.' },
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

function ProductMock() {
  return (
    <div className="relative mx-auto mt-16 max-w-5xl text-left" aria-label="Illustration of the Stone AIO Today page">
      <div className="absolute -inset-8 rounded-[2rem] bg-[var(--glow-color)] blur-3xl" aria-hidden />
      <div className="relative rounded-2xl border border-border bg-surface shadow-[var(--shadow-luxury)] overflow-hidden">
        <div className="flex items-center gap-2 border-b border-border px-5 py-3">
          <span className="w-2.5 h-2.5 rounded-full bg-border" /><span className="w-2.5 h-2.5 rounded-full bg-border" /><span className="w-2.5 h-2.5 rounded-full bg-border" />
          <span className="ml-3 text-xs font-semibold text-text-muted">Today — your next actions, in order</span>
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
              <div key={t} className="flex items-start justify-between gap-4 rounded-xl border border-border bg-bg/40 px-4 py-3">
                <div>
                  <p className="text-sm font-semibold">{t}</p>
                  <p className="text-xs text-text-muted mt-0.5">{d}</p>
                </div>
                <span className="text-[11px] font-semibold text-text-muted shrink-0">{when}</span>
              </div>
            ))}
          </div>
          <div className="md:col-span-2 border-t md:border-t-0 md:border-l border-border p-5">
            <div className="flex items-center gap-2 mb-3">
              <Bot className="w-4 h-4 text-text-muted" />
              <p className="text-sm font-semibold">AI Agent</p>
              <span className="ml-auto text-[10px] font-semibold uppercase tracking-widest text-text-muted">Approve mode</span>
            </div>
            <p className="text-sm text-text-muted leading-relaxed">
              “Drafted a reply to the new lead with your Thursday openings and the
              estimate link. Nothing sent yet — approve, edit, or skip?”
            </p>
            <div className="flex gap-2 mt-4">
              <span className="px-4 py-2 rounded-lg bg-[var(--btn-bg)] text-[var(--btn-text)] text-xs font-semibold">Approve &amp; send</span>
              <span className="px-4 py-2 rounded-lg border border-border text-xs font-semibold text-text-muted">Edit first</span>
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

export default function Landing() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    document.querySelector(hash)?.scrollIntoView();
  }, [hash]);

  return (
    <div className="min-h-screen bg-bg text-text-main font-sans">
      <nav className="sticky top-0 z-50 bg-bg/85 backdrop-blur-md border-b border-border/60">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="stone-logo w-8 h-8 text-xs">S</div>
            <span className="font-semibold tracking-tight">Stone AIO</span>
          </div>
          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-text-muted">
            <a href="#how" className="hover:text-text-main transition-colors">How it works</a>
            <a href="#features" className="hover:text-text-main transition-colors">Features</a>
            <a href="#pricing" className="hover:text-text-main transition-colors">Pricing</a>
            <a href="#beta" className="hover:text-text-main transition-colors">Beta</a>
            <a href="#faq" className="hover:text-text-main transition-colors">FAQ</a>
          </div>
          <div className="flex items-center gap-4">
            <a href={appAuthUrl('/login')} className="text-sm font-medium text-text-muted hover:text-text-main transition-colors">Log in</a>
            <a href={appAuthUrl('/signup')} className="inline-flex items-center gap-2 bg-[var(--btn-bg)] text-[var(--btn-text)] px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--btn-hover)] transition-all">
              Start free <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>
      </nav>

      <header className="px-6 pt-24 pb-20 text-center max-w-6xl mx-auto">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-border bg-surface text-xs font-semibold text-text-muted mb-8">
          <Sparkles className="w-3.5 h-3.5" /> Built for service-based businesses
        </div>
        <h1 className="text-5xl md:text-7xl font-black tracking-tight leading-[1.02] mb-6">
          Capture leads. Respond fast.<br className="hidden md:block" /> Never let work slip.
        </h1>
        <p className="text-lg md:text-xl text-text-muted max-w-3xl mx-auto leading-relaxed mb-10">
          Stone AIO is the operating system for the customer side of your business —
          CRM, inbox, calendar, estimates, invoicing, email follow-up, automations,
          and an AI Agent that prepares the next action and asks before anything risky.
          One platform, not seven subscriptions.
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

      <section className="border-y border-border bg-surface/50 py-8 px-6">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm font-semibold">
          {['Capture', 'Respond', 'Qualify', 'Book / Sell', 'Follow up', 'Retain'].map((step, i, arr) => (
            <span key={step} className="flex items-center gap-3">
              <span>{step}</span>
              {i < arr.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-text-muted" />}
            </span>
          ))}
        </div>
      </section>

      <section id="how" className="py-24 px-6 max-w-6xl mx-auto space-y-20">
        {STORIES.map((s, i) => (
          <div key={s.title} className={`grid md:grid-cols-2 gap-10 items-center ${i % 2 ? 'md:[direction:rtl]' : ''}`}>
            <div className="[direction:ltr]">
              <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">{s.kicker}</p>
              <h2 className="text-3xl md:text-4xl font-black tracking-tight mb-4">{s.title}</h2>
              <p className="text-text-muted leading-relaxed mb-6">{s.body}</p>
              <ul className="space-y-2.5">
                {s.points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm">
                    <Check className="w-4 h-4 mt-0.5 shrink-0" /><span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="[direction:ltr] rounded-2xl border border-border bg-surface p-10 flex items-center justify-center min-h-64">
              <s.icon className="w-20 h-20 text-text-muted" strokeWidth={1} />
            </div>
          </div>
        ))}
      </section>

      <section id="features" className="py-24 px-6 bg-surface/40 border-y border-border">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-14">
            <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">One platform</p>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight">Everything connected, nothing bolted on</h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {FEATURES.map((f) => (
              <div key={f.title} className="bg-bg border border-border rounded-2xl p-6">
                <f.icon className="w-6 h-6 mb-4 text-text-muted" />
                <h3 className="font-semibold mb-1.5">{f.title}</h3>
                <p className="text-text-muted text-sm leading-relaxed">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="beta" className="py-24 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">Founding beta</p>
          <h2 className="text-3xl md:text-5xl font-black tracking-tight mb-5">Run your business on Stone free for 30 days</h2>
          <p className="text-text-muted text-lg leading-relaxed mb-9">
            Our first customers are service businesses testing Stone AIO on real work —
            Complete-level access through a special link, no card, guided setup, and a
            Discord community where your feedback decides what ships next. Active testers
            get extensions; everyone keeps their data either way.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <a href={appAuthUrl('/signup')} className={btnPrimary}>Create your account <ArrowRight className="w-4 h-4" /></a>
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer" className={btnGhost}>Join the Discord community</a>
          </div>
        </div>
      </section>

      <section id="pricing" className="py-24 px-6 bg-surface/40 border-y border-border">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-14">
            <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">Pricing</p>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight">One price. AI included.</h2>
            <p className="text-text-muted mt-4 max-w-2xl mx-auto">
              No per-seat surprises, no AI add-on stacked on top. Complete is $99/month
              total with the AI Agent included. First paid charge refundable within 14 days.
            </p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
            {PLANS.map((plan) => (
              <div key={plan.name} className={`rounded-2xl p-7 flex flex-col border ${plan.name === 'Complete' ? 'border-text-muted bg-bg shadow-[var(--shadow-card)]' : 'border-border bg-bg'}`}>
                {plan.name === 'Complete' && <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted mb-2">Most complete</p>}
                <h3 className="text-lg font-semibold">{plan.name}</h3>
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
                <a href={appAuthUrl('/signup')} className="mt-8 text-center bg-[var(--btn-bg)] text-[var(--btn-text)] px-4 py-2.5 rounded-lg text-sm font-semibold hover:bg-[var(--btn-hover)] transition-all">Start free</a>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="py-24 px-6 max-w-3xl mx-auto">
        <h2 className="text-3xl md:text-4xl font-black tracking-tight text-center mb-12">Straight answers</h2>
        <div className="divide-y divide-border border-y border-border">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="cursor-pointer font-semibold list-none flex items-center justify-between gap-4">
                {f.q}<span className="text-text-muted group-open:rotate-45 transition-transform text-xl leading-none">+</span>
              </summary>
              <p className="text-text-muted leading-relaxed mt-3 text-[15px]">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="py-24 px-6 text-center border-t border-border">
        <h2 className="text-3xl md:text-5xl font-black tracking-tight mb-5">Your next job is already<br className="hidden md:block" /> in your inbox somewhere.</h2>
        <p className="text-text-muted text-lg mb-9">Put it on Today, follow up on time, get paid. Start free.</p>
        <a href={appAuthUrl('/signup')} className={btnPrimary}>Start free <ArrowRight className="w-4 h-4" /></a>
      </section>

      <footer className="border-t border-border py-10 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-5 text-sm text-text-muted">
          <div className="flex items-center gap-2">
            <div className="stone-logo w-6 h-6 text-[8px]">S</div>
            <span className="font-semibold text-text-main">Stone AIO</span>
            <span>· Capture. Respond. Book. Get paid.</span>
          </div>
          <div className="flex items-center gap-6">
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
