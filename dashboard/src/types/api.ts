// ─── Common Types ─────────────────────────────────────────────────────────────

export interface DashboardParams {
  period?: string;
  startDate?: string;
  endDate?: string;
  entityId?: string;
}

export interface PaginationParams {
  page?: number;
  limit?: number;
  status?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DeltaMetric {
  value: number;
  percentage: number;
  direction: 'up' | 'down' | 'flat';
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
}

export interface ApiError {
  success: false;
  error: string;
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUser;
  message: string;
}

export interface AuthUser {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  organization_id: number;
  organization_name: string;
  organization_slug: string;
  role_id: number;
  role_name: string;
  is_super_admin: boolean;
  permissions: Record<string, unknown>;
}

// ─── Overview ─────────────────────────────────────────────────────────────────

export interface OverviewData {
  overview: {
    today: {
      totalCalls: number;
      completedCalls: number;
      bookedCalls: number;
      avgDurationSeconds: number;
      totalCost: number;
      jobsBooked: number;
      bookIntentCalls: number;
      cancelIntentCalls: number;
      rescheduleIntentCalls: number;
      successfulCancels: number;
      successfulReschedules: number;
    };
    period: {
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
      outcomeBreakdown: Array<{
        outcome: string;
        count: number;
        percentage: number;
      }>;
      intentBreakdown: {
        book: { total: number; succeeded: number };
        cancel: { total: number; succeeded: number };
        reschedule: { total: number; succeeded: number };
        check: { total: number; succeeded: number };
      };
    };
    change: Record<string, DeltaMetric>;
    previousPeriod: {
      startDate: string;
      endDate: string;
    };
  };
}

// ─── Call Analytics ───────────────────────────────────────────────────────────

export interface CallAnalyticsData {
  calls: {
    byStatus: Array<{ status: string; count: number; percentage: number }>;
    byType: Array<{ type: string; count: number; percentage: number }>;
    byEntity: Array<{ entityId: number; entityName: string; count: number }>;
    volumeOverTime: Array<{ date: string; count: number }>;
    successFailureTrend: Array<{
      date: string;
      total: number;
      successful: number;
      failed: number;
      successRate: number;
    }>;
    peakHours: Array<{ hour: number; count: number }>;
    durationDistribution: Array<{ bucket: string; count: number }>;
    avgDurationByType: Array<{ type: string; avgDuration: number; count: number }>;
    durationByIntent: Array<{ intent: string; callCount: number; avgDuration: number; minDuration: number; maxDuration: number }>;
    durationByOutcome: Array<{ outcome: string; callCount: number; avgDuration: number }>;
    successByHour: Array<{ hour: number; total: number; booked: number; completed: number; bookingRate: number }>;
    successByDayOfWeek: Array<{ dayOfWeek: number; total: number; booked: number; completed: number; bookingRate: number }>;
  };
}

// ─── Recent Calls ────────────────────────────────────────────────────────────

export interface RecentCallItem {
  id: number;
  callSid: string;
  entityName: string;
  callType: string;
  callStatus: string;
  callOutcome: string;
  callDuration: number;
  totalCost: number;
  intent: string;
  customerName: string;
  callStart: string;
  lastStep: string;
  needsEscalation: boolean;
  escalationReason: string | null;
  endCallReason: string | null;
  hasSummary: boolean;
  hasTranscript: boolean;
  hasEvents: boolean;
}

export interface RecentCallsData {
  calls: RecentCallItem[];
  pagination: PaginationMeta;
}

// ─── Call Detail ─────────────────────────────────────────────────────────────

export interface CallEvent {
  type: string;
  ts?: string;
  // step_transition fields
  fromStep?: string;
  toStep?: string;
  reason?: string;
  // turn fields
  step?: string;
  intent?: string;
  src?: string;
  // validation fields
  field?: string;
  value?: string;
  passed?: boolean;
  // function_call fields
  name?: string;
  args?: Record<string, unknown>;
  result?: string;
  // error fields
  category?: string;
  severity?: string;
  message?: string;
}

export interface JobDetail {
  id: number;
  confirmationNumber: string;
  serviceType: string;
  scheduledDate: string;
  scheduledTime: string;
  durationMinutes: number;
  problemDescription: string | null;
  status: string;
  bookedVia: string;
}

export interface OpenAITokenUsage {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
}

export interface CallDetailData {
  call: {
    id: number;
    callSid: string;
    entityName: string;
    callType: string;
    callStatus: string;
    callStart: string;
    callEnd: string;
    callDuration: number;
    totalCost: number;
    costBreakdown: {
      openai: number;
      transcript: number;
      outcome: number;
      deepgram: number;
      elevenlabs: number;
    };
    summary: string | null;
    capturedData: Record<string, string>;
    hasAudio: boolean;
    hasTranscript: boolean;

    // Call metadata
    callIntent: string | null;
    callOutcome: string | null;
    customerType: string | null;
    endCallReason: string | null;
    lastStepReached: string | null;
    flowComplete: boolean;
    actionSuccess: boolean;

    // Session metrics
    turnCount: number;
    errorCount: number;
    totalRetries: number;
    retryFields: Record<string, number> | null;
    needsEscalation: boolean;
    escalationReason: string | null;

    // Token usage
    openaiTokens: OpenAITokenUsage | null;

    // Performance metrics (null for calls before migration 010)
    avgResponseLatencyMs: number | null;
    maxResponseLatencyMs: number | null;
    bargeInCount: number;
    totalFunctionCalls: number;
    avgFunctionCallMs: number | null;
    watchdogRecoveryCount: number;
    elevenLabsReconnectCount: number;
    voiceProvider: string | null;

    // Structured events
    events: {
      stepChanges: CallEvent[];
      errors: CallEvent[];
      dataCaptures: CallEvent[];
      turns: CallEvent[];
      functionCalls: CallEvent[];
    };
  };

  job: JobDetail | null;
}

// ─── Transcript ──────────────────────────────────────────────────────────────

export interface TranscriptData {
  transcript: {
    callId: number;
    text: string;
    language: string;
    duration: number;
    segments: Array<{
      speaker: 'agent' | 'user';
      text: string;
      start: number;
      end: number;
    }>;
    model: string;
    created: string;
  };
}

// ─── Jobs ───────────────────────────────────────────────────────────────────

export interface JobAnalyticsData {
  jobs: {
    byStatus: Array<{ status: string; count: number }>;
    conversionRate: number;
    topServiceTypes: Array<{ serviceType: string; count: number }>;
    bookingTrend: Array<{ date: string; booked: number; failed: number }>;
    bookingLeadDays: Array<{ bucket: string; count: number }>;
  };
}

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
  callId: number | null;
}

export interface RecentJobsData {
  jobs: RecentJobItem[];
  pagination: PaginationMeta;
}

// ─── Funnel ──────────────────────────────────────────────────────────────────

export interface FunnelData {
  funnel: {
    bookingFunnel: {
      totalCalls: number;
      reachedIntent: number;
      intentBook: number;
      reachedDataCollection: number;
      reachedScheduling: number;
      reachedSlotSelection: number;
      reachedConfirmation: number;
      booked: number;
    };
    stepAbandonment: Array<{ step: string; count: number; percentage: number }>;
    costPerBooking: number;
    escalations: {
      total: number;
      byReason: Array<{ reason: string; count: number }>;
    };
    endCallReasons: Array<{ reason: string; count: number; percentage: number }>;
    fieldFriction: Array<{
      field: string;
      totalRetries: number;
      callsAffected: number;
      avgRetriesPerCall: number;
    }>;
  };
}

// ─── Failures ────────────────────────────────────────────────────────────────

export interface FailuresData {
  failures: {
    summary: {
      totalCalls: number;
      totalFailed: number;
      failureRate: number;
      successRate: number;
    };
    trend: Array<{
      date: string;
      total: number;
      successful: number;
      failed: number;
      successRate: number;
      failureRate: number;
    }>;
    failureBreakdown: Array<{ status: string; count: number; percentage: number }>;
    failureByOutcome: Array<{ outcome: string; count: number; percentage: number }>;
    failureByStep: Array<{ step: string; count: number }>;
    endCallReasons: Array<{ reason: string; count: number; percentage: number }>;
    errorSummary: {
      totalErrors: number;
      affectedConversations: number;
      criticalCount: number;
      highCount: number;
      mediumCount: number;
      lowCount: number;
      recoveryRate: number;
    };
    errorsByProvider: Array<{ provider: string; count: number; affectedSessions: number }>;
    topErrors: Array<{ provider: string; errorCode: string; severity: string; count: number }>;
    byCallType: Array<{
      type: string;
      total: number;
      successful: number;
      failed: number;
      successRate: number;
      failureRate: number;
    }>;
    failedCalls: Array<{
      id: number;
      callSid: string;
      entityName: string;
      callType: string;
      callStatus: string;
      callOutcome: string;
      callDuration: number;
      callStart: string;
      intent: string;
      lastStepReached: string;
      errorCount: number;
      errors: Array<{
        category: string;
        severity: string;
        message: string;
      }>;
    }>;
    pagination: PaginationMeta;
  };
}

// ─── Costs ───────────────────────────────────────────────────────────────────

export interface CostAnalyticsData {
  costs: {
    total: number;
    breakdown: {
      openai: number;
      transcript: number;
      outcome: number;
      deepgram: number;
      elevenlabs: number;
    };
    avgPerCall: number;
    trend: Array<{
      date: string;
      total: number;
      openai: number;
      transcript: number;
      outcome: number;
      deepgram: number;
      elevenlabs: number;
    }>;
    byIntent: Array<{
      intent: string;
      callCount: number;
      totalCost: number;
      avgCost: number;
      bookings: number;
    }>;
  };
}

// ─── Quality ─────────────────────────────────────────────────────────────────

export interface QualityMetricsData {
  quality: {
    qualityScore: {
      overall: number;
      completionRate: number;
      noEscalationRate: number;
      lowErrorRate: number;
      bookingConversion: number;
      efficiency: number;
    };
    intentDistribution: Array<{ intent: string; count: number; percentage: number }>;
    customerTypeSplit: {
      new: number;
      returning: number;
    };
    avgTurnsPerCall: number;
    callsWithErrors: number;
    errorRate: number;
    totalEscalations: number;
    escalationRate: number;
    escalationReasons: Array<{ reason: string; count: number }>;
    conversionByCustomerType: Array<{
      customerType: string;
      totalCalls: number;
      booked: number;
      abandoned: number;
      bookingRate: number;
      avgDuration: number;
      avgCost: number;
    }>;
    retryOutcomeCorrelation: Array<{
      retryBucket: string;
      totalCalls: number;
      booked: number;
      abandoned: number;
      bookingRate: number;
      avgDuration: number;
    }>;
  };
}

// ─── Errors ──────────────────────────────────────────────────────────────────

export interface ErrorAnalyticsData {
  errors: {
    summary: {
      totalErrors: number;
      affectedConversations: number;
      criticalCount: number;
      highCount: number;
      mediumCount: number;
      lowCount: number;
      recoveryRate: number;
    };
    byProvider: Array<{ provider: string; count: number; affectedSessions: number }>;
    topErrors: Array<{
      provider: string;
      errorCode: string;
      severity: string;
      count: number;
    }>;
    trend: Array<{
      date: string;
      openai: number;
      elevenlabs: number;
      deepgram: number;
      booking: number;
      system: number;
    }>;
    affectedConversations: Array<{
      sessionId: string;
      callHistoryId: number;
      callStart: string;
      duration: number;
      outcome: string;
      lastStep: string;
      errorCount: number;
      providers: string[];
      errorCodes: string[];
      maxSeverity: string;
    }>;
    pagination: PaginationMeta;
  };
}

// ─── Entities ────────────────────────────────────────────────────────────────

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

export interface EntitiesCompareData {
  entities: EntityComparisonItem[];
}

// ─── ROI ─────────────────────────────────────────────────────────────────────

export interface ROIData {
  roi: {
    assumptions: {
      humanCostPerCall: number;
      humanCostPerHour: number;
      humanInefficiencyMultiplier: number;
      workingHoursPerDay: number;
    };
    metrics: {
      aiCostPerCall: number;
      savingsPerCall: number;
      totalSavings: number;
      totalHumanEquivalent: number;
      savingsPercentage: number;
      roiPercentage: number;
      annualProjection: number;
    };
    volume: {
      totalCalls: number;
      totalAiCost: number;
      hoursHandled: number;
      humanHoursEquivalent: number;
      humanFTEEquivalent: number;
    };
    period: {
      startDate: string;
      endDate: string;
      daysInPeriod: number;
    };
    change: Record<string, DeltaMetric>;
    previousPeriod: {
      startDate: string;
      endDate: string;
    };
  };
}

// ─── Performance ────────────────────────────────────────────────────

export interface PerformanceData {
  performance: {
    latency: {
      avgMs: number;
      worstMs: number;
      callsWithData: number;
      trend: Array<{ date: string; avgLatencyMs: number; maxLatencyMs: number; callCount: number }>;
      byProvider: Array<{ provider: string; callCount: number; avgLatencyMs: number; avgCost: number }>;
    };
    bargeIn: {
      totalBargeIns: number;
      callsWithBargeIn: number;
      bargeInRate: number;
      trend: Array<{ date: string; avgBargeIns: number; totalBargeIns: number; callCount: number }>;
      byOutcome: Array<{ outcome: string; avgBargeIns: number; callCount: number }>;
    };
    reliability: {
      totalCalls: number;
      watchdogRecoveries: number;
      callsWithRecovery: number;
      watchdogRecoveryRate: number;
      elReconnects: number;
      avgFunctionCallsPerCall: number;
      avgFunctionCallMs: number;
      functionCallTrend: Array<{ date: string; avgFunctionCalls: number; avgFunctionCallMs: number; callCount: number }>;
    };
    change: Record<string, DeltaMetric>;
    previousPeriod: { startDate: string; endDate: string };
  };
}

// ─── Summary (Investor) ─────────────────────────────────────────────────────

export interface SummaryData {
  summary: {
    volume: {
      totalCalls: number;
      completedCalls: number;
      bookedCalls: number;
      activeEntities: number;
    };
    performance: {
      successRate: number;
      conversionRate: number;
      avgDurationSeconds: number;
    };
    cost: {
      totalCost: number;
      avgCostPerCall: number;
      avgCostPerBooking: number;
      savingsVsHuman: number;
    };
    quality: {
      qualityScore: number;
      avgTurnsPerCall: number;
      escalationRate: number;
      errorRate: number;
    };
    period: {
      label: string;
      startDate: string;
      endDate: string;
    };
    change: Record<string, DeltaMetric>;
    previousPeriod: {
      startDate: string;
      endDate: string;
    };
  };
}
