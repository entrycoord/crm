/**
 * A generic 10-step follow-up flow, as `Automation Flow` returns its
 * `actions` rows: a wait for the prospect, a condition on the outcome, a nested condition that
 * picks the template, a second wait and a call task. It is the longest real flow, so layout and
 * card checks use it as the reference. Customer texts are shortened; the shape is the original.
 */
const row = (idx, step_key, step_type, extra = {}) => ({
  idx,
  step_key,
  step_type,
  action_type: null,
  target: 'trigger',
  output_alias: null,
  params: '{}',
  step_condition: null,
  related_condition: null,
  parent_step: 0,
  branch: '',
  ...extra,
})

const RELATED = JSON.stringify({
  type: 'RelatedNotExists',
  source: 'trigger',
  relationship: 'communications',
  filters: [['sent_or_received', '=', 'Received']],
})

const WAIT_FOR_REPLY = (days) =>
  JSON.stringify({
    event_name: 'crm.prospect_message_received',
    correlation_key: '{{ doc.doctype }}:{{ doc.name }}',
    timeout_value: days,
    timeout_unit: 'Days',
  })

export const FOLLOW_UP_FLOW = [
  row(1, 'clear_flag', 'Action', {
    action_type: 'SetFieldValue',
    params: '{"values": {"followup_mail_on": ""}}',
  }),
  row(2, 'wait_4_days', 'WaitForEvent', { params: WAIT_FOR_REPLY(4) }),
  row(3, 'still_quoted_no_reply', 'If', {
    step_condition:
      'context["event"].get("outcome") == "Timed Out" and doc.status == "Quoted" and not doc.get("followup_off")',
    related_condition: RELATED,
  }),
  row(4, 'is_basic', 'If', {
    step_condition: 'doc.offer_category == "BASIC"',
    parent_step: 3,
    branch: 'If',
  }),
  row(5, 'followup_basic', 'Action', {
    action_type: 'SendCRMEmail',
    params: '{"email_template": "Basic follow-up - Did you get to view it?"}',
    parent_step: 4,
    branch: 'If',
  }),
  row(6, 'followup_premium', 'Action', {
    action_type: 'SendCRMEmail',
    params: '{"email_template": "Premium follow-up - Did you view it?"}',
    parent_step: 4,
    branch: 'Else',
  }),
  row(7, 'flag_followup_sent', 'Action', {
    action_type: 'SetFieldValue',
    params: '{"values": {"followup_mail_on": "{{ frappe.utils.now() }}"}}',
    parent_step: 3,
    branch: 'If',
  }),
  row(8, 'wait_2_days', 'WaitForEvent', { params: WAIT_FOR_REPLY(2) }),
  row(9, 'still_quoted_after_followup', 'If', {
    step_condition:
      'context["event"].get("outcome") == "Timed Out" and doc.status == "Quoted" and doc.get("followup_mail_on")',
    related_condition: RELATED,
  }),
  row(10, 'call_task', 'Action', {
    action_type: 'CreateDocument',
    params: JSON.stringify({
      doctype: 'CRM Task',
      values: {
        title:
          'Phone follow-up - call the customer: {{ doc.lead_name or doc.name }}',
        status: 'Todo',
        priority: 'High',
      },
    }),
    parent_step: 9,
    branch: 'If',
  }),
]
