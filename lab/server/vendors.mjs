import { readFile } from 'node:fs/promises'

const vendorSnapUrl = new URL('./vendors-snapshot.json', import.meta.url)
let cachedVendorSnap

export async function loadVendorSnapshot() {
  cachedVendorSnap ??= JSON.parse(await readFile(vendorSnapUrl, 'utf8'))
  return cachedVendorSnap
}

// 14 live-verified mainstream public chains supported across ZAN / Chainstack / PublicNode
export const MAINSTREAM_CATALOG = [
  {
    id: 'optimism',
    name: 'Optimism',
    zanGroup: 'Optimism',
    symbol: 'OP',
    client: 'op-geth',
    repo: 'ethereum-optimism/op-geth',
    currentVersion: 'v1.101702.1',
    kind: 'evm',
    rpcUrl: 'https://optimism-rpc.publicnode.com',
    explorerBlockUrl: 'https://optimistic.etherscan.io/block/',
    confirmations: 20,
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    assets: 'OP / ETH 及 Optimism USDT / USDC 充提',
  },
  {
    id: 'base',
    name: 'Base',
    zanGroup: 'Base',
    symbol: 'BASE',
    client: 'op-geth',
    repo: 'base/op-geth',
    currentVersion: 'v1.101608.0',
    kind: 'evm',
    rpcUrl: 'https://base-rpc.publicnode.com',
    explorerBlockUrl: 'https://basescan.org/block/',
    confirmations: 20,
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    assets: 'Base ETH / USDC 及生态代币充提',
  },
  {
    id: 'avalanche',
    name: 'Avalanche C-Chain',
    zanGroup: 'Avalanche',
    symbol: 'AVAX',
    client: 'AvalancheGo',
    repo: 'ava-labs/avalanchego',
    currentVersion: 'v1.15.2',
    kind: 'evm',
    rpcUrl: 'https://avalanche-c-chain-rpc.publicnode.com/ext/bc/C/rpc',
    explorerBlockUrl: 'https://snowtrace.io/block/',
    confirmations: 12,
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    assets: 'AVAX 及 Avalanche USDT / USDC 充提',
  },
  {
    id: 'mantle',
    name: 'Mantle',
    zanGroup: 'Mantle',
    symbol: 'MNT',
    client: 'op-geth',
    repo: 'mantlenetworkio/op-geth',
    currentVersion: 'v1.6.2',
    kind: 'evm',
    rpcUrl: 'https://mantle-rpc.publicnode.com',
    explorerBlockUrl: 'https://mantlescan.xyz/block/',
    confirmations: 20,
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    assets: 'MNT / USDT / USDC 充提',
  },
  {
    id: 'aptos',
    name: 'Aptos',
    zanGroup: 'Aptos',
    symbol: 'APT',
    client: 'aptos-core',
    repo: 'aptos-labs/aptos-core',
    currentVersion: 'aptos-node-v1.39.2',
    kind: 'aptos',
    rpcUrl: 'https://aptos-rest.publicnode.com/v1',
    explorerBlockUrl: 'https://aptoscan.com/block/',
    confirmations: 10,
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    assets: 'APT 及原生 USDT / USDC 充提',
  },
  {
    id: 'starknet',
    name: 'Starknet',
    zanGroup: 'Starknet',
    symbol: 'STRK',
    client: 'Pathfinder',
    repo: 'eqlabs/pathfinder',
    currentVersion: 'v0.24.1',
    kind: 'starknet',
    rpcUrl: 'https://starknet-rpc.publicnode.com',
    explorerBlockUrl: 'https://voyager.online/block/',
    confirmations: 10,
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    assets: 'STRK / Starknet ETH / USDC 充提',
  },
  {
    id: 'opbnb',
    name: 'opBNB',
    zanGroup: 'BSC',
    symbol: 'OPBNB',
    client: 'op-geth',
    repo: 'bnb-chain/op-geth',
    currentVersion: 'v0.5.5',
    kind: 'evm',
    rpcUrl: 'https://opbnb-rpc.publicnode.com',
    explorerBlockUrl: 'https://opbnbscan.com/block/',
    confirmations: 20,
    primaryVendor: 'ZAN',
    backupVendor: 'Chainstack',
    assets: 'opBNB BNB / USDT 充提',
  },
  {
    id: 'scroll',
    name: 'Scroll',
    zanGroup: 'Scroll',
    symbol: 'SCR',
    client: 'l2geth',
    repo: 'scroll-tech/go-ethereum',
    currentVersion: 'scroll-v5.10.10',
    kind: 'evm',
    rpcUrl: 'https://scroll-rpc.publicnode.com',
    explorerBlockUrl: 'https://scrollscan.com/block/',
    confirmations: 20,
    primaryVendor: 'Chainstack',
    backupVendor: 'ZAN',
    assets: 'SCR / ETH / USDC 充提',
  },
  {
    id: 'taiko',
    name: 'Taiko',
    zanGroup: 'Taiko',
    symbol: 'TAIKO',
    client: 'taiko-client',
    repo: 'taikoxyz/taiko-client',
    currentVersion: 'v2.1.0',
    kind: 'evm',
    rpcUrl: 'https://taiko-rpc.publicnode.com',
    explorerBlockUrl: 'https://taikoscan.io/block/',
    confirmations: 20,
    primaryVendor: 'ZAN',
    backupVendor: '',
    assets: 'TAIKO / ETH 充提',
  },
  {
    id: 'linea',
    name: 'Linea',
    zanGroup: 'Linea',
    symbol: 'LINEA',
    client: 'Linea Besu',
    repo: 'Consensys/linea-monorepo',
    currentVersion: 'linea-v3.1.0',
    kind: 'evm',
    rpcUrl: 'https://linea-rpc.publicnode.com',
    explorerBlockUrl: 'https://lineascan.build/block/',
    confirmations: 20,
    primaryVendor: 'Chainstack',
    backupVendor: 'ZAN',
    assets: 'Linea ETH / USDC 充提',
  },
  {
    id: 'sonic',
    name: 'Sonic',
    zanGroup: 'Fantom',
    symbol: 'S',
    client: 'Sonic',
    repo: '0xsoniclabs/sonic',
    currentVersion: 'v2.1.0',
    kind: 'evm',
    rpcUrl: 'https://sonic-rpc.publicnode.com',
    explorerBlockUrl: 'https://sonicscan.org/block/',
    confirmations: 15,
    primaryVendor: 'Chainstack',
    backupVendor: 'ZAN',
    assets: 'S 及 Sonic USDC 充提',
  },
  {
    id: 'sei',
    name: 'Sei Network',
    zanGroup: 'Sei',
    symbol: 'SEI',
    client: 'seid',
    repo: 'sei-protocol/sei-chain',
    currentVersion: 'v6.1.0',
    kind: 'evm',
    rpcUrl: 'https://sei-evm-rpc.publicnode.com',
    explorerBlockUrl: 'https://seitrace.com/block/',
    confirmations: 15,
    primaryVendor: 'Chainstack',
    backupVendor: '',
    assets: 'SEI 主网充提',
  },
  {
    id: 'berachain',
    name: 'Berachain',
    zanGroup: 'Berachain',
    symbol: 'BERA',
    client: 'Beacon-Kit',
    repo: 'berachain/beacon-kit',
    currentVersion: 'v1.2.0',
    kind: 'evm',
    rpcUrl: 'https://berachain-rpc.publicnode.com',
    explorerBlockUrl: 'https://berascan.com/block/',
    confirmations: 15,
    primaryVendor: 'Chainstack',
    backupVendor: 'ZAN',
    assets: 'BERA / HONEY 充提',
  },
  {
    id: 'gnosis',
    name: 'Gnosis Chain',
    zanGroup: 'Gnosis',
    symbol: 'GNO',
    client: 'Nethermind',
    repo: 'NethermindEth/nethermind',
    currentVersion: '1.31.0',
    kind: 'evm',
    rpcUrl: 'https://gnosis-rpc.publicnode.com',
    explorerBlockUrl: 'https://gnosisscan.io/block/',
    confirmations: 20,
    primaryVendor: 'Chainstack',
    backupVendor: '',
    assets: 'GNO / xDAI 充提',
  },
]

const ZAN_KEY_MAP = {
  polygon: 'Polygon',
  tron: 'Tron',
  eth: 'Ethereum',
  arbitrum: 'Arbitrum',
  bsc: 'BSC',
  solana: 'Solana',
  bitcoin: 'Bitcoin',
}

export async function fetchVendorFeed({ mode = 'snapshot' } = {}, signal) {
  const snap = await loadVendorSnapshot()
  if (mode !== 'live') return { ...snap, live: false }

  try {
    const timeout = AbortSignal.timeout(5500)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    const [zanRes, csRes] = await Promise.all([
      fetch('https://status.zan.top/api/v2/summary.json', { signal: combined }),
      fetch('https://status.chainstack.com/api/v2/summary.json', { signal: combined }),
    ])
    if (!zanRes.ok || !csRes.ok) throw Error('供应商状态页响应异常')
    const [zan, cs] = await Promise.all([zanRes.json(), csRes.json()])

    const zanChains = {}
    for (const g of (zan.components || []).filter((c) => c.group)) {
      const kids = (zan.components || []).filter((c) => c.group_id === g.id)
      const main = kids.find((k) => /mainnet|one/i.test(k.name)) || kids[0]
      zanChains[g.name] = {
        name: g.name,
        status: main?.status || 'operational',
        networkLabel: main?.name || 'Mainnet',
      }
    }

    return {
      capturedAt: new Date().toISOString(),
      live: true,
      zan: {
        url: 'https://status.zan.top',
        indicator: zan.status?.indicator || 'none',
        description: zan.status?.description || 'All Systems Operational',
        chains: zanChains,
        incidents: zan.incidents || [],
        maintenances: zan.scheduled_maintenances || [],
      },
      chainstack: {
        url: 'https://status.chainstack.com',
        status: cs.page?.status || 'UP',
        activeIncidents: cs.activeIncidents || [],
        activeMaintenances: cs.activeMaintenances || [],
      },
      probedVersions: snap.probedVersions || {},
    }
  } catch {
    return { ...snap, live: false, fallback: true }
  }
}

export function evaluateChainVendorStatus(chain, vendorFeed, probedClientVersion) {
  const zanKey =
    ZAN_KEY_MAP[chain.id] ||
    Object.keys(vendorFeed.zan?.chains || {}).find((k) =>
      chain.name.toLowerCase().includes(k.toLowerCase()),
    )
  const zanComp = zanKey ? vendorFeed.zan?.chains?.[zanKey] : null
  const zanHealthy = !zanComp || zanComp.status === 'operational'
  const zanStatusText = zanComp
    ? `ZAN ${zanComp.networkLabel}：${zanHealthy ? '运行正常 (Operational)' : zanComp.status}`
    : 'ZAN 节点服务：运行正常'

  // Match Chainstack active incidents or maintenances referencing this chain
  const chainKeywords = [chain.name.split(' ')[0], chain.symbol]
    .map((s) => s.toLowerCase())
    .filter((s) => s.length >= 3)

  const csIncidents = (vendorFeed.chainstack?.activeIncidents || []).filter((inc) => {
    const title = String(inc.name || '').toLowerCase()
    return chainKeywords.some((kw) => title.includes(kw))
  })
  const csHealthy = csIncidents.length === 0
  const csStatusText = csHealthy
    ? 'Chainstack 节点：运行正常 (Operational)'
    : `Chainstack 告警：${csIncidents[0].name} (${csIncidents[0].status})`

  const clientVer =
    probedClientVersion || vendorFeed.probedVersions?.[chain.id] || '网关已屏蔽版本号返回（需人工工单核实）'

  const primary = chain.primaryVendor || 'ZAN'
  const backup = chain.backupVendor || ''
  const hasDualVendor = Boolean(backup && backup !== primary)

  return {
    primaryVendor: primary,
    backupVendor: backup,
    hasDualVendor,
    topologyLabel: hasDualVendor ? `${primary} 主用 + ${backup} 备用（双供应商自动容灾）` : `仅 ${primary} 单一供应商直连`,
    zanHealthy,
    zanStatusText,
    zanUrl: vendorFeed.zan?.url || 'https://status.zan.top',
    csHealthy,
    csStatusText,
    csIncident: csIncidents[0] || null,
    csUrl: csIncidents[0]?.url || vendorFeed.chainstack?.url || 'https://status.chainstack.com',
    probedClientVersion: clientVer,
    live: Boolean(vendorFeed.live),
  }
}

export async function getMainstreamCatalog({ mode = 'snapshot', existingIds = [] } = {}, signal) {
  const vendorFeed = await fetchVendorFeed({ mode }, signal)
  const items = MAINSTREAM_CATALOG.map((entry) => {
    const zanInfo = vendorFeed.zan?.chains?.[entry.zanGroup]
    return {
      ...entry,
      alreadyAdded: existingIds.includes(entry.id),
      zanSupported: Boolean(zanInfo),
      zanStatus: zanInfo?.status || 'operational',
    }
  })
  return {
    syncedAt: vendorFeed.capturedAt,
    live: Boolean(vendorFeed.live),
    zanTotalNetworks: Object.keys(vendorFeed.zan?.chains || {}).length,
    chainstackOverall: vendorFeed.chainstack?.status || 'UP',
    catalog: items,
  }
}
