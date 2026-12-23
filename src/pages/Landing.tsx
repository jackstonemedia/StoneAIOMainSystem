import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { appAuthUrl } from '../lib/appHost';
import { ArrowRight, Inbox, Users, CalendarCheck, Mail, Workflow, Bot, Check } from 'lucide-react';
import { DISCORD_INVITE_URL } from '../lib/community';

const FEATURES = [
  { icon: Users, title: 'CRM & pipeline', body: 'Every lead, contact, company, and deal in one place — with lead scores explained from real activity, not invented numbers.' },
  { icon: Inbox, title: 'One inbox', body: 'Customer email and website chats in a single inbox, attached to the contact record so context is never lost.' },
  { icon: CalendarCheck, title: 'Calendar & booking', body: 'Appointments and public booking connected to contacts and deals, so follow-up happens before work slips.' },
  { icon: Mail, title: 'Email marketing', body: 'Campaigns and follow-up sequences written with AI help, sent through your own Gmail, with honest delivery states.' },
  { icon: Workflow, title: 'Automations', body: 'New-lead follow-up, quote reminders, and reactivation that run on real triggers — and tell you when something fails.' },
  { icon: Bot, title: 'AI Agent', body: 'An operator that reads your workspace, drafts replies and follow-ups, and asks for your approval before anything risky is sent.' },
];

const PLANS = [
  { name: 'Free', price: '$0', period: 'forever', desc: 'For exploring the platform.', features: ['CRM & contacts', 'AI Agent included', 'Starter daily AI allowance', 'Community support'] },
  { name: 'Basic', price: '$19', period: '/month', desc: 'For solo service businesses getting organized.', features: ['Everything in Free', 'Everyday daily AI allowance', 'Calendar & booking'] },
  { name: 'Plus', price: '$49', period: '/month', desc: 'For growing businesses that need follow-up.', features: ['Everything in Basic', 'Email marketing + automations', 'Higher daily AI allowance', 'Advanced analytics'] },
  { name: 'Complete', price: '$99', period: '/month', desc: 'For businesses running on Stone AIO.', features: ['Everything in Plus', 'Highest daily AI allowance', 'Team workspaces', 'Dedicated support'] },
];

export default function Landing() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    document.querySelector(hash)?.scrollIntoView();
  }, [hash]);
  return (
    <div className="min-h-screen bg-bg text-text-main font-sans">
      <nav className="sticky top-0 z-50 bg-bg/80 backdrop-blur-md border-b border-border/50">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="stone-logo w-8 h-8 text-xs">S</div>
            <span className="font-semibold text-sm tracking-tight">Stone AIO</span>
          </div>
          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-text-muted">
            <a href="#features" className="hover:text-text-main transition-colors">Features</a>
            <a href="#pricing" className="hover:text-text-main transition-colors">Pricing</a>
            <a href="#beta" className="hover:text-text-main transition-colors">Beta access</a>
          </div>
          <div className="flex items-center gap-4">
            <a href={appAuthUrl("/login")} className="text-sm font-medium text-text-muted hover:text-text-main transition-colors">Log in</a>
            <a href={appAuthUrl("/signup")} className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-all flex items-center gap-2">
              Start free <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>
      </nav>

      <section className="pt-28 pb-20 px-6 text-center max-w-4xl mx-auto">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-xs font-medium text-primary mb-8">
          Built for service-based businesses
        </div>
        <h1 className="text-5xl md:text-6xl font-bold tracking-tight leading-[1.05] mb-6">
          Capture leads. Respond fast.<br />Never let work slip.
        </h1>
        <p className="text-lg text-text-muted mb-10 max-w-2xl mx-auto leading-relaxed">
          Stone AIO is one operating system for the customer side of your business:
          CRM, inbox, calendar, email follow-up, automations, and an AI Agent that
          prepares the next action and asks before anything risky is sent.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <a href={appAuthUrl("/signup")} className="w-full sm:w-auto bg-primary text-white px-8 py-3.5 rounded-lg font-medium hover:bg-primary/90 transition-all flex items-center justify-center gap-2">
            Start free <ArrowRight className="w-4 h-4" />
          </a>
          <a href="#features" className="w-full sm:w-auto bg-surface text-text-main border border-border px-8 py-3.5 rounded-lg font-medium hover:bg-surface-hover transition-colors flex items-center justify-center gap-2">
            See how it works
          </a>
        </div>
        <p className="text-xs text-text-muted mt-4">Free plan available · Beta testers get a free 30-day trial through a special access link</p>
      </section>

      <section className="border-y border-border bg-surface/50 py-8 px-6">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm font-medium text-text-muted">
          {['Capture', 'Respond', 'Qualify', 'Book / Sell', 'Follow up', 'Retain'].map((step, i, arr) => (
            <span key={step} className="flex items-center gap-3">
              <span className="text-text-main">{step}</span>
              {i < arr.length - 1 && <ArrowRight className="w-3.5 h-3.5" />}
            </span>
          ))}
        </div>
      </section>

      <section id="features" className="py-24 px-6 max-w-6xl mx-auto">
        <div className="text-center mb-16">
          <h2 className="text-xs font-semibold text-primary uppercase tracking-widest mb-3">One platform</h2>
          <p className="text-3xl md:text-4xl font-bold">Everything connected, nothing bolted on</p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f) => (
            <div key={f.title} className="bg-surface border border-border rounded-2xl p-8">
              <f.icon className="w-6 h-6 text-primary mb-5" />
              <h3 className="text-lg font-semibold mb-2">{f.title}</h3>
              <p className="text-text-muted text-sm leading-relaxed">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="beta" className="py-20 px-6 bg-surface/50 border-y border-border">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl md:text-4xl font-bold mb-4">Now onboarding beta businesses</h2>
          <p className="text-text-muted text-lg leading-relaxed mb-8">
            Our first customers are service-based businesses testing Stone AIO free for
            30 days through a special access link, with a Discord community shaping
            what gets built next. No card required for beta access.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <a href={appAuthUrl("/signup")} className="inline-flex bg-primary text-white px-8 py-3.5 rounded-lg font-medium hover:bg-primary/90 transition-all items-center justify-center gap-2">
              Create your account <ArrowRight className="w-4 h-4" />
            </a>
            {DISCORD_INVITE_URL && (
              <a href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" className="inline-flex bg-surface text-text-main border border-border px-8 py-3.5 rounded-lg font-medium hover:bg-surface-hover transition-colors items-center justify-center gap-2">
                Join the Discord community
              </a>
            )}
          </div>
        </div>
      </section>

      <section id="pricing" className="py-24 px-6 max-w-6xl mx-auto">
        <div className="text-center mb-16">
          <h2 className="text-xs font-semibold text-primary uppercase tracking-widest mb-3">Pricing</h2>
          <p className="text-3xl md:text-4xl font-bold">Simple plans that grow with you</p>
          <p className="text-text-muted mt-4">Start free, or join the beta for 30 days of Complete-level access through a special link — no card. The AI Agent is included on every tier.</p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
          {PLANS.map((plan) => (
            <div key={plan.name} className="bg-surface border border-border rounded-2xl p-8 flex flex-col">
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              <p className="text-sm text-text-muted mt-1 mb-6">{plan.desc}</p>
              <div className="mb-6">
                <span className="text-4xl font-bold">{plan.price}</span>
                <span className="text-text-muted text-sm"> {plan.period}</span>
              </div>
              <ul className="space-y-2.5 text-sm text-text-muted flex-1">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <a href={appAuthUrl("/signup")} className="mt-8 text-center bg-primary text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-all">Start free</a>
            </div>
          ))}
        </div>
      </section>

      <section className="py-20 px-6 text-center border-t border-border">
        <h2 className="text-3xl md:text-4xl font-bold mb-4">Run the customer side of your business in one place</h2>
        <p className="text-text-muted mb-8 text-lg">Start on the free plan, or join the beta with a special access link.</p>
        <a href={appAuthUrl("/signup")} className="inline-flex bg-primary text-white px-8 py-3.5 rounded-lg font-medium hover:bg-primary/90 transition-all items-center justify-center gap-2">
          Start free <ArrowRight className="w-4 h-4" />
        </a>
      </section>

      <footer className="border-t border-border py-8 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-text-muted">
          <div className="flex items-center gap-2">
            <div className="stone-logo w-6 h-6 text-[8px]">S</div>
            <span className="font-medium">Stone AIO</span>
          </div>
          <div className="flex items-center gap-6">
            <Link to="/terms" className="hover:text-text-main transition-colors">Terms</Link>
            <Link to="/privacy" className="hover:text-text-main transition-colors">Privacy</Link>
            <a href={appAuthUrl("/login")} className="hover:text-text-main transition-colors">Log in</a>
          </div>
          <p>© 2026 Stone AIO. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
