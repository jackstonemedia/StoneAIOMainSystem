import { useEffect, useState } from 'react';
import {
  Archive, ArrowRight, Bell, CalendarPlus, Check, Clock, Inbox, Mail, MoreHorizontal,
  Phone, Plus, Reply, Search, Settings2, SlidersHorizontal, Star, Tag, Trash2, UserPlus, Users,
} from 'lucide-react';
import { Button } from '../components/shared/Button';
import {
  AnchoredPopover, CommandPalette, DropdownMenu, RowContextMenu, StoneDialog, StoneTooltip, TooltipGroup,
  type CommandAction,
} from '../components/shared/primitives';

/**
 * PROTOTYPE ONLY (agent/enterprise-component-foundation, not merged,
 * not in nav): Inbox / CRM / Calendar surfaces rebuilt on Base UI
 * primitives via src/components/shared/primitives.tsx, Stone tokens,
 * original sample data. Route: /__prototype/components
 */
export default function ComponentFoundationPrototype() {
  const [last, setLast] = useState('Nothing selected yet — try a menu, right-click a row, or press ⌘K.');
  const [dialog, setDialog] = useState<null | 'assign' | 'event'>(null);
  const [command, setCommand] = useState(false);
  const [stage, setStage] = useState('Estimate sent');
  const act = (label: string) => () => setLast(label);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommand((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const actions: CommandAction[] = [
    { id: 'reply', group: 'Inbox', label: 'Reply to conversation', hint: 'R', icon: <Reply className="h-4 w-4" />, onSelect: act('Command: reply') },
    { id: 'archive', group: 'Inbox', label: 'Archive conversation', hint: 'E', icon: <Archive className="h-4 w-4" />, onSelect: act('Command: archive') },
    { id: 'contact', group: 'CRM', label: 'Create contact', hint: 'C', icon: <UserPlus className="h-4 w-4" />, onSelect: act('Command: create contact') },
    { id: 'stage', group: 'CRM', label: 'Move opportunity stage…', icon: <ArrowRight className="h-4 w-4" />, onSelect: act('Command: move stage') },
    { id: 'event', group: 'Calendar', label: 'New booking', icon: <CalendarPlus className="h-4 w-4" />, onSelect: () => setDialog('event') },
    { id: 'assign', group: 'Calendar', label: 'Assign crew member…', icon: <Users className="h-4 w-4" />, onSelect: () => setDialog('assign') },
  ];

  return (
    <TooltipGroup>
      <div className="theme-inbox-dark min-h-screen bg-[var(--bg)] text-[var(--text-main)]">
        <header className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-3 md:px-6">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-title font-semibold">Component foundation prototype</h1>
            <p className="truncate text-body text-[var(--text-muted)]">Base UI primitives · Stone tokens · Inbox / CRM / Calendar</p>
          </div>
          <StoneTooltip trigger={<Button iconOnly aria-label="Notifications" icon={<Bell className="h-4 w-4" />} />} label="Notifications" />
          <Button icon={<Search className="h-4 w-4" />} onClick={() => setCommand(true)}>
            Commands <kbd className="rounded border border-[var(--border)] px-1 font-mono text-[11px]">⌘K</kbd>
          </Button>
        </header>

        <p aria-live="polite" className="border-b border-[var(--border)] px-4 py-2 text-body text-[var(--text-muted)] md:px-6">
          Last action: <span className="font-medium text-[var(--text-main)]">{last}</span>
        </p>

        <main className="grid gap-4 p-4 md:p-6 lg:grid-cols-3">
          {/* ── Inbox ─────────────────────────────────────────────── */}
          <section aria-label="Inbox prototype" className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
              <Inbox className="h-4 w-4 text-[var(--text-muted)]" aria-hidden />
              <h2 className="flex-1 text-body-lg font-semibold">Inbox</h2>
              <AnchoredPopover
                title="Filter conversations"
                align="end"
                trigger={<Button icon={<SlidersHorizontal className="h-4 w-4" />}>Filter</Button>}
              >
                <div className="w-[240px] space-y-2 text-body">
                  {['Needs reply', 'Mine', 'Unassigned', 'With estimate'].map((f) => (
                    <label key={f} className="flex min-h-[var(--ds-control-h)] cursor-pointer items-center gap-2">
                      <input type="checkbox" className="h-4 w-4 accent-current" defaultChecked={f === 'Needs reply'} /> {f}
                    </label>
                  ))}
                  <Button variant="primary" onClick={act('Inbox filter applied')}>Apply filter</Button>
                </div>
              </AnchoredPopover>
              <DropdownMenu
                label="Inbox view menu"
                trigger={<Button iconOnly aria-label="Inbox view options" icon={<MoreHorizontal className="h-4 w-4" />} />}
                groups={[
                  { label: 'View', items: [
                    { id: 'compact', label: 'Compact rows', checked: true, onSelect: act('View: compact rows') },
                    { id: 'preview', label: 'Show preview', onSelect: act('View: show preview') },
                  ] },
                  { label: 'Data', items: [
                    { id: 'export', label: 'Export conversations', onSelect: act('Export conversations') },
                    { id: 'setup', label: 'Inbox settings', icon: <Settings2 className="h-4 w-4" />, onSelect: act('Inbox settings') },
                  ] },
                ]}
              />
            </div>
            {[
              ['Maya Chen', 'Can we move Thursday’s walkthrough?', '9:41 AM'],
              ['Ridgeview HOA', 'Estimate approved — next steps?', '8:15 AM'],
              ['Tom Alvarez', 'Gate code for Friday', 'Yesterday'],
            ].map(([name, subject, when]) => (
              <RowContextMenu
                key={name}
                label={`Actions for ${name}`}
                groups={[
                  { items: [
                    { id: 'reply', label: 'Reply', hint: 'R', icon: <Reply className="h-4 w-4" />, onSelect: act(`Reply to ${name}`) },
                    { id: 'star', label: 'Star', icon: <Star className="h-4 w-4" />, onSelect: act(`Starred ${name}`) },
                    { id: 'snooze', label: 'Snooze', icon: <Clock className="h-4 w-4" />, children: [
                      { id: 'later', label: 'Later today', onSelect: act(`Snoozed ${name} until later today`) },
                      { id: 'tomorrow', label: 'Tomorrow', onSelect: act(`Snoozed ${name} until tomorrow`) },
                      { id: 'week', label: 'Next week', onSelect: act(`Snoozed ${name} until next week`) },
                    ] },
                    { id: 'tag', label: 'Add tag', icon: <Tag className="h-4 w-4" />, onSelect: act(`Tag ${name}`) },
                  ] },
                  { items: [
                    { id: 'archive', label: 'Archive', hint: 'E', icon: <Archive className="h-4 w-4" />, onSelect: act(`Archived ${name}`) },
                    { id: 'delete', label: 'Delete conversation', danger: true, icon: <Trash2 className="h-4 w-4" />, onSelect: act(`Delete ${name} (prototype — nothing deleted)`) },
                  ] },
                ]}
              >
                <button
                  type="button"
                  onClick={act(`Opened conversation with ${name}`)}
                  className="flex w-full items-baseline gap-2 border-b border-[var(--border)] px-3 py-2.5 text-left hover:bg-[var(--surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-lg font-medium">{name}</span>
                    <span className="block truncate text-body text-[var(--text-muted)]">{subject}</span>
                  </span>
                  <span className="shrink-0 text-caption tabular-nums text-[var(--text-muted)]">{when}</span>
                </button>
              </RowContextMenu>
            ))}
            <p className="px-3 py-2 text-caption text-[var(--text-muted)]">Right-click a conversation for the context menu.</p>
          </section>

          {/* ── CRM ───────────────────────────────────────────────── */}
          <section aria-label="CRM prototype" className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
              <Users className="h-4 w-4 text-[var(--text-muted)]" aria-hidden />
              <h2 className="flex-1 text-body-lg font-semibold">CRM</h2>
              <StoneTooltip trigger={<Button iconOnly aria-label="Call contact" icon={<Phone className="h-4 w-4" />} onClick={act('Call contact')} />} label="Call" hint="⌘⇧C" />
              <StoneTooltip trigger={<Button iconOnly aria-label="Email contact" icon={<Mail className="h-4 w-4" />} onClick={act('Email contact')} />} label="Email" hint="R" />
              <DropdownMenu
                label="Contact actions"
                trigger={<Button icon={<Plus className="h-4 w-4" />}>Actions</Button>}
                groups={[
                  { label: 'Record', items: [
                    { id: 'note', label: 'Add note', hint: 'N', onSelect: act('Add note') },
                    { id: 'task', label: 'Create task', hint: 'T', onSelect: act('Create task') },
                    { id: 'assign', label: 'Assign owner…', onSelect: () => setDialog('assign') },
                  ] },
                  { label: 'Stage', items: ['New lead', 'Estimate sent', 'Booked', 'Won'].map((s) => ({
                    id: s, label: s, checked: stage === s, onSelect: () => { setStage(s); setLast(`Stage moved to ${s}`); },
                  })) },
                ]}
              />
            </div>
            <div className="space-y-3 px-3 py-3 text-body">
              <div>
                <p className="text-title font-semibold">Ridgeview HOA</p>
                <p className="text-[var(--text-muted)]">Exterior repaint · 42 units · Stage: <span className="font-medium text-[var(--text-main)]">{stage}</span></p>
              </div>
              <dl className="grid grid-cols-2 gap-2">
                {[['Value', '$18,400'], ['Owner', 'Unassigned'], ['Last touch', 'Today'], ['Next step', 'Walkthrough Thu']].map(([k, v]) => (
                  <div key={k} className="rounded-[var(--radius-control)] bg-[var(--surface-hover)] px-2.5 py-2">
                    <dt className="text-caption uppercase tracking-[0.06em] text-[var(--text-muted)]">{k}</dt>
                    <dd className="font-medium tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              <AnchoredPopover
                title="Why this stage?"
                trigger={<Button>Stage history</Button>}
              >
                <ol className="w-[260px] space-y-1.5 text-body text-[var(--text-muted)]">
                  <li><Check className="mr-1 inline h-3.5 w-3.5" aria-hidden />Estimate sent — Mon 2:10 PM</li>
                  <li><Check className="mr-1 inline h-3.5 w-3.5" aria-hidden />Walkthrough booked — Fri 9:00 AM</li>
                  <li>Waiting on board approval</li>
                </ol>
              </AnchoredPopover>
            </div>
          </section>

          {/* ── Calendar ──────────────────────────────────────────── */}
          <section aria-label="Calendar prototype" className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--surface)]">
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
              <CalendarPlus className="h-4 w-4 text-[var(--text-muted)]" aria-hidden />
              <h2 className="flex-1 text-body-lg font-semibold">Calendar</h2>
              <DropdownMenu
                label="Calendar view"
                trigger={<Button>Week</Button>}
                groups={[{ label: 'View', items: ['Day', 'Week', 'Month', 'Agenda'].map((v) => ({
                  id: v, label: v, checked: v === 'Week', onSelect: act(`Calendar view: ${v}`),
                })) }]}
              />
              <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setDialog('event')}>New booking</Button>
            </div>
            <div className="space-y-2 px-3 py-3">
              {[
                ['Thu 10:00 AM', 'Walkthrough — Ridgeview HOA', 'Maya Chen'],
                ['Thu 1:30 PM', 'Estimate — Alvarez fence', 'Tom Alvarez'],
                ['Fri 8:00 AM', 'Crew start — Chen exterior', 'Crew A'],
              ].map(([when, title, who]) => (
                <AnchoredPopover
                  key={title}
                  title={title}
                  className="w-[280px]"
                  trigger={
                    <button
                      type="button"
                      className="block w-full rounded-[var(--radius-control)] bg-[var(--surface-hover)] px-3 py-2 text-left hover:opacity-90 focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]"
                    >
                      <span className="block text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">{when}</span>
                      <span className="block truncate text-body-lg font-medium">{title}</span>
                      <span className="block text-body text-[var(--text-muted)]">{who}</span>
                    </button>
                  }
                >
                  <div className="space-y-2 text-body">
                    <p className="text-[var(--text-muted)]">{when} · {who}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={act(`Reschedule ${title}`)}>Reschedule</Button>
                      <Button onClick={act(`Message ${who}`)}>Message</Button>
                      <Button variant="danger" onClick={act(`Cancel ${title} (prototype)`)}>Cancel booking</Button>
                    </div>
                  </div>
                </AnchoredPopover>
              ))}
              <p className="text-caption text-[var(--text-muted)]">Click an event for its popover; Escape closes and returns focus.</p>
            </div>
          </section>
        </main>

        <StoneDialog
          open={dialog === 'assign'}
          onOpenChange={(o) => !o && setDialog(null)}
          title="Assign owner"
          description="The owner gets the next-step reminder. Focus stays inside until you close this."
          footer={<>
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => { setDialog(null); setLast('Owner assigned'); }}>Assign</Button>
          </>}
        >
          <label className="block text-body">
            <span className="mb-1 block font-medium">Team member</span>
            <input autoFocus placeholder="Search teammates…" className="h-[var(--ds-control-h)] w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--bg)] px-3 text-body-lg outline-none focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]" />
          </label>
        </StoneDialog>

        <StoneDialog
          open={dialog === 'event'}
          onOpenChange={(o) => !o && setDialog(null)}
          title="New booking"
          description="Prototype form inside the same modal primitive."
          footer={<>
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => { setDialog(null); setLast('Booking created (prototype)'); }}>Create booking</Button>
          </>}
        >
          <div className="space-y-3 text-body">
            <label className="block">
              <span className="mb-1 block font-medium">Customer</span>
              <input autoFocus placeholder="Name or company" className="h-[var(--ds-control-h)] w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--bg)] px-3 text-body-lg outline-none focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]" />
            </label>
            <label className="block">
              <span className="mb-1 block font-medium">Service</span>
              <input placeholder="Walkthrough, estimate, job…" className="h-[var(--ds-control-h)] w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--bg)] px-3 text-body-lg outline-none focus-visible:outline-2 focus-visible:outline-[var(--ds-focus-ring)]" />
            </label>
          </div>
        </StoneDialog>

        <CommandPalette open={command} onOpenChange={setCommand} actions={actions} />
      </div>
    </TooltipGroup>
  );
}
