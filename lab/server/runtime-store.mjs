import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const defaultPath = fileURLToPath(new URL('./.runtime-state.json', import.meta.url))

function todayShanghai() {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (t) => parts.find((p) => p.type === t)?.value || '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

function initialState() {
  return {
    customChains: [],
    customSnapshots: {},
    overrides: {},
    schedule: {
      enabled: true,
      dailyTimeUtc8: '09:00',
      mode: 'live',
      lastScheduledDate: todayShanghai(),
    },
    lastPatrol: null,
  }
}

let memoryCache = null
let activePath = null

function resolveStatePath() {
  return process.env.SENTINEL_STATE_PATH || defaultPath
}

export async function readRuntimeState() {
  const target = resolveStatePath()
  if (memoryCache && activePath === target) return memoryCache
  activePath = target
  try {
    const raw = JSON.parse(await readFile(target, 'utf8'))
    memoryCache = {
      ...initialState(),
      ...raw,
      schedule: { ...initialState().schedule, ...(raw.schedule || {}) },
    }
  } catch {
    memoryCache = initialState()
  }
  return memoryCache
}

export async function updateRuntimeState(mutator) {
  const current = await readRuntimeState()
  const next = await mutator(structuredClone(current))
  memoryCache = next
  await writeFile(resolveStatePath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function resetRuntimeMemoryCache() {
  memoryCache = null
  activePath = null
}
