/**
 * One definition of task views, shared by the Tasks page and the
 * dashboard Tasks widget (Unified slice C). Before this, each surface
 * invented its own: the page's Today/Upcoming hid overdue tasks
 * entirely, and the widget's Today showed every pending task.
 *
 * Definitions (local day boundaries, matching the Today queue API,
 * which counts dueDate <= endOfToday as "due today"):
 * - open:      status is not 'completed' (seed rows may carry the
 *              legacy stored status 'overdue' — still open).
 * - overdue:   open and due before the start of today.
 * - today:     open and due on or before the end of today — overdue
 *              tasks stay visible here, they are today's work.
 * - upcoming:  open and dated — the whole scheduled queue, overdue
 *              first when sorted by due date. Overdue tasks stay
 *              visible here too instead of vanishing.
 * - completed: status 'completed'.
 * - all:       everything.
 */

export type TaskView = 'all' | 'overdue' | 'today' | 'upcoming' | 'completed';

export interface FilterableTask {
  status?: string | null;
  dueDate?: string | Date | null;
  assigneeId?: string | null;
}

export function isOpenTask(task: FilterableTask): boolean {
  return task.status !== 'completed';
}

function dueTime(task: FilterableTask): number | null {
  if (!task.dueDate) return null;
  const t = new Date(task.dueDate).getTime();
  return Number.isNaN(t) ? null : t;
}

export function startOfDay(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfDay(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d;
}

export function isOverdueTask(task: FilterableTask, now: Date = new Date()): boolean {
  const due = dueTime(task);
  return isOpenTask(task) && due !== null && due < startOfDay(now).getTime();
}

export function isDueTodayTask(task: FilterableTask, now: Date = new Date()): boolean {
  const due = dueTime(task);
  return (
    isOpenTask(task) &&
    due !== null &&
    due >= startOfDay(now).getTime() &&
    due <= endOfDay(now).getTime()
  );
}

export function matchesTaskView(task: FilterableTask, view: TaskView, now: Date = new Date()): boolean {
  const due = dueTime(task);
  switch (view) {
    case 'all':
      return true;
    case 'completed':
      return task.status === 'completed';
    case 'overdue':
      return isOverdueTask(task, now);
    case 'today':
      // Overdue included: work that slipped is still due today.
      return isOpenTask(task) && due !== null && due <= endOfDay(now).getTime();
    case 'upcoming':
      // The scheduled queue: every open dated task, overdue included.
      return isOpenTask(task) && due !== null;
  }
}

export function taskViewCounts<T extends FilterableTask>(
  tasks: T[],
  now: Date = new Date(),
): Record<TaskView, number> {
  return {
    all: tasks.length,
    overdue: tasks.filter((t) => matchesTaskView(t, 'overdue', now)).length,
    today: tasks.filter((t) => matchesTaskView(t, 'today', now)).length,
    upcoming: tasks.filter((t) => matchesTaskView(t, 'upcoming', now)).length,
    completed: tasks.filter((t) => matchesTaskView(t, 'completed', now)).length,
  };
}

/** 'mine' = assigned to the current user; 'team' = everyone. */
export type TaskScope = 'mine' | 'team';

export function matchesTaskScope(
  task: FilterableTask,
  scope: TaskScope,
  currentUserId: string | null | undefined,
): boolean {
  if (scope === 'team') return true;
  if (!currentUserId) return false;
  return task.assigneeId === currentUserId;
}

/** Assignee filter: '' = all, 'unassigned', or a member user id. */
export function matchesAssigneeFilter(task: FilterableTask, assigneeFilter: string): boolean {
  if (!assigneeFilter) return true;
  if (assigneeFilter === 'unassigned') return !task.assigneeId;
  return task.assigneeId === assigneeFilter;
}
