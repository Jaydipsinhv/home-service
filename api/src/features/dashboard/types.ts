// ============================================
// Dashboard API Response Types
// ============================================

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

// --- Overview ---

export interface TodayStats {
  totalCalls: number;
  completedCalls: number;
  avgDurationSeconds: number;
  totalCost: number;
  jobsBooked: number;
}

export interface PeriodStats {
  label: string;
  totalCalls: number;
  completedCalls: number;
  bookedCalls: number;
  abandonedCalls: number;
  escalatedCalls: number;
  successRate: number;
  avgDurationSeconds: number;
  totalCost: number;
  costPerCall: number;
  costPerBooking: number;
  jobsBooked: number;
  conversionRate: number;
  activeEntities: number;
  outcomeBreakdown: OutcomeCount[];
}

export interface OverviewResponse {
  today: TodayStats;
  period: PeriodStats;
}

// --- Call Analytics ---

export interface StatusCount {
  status: string;
  count: number;
  percentage: number;
}

export interface TypeCount {
  type: string;
  count: number;
  percentage: number;
}

export interface EntityCount {
  entityId: number;
  entityName: string;
  count: number;
}

export interface DailyCount {
  date: string;
  count: number;
}

export interface HourCount {
  hour: number;
  count: number;
}

export interface DurationBucket {
  bucket: string;
  count: number;
}

export interface CallAnalyticsResponse {
  byStatus: StatusCount[];
  byType: TypeCount[];
  byEntity: EntityCount[];
  volumeOverTime: DailyCount[];
  peakHours: HourCount[];
  durationDistribution: DurationBucket[];
}

// --- Job Analytics ---

export interface JobStatusCount {
  status: string;
  count: number;
}

export interface ServiceTypeCount {
  serviceType: string;
  count: number;
}

export interface BookingTrendDay {
  date: string;
  booked: number;
  failed: number;
}

export interface JobAnalyticsResponse {
  byStatus: JobStatusCount[];
  conversionRate: number;
  topServiceTypes: ServiceTypeCount[];
  bookingTrend: BookingTrendDay[];
}

// --- Cost Analytics ---

export interface CostBreakdown {
  openai: number;
  transcript: number;
  outcome: number;
  deepgram: number;
  elevenlabs: number;
}

export interface CostTrendDay {
  date: string;
  total: number;
  openai: number;
  transcript: number;
  outcome: number;
  deepgram: number;
  elevenlabs: number;
}

export interface CostAnalyticsResponse {
  total: number;
  breakdown: CostBreakdown;
  avgPerCall: number;
  trend: CostTrendDay[];
}

// --- Quality Metrics ---

export interface IntentCount {
  intent: string;
  count: number;
  percentage: number;
}

export interface QualityMetricsResponse {
  intentDistribution: IntentCount[];
  avgTurnsPerCall: number;
  callsWithErrors: number;
  errorRate: number;
}

// --- Recent Calls ---

export interface RecentCallItem {
  id: number;
  callSid: string | null;
  entityName: string;
  callType: string;
  callStatus: string | null;
  callOutcome: string | null;
  callDuration: number;
  totalCost: number;
  intent: string | null;
  customerName: string | null;
  callStart: string | null;
  lastStep: string | null;
  hasSummary: boolean;
  hasTranscript: boolean;
  hasEvents: boolean;
}

// --- Call Detail ---

export interface CallDetailResponse {
  id: number;
  callSid: string | null;
  entityName: string;
  callType: string;
  callStatus: string | null;
  callStart: string | null;
  callEnd: string | null;
  callDuration: number;
  totalCost: number;
  costBreakdown: CostBreakdown;
  summary: string | null;
  capturedData: Record<string, any> | null;
  events: any[] | null;
  hasAudio: boolean;
  hasTranscript: boolean;
}

// --- Recent Jobs ---

export interface RecentJobItem {
  id: number;
  confirmationNumber: string;
  serviceType: string;
  scheduledDate: string;
  scheduledTime: string;
  customerName: string;
  problemDescription: string | null;
  status: string;
  bookedVia: string;
  createdAt: string;
}

// --- Call Outcome ---

export interface OutcomeCount {
  outcome: string;
  count: number;
  percentage: number;
}

// --- Funnel Analytics ---

export interface BookingFunnelData {
  totalCalls: number;
  reachedIntent: number;
  intentBook: number;
  reachedDataCollection: number;
  reachedScheduling: number;
  reachedSlotSelection: number;
  reachedConfirmation: number;
  booked: number;
}

export interface StepAbandonmentItem {
  step: string;
  count: number;
  percentage: number;
}

export interface EscalationStats {
  total: number;
  byReason: { reason: string; count: number }[];
}

export interface EndCallReasonCount {
  reason: string;
  count: number;
  percentage: number;
}

export interface FieldFrictionItem {
  field: string;
  totalRetries: number;
  callsAffected: number;
  avgRetriesPerCall: number;
}

export interface FunnelResponse {
  bookingFunnel: BookingFunnelData;
  stepAbandonment: StepAbandonmentItem[];
  costPerBooking: number;
  escalations: EscalationStats;
  endCallReasons: EndCallReasonCount[];
  fieldFriction: FieldFrictionItem[];
}

// --- Period-over-Period Comparison ---

export interface DeltaMetric {
  value: number;
  percentage: number;
  direction: 'up' | 'down' | 'flat';
}

export interface PeriodChange {
  totalCalls: DeltaMetric;
  completedCalls: DeltaMetric;
  bookedCalls: DeltaMetric;
  successRate: DeltaMetric;
  conversionRate: DeltaMetric;
  avgDurationSeconds: DeltaMetric;
  totalCost: DeltaMetric;
  costPerCall: DeltaMetric;
  costPerBooking: DeltaMetric;
}

// --- Entity Comparison ---

export interface EntityComparisonItem {
  entityId: number;
  entityName: string;
  entityType: string;
  totalCalls: number;
  completedCalls: number;
  bookedCalls: number;
  conversionRate: number;
  avgDurationSeconds: number;
  totalCost: number;
  costPerCall: number;
  costPerBooking: number;
  errorRate: number;
  escalationRate: number;
  failureRate: number;
}

// --- Quality Score (Composite) ---

export interface QualityScore {
  overall: number;
  completionRate: number;
  noEscalationRate: number;
  lowErrorRate: number;
  bookingConversion: number;
  efficiency: number;
}

// --- ROI & Savings Calculator ---

export interface ROIAssumptions {
  humanCostPerCall: number;
  humanCostPerHour: number;
  humanInefficiencyMultiplier: number;
  workingHoursPerDay: number;
}

export interface ROIMetrics {
  aiCostPerCall: number;
  savingsPerCall: number;
  totalSavings: number;
  totalHumanEquivalent: number;
  savingsPercentage: number;
  roiPercentage: number;
  annualProjection: number;
}

export interface ROIVolume {
  totalCalls: number;
  totalAiCost: number;
  hoursHandled: number;
  humanHoursEquivalent: number;
  humanFTEEquivalent: number;
}

export interface ROIResponse {
  assumptions: ROIAssumptions;
  metrics: ROIMetrics;
  volume: ROIVolume;
  period: { startDate: string; endDate: string; daysInPeriod: number };
  change: {
    totalSavings: DeltaMetric;
    savingsPercentage: DeltaMetric;
    roiPercentage: DeltaMetric;
    aiCostPerCall: DeltaMetric;
  };
  previousPeriod: { startDate: string; endDate: string };
}

// --- Investor Summary KPIs ---

export interface InvestorSummaryVolume {
  totalCalls: number;
  completedCalls: number;
  bookedCalls: number;
  activeEntities: number;
}

export interface InvestorSummaryPerformance {
  successRate: number;
  conversionRate: number;
  avgDurationSeconds: number;
}

export interface InvestorSummaryCost {
  totalCost: number;
  avgCostPerCall: number;
  avgCostPerBooking: number;
  savingsVsHuman: number;
}

export interface InvestorSummaryQuality {
  qualityScore: number;
  avgTurnsPerCall: number;
  escalationRate: number;
  errorRate: number;
}

export interface InvestorSummaryResponse {
  volume: InvestorSummaryVolume;
  performance: InvestorSummaryPerformance;
  cost: InvestorSummaryCost;
  quality: InvestorSummaryQuality;
  period: { label: string; startDate: string; endDate: string };
  change: {
    totalCalls: DeltaMetric;
    completedCalls: DeltaMetric;
    bookedCalls: DeltaMetric;
    successRate: DeltaMetric;
    conversionRate: DeltaMetric;
    totalCost: DeltaMetric;
    costPerCall: DeltaMetric;
    qualityScore: DeltaMetric;
  };
  previousPeriod: { startDate: string; endDate: string };
}

// --- Transcript ---

export interface TranscriptResponse {
  callId: number;
  text: string;
  language: string | null;
  duration: number | null;
  segments: any[];
  model: string | null;
  created: string | null;
}
