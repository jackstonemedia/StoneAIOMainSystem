/**
 * trigger.crm_event — CRM event trigger node.
 * Entry point for CRM events (contact created, deal stage changed, etc.).
 */
import { NodeImplementation, NodeExecuteResult } from '../node-runner.js';
import { WorkflowItem, ExecutionContext, NodeConfigField } from '../../../../src/types/automation.js';

export const triggerCrmEvent: NodeImplementation = {
  type: 'trigger.crm_event',
  category: 'trigger',
  displayName: 'CRM Event',
  description: 'Run workflow when a CRM event occurs (contact created, deal updated, etc.)',
  iconName: 'zap',
  color: '#8B5CF6',
  outputHandles: [{ id: 'default', label: 'Event', color: '#8B5CF6' }],
  configSchema: [
    // Trigger honesty (Tier 2 fix 14 + Unified Slice B): only events with
    // a real emit site are offered. 'Review Received' stays out (no review
    // source; the event declaration was deleted in Slice B). 'Form
    // Submitted' is back IN: capture/landing/funnel submits emit
    // form.submitted today, so the old removal reason no longer holds.
    { key: 'eventType', label: 'Event Type', type: 'select', required: true, options: [
      { label: 'Contact Created', value: 'contact.created' },
      { label: 'Contact Updated', value: 'contact.updated' },
      { label: 'Contact Deleted', value: 'contact.deleted' },
      { label: 'Tag Added', value: 'contact.tag_added' },
      { label: 'Tag Removed', value: 'contact.tag_removed' },
      { label: 'Deal Created', value: 'deal.created' },
      { label: 'Deal Updated', value: 'deal.updated' },
      { label: 'Deal Stage Changed', value: 'deal.stage_changed' },
      { label: 'Deal Won', value: 'deal.won' },
      { label: 'Deal Lost', value: 'deal.lost' },
      { label: 'Form Submitted', value: 'form.submitted' },
      { label: 'Appointment Booked', value: 'appointment.booked' },
      { label: 'Appointment Cancelled', value: 'appointment.cancelled' },
      { label: 'Appointment Completed', value: 'appointment.completed' },
      { label: 'Appointment No-Show', value: 'appointment.no_show' },
      { label: 'Task Created', value: 'task.created' },
      { label: 'Task Completed', value: 'task.completed' },
      { label: 'Conversation Reply Received', value: 'conversation.message_received' },
      { label: 'Campaign Email Opened', value: 'campaign.opened' },
      { label: 'Campaign Link Clicked', value: 'campaign.clicked' },
    ]},
    { key: 'pipelineId', label: 'Pipeline ID', type: 'text', advanced: true,
      placeholder: 'Leave empty to match all pipelines',
      description: 'Only trigger for events in this specific pipeline.' },
    { key: 'stageId', label: 'Stage ID', type: 'text', advanced: true,
      placeholder: 'Leave empty to match all stages',
      description: 'Only trigger for events involving this specific stage.' },
    { key: 'tagName', label: 'Tag Name', type: 'text', advanced: true,
      placeholder: 'Leave empty to match all tags',
      description: 'Only trigger when this specific tag is involved.' },
  ] as NodeConfigField[],
  async execute(_config: Record<string, unknown>, _items: WorkflowItem[], context: ExecutionContext): Promise<NodeExecuteResult> {
    // The trigger emitter sends triggerData structured as:
    //   { event: 'contact.created', entityType: 'contact', eventType: 'created', data: { ...payload } }
    // We preserve this structure so downstream expressions like $trigger.data.email resolve correctly.
    const triggerData = context.triggerData as Record<string, unknown> || {};

    const output: WorkflowItem[] = [{
      json: {
        event: triggerData.event ?? triggerData.eventType ?? 'unknown',
        entityType: triggerData.entityType ?? '',
        eventType: triggerData.eventType ?? '',
        data: triggerData.data ?? triggerData,
        occurredAt: new Date().toISOString(),
      },
    }];

    return { output };
  },
};
