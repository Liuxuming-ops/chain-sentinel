import { useEffect, useRef } from 'react'
import type { Urgency } from './types'

export type OrbitNode = {
  id: string
  symbol: string
  urgency: Urgency
}

const TONE_COLOR: Record<Urgency, string> = {
  critical: '#f58b7a',
  high: '#f3cb83',
  info: '#8fc9eb',
  normal: '#dfd3be',
  low: '#b9ae9c',
}

export function OrbitScene({
  nodes,
  activeId,
  busy,
}: {
  nodes: OrbitNode[]
  activeId: string
  busy: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef({ nodes, activeId, busy })
  propsRef.current = { nodes, activeId, busy }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let phase = 0.4
    let lastTime = performance.now()

    function resize() {
      if (!canvas) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = canvas.getBoundingClientRect()
      canvas.width = Math.max(1, Math.floor(rect.width * dpr))
      canvas.height = Math.max(1, Math.floor(rect.height * dpr))
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    resize()
    window.addEventListener('resize', resize)

    function draw(now: number) {
      if (!canvas || !ctx) return
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now
      const { nodes: list, activeId: currentId, busy: running } = propsRef.current
      if (!reduced) {
        phase += dt * (running ? 0.58 : 0.14)
      }

      const w = canvas.getBoundingClientRect().width
      const h = canvas.getBoundingClientRect().height
      ctx.clearRect(0, 0, w, h)

      // Atmospheric golden dawn horizon glow on right side
      const cx = w * 0.72
      const cy = h * 0.92
      const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(w * 0.56, 420))
      glow.addColorStop(0, running ? 'rgba(241, 200, 132, 0.24)' : 'rgba(236, 193, 125, 0.16)')
      glow.addColorStop(0.38, 'rgba(186, 136, 72, 0.07)')
      glow.addColorStop(1, 'rgba(12, 12, 12, 0)')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)

      // Subtle planetary rim arc
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, h * 1.95, h * 1.38, Math.PI * 1.18, Math.PI * 1.82)
      const rimGrad = ctx.createLinearGradient(cx - 320, 0, cx + 320, 0)
      rimGrad.addColorStop(0, 'rgba(241, 207, 151, 0)')
      rimGrad.addColorStop(0.5, running ? 'rgba(245, 214, 160, 0.42)' : 'rgba(241, 207, 151, 0.24)')
      rimGrad.addColorStop(1, 'rgba(241, 207, 151, 0)')
      ctx.strokeStyle = rimGrad
      ctx.lineWidth = 1.2
      ctx.stroke()
      ctx.restore()

      // 3 tilted elliptical orbital trajectories
      const orbits = [
        { rx: Math.min(w * 0.34, 430), ry: h * 0.33, tilt: -0.13, oy: h * 0.52 },
        { rx: Math.min(w * 0.25, 320), ry: h * 0.24, tilt: -0.17, oy: h * 0.5 },
        { rx: Math.min(w * 0.16, 210), ry: h * 0.15, tilt: -0.21, oy: h * 0.48 },
      ]

      orbits.forEach((orb, idx) => {
        ctx.save()
        ctx.translate(cx, orb.oy)
        ctx.rotate(orb.tilt)
        ctx.beginPath()
        ctx.ellipse(0, 0, orb.rx, orb.ry, 0, 0, Math.PI * 2)
        ctx.strokeStyle =
          idx === 0
            ? 'rgba(241, 207, 151, 0.18)'
            : idx === 1
              ? 'rgba(241, 207, 151, 0.13)'
              : 'rgba(241, 207, 151, 0.09)'
        ctx.lineWidth = 1
        if (idx === 1) ctx.setLineDash([4, 7])
        ctx.stroke()
        ctx.restore()
      })

      // Chain satellites gliding along orbital tracks with luminous comet tails
      const items = list.length > 0 ? list : [{ id: 'eth', symbol: 'ETH', urgency: 'high' as Urgency }]
      items.forEach((node, i) => {
        const orb = orbits[i % orbits.length]
        const speed = 1 - (i % 3) * 0.22
        const angle = phase * speed + (i * Math.PI * 2) / items.length
        const isCurrent = node.id === currentId
        const color = TONE_COLOR[node.urgency] || '#f1cf97'

        const cosT = Math.cos(orb.tilt)
        const sinT = Math.sin(orb.tilt)
        const pointAt = (a: number) => {
          const lx = Math.cos(a) * orb.rx
          const ly = Math.sin(a) * orb.ry
          return {
            x: cx + lx * cosT - ly * sinT,
            y: orb.oy + lx * sinT + ly * cosT,
          }
        }

        // Draw smooth glowing trajectory tail behind each chain satellite
        ctx.save()
        ctx.beginPath()
        const tailSteps = 18
        const tailSpan = running ? 0.48 : 0.3
        for (let s = 0; s <= tailSteps; s++) {
          const a = angle - tailSpan * (1 - s / tailSteps)
          const pt = pointAt(a)
          if (s === 0) ctx.moveTo(pt.x, pt.y)
          else ctx.lineTo(pt.x, pt.y)
        }
        ctx.strokeStyle = isCurrent ? 'rgba(245, 212, 152, 0.65)' : 'rgba(241, 207, 151, 0.22)'
        ctx.lineWidth = isCurrent ? 2 : 1.15
        ctx.stroke()
        ctx.restore()

        const pos = pointAt(angle)

        // Outer halo for active or critical chain
        if (isCurrent || node.urgency === 'critical') {
          const halo = ctx.createRadialGradient(pos.x, pos.y, 1, pos.x, pos.y, isCurrent ? 18 : 12)
          halo.addColorStop(0, isCurrent ? 'rgba(245, 212, 152, 0.48)' : 'rgba(245, 139, 122, 0.32)')
          halo.addColorStop(1, 'rgba(12, 12, 12, 0)')
          ctx.fillStyle = halo
          ctx.beginPath()
          ctx.arc(pos.x, pos.y, isCurrent ? 18 : 12, 0, Math.PI * 2)
          ctx.fill()
        }

        // Satellite core dot
        ctx.beginPath()
        ctx.arc(pos.x, pos.y, isCurrent ? 4.2 : 2.8, 0, Math.PI * 2)
        ctx.fillStyle = color
        ctx.fill()

        // Crisp monospace chain ticker floating beside satellite
        ctx.font = `${isCurrent ? '600 ' : '500 '}10.5px ui-monospace, SFMono-Regular, Menlo, monospace`
        ctx.fillStyle = isCurrent ? '#fae3b4' : 'rgba(222, 211, 193, 0.68)'
        ctx.fillText(node.symbol, pos.x + 8, pos.y + 3.5)
      })

      if (!reduced) {
        raf = requestAnimationFrame(draw)
      }
    }

    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return <canvas ref={canvasRef} className="orbit-canvas" aria-hidden="true" />
}
