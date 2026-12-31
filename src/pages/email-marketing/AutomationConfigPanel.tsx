/**
 * AutomationConfigPanel — the detail panel for the Automation canvas.
 * Select a node to edit its label/description/config; select the Trigger
 * node to edit when the automation fires. All edits land in the canvas
 * nodes / triggerConfig state and are saved by the canvas Save button.
 */
import type { Node } from '@xyflow/react';
import { Button } from '../../components/shared/Button';
import {
  defaultStepConfig,
  defaultTriggerConfig,
  CONDITION_FIELDS,
  CONDITION_OPERATORS,
  UPDATE_FIELDS,
  WAIT_UNITS,
} from '../../lib/automationCanvas';

const inputCls = 'w-full bg-bg border border-border rounded px-3 py-2 text-sm text-text-main';
const labelCls = 'block text-xs font-semibold text-text-muted mb-1';

interface Option {
  id: string;
  label: string;
}

interface Props {
  node: Node | null;
  triggerType: string;
  triggerConfig: Record<string, unknown>;
  onTriggerConfigChange: (patch: Record<string, unknown>) => void;
  onNodeDataChange: (patch: Record<string, unknown>) => void;
  onDeleteNode: () => void;
  onClose: () => void;
  stageOptions: Option[];
  campaignOptions: { id: string; name?: string; title?: string; subject?: string }[];
  pageOptions: { id: string; name: string; slug: string }[];
  listOptions: { id: string; name: string }[];
  memberOptions: Option[];
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block mb-3">
      <span className={labelCls}>{label}</span>
      {children}
    </label>
  );
}

function ConditionFields({
  cfg,
  onChange,
}: {
  cfg: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const field = typeof cfg.field === 'string' ? cfg.field : 'tag';
  const operator = typeof cfg.operator === 'string' ? cfg.operator : 'contains';
  const needsValue = operator !== 'exists' && operator !== 'not_exists';
  return (
    <>
      <Field label="Field">
        <select
          className={inputCls}
          value={field}
          onChange={(e) => onChange({ field: e.target.value })}
        >
          {CONDITION_FIELDS.map((f) => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
      </Field>
      {field === 'customField' && (
        <Field label="Custom field name">
          <input
            className={inputCls}
            value={typeof cfg.customFieldName === 'string' ? cfg.customFieldName : ''}
            onChange={(e) => onChange({ customFieldName: e.target.value })}
            placeholder="e.g. company_size"
          />
        </Field>
      )}
      <Field label="Condition">
        <select
          className={inputCls}
          value={operator}
          onChange={(e) => onChange({ operator: e.target.value })}
        >
          {CONDITION_OPERATORS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </Field>
      {needsValue && (
        <Field label="Value">
          <input
            className={inputCls}
            value={typeof cfg.value === 'string' ? cfg.value : ''}
            onChange={(e) => onChange({ value: e.target.value })}
            placeholder={field === 'tag' ? 'e.g. vip' : 'Value to match'}
          />
        </Field>
      )}
    </>
  );
}

export default function AutomationConfigPanel({
  node,
  triggerType,
  triggerConfig,
  onTriggerConfigChange,
  onNodeDataChange,
  onDeleteNode,
  onClose,
  stageOptions,
  campaignOptions,
  pageOptions,
  listOptions,
  memberOptions,
}: Props) {
  if (!node) {
    return (
      <div className="absolute right-5 top-5 w-80 bg-surface/90 border border-border/60 rounded-2xl shadow-luxury backdrop-blur-md p-4 z-30 text-xs text-text-muted leading-relaxed">
        Select a step on the canvas to configure it — or the Trigger node to set when this automation fires.
      </div>
    );
  }

  const stepType = String((node.data as any)?.stepType || '');
  const isTrigger = stepType === 'TRIGGER';
  const cfg: Record<string, unknown> = isTrigger
    ? {}
    : { ...defaultStepConfig(stepType), ...(((node.data as any)?.config || {}) as Record<string, unknown>) };
  const updateCfg = (patch: Record<string, unknown>) => onNodeDataChange({ config: { ...cfg, ...patch } });

  return (
    <div className="absolute right-5 top-5 bottom-5 w-80 overflow-y-auto bg-surface/95 border border-border/60 rounded-2xl shadow-luxury backdrop-blur-md p-4 z-30">
      <div className="flex items-start justify-between mb-4">
        <div>
          <div className="text-[11px] font-bold text-text-muted uppercase tracking-wider">
            {isTrigger ? 'Trigger' : 'Step'}
          </div>
          <div className="text-text-main font-bold">
            {isTrigger ? 'When this runs' : String((node.data as any)?.label || stepType)}
          </div>
        </div>
        <Button onClick={onClose} className="px-2 py-1 rounded-lg border border-border/60 text-text-muted hover:text-text-main" title="Close panel">
          ✕
        </Button>
      </div>

      {isTrigger ? (
        <>
          <p className="text-xs text-text-muted mb-4 leading-relaxed">
            Trigger: <span className="text-text-main font-semibold">{triggerType.replace(/_/g, ' ')}</span>
            {triggerType === 'MANUAL_ENROLLMENT' && ' — this automation only runs for contacts you enroll by hand.'}
            {triggerType === 'CONTACT_CREATED' && ' — fires for every new contact.'}
          </p>
          {(triggerType === 'TAG_ADDED' || triggerType === 'TAG_REMOVED') && (
            <Field label="Tag">
              <input
                className={inputCls}
                value={typeof triggerConfig.tag === 'string' ? triggerConfig.tag : ''}
                onChange={(e) => onTriggerConfigChange({ tag: e.target.value })}
                placeholder="e.g. vip"
              />
            </Field>
          )}
          {triggerType === 'DEAL_STAGE_CHANGED' && (
            <Field label="Stage">
              <select
                className={inputCls}
                value={typeof triggerConfig.stageId === 'string' ? triggerConfig.stageId : ''}
                onChange={(e) => onTriggerConfigChange({ stageId: e.target.value })}
              >
                <option value="">Any stage</option>
                {stageOptions.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </Field>
          )}
          {(triggerType === 'EMAIL_OPENED' || triggerType === 'EMAIL_LINK_CLICKED') && (
            <Field label="Campaign">
              <select
                className={inputCls}
                value={typeof triggerConfig.campaignId === 'string' ? triggerConfig.campaignId : ''}
                onChange={(e) => onTriggerConfigChange({ campaignId: e.target.value })}
              >
                <option value="">Any campaign</option>
                {campaignOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.name || c.title || c.subject || c.id}</option>
                ))}
              </select>
            </Field>
          )}
          {triggerType === 'DATE_BASED' && (
            <Field label="Date field">
              <select
                className={inputCls}
                value={typeof triggerConfig.dateField === 'string' ? triggerConfig.dateField : 'dateOfBirth'}
                onChange={(e) => onTriggerConfigChange({ dateField: e.target.value })}
              >
                <option value="dateOfBirth">Birthday (contact date of birth)</option>
                <option value="createdAt">Contact created anniversary</option>
              </select>
            </Field>
          )}
          {triggerType === 'FORM_SUBMITTED' && (
            <Field label="Landing page">
              <select
                className={inputCls}
                value={typeof triggerConfig.pageId === 'string' ? triggerConfig.pageId : ''}
                onChange={(e) => onTriggerConfigChange({ pageId: e.target.value })}
              >
                <option value="">Any page</option>
                {pageOptions.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.slug})</option>
                ))}
              </select>
            </Field>
          )}
          {triggerType === 'CUSTOM_FIELD_CHANGED' && (
            <Field label="Custom field name">
              <input
                className={inputCls}
                value={typeof triggerConfig.field === 'string' ? triggerConfig.field : ''}
                onChange={(e) => onTriggerConfigChange({ field: e.target.value })}
                placeholder="e.g. company_size"
              />
            </Field>
          )}
          {triggerType === 'APPOINTMENT_REMINDER' && (
            <Field label="Remind how many hours before?">
              <input
                type="number" min={1} max={72}
                className={inputCls}
                value={typeof triggerConfig.hoursBefore === 'number' ? triggerConfig.hoursBefore : 24}
                onChange={(e) => onTriggerConfigChange({ hoursBefore: Math.min(72, Math.max(1, parseInt(e.target.value, 10) || 24)) })}
              />
            </Field>
          )}
          {triggerType === 'APPOINTMENT_NO_SHOW' && (
            <p className="text-xs text-text-muted mb-4 leading-relaxed">
              Fires when an appointment is marked no-show.
            </p>
          )}
          {{
            APPOINTMENT_BOOKED: 'Fires when an appointment is booked for a contact (manual or public booking).',
            APPOINTMENT_CANCELLED: 'Fires when an appointment is cancelled.',
            DEAL_WON: 'Fires when a deal is marked won. The contact on the deal enters.',
            DEAL_LOST: 'Fires when a deal is marked lost. The contact on the deal enters.',
            TASK_CREATED: 'Fires when a task linked to a contact is created.',
            TASK_COMPLETED: 'Fires when a task linked to a contact is completed.',
            CONVERSATION_REPLY: 'Fires when a contact replies in a conversation. Stop on reply defaults off for this trigger, since the reply is what starts it.',
          }[triggerType] && (
            <p className="text-xs text-text-muted mb-4 leading-relaxed">
              {{
                APPOINTMENT_BOOKED: 'Fires when an appointment is booked for a contact (manual or public booking).',
                APPOINTMENT_CANCELLED: 'Fires when an appointment is cancelled.',
                DEAL_WON: 'Fires when a deal is marked won. The contact on the deal enters.',
                DEAL_LOST: 'Fires when a deal is marked lost. The contact on the deal enters.',
                TASK_CREATED: 'Fires when a task linked to a contact is created.',
                TASK_COMPLETED: 'Fires when a task linked to a contact is completed.',
                CONVERSATION_REPLY: 'Fires when a contact replies in a conversation. Stop on reply defaults off for this trigger, since the reply is what starts it.',
              }[triggerType]}
            </p>
          )}
          <label className="flex items-start gap-2 mb-4 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={triggerConfig.stopOnReply !== false}
              onChange={(e) => onTriggerConfigChange({ stopOnReply: e.target.checked })}
            />
            <span className="text-xs text-text-muted leading-relaxed">
              <span className="text-text-main font-semibold">Stop on reply</span> — a reply exits this
              automation for that contact. Turn off only if it must keep running after replies.
            </span>
          </label>
          <p className="text-[11px] text-text-muted leading-relaxed">
            Trigger settings save with the automation. Change the trigger type itself only when creating a new automation.
          </p>
        </>
      ) : (
        <>
          <Field label="Step name">
            <input
              className={inputCls}
              value={typeof (node.data as any)?.label === 'string' ? (node.data as any).label : ''}
              onChange={(e) => onNodeDataChange({ label: e.target.value })}
            />
          </Field>
          <Field label="Description (optional)">
            <input
              className={inputCls}
              value={typeof (node.data as any)?.description === 'string' ? (node.data as any).description : ''}
              onChange={(e) => onNodeDataChange({ description: e.target.value })}
              placeholder="What this step does"
            />
          </Field>

          {stepType === 'SEND_EMAIL' && (
            <>
              <Field label="Subject">
                <input
                  className={inputCls}
                  value={typeof cfg.subject === 'string' ? cfg.subject : ''}
                  onChange={(e) => updateCfg({ subject: e.target.value })}
                  placeholder="e.g. Welcome, {{firstName}}!"
                />
              </Field>
              <Field label="Body">
                <textarea
                  className={inputCls}
                  rows={6}
                  value={typeof cfg.body === 'string' ? cfg.body : ''}
                  onChange={(e) => updateCfg({ body: e.target.value })}
                  placeholder="Hi {{firstName}}, ..."
                />
              </Field>
              <Field label="From name (optional)">
                <input
                  className={inputCls}
                  value={typeof cfg.fromName === 'string' ? cfg.fromName : ''}
                  onChange={(e) => updateCfg({ fromName: e.target.value })}
                  placeholder="Your business name"
                />
              </Field>
              <p className="text-[11px] text-text-muted leading-relaxed">
                Sent to the enrolled contact from a connected mailbox. Use {'{{firstName}}'}, {'{{email}}'} and other contact fields in the subject and body.
              </p>
            </>
          )}

          {stepType === 'WAIT' && (
            <div className="flex gap-2">
              <div className="flex-1">
                <Field label="Wait">
                  <input
                    className={inputCls}
                    type="number"
                    min={1}
                    value={typeof cfg.amount === 'number' ? cfg.amount : 1}
                    onChange={(e) => updateCfg({ amount: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </Field>
              </div>
              <div className="flex-1">
                <Field label="Unit">
                  <select
                    className={inputCls}
                    value={typeof cfg.unit === 'string' ? cfg.unit : 'days'}
                    onChange={(e) => updateCfg({ unit: e.target.value })}
                  >
                    {WAIT_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
          )}

          {(stepType === 'CONDITION_BRANCH' || stepType === 'GOAL_CHECK') && (
            <>
              <ConditionFields cfg={cfg} onChange={updateCfg} />
              {stepType === 'GOAL_CHECK' && (
                <p className="text-[11px] text-text-muted leading-relaxed">
                  When the condition is met the contact exits the automation (goal met). Otherwise they continue to the next step.
                </p>
              )}
            </>
          )}

          {(stepType === 'ADD_TAG' || stepType === 'REMOVE_TAG') && (
            <Field label="Tag">
              <input
                className={inputCls}
                value={typeof cfg.tag === 'string' ? cfg.tag : ''}
                onChange={(e) => updateCfg({ tag: e.target.value })}
                placeholder="e.g. vip"
              />
            </Field>
          )}

          {stepType === 'UPDATE_FIELD' && (
            <>
              <Field label="Field">
                <select
                  className={inputCls}
                  value={typeof cfg.field === 'string' ? cfg.field : 'firstName'}
                  onChange={(e) => updateCfg({ field: e.target.value })}
                >
                  {UPDATE_FIELDS.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>
              </Field>
              {cfg.field === 'customField' && (
                <Field label="Custom field name">
                  <input
                    className={inputCls}
                    value={typeof cfg.customFieldName === 'string' ? cfg.customFieldName : ''}
                    onChange={(e) => updateCfg({ customFieldName: e.target.value })}
                    placeholder="e.g. company_size"
                  />
                </Field>
              )}
              <Field label="New value">
                <input
                  className={inputCls}
                  value={typeof cfg.value === 'string' ? cfg.value : ''}
                  onChange={(e) => updateCfg({ value: e.target.value })}
                />
              </Field>
            </>
          )}

          {(stepType === 'ADD_TO_LIST' || stepType === 'REMOVE_FROM_LIST') && (
            <Field label="Email list">
              <select
                className={inputCls}
                value={typeof cfg.listId === 'string' ? cfg.listId : ''}
                onChange={(e) => {
                  const list = listOptions.find((l) => l.id === e.target.value);
                  updateCfg({ listId: e.target.value, listName: list?.name || '' });
                }}
              >
                <option value="">Choose a list…</option>
                {listOptions.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
              {listOptions.length === 0 && (
                <p className="text-[11px] text-text-muted mt-1">No email lists yet — create one under Email Marketing → Audience first.</p>
              )}
            </Field>
          )}

          {stepType === 'CREATE_TASK' && (
            <>
              <Field label="Task title">
                <input
                  className={inputCls}
                  value={typeof cfg.title === 'string' ? cfg.title : ''}
                  onChange={(e) => updateCfg({ title: e.target.value })}
                  placeholder="e.g. Call {{firstName}} about their quote"
                />
              </Field>
              <Field label="Details (optional)">
                <textarea
                  className={inputCls}
                  rows={3}
                  value={typeof cfg.description === 'string' ? cfg.description : ''}
                  onChange={(e) => updateCfg({ description: e.target.value })}
                />
              </Field>
              <div className="flex gap-2">
                <div className="flex-1">
                  <Field label="Due in (days)">
                    <input
                      className={inputCls}
                      type="number" min={0} max={365}
                      value={typeof cfg.dueInDays === 'number' ? cfg.dueInDays : 1}
                      onChange={(e) => updateCfg({ dueInDays: Math.min(365, Math.max(0, Number(e.target.value) || 0)) })}
                    />
                  </Field>
                </div>
                <div className="flex-1">
                  <Field label="Priority">
                    <select
                      className={inputCls}
                      value={typeof cfg.priority === 'string' ? cfg.priority : 'medium'}
                      onChange={(e) => updateCfg({ priority: e.target.value })}
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </Field>
                </div>
              </div>
              <Field label="Assign to (optional)">
                <select
                  className={inputCls}
                  value={typeof cfg.assigneeId === 'string' ? cfg.assigneeId : ''}
                  onChange={(e) => updateCfg({ assigneeId: e.target.value })}
                >
                  <option value="">Unassigned</option>
                  {memberOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </Field>
              <p className="text-[11px] text-text-muted leading-relaxed">
                Creates a task on the enrolled contact. {'{{firstName}}'} and other contact fields work in the title and details.
              </p>
            </>
          )}

          {stepType === 'ASSIGN_OWNER' && (
            <Field label="Assign contact to">
              <select
                className={inputCls}
                value={typeof cfg.ownerId === 'string' ? cfg.ownerId : ''}
                onChange={(e) => {
                  const member = memberOptions.find((m) => m.id === e.target.value);
                  updateCfg({ ownerId: e.target.value, ownerName: member?.label || '' });
                }}
              >
                <option value="">Choose a team member…</option>
                {memberOptions.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
            </Field>
          )}

          {stepType === 'INTERNAL_NOTIFICATION' && (
            <>
              <Field label="Notification title">
                <input
                  className={inputCls}
                  value={typeof cfg.title === 'string' ? cfg.title : ''}
                  onChange={(e) => updateCfg({ title: e.target.value })}
                  placeholder="e.g. Hot lead: {{firstName}} replied"
                />
              </Field>
              <Field label="Details (optional)">
                <textarea
                  className={inputCls}
                  rows={3}
                  value={typeof cfg.body === 'string' ? cfg.body : ''}
                  onChange={(e) => updateCfg({ body: e.target.value })}
                />
              </Field>
              <p className="text-[11px] text-text-muted leading-relaxed">
                Shows in the workspace notification bell, linked to the contact. Nothing is emailed.
              </p>
            </>
          )}

          {stepType === 'WEBHOOK_CALL' && (
            <>
              <Field label="URL">
                <input
                  className={inputCls}
                  value={typeof cfg.url === 'string' ? cfg.url : ''}
                  onChange={(e) => updateCfg({ url: e.target.value })}
                  placeholder="https://example.com/hook"
                />
              </Field>
              <Field label="Method">
                <select
                  className={inputCls}
                  value={typeof cfg.method === 'string' ? cfg.method : 'POST'}
                  onChange={(e) => updateCfg({ method: e.target.value })}
                >
                  <option value="POST">POST</option>
                  <option value="GET">GET</option>
                </select>
              </Field>
            </>
          )}

          {stepType === 'EXIT_AUTOMATION' && (
            <p className="text-xs text-text-muted leading-relaxed">
              Exits the automation for this contact. No further steps run for them.
            </p>
          )}

          <Button
            onClick={onDeleteNode}
            className="mt-2 px-3 py-2 rounded-lg border border-[var(--ds-danger-bg)] text-[var(--ds-danger)] text-xs font-semibold hover:bg-[var(--ds-danger-bg)]"
          >
            Delete this step
          </Button>
        </>
      )}
    </div>
  );
}
