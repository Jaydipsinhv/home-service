// Period presets for the period selector
export const PERIOD_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
] as const

export const DEFAULT_PERIOD = '7d'

// Chart color palette (matches CSS variables)
export const CHART_COLORS = {
  blue: '#2563EB',
  emerald: '#059669',
  violet: '#7C3AED',
  amber: '#F59E0B',
  red: '#EF4444',
} as const

export const CHART_COLOR_ARRAY = [
  CHART_COLORS.blue,
  CHART_COLORS.emerald,
  CHART_COLORS.violet,
  CHART_COLORS.amber,
  CHART_COLORS.red,
]

// Status color maps
export const CALL_STATUS_COLORS: Record<string, string> = {
  completed: '#059669',
  failed: '#EF4444',
  busy: '#F59E0B',
  'no-answer': '#737373',
}

export const CALL_OUTCOME_COLORS: Record<string, string> = {
  booked: '#059669',
  rescheduled: '#2563EB',
  cancelled: '#F59E0B',
  checked: '#7C3AED',
  abandoned: '#737373',
  escalated: '#EF4444',
  failed: '#DC2626',
  completed_no_action: '#A3A3A3',
  unknown: '#D4D4D4',
}

export const SEVERITY_COLORS: Record<string, string> = {
  low: '#737373',
  medium: '#F59E0B',
  high: '#EF4444',
  critical: '#DC2626',
}

// Label maps
export const CALL_STATUS_LABELS: Record<string, string> = {
  completed: 'Completed',
  failed: 'Failed',
  busy: 'Busy',
  'no-answer': 'No Answer',
}

export const CALL_OUTCOME_LABELS: Record<string, string> = {
  booked: 'Booked',
  rescheduled: 'Rescheduled',
  cancelled: 'Cancelled',
  checked: 'Checked',
  abandoned: 'Abandoned',
  escalated: 'Escalated',
  failed: 'Failed',
  completed_no_action: 'No Action',
  unknown: 'Unknown',
}

export const CALL_TYPE_LABELS: Record<string, string> = {
  web: 'Web',
  inbound: 'Inbound',
  outbound: 'Outbound',
}

export const INTENT_LABELS: Record<string, string> = {
  BOOK: 'Book',
  RESCHEDULE: 'Reschedule',
  CANCEL: 'Cancel',
  CHECK: 'Check',
  UNKNOWN: 'Unknown',
}

export const PROVIDER_LABELS: Record<string, string> = {
  openai: 'OpenAI',
  elevenlabs: 'ElevenLabs',
  deepgram: 'Deepgram',
  transcript: 'Transcript',
  outcome: 'Post-call',
  booking: 'Booking',
  system: 'System',
}

export const END_CALL_REASON_LABELS: Record<string, string> = {
  // Current values
  completed: 'Completed',
  customer_hangup: 'Customer Hung Up',
  transferred: 'Transferred',
  browser_disconnect: 'Browser Disconnect',
  connection_error: 'Connection Error',
  // Legacy values (pre-rename, for existing DB rows)
  ai_ended: 'Completed',
  farewell_timeout: 'Completed',
  user_hangup: 'Customer Hung Up',
  patient_hangup: 'Customer Hung Up',
}

export const ESCALATION_REASON_LABELS: Record<string, string> = {
  customer_requested_human: 'Customer Requested Human',
  'Repeated validation failures': 'Repeated Validation Failures',
  'Repeated action failures': 'Repeated Action Failures',
  'Too many validation failures for phone': 'Phone Validation Failures',
  'Too many validation failures for first_name': 'Name Validation Failures',
  'Too many validation failures for last_name': 'Name Validation Failures',
  'Too many validation failures for service_address': 'Address Validation Failures',
  // Legacy values
  patient_requested_human: 'Customer Requested Human',
  unknown: 'Unknown',
}

export function getEscalationReasonLabel(reason: string): string {
  if (ESCALATION_REASON_LABELS[reason]) return ESCALATION_REASON_LABELS[reason]
  if (reason.startsWith('Too many validation failures')) return 'Validation Failures'
  return reason.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

export const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  new: 'New Customer',
  returning: 'Returning Customer',
}

export const VOICE_PROVIDER_LABELS: Record<string, string> = {
  openai: 'OpenAI Native',
  elevenlabs: 'ElevenLabs',
  unknown: 'Unknown',
}

export const DAY_OF_WEEK_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const STEP_LABELS: Record<string, string> = {
  greeting: 'Greeting',
  clarify_intent: 'Intent',
  service_type: 'Service Type',
  problem_description: 'Problem Description',
  full_name: 'Full Name',
  first_name: 'First Name',
  last_name: 'Last Name',
  phone: 'Phone',
  service_address: 'Service Address',
  preferred_time: 'Preferred Time',
  slot_selection: 'Slot Selection',
  final_confirmation: 'Confirmation',
  create_job: 'Create Job',
  offer_additional_help: 'Additional Help',
  end_call: 'End Call',
  escalate: 'Escalate',
}
