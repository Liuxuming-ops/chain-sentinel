import type { AssessmentResult } from './types'

export type DocKey = 'sre' | 'dev' | 'ops'

export function TrajectoryFlow({
  result,
  activeDoc,
  onSelectDoc,
}: {
  result: AssessmentResult
  activeDoc: DocKey | null
  onSelectDoc: (doc: DocKey) => void
}) {
  const suspend = result.deliverables.opsNotice.suspendRequired
  const targetShort =
    result.chain.targetVersion.length > 22
      ? result.chain.targetVersion.slice(0, 21) + '…'
      : result.chain.targetVersion
  const curShort =
    result.chain.currentVersion.length > 22
      ? result.chain.currentVersion.slice(0, 21) + '…'
      : result.chain.currentVersion

  const mainStroke =
    result.level === 'critical'
      ? '#ef7360'
      : result.level === 'high'
        ? '#ebc176'
        : result.level === 'info'
          ? '#7cc0e8'
          : '#b7ab98'

  const targets: { key: DocKey; y: number; title: string; sub: string; accent: string }[] = [
    {
      key: 'sre',
      y: 34,
      title: '节点供应商 · ZAN / Chainstack',
      sub: result.metrics.infraAlert,
      accent: '#f1cf97',
    },
    {
      key: 'dev',
      y: 92,
      title: '钱包扫块与签名 · Dev',
      sub: `${result.chain.confirmations} 确认 · RPC 兼容核对`,
      accent: '#d9c7a8',
    },
    {
      key: 'ops',
      y: 150,
      title: '运营充提公告 · Ops',
      sub: suspend ? '需发双语暂停充提公告' : '已自动拦截外部停机公告',
      accent: suspend ? '#f58b7a' : '#7ad3a8',
    },
  ]

  return (
    <div className="flow-stage" aria-label="版本升级影响传递轨迹图">
      <svg viewBox="0 0 860 184" className="flow-svg" role="img">
        <defs>
          <linearGradient id="gold-beam" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#dabb8a" stopOpacity="0.25" />
            <stop offset="55%" stopColor={mainStroke} stopOpacity="0.9" />
            <stop offset="100%" stopColor="#f1cf97" stopOpacity="0.7" />
          </linearGradient>
        </defs>

        {/* Primary trajectory: Current Version -> Target Assessment */}
        <path
          d="M 196 92 C 242 92, 254 92, 298 92"
          fill="none"
          stroke="url(#gold-beam)"
          strokeWidth="2"
        />
        <circle r="3" fill={mainStroke}>
          <animateMotion dur="2.6s" repeatCount="indefinite" path="M 196 92 L 298 92" />
        </circle>

        {/* Branching trajectories: Target Assessment -> 3 Department Deliverables */}
        {targets.map((t) => {
          const selected = activeDoc === t.key
          const pathD = `M 516 92 C 568 92, 578 ${t.y}, 630 ${t.y}`
          return (
            <g key={t.key}>
              <path
                d={pathD}
                fill="none"
                stroke={selected ? t.accent : 'rgba(218, 187, 138, 0.25)'}
                strokeWidth={selected ? '2' : '1.3'}
                strokeDasharray={t.key === 'ops' && !suspend ? '4 4' : undefined}
              />
              {selected && (
                <circle r="2.8" fill={t.accent}>
                  <animateMotion dur="2.1s" repeatCount="indefinite" path={pathD} />
                </circle>
              )}
            </g>
          )
        })}

        {/* Node 1: Current Fleet Baseline */}
        <g transform="translate(14, 60)">
          <rect width="182" height="64" rx="11" className="flow-node-box" />
          <text x="16" y="25" className="flow-kicker">
            现网运行基线 · {result.chain.symbol}
          </text>
          <text x="16" y="47" className="flow-mono">
            {curShort}
          </text>
        </g>

        {/* Node 2: AI Verdict Hub */}
        <g transform="translate(298, 52)">
          <rect
            width="218"
            height="80"
            rx="13"
            className="flow-hub-box"
            style={{ stroke: mainStroke }}
          />
          <text x="18" y="26" className="flow-kicker" style={{ fill: mainStroke }}>
            AI 核定结论 · {result.verdict}
          </text>
          <text x="18" y="48" className="flow-mono">
            {targetShort}
          </text>
          <text x="18" y="67" className="flow-sub">
            {result.metrics.windowUtc8.slice(0, 26)}
          </text>
        </g>

        {/* Nodes 3A/3B/3C: Clickable Department Deliverable Targets */}
        {targets.map((t) => {
          const selected = activeDoc === t.key
          return (
            <g
              key={t.key}
              transform={`translate(630, ${t.y - 24})`}
              className={`flow-target ${selected ? 'active' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => onSelectDoc(t.key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectDoc(t.key)
                }
              }}
            >
              <rect
                width="216"
                height="48"
                rx="10"
                style={{
                  stroke: selected ? t.accent : 'rgba(218, 187, 138, 0.24)',
                  fill: selected ? 'rgba(234, 196, 135, 0.13)' : 'rgba(18, 17, 14, 0.92)',
                }}
              />
              <circle cx="16" cy="24" r="4" fill={t.accent} />
              <text x="28" y="20" className="flow-target-title">
                {t.title}
              </text>
              <text x="28" y="37" className="flow-sub">
                {t.sub.length > 21 ? t.sub.slice(0, 20) + '…' : t.sub}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
