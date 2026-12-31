import { useState } from 'react';
import { Plus, CheckCircle2, Circle, Clock, AlertTriangle, RefreshCw, Trash2 } from '../shared/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../ui/Toast';
import { apiFetch } from '../../lib/apiClient';
import { isOverdueTask } from '../../lib/taskFilters';

interface Props { contactId: string; compact?: boolean; autoOpenForm?: boolean; }

const PRIORITY_STYLES: Record<string, string> = {
  high: 'text-[var(--ds-danger)] bg-[var(--ds-danger-bg)] border-transparent',
  medium: 'text-[var(--ds-warning)] bg-[var(--ds-warning-bg)] border-transparent',
  low: 'text-[var(--ds-success)] bg-[var(--ds-success-bg)] border-transparent',
};

export default function ContactTasksTab({ contactId, compact, autoOpenForm }: Props) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(!!autoOpenForm);
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [form, setForm] = useState({ title: '', description: '', dueDate: '', priority: 'medium', type: 'follow_up', appointmentId: '' });

  const { data: tasks = [], isLoading } = useQuery<any[]>({
    queryKey: ['tasks', contactId],
    queryFn: () => apiFetch(`/api/crm/tasks?contactId=${contactId}`).then(r => r.ok ? r.json() : []),
  });

  const { data: appointments = [] } = useQuery<any[]>({
    queryKey: ['appointments', 'contact', contactId],
    queryFn: () => apiFetch(`/api/business/appointments?contactId=${contactId}`).then(r => r.ok ? r.json() : []),
  });

  const createTask = useMutation({
    mutationFn: (data: any) => apiFetch('/api/crm/tasks', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, contactId }),
    }).then(r => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tasks', contactId] }); setShowForm(false); setForm({ title: '', description: '', dueDate: '', priority: 'medium', type: 'follow_up', appointmentId: '' }); toast('success', 'Task created'); },
  });

  const updateTask = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => apiFetch(`/api/crm/tasks/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    }).then(r => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks', contactId] }),
  });

  const deleteTask = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/crm/tasks/${id}`, { method: 'DELETE' }).then(r => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tasks', contactId] }); toast('success', 'Task deleted'); },
  });

  const filtered = tasks.filter(t => filter === 'all' ? true : t.status === filter);
  const overdue = (t: any) => isOverdueTask(t);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-1.5">
          {(['all', 'pending', 'completed'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 py-1 rounded-full text-[12px] font-bold capitalize transition-colors ${filter === f ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)]' : 'bg-bg border border-border text-text-muted hover:text-text-main'}`}>
              {f}
            </button>
          ))}
        </div>
        <button onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] rounded-[var(--radius-control)] text-[12px] font-bold hover:opacity-90 transition-opacity">
          <Plus className="w-3.5 h-3.5" /> New Task
        </button>
      </div>

      {showForm && (
        <div className="bg-bg border border-border rounded-[10px] p-4 space-y-3">
          <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Task title *"
            className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-2 text-[13px] text-text-main focus:outline-none focus:border-[var(--primary)]" />
          <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'grid-cols-3'}`}>
            <div>
              <label className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-1 block">Due Date</label>
              <input type="date" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })}
                className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-1.5 text-[12px] text-text-main focus:outline-none focus:border-[var(--primary)]" />
            </div>
            <div>
              <label className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-1 block">Priority</label>
              <select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}
                className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-1.5 text-[12px] text-text-main focus:outline-none focus:border-[var(--primary)]">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-1 block">Type</label>
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}
                className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-1.5 text-[12px] text-text-main focus:outline-none focus:border-[var(--primary)]">
                <option value="follow_up">Follow Up</option>
                <option value="call">Call</option>
                <option value="email">Email</option>
                <option value="meeting">Meeting</option>
                <option value="demo">Demo</option>
              </select>
            </div>
          </div>
          <div>
            <label className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-1 block">Linked appointment (optional)</label>
            <select value={form.appointmentId} onChange={e => setForm({ ...form, appointmentId: e.target.value })}
              className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-1.5 text-[12px] text-text-main focus:outline-none focus:border-[var(--primary)]">
              <option value="">No appointment</option>
              {appointments.map((a: any) => (
                <option key={a.id} value={a.id}>{a.title} — {new Date(a.startTime).toLocaleDateString()}</option>
              ))}
            </select>
          </div>
          <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Description (optional)"
            className="w-full bg-surface border border-border rounded-[var(--radius-control)] px-3 py-2 text-[12px] text-text-main focus:outline-none focus:border-[var(--primary)] resize-none min-h-[60px]" />
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowForm(false)} className="px-3 py-1.5 text-[12px] font-semibold text-text-muted hover:text-text-main transition-colors">Cancel</button>
            <button 
              onClick={() => {
                const submitData = { ...form, dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : null, appointmentId: form.appointmentId || null };
                createTask.mutate(submitData);
              }} 
              disabled={!form.title || createTask.isPending}
              className="px-4 py-1.5 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent text-[var(--text-main)] rounded-[var(--radius-control)] text-[12px] font-bold hover:opacity-90 disabled:opacity-50 flex items-center gap-1.5">
              {createTask.isPending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null} Create Task
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[1,2,3].map(i => (
            <div key={i} className="flex items-center gap-3 py-3 border-b border-border/50">
              <div className="skeleton w-5 h-5 rounded-full shrink-0" />
              <div className="space-y-1.5 flex-1">
                <div className="skeleton h-3 rounded" style={{ width: `${45 + i * 12}%` }} />
              </div>
              <div className="skeleton h-3 w-16 rounded" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-border rounded-[10px]">
          <CheckCircle2 className="w-10 h-10 mx-auto mb-3 text-text-muted/30" />
          <p className="text-[13px] font-semibold text-text-muted">No {filter !== 'all' ? filter : ''} tasks yet</p>
          <p className="text-[12px] text-text-muted/60 mt-1">Create tasks to keep track of follow-ups</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((task: any) => (
            <div key={task.id} className={`flex items-start gap-3 p-3.5 rounded-[8px] border transition-all group ${task.status === 'completed' ? 'bg-bg/50 border-border/50 opacity-60' : overdue(task) ? 'bg-[var(--ds-danger-bg)] border-transparent' : 'bg-bg border-border hover:border-transparent'}`}>
              <button onClick={() => updateTask.mutate({ id: task.id, data: { status: task.status === 'completed' ? 'pending' : 'completed' } })}
                className="mt-0.5 shrink-0 transition-colors">
                {task.status === 'completed'
                  ? <CheckCircle2 className="w-4.5 h-4.5 text-[var(--ds-success)]" />
                  : <Circle className="w-4.5 h-4.5 text-text-muted hover:text-[var(--text-main)]" />}
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[13px] font-semibold ${task.status === 'completed' ? 'line-through text-text-muted' : 'text-text-main'}`}>{task.title}</span>
                  <span className={`px-1.5 py-0.5 rounded-[4px] text-[10px] font-bold border capitalize ${PRIORITY_STYLES[task.priority] || PRIORITY_STYLES.medium}`}>{task.priority}</span>
                  {overdue(task) && <span className="flex items-center gap-1 text-[10px] font-bold text-[var(--ds-danger)]"><AlertTriangle className="w-3 h-3" /> Overdue</span>}
                </div>
                {task.description && <p className="text-[12px] text-text-muted mt-0.5 truncate">{task.description}</p>}
                {task.appointment?.title && (
                  <div className="text-[11px] text-text-muted mt-1">Appointment: {task.appointment.title}</div>
                )}
                {task.dueDate && (
                  <div className="flex items-center gap-1 mt-1">
                    <Clock className="w-3 h-3 text-text-muted" />
                    <span className="text-[11px] text-text-muted">{new Date(task.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                  </div>
                )}
              </div>
              <button onClick={() => deleteTask.mutate(task.id)} className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity text-text-muted hover:text-[var(--ds-danger)]">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
