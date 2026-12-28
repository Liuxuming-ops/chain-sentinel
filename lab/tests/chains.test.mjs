import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compareVersions,
  computeClockWindow,
  extractReleaseSignals,
  getChainSpec,
  getFleetOverview,
  loadSnapshot,
  parseVersion,
  sliceVersionDelta,
} from '../server/chains.mjs'
import { evaluateChainVendorStatus, getMainstreamCatalog, loadVendorSnapshot } from '../server/vendors.mjs'

test('parseVersion and compareVersions handle multi-client release tags accurately', () => {
  assert.ok(compareVersions('v2.13.0', 'v2.11.2') > 0)
  assert.ok(compareVersions('v2.13.0', 'v2.13.0-beta5') > 0)
  assert.ok(compareVersions('GreatVoyage-v4.8.2.4', 'GreatVoyage-v4.8.2.1') > 0)
  assert.ok(compareVersions('GreatVoyage-v4.8.2.1', 'GreatVoyage-v4.8.2') > 0)
  assert.ok(compareVersions('v1.8.2-hotfix', 'v1.8.2') > 0)
  assert.ok(compareVersions('v1.8.3', 'v1.8.2-hotfix') > 0)
  assert.ok(compareVersions('v32.2rc1', 'v32.1') > 0)
  assert.equal(parseVersion('v32.2rc1').isPrerelease, true)
  assert.equal(parseVersion('v5.0.0-alpha.2').isPrerelease, true)
  assert.equal(parseVersion('v1.8.2-hotfix').isPrerelease, false)
  assert.equal(parseVersion('pre-v1.8.3-pre-alpha').grey, true)
})

test('7-chain snapshot extracts distinct real-world upgrade signals without cross-contamination', async () => {
  const snap = await loadSnapshot()

  // 1. Polygon: Salvador mainnet hardfork #99034200 + /health 503 probe collision
  const polySpec = getChainSpec('polygon')
  const polyDelta = sliceVersionDelta(snap.chains.polygon.releases, polySpec.currentVersion)
  const polySig = extractReleaseSignals(polySpec, polyDelta)
  assert.equal(polyDelta.latestStableTag, 'v2.13.0')
  assert.equal(polySig.mainnetMandatory, true)
  assert.equal(polySig.mainnetForkBlock, 99034200)
  assert.equal(polySpec.primaryVendor, 'ZAN')
  assert.equal(polySpec.backupVendor, 'Chainstack')

  // 2. TRON: 3 consecutive Mandatory upgrade releases
  const tronSpec = getChainSpec('tron')
  const tronDelta = sliceVersionDelta(snap.chains.tron.releases, tronSpec.currentVersion)
  const tronSig = extractReleaseSignals(tronSpec, tronDelta)
  assert.equal(tronDelta.newerStable.length, 3)
  assert.equal(tronSig.mainnetMandatory, true)
  assert.equal(tronSig.mainnetMandatoryCount, 3)

  // 3. Ethereum: crosses 4 versions (v1.17.8..v1.17.11), catches v1.17.8 DoS patch, no mainnet fork
  const ethSpec = getChainSpec('eth')
  const ethDelta = sliceVersionDelta(snap.chains.eth.releases, ethSpec.currentVersion)
  const ethSig = extractReleaseSignals(ethSpec, ethDelta)
  assert.equal(ethDelta.newerStable.length, 4)
  assert.equal(ethSig.mainnetMandatory, false)
  assert.ok(ethSig.securityCount >= 1)
  assert.equal(ethSig.onlyTestnetOrHotfix, false)

  // 4. Arbitrum: excludes older branch v3.11.5, hits custom entrypoint flag collision
  const arbSpec = getChainSpec('arbitrum')
  const arbDelta = sliceVersionDelta(snap.chains.arbitrum.releases, arbSpec.currentVersion)
  const arbSig = extractReleaseSignals(arbSpec, arbDelta)
  assert.deepEqual(
    arbDelta.newerStable.map((r) => r.tag),
    ['v3.13.0', 'v3.12.4'],
  )
  assert.ok(arbSig.rpcWalletCount >= 1)
  assert.equal(arbSig.mainnetMandatory, false)

  // 5. BSC: v1.8.3 from v1.8.2-hotfix is Chapel testnet only; from v1.8.2 also catches v1.8.2-hotfix
  const bscSpec = getChainSpec('bsc')
  const bscDelta = sliceVersionDelta(snap.chains.bsc.releases, 'v1.8.2-hotfix')
  const bscSig = extractReleaseSignals(bscSpec, bscDelta)
  assert.equal(bscSig.onlyTestnetOrHotfix, true)
  assert.equal(bscSig.mainnetMandatory, false)
  assert.equal(bscSig.testnetSchedule?.timestamp, 1797834600)

  const bscOlderDelta = sliceVersionDelta(snap.chains.bsc.releases, 'v1.8.2')
  const bscOlderSig = extractReleaseSignals(bscSpec, bscOlderDelta)
  assert.equal(bscOlderSig.mainnetTargetTag, 'v1.8.2-hotfix')
  assert.ok(bscOlderSig.securityCount >= 1)

  // 6. Solana: picks v4.5.1 and blocks v5.0.0-alpha.*
  const solSpec = getChainSpec('solana')
  const solDelta = sliceVersionDelta(snap.chains.solana.releases, solSpec.currentVersion)
  const solSig = extractReleaseSignals(solSpec, solDelta)
  assert.equal(solDelta.latestStableTag, 'v4.5.1')
  assert.ok(solSig.blockedPrereleaseTags.includes('v5.0.0-alpha.2'))

  // 7. Bitcoin: zero stable updates above v32.1, blocks v32.2rc1
  const btcSpec = getChainSpec('bitcoin')
  const btcDelta = sliceVersionDelta(snap.chains.bitcoin.releases, btcSpec.currentVersion)
  const btcSig = extractReleaseSignals(btcSpec, btcDelta)
  assert.equal(btcDelta.newerStable.length, 0)
  assert.ok(btcSig.blockedPrereleaseTags.includes('v32.2rc1'))
})

test('computeClockWindow calculates future T-30min UTC+8 suspension window and overdue blocks', () => {
  const future = computeClockWindow(
    { height: 26650000, blockTimeSec: 12, timestamp: '2026-12-17T12:00:00.000Z' },
    { mainnetForkBlock: 26653600, mainnetMandatory: true },
  )
  assert.equal(future.mode, 'mainnet_block_countdown')
  assert.equal(future.deltaBlocks, 3600)
  assert.equal(future.hoursRemaining, 12)
  assert.equal(future.activationUtc8, '2026-12-18 08:00 (UTC+8)')
  assert.equal(future.suspendUtc8, '2026-12-18 07:30 (UTC+8)')

  const overdue = computeClockWindow(
    { height: 99209573, blockTimeSec: 1.5, timestamp: '2026-12-17T15:04:42.000Z' },
    { mainnetForkBlock: 99034200, mainnetMandatory: true },
  )
  assert.equal(overdue.mode, 'mainnet_block_overdue')
  assert.equal(overdue.overdue, true)
  assert.match(overdue.suspendUtc8, /立即挂起/)
})

test('ZAN & Chainstack vendor snapshot and 14-chain mainstream catalog work offline', async () => {
  const vendorSnap = await loadVendorSnapshot()
  const ethStatus = evaluateChainVendorStatus(getChainSpec('eth'), vendorSnap)
  assert.equal(ethStatus.zanHealthy, true)
  assert.equal(ethStatus.csHealthy, false)
  assert.match(ethStatus.csStatusText, /Ethereum/)

  const cat = await getMainstreamCatalog({ mode: 'snapshot', existingIds: ['polygon', 'eth'] })
  assert.ok(cat.catalog.length >= 14)
  assert.ok(cat.catalog.some((c) => c.id === 'optimism' && c.zanSupported))
  assert.ok(cat.catalog.some((c) => c.id === 'base' && c.zanSupported))
})
