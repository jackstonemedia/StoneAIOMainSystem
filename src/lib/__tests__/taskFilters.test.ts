import { describe, it, expect } from 'vitest';
import {
  matchesTaskView,
  taskViewCounts,
  matchesTaskScope,
  matchesAssigneeFilter,
  isOverdueTask,
} from '../taskFilters';

// Fixed "now": Saturday 2026-12-19 12:00 local.
const now = new Date(2026, 11, 19, 12, 0, 0);
const day = (offset: number, hour = 10) => new Date(2026, 11, 19 + offset, hour).toISOString();

const overdue = { status: 'pending', dueDate: day(-2), assigneeId: 'u1' };
const legacyOverdue = { status: 'overdue', dueDate: day(-1), assigneeId: null };
const dueToday = { status: 'pending', dueDate: day(0, 17), assigneeId: 'u2' };
const dueTomorrow = { status: 'pending', dueDate: day(1), assigneeId: 'u1' };
const undated = { status: 'pending', dueDate: null, assigneeId: null };
const completedPast = { status: 'completed', dueDate: day(-3), assigneeId: 'u1' };
const all = [overdue, legacyOverdue, dueToday, dueTomorrow, undated, completedPast];

describe('taskFilters (Unified slice C)', () => {
  it('overdue tasks are visible in Overdue, Due Today, and Upcoming', () => {
    for (const view of ['overdue', 'today', 'upcoming'] as const) {
      expect(matchesTaskView(overdue, view, now)).toBe(true);
      expect(matchesTaskView(legacyOverdue, view, now)).toBe(true);
    }
  });

  it('today is due on/before end of today, not tomorrow, not undated', () => {
    expect(matchesTaskView(dueToday, 'today', now)).toBe(true);
    expect(matchesTaskView(dueTomorrow, 'today', now)).toBe(false);
    expect(matchesTaskView(undated, 'today', now)).toBe(false);
  });

  it('upcoming is the open dated queue; completed never appears', () => {
    expect(matchesTaskView(dueTomorrow, 'upcoming', now)).toBe(true);
    expect(matchesTaskView(undated, 'upcoming', now)).toBe(false);
    expect(matchesTaskView(completedPast, 'upcoming', now)).toBe(false);
    expect(matchesTaskView(completedPast, 'overdue', now)).toBe(false);
    expect(matchesTaskView(completedPast, 'completed', now)).toBe(true);
    expect(isOverdueTask(completedPast, now)).toBe(false);
  });

  it('counts match the lists', () => {
    const counts = taskViewCounts(all, now);
    expect(counts).toEqual({ all: 6, overdue: 2, today: 3, upcoming: 4, completed: 1 });
    for (const view of ['all', 'overdue', 'today', 'upcoming', 'completed'] as const) {
      expect(all.filter((t) => matchesTaskView(t, view, now)).length).toBe(counts[view]);
    }
  });

  it('my/team scope and assignee filter', () => {
    expect(matchesTaskScope(overdue, 'mine', 'u1')).toBe(true);
    expect(matchesTaskScope(overdue, 'mine', 'u2')).toBe(false);
    expect(matchesTaskScope(overdue, 'team', 'u2')).toBe(true);
    expect(matchesTaskScope(overdue, 'mine', null)).toBe(false);
    expect(matchesAssigneeFilter(legacyOverdue, 'unassigned')).toBe(true);
    expect(matchesAssigneeFilter(overdue, 'unassigned')).toBe(false);
    expect(matchesAssigneeFilter(overdue, 'u1')).toBe(true);
    expect(matchesAssigneeFilter(overdue, '')).toBe(true);
  });
});
