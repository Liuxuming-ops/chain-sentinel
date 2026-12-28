import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronDown,
  CircleStop,
  Copy,
  ExternalLink,
  FileDown,
  LoaderCircle,
  RotateCcw,
} from 'lucide-react'
export { Dialog } from './Dialog'

export const fmtDate = (date: string) =>
  !date ? '' : new Date(date).toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' })

export type Msg = {
  type: string
  task?: string
  model?: string
  ms?: number
  text?: string
  at?: string
  error?: string
  by?: string
}

export function useQuery<T>(url: string) {
  const [data, set] = useState<T>(),
    [error, err] = useState('')
  useEffect(() => {
    const c = new AbortController()
    fetch(url, { signal: c.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw Error(j.error)
        set(j)
      })
      .catch((e) => {
        if (!c.signal.aborted) err(e.message)
      })
    return () => c.abort()
  }, [url])
  return { data, setData: set, error }
}

export async function post(url: string, body: unknown, signal: AbortSignal) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!r.ok) throw Error((await r.json()).error || '请检查本机服务。')
  return r
}

export function useWork() {
  const handle = useRef<AbortController | null>(null)
  const [busy, mark] = useState(false),
    [error, setError] = useState('')
  const [secs, setSecs] = useState(0)
  useEffect(() => () => handle.current?.abort(), [])
  async function run(fn: (s: AbortSignal) => Promise<void>) {
    if (handle.current) return
    const c = new AbortController()
    handle.current = c
    const start = Date.now(),
      timer = setInterval(() => setSecs(Math.floor((Date.now() - start) / 1000)), 300)
    mark(true)
    setError('')
    setSecs(0)
    try {
      await fn(c.signal)
    } catch (e) {
      setError(c.signal.aborted ? '本次评估任务已停止。' : e instanceof Error ? e.message : '任务未完成，请重试。')
    } finally {
      clearInterval(timer)
      handle.current = null
      mark(false)
    }
  }
  return { busy, error, run, cancel: () => handle.current?.abort(), secs, clear: () => setError('') }
}

export function Header({
  tools,
  busy = false,
  guide,
}: {
  tools?: ReactNode
  busy?: boolean
  guide: () => void
}) {
  return (
    <header className="sentinel-header">
      <div className="wrap sentinel-top">
        <div className="brand">
          <div className="logo">
            <svg
              width="30"
              height="30"
              viewBox="0 0 36 36"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
            >
              <polygon points="18,3 32,10.5 32,25.5 18,33 4,25.5 4,10.5" />
              <polyline points="4,10.5 18,18 32,10.5" />
              <line x1="18" y1="18" x2="18" y2="33" />
            </svg>
            SENTINEL
          </div>
          <span className="brand-sub">公链节点升级与充提变更评估台</span>
        </div>
        <div className="right">
          {tools}
          <button type="button" className="soft guide-btn" disabled={busy} onClick={guide}>
            操作说明
          </button>
        </div>
      </div>
    </header>
  )
}

export function ErrorBox({ text }: { text: string }) {
  return text ? (
    <div className="warning" role="alert">
      {text}
    </div>
  ) : null
}

export function Select({
  value,
  set,
  children,
  label,
}: {
  value: string
  set: (s: string) => void
  children: ReactNode
  label: string
}) {
  return (
    <span className="ctrl">
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
        {children}
      </select>
      <ChevronDown size={15} />
    </span>
  )
}

export function Source({ href, children }: { href?: string; children: ReactNode }) {
  return href ? (
    <a className="source" target="_blank" rel="noreferrer" href={href}>
      {children}
      <ExternalLink size={12} />
    </a>
  ) : (
    <span className="source">{children}</span>
  )
}

export function CopyButton({ content, label = '复制内容' }: { content: string; label?: string }) {
  const [state, set] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(content)
      set('已复制')
    } catch {
      const a = document.createElement('textarea')
      a.value = content
      document.body.append(a)
      a.select()
      const ok = document.execCommand('copy')
      a.remove()
      set(ok ? '已复制' : '复制失败')
    }
    setTimeout(() => set(''), 2200)
  }
  return (
    <button type="button" className="soft" onClick={copy}>
      {state === '已复制' ? <Check size={14} /> : <Copy size={14} />}
      {state || label}
    </button>
  )
}

export function Download({ content, name, label = '导出评估单' }: { content: string; name: string; label?: string }) {
  const save = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }))
    a.download = name + '-' + Date.now() + '.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2500)
  }
  return (
    <button className="soft" type="button" onClick={save}>
      <FileDown size={14} />
      {label}
    </button>
  )
}

export function Reset({ reset, label = '还原默认版本' }: { reset: () => void; label?: string }) {
  return (
    <button className="reset" type="button" onClick={reset}>
      <RotateCcw size={13} />
      {label}
    </button>
  )
}

export function Loading({ error }: { error: string }) {
  return (
    <div className="wrap loading">
      {error ? (
        <>
          <ErrorBox text={error} />
          <button className="soft" onClick={() => location.reload()}>
            重新加载
          </button>
        </>
      ) : (
        <>
          <LoaderCircle className="spin" />
          正在加载公链节点台账
        </>
      )}
    </div>
  )
}

export function Track({
  text,
  secs,
  onStop,
}: {
  text: string
  secs: number
  onStop?: () => void
}) {
  return (
    <div className="track" role="status">
      <i />
      <div>
        <LoaderCircle size={16} className="spin" />
        <span className="track-text">{text}</span>
        <span>{secs}s</span>
        {onStop && (
          <button type="button" className="stop-inline" onClick={onStop}>
            <CircleStop size={14} />
            停止
          </button>
        )}
      </div>
    </div>
  )
}

export function Guide() {
  const steps = [
    [
      '后台每日自动巡检与一键全链日报',
      '系统内置北京时间（UTC+8）每日定时调度器（点击控制栏「每日自动巡检」可调整时间），也可随时点击「一键全链巡检」批量核验全部已上币网络并导出《每日自动巡检报告》。',
    ],
    [
      '自动核验外部节点供应商（ZAN & Chainstack）',
      '针对本所采用 ZAN 与 Chainstack 托管节点的架构，Agent 会自动拉取两家官方状态页（status.zan.top / status.chainstack.com）实时健康度与 RPC 节点版本，生成主备切流建议及发往供应商支持群的中英文升级确认函。',
    ],
    [
      '主网硬分叉双语公告 vs. 测试网/双线容灾防误报拦截',
      '点击 Polygon PoS 或 TRON 查看主网强升下的供应商确认函、钱包 RPC 核对项与中英文暂停充提公告；点击 BNB Smart Chain（Chapel 测试网分叉）或 Ethereum / Arbitrum（ZAN+Chainstack 双线后台跟进），查看运营面板如何自动拦截误发停机公告。',
    ],
    [
      '主流公链目录一键导入 & 突发通知/维护邮件推算',
      '点击「+ 接入新公链」可从同步的 14+ 条主流公链下拉目录一键导入配置（无需手动查仓库地址）；点击「突发通知 / 邮件推算」粘贴项目方社群分叉预告或供应商维护邮件，自动按出块速度换算北京时间停充提窗口。',
    ],
  ]
  return (
    <ol className="guide-list">
      {steps.map(([a, b]) => (
        <li key={a}>
          <strong>{a}</strong>
          <p>{b}</p>
        </li>
      ))}
    </ol>
  )
}
