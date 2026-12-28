import { readFile } from 'node:fs/promises'
import { clean, invalid } from './models.mjs'
import { readRuntimeState, updateRuntimeState } from './runtime-store.mjs'

const snapshotUrl = new URL('./releases-snapshot.json', import.meta.url)
let cachedSnapshot

export const defaultFleet = [
  {
    id: 'polygon',
    name: 'Polygon PoS',
    symbol: 'POL',
    client: 'Bor',
    repo: 'maticnetwork/bor',
    assets: 'POL 及 Polygon USDT / USDC 充提',
    assetsEn: 'POL and Polygon-network USDT / USDC',
    currentVersion: 'v2.11.2',
    versionOptions: ['v2.11.2', 'v2.13.0-beta3', 'v2.13.0'],
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    nodes: 'ZAN 主用 + Chainstack 备用',
    dualActive: true,
    confirmations: 128,
    testnetSandbox: 'Amoy 测试网',
    kind: 'evm',
    explorerName: 'Polygonscan',
    explorerBlockUrl: 'https://polygonscan.com/block/',
    rpcs: ['https://polygon-bor-rpc.publicnode.com', 'https://1rpc.io/matic', 'https://polygon.drpc.org'],
  },
  {
    id: 'tron',
    name: 'TRON',
    symbol: 'TRX',
    client: 'java-tron',
    repo: 'tronprotocol/java-tron',
    assets: 'TRX 及 TRC-20 USDT 主力充提通道',
    assetsEn: 'TRX and TRC-20 tokens (including USDT)',
    currentVersion: 'GreatVoyage-v4.8.2.1',
    versionOptions: ['GreatVoyage-v4.8.2.1', 'GreatVoyage-v4.8.2.3', 'GreatVoyage-v4.8.2.4'],
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    nodes: 'ZAN 主用 + Chainstack 备用',
    dualActive: true,
    confirmations: 19,
    testnetSandbox: 'Nile 测试网',
    kind: 'evm',
    explorerName: 'Tronscan',
    explorerBlockUrl: 'https://tronscan.org/#/block/',
    rpcs: ['https://tron-rpc.publicnode.com/jsonrpc'],
  },
  {
    id: 'eth',
    name: 'Ethereum',
    symbol: 'ETH',
    client: 'Geth',
    repo: 'ethereum/go-ethereum',
    assets: 'ETH / USDT / USDC 及全量 ERC-20',
    assetsEn: 'ETH, USDT, USDC, and all ERC-20 tokens',
    currentVersion: 'v1.17.7',
    versionOptions: ['v1.17.7', 'v1.17.8', 'v1.17.11'],
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    nodes: 'ZAN 主用 + Chainstack 备用',
    dualActive: true,
    confirmations: 12,
    testnetSandbox: 'Hoodi / Sepolia 测试网',
    kind: 'evm',
    explorerName: 'Etherscan',
    explorerBlockUrl: 'https://etherscan.io/block/',
    rpcs: ['https://ethereum-rpc.publicnode.com', 'https://1rpc.io/eth', 'https://eth.drpc.org'],
  },
  {
    id: 'arbitrum',
    name: 'Arbitrum One',
    symbol: 'ARB',
    client: 'Nitro',
    repo: 'OffchainLabs/nitro',
    assets: 'Arbitrum ETH / ARB / USDT / USDC',
    assetsEn: 'Arbitrum One ETH, ARB, USDT, and USDC',
    currentVersion: 'v3.12.2',
    versionOptions: ['v3.11.5', 'v3.12.2', 'v3.13.0'],
    primaryVendor: 'Chainstack',
    backupVendor: 'ZAN',
    nodes: 'Chainstack 主用 + ZAN 备用',
    dualActive: true,
    confirmations: 20,
    testnetSandbox: 'Arbitrum Sepolia',
    kind: 'evm',
    explorerName: 'Arbiscan',
    explorerBlockUrl: 'https://arbiscan.io/block/',
    rpcs: ['https://arbitrum-one-rpc.publicnode.com', 'https://1rpc.io/arb', 'https://arbitrum.drpc.org'],
  },
  {
    id: 'bsc',
    name: 'BNB Smart Chain',
    symbol: 'BNB',
    client: 'BSC Geth',
    repo: 'bnb-chain/bsc',
    assets: 'BNB 及 BEP-20 USDT / USDC 充提',
    assetsEn: 'BNB and BEP-20 tokens (including USDT / USDC)',
    currentVersion: 'v1.8.2-hotfix',
    versionOptions: ['v1.8.2', 'v1.8.2-hotfix', 'v1.8.3'],
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    nodes: 'ZAN 主用 + Chainstack 备用',
    dualActive: true,
    confirmations: 15,
    testnetSandbox: 'Chapel 测试网 (Chain ID 97)',
    kind: 'evm',
    explorerName: 'BscScan',
    explorerBlockUrl: 'https://bscscan.com/block/',
    rpcs: ['https://bsc-rpc.publicnode.com', 'https://1rpc.io/bnb', 'https://bsc.drpc.org'],
  },
  {
    id: 'solana',
    name: 'Solana',
    symbol: 'SOL',
    client: 'Agave',
    repo: 'anza-xyz/agave',
    assets: 'SOL 及 SPL USDT / USDC 充提',
    assetsEn: 'SOL and SPL tokens (including USDT / USDC)',
    currentVersion: 'v4.5.0',
    versionOptions: ['v4.4.2', 'v4.5.0', 'v4.5.1'],
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    nodes: 'ZAN 主用 + Chainstack 备用',
    dualActive: true,
    confirmations: 32,
    testnetSandbox: 'Solana Devnet',
    kind: 'solana',
    explorerName: 'Solscan',
    explorerBlockUrl: 'https://solscan.io/block/',
    rpcs: ['https://solana-rpc.publicnode.com'],
  },
  {
    id: 'bitcoin',
    name: 'Bitcoin',
    symbol: 'BTC',
    client: 'Bitcoin Core',
    repo: 'bitcoin/bitcoin',
    assets: 'BTC 原生 UTXO 充提与冷热归集',
    assetsEn: 'native BTC (Bitcoin network)',
    currentVersion: 'v32.1',
    versionOptions: ['v31.3', 'v32.1'],
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    nodes: 'ZAN 主用 + Chainstack 备用',
    dualActive: true,
    confirmations: 2,
    testnetSandbox: 'Signet 测试网',
    kind: 'btc',
    explorerName: 'Mempool',
    explorerBlockUrl: 'https://mempool.space/block-height/',
    rpcs: ['https://blockstream.info/api'],
  },
]

export async function loadSnapshot() {
  cachedSnapshot ??= JSON.parse(await readFile(snapshotUrl, 'utf8'))
  return cachedSnapshot
}

export function getChainSpec(chainId, customChains = []) {
  const chain = [...defaultFleet, ...customChains].find((item) => item.id === chainId)
  if (!chain) throw invalid('未找到对应的公链节点台账。')
  return chain
}

export async function resolveChainSpec(chainId) {
  const state = await readRuntimeState()
  return getChainSpec(chainId, state.customChains)
}

export async function resolveChainSnapshot(chainId, customLoader) {
  const snapshot = await (customLoader || loadSnapshot)()
  if (snapshot.chains[chainId]) return snapshot.chains[chainId]
  const state = await readRuntimeState()
  if (state.customSnapshots[chainId]) return state.customSnapshots[chainId]
  throw invalid('该公链尚无本地快照数据，请切换至实时联网模式同步。')
}

export function validatePublicHttpsUrl(rawUrl, fieldName = 'RPC 地址') {
  const str = clean(rawUrl, 260)
  let url
  try {
    url = new URL(str)
  } catch {
    throw invalid(`${fieldName}格式无效，请填写完整的 https:// 地址。`)
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw invalid(`${fieldName}必须使用 HTTPS 且不能包含账号密码。`)
  }
  const host = url.hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('[') ||
    /^(?:127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    throw invalid(`${fieldName}仅允许填写公网或合规域名 HTTPS 节点地址。`)
  }
  return url.href
}

export async function registerCustomChain(payload = {}, signal, deps = {}) {
  const name = clean(payload.name, 40)
  const symbol = clean(payload.symbol, 12).toUpperCase()
  if (!/^[A-Z0-9-]{1,12}$/.test(symbol)) throw invalid('代币符号仅允许字母、数字或短横线（如 OP、AVAX）。')
  const client = clean(payload.client, 36)
  const repo = clean(payload.repo, 100)
  if (!/^[A-Za-z0-9_.-]{1,50}\/[A-Za-z0-9_.-]{1,60}$/.test(repo)) {
    throw invalid('GitHub 仓库请按 owner/repo 格式填写（如 ethereum-optimism/op-geth）。')
  }
  const currentVersion = clean(payload.currentVersion, 60)
  if (!parseVersion(currentVersion).valid) {
    throw invalid('现网运行版本格式无效，请填写形如 v1.15.3 的版本号。')
  }
  const kind = ['evm', 'solana', 'btc', 'aptos', 'starknet'].includes(payload.kind)
    ? payload.kind
    : 'evm'
  const rpcUrl = validatePublicHttpsUrl(payload.rpcUrl, '主网 RPC 地址')
  const explorerBlockUrl = payload.explorerBlockUrl
    ? validatePublicHttpsUrl(payload.explorerBlockUrl, '区块浏览器地址')
    : ''
  const confirmations = Number(payload.confirmations ?? 15)
  if (!Number.isInteger(confirmations) || confirmations < 1 || confirmations > 5000) {
    throw invalid('入账确认数须为 1 至 5000 之间的整数。')
  }

  const rawId = (payload.id ? String(payload.id) : name + '-' + symbol)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
  const id = rawId || 'chain-' + Date.now().toString(36)

  if (defaultFleet.some((c) => c.id === id)) {
    throw invalid(`公链标识 ${id} 已存在于默认台账中，可直接修改其现网版本。`)
  }

  const primaryVendor = ['ZAN', 'Chainstack'].includes(payload.primaryVendor)
    ? payload.primaryVendor
    : 'ZAN'
  const backupVendor =
    payload.backupVendor && ['ZAN', 'Chainstack'].includes(payload.backupVendor) && payload.backupVendor !== primaryVendor
      ? payload.backupVendor
      : ''
  const hasDualVendor = Boolean(backupVendor)
  const assets = payload.assets ? clean(payload.assets, 120) : `${symbol} 主网及生态代币充提`
  const nodes = hasDualVendor ? `${primaryVendor} 主用 + ${backupVendor} 备用` : `仅 ${primaryVendor} 单线直连`

  const chain = {
    id,
    custom: true,
    name,
    symbol,
    client,
    repo,
    assets,
    assetsEn: `${symbol} and ${name} network tokens`,
    currentVersion,
    versionOptions: [currentVersion],
    primaryVendor,
    backupVendor,
    nodes,
    dualActive: hasDualVendor,
    confirmations,
    testnetSandbox: `${name} 测试网`,
    kind,
    explorerName: explorerBlockUrl ? `${name} Explorer` : '',
    explorerBlockUrl,
    rpcs: [rpcUrl],
  }

  const [releases, telemetry] = await Promise.all([
    (deps.fetchLiveReleases || fetchLiveReleases)(chain.repo, signal),
    (deps.fetchLiveTelemetry || fetchLiveTelemetry)(chain, signal),
  ])

  const delta = sliceVersionDelta(releases, currentVersion)
  const optionSet = new Set([currentVersion])
  if (delta.latestStableTag) optionSet.add(delta.latestStableTag)
  if (releases[0]?.tag) optionSet.add(releases[0].tag)
  chain.versionOptions = [...optionSet]

  const chainSnapshot = {
    repo: chain.repo,
    capturedAt: new Date().toISOString(),
    releases,
    telemetry,
  }

  await updateRuntimeState((state) => {
    const idx = state.customChains.findIndex((c) => c.id === id)
    if (idx >= 0) state.customChains[idx] = chain
    else state.customChains.push(chain)
    state.customSnapshots[id] = chainSnapshot
    return state
  })

  return summarizeFleetRow(chain, chainSnapshot)
}

export async function removeCustomChain(chainId) {
  const id = clean(chainId, 40)
  if (defaultFleet.some((c) => c.id === id)) {
    throw invalid('内置核心公链不可删除，可通过下拉框调整现网版本。')
  }
  await updateRuntimeState((state) => {
    state.customChains = state.customChains.filter((c) => c.id !== id)
    delete state.customSnapshots[id]
    delete state.overrides[id]
    return state
  })
}

export function parseVersion(rawTag) {
  const tag = String(rawTag || '').trim()
  const grey = /^pre-/i.test(tag)
  const match = tag.match(/v?(\d+(?:\.\d+)+)(.*)$/i)
  if (!match) {
    return { raw: tag, valid: false, nums: [], hotfix: 0, pre: tag, isPrerelease: true, grey: true }
  }
  const nums = match[1].split('.').map((n) => Number(n))
  const suffix = (match[2] || '').trim()
  const isHotfix = !grey && /^[-._]?hotfix(\d*)$/i.test(suffix)
  const hotfix = isHotfix ? Number(suffix.match(/(\d+)$/)?.[1] || 1) : 0
  const preMatch = grey
    ? tag
    : suffix && !isHotfix && /(?:alpha|beta|rc|dev|pre)/i.test(suffix)
      ? suffix.replace(/^[-._]/, '')
      : null
  return {
    raw: tag,
    valid: true,
    nums,
    hotfix,
    pre: preMatch,
    isPrerelease: Boolean(grey || preMatch),
    grey,
  }
}

export function compareVersions(leftTag, rightTag) {
  const a = typeof leftTag === 'string' ? parseVersion(leftTag) : leftTag
  const b = typeof rightTag === 'string' ? parseVersion(rightTag) : rightTag
  if (!a.valid && !b.valid) return a.raw.localeCompare(b.raw)
  if (!a.valid) return -1
  if (!b.valid) return 1
  const len = Math.max(a.nums.length, b.nums.length)
  for (let i = 0; i < len; i++) {
    const diff = (a.nums[i] || 0) - (b.nums[i] || 0)
    if (diff !== 0) return diff
  }
  const rankA = a.isPrerelease ? -1 : a.hotfix > 0 ? 1 : 0
  const rankB = b.isPrerelease ? -1 : b.hotfix > 0 ? 1 : 0
  if (rankA !== rankB) return rankA - rankB
  if (a.hotfix !== b.hotfix) return a.hotfix - b.hotfix
  return String(a.pre || '').localeCompare(String(b.pre || ''), undefined, { numeric: true })
}

export function isBodyPrerelease(release) {
  return /\b(?:for testing only|do not deploy to mainnet|release candidate \d+|pre-release for testnet validation)\b/i.test(
    `${release.title || ''}\n${release.body || ''}`,
  )
}

export function sliceVersionDelta(releases, currentVersion) {
  const current = parseVersion(currentVersion)
  if (!current.valid) throw invalid('现网版本号格式无效，请输入形如 v1.17.7 的版本标签。')

  const newerStable = []
  const newerPrereleases = []
  const companionNotes = []
  const allPrereleases = []

  for (const rel of releases) {
    const parsed = parseVersion(rel.tag)
    const pre = parsed.isPrerelease || isBodyPrerelease(rel)
    if (pre) allPrereleases.push(rel)
    const cmp = compareVersions(parsed, current)
    if (cmp <= 0) continue
    if (pre) {
      newerPrereleases.push(rel)
    } else {
      newerStable.push(rel)
    }
  }

  newerStable.sort((a, b) => compareVersions(b.tag, a.tag))
  newerPrereleases.sort((a, b) => compareVersions(b.tag, a.tag))

  // Some clients (e.g. Polygon Bor) put detailed flag docs in same-version beta notes promoted into stable.
  if (newerStable.length > 0) {
    const topNums = parseVersion(newerStable[0].tag).nums.join('.')
    for (const pre of newerPrereleases) {
      const parsed = parseVersion(pre.tag)
      if (!parsed.grey && parsed.nums.join('.') === topNums) companionNotes.push(pre)
    }
  }

  return {
    currentVersion,
    newerStable,
    newerPrereleases,
    companionNotes,
    recentFeedPrereleases: allPrereleases.slice(0, 3),
    latestFeedTag: releases[0]?.tag || currentVersion,
    latestStableTag: newerStable[0]?.tag || null,
  }
}

function cleanHtml(html) {
  return html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h1|h2|h3|h4|tr|ul|ol)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

async function fetchRetry(url, init, signal, tries = 2) {
  let lastErr
  for (let i = 0; i < tries; i++) {
    try {
      const timeout = AbortSignal.timeout(5500)
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
      const res = await fetch(url, { ...init, signal: combined })
      if (!res.ok) throw Error(`HTTP ${res.status}`)
      return res
    } catch (err) {
      if (signal?.aborted) throw err
      lastErr = err
      if (i + 1 < tries) await new Promise((r) => setTimeout(r, 250 * (i + 1)))
    }
  }
  throw lastErr
}

export async function fetchLiveReleases(repo, signal) {
  const res = await fetchRetry(
    `https://github.com/${repo}/releases.atom`,
    { headers: { 'User-Agent': 'Mozilla/5.0 ChainSentinel/1.0', Accept: 'application/atom+xml' } },
    signal,
    2,
  )
  const xml = await res.text()
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 10)
  if (!entries.length) throw Error(`未解析到 ${repo} 的 GitHub Release 条目。`)
  return entries.map((m) => {
    const entry = m[1]
    const id = (entry.match(/<id>([\s\S]*?)<\/id>/) || [])[1] || ''
    const tag = decodeURIComponent(id.split('/').pop() || '').trim()
    const title = ((entry.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || tag).trim()
    const updated = ((entry.match(/<updated>([\s\S]*?)<\/updated>/) || [])[1] || '').trim()
    const link = ((entry.match(/<link[^>]*href="([^"]+)"/) || [])[1] || '').trim()
    const contentRaw = ((entry.match(/<content[^>]*>([\s\S]*?)<\/content>/) || [])[1] || '').trim()
    return {
      tag,
      title: cleanHtml(title),
      publishedAt: updated,
      link,
      body: cleanHtml(contentRaw).slice(0, 4500),
    }
  })
}

export async function fetchLiveTelemetry(chain, signal) {
  let lastErr
  for (const rpc of chain.rpcs) {
    try {
      if (chain.kind === 'evm') {
        const call = async (method, params) => {
          const res = await fetchRetry(
            rpc,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
            },
            signal,
            2,
          )
          const data = await res.json()
          if (data.error) throw Error(data.error.message || 'RPC error')
          return data.result
        }
        const hexHeight = await call('eth_blockNumber', [])
        const latestNum = parseInt(hexHeight, 16)
        const earlierNum = Math.max(1, latestNum - 100)
        const [latestBlk, earlierBlk, clientVersion] = await Promise.all([
          call('eth_getBlockByNumber', ['0x' + latestNum.toString(16), false]),
          call('eth_getBlockByNumber', ['0x' + earlierNum.toString(16), false]),
          call('web3_clientVersion', []).catch(() => ''),
        ])
        const tLatest = parseInt(latestBlk.timestamp, 16)
        const tEarlier = parseInt(earlierBlk.timestamp, 16)
        const blockTimeSec =
          latestNum > earlierNum && tLatest > tEarlier
            ? Number(((tLatest - tEarlier) / (latestNum - earlierNum)).toFixed(2))
            : 2
        return {
          height: latestNum,
          hash: latestBlk.hash || '',
          clientVersion: typeof clientVersion === 'string' ? clientVersion : '',
          timestamp: new Date(tLatest * 1000).toISOString(),
          blockTimeSec,
          rpc,
          live: true,
        }
      }
      if (chain.kind === 'solana') {
        const [slotRes, verRes] = await Promise.all([
          fetchRetry(
            rpc,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot', params: [] }),
            },
            signal,
            2,
          ),
          fetchRetry(
            rpc,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'getVersion', params: [] }),
            },
            signal,
            1,
          ).catch(() => null),
        ])
        const data = await slotRes.json()
        const verJson = verRes ? await verRes.json().catch(() => null) : null
        const coreVer = verJson?.result?.['solana-core'] ? `solana-core/${verJson.result['solana-core']}` : ''
        return {
          height: Number(data.result),
          clientVersion: coreVer,
          timestamp: new Date().toISOString(),
          blockTimeSec: 0.4,
          rpc,
          live: true,
        }
      }
      if (chain.kind === 'aptos') {
        const res = await fetchRetry(rpc, {}, signal, 2)
        const data = await res.json()
        return {
          height: Number(data.block_height || 0),
          clientVersion: data.git_hash ? `aptos-core/${String(data.git_hash).slice(0, 10)}` : '',
          timestamp: new Date().toISOString(),
          blockTimeSec: 0.5,
          rpc,
          live: true,
        }
      }
      if (chain.kind === 'starknet') {
        const res = await fetchRetry(
          rpc,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'starknet_blockNumber', params: [] }),
          },
          signal,
          2,
        )
        const data = await res.json()
        return {
          height: Number(data.result || 0),
          timestamp: new Date().toISOString(),
          blockTimeSec: 2,
          rpc,
          live: true,
        }
      }
      if (chain.kind === 'btc') {
        const [res, hashRes] = await Promise.all([
          fetchRetry(`${rpc}/blocks/tip/height`, {}, signal, 2),
          fetchRetry(`${rpc}/blocks/tip/hash`, {}, signal, 2),
        ])
        const height = Number((await res.text()).trim())
        const hash = (await hashRes.text()).trim()
        return {
          height,
          hash,
          timestamp: new Date().toISOString(),
          blockTimeSec: 600,
          rpc,
          live: true,
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err
      lastErr = err
    }
  }
  throw lastErr || Error(`无法连接 ${chain.name} 主网 RPC。`)
}

function collectQuotes(releases, matcher, topic, limit = 2) {
  const hits = []
  for (const rel of releases) {
    const lines = String(rel.body || '')
      .split('\n')
      .map((line) => line.replace(/^-\s*/, '').trim())
      .filter(Boolean)
    for (const line of lines) {
      if (matcher.test(line) && line.length >= 14) {
        const cleanLine = line.slice(0, 220)
        if (!hits.some((h) => h.quote === cleanLine)) {
          hits.push({ tag: rel.tag, link: rel.link, topic, quote: cleanLine })
          if (hits.length >= limit) return hits
        }
      }
    }
  }
  return hits
}

export function extractReleaseSignals(chain, delta) {
  const stable = delta.newerStable
  const inspectDocs = [...stable, ...delta.companionNotes]
  const combinedStableText = stable.map((r) => `${r.tag}\n${r.title}\n${r.body}`).join('\n\n')
  const combinedInspectText = inspectDocs.map((r) => `${r.tag}\n${r.title}\n${r.body}`).join('\n\n')

  const mainnetNotScheduled =
    /mainnet (?:activation )?is not scheduled|mainnet (?:is )?unaffected|other networks are unaffected|主网未排期|主网不受影响|仅限?测试网/i.test(
      combinedStableText,
    )

  // Detect hardfork name if mentioned
  const forkNameMatch =
    combinedStableText.match(/\b([A-Z][a-zA-Z0-9_-]{2,20})\s+[Hh]ard\s*[Ff]ork\b/) ||
    combinedStableText.match(/\bthe\s+([A-Z][a-zA-Z0-9_-]{2,20})\s+[Ff]ork\b/)
  const forkName =
    forkNameMatch && !['This', 'The', 'Both', 'Future', 'Fork'].includes(forkNameMatch[1])
      ? forkNameMatch[1]
      : null

  // Detect Mainnet target fork block
  let mainnetForkBlock = null
  const hasTestnetWord = /\b(?:testnet|chapel|amoy|sepolia|hoodi|holesky|devnet|signet|nile)\b|测试网/i.test(
    combinedStableText,
  )
  const tableMainnetBlock =
    combinedStableText.match(/Mainnet\s*\n\s*([\d,]{5,12})\b/i) ||
    combinedStableText.match(/mainnet[^\n.]{0,55}?\b(?:block|height)\s+#?([\d,]{5,12})\b/i) ||
    combinedStableText.match(/all mainnet nodes must upgrade before block\s+#?([\d,]{5,12})\b/i) ||
    combinedStableText.match(/主网[^\n。]{0,35}?(?:区块|高度)\s*#?([\d,]{5,12})/i) ||
    (!hasTestnetWord &&
      (combinedStableText.match(/\b(?:before|at|reach)\s+(?:block|height)\s+#?([\d,]{6,12})\b/i) ||
        combinedStableText.match(/(?:目标区块|分叉高度|区块高度)\s*[:：#]?\s*([\d,]{6,12})/i)))
  if (tableMainnetBlock && !mainnetNotScheduled) {
    mainnetForkBlock = Number(tableMainnetBlock[1].replace(/,/g, ''))
  }

  // Detect Mainnet vs Testnet timestamp schedule
  let mainnetTimestamp = null
  let testnetSchedule = null
  let latestIsTestnetOnly = false
  for (const rel of stable) {
    const text = rel.body || ''
    const tsMatch = text.match(/(?:unix\s+)?timestamp\s+(\d{10})\b/i)
    const testMatch = text.match(/\b(Chapel|Amoy|Sepolia|Hoodi|Holesky|Devnet|Signet|Nile)\b/i)
    const relTestnetAudience =
      /Target Audience:\s*All [^\n]*testnet/i.test(text) ||
      /Mandatory Update Required:\s*Yes,\s*for all [^\n]*testnet/i.test(text) ||
      /mainnet (?:activation )?is not scheduled/i.test(text) ||
      /other networks are unaffected/i.test(text)
    if (
      testMatch &&
      (relTestnetAudience ||
        new RegExp(`${testMatch[1]}\\s+(?:testnet\\s+)?node operators (?:should|must) upgrade`, 'i').test(text))
    ) {
      if (!testnetSchedule) {
        testnetSchedule = {
          tag: rel.tag,
          link: rel.link,
          network: `${testMatch[1]} 测试网`,
          timestamp: tsMatch ? Number(tsMatch[1]) : null,
          forkName,
          testnetOnlyRelease: relTestnetAudience,
        }
      }
      if (rel === stable[0] && relTestnetAudience) {
        latestIsTestnetOnly = true
      }
    } else if (tsMatch && !testMatch && !relTestnetAudience) {
      mainnetTimestamp = Number(tsMatch[1])
    }
  }

  // Count mainnet mandatory releases vs testnet mandatory releases
  const mainnetMandatoryReleases = stable.filter((rel) => {
    const text = rel.body || ''
    const hasMandatory =
      /\b(?:Notice\s+Mandatory upgrade|All mainnet nodes must upgrade|Mandatory upgrade\.|主网强制升级|必须完成主网升级)\b/i.test(
        text,
      ) ||
      (/Mandatory Update Required:\s*Yes/i.test(text) && !/\btestnet\b/i.test(text))
    const onlyTestnet =
      /Mandatory Update Required:\s*Yes,\s*for all [^\n]*testnet/i.test(text) ||
      /mainnet (?:activation )?is not scheduled/i.test(text)
    return hasMandatory && !onlyTestnet
  })

  const mainnetMandatory = Boolean(mainnetForkBlock || mainnetTimestamp || mainnetMandatoryReleases.length > 0)

  // Detect security / DoS / deadlock hotfixes in stable delta
  const securityQuotes = collectQuotes(
    stable,
    /\b(?:security-focused|DoS|denial[- ]of[- ]service|vulnerability|CVE-\d+|deadlock|database corruption|crash the node)\b|安全漏洞|死锁|拒绝服务/i,
    '安全与稳定性修复',
    3,
  )

  // Detect infrastructure / CLI / health probe / entrypoint breaking changes
  const entrypointQuotes = collectQuotes(
    inspectDocs,
    /overriding the entrypoint|--validation\.wasm\.allowed-wasm-module-roots|split-val-entry\.sh/i,
    '容器 Entrypoint 启动参数',
    2,
  )
  const probeQuotes = collectQuotes(
    inspectDocs,
    /\/health[^\n]*(?:503|head age)|critical_returns_503|--health\.max-head-age/i,
    '健康检查探针变更',
    2,
  )
  const breakingConfigQuotes = collectQuotes(
    inspectDocs,
    /^Breaking:|removed (?:the )?--[\w.*-]+|Require Event Plugin|Do not use the links provided by GitHub/i,
    '配置与制品校验约束',
    3,
  )
  const rpcWalletQuotes = collectQuotes(
    inspectDocs,
    /\b(?:JSON-RPC|eth_getLogs|eth_getBlockReceipts|eth_call|eth_estimateGas|eth_getProof|eth_feeHistory|Stylus activation is refused|conditional transactions in flight|SELFDESTRUCT|contract deployment transaction validation|operations execution consistency)\b/i,
    '钱包 RPC 接口与执行层兼容',
    4,
  )
  const forkQuotes = collectQuotes(
    stable,
    /\b(?:must upgrade before block|Mandatory Update Required|Mandatory upgrade|Mainnet activation is not scheduled|fork ID changes|stop following the chain)\b|强制升级|硬分叉/i,
    '升级强制性与分叉排期',
    3,
  )
  const prereleaseQuotes = collectQuotes(
    delta.newerPrereleases.length ? delta.newerPrereleases : delta.recentFeedPrereleases,
    /\b(?:Do not deploy to mainnet|for testing only|release candidate|Tree-SHA512)\b/i,
    '预览版 / 候选版拦截依据',
    2,
  )

  // Determine recommended target tag for Mainnet vs Testnet
  let mainnetTargetTag = delta.latestStableTag
  if (latestIsTestnetOnly && testnetSchedule && stable[0]?.tag === testnetSchedule.tag && !mainnetMandatory) {
    const nonTestnetStable = stable.find((r) => r.tag !== testnetSchedule.tag)
    mainnetTargetTag = nonTestnetStable ? nonTestnetStable.tag : null
  }

  const onlyTestnetFork = Boolean(latestIsTestnetOnly && testnetSchedule && !mainnetMandatory && !mainnetTargetTag)

  const entrypointCollision = false
  const probeCollision = false

  const quotes = [
    ...forkQuotes,
    ...securityQuotes,
    ...entrypointQuotes,
    ...probeQuotes,
    ...breakingConfigQuotes,
    ...rpcWalletQuotes,
    ...prereleaseQuotes,
  ].slice(0, 6)

  if (quotes.length === 0 && stable[0]) {
    const firstLine = String(stable[0].body || '')
      .split('\n')
      .map((s) => s.trim())
      .find((s) => s.length > 12)
    if (firstLine) {
      quotes.push({
        tag: stable[0].tag,
        link: stable[0].link,
        topic: '版本变更摘要',
        quote: firstLine.slice(0, 220),
      })
    }
  }

  return {
    mainnetMandatory,
    mainnetMandatoryCount: mainnetMandatoryReleases.length,
    mainnetForkBlock,
    mainnetTimestamp,
    mainnetNotScheduled,
    forkName,
    testnetSchedule,
    mainnetTargetTag,
    securityCount: securityQuotes.length,
    entrypointCollision,
    probeCollision,
    breakingCount: breakingConfigQuotes.length + entrypointQuotes.length + probeQuotes.length,
    rpcWalletCount: rpcWalletQuotes.length,
    hasStableUpdate: Boolean(mainnetTargetTag),
    onlyTestnetOrHotfix: onlyTestnetFork,
    hasTestnetSchedule: Boolean(testnetSchedule),
    blockedPrereleaseTags: delta.newerPrereleases.filter((r) => !r.tag.startsWith('pre-')).map((r) => r.tag),
    filteredGreyCount: delta.newerPrereleases.filter((r) => r.tag.startsWith('pre-')).length,
    quotes,
    securityQuotes,
    entrypointQuotes,
    probeQuotes,
    breakingConfigQuotes,
    rpcWalletQuotes,
    combinedInspectText: combinedInspectText.slice(0, 3000),
  }
}

export function formatUtc8(ms) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms))
  const get = (type) => parts.find((p) => p.type === type)?.value || '00'
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')} (UTC+8)`
}

export function computeClockWindow(telemetry, signals) {
  const refMs = telemetry.timestamp ? Date.parse(telemetry.timestamp) : Date.now()
  const height = Number(telemetry.height)
  const blockTimeSec = Number(telemetry.blockTimeSec || 2)

  if (signals.mainnetForkBlock) {
    const deltaBlocks = signals.mainnetForkBlock - height
    const deltaMs = Math.round(deltaBlocks * blockTimeSec * 1000)
    const activationMs = refMs + deltaMs
    const suspendMs = activationMs - 30 * 60 * 1000
    const overdue = deltaBlocks <= 0
    return {
      mode: overdue ? 'mainnet_block_overdue' : 'mainnet_block_countdown',
      currentHeight: height,
      blockTimeSec,
      targetBlock: signals.mainnetForkBlock,
      deltaBlocks,
      overdue,
      hoursRemaining: Number((deltaMs / 3600000).toFixed(1)),
      activationUtc8: formatUtc8(activationMs),
      suspendUtc8: overdue ? '立即挂起（分叉高度已激活）' : formatUtc8(suspendMs),
      summary: overdue
        ? `主网当前高度 #${height.toLocaleString()}，目标分叉高度 #${signals.mainnetForkBlock.toLocaleString()} 已激活（超出 ${Math.abs(deltaBlocks).toLocaleString()} 块），未升级节点存在脱网停摆风险，需立即挂起充提并紧急补升。`
        : `主网当前高度 #${height.toLocaleString()}（约 ${blockTimeSec}s/块），距分叉高度 #${signals.mainnetForkBlock.toLocaleString()} 剩余 ${deltaBlocks.toLocaleString()} 块（约 ${(deltaMs / 3600000).toFixed(1)} 小时），预计 ${formatUtc8(activationMs)} 激活，建议于 ${formatUtc8(suspendMs)} 提前 30 分钟暂停充提。`,
    }
  }

  if (signals.mainnetTimestamp) {
    const activationMs = signals.mainnetTimestamp * 1000
    const deltaMs = activationMs - refMs
    const overdue = deltaMs <= 0
    const suspendMs = activationMs - 30 * 60 * 1000
    return {
      mode: overdue ? 'mainnet_ts_overdue' : 'mainnet_ts_countdown',
      currentHeight: height,
      blockTimeSec,
      targetTimestamp: signals.mainnetTimestamp,
      overdue,
      hoursRemaining: Number((deltaMs / 3600000).toFixed(1)),
      activationUtc8: formatUtc8(activationMs),
      suspendUtc8: overdue ? '立即挂起（分叉时间已到达）' : formatUtc8(suspendMs),
      summary: overdue
        ? `主网激活时间戳 ${signals.mainnetTimestamp}（${formatUtc8(activationMs)}）已到达，需立即挂起充提并完成版本切换。`
        : `主网预计于 ${formatUtc8(activationMs)}（剩余约 ${(deltaMs / 3600000).toFixed(1)} 小时）激活硬分叉，建议于 ${formatUtc8(suspendMs)} 提前 30 分钟挂起充提。`,
    }
  }

  if (signals.onlyTestnetOrHotfix && signals.testnetSchedule?.timestamp) {
    const activationMs = signals.testnetSchedule.timestamp * 1000
    const deltaMs = activationMs - refMs
    return {
      mode: 'testnet_ts_countdown',
      currentHeight: height,
      blockTimeSec,
      targetTimestamp: signals.testnetSchedule.timestamp,
      overdue: deltaMs <= 0,
      hoursRemaining: Number((deltaMs / 3600000).toFixed(1)),
      activationUtc8: `${formatUtc8(activationMs)} · ${signals.testnetSchedule.network}`,
      suspendUtc8: '主网免停充提（仅测试网排期）',
      summary: `${signals.testnetSchedule.network}排期于 ${formatUtc8(activationMs)} 激活（Unix ${signals.testnetSchedule.timestamp}）；主网当前高度 #${height.toLocaleString()}（${blockTimeSec}s/块），主网未排期分叉，无需中断主网充提。`,
    }
  }

  return {
    mode: 'no_deadline',
    currentHeight: height,
    blockTimeSec,
    overdue: false,
    activationUtc8: signals.mainnetMandatory ? '按运维维护窗口切流' : '无区块高度死线（低峰期滚动）',
    suspendUtc8: signals.mainnetMandatory ? '维护切流前 30 分钟挂起' : '免停充提',
    summary: signals.mainnetMandatory
      ? `主网当前高度 #${height.toLocaleString()}（${blockTimeSec}s/块），官方标记为主网强制共识升级（未绑定单一区块高度死线），需预约低峰维护窗口挂起充提并完成全节点切流。`
      : `主网当前高度 #${height.toLocaleString()}（${blockTimeSec}s/块），无主网分叉高度死线，支持在双活架构下按节点滚动重启。`,
  }
}

export function summarizeFleetRow(chain, chainData, overrideVersion) {
  const currentVersion = overrideVersion || chain.currentVersion
  const releases = chainData.releases || []
  const telemetry = chainData.telemetry || { height: 0, blockTimeSec: 0 }
  const delta = sliceVersionDelta(releases, currentVersion)
  const signals = extractReleaseSignals(chain, delta)

  let lagLabel = '已是最新稳定版'
  let urgency = 'low'

  if (signals.mainnetForkBlock || signals.mainnetTimestamp) {
    lagLabel = signals.forkName ? `主网 ${signals.forkName} 硬分叉` : '主网硬分叉必升'
    urgency = 'critical'
  } else if (signals.mainnetMandatory) {
    lagLabel =
      signals.mainnetMandatoryCount > 1
        ? `滞后 ${signals.mainnetMandatoryCount} 版强制升级`
        : '主网强制升级'
    urgency = 'critical'
  } else if (signals.onlyTestnetOrHotfix) {
    lagLabel = `仅 ${signals.testnetSchedule.network}分叉`
    urgency = 'info'
  } else if (signals.securityCount > 0 || signals.rpcWalletCount > 0) {
    lagLabel =
      signals.rpcWalletCount > 0 && signals.securityCount === 0
        ? `跨 ${delta.newerStable.length} 版 · 含 RPC 兼容变更`
        : `跨 ${delta.newerStable.length} 版 · 含安全与底层修复`
    urgency = 'high'
  } else if (delta.newerStable.length > 0) {
    lagLabel = `落后 ${delta.newerStable.length} 个稳定版`
    urgency = 'normal'
  } else if (signals.blockedPrereleaseTags.length > 0) {
    lagLabel = `仅 ${signals.blockedPrereleaseTags[0]} 候选版`
    urgency = 'low'
  }

  const displayLatest =
    delta.latestStableTag ||
    (signals.onlyTestnetOrHotfix && delta.newerStable[0]?.tag) ||
    signals.blockedPrereleaseTags[0] ||
    currentVersion

  return {
    ...chain,
    currentVersion,
    latestTag: displayLatest,
    latestFeedTag: releases[0]?.tag || currentVersion,
    latestPublishedAt: releases[0]?.publishedAt || '',
    latestLink: releases[0]?.link || `https://github.com/${chain.repo}/releases`,
    stableBehindCount: delta.newerStable.length,
    blockedPrereleaseTags: signals.blockedPrereleaseTags,
    lagLabel,
    urgency,
    telemetry,
  }
}

export async function getFleetOverview({ mode = 'snapshot', overrides, persistOverrides = false } = {}, signal) {
  const snapshot = await loadSnapshot()
  let state = await readRuntimeState()
  if (persistOverrides && overrides && typeof overrides === 'object') {
    state = await updateRuntimeState((draft) => {
      draft.overrides = overrides
      return draft
    })
  }
  const activeOverrides = overrides || state.overrides || {}
  const allChains = [...defaultFleet, ...(state.customChains || [])]

  const refreshedCustomSnaps = {}
  const rows = await Promise.all(
    allChains.map(async (chain) => {
      const snapChain = snapshot.chains[chain.id] || state.customSnapshots[chain.id] || {
        repo: chain.repo,
        releases: [],
        telemetry: { height: 0, blockTimeSec: 2 },
      }
      let chainData = snapChain
      let liveError = ''
      if (mode === 'live') {
        try {
          const [releases, telemetry] = await Promise.all([
            fetchLiveReleases(chain.repo, signal),
            fetchLiveTelemetry(chain, signal),
          ])
          chainData = { repo: chain.repo, capturedAt: new Date().toISOString(), releases, telemetry }
          if (chain.custom) refreshedCustomSnaps[chain.id] = chainData
        } catch (err) {
          liveError = err.message || '实时源连接失败，已回退本地快照'
        }
      }
      return {
        ...summarizeFleetRow(chain, chainData, activeOverrides[chain.id]),
        sourceMode: mode === 'live' && !liveError ? 'live' : 'snapshot',
        liveError,
      }
    }),
  )

  if (Object.keys(refreshedCustomSnaps).length > 0) {
    state = await updateRuntimeState((draft) => {
      Object.assign(draft.customSnapshots, refreshedCustomSnaps)
      return draft
    })
  }

  return {
    capturedAt: mode === 'live' ? new Date().toISOString() : snapshot.capturedAt,
    mode,
    overrides: activeOverrides,
    schedule: state.schedule,
    lastPatrol: state.lastPatrol,
    fleet: rows,
  }
}
