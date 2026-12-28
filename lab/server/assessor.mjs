import { clean, createModel, invalid } from './models.mjs'
import {
  computeClockWindow,
  extractReleaseSignals,
  fetchLiveReleases,
  fetchLiveTelemetry,
  parseVersion,
  resolveChainSnapshot,
  resolveChainSpec,
  sliceVersionDelta,
} from './chains.mjs'
import { evaluateChainVendorStatus, fetchVendorFeed } from './vendors.mjs'

const TOOL_DELTA = '拉取跨版本变更'
const TOOL_CLOCK = '测算链上区块时钟'
const TOOL_VENDOR = '核验ZAN与Chainstack状态'
const TOOL_WALLET = '核对充提扫块与RPC兼容'
const TOOL_STOP = '完成取证并出具方案'

export const VERDICTS = [
  '维持现网或择期',
  '仅测试网升级',
  '供应商跟进免停充提',
  '主网挂起充提升级',
]

const FOCUSES = [
  '拦截候选版或常规补丁观察',
  '测试网分叉隔离与主网免停',
  'ZAN与Chainstack版本跟进及RPC兼容',
  '供应商单边抖动切流与双线容灾',
  '主网共识分叉与充提挂起风控',
]

function buildCustomReleases(currentVersion, custom) {
  const text = clean(custom.text, 3500)
  const inferredTagMatch = text.match(/\bv\d+\.\d+(?:\.\d+)*(?:-[a-zA-Z0-9._-]+)?\b/)
  const rawTag = custom.tag ? clean(custom.tag, 60) : inferredTagMatch ? inferredTagMatch[0] : ''
  const looksPre =
    (rawTag && parseVersion(rawTag).isPrerelease) ||
    /\b(?:release candidate|for testing only|do not deploy to mainnet|rc\d+|alpha|beta)\b/i.test(text)
  const cur = parseVersion(currentVersion)
  const syntheticNums = [...(cur.nums.length ? cur.nums : [1, 0, 0])]
  syntheticNums[syntheticNums.length - 1] += 1
  const fallbackTag = `v${syntheticNums.join('.')}${looksPre ? '-rc1' : ''}`
  const effectiveTag =
    rawTag && parseVersion(rawTag).valid && rawTag !== currentVersion ? rawTag : fallbackTag
  return {
    displayTag: rawTag || (looksPre ? '外部候选版草案' : '突发通知待评版本'),
    releases: [
      {
        tag: effectiveTag,
        title: rawTag || '突发升级通知 / 供应商维护邮件',
        publishedAt: new Date().toISOString(),
        link: '',
        body: text,
      },
    ],
  }
}

function isBoilerplateLine(line) {
  return (
    /^this release is available as a docker image/i.test(line) ||
    /^this docker image specifies default flags/i.test(line) ||
    /^if you're running a validator without a split validation server/i.test(line) ||
    /^full changelog:/i.test(line) ||
    /^(?:sha256|checksums?|docker pull)\b/i.test(line)
  )
}

function formatRawReleaseCorpus(delta, signals = null, maxChars = 1450) {
  if (!delta) return ''
  const targetList =
    delta.newerStable.length > 0
      ? [...delta.newerStable, ...delta.companionNotes.slice(0, 1)]
      : delta.newerPrereleases.length > 0
        ? delta.newerPrereleases.slice(0, 2)
        : delta.recentFeedPrereleases.slice(0, 1)

  if (!targetList.length) {
    return `官方最新标签 ${delta.latestFeedTag} 不高于当前基线版本 ${delta.currentVersion}，无新增跨版本 Release 原文。`
  }

  const chunks = []
  let total = 0

  if (signals?.quotes?.length) {
    const keyLines = signals.quotes
      .map((q) => `• [${q.tag} · ${q.topic}] ${q.quote}`)
      .join('\n')
      .slice(0, Math.floor(maxChars * 0.45))
    chunks.push(`关键变更原文摘录:\n${keyLines}`)
    total += chunks[0].length
  }

  const remain = Math.max(360, maxChars - total)
  const perReleaseBudget = Math.max(240, Math.floor(remain / Math.max(1, Math.min(3, targetList.length))))
  for (const rel of targetList.slice(0, 3)) {
    const cleanBody = String(rel.body || '')
      .replace(/\r/g, '')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !isBoilerplateLine(l))
      .join('\n')
      .slice(0, perReleaseBudget)
    const block = `[${rel.tag}] ${rel.title && rel.title !== rel.tag ? rel.title : ''}\n${cleanBody}`.trim()
    if (total + block.length > maxChars && chunks.length > 0) break
    chunks.push(block)
    total += block.length
  }
  return chunks.join('\n---\n')
}

function summarizeAgentContext(state, includeFullRaw = false) {
  const lines = [
    `【本所接入台账】公链: ${state.chain.name} (${state.chain.symbol}, 客户端 ${state.chain.client})`,
    `接入架构: 本所不自建节点，钱包通过外部节点供应商「${state.chain.nodes}」调用 RPC 扫块（${state.chain.confirmations} 块确认）与广播交易；承载资产: ${state.chain.assets}；当前基线版本: ${state.currentVersion}`,
  ]
  if (state.focusNote) lines.push(`人工关注点: ${state.focusNote}`)
  if (state.delta && state.signals) {
    const s = state.signals
    const stableTags = state.delta.newerStable.map((r) => (state.hasCustom ? state.customDisplayTag : r.tag))
    const preTags = s.blockedPrereleaseTags
    const scopeFact = s.mainnetMandatory
      ? `检出主网硬分叉或主网强制共识升级${s.mainnetForkBlock ? `（分叉块高 #${s.mainnetForkBlock}）` : ''}`
      : s.onlyTestnetOrHotfix
        ? `仅针对 ${s.testnetSchedule?.network} 的测试网分叉排期（官方声明主网未排期）`
        : stableTags.length === 0
          ? `无高于基线的正式稳定版（仅存在测试候选版 ${preTags.join(', ') || '无'}）`
          : s.securityCount + s.rpcWalletCount + s.breakingCount > 0
            ? `正式稳定版（${s.mainnetTargetTag}），无主网共识分叉，但含安全修复(${s.securityCount}项)或RPC/执行兼容变更(${s.rpcWalletCount}项)`
            : `常规维护小补丁（${s.mainnetTargetTag}），无分叉且无破坏性RPC改动`
    lines.push(
      `【工具扫描摘要】高于基线稳定版: ${stableTags.length ? stableTags.join(', ') : '无'}；性质: ${scopeFact}`,
    )
    const rawExcerpt = formatRawReleaseCorpus(state.delta, s, includeFullRaw ? 1450 : 650)
    lines.push(`【官方英文 Release / 通知原文】\n${rawExcerpt}`)
  }
  if (state.clock) {
    lines.push(`【链上区块时钟】当前高度 #${state.telemetry?.height || 0}，${state.clock.summary}（建议挂起窗口: ${state.clock.suspendUtc8}）`)
  }
  if (state.vendorCheck) {
    lines.push(`【外部供应商实时状态】${state.vendorCheck.summary}`)
  }
  if (state.walletCheck) {
    lines.push(`【钱包扫块与容灾基线】${state.walletCheck.summary}`)
  }
  return lines.join('\n')
}

function collectKnownDigits(payload) {
  const text = JSON.stringify(payload).replace(/,/g, '')
  const matches = text.match(/\d+(?:\.\d+)?/g) || []
  return new Set(matches)
}

function verifyNoHallucinatedNumbers(note, knownDigits) {
  const cleanNote = String(note || '').replace(/,/g, '')
  const nums = cleanNote.match(/\d+(?:\.\d+)?/g) || []
  return nums.every((n) => Number(n) <= 32 || knownDigits.has(n))
}

function buildVendorCheckFacts(chain, delta, signals, vendorStatus) {
  const items = [
    {
      label: 'ZAN 节点服务状态',
      value: vendorStatus.zanHealthy ? 'ZAN 主网运行正常 (Operational)' : 'ZAN 状态页存在维护/波动',
      detail: `${vendorStatus.zanStatusText} · 状态页：status.zan.top`,
      tone: vendorStatus.zanHealthy ? 'ok' : 'warn',
    },
    {
      label: 'Chainstack 节点状态',
      value: vendorStatus.csHealthy ? 'Chainstack 运行正常 (Operational)' : '检出 Chainstack 区域性能波动',
      detail: vendorStatus.csHealthy
        ? 'status.chainstack.com 未检出当前公链活跃故障。'
        : `${vendorStatus.csStatusText} —— 建议优先将钱包主流量锁定至 ZAN 正常线路。`,
      tone: vendorStatus.csHealthy ? 'ok' : 'warn',
    },
    {
      label: '供应商版本探测与容灾策略',
      value: vendorStatus.probedClientVersion,
      detail:
        delta.newerStable.length === 0
          ? `当前线路（${vendorStatus.topologyLabel}）无需升级，严禁切入 rc/alpha 候选包。`
          : signals.mainnetMandatory
            ? `主网硬分叉要求 ${vendorStatus.primaryVendor}${vendorStatus.backupVendor ? ` 与 ${vendorStatus.backupVendor}` : ''} 均在分叉前升至 ${signals.mainnetTargetTag || delta.latestStableTag}，请立即发函双向确认。`
            : `依托「${vendorStatus.topologyLabel}」，单家供应商后台滚动升级期间可自动秒切备用线路，主网充提零中断。`,
      tone: signals.mainnetMandatory ? 'warn' : 'ok',
    },
  ]

  return {
    vendorStatus,
    items,
    summary: items.map((i) => `${i.label}: ${i.value}`).join('；'),
  }
}

function buildWalletRpcCheck(chain, delta, signals) {
  const canFailover = chain.dualActive && !signals.mainnetMandatory && Boolean(signals.mainnetTargetTag)
  const items = [
    {
      label: '充提通道与确认数基线',
      value: `${chain.confirmations} 区块确认 · ${chain.symbol}`,
      detail: `承载范围：${chain.assets}`,
      tone: 'ok',
    },
    {
      label: '钱包 JSON-RPC 接口兼容',
      value:
        signals.rpcWalletQuotes.length > 0
          ? `检出 ${signals.rpcWalletQuotes.length} 项 RPC/执行层变更需回归`
          : '标准充值回执与余额接口兼容',
      detail:
        signals.rpcWalletQuotes.length > 0
          ? signals.rpcWalletQuotes.map((q) => `[${q.tag}] ${q.quote}`).join('；').slice(0, 240)
          : '供应商后台升级节点后，本所现有充提扫块与签名广播接口无需改代码。',
      tone: signals.rpcWalletQuotes.length > 0 ? 'warn' : 'ok',
    },
    {
      label: '主备线路切换与充提策略',
      value: signals.mainnetMandatory
        ? '需挂起充提窗口保护'
        : canFailover
          ? 'ZAN / Chainstack 主备无感切换'
          : '主网零中断（免停充提）',
      detail: signals.mainnetMandatory
        ? '硬分叉时刻全网区块共识切换，即使使用外部供应商节点也必须暂停充提，待分叉后确认数稳定再恢复。'
        : canFailover
          ? `本链已配置「${chain.nodes}」，供应商升级后台节点期间钱包网关自动容灾，无需暂停用户充提。`
          : '生产主网充提通道保持正常开放。',
      tone: signals.mainnetMandatory ? 'warn' : 'ok',
    },
  ]
  return {
    canFailover,
    items,
    summary: items.map((i) => `${i.label}: ${i.value}`).join('；'),
  }
}

function evaluateGuardrail(modelVerdict, delta, signals) {
  if (signals.mainnetMandatory && modelVerdict !== '主网挂起充提升级') {
    return {
      effectiveVerdict: '主网挂起充提升级',
      triggered: true,
      message: `模型初判为「${modelVerdict}」，但版本正文存在主网强制升级/分叉硬性指令，程序安全护栏已升级处置等级为「主网挂起充提升级」。`,
    }
  }
  if (delta.newerStable.length === 0 && modelVerdict !== '维持现网或择期') {
    return {
      effectiveVerdict: '维持现网或择期',
      triggered: true,
      message: `模型初判为「${modelVerdict}」，但官方仓库无高于基线的稳定正式版（仅存在候选预览版或已是最新版），程序安全护栏已拦截升级请求。`,
    }
  }
  if (signals.onlyTestnetOrHotfix && modelVerdict !== '仅测试网升级') {
    return {
      effectiveVerdict: '仅测试网升级',
      triggered: true,
      message: `模型初判为「${modelVerdict}」，但官方明确标注本次强制升级仅针对 ${signals.testnetSchedule?.network} 且主网未排期，程序安全护栏已校准为「仅测试网升级」。`,
    }
  }
  if (!signals.mainnetMandatory && !signals.onlyTestnetOrHotfix && modelVerdict === '主网挂起充提升级') {
    const fallback =
      signals.securityCount > 0 || signals.rpcWalletCount > 0 || signals.breakingCount > 0
        ? '供应商跟进免停充提'
        : '维持现网或择期'
    return {
      effectiveVerdict: fallback,
      triggered: true,
      message: `模型初判为「主网挂起充提升级」，但本次更新无主网共识分叉，依托 ZAN / Chainstack 主备线路无需停机，程序安全护栏已降级为「${fallback}」。`,
    }
  }
  if (
    delta.newerStable.length > 0 &&
    !signals.mainnetMandatory &&
    !signals.onlyTestnetOrHotfix &&
    (signals.securityCount > 0 || signals.rpcWalletCount > 0) &&
    modelVerdict === '维持现网或择期'
  ) {
    return {
      effectiveVerdict: '供应商跟进免停充提',
      triggered: true,
      message: `模型初判为「维持现网或择期」，但跨版本正式稳定版包含安全修复或 JSON-RPC 接口兼容变更，程序安全护栏已提升为「供应商跟进免停充提」。`,
    }
  }
  return { effectiveVerdict: modelVerdict, triggered: false, message: '' }
}

function buildSuggestedQuestions(chain, delta, signals, effectiveVerdict) {
  if (effectiveVerdict === '主网挂起充提升级') {
    return [
      `如果 ZAN 已升到 ${signals.mainnetTargetTag || '目标版本'} 但 Chainstack 还没升完，分叉时会出现什么后果？`,
      `我们不自建节点只调 RPC，这次 ${chain.name} 硬分叉需要改钱包充提扫块代码吗？`,
      `用大白话解释这次英文 Release 原文到底改了哪些核心机制？`,
    ]
  }
  if (effectiveVerdict === '仅测试网升级') {
    return [
      `为什么原文写了 Mandatory 强制升级，系统却判定不需要停主网充提？`,
      `我们需要就这次测试网分叉联系 ZAN 或 Chainstack 吗？`,
      `如果后续官方公布主网分叉排期，钱包侧需要提前准备什么？`,
    ]
  }
  if (delta.newerStable.length === 0) {
    return [
      `当前最新版本为什么被系统拦截，不能让供应商切入生产环境？`,
      `维持 ${chain.currentVersion} 现网运行是否存在已知安全或充提风险？`,
      `如果后续正式稳定版发布，ZAN 与 Chainstack 主备线路如何平滑跟进？`,
    ]
  }
  return [
    `我们只调 ZAN 和 Chainstack 的 RPC 接口，这次版本里的改动会影响钱包扫块或发交易吗？`,
    `供应商后台滚动升级节点期间，为什么我们可以不暂停用户充提？`,
    `帮我把这次跨版本英文 Release 里最值得研发关注的技术细节翻译解读一下。`,
  ]
}

function buildDeliverables({
  chain,
  currentVersion,
  customDisplayTag,
  delta,
  signals,
  clock,
  vendorStatus,
  effectiveVerdict,
  aiInsight,
}) {
  const targetDisplay =
    customDisplayTag ||
    signals.mainnetTargetTag ||
    (signals.onlyTestnetOrHotfix ? `${signals.testnetSchedule?.tag} (仅 ${signals.testnetSchedule?.network})` : null) ||
    `维持基线 ${currentVersion}`

  const suspendRequired = effectiveVerdict === '主网挂起充提升级'
  const effectiveClock = clock || {
    currentHeight: 0,
    blockTimeSec: 0,
    overdue: false,
    activationUtc8: suspendRequired ? '按维护窗口执行' : '无硬分叉死线',
    suspendUtc8: suspendRequired ? '维护升级前 30 分钟' : '免停充提',
    summary: '无区块高度强制死线。',
  }

  // 1. External Node Vendor Confirmation & Failover Sheet (ZAN & Chainstack)
  const vendorLines = [
    `【节点供应商确认与切流单 · ${chain.name} (${chain.nodes})】`,
    `- 版本跨度：已验收基线 ${currentVersion}  →  官方目标 ${targetDisplay}`,
    `- 供应商拓扑：${vendorStatus.topologyLabel}`,
    `- ZAN 状态核验：${vendorStatus.zanStatusText} (${vendorStatus.zanUrl})`,
    `- Chainstack 状态：${vendorStatus.csStatusText} (${vendorStatus.csUrl})`,
    `- RPC 实测客户端：${vendorStatus.probedClientVersion}`,
  ]

  if (aiInsight?.vendorAsk) {
    vendorLines.push(
      '',
      `✦ AI 结合版本原文拟定的供应商核实重点（${aiInsight.model} 实时生成）`,
      `  ${aiInsight.vendorAsk}`,
    )
  }

  vendorLines.push('', '一、供应商路由与切流执行动作')

  if (!vendorStatus.csHealthy && vendorStatus.zanHealthy) {
    vendorLines.push(
      `• [实时路由预警] Chainstack 官方状态页当前存在活跃告警（${vendorStatus.csIncident.name}），请钱包网关将 ${chain.name} 主读写流量锁定在 ZAN 线路，待 Chainstack 恢复后再解除降级。`,
    )
  }

  if (effectiveVerdict === '维持现网或择期' && delta.newerStable.length === 0) {
    const blocked = signals.blockedPrereleaseTags.join(', ') || 'rc / alpha 候选版'
    vendorLines.push(
      `1. 无需联系供应商升级：当前官方最新标签（${blocked}）属于测试候选版本，ZAN 与 Chainstack 生产集群保持现网稳定版即可。`,
      '2. 持续监控：保持常规 RPC 延迟、块高同步差值与双线健康度巡检。',
    )
  } else if (effectiveVerdict === '仅测试网升级') {
    vendorLines.push(
      `1. 生产主网免操作：${signals.testnetSchedule?.tag} 仅涉及 ${signals.testnetSchedule?.network}，ZAN 与 Chainstack 的 ${chain.name} 主网 RPC 节点不受影响，严禁切动主网流量。`,
      `2. 测试网联调：若研发使用 ZAN / Chainstack 的 ${chain.testnetSandbox} 端点，关注供应商在 ${effectiveClock.activationUtc8} 前后的测试网自动升级状态即可。`,
    )
  } else if (suspendRequired) {
    const specificAskZh = aiInsight?.vendorAsk ? ` 同时请协助核实：${aiInsight.vendorAsk}` : ''
    vendorLines.push(
      `1. 双向发函确认（高优）：主网硬分叉/强制升级在即（时间窗：${effectiveClock.activationUtc8}），必须向 ${vendorStatus.primaryVendor}${vendorStatus.backupVendor ? ` 与 ${vendorStatus.backupVendor}` : ''} 技术支持确认其主网全节点已完成 ${signals.mainnetTargetTag || targetDisplay} 升级。`,
      `2. 双线高度交叉比对：在「${effectiveClock.suspendUtc8}」挂起充提后，同时比对 ZAN、Chainstack 与公共区块浏览器（${chain.explorerName || 'Explorer'}）的最新块高及区块哈希，防止任一供应商滞留在旧分叉链。`,
      '3. 恢复充提条件：确认 ZAN 与 Chainstack 返回的区块哈希与主网规范链完全一致且连续稳定推进 10 个区块后，方可通知运营开启充提。',
      '',
      '二、致 ZAN / Chainstack 客户群升级确认函（可直接复制发送）',
      `[中文] 您好，关注到 ${chain.name} 官方已发布主网强制升级版本 ${signals.mainnetTargetTag || targetDisplay}${signals.mainnetForkBlock ? `（分叉区块高度 #${signals.mainnetForkBlock}）` : ''}。请协助确认贵司 ${chain.name} Mainnet RPC 节点集群是否已完成该版本升级及预计完成时间，以便我方安排充提维护窗口。${specificAskZh}`,
      `[EN] Hi Team, regarding the mandatory ${chain.name} mainnet upgrade ${signals.mainnetTargetTag || targetDisplay}${signals.mainnetForkBlock ? ` (fork block #${signals.mainnetForkBlock})` : ''}, could you please confirm whether your ${chain.name} Mainnet RPC nodes have been upgraded and share your readiness ETA? Thank you.`,
    )
  } else {
    const specificAskZh = aiInsight?.vendorAsk ? ` 重点关注：${aiInsight.vendorAsk}` : ''
    vendorLines.push(
      `1. 免停机跟进：本次更新（${signals.mainnetTargetTag || targetDisplay}）无主网共识硬分叉${signals.securityCount > 0 ? '，主要包含节点底层安全/死锁修复' : '，主要包含性能与 RPC 接口优化'}。`,
      vendorStatus.hasDualVendor
        ? `2. 主备自动容灾：本所已接入「${chain.nodes}」，任一供应商在后台滚动升级节点出现短暂闪断时，钱包网关将自动切流至另一家，全程无需暂停用户充提。`
        : `2. 单供应商防抖提醒：当前仅配置「${vendorStatus.primaryVendor}」单线，建议在供应商后台重启窗口留意 RPC 瞬时重试，或补充备用供应商端点。`,
      '',
      '二、致 ZAN / Chainstack 支持群排期问询模板（按需发送）',
      `您好，请问贵司 ${chain.name} Mainnet 节点预计何时滚动更新至 ${signals.mainnetTargetTag || targetDisplay}？${specificAskZh || (signals.rpcWalletCount > 0 ? '该版本涉及部分 JSON-RPC 参数校验变更，我方钱包团队将同步做兼容性观察。' : '本次无共识分叉，我方将保持主备双线在线自动容灾。')}`,
    )
  }

  // 2. Wallet Dev Compatibility Checklist (Zero chain.id hardcoding — driven by real release quotes + AI analysis)
  const devLines = [
    `【钱包研发兼容核对项 · ${chain.name} (${chain.symbol})】`,
    `- 影响资产：${chain.assets}`,
    `- 现网确认阈值：${chain.confirmations} 个区块确认（节点接入：${chain.nodes}）`,
    `- 扫块中断窗口：${suspendRequired ? `需配合停机窗口挂起（${effectiveClock.suspendUtc8}）` : '主网零停机，扫块器与提币签名机持续运行'}`,
  ]

  if (aiInsight?.walletImpact) {
    devLines.push(
      '',
      `✦ AI 针对本所钱包 RPC 接入层的影响研判（${aiInsight.model} 实时生成）`,
      `  ${aiInsight.walletImpact}`,
    )
  }

  devLines.push('', '一、基于跨版本英文 Release 原文的接口与协议核对项')

  if (signals.rpcWalletQuotes.length > 0) {
    signals.rpcWalletQuotes.forEach((q, idx) => {
      devLines.push(
        `${idx + 1}. [${q.tag}] 官方原文摘录：「${q.quote}」——请排查钱包扫块器、手续费预估及交易广播调用 ZAN / Chainstack RPC 时是否兼容。`,
      )
    })
  } else if (signals.quotes.length > 0) {
    signals.quotes.slice(0, 2).forEach((q, idx) => {
      devLines.push(`${idx + 1}. [${q.tag} · ${q.topic}] 官方原文摘录：「${q.quote}」`)
    })
  } else {
    devLines.push('1. 本次版本差集未检出标准充值日志（Transfer / Receipt）或余额查询 JSON-RPC 返回结构破坏性变更，钱包业务代码无需改动。')
  }

  devLines.push(
    '',
    '二、恢复放行验收标准',
    `1. ZAN 与 Chainstack 双端最新块高与 ${chain.explorerName || '官方区块浏览器'} 高度差 <= 2 块，且同一高度 BlockHash 完全一致。`,
    `2. 小额热钱包完成 1 笔充值入账识别（满足 ${chain.confirmations} 个区块确认）与 1 笔提币签名广播闭环验证。`,
  )

  // 3. Operations Announcement (Bilingual Notice vs Interception Guard)
  let opsNotice
  if (suspendRequired) {
    const windowText = effectiveClock.suspendUtc8
    const windowEn = effectiveClock.overdue
      ? 'immediately (target fork height reached; network upgrade verification in progress)'
      : /^\d{4}-\d{2}-\d{2}/.test(windowText)
        ? windowText
        : '30 minutes prior to the scheduled maintenance window (UTC+8)'
    const assetsEn = chain.assetsEn || `${chain.symbol} and supported network tokens`
    const zhTitle = `关于支持 ${chain.name} (${chain.symbol}) 网络升级及暂停充提服务的公告`
    const enTitle = `Notice on Supporting the ${chain.name} (${chain.symbol}) Network Upgrade & Temporary Suspension of Deposits/Withdrawals`
    const zhBody = [
      `尊敬的用户：`,
      `为配合 ${chain.name} (${chain.symbol}) 主网升级${signals.forkName ? `（${signals.forkName} 硬分叉）` : ''}并保障平台资产安全，平台将于 ${windowText} 暂停 ${chain.name} 网络相关代币（${chain.assets}）的充值与提现业务。`,
      '',
      '注意事项：',
      `1. 升级期间，${chain.name} 网络相关币种的现货、合约及站内交易不受影响；`,
      `2. 请勿在暂停窗口期间向平台充值上述网络资产，升级期间链上到账将顺延至网络稳定后自动补录；`,
      `3. 待主网及节点服务升级完成、区块同步与确认完全稳定后，平台将第一时间重新开放充提服务，届时不再另行公告。`,
    ].join('\n')

    const enBody = [
      'Dear Users,',
      `To support the ${chain.name} (${chain.symbol}) mainnet upgrade${signals.forkName ? ` (${signals.forkName} Hard Fork)` : ''} and ensure custody asset safety, deposits and withdrawals on the ${chain.name} network (${assetsEn}) will be temporarily suspended ${windowEn.startsWith('immediately') ? windowEn : `starting at ${windowEn}`}.`,
      '',
      'Please note:',
      `1. Spot, futures, and internal trading of tokens on the ${chain.name} network will remain unaffected.`,
      `2. Please refrain from depositing ${chain.name} assets during the suspension window; any in-flight deposits will be credited once block finality stabilizes.`,
      '3. Deposits and withdrawals will reopen automatically once the upgraded network is verified stable, without a further announcement.',
    ].join('\n')

    opsNotice = {
      suspendRequired: true,
      title: zhTitle,
      windowUtc8: windowText,
      affectedAssets: chain.assets,
      reason:
        aiInsight?.reasoning ||
        (signals.mainnetForkBlock
          ? `命中主网分叉区块 #${signals.mainnetForkBlock.toLocaleString()}，分叉时刻全网共识切换，即使使用 ZAN / Chainstack 托管节点也必须暂停充提，防止分叉链回滚或假充值。`
          : `命中官方主网强制共识升级（Mandatory Upgrade），切换窗口须挂起充提并交叉核实供应商节点同步一致性。`),
      zhBody,
      enBody,
      copyText: `【中文公告】\n${zhTitle}\n\n${zhBody}\n\n----------------------------------------\n\n【English Announcement】\n${enTitle}\n\n${enBody}`,
    }
  } else {
    const baseIntercept =
      delta.newerStable.length === 0
        ? `当前官方最新发布（${signals.blockedPrereleaseTags.join(' / ') || currentVersion}）无生产可用新稳定版（属于 RC / Alpha 候选版或已是最新稳定版），ZAN 与 Chainstack 节点无变更，严禁对外发布停充提公告。`
        : signals.onlyTestnetOrHotfix
          ? `本次强制分叉（${signals.testnetSchedule?.tag}）仅针对 ${signals.testnetSchedule?.network}，官方明确声明 Mainnet activation is not scheduled，主网充提完全不受影响，系统已自动拦截对外停充提公告。`
          : `本次升级（${currentVersion} → ${signals.mainnetTargetTag}）不涉及主网共识硬分叉，依托本所「${chain.nodes}」主备双供应商容灾线路可实现后台无感切换，充提全程零中断，无需对外发布停机公告。`

    const interceptReason = aiInsight?.reasoning ? `${aiInsight.reasoning}（${baseIntercept}）` : baseIntercept
    const csScript = `【客服与大客户值班口径（内部备查 · 免发外部公告）】\n${chain.name} (${chain.symbol}) 充提通道运行正常，底层节点服务采用 ZAN + Chainstack 主备双线无感容灾，不影响主网充值入账与提币时效。`

    opsNotice = {
      suspendRequired: false,
      title: `已拦截对外停充提公告 · ${chain.name} 主网充提保持正常开放`,
      windowUtc8: '全程零中断（免停充提）',
      affectedAssets: '无受影响主网资产',
      reason: interceptReason,
      zhBody: '',
      enBody: '',
      copyText: `【运营公告拦截核定单 · ${chain.name}】\n结论：无需发布对外暂停充提公告\n核定依据：${interceptReason}\n\n${csScript}`,
    }
  }

  return {
    srePlan: vendorLines.join('\n'),
    devChecklist: devLines.join('\n'),
    opsNotice,
  }
}

export async function assessChainUpgrade(body = {}, emit = () => {}, signal = new AbortController().signal, deps = {}) {
  const chain = await resolveChainSpec(body.chainId)
  const mode = body.mode === 'live' ? 'live' : 'snapshot'
  const currentVersion = body.currentVersion ? clean(body.currentVersion, 60) : chain.currentVersion
  if (!parseVersion(currentVersion).valid) {
    throw invalid('基线版本号格式无效，请输入有效的版本标签（如 v1.17.7）。')
  }
  const focusNote = body.focusNote ? clean(body.focusNote, 240) : ''
  const hasCustom = Boolean(body.custom && typeof body.custom === 'object' && String(body.custom.text || '').trim())

  const model = (deps.createModel || createModel)(
    { engine: body.engine || 'small', cloud: body.cloud },
    signal,
    emit,
  )

  const snapChain = await resolveChainSnapshot(chain.id, deps.loadSnapshot)

  const steps = [
    {
      id: 'E1',
      title: '读取接入线路与台账',
      by: '程序基线',
      facts: [
        { label: '公链与客户端', value: `${chain.name} · ${chain.client}`, detail: `GitHub 仓库：${chain.repo}` },
        { label: '已验收基线版本', value: currentVersion, detail: `承载业务：${chain.assets}` },
        {
          label: '外部节点供应商拓扑',
          value: chain.nodes,
          detail: `入账确认阈值：${chain.confirmations} 块 · ${chain.dualActive ? '双供应商主备自动切换' : '单供应商直连'}`,
        },
      ],
      quotes: [],
    },
  ]

  const decisions = []
  const state = {
    chain,
    currentVersion,
    focusNote,
    mode,
    hasCustom,
    customDisplayTag: '',
    delta: null,
    signals: null,
    rawReleases: null,
    telemetry: null,
    clock: null,
    vendorFeed: null,
    vendorCheck: null,
    walletCheck: null,
  }

  const pushProgress = () => emit({ type: 'progress', steps: [...steps], decisions: [...decisions] })
  pushProgress()

  const executed = new Set()
  const allTools = [TOOL_DELTA, TOOL_CLOCK, TOOL_VENDOR, TOOL_WALLET]

  async function ensureDeltaLoaded() {
    if (state.delta) return
    let releases
    if (hasCustom) {
      const built = buildCustomReleases(currentVersion, body.custom)
      releases = built.releases
      state.customDisplayTag = built.displayTag
    } else if (mode === 'live') {
      releases = await (deps.fetchLiveReleases || fetchLiveReleases)(chain.repo, signal)
    } else {
      releases = snapChain.releases
    }
    state.delta = sliceVersionDelta(releases, currentVersion)
    state.signals = extractReleaseSignals(chain, state.delta)
    state.rawReleases = releases
  }

  async function ensureVendorLoaded() {
    if (!state.vendorFeed) {
      state.vendorFeed = await (deps.fetchVendorFeed || fetchVendorFeed)({ mode }, signal)
    }
    return evaluateChainVendorStatus(chain, state.vendorFeed, state.telemetry?.clientVersion)
  }

  async function executeTool(toolName, chosenBy) {
    const id = 'E' + (steps.length + 1)
    if (toolName === TOOL_DELTA) {
      await ensureDeltaLoaded()
      const sourceLabel = hasCustom
        ? '突发通知 / 邮件原文'
        : mode === 'live'
          ? `GitHub 实时源 (${chain.repo})`
          : '快照基线 · GitHub Release'
      if (state.telemetry) {
        state.clock = computeClockWindow(state.telemetry, state.signals)
      }

      const s = state.signals
      const stableNames = state.delta.newerStable.map((r) => (hasCustom ? state.customDisplayTag : r.tag))
      steps.push({
        id,
        title: TOOL_DELTA,
        by: chosenBy,
        sourceUrl: hasCustom ? '' : state.delta.newerStable[0]?.link || state.rawReleases?.[0]?.link || '',
        sourceLabel,
        facts: [
          {
            label: '跨版本差集范围',
            value: stableNames.length
              ? `检出 ${stableNames.length} 个新版本 (${stableNames[0]})`
              : s.blockedPrereleaseTags.length
                ? `无新稳定版（拦截 ${s.blockedPrereleaseTags[0]}）`
                : '已是最新稳定基线',
            detail: stableNames.length
              ? `覆盖区间：(${currentVersion} → ${stableNames.join(', ')}]${s.filteredGreyCount ? ` · 已剔除 ${s.filteredGreyCount} 个 pre-* 灰度标签` : ''}`
              : s.blockedPrereleaseTags.length
                ? `发现候选/预览标签：${s.blockedPrereleaseTags.join(', ')}（严禁切入生产）`
                : `最新公开版本 ${state.delta.latestFeedTag} 不高于当前基线 ${currentVersion}`,
            tone: s.mainnetMandatory ? 'warn' : 'ok',
          },
          {
            label: '共识分叉与强制性',
            value: s.mainnetMandatory
              ? s.mainnetForkBlock
                ? `主网硬分叉 (#${s.mainnetForkBlock.toLocaleString()})`
                : `主网强制升级 (${s.mainnetMandatoryCount || 1} 版)`
              : s.onlyTestnetOrHotfix
                ? `仅 ${s.testnetSchedule.network} 强制分叉`
                : '无主网共识分叉',
            detail: s.mainnetMandatory
              ? s.forkName
                ? `包含主网 ${s.forkName} 协议升级，分叉点前后需挂起充提并核实供应商节点同步`
                : '官方 Release 声明 Mandatory upgrade，涉及交易校验或状态执行一致性'
              : s.onlyTestnetOrHotfix
                ? '官方明确声明主网未排期（Mainnet activation is not scheduled）'
                : '新旧版本共识兼容，不涉及链分裂',
            tone: s.mainnetMandatory ? 'warn' : 'ok',
          },
          {
            label: 'RPC 与底层安全变更',
            value:
              s.securityCount + s.rpcWalletCount > 0
                ? `安全热修 ${s.securityCount} 项 · RPC/执行变更 ${s.rpcWalletCount} 项`
                : '未检出破坏性 RPC 或高危漏洞',
            detail:
              s.rpcWalletCount > 0
                ? s.rpcWalletQuotes[0].quote
                : s.securityCount > 0
                  ? s.securityQuotes[0].quote
                  : '常规客户端性能与同步优化',
            tone: s.securityCount + s.rpcWalletCount > 0 ? 'warn' : 'ok',
          },
        ],
        quotes: s.quotes,
      })
    } else if (toolName === TOOL_CLOCK) {
      let telemetry = snapChain.telemetry
      if (mode === 'live') {
        telemetry = await (deps.fetchLiveTelemetry || fetchLiveTelemetry)(chain, signal)
      }
      state.telemetry = telemetry
      const activeSignals = state.signals || {
        mainnetForkBlock: null,
        mainnetTimestamp: null,
        testnetSchedule: null,
        mainnetMandatory: false,
      }
      state.clock = computeClockWindow(telemetry, activeSignals)
      const unit = chain.kind === 'solana' ? 'Slot' : '区块'
      const explorerHref = chain.explorerBlockUrl ? `${chain.explorerBlockUrl}${telemetry.height}` : ''
      const hashNote = telemetry.hash ? ` · 区块哈希 ${telemetry.hash.slice(0, 14)}…${telemetry.hash.slice(-6)}` : ''
      steps.push({
        id,
        title: TOOL_CLOCK,
        by: chosenBy,
        sourceUrl: explorerHref,
        sourceLabel: explorerHref ? `${chain.explorerName} 链上核验` : '主网区块基线',
        facts: [
          {
            label: `当前主网${unit}高度`,
            value: `#${Number(telemetry.height).toLocaleString()}`,
            detail: `实测出块：约 ${telemetry.blockTimeSec} 秒/${unit}${hashNote}`,
          },
          {
            label: '激活死线与倒计时',
            value: state.clock.activationUtc8,
            detail: state.clock.summary,
            tone: state.clock.overdue || activeSignals.mainnetMandatory ? 'warn' : 'ok',
          },
          {
            label: '充提挂起窗口测算',
            value: state.clock.suspendUtc8,
            detail: state.clock.mode.startsWith('mainnet_')
              ? '按激活时点提前 30 分钟（T - 30min）挂起充值入账与提币广播'
              : '无主网区块高度死线，无需按高度触发停充提',
            tone: state.clock.mode.startsWith('mainnet_') ? 'warn' : 'ok',
          },
        ],
        quotes: [],
      })
    } else if (toolName === TOOL_VENDOR) {
      await ensureDeltaLoaded()
      const vendorStatus = await ensureVendorLoaded()
      state.vendorCheck = buildVendorCheckFacts(chain, state.delta, state.signals, vendorStatus)
      steps.push({
        id,
        title: TOOL_VENDOR,
        by: chosenBy,
        sourceUrl: !vendorStatus.csHealthy ? vendorStatus.csUrl : vendorStatus.zanUrl,
        sourceLabel: !vendorStatus.csHealthy ? 'Chainstack 状态告警页' : 'ZAN 官方状态页',
        facts: state.vendorCheck.items,
        quotes: [],
      })
    } else if (toolName === TOOL_WALLET) {
      await ensureDeltaLoaded()
      state.walletCheck = buildWalletRpcCheck(chain, state.delta, state.signals)
      steps.push({
        id,
        title: TOOL_WALLET,
        by: chosenBy,
        sourceLabel: '钱包 RPC 契约与确认策略',
        facts: state.walletCheck.items,
        quotes: [],
      })
    }
    executed.add(toolName)
  }

  let stopBy = '已完成 3 轮核心工具取证，系统进入最终研判。'

  for (let round = 1; round <= 3; round++) {
    const remainingTools = allTools.filter((t) => !executed.has(t))
    if (remainingTools.length === 0) break

    let options
    if (round === 1) {
      options = [TOOL_DELTA, TOOL_VENDOR]
    } else {
      const hasPendingScheduleClock =
        !executed.has(TOOL_CLOCK) &&
        Boolean(
          state.signals?.mainnetForkBlock ||
            state.signals?.mainnetTimestamp ||
            (state.signals?.onlyTestnetOrHotfix && state.signals?.testnetSchedule?.timestamp),
        )
      if (!executed.has(TOOL_DELTA)) {
        options = [TOOL_DELTA, ...remainingTools.filter((t) => t !== TOOL_DELTA).slice(0, 2)]
      } else if (hasPendingScheduleClock) {
        options = [TOOL_CLOCK, ...remainingTools.filter((t) => t !== TOOL_CLOCK)]
      } else {
        options = [...remainingTools, TOOL_STOP]
      }
    }

    const stepStart = Date.now()
    const reply = await model.ask({
      task: `第 ${round} 步工具决策`,
      maxTokens: 90,
      system:
        '你是数字资产交易所公链升级与外部节点供应商研判 Agent。请根据已有上下文与官方 Release 原文选择下一步取证工具：\n' +
        '- 尚未获取版本差集与 Release 原文时，选「拉取跨版本变更」；\n' +
        '- 原文出现分叉区块高度或激活时间戳时，选「测算链上区块时钟」换算时间窗；\n' +
        '- 需核查外部节点服务商实时健康度与主备容灾状态时，选「核验ZAN与Chainstack状态」；\n' +
        '- 需核查钱包扫块 JSON-RPC 接口兼容与确认数时，选「核对充提扫块与RPC兼容」；\n' +
        '- 若无新稳定版或核心证据已齐备，可选「完成取证并出具方案」。',
      prompt: `${summarizeAgentContext(state, false)}\n候选操作: ${options.join(' / ')}`,
      fields: {
        action: { enum: options },
      },
    })

    const chosen = reply.value.action
    const ms = Date.now() - stepStart
    decisions.push({
      round,
      model: reply.model,
      optionCount: options.length,
      options,
      chosen,
      ms,
    })

    if (chosen === TOOL_STOP) {
      stopBy = `模型在第 ${round} 轮判断核心证据已齐备，主动结束取证。`
      pushProgress()
      break
    }

    await executeTool(chosen, `${reply.model} 选用`)
    if (chosen === TOOL_DELTA && executed.has(TOOL_CLOCK) && state.telemetry) {
      state.clock = computeClockWindow(state.telemetry, state.signals)
      const clockStep = steps.find((s) => s.title === TOOL_CLOCK)
      if (clockStep) {
        clockStep.facts[1] = {
          label: '激活死线与倒计时',
          value: state.clock.activationUtc8,
          detail: state.clock.summary,
          tone: state.clock.overdue || state.signals.mainnetMandatory ? 'warn' : 'ok',
        }
        clockStep.facts[2] = {
          label: '充提挂起窗口测算',
          value: state.clock.suspendUtc8,
          detail: state.clock.mode.startsWith('mainnet_')
            ? '按激活时点提前 30 分钟（T - 30min）挂起充值入账与提币广播'
            : '无主网区块高度死线，无需按高度触发停充提',
          tone: state.clock.mode.startsWith('mainnet_') ? 'warn' : 'ok',
        }
      }
    }
    pushProgress()
  }

  await ensureDeltaLoaded()
  const finalVendorStatus = await ensureVendorLoaded()
  const stepIds = steps.map((s) => s.id)

  // Step A: Structured verdict & evidence citation selection
  const wantInlineNote = Boolean(deps.createModel) && ['deep', 'hybrid', 'cloud'].includes(model.engine)
  const finalFields = {
    verdict: { enum: VERDICTS },
    focus: { enum: FOCUSES },
    cite1: { enum: stepIds },
    cite2: { enum: stepIds },
    ...(wantInlineNote ? { note: { type: 'string', maxLen: 420 } } : {}),
  }

  const finalStart = Date.now()
  const finalReply = await model.ask({
    task: '综合研判处置等级',
    final: true,
    maxTokens: wantInlineNote ? 220 : 110,
    system:
      '你是数字资产交易所公链与钱包架构师。请根据官方英文 Release 原文、链上区块时钟与 ZAN/Chainstack 状态选择 verdict：\n' +
      '- 无新正式稳定版（仅有候选版或已是最新稳定版）或微小补丁 -> 选「维持现网或择期」；\n' +
      '- 强制分叉仅针对测试网且主网未排期 -> 选「仅测试网升级」；\n' +
      '- 正式稳定版无主网分叉，但含节点安全修复或 JSON-RPC 接口变更，由 ZAN/Chainstack 主备跟进 -> 选「供应商跟进免停充提」；\n' +
      '- 包含主网硬分叉（Hard Fork）或主网 Mandatory upgrade 强制共识升级 -> 选「主网挂起充提升级」。',
    prompt: `${summarizeAgentContext(state, false)}\n可用证据编号: ${stepIds.join(', ')}`,
    fields: finalFields,
  })

  decisions.push({
    round: decisions.length + 1,
    model: finalReply.model,
    optionCount: VERDICTS.length,
    options: VERDICTS,
    chosen: finalReply.value.verdict,
    ms: Date.now() - finalStart,
    isFinal: true,
  })

  const guard = evaluateGuardrail(finalReply.value.verdict, state.delta, state.signals)
  const effectiveVerdict = guard.effectiveVerdict

  const knownDigits = collectKnownDigits({
    steps,
    releases: state.delta.newerStable.length ? state.delta.newerStable : state.rawReleases?.slice(0, 3),
    confirmations: chain.confirmations,
  })

  let filteredNoteReason = ''
  const sanitizeField = (rawText) => {
    if (!rawText) return ''
    const cleaned = String(rawText)
      .replace(/^[-•*\d.\s]+/, '')
      .trim()
    if (!cleaned) return ''
    if (verifyNoHallucinatedNumbers(cleaned, knownDigits)) return cleaned
    filteredNoteReason = '模型自由评述中包含未经证据核实的数字，已自动过滤并保留结构化核验结论。'
    return ''
  }

  let architectNote = sanitizeField(finalReply.value.note)
  let changeSummary = ''
  let vendorAsk = ''
  let walletImpact = ''
  let synthesisModel = finalReply.model

  // Step B: Genuine freeform AI semantic reading of raw English release notes & tailored 3-party synthesis
  if (typeof model.chat === 'function' && !finalReply.value.note) {
    const rawForReading = formatRawReleaseCorpus(state.delta, state.signals, 1500)
    const briefReply = await model.chat({
      task: 'AI 精读英文变更原文并撰写三方定制要点',
      maxTokens: 320,
      system:
        '你是数字资产交易所的公链与钱包架构师。本所不自建节点，而是通过 ZAN 与 Chainstack 商用 RPC 扫块与广播交易。请严格依据用户给出的英文 Release 原文与实时状态，直接给出具体的中文技术分析，严禁编造原文未出现的数字。',
      prompt: [
        `【公链与架构】${chain.name} (${chain.symbol}) · 客户端 ${chain.client} · 节点线路：${chain.nodes} · 确认阈值：${chain.confirmations} 块`,
        `【核定处置结论】${effectiveVerdict}（版本区间：${currentVersion} → ${state.customDisplayTag || state.signals.mainnetTargetTag || state.delta.latestFeedTag}）`,
        state.clock ? `【区块时钟】${state.clock.summary}（建议窗口：${state.clock.suspendUtc8}）` : '',
        `【供应商状态】ZAN: ${finalVendorStatus.zanStatusText}；Chainstack: ${finalVendorStatus.csStatusText}`,
        `【官方英文 Release / 通知原文】\n${rawForReading}`,
        `【请针对上述 ${chain.name} 原文，按 1、2、3、4 编号写出 4 句具体中文结论】\n1. 本次英文原文具体改了什么核心技术点？\n2. 结合本所外接 ZAN/Chainstack 架构，为什么采取「${effectiveVerdict}」策略？\n3. 针对本次变更，需要向 ZAN / Chainstack 技术群确认什么具体问题？\n4. 本所钱包研发调用 RPC 接口需要核对什么（还是由供应商内部吸收无需改代码）？`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    })
    synthesisModel = briefReply.model
    const numbered = [...String(briefReply.text || '').matchAll(/(?:^|\n)\s*([1-4])[.、:：)\s]+([^\n]+)/g)]
    const byNum = Object.fromEntries(
      numbered.map((m) => [
        m[1],
        m[2]
          .replace(/^\*{1,2}[^*]{2,14}\*{1,2}\s*[:：]?\s*/, '')
          .replace(/^(?:变更提炼|核心技术点|风控推理|策略原因|供应商问询|确认问题|研发影响|钱包研发)\s*[:：]\s*/, '')
          .trim(),
      ]),
    )
    changeSummary = sanitizeField(byNum['1'] || '')
    const parsedReasoning = sanitizeField(byNum['2'] || '')
    vendorAsk = sanitizeField(byNum['3'] || '')
    walletImpact = sanitizeField(byNum['4'] || '')
    if (parsedReasoning) architectNote = parsedReasoning
    else if (!changeSummary) {
      const firstLine = String(briefReply.text || '').split('\n').map((l) => l.trim()).find(Boolean)
      changeSummary = sanitizeField(firstLine || '')
    }
  }

  const aiInsight = {
    model: synthesisModel,
    changeSummary,
    reasoning: architectNote,
    vendorAsk,
    walletImpact,
  }

  const citedIds = [...new Set([finalReply.value.cite1, finalReply.value.cite2])].filter((id) =>
    stepIds.includes(id),
  )

  const deliverables = buildDeliverables({
    chain,
    currentVersion,
    customDisplayTag: state.customDisplayTag,
    delta: state.delta,
    signals: state.signals,
    clock: state.clock,
    vendorStatus: finalVendorStatus,
    effectiveVerdict,
    aiInsight,
  })

  const levelMap = {
    主网挂起充提升级: 'critical',
    供应商跟进免停充提: 'high',
    仅测试网升级: 'info',
    维持现网或择期: 'low',
  }

  const headlineMap = {
    主网挂起充提升级: `${chain.name} 命中主网强制升级/分叉 · 需确认供应商就绪并挂起充提`,
    供应商跟进免停充提: `${chain.name} 供应商后台跟进版本 · ZAN/Chainstack 主备容灾（免停充提）`,
    仅测试网升级: `${chain.name} 仅测试网排期变更 · 生产主网充提零影响`,
    维持现网或择期:
      state.delta.newerStable.length === 0
        ? `${chain.name} 维持基线 ${currentVersion} 稳定版 · 拦截候选预览版`
        : `${chain.name} 常规维护小版本 · 供应商后台择期跟进（免停充提）`,
  }

  const targetSummary =
    state.customDisplayTag ||
    state.signals.mainnetTargetTag ||
    (state.signals.onlyTestnetOrHotfix
      ? `${state.signals.testnetSchedule?.tag}（仅 ${state.signals.testnetSchedule?.network}）`
      : `维持 ${currentVersion}`)

  const findings = []
  for (const step of steps.slice(1)) {
    findings.push({
      stepId: step.id,
      title: step.title,
      summary: step.facts.map((f) => `${f.label}：${f.value}（${f.detail}）`).join(' '),
      quotes: step.quotes || [],
      sourceUrl: step.sourceUrl || '',
      sourceLabel: step.sourceLabel || '',
    })
  }

  const vendorAlert = !finalVendorStatus.csHealthy
    ? 'Chainstack 存在降级告警 · 锁定 ZAN 主线'
    : !finalVendorStatus.zanHealthy
      ? 'ZAN 存在维护 · 切 Chainstack 备线'
      : state.signals.rpcWalletCount > 0
        ? `ZAN/Chainstack 正常 · 核对 ${state.signals.rpcWalletCount} 项 RPC`
        : state.delta.newerStable.length === 0
          ? 'ZAN/Chainstack 正常 · 拦截 RC 候选版'
          : 'ZAN 与 Chainstack 双线正常'

  return {
    evaluatedAt: new Date().toISOString(),
    mode,
    customMode: hasCustom,
    chain: {
      id: chain.id,
      name: chain.name,
      symbol: chain.symbol,
      client: chain.client,
      repo: chain.repo,
      assets: chain.assets,
      nodes: chain.nodes,
      confirmations: chain.confirmations,
      currentVersion,
      targetVersion: targetSummary,
    },
    verdict: effectiveVerdict,
    modelVerdict: finalReply.value.verdict,
    level: levelMap[effectiveVerdict] || 'low',
    headline: headlineMap[effectiveVerdict],
    focus: finalReply.value.focus,
    citedIds,
    architectNote,
    aiInsight,
    suggestedQuestions: buildSuggestedQuestions(chain, state.delta, state.signals, effectiveVerdict),
    filteredNoteReason,
    guardrail: guard.triggered ? guard.message : '',
    stopBy,
    modelUsed: finalReply.model,
    inferenceCalls: model.used,
    metrics: {
      versionSpan: `${currentVersion} → ${targetSummary}`,
      windowUtc8: state.clock ? state.clock.activationUtc8 : deliverables.opsNotice.windowUtc8,
      depositPolicy: deliverables.opsNotice.suspendRequired ? '需挂起充提保护' : '免停充提（主备双线）',
      infraAlert: vendorAlert,
    },
    steps,
    decisions,
    findings,
    deliverables,
  }
}

export async function askChainQuestion(body = {}, emit = () => {}, signal = new AbortController().signal, deps = {}) {
  const question = clean(body.question, 360)
  const chain = await resolveChainSpec(body.chainId)
  const mode = body.mode === 'live' ? 'live' : 'snapshot'
  const currentVersion = body.currentVersion ? clean(body.currentVersion, 60) : chain.currentVersion
  const hasCustom = Boolean(body.custom && typeof body.custom === 'object' && String(body.custom.text || '').trim())

  const model = (deps.createModel || createModel)(
    { engine: body.engine || 'small', cloud: body.cloud },
    signal,
    emit,
  )

  const snapChain = await resolveChainSnapshot(chain.id, deps.loadSnapshot)
  let releases
  let customDisplayTag = ''
  if (hasCustom) {
    const built = buildCustomReleases(currentVersion, body.custom)
    releases = built.releases
    customDisplayTag = built.displayTag
  } else if (mode === 'live') {
    releases = await (deps.fetchLiveReleases || fetchLiveReleases)(chain.repo, signal)
  } else {
    releases = snapChain.releases
  }

  const telemetry =
    mode === 'live' ? await (deps.fetchLiveTelemetry || fetchLiveTelemetry)(chain, signal) : snapChain.telemetry
  const delta = sliceVersionDelta(releases, currentVersion)
  const signals = extractReleaseSignals(chain, delta)
  const clock = computeClockWindow(telemetry, signals)
  const vendorFeed = await (deps.fetchVendorFeed || fetchVendorFeed)({ mode }, signal)
  const vendorStatus = evaluateChainVendorStatus(chain, vendorFeed, telemetry?.clientVersion)

  const rawCorpus = formatRawReleaseCorpus(delta, signals, 1750)
  const history = Array.isArray(body.history)
    ? body.history
        .slice(-3)
        .map((h) => `问：${String(h.q || '').slice(0, 140)}\n答：${String(h.a || '').slice(0, 240)}`)
        .join('\n')
    : ''

  const releaseSpan = customDisplayTag
    ? `${currentVersion} → ${customDisplayTag}`
    : delta.latestStableTag
      ? `${currentVersion} → ${delta.latestStableTag}`
      : `${currentVersion} (最新标签 ${delta.latestFeedTag})`

  const reply = await model.chat({
    task: `AI 追问解答 · ${chain.name}`,
    maxTokens: 340,
    system:
      '你是数字资产交易所的公链升级与钱包基础设施架构师。请严格依据提供的「官方英文 Release / 通知原文」、「链上实时高度与时钟」及「ZAN / Chainstack 外部供应商状态」，用清晰、直白、专业的中文回答钱包研发、节点值班或风控人员的追问。\n' +
      '核心原则：\n' +
      '1. 本所不自建运维节点，而是通过 ZAN 与 Chainstack 商用 RPC 节点进行充提扫块与交易广播，回答时请站在「外部 RPC 调用方与交易所风控」视角区分哪些是供应商后台处理、哪些需要钱包研发或充提运营配合；\n' +
      '2. 紧扣原文证据直接作答（控制在 3~5 句话、240 字以内），不要讲空泛套话，严禁编造原文未出现的区块号或版本号。',
    prompt: [
      `【公链与本所接入架构】${chain.name} (${chain.symbol}) · 客户端 ${chain.client} · 节点线路：${chain.nodes} · 确认阈值：${chain.confirmations} 块 · 承载资产：${chain.assets}`,
      `【版本跨度】${releaseSpan}`,
      `【链上高度与时钟】当前高度 #${Number(telemetry?.height || 0).toLocaleString()} · ${clock.summary} · 建议停充提窗口：${clock.suspendUtc8}`,
      `【供应商实时状态】ZAN: ${vendorStatus.zanStatusText}；Chainstack: ${vendorStatus.csStatusText}；探测客户端: ${vendorStatus.probedClientVersion}`,
      `【官方英文 Release / 通知原文】\n${rawCorpus}`,
      history ? `【前序对话】\n${history}` : '',
      `【当前追问】${question}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  })

  return {
    question,
    answer: reply.text,
    model: reply.model,
    ms: reply.ms,
    releaseSpan,
    sourceMode: mode,
  }
}
