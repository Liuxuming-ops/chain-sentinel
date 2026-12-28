import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  Clock,
  Cpu,
  FilePlus2,
  Globe,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  CopyButton,
  Dialog,
  Download,
  ErrorBox,
  fmtDate,
  Guide,
  Header,
  Loading,
  post,
  Reset,
  Select,
  Source,
  Track,
  useQuery,
  useWork,
} from './common'
import { OrbitScene } from './OrbitScene'
import { Config } from './Settings'
import { TrajectoryFlow, type DocKey } from './TrajectoryFlow'
import {
  consume,
  names,
  type AgentDecision,
  type AskReply,
  type AssessmentResult,
  type AssessmentStep,
  type CatalogEntry,
  type CatalogResponse,
  type FleetOverview,
  type FleetRow,
  type PatrolReport,
  type ScheduleConfig,
  type Settings,
} from './types'

type ModalKind = 'config' | 'guide' | 'custom' | 'add-chain' | 'schedule' | null

function formatExportMarkdown(res: AssessmentResult) {
  return [
    `# ${res.headline}`,
    `- 评估时间：${fmtDate(res.evaluatedAt)}`,
    `- 数据来源：${res.customMode ? '突发通知 / 供应商邮件输入' : res.mode === 'live' ? 'GitHub + ZAN/Chainstack + 主网 RPC 实时联网' : '本地真实采集快照'}`,
    `- 推理引擎：${res.modelUsed}（共 ${res.inferenceCalls} 次结构化推理，模型原判：${res.modelVerdict}，生效结论：${res.verdict}）`,
    `- 版本跨度：${res.metrics.versionSpan}`,
    `- 时间窗口：${res.metrics.windowUtc8}`,
    `- 充提策略：${res.metrics.depositPolicy}`,
    `- 供应商状态：${res.metrics.infraAlert}`,
    res.guardrail ? `- 安全护栏：${res.guardrail}` : '',
    res.aiInsight?.changeSummary ? `- AI 原文变更提炼：${res.aiInsight.changeSummary}` : '',
    res.aiInsight?.reasoning || res.architectNote
      ? `- AI 充提风控推理：${res.aiInsight?.reasoning || res.architectNote}`
      : '',
    '',
    '## 一、节点供应商确认与切流单 (ZAN / Chainstack)',
    res.deliverables.srePlan,
    '',
    '## 二、钱包研发兼容核对项 (Wallet Dev)',
    res.deliverables.devChecklist,
    '',
    '## 三、运营对外充提公告核定 (Ops)',
    res.deliverables.opsNotice.copyText,
    '',
    '## 四、AI Agent 取证轨迹',
    ...res.decisions.map(
      (d) =>
        `- Round ${d.round}: 候选 ${d.optionCount} 项 [${d.options.join(' / ')}] → 选中「${d.chosen}」 (${d.model}, ${d.ms}ms)`,
    ),
    `- 终止说明：${res.stopBy}`,
  ]
    .filter(Boolean)
    .join('\n')
}

const emptyNewChain = {
  presetId: '',
  name: '',
  symbol: '',
  client: '',
  repo: '',
  rpcUrl: '',
  explorerBlockUrl: '',
  currentVersion: '',
  confirmations: '20',
  assets: '',
  kind: 'evm',
  primaryVendor: 'ZAN',
  backupVendor: 'Chainstack',
}

export default function App() {
  const { data, setData, error } = useQuery<FleetOverview>('/api/fleet')
  const work = useWork()
  const syncWork = useWork()
  const chainWork = useWork()

  const [mode, setMode] = useState<'snapshot' | 'live'>('snapshot')
  const [overrides, setOverrides] = useState<Record<string, string>>({})

  // Progressive disclosure states
  const [expandedChainId, setExpandedChainId] = useState<string>('')
  const [openStepId, setOpenStepId] = useState<string | null>(null)
  const [openDoc, setOpenDoc] = useState<DocKey | null>(null)

  const [resultsById, setResultsById] = useState<Record<string, AssessmentResult>>({})
  const [patrol, setPatrol] = useState<PatrolReport | null>(null)

  const [settings, setSettings] = useState<Settings>({
    engine: 'small',
    cloud: { base: 'https://api.deepseek.com', model: 'deepseek-chat', key: '', confirmed: false },
  })
  const [modal, setModal] = useState<ModalKind>(null)

  // Live streaming state during assessment / patrol
  const [workingText, setWorkingText] = useState('')
  const [runningChainId, setRunningChainId] = useState('')
  const [liveSteps, setLiveSteps] = useState<AssessmentStep[]>([])
  const [liveDecisions, setLiveDecisions] = useState<AgentDecision[]>([])

  // Emergency notice / vendor email calculator modal state
  const [customChainId, setCustomChainId] = useState('eth')
  const [customTag, setCustomTag] = useState('v1.18.0')
  const [customText, setCustomText] = useState('')
  const [customByChain, setCustomByChain] = useState<Record<string, { tag: string; text: string } | undefined>>({})

  // Contextual Ask-AI Copilot state per chain
  const askWork = useWork()
  const [askInputByChain, setAskInputByChain] = useState<Record<string, string>>({})
  const [askHistoryByChain, setAskHistoryByChain] = useState<Record<string, AskReply[]>>({})
  const [askingChainId, setAskingChainId] = useState('')

  // Zero-code add chain & live synced mainstream catalog state
  const [newChain, setNewChain] = useState(emptyNewChain)
  const [catalogData, setCatalogData] = useState<CatalogResponse | null>(null)
  const [catalogSyncing, setCatalogSyncing] = useState(false)

  // Daily schedule modal state
  const [scheduleDraft, setScheduleDraft] = useState<ScheduleConfig>({
    enabled: true,
    dailyTimeUtc8: '09:00',
    mode: 'live',
  })

  useEffect(() => {
    if (!data) return
    if (data.overrides) setOverrides(data.overrides)
    if (data.schedule) setScheduleDraft(data.schedule)
    if (data.lastPatrol && !patrol) {
      setPatrol(data.lastPatrol)
      const map: Record<string, AssessmentResult> = {}
      for (const item of data.lastPatrol.items) {
        map[item.chainId] = item.result
      }
      setResultsById((prev) => ({ ...map, ...prev }))
    }
  }, [data])

  async function loadCatalog(syncMode: 'snapshot' | 'live') {
    setCatalogSyncing(true)
    try {
      const r = await fetch(`/api/catalog?mode=${syncMode}`)
      if (r.ok) {
        const res = (await r.json()) as CatalogResponse
        setCatalogData(res)
        // Auto-select first available chain if form is blank
        const firstAvail = res.catalog.find((c) => !c.alreadyAdded)
        if (firstAvail && !newChain.name) {
          applyCatalogEntry(firstAvail)
        }
      }
    } finally {
      setCatalogSyncing(false)
    }
  }

  function applyCatalogEntry(entry: CatalogEntry) {
    setNewChain({
      presetId: entry.id,
      name: entry.name,
      symbol: entry.symbol,
      client: entry.client,
      repo: entry.repo,
      rpcUrl: entry.rpcUrl,
      explorerBlockUrl: entry.explorerBlockUrl,
      currentVersion: entry.currentVersion,
      confirmations: String(entry.confirmations),
      assets: entry.assets,
      kind: entry.kind,
      primaryVendor: entry.primaryVendor,
      backupVendor: entry.backupVendor,
    })
  }

  const counts = useMemo(() => {
    const fleet = data?.fleet || []
    return {
      critical: fleet.filter((r) => r.urgency === 'critical').length,
      high: fleet.filter((r) => r.urgency === 'high').length,
      rest: fleet.filter((r) => r.urgency !== 'critical' && r.urgency !== 'high').length,
    }
  }, [data])

  if (!data) return <Loading error={error} />

  const busy = work.busy || syncWork.busy || chainWork.busy || askWork.busy
  const hasOverrides = Object.keys(overrides).length > 0
  const activeSchedule = data.schedule || scheduleDraft

  async function refreshFleet(nextMode: 'snapshot' | 'live', nextOverrides: Record<string, string>) {
    await syncWork.run(async (signal) => {
      const res = await post('/api/fleet', { mode: nextMode, overrides: nextOverrides }, signal)
      const next = (await res.json()) as FleetOverview
      setData(next)
      setMode(nextMode)
    })
  }

  function handleVersionChange(row: FleetRow, nextVer: string) {
    const nextOverrides = { ...overrides, [row.id]: nextVer }
    setOverrides(nextOverrides)
    setResultsById((prev) => {
      const copy = { ...prev }
      delete copy[row.id]
      return copy
    })
    void refreshFleet(mode, nextOverrides)
  }

  function resetOverrides() {
    setOverrides({})
    setResultsById({})
    void refreshFleet(mode, {})
  }

  function toggleRow(chainId: string) {
    if (expandedChainId === chainId) {
      setExpandedChainId('')
      return
    }
    setExpandedChainId(chainId)
    setOpenStepId(null)
    setOpenDoc(null)
  }

  function runAssessment(chainId: string, customPayload?: { tag: string; text: string }) {
    if (settings.engine === 'cloud' && (!settings.cloud.key || !settings.cloud.confirmed)) {
      work.clear()
      setModal('config')
      return
    }
    setExpandedChainId(chainId)
    setRunningChainId(chainId)
    setOpenStepId(null)
    setOpenDoc(null)
    setLiveSteps([])
    setLiveDecisions([])
    setWorkingText('读取供应商线路台账并启动 AI 轨迹取证…')
    setCustomByChain((prev) => ({ ...prev, [chainId]: customPayload }))
    if (customPayload) setModal(null)

    void work.run(async (signal) => {
      const res = await post(
        '/api/assess',
        {
          chainId,
          currentVersion: overrides[chainId],
          mode,
          custom: customPayload,
          engine: settings.engine,
          cloud: settings.engine === 'cloud' ? settings.cloud : undefined,
        },
        signal,
      )
      await consume(res, (ev) => {
        if (ev.type === 'working') {
          setWorkingText(`${ev.model} · ${ev.task}`)
        } else if (ev.type === 'progress') {
          if (ev.steps) setLiveSteps(ev.steps)
          if (ev.decisions) setLiveDecisions(ev.decisions)
        } else if (ev.type === 'end' && ev.result) {
          const finalRes = ev.result
          setResultsById((prev) => ({ ...prev, [chainId]: finalRes }))
          setOpenDoc(finalRes.deliverables.opsNotice.suspendRequired ? 'ops' : null)
        }
      })
      setRunningChainId('')
    })
  }

  function submitAskQuestion(chainId: string, rawQuestion: string) {
    const q = rawQuestion.trim()
    if (!q || busy) return
    if (settings.engine === 'cloud' && (!settings.cloud.key || !settings.cloud.confirmed)) {
      askWork.clear()
      setModal('config')
      return
    }
    setAskingChainId(chainId)
    const prevTurns = askHistoryByChain[chainId] || []
    void askWork.run(async (signal) => {
      try {
        const res = await post(
          '/api/ask',
          {
            chainId,
            currentVersion: overrides[chainId],
            mode,
            custom: customByChain[chainId],
            question: q,
            history: prevTurns.map((t) => ({ q: t.question, a: t.answer })),
            engine: settings.engine,
            cloud: settings.engine === 'cloud' ? settings.cloud : undefined,
          },
          signal,
        )
        const reply = (await res.json()) as AskReply
        setAskHistoryByChain((prev) => ({ ...prev, [chainId]: [...(prev[chainId] || []), reply] }))
        setAskInputByChain((prev) => ({ ...prev, [chainId]: '' }))
      } finally {
        setAskingChainId('')
      }
    })
  }

  function runFullPatrol() {
    if (settings.engine === 'cloud' && (!settings.cloud.key || !settings.cloud.confirmed)) {
      work.clear()
      setModal('config')
      return
    }
    setLiveSteps([])
    setLiveDecisions([])
    setWorkingText(`正在自动巡检全部 ${data?.fleet.length || 7} 条已上币网络…`)

    void work.run(async (signal) => {
      const res = await post(
        '/api/patrol',
        {
          mode,
          engine: settings.engine,
          cloud: settings.engine === 'cloud' ? settings.cloud : undefined,
        },
        signal,
      )
      await consume(res, (ev) => {
        if (ev.type === 'patrol-progress') {
          setRunningChainId(ev.chainId || '')
          setWorkingText(`自动巡检 (${ev.index}/${ev.total}) · ${ev.chainName}`)
        } else if (ev.type === 'working') {
          setWorkingText(`${ev.model} · ${ev.task}`)
        } else if (ev.type === 'end' && ev.patrol) {
          setPatrol(ev.patrol)
          const map: Record<string, AssessmentResult> = {}
          for (const item of ev.patrol.items) {
            map[item.chainId] = item.result
          }
          setResultsById(map)
          if (ev.patrol.items[0]) {
            setExpandedChainId(ev.patrol.items[0].chainId)
            setOpenStepId(null)
            setOpenDoc(null)
          }
        }
      })
      setRunningChainId('')
    })
  }

  async function handleAddChainSubmit() {
    await chainWork.run(async (signal) => {
      const res = await post(
        '/api/chains',
        {
          action: 'add',
          mode,
          id: newChain.presetId || undefined,
          ...newChain,
          confirmations: Number(newChain.confirmations || 15),
        },
        signal,
      )
      const next = (await res.json()) as FleetOverview
      setData(next)
      setNewChain(emptyNewChain)
      setModal(null)
    })
  }

  async function handleRemoveChain(chainId: string) {
    await chainWork.run(async (signal) => {
      const res = await post('/api/chains', { action: 'remove', chainId, mode }, signal)
      const next = (await res.json()) as FleetOverview
      setData(next)
      if (expandedChainId === chainId) setExpandedChainId('')
    })
  }

  async function handleSaveSchedule() {
    await chainWork.run(async (signal) => {
      const res = await post('/api/schedule', scheduleDraft, signal)
      const { schedule } = (await res.json()) as { schedule: ScheduleConfig }
      if (data) setData({ ...data, schedule })
      setModal(null)
    })
  }

  function fillFutureForkSample() {
    const ethRow = data?.fleet.find((r) => r.id === 'eth')
    const baseHeight = ethRow?.telemetry.height || 26650844
    const targetBlock = baseHeight + 3600
    setCustomChainId('eth')
    setCustomTag('v1.18.0')
    setCustomText(
      `[项目方突发硬分叉预告] Osaka Hardfork Mainnet Release (v1.18.0)\n` +
        `All mainnet nodes must upgrade before block ${targetBlock}.\n` +
        `Nodes on an older version stop following the chain at block ${targetBlock} as the fork ID changes.\n` +
        `- RPC: eth_getBlockReceipts includes state-gas fields after activation.`,
    )
  }

  function fillVendorMaintenanceEmailSample() {
    setCustomChainId('polygon')
    setCustomTag('v2.13.1')
    setCustomText(
      `[ZAN Node Service Maintenance Notice]\n` +
        `ZAN will perform a rolling performance & security hotfix upgrade (v2.13.1) on Polygon PoS Mainnet RPC clusters.\n` +
        `There is no consensus hardfork and Mainnet block finality is unaffected.\n` +
        `Fix a P2P txpool deadlock issue under heavy burst traffic. Dual-provider failover clients experience zero downtime.`,
    )
  }

  return (
    <>
      <Header
        busy={busy}
        guide={() => setModal('guide')}
        tools={
          <>
            <div className="switch" role="group" aria-label="数据源模式">
              <button
                type="button"
                disabled={busy}
                aria-pressed={mode === 'snapshot'}
                onClick={() => mode !== 'snapshot' && refreshFleet('snapshot', overrides)}
              >
                本地快照
              </button>
              <button
                type="button"
                disabled={busy}
                aria-pressed={mode === 'live'}
                onClick={() => refreshFleet('live', overrides)}
              >
                {syncWork.busy ? <LoaderCircle size={13} className="spin" /> : <Globe size={13} />}
                实时联网
              </button>
            </div>
            <button type="button" className="device" disabled={busy} onClick={() => setModal('config')}>
              <i />
              <Cpu />
              {settings.engine === 'cloud' ? settings.cloud.model : names[settings.engine]}
            </button>
          </>
        }
      />

      {/* Cinematic Dark-Gold Orbital Trajectory Hero */}
      <section className={`hero-stage ${expandedChainId ? 'compact' : ''}`}>
        <OrbitScene
          nodes={data.fleet.map((r) => ({ id: r.id, symbol: r.symbol, urgency: r.urgency }))}
          activeId={runningChainId || expandedChainId || 'polygon'}
          busy={busy}
        />
        <div className="wrap hero-copy">
          <div className="eyebrow">
            SENTINEL <i /> 已上币公链升级与充提哨兵
          </div>
          <h1>哪条上币网络，需要停充提？</h1>
          <p>
            每日自动盯防公链官方版本差集、链上实时块高及 ZAN / Chainstack 节点状态，点击任一网络展开研判轨迹与三方协同单。
          </p>
        </div>
      </section>

      <main className="wrap sentinel-main">
        {/* Single Clean Command Strip */}
        <section className="command-strip" aria-label="巡检控制栏">
          <div className="command-left">
            <button
              type="button"
              className="schedule-pill"
              disabled={busy}
              onClick={() => {
                setScheduleDraft(activeSchedule)
                setModal('schedule')
              }}
            >
              <span className={`schedule-dot ${activeSchedule.enabled ? 'on' : ''}`} />
              <Clock size={12} />
              {activeSchedule.enabled
                ? `每日自动巡检 ${activeSchedule.dailyTimeUtc8}`
                : '每日自动巡检已暂停'}
            </button>

            {counts.critical > 0 && <span className="tag-pill critical">{counts.critical} 项主网强升</span>}
            {counts.high > 0 && <span className="tag-pill high">{counts.high} 项供应商免停跟进</span>}
            <span className="meta-pill">{counts.rest} 项已过滤测试网/候选版</span>

            {hasOverrides && <Reset reset={resetOverrides} label="还原基线版本" />}
          </div>

          <div className="command-right">
            {patrol && (
              <Download
                content={patrol.markdownReport}
                name="daily-chain-patrol"
                label={`导出今日巡检日报 (${patrol.totalChains}链)`}
              />
            )}
            <button
              type="button"
              className="soft"
              disabled={busy}
              onClick={() => {
                chainWork.clear()
                setModal('add-chain')
                void loadCatalog(mode)
              }}
            >
              <Plus size={14} />
              接入新公链
            </button>
            <button type="button" className="soft" disabled={busy} onClick={() => setModal('custom')}>
              <FilePlus2 size={14} />
              突发通知 / 邮件推算
            </button>
            <button type="button" className="cta-gold" disabled={busy} onClick={runFullPatrol}>
              <Play size={13} />
              一键全链巡检
            </button>
          </div>
        </section>

        {work.busy && (
          <Track
            text={workingText || '正在执行跨版本取证与供应商状态核验…'}
            secs={work.secs}
            onStop={work.cancel}
          />
        )}

        <ErrorBox text={syncWork.error || work.error || chainWork.error || askWork.error} />

        {/* Single Unified Progressive-Disclosure Network Watchboard */}
        <section className="watch-board" aria-label="已上币公链状态矩阵">
          {data.fleet.map((row) => {
            const isExpanded = expandedChainId === row.id
            const chainResult = resultsById[row.id]
            const isRunningThis = work.busy && runningChainId === row.id
            const unit = row.kind === 'solana' ? 'Slot' : '块'
            const versionList = row.versionOptions.includes(row.currentVersion)
              ? row.versionOptions
              : [row.currentVersion, ...row.versionOptions]

            const shownSteps = isRunningThis && liveSteps.length > 0 ? liveSteps : chainResult?.steps || []
            const shownDecisions =
              isRunningThis && liveDecisions.length > 0 ? liveDecisions : chainResult?.decisions || []
            const activeStep = openStepId ? shownSteps.find((s) => s.id === openStepId) : undefined
            const leadStep =
              shownSteps.find((s) => s.title === '拉取跨版本变更') ||
              shownSteps.find((s) => s.id === 'E2') ||
              shownSteps[shownSteps.length - 1]

            return (
              <div key={row.id} className={`chain-entry ${isExpanded ? 'expanded' : ''}`}>
                <div className="fleet-row" onClick={() => toggleRow(row.id)}>
                  <div className="chain-identity">
                    <span className={`beacon ${chainResult?.level || row.urgency}`} />
                    <strong>{row.name}</strong>
                    <span className="chain-sym">{row.symbol}</span>
                    {row.custom && <span className="custom-tag">新接入</span>}
                  </div>

                  <div className="version-route mono">
                    <span>{row.currentVersion}</span>
                    <span className="route-arrow">───▶</span>
                    <span>{row.latestTag}</span>
                  </div>

                  <div>
                    <span className={`tag-pill ${chainResult?.level || row.urgency}`}>
                      {chainResult ? chainResult.verdict : row.lagLabel}
                    </span>
                  </div>

                  <div className="row-height mono">
                    #{Number(row.telemetry.height).toLocaleString()}
                  </div>

                  <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="eval-btn"
                      disabled={busy}
                      onClick={() => {
                        if (chainResult && !isExpanded) {
                          toggleRow(row.id)
                        } else {
                          runAssessment(row.id)
                        }
                      }}
                    >
                      {isRunningThis ? (
                        <>
                          <LoaderCircle size={13} className="spin" />
                          研判中
                        </>
                      ) : chainResult ? (
                        isExpanded ? (
                          '重新研判'
                        ) : (
                          '查看方案'
                        )
                      ) : (
                        '评估变更'
                      )}
                    </button>
                    <button
                      type="button"
                      className="chevron-indicator"
                      aria-label={isExpanded ? `收起 ${row.name}` : `展开 ${row.name}`}
                      onClick={() => toggleRow(row.id)}
                    >
                      <ChevronDown size={17} />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="chain-drawer">
                    <div className="drawer-meta-bar">
                      <div className="drawer-meta-left">
                        <Source href={`https://github.com/${row.repo}/releases`}>
                          {row.client} · {row.repo}
                        </Source>
                        <span>·</span>
                        <span>
                          节点供应商：{row.nodes}（{row.confirmations} {unit}确认）
                        </span>
                        <span>·</span>
                        <Source
                          href={row.explorerBlockUrl ? `${row.explorerBlockUrl}${row.telemetry.height}` : undefined}
                        >
                          链上高度 #{Number(row.telemetry.height).toLocaleString()}
                          {row.telemetry.hash ? ` (${row.telemetry.hash.slice(0, 10)}…)` : ''}
                        </Source>
                      </div>

                      <div className="drawer-meta-right">
                        <label className="inline-ver-picker">
                          <span>已验收基线</span>
                          <select
                            aria-label={`${row.name} 现网运行版本`}
                            disabled={busy}
                            value={row.currentVersion}
                            onChange={(e) => handleVersionChange(row, e.target.value)}
                          >
                            {versionList.map((v) => (
                              <option key={v} value={v}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </label>
                        {row.custom && (
                          <button
                            type="button"
                            className="remove-chain-btn"
                            disabled={busy}
                            onClick={() => handleRemoveChain(row.id)}
                          >
                            <Trash2 size={12} />
                            移除该链
                          </button>
                        )}
                        {chainResult && (
                          <Download
                            content={formatExportMarkdown(chainResult)}
                            name={`sentinel-${row.id}`}
                            label="导出单链报告 (.md)"
                          />
                        )}
                      </div>
                    </div>

                    {!chainResult && !isRunningThis && (
                      <div className="unassessed-prompt">
                        <p>
                          承载业务：{row.assets} · 当前检测到 <strong>{row.lagLabel}</strong>。点击启动 AI
                          取证并同步核验 ZAN 与 Chainstack 节点状态。
                        </p>
                        <button
                          type="button"
                          className="cta-gold"
                          disabled={busy}
                          onClick={() => runAssessment(row.id)}
                        >
                          启动 AI 轨迹研判
                        </button>
                      </div>
                    )}

                    {shownSteps.length > 0 && (
                      <div className="trajectory-section">
                        {chainResult && (
                          <div className="verdict-strip">
                            <div>
                              <small>
                                {chainResult.modelUsed} · {chainResult.inferenceCalls} 次结构化推理 ·{' '}
                                {chainResult.stopBy}
                                {chainResult.customMode ? ' · 突发通知/邮件推算' : ''}
                              </small>
                              <h2 className="verdict-headline">{chainResult.headline}</h2>
                            </div>
                          </div>
                        )}

                        {chainResult?.guardrail && (
                          <div className="guard-banner" role="status">
                            <strong>
                              <ShieldAlert size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                              程序安全护栏校准：
                            </strong>
                            {chainResult.guardrail}
                          </div>
                        )}

                        {chainResult &&
                          (chainResult.aiInsight?.changeSummary ||
                            chainResult.aiInsight?.reasoning ||
                            chainResult.architectNote) && (
                            <div className="ai-insight-card" aria-label="AI 原文语义精读与推理链">
                              <div className="ai-insight-head">
                                <span className="ai-badge">
                                  <Sparkles size={13} />
                                  AI 原文语义精读 · {chainResult.aiInsight?.model || chainResult.modelUsed} 实时生成
                                </span>
                                <span className="dual-track-pill">
                                  AI 推理 {chainResult.inferenceCalls} 次 ｜ 程序确定性核验块高与供应商接口
                                </span>
                              </div>
                              <div className="ai-insight-rows">
                                {chainResult.aiInsight?.changeSummary && (
                                  <div>
                                    <strong>原文变更提炼：</strong>
                                    {chainResult.aiInsight.changeSummary}
                                  </div>
                                )}
                                {(chainResult.aiInsight?.reasoning || chainResult.architectNote) && (
                                  <div>
                                    <strong>充提风控推理：</strong>
                                    {chainResult.aiInsight?.reasoning || chainResult.architectNote}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                        <div className="decision-chain" role="group" aria-label="AI 取证决策轨迹">
                          {shownSteps.map((s, idx) => {
                            const dec = shownDecisions[idx - 1]
                            const isOpen = openStepId === s.id
                            return (
                              <button
                                key={s.id}
                                type="button"
                                className="traj-node"
                                aria-pressed={isOpen}
                                onClick={() => setOpenStepId(isOpen ? null : s.id)}
                              >
                                <span className="traj-index">{s.id}</span>
                                <div className="traj-copy">
                                  <small>{idx === 0 ? '程序基线' : `AI 选用 (候选 ${dec?.optionCount || 2} 项)`}</small>
                                  <b>{s.title}</b>
                                </div>
                                {dec?.ms ? <span className="traj-ms">{dec.ms}ms</span> : null}
                              </button>
                            )
                          })}
                          {isRunningThis && (
                            <div className="traj-node" style={{ color: 'var(--gold)' }}>
                              <LoaderCircle size={17} className="spin" />
                              <div className="traj-copy">
                                <small>推理进行中</small>
                                <b>选择下一步核验操作…</b>
                              </div>
                            </div>
                          )}
                        </div>

                        {leadStep && !activeStep && (
                          <div className="ref-summary-bar">
                            <div>
                              <strong>关键证据 {leadStep.id}</strong>
                              {leadStep.facts.map((f) => `${f.label}：${f.value}`).join(' · ')}
                            </div>
                            <button
                              type="button"
                              className="expand-link"
                              onClick={() => setOpenStepId(leadStep.id)}
                            >
                              点击展开证据与英文原文 ▾
                            </button>
                          </div>
                        )}

                        {activeStep && (
                          <div className="evidence-drawer">
                            <div className="doc-toolbar">
                              <span>
                                <strong>
                                  {activeStep.id} · {activeStep.title}
                                </strong>{' '}
                                （来源：{activeStep.by}）
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                {activeStep.sourceLabel && (
                                  <Source href={activeStep.sourceUrl}>{activeStep.sourceLabel}</Source>
                                )}
                                <button
                                  type="button"
                                  className="expand-link"
                                  onClick={() => setOpenStepId(null)}
                                >
                                  收起证据 <X size={13} />
                                </button>
                              </div>
                            </div>

                            <div className="fact-grid-3">
                              {activeStep.facts.map((f) => (
                                <div key={f.label} className={`fact-item ${f.tone === 'warn' ? 'warn' : ''}`}>
                                  <div className="fact-top">
                                    <span>{f.label}</span>
                                    <strong>{f.value}</strong>
                                  </div>
                                  <p>{f.detail}</p>
                                </div>
                              ))}
                            </div>

                            {activeStep.quotes.length > 0 && (
                              <div className="quotes-collapse">
                                {activeStep.quotes.map((q, i) => (
                                  <div key={i} className="quote-card">
                                    <div className="quote-head">
                                      <span>
                                        [{q.tag}] {q.topic}
                                      </span>
                                      {q.link && <Source href={q.link}>GitHub 原文</Source>}
                                    </div>
                                    <code>{q.quote}</code>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {chainResult && (
                      <>
                        <TrajectoryFlow
                          result={chainResult}
                          activeDoc={openDoc}
                          onSelectDoc={(key) => setOpenDoc(openDoc === key ? null : key)}
                        />

                        <div className="dept-cards" role="tablist" aria-label="三方协同交付件">
                          <div
                            role="tab"
                            tabIndex={0}
                            aria-selected={openDoc === 'sre'}
                            className={`dept-card ${openDoc === 'sre' ? 'active' : ''}`}
                            onClick={() => setOpenDoc(openDoc === 'sre' ? null : 'sre')}
                          >
                            <div className="dept-card-top">
                              <strong>供应商确认与切流单 (ZAN / Chainstack)</strong>
                            </div>
                            <p>{chainResult.metrics.infraAlert} · 含供应商支持群中英文问询函</p>
                            <div className="dept-card-foot" onClick={(e) => e.stopPropagation()}>
                              <CopyButton content={chainResult.deliverables.srePlan} label="复制确认单" />
                              <span onClick={() => setOpenDoc(openDoc === 'sre' ? null : 'sre')}>
                                {openDoc === 'sre' ? '收起详情 ▴' : '展开详情 ▾'}
                              </span>
                            </div>
                          </div>

                          <div
                            role="tab"
                            tabIndex={0}
                            aria-selected={openDoc === 'dev'}
                            className={`dept-card ${openDoc === 'dev' ? 'active' : ''}`}
                            onClick={() => setOpenDoc(openDoc === 'dev' ? null : 'dev')}
                          >
                            <div className="dept-card-top">
                              <strong>钱包研发兼容核对项 (Wallet Dev)</strong>
                            </div>
                            <p>
                              现网 {chainResult.chain.confirmations} {unit}确认 · 调用供应商 RPC 接口兼容回归清单
                            </p>
                            <div className="dept-card-foot" onClick={(e) => e.stopPropagation()}>
                              <CopyButton content={chainResult.deliverables.devChecklist} label="复制核对项" />
                              <span onClick={() => setOpenDoc(openDoc === 'dev' ? null : 'dev')}>
                                {openDoc === 'dev' ? '收起详情 ▴' : '展开详情 ▾'}
                              </span>
                            </div>
                          </div>

                          <div
                            role="tab"
                            tabIndex={0}
                            aria-selected={openDoc === 'ops'}
                            className={`dept-card ${openDoc === 'ops' ? 'active' : ''}`}
                            onClick={() => setOpenDoc(openDoc === 'ops' ? null : 'ops')}
                          >
                            <div className="dept-card-top">
                              <strong>
                                <span
                                  className={`tab-dot ${
                                    chainResult.deliverables.opsNotice.suspendRequired ? 'suspend' : 'keep'
                                  }`}
                                />
                                运营对外充提公告 (Ops)
                              </strong>
                            </div>
                            <p>
                              {chainResult.deliverables.opsNotice.suspendRequired
                                ? `需挂起充提 · 窗口：${chainResult.deliverables.opsNotice.windowUtc8}`
                                : '免停主网充提 · 已自动拦截外部停机公告'}
                            </p>
                            <div className="dept-card-foot" onClick={(e) => e.stopPropagation()}>
                              <CopyButton
                                content={chainResult.deliverables.opsNotice.copyText}
                                label="复制公告"
                              />
                              <span onClick={() => setOpenDoc(openDoc === 'ops' ? null : 'ops')}>
                                {openDoc === 'ops' ? '收起详情 ▴' : '展开详情 ▾'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {openDoc === 'sre' && (
                          <div className="doc-drawer" role="tabpanel">
                            <div className="doc-toolbar">
                              <span>外部节点供应商核实、切流路由与问询模板 · {row.name}</span>
                              <div style={{ display: 'flex', gap: 10 }}>
                                <CopyButton content={chainResult.deliverables.srePlan} label="复制供应商确认单" />
                                <button type="button" className="soft" onClick={() => setOpenDoc(null)}>
                                  收起
                                </button>
                              </div>
                            </div>
                            <pre className="doc-sheet">{chainResult.deliverables.srePlan}</pre>
                          </div>
                        )}

                        {openDoc === 'dev' && (
                          <div className="doc-drawer" role="tabpanel">
                            <div className="doc-toolbar">
                              <span>钱包链端研发 JSON-RPC 兼容核对项 · {row.name}</span>
                              <div style={{ display: 'flex', gap: 10 }}>
                                <CopyButton content={chainResult.deliverables.devChecklist} label="复制研发核对项" />
                                <button type="button" className="soft" onClick={() => setOpenDoc(null)}>
                                  收起
                                </button>
                              </div>
                            </div>
                            <pre className="doc-sheet">{chainResult.deliverables.devChecklist}</pre>
                          </div>
                        )}

                        {openDoc === 'ops' && (
                          <div className="doc-drawer ops-card" role="tabpanel">
                            <div className="doc-toolbar">
                              <span>
                                {chainResult.deliverables.opsNotice.suspendRequired
                                  ? '需在升级窗口前发布中英文暂停充提公告'
                                  : '无需暂停主网充提 · 已拦截外部停机公告'}
                              </span>
                              <div style={{ display: 'flex', gap: 10 }}>
                                <CopyButton
                                  content={chainResult.deliverables.opsNotice.copyText}
                                  label={
                                    chainResult.deliverables.opsNotice.suspendRequired
                                      ? '复制中英文双语公告'
                                      : '复制内部值班口径'
                                  }
                                />
                                <button type="button" className="soft" onClick={() => setOpenDoc(null)}>
                                  收起
                                </button>
                              </div>
                            </div>

                            <div
                              className={`ops-status ${
                                chainResult.deliverables.opsNotice.suspendRequired ? 'suspend' : 'intercepted'
                              }`}
                            >
                              <strong>{chainResult.deliverables.opsNotice.title}</strong>
                              <div>{chainResult.deliverables.opsNotice.reason}</div>
                            </div>

                            {chainResult.deliverables.opsNotice.suspendRequired ? (
                              <div className="bilingual-grid">
                                <div className="lang-block">
                                  <div className="lang-head">
                                    中文对外公告正文（挂起窗口：{chainResult.deliverables.opsNotice.windowUtc8}）
                                  </div>
                                  <pre>{chainResult.deliverables.opsNotice.zhBody}</pre>
                                </div>
                                <div className="lang-block">
                                  <div className="lang-head">English Official Announcement</div>
                                  <pre>{chainResult.deliverables.opsNotice.enBody}</pre>
                                </div>
                              </div>
                            ) : (
                              <pre className="doc-sheet">{chainResult.deliverables.opsNotice.copyText}</pre>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {/* Interactive Ask-AI Copilot grounded on raw English release notes & live vendor status */}
                    <div className="ask-copilot" aria-label="追问 AI 研判官">
                      <div className="ask-copilot-head">
                        <strong className="ai-badge">
                          <Sparkles size={13} />
                          追问 AI 研判官 · 基于 {row.name} 英文 Release 原文与 ZAN / Chainstack 实时状态
                        </strong>
                        <span>当前引擎：{names[settings.engine]}（可右上角切换本地 / 外接 API 对比）</span>
                      </div>

                      <div className="ask-chips">
                        {(
                          chainResult?.suggestedQuestions || [
                            `我们不自建节点只调 ${row.nodes} 的 RPC，这次版本变更需要改钱包代码吗？`,
                            `用直白中文解释 ${row.name} 最新英文 Release 到底改了什么核心机制？`,
                            `如果主备两家节点供应商升级进度不一致，对充提入账有什么影响？`,
                          ]
                        ).map((q) => (
                          <button
                            key={q}
                            type="button"
                            className="ask-chip"
                            disabled={busy}
                            onClick={() => submitAskQuestion(row.id, q)}
                          >
                            {q}
                          </button>
                        ))}
                      </div>

                      {(askHistoryByChain[row.id] || []).length > 0 && (
                        <div className="ask-thread">
                          {(askHistoryByChain[row.id] || []).map((turn, idx) => (
                            <div key={idx} className="ask-turn">
                              <div className="ask-q">问：{turn.question}</div>
                              <div className="ask-a">{turn.answer}</div>
                              <div className="ask-meta">
                                ✦ {turn.model} 实时推理 · {turn.ms}ms · 依据 {turn.releaseSpan} 官方原文与实时块高
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        className="ask-form"
                        onSubmit={(e) => {
                          e.preventDefault()
                          submitAskQuestion(row.id, askInputByChain[row.id] || '')
                        }}
                      >
                        <span className="ctrl">
                          <input
                            maxLength={320}
                            disabled={busy}
                            aria-label={`向 AI 追问 ${row.name} 升级细节`}
                            value={askInputByChain[row.id] || ''}
                            onChange={(e) =>
                              setAskInputByChain((prev) => ({ ...prev, [row.id]: e.target.value }))
                            }
                            placeholder={`自由提问：如「这次升级影响 ${row.symbol} 代币归集或手续费预估吗？」`}
                          />
                        </span>
                        <button
                          type="submit"
                          className="cta-gold"
                          disabled={busy || !(askInputByChain[row.id] || '').trim()}
                        >
                          {askingChainId === row.id && askWork.busy ? (
                            <>
                              <LoaderCircle size={14} className="spin" />
                              思考中…
                            </>
                          ) : (
                            <>
                              <Send size={13} />
                              追问 AI
                            </>
                          )}
                        </button>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </section>

        <footer>
          <span>
            只读研判边界：系统仅读取公开 GitHub Release、链上区块高度及 ZAN / Chainstack 官方状态页，不接触钱包私钥、不自动修改生产充提开关。
          </span>
        </footer>
      </main>

      {modal === 'config' && (
        <Config
          value={settings}
          status={data.status}
          onSave={(next) => {
            setSettings(next)
            setModal(null)
          }}
          close={() => setModal(null)}
        />
      )}

      {modal === 'guide' && (
        <Dialog title="SENTINEL · 操作说明" close={() => setModal(null)}>
          <Guide />
        </Dialog>
      )}

      {modal === 'schedule' && (
        <Dialog title="后台每日定时自动巡检设置" close={() => setModal(null)}>
          <form
            className="custom-form"
            onSubmit={(e) => {
              e.preventDefault()
              void handleSaveSchedule()
            }}
          >
            <label className="consent-inline" style={{ fontSize: 14 }}>
              <input
                type="checkbox"
                checked={scheduleDraft.enabled}
                onChange={(e) => setScheduleDraft({ ...scheduleDraft, enabled: e.target.checked })}
              />
              开启后台每日自动巡检（到点自动拉取全量公链及 ZAN / Chainstack 状态并归档日报）
            </label>

            <div className="form-grid-2">
              <label>
                每日自动执行时间（北京时间 UTC+8）
                <span className="ctrl">
                  <input
                    type="time"
                    required
                    value={scheduleDraft.dailyTimeUtc8}
                    onChange={(e) => setScheduleDraft({ ...scheduleDraft, dailyTimeUtc8: e.target.value })}
                  />
                </span>
              </label>
              <label>
                自动巡检数据源
                <Select
                  label="自动巡检数据源"
                  value={scheduleDraft.mode}
                  set={(m) => setScheduleDraft({ ...scheduleDraft, mode: m as 'live' | 'snapshot' })}
                >
                  <option value="live">实时拉取 GitHub + ZAN/Chainstack + 主网 RPC</option>
                  <option value="snapshot">仅使用本地快照</option>
                </Select>
              </label>
            </div>

            <small>
              服务运行期间，后台调度器到达设定时刻后自动使用内置本地模型完成全链研判并更新各行结论，无须人工逐条点击。
            </small>

            <div className="actions">
              <button type="button" className="soft" onClick={() => setModal(null)}>
                取消
              </button>
              <button type="submit" className="primary" disabled={chainWork.busy}>
                保存定时规则
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {modal === 'add-chain' && (
        <Dialog title="接入新上币公链（支持从 ZAN / Chainstack 主流目录一键选择）" close={() => setModal(null)} wide>
          <form
            className="custom-form"
            onSubmit={(e) => {
              e.preventDefault()
              void handleAddChainSubmit()
            }}
          >
            <ErrorBox text={chainWork.error} />

            {/* Top Mainstream Chain Auto-Synced Dropdown */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                background: '#12100d',
                border: '1px solid #eac48740',
                display: 'grid',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, color: 'var(--gold)', fontWeight: 550 }}>
                  从主流公链目录选择自动填充（已对接 ZAN 官方支持网络状态）
                </span>
                <button
                  type="button"
                  className="soft"
                  style={{ minHeight: 28, padding: '3px 10px', fontSize: 12 }}
                  disabled={catalogSyncing}
                  onClick={() => loadCatalog('live')}
                >
                  {catalogSyncing ? <LoaderCircle size={12} className="spin" /> : <RefreshCw size={12} />}
                  实时同步 ZAN 目录
                </button>
              </div>
              <Select
                label="选择主流公链模板"
                value={newChain.presetId}
                set={(id) => {
                  if (!id) {
                    setNewChain(emptyNewChain)
                    return
                  }
                  const found = catalogData?.catalog.find((c) => c.id === id)
                  if (found) applyCatalogEntry(found)
                }}
              >
                <option value="">-- 手动自定义输入任意其他公链 --</option>
                {(catalogData?.catalog || []).map((item) => (
                  <option key={item.id} value={item.id} disabled={item.alreadyAdded}>
                    {item.name} ({item.symbol}) · {item.repo}
                    {item.zanSupported ? ' [ZAN 已支持 · 正常]' : ' [Chainstack / 通用 RPC]'}
                    {item.alreadyAdded ? ' (已在列表中)' : ''}
                  </option>
                ))}
              </Select>
            </div>

            <div className="form-grid-2">
              <label>
                公链名称
                <span className="ctrl">
                  <input
                    required
                    maxLength={40}
                    value={newChain.name}
                    onChange={(e) => setNewChain({ ...newChain, name: e.target.value })}
                    placeholder="例如 Optimism、Base、Aptos"
                  />
                </span>
              </label>
              <label>
                主币符号（Symbol）
                <span className="ctrl">
                  <input
                    required
                    maxLength={12}
                    value={newChain.symbol}
                    onChange={(e) => setNewChain({ ...newChain, symbol: e.target.value.toUpperCase() })}
                    placeholder="例如 OP、BASE、APT"
                  />
                </span>
              </label>
              <label>
                节点客户端名称
                <span className="ctrl">
                  <input
                    required
                    maxLength={36}
                    value={newChain.client}
                    onChange={(e) => setNewChain({ ...newChain, client: e.target.value })}
                    placeholder="例如 op-geth、aptos-core"
                  />
                </span>
              </label>
              <label>
                GitHub 官方仓库（owner/repo）
                <span className="ctrl">
                  <input
                    required
                    maxLength={100}
                    value={newChain.repo}
                    onChange={(e) => setNewChain({ ...newChain, repo: e.target.value })}
                    placeholder="例如 ethereum-optimism/op-geth"
                  />
                </span>
              </label>
              <label>
                本所主用节点供应商
                <Select
                  label="本所主用节点供应商"
                  value={newChain.primaryVendor}
                  set={(v) =>
                    setNewChain({
                      ...newChain,
                      primaryVendor: v,
                      backupVendor: newChain.backupVendor === v ? (v === 'ZAN' ? 'Chainstack' : 'ZAN') : newChain.backupVendor,
                    })
                  }
                >
                  <option value="ZAN">ZAN 节点服务（蚂蚁数科）</option>
                  <option value="Chainstack">Chainstack 节点服务</option>
                </Select>
              </label>
              <label>
                备用容灾节点供应商（单家维护时自动切换免停充提）
                <Select
                  label="备用容灾节点供应商"
                  value={newChain.backupVendor}
                  set={(v) => setNewChain({ ...newChain, backupVendor: v })}
                >
                  {newChain.primaryVendor !== 'Chainstack' && (
                    <option value="Chainstack">Chainstack（主备双供应商容灾）</option>
                  )}
                  {newChain.primaryVendor !== 'ZAN' && (
                    <option value="ZAN">ZAN（主备双供应商容灾）</option>
                  )}
                  <option value="">无备用（仅单家供应商直连）</option>
                </Select>
              </label>
              <label>
                本所当前已验收基线版本
                <span className="ctrl">
                  <input
                    required
                    maxLength={60}
                    value={newChain.currentVersion}
                    onChange={(e) => setNewChain({ ...newChain, currentVersion: e.target.value })}
                    placeholder="例如 v1.101702.1"
                  />
                </span>
              </label>
              <label>
                主网 RPC 校验地址（可填 ZAN / Chainstack 或公共只读端点）
                <span className="ctrl">
                  <input
                    required
                    maxLength={240}
                    value={newChain.rpcUrl}
                    onChange={(e) => setNewChain({ ...newChain, rpcUrl: e.target.value })}
                    placeholder="https://optimism-rpc.publicnode.com"
                  />
                </span>
              </label>
              <label>
                区块浏览器区块页前缀（选填）
                <span className="ctrl">
                  <input
                    maxLength={240}
                    value={newChain.explorerBlockUrl}
                    onChange={(e) => setNewChain({ ...newChain, explorerBlockUrl: e.target.value })}
                    placeholder="https://optimistic.etherscan.io/block/"
                  />
                </span>
              </label>
              <label>
                入账确认块数与接口类型
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 8 }}>
                  <span className="ctrl">
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      required
                      value={newChain.confirmations}
                      onChange={(e) => setNewChain({ ...newChain, confirmations: e.target.value })}
                    />
                  </span>
                  <Select
                    label="RPC 协议类型"
                    value={newChain.kind}
                    set={(k) => setNewChain({ ...newChain, kind: k })}
                  >
                    <option value="evm">EVM 标准 JSON-RPC</option>
                    <option value="solana">Solana JSON-RPC</option>
                    <option value="aptos">Aptos REST v1</option>
                    <option value="starknet">Starknet JSON-RPC</option>
                    <option value="btc">Bitcoin REST API</option>
                  </Select>
                </div>
              </label>
            </div>

            <div className="actions">
              <button type="button" className="soft" onClick={() => setModal(null)}>
                取消
              </button>
              <button type="submit" className="primary" disabled={chainWork.busy}>
                {chainWork.busy ? (
                  <>
                    <LoaderCircle size={15} className="spin" />
                    正在连接 GitHub 与主网 RPC 校验…
                  </>
                ) : (
                  '保存并加入每日自动巡检'
                )}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {modal === 'custom' && (
        <Dialog title="突发升级预告 / 供应商维护邮件应急推算" close={() => setModal(null)} wide>
          <form
            className="custom-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!customText.trim()) return
              runAssessment(customChainId, { tag: customTag.trim(), text: customText.trim() })
            }}
          >
            <small style={{ lineHeight: 1.6 }}>
              用途说明：当公链官方在 X / Telegram 临时通知硬分叉区块高度（尚未发 GitHub Release），或收到 ZAN / Chainstack
              发来的英文节点维护邮件时，粘贴原文即可自动换算北京时间（UTC+8）停充提窗口，并核定是否需要暂停充提。
            </small>

            <div className="custom-row">
              <label>
                涉及公链（用于读取当前实时区块高度与出块速度）
                <Select label="目标公链" value={customChainId} set={setCustomChainId}>
                  {data.fleet.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.nodes} · 基线 {r.currentVersion})
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                通知提及的目标版本号（选填）
                <span className="ctrl">
                  <input
                    maxLength={60}
                    value={customTag}
                    onChange={(e) => setCustomTag(e.target.value)}
                    placeholder="例如 v1.18.0"
                  />
                </span>
              </label>
            </div>

            <label>
              项目方突发通知 / ZAN 或 Chainstack 维护邮件原文
              <textarea
                required
                maxLength={3500}
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                placeholder="粘贴项目方硬分叉高度通知，或 ZAN / Chainstack 发来的节点升级维护邮件原文…"
              />
            </label>

            <div className="preset-links">
              <span>一键填入典型应急场景：</span>
              <button type="button" onClick={fillFutureForkSample}>
                场景 1：项目方通知未来区块高度硬分叉（自动换算北京时间停充提点）
              </button>
              <button type="button" onClick={fillVendorMaintenanceEmailSample}>
                场景 2：收到 ZAN 节点后台滚动热修邮件（识别双供应商容灾免停充提）
              </button>
            </div>

            <div className="actions">
              <button type="button" className="soft" onClick={() => setModal(null)}>
                取消
              </button>
              <button type="submit" className="primary" disabled={!customText.trim()}>
                推算时间窗并生成协同单
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}
