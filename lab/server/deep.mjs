import { statSync } from 'node:fs'
import { totalmem } from 'node:os'
import { fork, execFileSync } from 'node:child_process'
import { isAvailable } from './small.mjs'

const weights = new URL('../.local/Qwen3-8B-Q4_K_M.gguf', import.meta.url)

function pressure() {
  try {
    const value = execFileSync('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], {
      timeout: 1000,
      encoding: 'utf8',
    })
    return Number(value)
  } catch {
    return NaN
  }
}

export function deepStatus() {
  try {
    if (!isAvailable() || statSync(weights).size !== 5027783488) throw Error()
  } catch {
    return { installed: false, ready: false, reason: '本机缺少完整 8B 权重或推理组件' }
  }
  if (totalmem() < 16 * 1024 ** 3)
    return { installed: true, ready: false, reason: '本机不足 16 GB，已保留轻量巡检' }
  const level = pressure()
  if (level === 2) {
    return { installed: true, ready: true, cpuOnly: true, reason: '内存较紧张，按需使用 CPU 复核，可能较慢' }
  }
  if (level !== 1) return { installed: true, ready: false, reason: '内存压力过高或无法确认，已保留轻量巡检' }
  return { installed: true, ready: true, reason: '遇到未结风险时按需加载，复核后释放' }
}

// Run the large native model in a short-lived process. Always wait for it to exit
// before accepting another review, including on timeout or native load failure.
export async function inferDeep({ system, prompt, schema, signal, maxTokens = 128, mode = 'json' }) {
  signal?.throwIfAborted()
  const status = deepStatus()
  if (!status.ready) throw Error(status.reason)
  const limit = AbortSignal.timeout(45000)
  const stop = signal ? AbortSignal.any([signal, limit]) : limit
  return new Promise((resolve, reject) => {
    const worker = fork(new URL('./deep-worker.mjs', import.meta.url), [], {
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR },
    })
    let payload, error
    const abort = () => worker.kill('SIGKILL')
    stop.addEventListener('abort', abort, { once: true })
    const watch = setInterval(() => {
      if (pressure() >= 4) {
        error = Object.assign(Error('内存压力过高，停止 8B 复核'), { code: 'MEMORY_PRESSURE' })
        abort()
      }
    }, 1500)
    worker.on('error', (e) => {
      error = e
    })
    worker.once('message', (msg) => {
      payload = msg
    })
    worker.once('close', (code) => {
      clearInterval(watch)
      stop.removeEventListener('abort', abort)
      if (stop.aborted) reject(stop.reason)
      else if (error || code !== 0 || !payload?.ok) reject(error || Error('8B 复核未完成'))
      else resolve(payload.result)
    })
    worker.send({ system, prompt, schema, maxTokens, mode, cpuOnly: !!status.cpuOnly })
  })
}
