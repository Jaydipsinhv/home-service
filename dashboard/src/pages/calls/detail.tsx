import { useState, useEffect } from 'react'
import { useCallDetail, useCallTranscript, useCallAudioUrl } from '@/hooks/use-calls'
import { PageHeader } from '@/components/layout/page-header'
import { ChartCard } from '@/components/shared/chart-card'
import { KpiCard } from '@/components/shared/kpi-card'
import { StatRow } from '@/components/shared/stat-row'
import { BarChart } from '@/components/charts/bar-chart'
import { PageSkeleton } from '@/components/shared/loading-skeleton'
import { ErrorDisplay } from '@/components/shared/error-boundary'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { cn, formatCurrency, formatDuration, formatDateTime, formatNumber, formatDate } from '@/lib/utils'
import {
  CALL_STATUS_LABELS,
  CALL_OUTCOME_LABELS,
  CALL_TYPE_LABELS,
  INTENT_LABELS,
  STEP_LABELS,
  PROVIDER_LABELS,
  END_CALL_REASON_LABELS,
  CUSTOMER_TYPE_LABELS,
  CHART_COLORS,
  VOICE_PROVIDER_LABELS,
  getEscalationReasonLabel,
} from '@/lib/constants'
import {
  Clock, RotateCcw, AlertTriangle, DollarSign,
  ArrowRight, CheckCircle2, XCircle,
  Volume2, MessageSquare, Zap,
  PhoneForwarded, Loader2,
} from 'lucide-react'
import type { CallEvent } from '@/types/api'

// ─── Audio Player ─────────────────────────────────────────────────────────────

function AudioPlayer({ callId, hasAudio }: { callId: number; hasAudio: boolean }) {
  const [channel, setChannel] = useState<'combined' | 'user' | 'ai'>('combined')
  const { data: audioUrl, isLoading, error } = useCallAudioUrl(callId, channel)

  // Cleanup object URLs on unmount or channel change
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl)
    }
  }, [audioUrl])

  if (!hasAudio) {
    return (
      <div className="flex items-center gap-2 py-8 justify-center text-sm text-muted-foreground">
        <Volume2 className="h-4 w-4" />
        No audio recording available
      </div>
    )
  }

  return (
    <div>
      <Tabs value={channel} onValueChange={(v) => setChannel(v as typeof channel)}>
        <TabsList className="mb-3">
          <TabsTrigger value="combined">Combined</TabsTrigger>
          <TabsTrigger value="user">Customer</TabsTrigger>
          <TabsTrigger value="ai">Agent</TabsTrigger>
        </TabsList>
        <TabsContent value={channel}>
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading audio...
            </div>
          ) : error ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Failed to load audio</p>
          ) : audioUrl ? (
            <audio controls className="w-full" src={audioUrl} preload="metadata" />
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ─── Events Timeline ──────────────────────────────────────────────────────────

function EventsTimeline({ events }: {
  events: {
    stepChanges: CallEvent[];
    errors: CallEvent[];
    dataCaptures: CallEvent[];
    turns: CallEvent[];
    functionCalls: CallEvent[];
  }
}) {
  // Merge all events and sort by timestamp
  const allEvents = [
    ...events.stepChanges.map(e => ({ ...e, _kind: 'step' as const })),
    ...events.errors.map(e => ({ ...e, _kind: 'error' as const })),
    ...events.dataCaptures.map(e => ({ ...e, _kind: 'capture' as const })),
    ...events.turns.map(e => ({ ...e, _kind: 'turn' as const })),
    ...events.functionCalls.map(e => ({ ...e, _kind: 'function' as const })),
  ].sort((a, b) => {
    const tsA = a.ts || ''
    const tsB = b.ts || ''
    return tsA.localeCompare(tsB)
  })

  if (allEvents.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No events recorded</p>
  }

  return (
    <div className="max-h-[400px] overflow-y-auto pr-2 space-y-1.5">
      {allEvents.map((event, i) => {
        let icon: React.ReactNode
        let colorClass: string
        let description: string

        switch (event._kind) {
          case 'step':
            icon = <ArrowRight className="h-3.5 w-3.5" />
            colorClass = 'text-blue-500 bg-blue-50'
            description = `${STEP_LABELS[event.fromStep || ''] || event.fromStep || '?'} → ${STEP_LABELS[event.toStep || ''] || event.toStep || '?'}`
            break
          case 'error':
            icon = <AlertTriangle className="h-3.5 w-3.5" />
            colorClass = 'text-red-500 bg-red-50'
            description = `[${event.severity || 'error'}] ${event.category || ''}: ${event.message || 'Unknown error'}`
            break
          case 'capture':
            icon = <CheckCircle2 className="h-3.5 w-3.5" />
            colorClass = 'text-emerald-500 bg-emerald-50'
            description = `Captured ${STEP_LABELS[event.field || ''] || event.field || 'unknown'}: ${capitalize(event.value || '')}`
            break
          case 'turn':
            icon = <MessageSquare className="h-3.5 w-3.5" />
            colorClass = 'text-neutral-500 bg-neutral-50'
            description = `Customer message at ${STEP_LABELS[event.step || ''] || event.step || '?'}${event.src ? ` (via ${event.src})` : ''}`
            break
          case 'function':
            icon = <Zap className="h-3.5 w-3.5" />
            colorClass = 'text-violet-500 bg-violet-50'
            description = `${event.name || 'function'}()`
            break
        }

        return (
          <div key={i} className="flex items-start gap-2.5 py-1">
            <div className={`mt-0.5 flex shrink-0 items-center justify-center rounded-full p-1 ${colorClass}`}>
              {icon}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-foreground">{description}</p>
              {event.ts && (
                <p className="text-[11px] text-muted-foreground">
                  {new Date(event.ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}
                </p>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function capitalize(str: string): string {
  if (!str) return str
  return str.charAt(0).toUpperCase() + str.slice(1)
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export function CallDetailPage({ id }: { id: number }) {
  const { data, isLoading, error, refetch } = useCallDetail(id)
  const { data: transcriptData, isLoading: transcriptLoading } = useCallTranscript(id)

  if (isLoading) return <PageSkeleton />
  if (error) return <ErrorDisplay error={error} onRetry={() => refetch()} />
  if (!data) return null

  const { call, job } = data

  // Cost breakdown for chart
  const costBreakdownArray = Object.entries(call.costBreakdown)
    .filter(([_, value]) => value > 0)
    .map(([key, value]) => ({
      name: PROVIDER_LABELS[key] || key,
      value,
    }))

  // Token usage for chart
  const tokenChartData = call.openaiTokens
    ? [
        { name: 'Input', value: call.openaiTokens.input_tokens },
        { name: 'Output', value: call.openaiTokens.output_tokens },
      ]
    : []

  // Captured data (filter out internal keys and objects)
  const capturedDataEntries = Object.entries(call.capturedData || {})
    .filter(([key, value]) => !key.startsWith('_') && typeof value !== 'object')

  // Retry breakdown
  const retryEntries = call.retryFields
    ? Object.entries(call.retryFields).filter(([_, count]) => count > 0)
    : []

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <PageHeader
        title={`Call #${call.id}`}
        description={`${call.entityName} - ${formatDateTime(call.callStart)}`}
      />

      {/* Escalation Banner */}
      {call.needsEscalation && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          <PhoneForwarded className="h-4 w-4 text-red-500 shrink-0" />
          <p className="text-sm font-medium text-red-700">
            Escalation Required{call.escalationReason ? `: ${getEscalationReasonLabel(call.escalationReason)}` : ''}
          </p>
        </div>
      )}

      {/* Badge Row */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="text-xs">
          {CALL_STATUS_LABELS[call.callStatus] || call.callStatus}
        </Badge>
        <Badge variant="outline" className="text-xs">
          {CALL_TYPE_LABELS[call.callType] || call.callType}
        </Badge>
        {call.callIntent && (
          <Badge variant="secondary" className="text-xs">
            {INTENT_LABELS[call.callIntent] || call.callIntent}
          </Badge>
        )}
        {call.callOutcome && (
          <Badge
            variant={call.callOutcome === 'booked' ? 'default' : call.callOutcome === 'failed' ? 'destructive' : 'secondary'}
            className="text-xs"
          >
            {CALL_OUTCOME_LABELS[call.callOutcome] || call.callOutcome}
          </Badge>
        )}
        {call.customerType && (
          <Badge variant="outline" className="text-xs">
            {CUSTOMER_TYPE_LABELS[call.customerType] || call.customerType}
          </Badge>
        )}
        {call.endCallReason && (
          <Badge variant="outline" className="text-xs">
            {END_CALL_REASON_LABELS[call.endCallReason] || call.endCallReason}
          </Badge>
        )}
        <Badge variant={call.flowComplete ? 'default' : 'destructive'} className="text-xs">
          {call.flowComplete ? 'Flow Complete' : 'Flow Incomplete'}
        </Badge>
      </div>

      {/* KPI Row */}
      <StatRow columns={4}>
        <KpiCard
          title="Duration"
          value={formatDuration(call.callDuration)}
          icon={Clock}
        />
        <KpiCard
          title="Turns"
          value={formatNumber(call.turnCount)}
          icon={MessageSquare}
        />
        <KpiCard
          title="Retries"
          value={formatNumber(call.totalRetries)}
          icon={RotateCcw}
          className={call.totalRetries > 3 ? 'border-amber-200 bg-amber-50/50' : undefined}
        />
        <KpiCard
          title="Total Cost"
          value={formatCurrency(call.totalCost)}
          icon={DollarSign}
        />
      </StatRow>

      {/* Audio + Session Info */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Audio Recording">
          <AudioPlayer callId={call.id} hasAudio={call.hasAudio} />
        </ChartCard>

        <ChartCard title="Session Info">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Call SID</span>
              <span className="text-xs font-mono text-foreground">{call.callSid}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Started</span>
              <span className="text-sm text-foreground">{formatDateTime(call.callStart)}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Ended</span>
              <span className="text-sm text-foreground">{formatDateTime(call.callEnd)}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Last Step</span>
              <span className="text-sm text-foreground">{STEP_LABELS[call.lastStepReached || ''] || call.lastStepReached || '-'}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border py-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Errors</span>
              <span className={`text-sm font-medium ${call.errorCount > 0 ? 'text-red-500' : 'text-foreground'}`}>{call.errorCount}</span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Action Success</span>
              {call.actionSuccess
                ? <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                : <XCircle className="h-4 w-4 text-muted-foreground" />
              }
              </div>
            </div>
          </ChartCard>
      </div>

      {/* Performance Metrics (only shown if data exists) */}
      {(call.avgResponseLatencyMs != null || call.voiceProvider) && (
        <ChartCard title="Performance Metrics">
          <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
            {call.voiceProvider && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Voice Provider</dt>
                <dd className="mt-1">
                  <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400">
                    {VOICE_PROVIDER_LABELS[call.voiceProvider] || call.voiceProvider}
                  </span>
                </dd>
              </div>
            )}
            {call.avgResponseLatencyMs != null && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Avg Latency</dt>
                <dd className={cn("mt-1 text-sm font-medium",
                  call.avgResponseLatencyMs < 500 ? 'text-emerald-600' :
                  call.avgResponseLatencyMs < 1000 ? 'text-amber-600' : 'text-red-600'
                )}>
                  {call.avgResponseLatencyMs}ms
                </dd>
              </div>
            )}
            {call.maxResponseLatencyMs != null && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Max Latency</dt>
                <dd className={cn("mt-1 text-sm font-medium",
                  call.maxResponseLatencyMs < 500 ? 'text-emerald-600' :
                  call.maxResponseLatencyMs < 1000 ? 'text-amber-600' : 'text-red-600'
                )}>
                  {call.maxResponseLatencyMs}ms
                </dd>
              </div>
            )}
            {call.bargeInCount > 0 && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Barge-Ins</dt>
                <dd className="mt-1 text-sm font-medium text-foreground">{call.bargeInCount}</dd>
              </div>
            )}
            {call.totalFunctionCalls > 0 && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Function Calls</dt>
                <dd className="mt-1 text-sm font-medium text-foreground">
                  {call.totalFunctionCalls}
                  {call.avgFunctionCallMs != null && (
                    <span className="ml-1 text-xs text-muted-foreground">({call.avgFunctionCallMs}ms avg)</span>
                  )}
                </dd>
              </div>
            )}
            {call.watchdogRecoveryCount > 0 && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Watchdog Recoveries</dt>
                <dd className="mt-1">
                  <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">
                    {call.watchdogRecoveryCount}
                  </span>
                </dd>
              </div>
            )}
            {call.elevenLabsReconnectCount > 0 && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">EL Reconnects</dt>
                <dd className="mt-1">
                  <span className={cn(
                    "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
                    call.elevenLabsReconnectCount > 2
                      ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
                  )}>
                    {call.elevenLabsReconnectCount}
                  </span>
                </dd>
              </div>
            )}
          </div>
        </ChartCard>
      )}

      {/* Job Booked */}
      {job && (
        <ChartCard title="Job Booked">
          <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-border py-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Confirmation</span>
                <span className="text-sm font-medium text-foreground">{job.confirmationNumber}</span>
              </div>
              <div className="flex items-center justify-between border-b border-border py-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Service Type</span>
                <span className="text-sm font-medium text-foreground">{job.serviceType}</span>
              </div>
              <div className="flex items-center justify-between border-b border-border py-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Date & Time</span>
                <span className="text-sm font-medium text-foreground">
                  {formatDate(job.scheduledDate)} at {job.scheduledTime}
                </span>
              </div>
            </div>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-border py-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Duration</span>
                <span className="text-sm font-medium text-foreground">{job.durationMinutes} min</span>
              </div>
              {job.problemDescription && (
                <div className="flex items-center justify-between border-b border-border py-1.5">
                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Problem</span>
                  <span className="text-sm font-medium text-foreground">{capitalize(job.problemDescription)}</span>
                </div>
              )}
              <div className="flex items-center justify-between border-b border-border py-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</span>
                <Badge variant="outline" className="text-xs capitalize">{job.status}</Badge>
              </div>
            </div>
          </div>
        </ChartCard>
      )}

      {/* Cost Breakdown + Token Usage */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Cost Breakdown" subtitle={`Total: ${formatCurrency(call.totalCost)}`}>
          {costBreakdownArray.length > 0 ? (
            <BarChart
              data={costBreakdownArray}
              xKey="name"
              yKey="value"
              color={CHART_COLORS.blue}
              height={200}
              layout="horizontal"
              formatY={(v) => `$${v.toFixed(3)}`}
            />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No cost data available</p>
          )}
        </ChartCard>

        <ChartCard
          title="Token Usage"
          subtitle={call.openaiTokens ? `Total: ${formatNumber(call.openaiTokens.total_tokens)}` : undefined}
        >
          {tokenChartData.length > 0 ? (
            <BarChart
              data={tokenChartData}
              xKey="name"
              yKey="value"
              color={CHART_COLORS.violet}
              height={200}
              layout="horizontal"
              formatY={(v) => formatNumber(v)}
            />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No token data available</p>
          )}
        </ChartCard>
      </div>

      {/* Events Timeline */}
      <ChartCard title="Events Timeline" subtitle={`${
        (call.events.stepChanges?.length || 0) +
        (call.events.errors?.length || 0) +
        (call.events.dataCaptures?.length || 0) +
        (call.events.turns?.length || 0) +
        (call.events.functionCalls?.length || 0)
      } events`}>
        <EventsTimeline events={call.events} />
      </ChartCard>

      {/* Retry Breakdown (conditional) */}
      {retryEntries.length > 0 && (
        <ChartCard title="Retry Breakdown" subtitle="Fields that required multiple attempts">
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 sm:grid-cols-3">
            {retryEntries.map(([field, count]) => (
              <div key={field} className="flex items-center justify-between border-b border-border py-1.5">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {STEP_LABELS[field] || field}
                </span>
                <span className="text-sm font-medium text-amber-600">{count}</span>
              </div>
            ))}
          </div>
        </ChartCard>
      )}

      {/* Captured Data + Summary */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard title="Captured Data">
          {capturedDataEntries.length > 0 ? (
            <div className="space-y-2">
              {capturedDataEntries.map(([key, value]) => (
                <div key={key} className="flex items-start justify-between border-b border-border py-1.5 last:border-0">
                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{key.replace(/_/g, ' ')}</span>
                  <span className="text-sm text-foreground text-right max-w-[60%]">{capitalize(String(value ?? ''))}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No data captured</p>
          )}
        </ChartCard>

        <ChartCard title="Summary">
          {call.summary ? (
            <p className="text-sm leading-relaxed text-foreground">{call.summary}</p>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No summary available</p>
          )}
        </ChartCard>
      </div>

      {/* Transcript */}
      {call.hasTranscript && (
        <ChartCard title="Transcript">
          {transcriptLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading transcript...
            </div>
          ) : transcriptData?.transcript?.segments ? (
            <div className="space-y-3 max-h-[500px] overflow-y-auto pr-2">
              {transcriptData.transcript.segments.map((segment, i) => (
                <div
                  key={i}
                  className={`flex gap-3 ${segment.speaker === 'agent' ? '' : 'flex-row-reverse'}`}
                >
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${
                      segment.speaker === 'agent'
                        ? 'bg-blue-50 text-blue-600'
                        : 'bg-neutral-100 text-neutral-600'
                    }`}
                  >
                    {segment.speaker}
                  </span>
                  <p
                    className={`rounded-lg px-3 py-2 text-sm ${
                      segment.speaker === 'agent'
                        ? 'bg-blue-50 text-foreground'
                        : 'bg-neutral-50 text-foreground'
                    }`}
                  >
                    {segment.text}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">No transcript available</p>
          )}
        </ChartCard>
      )}
    </div>
  )
}
