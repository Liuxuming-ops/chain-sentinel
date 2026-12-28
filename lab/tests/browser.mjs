import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { app } from '../server/start.mjs'

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const runLocalInference = process.env.LOCAL === '1'

const stateDir = await mkdtemp(join(tmpdir(), 'sentinel-ui-'))
process.env.SENTINEL_STATE_PATH = join(stateDir, 'state.json')

const server = app()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const { port } = server.address()
const base = `http://127.0.0.1:${port}`

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
})

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()

  const externalRequests = []
  page.on('request', (req) => {
    if (!req.url().startsWith(base) && !req.url().startsWith('data:') && !req.url().startsWith('blob:')) {
      externalRequests.push(req.url())
    }
  })

  await page.goto(base, { waitUntil: 'networkidle' })
  await page.waitForSelector('canvas.orbit-canvas')
  await page.waitForSelector('.fleet-row')

  const rowCount = await page.locator('.fleet-row').count()
  assert.equal(rowCount, 7, 'Should render all 7 production chains in minimalist watchboard')

  // Expand Polygon row to test progressive-disclosure inline version picker and reset
  await page.locator('.fleet-row').filter({ hasText: 'Polygon PoS' }).click()
  const polySelect = page.getByLabel('Polygon PoS 现网运行版本')
  await polySelect.selectOption('v2.13.0')
  await page.getByText('已是最新稳定版').first().waitFor({ timeout: 5000 })
  await page.getByRole('button', { name: '还原基线版本' }).click()
  await page.getByText('主网 Salvador 硬分叉').first().waitFor({ timeout: 5000 })

  // Verify guide, schedule, and 14-chain mainstream ZAN/Chainstack catalog dropdown
  await page.getByRole('button', { name: '操作说明' }).click()
  await page.getByText(/自动核验外部节点供应商/).waitFor()
  await page.getByLabel('关闭').click()

  await page.getByRole('button', { name: /每日自动巡检/ }).click()
  await page.locator('input[type="time"]').fill('08:45')
  await page.getByRole('button', { name: '保存定时规则' }).click()
  await page.getByText(/每日自动巡检 08:45/).waitFor({ timeout: 5000 })

  await page.getByRole('button', { name: '接入新公链' }).click()
  const tplSelect = page.getByLabel('选择主流公链模板')
  await page.waitForFunction(
    () => (document.querySelector('select[aria-label="选择主流公链模板"]')?.options?.length || 0) >= 14,
  )
  await tplSelect.selectOption('base')
  assert.equal(await page.getByPlaceholder('例如 ethereum-optimism/op-geth').inputValue(), 'base/op-geth')
  await page.getByRole('button', { name: '取消' }).click()

  if (runLocalInference) {
    // 1. Evaluate Polygon PoS -> verify Trajectory Rail, SVG Flow Map, and ZAN/Chainstack Vendor Sheet
    const polyRow = page.locator('.fleet-row').filter({ hasText: 'Polygon PoS' })
    await polyRow.getByRole('button', { name: '评估变更' }).click()

    await page.waitForSelector('.verdict-headline', { timeout: 60000 })
    assert.match((await page.locator('.verdict-headline').textContent()) || '', /Polygon PoS.*挂起充提/)
    await page.waitForSelector('.ai-insight-card')
    assert.match((await page.locator('.ai-insight-card').textContent()) || '', /AI 原文语义精读/)
    await page.waitForSelector('.flow-svg')

    // Click release-delta node on horizontal trajectory rail to expand verbatim GitHub evidence
    await page.locator('.traj-node').filter({ hasText: '拉取跨版本变更' }).click()
    await page.waitForSelector('.evidence-drawer')
    assert.match((await page.locator('.evidence-drawer').textContent()) || '', /99034200/)

    // Ops deliverable auto-expands on critical suspension
    assert.match((await page.locator('.ops-card').textContent()) || '', /English Official Announcement/)

    // Click ZAN/Chainstack Vendor card and Wallet Dev card to unfold on demand
    await page.getByRole('tab', { name: /供应商确认与切流单/ }).click()
    const vendorDoc = (await page.locator('.doc-sheet').textContent()) || ''
    assert.match(vendorDoc, /ZAN/)
    assert.match(vendorDoc, /Chainstack/)

    await page.getByRole('tab', { name: /钱包研发兼容核对项/ }).click()
    assert.match((await page.locator('.doc-sheet').textContent()) || '', /128 个区块确认/)

    // Interactive Ask-AI Copilot live Q&A grounded on raw English release notes
    await page.locator('.ask-chip').first().click()
    await page.waitForSelector('.ask-turn', { timeout: 30000 })
    assert.match((await page.locator('.ask-turn').textContent()) || '', /实时推理/)

    // 2. Evaluate BNB Smart Chain -> expand Ops card to verify announcement interception guard
    const bscRow = page.locator('.fleet-row').filter({ hasText: 'BNB Smart Chain' })
    await bscRow.getByRole('button', { name: '评估变更' }).click()
    await page.getByText(/BNB Smart Chain 仅测试网排期变更/).waitFor({ timeout: 60000 })

    await page.getByRole('tab', { name: /运营对外充提公告/ }).click()
    assert.match((await page.locator('.ops-card').textContent()) || '', /已拦截对外停充提公告/)

    // 3. Test emergency notice / vendor email calculator modal
    await page.getByRole('button', { name: '突发通知 / 邮件推算' }).click()
    await page.getByRole('button', { name: /场景 1：项目方通知未来区块高度硬分叉/ }).click()
    await page.getByRole('button', { name: /推算时间窗并生成协同单/ }).click()

    await page.getByText(/Ethereum 命中主网强制升级\/分叉/).waitFor({ timeout: 60000 })
    assert.match((await page.locator('.ops-card').textContent()) || '', /Osaka Hard Fork/)

    // 4. Test 1-click automated full-fleet patrol
    await page.getByRole('button', { name: '一键全链巡检' }).click()
    await page.getByRole('button', { name: /导出今日巡检日报 \(7链\)/ }).waitFor({ timeout: 120000 })
  }

  // Verify responsive viewports have zero horizontal overflow down to 360px
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 768, height: 1024 },
    { width: 360, height: 780 },
  ]) {
    await page.setViewportSize(vp)
    await page.waitForTimeout(120)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    assert.ok(overflow <= 1, `Horizontal overflow ${overflow}px at viewport ${vp.width}x${vp.height}`)
  }

  assert.deepEqual(externalRequests, [], 'Offline snapshot mode must make zero external browser requests')
  console.log(`Browser E2E passed (LOCAL=${runLocalInference ? '1' : '0'}, ZAN/Chainstack + 14-chain catalog verified).`)
} finally {
  await browser.close()
  server.close()
  await rm(stateDir, { recursive: true, force: true })
}
