import { assessChainUpgrade } from './assessor.mjs'
import { defaultFleet, formatUtc8, getFleetOverview } from './chains.mjs'
import { invalid } from './models.mjs'
import { readRuntimeState, updateRuntimeState } from './runtime-store.mjs'

const LEVEL_RANK = { critical: 0, high: 1, info: 2, low: 3 }

export function currentShanghaiClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const get = (type) => parts.find((p) => p.type === type)?.value || '00'
  return {
    ymd: `${get('year')}-${get('month')}-${get('day')}`,
    hhmm: `${get('hour')}:${get('minute')}`,
  }
}

export async function updateScheduleConfig(payload = {}) {
  const enabled = Boolean(payload.enabled)
  const time = String(payload.dailyTimeUtc8 || '09:00').trim()
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw invalid('每日定时时间格式无效，请按 HH:mm 填写（如 09:00）。')
  }
  const mode = payload.mode === 'snapshot' ? 'snapshot' : 'live'
  const state = await updateRuntimeState((draft) => {
    const timeChanged = draft.schedule.dailyTimeUtc8 !== time
    draft.schedule = {
      enabled,
      dailyTimeUtc8: time,
      mode,
      // Reset today's trigger lock if user explicitly changed the target time to test a new slot today
      lastScheduledDate: timeChanged ? '' : draft.schedule.lastScheduledDate || '',
    }
    return draft
  })
  return state.schedule
}

function buildDigestMarkdown(report) {
  const lines = [
    `# 已上币公链升级与充提风险每日巡检报告`,
    `- 巡检时间：${formatUtc8(Date.parse(report.finishedAt))}`,
    `- 触发方式：${report.trigger === 'scheduled' ? `后台定时自动巡检（每日 ${report.scheduledTimeUtc8} UTC+8）` : '人工一键全链巡检'}`,
    `- 数据源模式：${report.mode === 'live' ? 'GitHub 官方源 & 公共主网 RPC 实时联网' : '本地真实采集快照'}`,
    `- 覆盖网络：共 ${report.totalChains} 条已上币公链（需挂起充提 ${report.counts.critical} 条 · 免停滚动热升 ${report.counts.high} 条 · 仅测试网隔离 ${report.counts.info} 条 · 维持现网/拦截候选版 ${report.counts.low} 条）`,
    '',
    '## 一、巡检处置总览表',
    '| 公链 | 现网版本 → 目标版本 | 处置结论 | 主网充提策略 | 执行时间窗 / 关键提示 |',
    '| --- | --- | --- | --- | --- |',
  ]

  for (const item of report.items) {
    lines.push(
      `| ${item.chainName} (${item.symbol}) | \`${item.versionSpan}\` | **${item.verdict}** | ${item.depositPolicy} | ${item.windowUtc8} · ${item.infraAlert} |`,
    )
  }

  const actionable = report.items.filter((i) => i.level === 'critical' || i.level === 'high')
  if (actionable.length > 0) {
    lines.push('', '## 二、今日需推进变更公链明细（附三部门交付单）')
    for (const item of actionable) {
      lines.push(
        '',
        `### ${item.chainName} (${item.symbol}) —— ${item.headline}`,
        item.result.deliverables.srePlan,
        '',
        item.result.deliverables.devChecklist,
        '',
        item.result.deliverables.opsNotice.copyText,
      )
    }
  }

  return lines.join('\n')
}

export async function runFleetPatrol(
  { mode = 'snapshot', engine = 'small', cloud, trigger = 'manual' } = {},
  emit = () => {},
  signal = new AbortController().signal,
  deps = {},
) {
  const state = await readRuntimeState()
  const activeChains = [...defaultFleet, ...(state.customChains || [])]
  const overrides = state.overrides || {}

  // Refresh live heights/releases upfront if mode === 'live' so custom snapshots are warm
  if (mode === 'live') {
    await (deps.getFleetOverview || getFleetOverview)({ mode: 'live' }, signal)
  }

  emit({ type: 'patrol-start', total: activeChains.length, trigger })

  const items = []
  for (let i = 0; i < activeChains.length; i++) {
    const chain = activeChains[i]
    signal.throwIfAborted()
    emit({
      type: 'patrol-progress',
      index: i + 1,
      total: activeChains.length,
      chainId: chain.id,
      chainName: chain.name,
      completed: items.length,
    })

    const assess = deps.assessChainUpgrade || assessChainUpgrade
    const res = await assess(
      {
        chainId: chain.id,
        currentVersion: overrides[chain.id] || chain.currentVersion,
        mode,
        engine,
        cloud,
      },
      (subEv) => {
        if (subEv.type === 'working') {
          emit({
            type: 'working',
            task: `自动巡检 (${i + 1}/${activeChains.length}) ${chain.name} · ${subEv.task}`,
            model: subEv.model,
          })
        }
      },
      signal,
      deps,
    )

    items.push({
      chainId: chain.id,
      chainName: chain.name,
      symbol: chain.symbol,
      verdict: res.verdict,
      level: res.level,
      headline: res.headline,
      versionSpan: res.metrics.versionSpan,
      windowUtc8: res.metrics.windowUtc8,
      depositPolicy: res.metrics.depositPolicy,
      infraAlert: res.metrics.infraAlert,
      suspendRequired: res.deliverables.opsNotice.suspendRequired,
      result: res,
    })
  }

  items.sort((a, b) => (LEVEL_RANK[a.level] ?? 9) - (LEVEL_RANK[b.level] ?? 9))

  const counts = {
    critical: items.filter((i) => i.level === 'critical').length,
    high: items.filter((i) => i.level === 'high').length,
    info: items.filter((i) => i.level === 'info').length,
    low: items.filter((i) => i.level === 'low').length,
  }

  const report = {
    id: 'patrol-' + Date.now(),
    finishedAt: new Date().toISOString(),
    trigger,
    scheduledTimeUtc8: state.schedule.dailyTimeUtc8,
    mode,
    modelUsed: items[0]?.result.modelUsed || 'Qwen3-0.6B',
    totalChains: items.length,
    counts,
    items,
    markdownReport: '',
  }
  report.markdownReport = buildDigestMarkdown(report)

  await updateRuntimeState((draft) => {
    draft.lastPatrol = report
    if (trigger === 'scheduled') {
      draft.schedule.lastScheduledDate = currentShanghaiClock().ymd
    }
    return draft
  })

  return report
}

export function startPatrolScheduler({ isBusy, claimTask, releaseTask }) {
  async function tick() {
    try {
      if (isBusy()) return
      const state = await readRuntimeState()
      const { schedule } = state
      if (!schedule?.enabled) return
      const { ymd, hhmm } = currentShanghaiClock()
      if (schedule.lastScheduledDate === ymd) return
      if (hhmm < schedule.dailyTimeUtc8) return

      claimTask()
      try {
        await updateRuntimeState((draft) => {
          draft.schedule.lastScheduledDate = ymd
          return draft
        })
        await runFleetPatrol(
          { mode: schedule.mode || 'live', engine: 'small', trigger: 'scheduled' },
          () => {},
          AbortSignal.timeout(300_000),
        )
      } finally {
        releaseTask()
      }
    } catch {}
  }

  const timer = setInterval(tick, 20_000)
  timer.unref()
  return () => clearInterval(timer)
}
