import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { assessChainUpgrade, askChainQuestion } from '../server/assessor.mjs'
import { app, VERSION } from '../server/start.mjs'

function makeStubModel(scriptedChoices, engine = 'small') {
  return () => {
    let idx = 0
    return {
      engine,
      get used() {
        return idx
      },
      async ask({ fields }) {
        assert.ok(!fields.action || fields.action.enum.length >= 2, 'Each tool step must have >=2 options')
        const step = scriptedChoices[idx++] || {}
        const out = {}
        for (const [k, spec] of Object.entries(fields)) {
          if (step[k] !== undefined) {
            out[k] = step[k]
          } else if (spec.enum) {
            out[k] = spec.enum[0]
          } else {
            out[k] = '经复核节点参数一致。'
          }
        }
        return { value: out, model: 'Stub-Model', ms: 12 }
      },
      async chat({ prompt }) {
        idx++
        assert.match(prompt, /英文 Release/)
        return {
          text: [
            '1. 本次英文原文包含主网共识升级或节点底层参数调整。',
            '2. 依托 ZAN 与 Chainstack 商用节点拓扑采取对应充提风控策略。',
            '3. 请确认贵司主网 RPC 集群升级完成时间及节点同步一致性。',
            '4. 标准充值回执兼容，按核对单排查对应 JSON-RPC 接口即可。',
          ].join('\n'),
          model: 'Stub-Model',
          ms: 18,
        }
      },
    }
  }
}

test('assessChainUpgrade runs multi-step tool loop and builds bilingual notice on mainnet fork', async () => {
  const events = []
  const result = await assessChainUpgrade(
    { chainId: 'polygon', mode: 'snapshot' },
    (ev) => events.push(ev),
    new AbortController().signal,
    {
      createModel: makeStubModel([
        { action: '拉取跨版本变更' },
        { action: '测算链上区块时钟' },
        { action: '核验ZAN与Chainstack状态' },
        {
          verdict: '主网挂起充提升级',
          focus: '主网共识分叉与充提挂起风控',
          cite1: 'E2',
          cite2: 'E3',
        },
      ]),
    },
  )

  assert.equal(result.verdict, '主网挂起充提升级')
  assert.equal(result.guardrail, '')
  assert.equal(result.deliverables.opsNotice.suspendRequired, true)
  assert.match(result.deliverables.opsNotice.zhBody, /Polygon PoS/)
  assert.match(result.deliverables.opsNotice.enBody, /Salvador Hard Fork/)
  assert.match(result.deliverables.srePlan, /ZAN/)
  assert.match(result.deliverables.srePlan, /Chainstack/)
  assert.equal(result.inferenceCalls, 5)
  assert.ok(result.aiInsight.changeSummary.length > 6)
  assert.ok(events.some((e) => e.type === 'progress'))
})

test('assessChainUpgrade records model-initiated early stop and blocks false ops notice on RC release', async () => {
  const result = await assessChainUpgrade(
    { chainId: 'bitcoin', mode: 'snapshot' },
    () => {},
    new AbortController().signal,
    {
      createModel: makeStubModel([
        { action: '拉取跨版本变更' },
        { action: '完成取证并出具方案' },
        {
          verdict: '主网挂起充提升级', // Deliberately wrong verdict to verify deterministic safety guardrail
          focus: '拦截候选版或常规维护择期合入',
          cite1: 'E2',
          cite2: 'E1',
        },
      ]),
    },
  )

  assert.match(result.stopBy, /主动结束取证/)
  assert.equal(result.modelVerdict, '主网挂起充提升级')
  assert.equal(result.verdict, '维持现网或择期')
  assert.ok(result.guardrail.includes('程序安全护栏'))
  assert.equal(result.deliverables.opsNotice.suspendRequired, false)
  assert.match(result.deliverables.opsNotice.title, /已拦截对外停充提公告/)
})

test('assessChainUpgrade filters hallucinated digits in architect freeform note', async () => {
  const badNoteRes = await assessChainUpgrade(
    { chainId: 'arbitrum', mode: 'snapshot', engine: 'deep' },
    () => {},
    new AbortController().signal,
    {
      createModel: makeStubModel(
        [
          { action: '拉取跨版本变更' },
          { action: '核验ZAN与Chainstack状态' },
          { action: '完成取证并出具方案' },
          {
            verdict: '供应商跟进免停充提',
            focus: 'ZAN与Chainstack版本跟进及RPC兼容',
            cite1: 'E2',
            cite2: 'E3',
            note: '建议在区块 777777777 之前联系供应商。',
          },
        ],
        'deep',
      ),
    },
  )

  assert.equal(badNoteRes.architectNote, '')
  assert.match(badNoteRes.filteredNoteReason, /未经证据核实的数字/)
  assert.match(badNoteRes.deliverables.devChecklist, /eth_call/)
})

test('assessChainUpgrade rejects private keys/secrets and unconfirmed cloud API calls', async () => {
  await assert.rejects(
    () =>
      assessChainUpgrade({
        chainId: 'eth',
        custom: {
          tag: 'v1.18.0',
          text: 'Private key leak 4f3edf983ac636a65a842ce7c78d9aa706d3b113bce9c46f30d7d21715b23b1d',
        },
      }),
    /移除密钥/,
  )

  await assert.rejects(
    () =>
      assessChainUpgrade({
        chainId: 'eth',
        engine: 'cloud',
        cloud: { base: 'https://api.deepseek.com', model: 'deepseek-chat', key: 'test', confirmed: false },
      }),
    /确认云端服务商/,
  )
})

test('HTTP server enforces localhost origin checks and serves health & fleet endpoints', async () => {
  const server = app()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    const health = await fetch(`${base}/health`).then((r) => r.json())
    assert.equal(health.app, VERSION)

    const fleet = await fetch(`${base}/api/fleet`).then((r) => r.json())
    assert.equal(fleet.fleet.length, 7)

    const crossOrigin = await fetch(`${base}/api/fleet`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'snapshot' }),
    })
    assert.equal(crossOrigin.status, 403)
  } finally {
    server.close()
  }
})

test('askChainQuestion grounds follow-up Q&A on raw English release notes and vendor status', async () => {
  const qa = await askChainQuestion(
    {
      chainId: 'arbitrum',
      mode: 'snapshot',
      question: '我们不自建节点只调 RPC，这次升级需要改钱包代码吗？',
    },
    () => {},
    new AbortController().signal,
    { createModel: makeStubModel([]) },
  )
  assert.equal(qa.model, 'Stub-Model')
  assert.match(qa.releaseSpan, /v3\.12\.2 → v3\.13\.0/)
  assert.match(qa.answer, /ZAN 与 Chainstack/)
})
