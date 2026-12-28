import type { Msg } from './common'

export type Engine = 'small' | 'hybrid' | 'deep' | 'cloud'
export type Cloud = { base: string; model: string; key: string; confirmed?: boolean }
export type Settings = { engine: Engine; cloud: Cloud }

export const names: Record<Engine, string> = {
  small: '本机 Qwen3-0.6B',
  hybrid: '本机双模型',
  deep: '本机 Qwen3-8B',
  cloud: '外接 API',
}

export type Status = {
  small: boolean
  deep: { ready: boolean; installed: boolean; reason: string; cpuOnly?: boolean }
}

export type Telemetry = {
  height: number
  hash?: string
  timestamp?: string
  blockTimeSec: number
  rpc?: string
  live?: boolean
}

export type Urgency = 'critical' | 'high' | 'info' | 'normal' | 'low'

export type FleetRow = {
  id: string
  custom?: boolean
  name: string
  symbol: string
  client: string
  repo: string
  assets: string
  currentVersion: string
  versionOptions: string[]
  nodes: string
  dualActive: boolean
  confirmations: number
  customEntrypoint: boolean
  healthProbe: string
  testnetSandbox: string
  kind: 'evm' | 'solana' | 'btc' | 'aptos' | 'starknet'
  primaryVendor?: string
  backupVendor?: string
  explorerName?: string
  explorerBlockUrl?: string
  latestTag: string
  latestFeedTag: string
  latestPublishedAt: string
  latestLink: string
  stableBehindCount: number
  blockedPrereleaseTags: string[]
  lagLabel: string
  urgency: Urgency
  telemetry: Telemetry
  sourceMode: 'snapshot' | 'live'
  liveError?: string
}

export type CatalogEntry = {
  id: string
  name: string
  zanGroup: string
  symbol: string
  client: string
  repo: string
  currentVersion: string
  kind: string
  rpcUrl: string
  explorerBlockUrl: string
  confirmations: number
  primaryVendor: string
  backupVendor: string
  assets: string
  alreadyAdded?: boolean
  zanSupported?: boolean
  zanStatus?: string
}

export type CatalogResponse = {
  syncedAt: string
  live: boolean
  zanTotalNetworks: number
  chainstackOverall: string
  catalog: CatalogEntry[]
}

export type ScheduleConfig = {
  enabled: boolean
  dailyTimeUtc8: string
  mode: 'snapshot' | 'live'
  lastScheduledDate?: string
}

export type PatrolItem = {
  chainId: string
  chainName: string
  symbol: string
  verdict: string
  level: 'critical' | 'high' | 'info' | 'low'
  headline: string
  versionSpan: string
  windowUtc8: string
  depositPolicy: string
  infraAlert: string
  suspendRequired: boolean
  result: AssessmentResult
}

export type PatrolReport = {
  id: string
  finishedAt: string
  trigger: 'manual' | 'scheduled'
  scheduledTimeUtc8: string
  mode: 'snapshot' | 'live'
  modelUsed: string
  totalChains: number
  counts: { critical: number; high: number; info: number; low: number }
  items: PatrolItem[]
  markdownReport: string
}

export type FleetOverview = {
  capturedAt: string
  mode: 'snapshot' | 'live'
  overrides?: Record<string, string>
  schedule: ScheduleConfig
  lastPatrol: PatrolReport | null
  fleet: FleetRow[]
  status: Status
}

export type StepFact = {
  label: string
  value: string
  detail: string
  tone?: 'ok' | 'warn'
}

export type ReleaseQuote = {
  tag: string
  link?: string
  topic: string
  quote: string
}

export type AssessmentStep = {
  id: string
  title: string
  by: string
  sourceUrl?: string
  sourceLabel?: string
  facts: StepFact[]
  quotes: ReleaseQuote[]
}

export type AgentDecision = {
  round: number
  model: string
  optionCount: number
  options: string[]
  chosen: string
  ms: number
  isFinal?: boolean
}

export type OpsNotice = {
  suspendRequired: boolean
  title: string
  windowUtc8: string
  affectedAssets: string
  reason: string
  zhBody: string
  enBody: string
  copyText: string
}

export type AiInsight = {
  model: string
  changeSummary: string
  reasoning: string
  vendorAsk: string
  walletImpact: string
}

export type AskReply = {
  question: string
  answer: string
  model: string
  ms: number
  releaseSpan: string
  sourceMode: 'snapshot' | 'live'
}

export type AssessmentResult = {
  evaluatedAt: string
  mode: 'snapshot' | 'live'
  customMode: boolean
  chain: {
    id: string
    name: string
    symbol: string
    client: string
    repo: string
    assets: string
    nodes: string
    confirmations: number
    currentVersion: string
    targetVersion: string
  }
  verdict: string
  modelVerdict: string
  level: 'critical' | 'high' | 'info' | 'low'
  headline: string
  focus: string
  citedIds: string[]
  architectNote: string
  aiInsight?: AiInsight
  suggestedQuestions?: string[]
  filteredNoteReason: string
  guardrail: string
  stopBy: string
  modelUsed: string
  inferenceCalls: number
  metrics: {
    versionSpan: string
    windowUtc8: string
    depositPolicy: string
    infraAlert: string
  }
  steps: AssessmentStep[]
  decisions: AgentDecision[]
  findings: {
    stepId: string
    title: string
    summary: string
    quotes: ReleaseQuote[]
    sourceUrl?: string
    sourceLabel?: string
  }[]
  deliverables: {
    srePlan: string
    devChecklist: string
    opsNotice: OpsNotice
  }
}

export type StreamEvent = Msg & {
  steps?: AssessmentStep[]
  decisions?: AgentDecision[]
  result?: AssessmentResult
  patrol?: PatrolReport
  index?: number
  total?: number
  chainId?: string
  chainName?: string
}

export async function consume(r: Response, update: (item: StreamEvent) => void) {
  if (!r.body) throw Error('本地服务未返回数据。')
  const stream = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let tail = '',
    done = false
  while (true) {
    const chunk = await stream.read()
    if (chunk.done) break
    const lines = (tail + chunk.value).split('\n')
    tail = lines.pop()!
    for (const line of lines) {
      if (!line.trim()) continue
      const e = JSON.parse(line)
      if (e.type === 'error') throw Error(e.error)
      if (e.type === 'end') done = true
      update(e)
    }
  }
  if (!done) throw Error('本轮评估数据流中断，已保留收到的取证步骤。')
}
