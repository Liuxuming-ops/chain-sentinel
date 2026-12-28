import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export const VERSION = 'SENTINEL-2'
const types = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  html: 'text/html; charset=utf-8',
}

async function input(req) {
  let buf = '',
    n = 0
  req.setEncoding('utf8')
  for await (const part of req) {
    n += Buffer.byteLength(part)
    if (n > 20000) throw Error('输入过长，请缩短后重试。')
    buf += part
  }
  let data
  try {
    data = JSON.parse(buf)
  } catch {}
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('输入格式无效。')
  return data
}

export function app({ enableScheduler = false } = {}) {
  const busy = new Set()
  if (enableScheduler) {
    import('./patrol.mjs').then(({ startPatrolScheduler }) => {
      startPatrolScheduler({
        isBusy: () => busy.size > 0,
        claimTask: () => busy.add('/api/assess'),
        releaseTask: () => busy.delete('/api/assess'),
      })
    })
  }

  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
    )
    const json = (value, code = 200) => {
      if (res.destroyed || res.writableEnded) return
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    const origin = 'http://127.0.0.1:' + req.socket.localPort
    if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin))
      return json({ error: '仅允许本机访问' }, 403)
    const url = req.url.split('?')[0]
    const cancel = new AbortController()
    res.on('close', () => cancel.abort())
    let claim
    try {
      if (req.method === 'GET') {
        if (url === '/health') return json({ app: VERSION })
        if (url === '/api/fleet') {
          const { getFleetOverview } = await import('./chains.mjs')
          const { status } = await import('./models.mjs')
          return json({ ...(await getFleetOverview({ mode: 'snapshot' }, cancel.signal)), status: status() })
        }
        if (url === '/api/catalog') {
          const qMode = req.url.includes('mode=live') ? 'live' : 'snapshot'
          const { getFleetOverview } = await import('./chains.mjs')
          const { getMainstreamCatalog } = await import('./vendors.mjs')
          const overview = await getFleetOverview({ mode: 'snapshot' }, cancel.signal)
          const existingIds = overview.fleet.map((r) => r.id)
          return json(await getMainstreamCatalog({ mode: qMode, existingIds }, cancel.signal))
        }
        const file = ['/', '/sentinel', '/trace'].includes(url)
          ? 'index.html'
          : /^\/assets\/[a-zA-Z0-9._-]+\.(css|js|jpg|svg)$/.test(url)
            ? url.slice(1)
            : null
        if (!file) return json({ error: '页面不存在' }, 404)
        const data = await readFile(new URL('../dist/' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] })
        return res.end(data)
      }
      if (
        req.method !== 'POST' ||
        req.headers.origin !== origin ||
        !req.headers['content-type']?.startsWith('application/json')
      )
        return json({ error: '请求未通过本机校验。' }, 403)
      if (!['/api/fleet', '/api/chains', '/api/schedule', '/api/assess', '/api/patrol', '/api/ask'].includes(url))
        return json({ error: '接口不存在。' }, 404)
      const body = await input(req)

      if (url === '/api/fleet') {
        const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(35000)])
        const { getFleetOverview } = await import('./chains.mjs')
        const { status } = await import('./models.mjs')
        const overrides = body.overrides && typeof body.overrides === 'object' ? body.overrides : undefined
        return json({
          ...(await getFleetOverview(
            {
              mode: body.mode === 'live' ? 'live' : 'snapshot',
              overrides,
              persistOverrides: Boolean(overrides),
            },
            signal,
          )),
          status: status(),
        })
      }

      if (url === '/api/chains') {
        const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(25000)])
        const { getFleetOverview, registerCustomChain, removeCustomChain } = await import('./chains.mjs')
        const { status } = await import('./models.mjs')
        if (body.action === 'remove') {
          await removeCustomChain(body.chainId)
        } else {
          await registerCustomChain(body, signal)
        }
        return json({
          ...(await getFleetOverview({ mode: body.mode === 'live' ? 'live' : 'snapshot' }, signal)),
          status: status(),
        })
      }

      if (url === '/api/schedule') {
        const { updateScheduleConfig } = await import('./patrol.mjs')
        const schedule = await updateScheduleConfig(body)
        return json({ schedule })
      }

      if (busy.has('/api/assess')) return json({ error: '已有评估或全链巡检任务正在运行，请等待完成再试。' }, 409)
      claim = '/api/assess'
      busy.add(claim)
      const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(300000)])
      signal.throwIfAborted()

      if (url === '/api/ask') {
        const { askChainQuestion } = await import('./assessor.mjs')
        return json(await askChainQuestion(body, () => {}, signal))
      }

      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
      const emit = (item) => {
        if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(item) + '\n')
      }
      emit({ type: 'start', at: new Date().toISOString() })

      if (url === '/api/patrol') {
        const { runFleetPatrol } = await import('./patrol.mjs')
        const report = await runFleetPatrol(body, emit, signal)
        emit({ type: 'end', patrol: report })
      } else {
        const { assessChainUpgrade } = await import('./assessor.mjs')
        const result = await assessChainUpgrade(body, emit, signal)
        emit({ type: 'end', result })
      }
      res.end()
    } catch (e) {
      const error =
        e.name === 'TimeoutError'
          ? '等待超时，已停止本次评估任务。'
          : e.name === 'AbortError'
            ? '评估任务已停止。'
            : e.message?.includes('/Users/')
              ? '本地组件加载失败，请检查安装并重启。'
              : e.message || '未能完成请求。'
      if (!res.destroyed && res.headersSent) res.end(JSON.stringify({ type: 'error', error }) + '\n')
      else json({ error }, e.status >= 400 && e.status < 600 ? e.status : 400)
    } finally {
      if (claim) busy.delete(claim)
    }
  })
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.LAB_PORT || 4196)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('端口无效')
  const server = app({ enableScheduler: true })
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? '端口已被占用，请先检查已启动的服务进程。' : e.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    const base = 'http://127.0.0.1:' + port + '/'
    console.log('SENTINEL ' + base)
    if (process.argv.includes('--open'))
      spawn('open', [base], { stdio: 'ignore' }).unref()
  })
}
