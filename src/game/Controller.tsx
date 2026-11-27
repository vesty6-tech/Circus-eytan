import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin

const PLAYER_COLORS: Record<number, string> = {
  1: '#e74c3c',
  2: '#3498db',
  3: '#2ecc71',
}
const PLAYER_LABELS: Record<number, string> = {
  1: 'JOUEUR 1',
  2: 'JOUEUR 2',
  3: 'JOUEUR 3',
}

type Phase = 'idle' | 'descending' | 'ascending'

export default function Controller() {
  const socketRef = useRef<Socket | null>(null)
  const [connected, setConnected] = useState(false)
  const [slot, setSlot] = useState<number | null>(null)
  const [full, setFull] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [score, setScore] = useState(0)
  const [winColor, setWinColor] = useState<string | null>(null)

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { type: 'controller' },
    })
    socketRef.current = socket

    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => { setConnected(false); setSlot(null) })

    socket.on('assigned', ({ slot: s, color: _c }: { slot: number; color: string }) => {
      setSlot(s)
      setFull(false)
    })

    socket.on('full', () => setFull(true))

    socket.on('state', (s: { players: Array<{ slot: number; phase: Phase; score: number }> }) => {
      const me = s.players.find(p => p.slot === slot)
      if (me) {
        setPhase(me.phase)
        setScore(me.score)
      }
    })

    socket.on('win', (ev: { prize: { color: string }; slot: number }) => {
      if (ev.slot === slot) {
        setWinColor(ev.prize?.color || '#ccc')
        if (navigator.vibrate) navigator.vibrate([150, 80, 150])
        setTimeout(() => setWinColor(null), 2200)
      }
    })

    return () => { socket.disconnect() }
  }, [slot])

  const sendMove = useCallback((dir: 'left' | 'right' | 'stop') => {
    socketRef.current?.emit('move', { dir })
  }, [])

  const sendGrab = useCallback(() => {
    if (phase !== 'idle') return
    socketRef.current?.emit('grab')
    if (navigator.vibrate) navigator.vibrate(60)
  }, [phase])

  const isBusy = phase !== 'idle'
  const color = slot ? PLAYER_COLORS[slot] : '#888'

  // ---- Full screen ----
  if (full) {
    return (
      <div style={outerStyle('#f4f0eb')}>
        <div style={{ textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 48, marginBottom: 20 }}>🎰</div>
          <div style={{ fontWeight: 900, fontSize: 22, color: '#1a1a1a', letterSpacing: 1 }}>
            MACHINE COMPLÈTE
          </div>
          <div style={{ color: '#888', fontSize: 14, marginTop: 10 }}>
            3 joueurs déjà connectés.<br />Attends qu'une place se libère.
          </div>
        </div>
      </div>
    )
  }

  // ---- Not connected / no slot yet ----
  if (!connected || !slot) {
    return (
      <div style={outerStyle('#f4f0eb')}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 36, marginBottom: 16 }}>⏳</div>
          <div style={{ fontWeight: 700, fontSize: 16, color: '#888' }}>
            {connected ? 'Attribution du slot…' : 'Connexion…'}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={outerStyle('#f4f0eb')}>
      {/* Header */}
      <div style={{
        height: 56, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 20px', background: '#fff', borderBottom: '1px solid #e8e4e0',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 12, height: 12, borderRadius: '50%', background: color }} />
          <span style={{ fontWeight: 900, fontSize: 16, color: '#1a1a1a', letterSpacing: 1 }}>
            {PLAYER_LABELS[slot]}
          </span>
        </div>
        <span style={{ fontWeight: 700, fontSize: 14, color: '#1a1a1a' }}>🏆 {score}</span>
      </div>

      {/* Win flash */}
      {winColor && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 50,
          background: 'rgba(255,255,255,0.93)',
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
        }}>
          <div style={{
            width: 72, height: 72, borderRadius: '50%',
            background: winColor, marginBottom: 20,
            boxShadow: `0 12px 32px ${winColor}88`,
          }} />
          <div style={{ fontWeight: 900, fontSize: 32, color: '#1a1a1a' }}>GAGNÉ !</div>
        </div>
      )}

      {/* Status pill */}
      <div style={{ padding: '16px 0 0', display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
        <div style={{
          background: isBusy ? color : '#fff',
          color: isBusy ? '#fff' : '#aaa',
          border: `1px solid ${isBusy ? color : '#e0dbd4'}`,
          borderRadius: 20, padding: '5px 20px',
          fontSize: 12, fontWeight: 700, letterSpacing: 1,
          transition: 'all 0.2s',
        }}>
          {phase === 'idle' ? 'PRÊT' : phase === 'descending' ? '⬇  DESCENTE' : '⬆  REMONTÉE'}
        </div>
      </div>

      {/* Controls */}
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 32, padding: 24,
      }}>
        <div style={{ display: 'flex', gap: 24 }}>
          <DirBtn label="◀" accent={color} disabled={isBusy} onStart={() => sendMove('left')} onEnd={() => sendMove('stop')} />
          <DirBtn label="▶" accent={color} disabled={isBusy} onStart={() => sendMove('right')} onEnd={() => sendMove('stop')} />
        </div>
        <GrabBtn accent={color} disabled={isBusy} onGrab={sendGrab} phase={phase} />
      </div>

      <div style={{
        textAlign: 'center', padding: '0 0 20px', flexShrink: 0,
        fontSize: 11, color: '#ccc', letterSpacing: 0.5,
      }}>
        MAINTIENS ◀ ▶ · APPUIE SUR GRAB POUR SAISIR
      </div>
    </div>
  )
}

function outerStyle(bg: string): React.CSSProperties {
  return {
    position: 'fixed', inset: 0, background: bg,
    display: 'flex', flexDirection: 'column',
    fontFamily: 'sans-serif', userSelect: 'none', overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  }
}

// ---- Buttons ----

interface DirBtnProps {
  label: string
  accent: string
  disabled: boolean
  onStart: () => void
  onEnd: () => void
}

function DirBtn({ label, accent, disabled, onStart, onEnd }: DirBtnProps) {
  const [pressed, setPressed] = useState(false)
  const start = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    if (disabled) return
    setPressed(true); onStart()
  }
  const end = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    setPressed(false); onEnd()
  }
  return (
    <button
      style={{
        width: 100, height: 100, borderRadius: 20,
        background: pressed ? accent : '#fff',
        border: `2px solid ${pressed ? accent : '#e0dbd4'}`,
        color: pressed ? '#fff' : '#1a1a1a',
        fontSize: 32, fontWeight: 'bold',
        opacity: disabled ? 0.3 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        boxShadow: pressed ? `0 4px 20px ${accent}55` : '0 2px 8px rgba(0,0,0,0.08)',
        transition: 'all 0.08s',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onTouchStart={start} onTouchEnd={end}
      onMouseDown={start} onMouseUp={end} onMouseLeave={end}
    >
      {label}
    </button>
  )
}

interface GrabBtnProps {
  accent: string
  disabled: boolean
  onGrab: () => void
  phase: Phase
}

function GrabBtn({ accent, disabled, onGrab, phase }: GrabBtnProps) {
  const [pressed, setPressed] = useState(false)
  const start = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    if (disabled) return
    setPressed(true); onGrab()
    setTimeout(() => setPressed(false), 120)
  }
  const label = phase === 'idle' ? 'GRAB' : phase === 'descending' ? '⬇' : '⬆'
  return (
    <button
      style={{
        width: 160, height: 160, borderRadius: '50%',
        background: disabled ? '#f0ece6' : pressed ? darkenHex(accent, 20) : accent,
        color: disabled ? '#bbb' : '#fff',
        fontSize: disabled ? 28 : 20,
        fontWeight: 900, letterSpacing: 2,
        border: `3px solid ${disabled ? '#e0dbd4' : accent}`,
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        boxShadow: disabled ? 'none' : `0 8px 24px ${accent}55`,
        transition: 'all 0.08s',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onTouchStart={start} onMouseDown={start}
    >
      {label}
    </button>
  )
}

function darkenHex(hex: string, a: number) {
  const r = Math.max(0, parseInt(hex.slice(1, 3), 16) - a)
  const g = Math.max(0, parseInt(hex.slice(3, 5), 16) - a)
  const b = Math.max(0, parseInt(hex.slice(5, 7), 16) - a)
  return `rgb(${r},${g},${b})`
}
