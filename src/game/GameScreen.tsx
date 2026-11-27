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
  emoji: string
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
  isMovingLeft: boolean
  isMovingRight: boolean
}

interface WinEvent {
  prize: Prize
  score: number
}

// ---- Canvas drawing helpers ----

function drawMachine(ctx: CanvasRenderingContext2D, W: number, H: number) {
  // Outer frame gradient
  const fX = W * 0.07, fW = W * 0.86, fY = H * 0.03, fH = H * 0.82
  const grad = ctx.createLinearGradient(fX, fY, fX + fW, fY + fH)
  grad.addColorStop(0, '#2c2c54')
  grad.addColorStop(1, '#1a1a3e')
  ctx.fillStyle = grad
  roundRect(ctx, fX, fY, fW, fH, 16)
  ctx.fill()

  // Metallic border
  ctx.strokeStyle = '#6c5ce7'
  ctx.lineWidth = 3
  roundRect(ctx, fX, fY, fW, fH, 16)
  ctx.stroke()

  // Top mechanism bar
  ctx.fillStyle = '#3d3d6b'
  roundRect(ctx, fX + 8, fY + 8, fW - 16, 44, 8)
  ctx.fill()

  // Top bar accent line
  ctx.strokeStyle = '#a29bfe'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(fX + 20, fY + 30)
  ctx.lineTo(fX + fW - 20, fY + 30)
  ctx.stroke()

  // Glass window
  const gX = fX + 10, gW = fW - 20
  const gY = fY + 60, gH = fH - 100
  const glassGrad = ctx.createLinearGradient(gX, gY, gX, gY + gH)
  glassGrad.addColorStop(0, 'rgba(100,180,255,0.07)')
  glassGrad.addColorStop(1, 'rgba(60,60,120,0.12)')
  ctx.fillStyle = glassGrad
  roundRect(ctx, gX, gY, gW, gH, 8)
  ctx.fill()

  ctx.strokeStyle = 'rgba(162,155,254,0.4)'
  ctx.lineWidth = 1.5
  roundRect(ctx, gX, gY, gW, gH, 8)
  ctx.stroke()

  // Win chute at bottom right
  const chuteX = fX + fW * 0.7
  const chuteY = fY + fH - 36
  const chuteW = fW * 0.22
  ctx.fillStyle = '#3d3d6b'
  ctx.fillRect(chuteX, chuteY, chuteW, 32)
  ctx.strokeStyle = '#6c5ce7'
  ctx.lineWidth = 1.5
  ctx.strokeRect(chuteX, chuteY, chuteW, 32)
  ctx.fillStyle = '#a29bfe'
  ctx.font = `bold ${Math.max(10, W * 0.012)}px monospace`
  ctx.textAlign = 'center'
  ctx.fillText('🏆 GAGNANT', chuteX + chuteW / 2, chuteY + 20)
}

function drawClaw(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  railY: number,
  phase: GameState['phase'],
  W: number
) {
  const scale = W / 600
  const prongLen = 28 * scale
  const spread = phase === 'ascending' && cy < railY + 10 ? 6 * scale : 14 * scale

  // Cable from rail to claw
  ctx.strokeStyle = '#ccc'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(cx, railY)
  ctx.lineTo(cx, cy)
  ctx.stroke()

  // Claw body (top bar)
  const barW = 32 * scale
  ctx.fillStyle = '#b2bec3'
  ctx.fillRect(cx - barW / 2, cy, barW, 6 * scale)

  // Three prongs
  ctx.strokeStyle = '#95a5a6'
  ctx.lineWidth = 3 * scale
  ctx.lineCap = 'round'

  for (const offset of [-spread, 0, spread]) {
    const px = cx + offset
    ctx.beginPath()
    ctx.moveTo(px, cy + 6 * scale)
    ctx.lineTo(px, cy + prongLen)
    if (offset !== 0) {
      ctx.quadraticCurveTo(px, cy + prongLen + 10 * scale, cx + offset * 0.4, cy + prongLen + 14 * scale)
    } else {
      ctx.lineTo(px, cy + prongLen + 14 * scale)
    }
    ctx.stroke()
  }
}

function drawPrize(
  ctx: CanvasRenderingContext2D,
  px: number, py: number,
  prize: Prize,
  W: number,
  alpha = 1
) {
  const r = Math.max(14, W * 0.028)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = prize.color
  ctx.shadowColor = prize.color
  ctx.shadowBlur = 12
  ctx.beginPath()
  ctx.arc(px, py, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.font = `${Math.max(16, r * 1.1)}px serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(prize.emoji, px, py)
  ctx.restore()
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number
) {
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
}

// ---- Component ----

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

  // Build controller URL
  useEffect(() => {
    const url = `${window.location.protocol}//${window.location.hostname}:${
      import.meta.env.DEV ? '3000' : window.location.port || '3001'
    }/controller`
    setControllerUrl(url)
  }, [])

  // QR code
  useEffect(() => {
    if (!controllerUrl || !qrCanvasRef.current) return
    QRCode.toCanvas(qrCanvasRef.current, controllerUrl, {
      width: 120,
      margin: 1,
      color: { dark: '#a29bfe', light: '#1a1a3e' },
    })
  }, [controllerUrl])

  // Socket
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
      setTimeout(() => setWinEvent(null), 2500)
    })

    return () => { socket.disconnect() }
  }, [])

  // Canvas render loop
  const render = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const W = canvas.width
    const H = canvas.height
    const s = stateRef.current

    // Background
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#0d0d1f')
    bg.addColorStop(1, '#1a0a2e')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    // Arcade light dots
    ctx.fillStyle = 'rgba(162,155,254,0.15)'
    for (let i = 0; i < 20; i++) {
      const bx = (i * 73 + 20) % W
      const by = (i * 47 + 10) % (H * 0.04)
      ctx.beginPath()
      ctx.arc(bx, by + H * 0.95, 2, 0, Math.PI * 2)
      ctx.fill()
    }

    drawMachine(ctx, W, H)

    if (!s) {
      rafRef.current = requestAnimationFrame(render)
      return
    }

    const fX = W * 0.07, fW = W * 0.86, fY = H * 0.03
    const gX = fX + 10, gW = fW - 20
    const gY = fY + 60, gH = H * 0.82 - 100
    const railY = gY + 15

    // Claw X/Y in pixels
    const clawPixelX = gX + (s.clawX / 100) * gW
    const descentMax = gH * 0.88
    const clawPixelY = railY + (s.clawY / 100) * descentMax

    // Draw prizes
    s.prizes.forEach(prize => {
      if (prize.grabbed && prize.id === s.grabbedPrizeId) {
        // Follows claw
        drawPrize(ctx, clawPixelX, clawPixelY + 40 * (W / 600), prize, W)
      } else if (!prize.grabbed) {
        const px = gX + (prize.x / 100) * gW
        const py = gY + (prize.y / 100) * gH
        drawPrize(ctx, px, py, prize, W)
      }
    })

    drawClaw(ctx, clawPixelX, clawPixelY, railY, s.phase, W)

    // Score panel (bottom of machine)
    const panelY = fY + H * 0.82 - 36
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    ctx.fillRect(fX + 8, panelY, fW * 0.6 - 10, 32)
    ctx.fillStyle = '#00cec9'
    ctx.font = `bold ${Math.max(12, W * 0.022)}px monospace`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(`SCORE: ${s.score}`, fX + 20, panelY + 16)

    rafRef.current = requestAnimationFrame(render)
  }, [])

  useEffect(() => {
    rafRef.current = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafRef.current)
  }, [render])

  // Resize canvas to fill container
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => {
      const parent = canvas.parentElement!
      canvas.width = parent.clientWidth
      canvas.height = parent.clientHeight
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  return (
    <div className="fixed inset-0 bg-black flex flex-col">
      {/* Header bar */}
      <div className="flex items-center justify-between px-4 py-2 bg-black/60 z-10 shrink-0">
        <div className="text-purple-300 font-mono font-bold text-lg">
          🎮 CLAW MACHINE
        </div>
        <div className="flex gap-6 text-sm font-mono">
          <span className="text-cyan-400">SCORE: <strong>{score}</strong></span>
          <span className="text-green-400">JOUEURS: <strong>{players}</strong></span>
        </div>
      </div>

      {/* Game canvas */}
      <div className="flex-1 relative">
        <canvas ref={canvasRef} className="w-full h-full" />

        {/* Win overlay */}
        {winEvent && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="bg-purple-900/90 border-4 border-yellow-400 rounded-2xl px-10 py-8 text-center shadow-2xl animate-bounce">
              <div className="text-6xl mb-2">{winEvent.prize?.emoji}</div>
              <div className="text-yellow-300 font-mono font-black text-3xl">GAGNÉ !</div>
              <div className="text-white font-mono text-lg mt-1">Score: {winEvent.score}</div>
            </div>
          </div>
        )}
      </div>

      {/* Controller QR panel */}
      <div className="shrink-0 flex items-center gap-4 px-4 py-2 bg-black/70 border-t border-purple-800">
        <canvas ref={qrCanvasRef} className="rounded" style={{ width: 80, height: 80 }} />
        <div className="text-purple-300 font-mono text-xs leading-relaxed">
          <div className="font-bold text-purple-200 mb-1">CONNECTE TON TÉLÉPHONE</div>
          <div className="text-purple-400 break-all">{controllerUrl}</div>
          <div className="mt-1 text-green-400">↑ Scanne le QR ou tape l'URL</div>
        </div>
      </div>
    </div>
  )
}
