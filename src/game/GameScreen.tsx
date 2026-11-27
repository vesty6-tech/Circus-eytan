import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'

const SOCKET_URL = import.meta.env.DEV
  ? 'http://localhost:3001'
  : window.location.origin

interface Prize {
  id: number
  x: number
  y: number
  color: string
  grabbed: boolean
}

interface GameState {
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  prizes: Prize[]
  score: number
  players: number
}

interface WinEvent {
  prize: Prize
  score: number
}

// ---- 3D ball rendering ----

function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  // Drop shadow
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.18)'
  ctx.shadowBlur = r * 0.6
  ctx.shadowOffsetY = r * 0.3

  // Main sphere gradient
  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r)
  grad.addColorStop(0, lighten(color, 60))
  grad.addColorStop(0.4, color)
  grad.addColorStop(1, darken(color, 40))
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Specular highlight
  const spec = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x - r * 0.3, y - r * 0.35, r * 0.55)
  spec.addColorStop(0, 'rgba(255,255,255,0.75)')
  spec.addColorStop(0.5, 'rgba(255,255,255,0.15)')
  spec.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = spec
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function lighten(hex: string, amount: number): string {
  const r = Math.min(255, parseInt(hex.slice(1, 3), 16) + amount)
  const g = Math.min(255, parseInt(hex.slice(3, 5), 16) + amount)
  const b = Math.min(255, parseInt(hex.slice(5, 7), 16) + amount)
  return `rgb(${r},${g},${b})`
}

function darken(hex: string, amount: number): string {
  const r = Math.max(0, parseInt(hex.slice(1, 3), 16) - amount)
  const g = Math.max(0, parseInt(hex.slice(3, 5), 16) - amount)
  const b = Math.max(0, parseInt(hex.slice(5, 7), 16) - amount)
  return `rgb(${r},${g},${b})`
}

// ---- Claw spring (Lucky Grab style) ----

function drawSpring(ctx: CanvasRenderingContext2D, cx: number, topY: number, numRings: number) {
  const ringH = 7
  const rx = 7
  for (let i = 0; i < numRings; i++) {
    const y = topY + i * ringH + ringH / 2
    // Back arc (darker)
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, ringH * 0.42, 0, Math.PI, 0, true)
    ctx.strokeStyle = '#7aad28'
    ctx.lineWidth = 2
    ctx.stroke()
    // Front arc (brighter)
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, ringH * 0.42, 0, 0, Math.PI, false)
    ctx.strokeStyle = '#b5d44a'
    ctx.lineWidth = 2.5
    ctx.stroke()
  }
}

// ---- Claw prongs (4-pronged, Lucky Grab style) ----

function drawClaw(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cableTopY: number,
  phase: GameState['phase'],
  hasGrab: boolean,
  W: number
) {
  const scale = W / 500
  const springLen = 50 * scale
  const springRings = 7
  const springTopY = cy - springLen
  const prongLen = 32 * scale
  const spread = hasGrab ? 8 * scale : 18 * scale

  // Thin cable from top to spring
  ctx.beginPath()
  ctx.moveTo(cx, cableTopY)
  ctx.lineTo(cx, springTopY)
  ctx.strokeStyle = '#bbb'
  ctx.lineWidth = 1.5
  ctx.stroke()

  // Spring
  drawSpring(ctx, cx, springTopY, springRings)

  // Central connector block
  const blockH = 10 * scale
  const blockW = 14 * scale
  ctx.fillStyle = '#c8d0d8'
  roundRectFill(ctx, cx - blockW / 2, cy, blockW, blockH, 3)

  // 4 curved prongs
  const prongColors = ['#b0bac4', '#c8d0d8']
  const prongAngles = [-spread * 1.2, -spread * 0.4, spread * 0.4, spread * 1.2]

  for (let i = 0; i < prongAngles.length; i++) {
    const px = cx + prongAngles[i]
    const tipX = cx + prongAngles[i] * 0.3  // tips curve inward

    ctx.beginPath()
    ctx.moveTo(cx + prongAngles[i] * 0.3, cy + blockH)
    ctx.bezierCurveTo(
      px, cy + blockH + prongLen * 0.4,
      px, cy + blockH + prongLen * 0.75,
      tipX, cy + blockH + prongLen
    )
    ctx.strokeStyle = i % 2 === 0 ? prongColors[0] : prongColors[1]
    ctx.lineWidth = 3 * scale
    ctx.lineCap = 'round'
    ctx.stroke()
  }
}

function roundRectFill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
  ctx.fill()
}

// ---- Main component ----

export default function GameScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const socketRef = useRef<Socket | null>(null)
  const stateRef = useRef<GameState | null>(null)
  const rafRef = useRef<number>(0)
  const qrCanvasRef = useRef<HTMLCanvasElement>(null)

  const [winEvent, setWinEvent] = useState<WinEvent | null>(null)
  const [score, setScore] = useState(0)
  const [players, setPlayers] = useState(0)
  const [controllerUrl, setControllerUrl] = useState('')

  useEffect(() => {
    const origin = import.meta.env.DEV
      ? `${window.location.protocol}//${window.location.hostname}:3000`
      : window.location.origin
    setControllerUrl(`${origin}/controller`)
  }, [])

  useEffect(() => {
    if (!controllerUrl || !qrCanvasRef.current) return
    QRCode.toCanvas(qrCanvasRef.current, controllerUrl, {
      width: 90,
      margin: 1,
      color: { dark: '#333333', light: '#FFFFFF' },
    })
  }, [controllerUrl])

  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] })
    socketRef.current = socket
    socket.on('state', (s: GameState) => {
      stateRef.current = s
      setScore(s.score)
      setPlayers(s.players)
    })
    socket.on('players', (n: number) => setPlayers(n))
    socket.on('win', (ev: WinEvent) => {
      setWinEvent(ev)
      setTimeout(() => setWinEvent(null), 2800)
    })
    return () => { socket.disconnect() }
  }, [])

  const render = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const W = canvas.width
    const H = canvas.height
    const s = stateRef.current

    // --- Background ---
    ctx.fillStyle = '#f4f0eb'
    ctx.fillRect(0, 0, W, H)

    // --- Machine outer frame ---
    const mX = W * 0.08, mW = W * 0.84
    const mY = H * 0.02, mH = H * 0.90

    // Shadow
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.12)'
    ctx.shadowBlur = 20
    ctx.shadowOffsetY = 8
    ctx.fillStyle = '#ffffff'
    roundRectFill(ctx, mX, mY, mW, mH, 12)
    ctx.restore()

    // Frame border
    ctx.strokeStyle = '#e0dbd4'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    // rounded rect path
    const r = 12
    ctx.moveTo(mX + r, mY)
    ctx.lineTo(mX + mW - r, mY)
    ctx.quadraticCurveTo(mX + mW, mY, mX + mW, mY + r)
    ctx.lineTo(mX + mW, mY + mH - r)
    ctx.quadraticCurveTo(mX + mW, mY + mH, mX + mW - r, mY + mH)
    ctx.lineTo(mX + r, mY + mH)
    ctx.quadraticCurveTo(mX, mY + mH, mX, mY + mH - r)
    ctx.lineTo(mX, mY + r)
    ctx.quadraticCurveTo(mX, mY, mX + r, mY)
    ctx.closePath()
    ctx.stroke()

    // --- Interior (glass area) ---
    const gX = mX + 1, gW = mW - 2
    const gY = mY + 50, gH = mH - 60

    // Interior warm cream bg
    ctx.fillStyle = '#faf6f0'
    ctx.fillRect(gX, gY, gW, gH)

    // Top mechanism header
    ctx.fillStyle = '#f0ece6'
    ctx.fillRect(mX, mY, mW, 50)
    ctx.strokeStyle = '#e0dbd4'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(mX, mY + 50)
    ctx.lineTo(mX + mW, mY + 50)
    ctx.stroke()

    // --- Prizes / balls ---
    if (s) {
      const ballR = Math.max(14, gW * 0.055)

      s.prizes.forEach(prize => {
        if (prize.grabbed && prize.id === s.grabbedPrizeId) return // drawn with claw
        if (prize.grabbed) return

        const px = gX + (prize.x / 100) * gW
        const py = gY + (prize.y / 100) * gH
        drawBall(ctx, px, py, ballR, prize.color)
      })

      // --- Claw ---
      const clawPixelX = gX + (s.clawX / 100) * gW
      const descentMax = gH * 0.72
      const clawPixelY = gY + 15 + (s.clawY / 100) * descentMax
      const cableTopY = mY + 15
      const hasGrab = s.grabbedPrizeId !== null

      drawClaw(ctx, clawPixelX, clawPixelY, cableTopY, s.phase, hasGrab, W)

      // Draw grabbed prize below claw
      if (hasGrab) {
        const grabbed = s.prizes.find(p => p.id === s.grabbedPrizeId)
        if (grabbed) {
          const ballR2 = Math.max(14, gW * 0.055)
          drawBall(ctx, clawPixelX, clawPixelY + 48 * (W / 500), ballR2, grabbed.color)
        }
      }
    } else {
      // No state yet — show waiting
      ctx.fillStyle = '#999'
      ctx.font = `${W * 0.025}px sans-serif`
      ctx.textAlign = 'center'
      ctx.fillText('En attente de connexion…', W / 2, H / 2)
    }

    // --- Bottom divider ---
    ctx.fillStyle = '#f0ece6'
    ctx.fillRect(mX, mY + mH - 10, mW, 10)

    rafRef.current = requestAnimationFrame(render)
  }, [])

  useEffect(() => {
    rafRef.current = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafRef.current)
  }, [render])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => {
      const p = canvas.parentElement!
      canvas.width = p.clientWidth
      canvas.height = p.clientHeight
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  return (
    <div className="fixed inset-0 flex flex-col" style={{ background: '#f4f0eb', fontFamily: 'sans-serif' }}>
      {/* Header */}
      <div
        className="shrink-0 flex items-center justify-between px-5"
        style={{ height: 52, background: '#fff', borderBottom: '1px solid #e8e4e0' }}
      >
        <div style={{ fontWeight: 900, fontSize: 20, letterSpacing: 1, color: '#1a1a1a' }}>
          LUCKY<sup style={{ fontSize: 10, verticalAlign: 'super' }}>®</sup>&nbsp;GRAB
        </div>
        <div style={{ display: 'flex', gap: 24, fontSize: 14, color: '#666' }}>
          <span>🏆 <strong style={{ color: '#1a1a1a' }}>{score}</strong></span>
          <span>👥 <strong style={{ color: '#1a1a1a' }}>{players}</strong></span>
        </div>
      </div>

      {/* Canvas area */}
      <div className="flex-1 relative">
        <canvas ref={canvasRef} className="w-full h-full" />

        {/* Win overlay */}
        {winEvent && (
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{ background: 'rgba(255,255,255,0.88)', backdropFilter: 'blur(4px)' }}
          >
            <div style={{
              textAlign: 'center',
              background: '#fff',
              borderRadius: 20,
              padding: '32px 48px',
              boxShadow: '0 20px 60px rgba(0,0,0,0.15)',
              border: '2px solid #e8e4e0',
            }}>
              <div style={{
                width: 60, height: 60, borderRadius: '50%',
                background: winEvent.prize?.color || '#ccc',
                margin: '0 auto 16px',
                boxShadow: `0 8px 24px ${winEvent.prize?.color || '#ccc'}88`,
              }} />
              <div style={{ fontWeight: 900, fontSize: 28, color: '#1a1a1a', letterSpacing: 1 }}>
                GAGNÉ !
              </div>
              <div style={{ color: '#888', marginTop: 6, fontSize: 15 }}>
                Score : {winEvent.score}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* QR / controller link footer */}
      <div
        className="shrink-0 flex items-center gap-4 px-4"
        style={{ height: 100, background: '#fff', borderTop: '1px solid #e8e4e0' }}
      >
        <canvas ref={qrCanvasRef} style={{ width: 80, height: 80, borderRadius: 6 }} />
        <div>
          <div style={{ fontWeight: 700, fontSize: 13, color: '#1a1a1a', marginBottom: 4 }}>
            CONNECTE TON TÉLÉPHONE
          </div>
          <div style={{ fontSize: 11, color: '#888', wordBreak: 'break-all', maxWidth: 220 }}>
            {controllerUrl}
          </div>
          <div style={{ fontSize: 11, color: '#5a9a40', marginTop: 4 }}>
            ↑ Scanne ou tape l'URL
          </div>
        </div>
      </div>
    </div>
  )
}
