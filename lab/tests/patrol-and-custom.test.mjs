import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assessChainUpgrade } from '../server/assessor.mjs'
import { getFleetOverview, registerCustomChain, removeCustomChain } from '../server/chains.mjs'
import { runFleetPatrol, updateScheduleConfig } from '../server/patrol.mjs'
import { resetRuntimeMemoryCache } from '../server/runtime-store.mjs'

function makeFastStubModel() {
  return () => {
    let used = 0
    return {
      engine: 'small',
      get used() {
        return used
      },
      async ask({ fields }) {
        used++
        if (fields.action) {
          const action = fields.action.enum.includes('拉取跨版本变更')
            ? '拉取跨版本变更'
            : fields.action.enum.includes('完成取证并出具方案')
              ? '完成取证并出具方案'
              : fields.action.enum[0]
          return { value: { action }, model: 'Stub-0.6B' }
        }
        return {
          value: {
            changeSummary: '官方新版本修复了底层 P2P 同步安全漏洞，未涉及共识硬分叉。',
            note: '依托 ZAN 与 Chainstack 主备双供应商线路可平滑滚动升级，无需暂停充提。',
            verdict: '供应商跟进免停充提',
            focus: 'ZAN与Chainstack版本跟进及RPC兼容',
            cite1: fields.cite1.enum[0],
            cite2: fields.cite2.enum[0],
            vendorAsk: '请确认贵司主网 RPC 集群预计何时滚动升级至最新稳定版。',
            walletImpact: '本次属于节点内部安全补丁，钱包侧调用标准 JSON-RPC 无需修改代码。',
          },
          model: 'Stub-0.6B',
        }
      },
    }
  }
}

test('zero-code custom chain onboarding persists, blocks SSRF URLs, and integrates into AI patrol', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sentinel-test-'))
  process.env.SENTINEL_STATE_PATH = join(dir, 'state.json')
  resetRuntimeMemoryCache()

  try {
    // Reject private/local SSRF RPC endpoints
    await assert.rejects(
      () =>
        registerCustomChain({
          name: 'EvilChain',
          symbol: 'EVIL',
          client: 'geth',
          repo: 'ethereum-optimism/op-geth',
          currentVersion: 'v1.0.0',
          rpcUrl: 'https://127.0.0.1:8545',
        }),
      /公网或合规域名/,
    )

    // Dynamically register Optimism without touching code
    const addedRow = await registerCustomChain(
      {
        name: 'Optimism',
        symbol: 'OP',
        client: 'op-geth',
        repo: 'ethereum-optimism/op-geth',
        currentVersion: 'v1.101702.1',
        rpcUrl: 'https://optimism-rpc.publicnode.com',
        explorerBlockUrl: 'https://optimistic.etherscan.io/block/',
        confirmations: 20,
      },
      new AbortController().signal,
      {
        fetchLiveReleases: async () => [
          {
            tag: 'v1.101702.4-rc.1',
            title: 'v1.101702.4-rc.1',
            publishedAt: '2026-12-16T10:00:00Z',
            link: 'https://github.com/ethereum-optimism/op-geth/releases/tag/v1.101702.4-rc.1',
            body: 'Release candidate for testing only.',
          },
          {
            tag: 'v1.101702.3',
            title: 'v1.101702.3',
            publishedAt: '2026-12-12T10:00:00Z',
            link: 'https://github.com/ethereum-optimism/op-geth/releases/tag/v1.101702.3',
            body: 'Security fix for P2P snap sync DoS handling in op-geth.',
          },
        ],
        fetchLiveTelemetry: async () => ({
          height: 160962554,
          hash: '0xabc1234567890def',
          timestamp: '2026-12-17T16:00:00.000Z',
          blockTimeSec: 2,
          rpc: 'https://optimism-rpc.publicnode.com',
        }),
      },
    )

    assert.equal(addedRow.custom, true)
    assert.equal(addedRow.latestTag, 'v1.101702.3')
    assert.equal(addedRow.urgency, 'high')

    const overview = await getFleetOverview({ mode: 'snapshot' })
    assert.equal(overview.fleet.length, 8)

    // Evaluate the newly added chain directly through the standard AI assessor
    const singleAssess = await assessChainUpgrade(
      { chainId: addedRow.id, mode: 'snapshot' },
      () => {},
      new AbortController().signal,
      { createModel: makeFastStubModel() },
    )
    assert.equal(singleAssess.chain.name, 'Optimism')
    assert.equal(singleAssess.verdict, '供应商跟进免停充提')

    // Verify daily schedule configuration update
    const sched = await updateScheduleConfig({
      enabled: true,
      dailyTimeUtc8: '08:30',
      mode: 'snapshot',
    })
    assert.equal(sched.dailyTimeUtc8, '08:30')

    // Run full automated patrol across all 8 chains (7 built-in + 1 custom)
    const report = await runFleetPatrol(
      { mode: 'snapshot', trigger: 'scheduled' },
      () => {},
      new AbortController().signal,
      { createModel: makeFastStubModel() },
    )
    assert.equal(report.totalChains, 8)
    assert.equal(report.counts.critical, 2) // Polygon & TRON guarded to critical
    assert.match(report.markdownReport, /Optimism \(OP\)/)

    // Remove custom chain cleanly
    await removeCustomChain(addedRow.id)
    const afterRemove = await getFleetOverview({ mode: 'snapshot' })
    assert.equal(afterRemove.fleet.length, 7)
  } finally {
    delete process.env.SENTINEL_STATE_PATH
    resetRuntimeMemoryCache()
    await rm(dir, { recursive: true, force: true })
  }
})
