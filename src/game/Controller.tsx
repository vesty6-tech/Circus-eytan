import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'

const SOCKET_URL = import.meta.env.DEV
  ? 'http://localhost:3001'
  : window.location.origin

export default function Controller() {
  const socketRef = useRef<Socket | null>(null)
  const [connected, setConnected] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'descending' | 'ascending'>('idle')
  const [score, setScore] = useState(0)
  const [winColor, setWinColor] = useState<string | null>(null)

  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] })
    socketRef.current = socket
    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('state', (s: { phase: 'idle' | 'descending' | 'ascending'; score: number }) => {
      setPhase(s.phase)
      setScore(s.score)
    })
    socket.on('win', (ev: { prize: { color: string }; score: number }) => {
      setWinColor(ev.prize?.color || '#ccc')
      if (navigator.vibrate) navigator.vibrate([150, 80, 150])
      setTimeout(() => setWinColor(null), 2200)
    })
    return () => { socket.disconnect() }
  }, [])

  const sendMove = useCallback((dir: 'left' | 'right' | 'stop') => {
    socketRef.current?.emit('move', { dir })
  }, [])

  const sendGrab = useCallback(() => {
    if (phase !== 'idle') return
    socketRef.current?.emit('grab')
    if (navigator.vibrate) navigator.vibrate(60)
  }, [phase])

  const isBusy = phase !== 'idle'

  return (
    <div
      style={{
        position: 'fixed', inset: 0,
        background: '#f4f0eb',
        display: 'flex', flexDirection: 'column',
        fontFamily: 'sans-serif',
        userSelect: 'none',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div style={{
        height: 56, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 20px', background: '#fff', borderBottom: '1px solid #e8e4e0', flexShrink: 0,
      }}>
        <span style={{ fontWeight: 900, fontSize: 18, letterSpacing: 1, color: '#1a1a1a' }}>
          LUCKY<sup style={{ fontSize: 9 }}>®</sup> GRAB
        </span>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: '#888' }}>
            🏆 <strong style={{ color: '#1a1a1a' }}>{score}</strong>
          </span>
          <span style={{
            fontSize: 11, fontWeight: 600, letterSpacing: 0.5,
            color: connected ? '#4a9a30' : '#cc4040',
          }}>
            {connected ? '● EN LIGNE' : '● HORS LIGNE'}
          </span>
        </div>
      </div>

      {/* Win flash */}
      {winColor && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 50,
          background: 'rgba(255,255,255,0.92)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexDirection: 'column',
        }}>
          <div style={{
            width: 72, height: 72, borderRadius: '50%',
            background: winColor,
            boxShadow: `0 12px 32px ${winColor}88`,
            marginBottom: 20,
          }} />
          <div style={{ fontWeight: 900, fontSize: 32, color: '#1a1a1a', letterSpacing: 1 }}>
            GAGNÉ !
          </div>
        </div>
      )}

      {/* Status pill */}
      <div style={{ padding: '16px 0 0', display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
        <div style={{
          background: isBusy ? '#1a1a1a' : '#fff',
          color: isBusy ? '#fff' : '#888',
          border: '1px solid #e0dbd4',
          borderRadius: 20, padding: '5px 20px',
          fontSize: 12, fontWeight: 600, letterSpacing: 1,
        }}>
          {phase === 'idle' ? 'PRÊT' : phase === 'descending' ? '⬇  DESCENTE' : '⬆  REMONTÉE'}
        </div>
      </div>

      {/* Controls */}
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 32, padding: 24,
      }}>
        {/* Direction buttons */}
        <div style={{ display: 'flex', gap: 24 }}>
          <DirBtn label="◀" disabled={isBusy} onStart={() => sendMove('left')} onEnd={() => sendMove('stop')} />
          <DirBtn label="▶" disabled={isBusy} onStart={() => sendMove('right')} onEnd={() => sendMove('stop')} />
        </div>

        {/* Grab button */}
        <GrabBtn disabled={isBusy} onGrab={sendGrab} phase={phase} />
      </div>

      {/* Hint */}
      <div style={{
        textAlign: 'center', padding: '0 0 20px',
        fontSize: 11, color: '#bbb', letterSpacing: 0.5, flexShrink: 0,
      }}>
        MAINTIENS ◀ ▶ · APPUIE SUR GRAB POUR SAISIR
      </div>
    </div>
  )
}

// ---- Buttons ----

interface DirBtnProps {
  label: string
  disabled: boolean
  onStart: () => void
  onEnd: () => void
}

function DirBtn({ label, disabled, onStart, onEnd }: DirBtnProps) {
  const [pressed, setPressed] = useState(false)

  const handleStart = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    if (disabled) return
    setPressed(true)
    onStart()
  }
  const handleEnd = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    setPressed(false)
    onEnd()
  }

  return (
    <button
      style={{
        width: 100, height: 100, borderRadius: 20,
        background: pressed ? '#1a1a1a' : '#fff',
        border: `2px solid ${pressed ? '#1a1a1a' : '#e0dbd4'}`,
        color: pressed ? '#fff' : '#1a1a1a',
        fontSize: 32, fontWeight: 'bold',
        opacity: disabled ? 0.35 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        boxShadow: pressed ? '0 4px 20px rgba(0,0,0,0.2)' : '0 2px 8px rgba(0,0,0,0.08)',
        transition: 'all 0.08s',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onTouchStart={handleStart}
      onTouchEnd={handleEnd}
      onMouseDown={handleStart}
      onMouseUp={handleEnd}
      onMouseLeave={handleEnd}
    >
      {label}
    </button>
  )
}

interface GrabBtnProps {
  disabled: boolean
  onGrab: () => void
  phase: string
}

function GrabBtn({ disabled, onGrab, phase }: GrabBtnProps) {
  const [pressed, setPressed] = useState(false)

  const handleStart = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    if (disabled) return
    setPressed(true)
    onGrab()
    setTimeout(() => setPressed(false), 120)
  }

  const label = phase === 'idle' ? 'GRAB' : phase === 'descending' ? '⬇' : '⬆'

  return (
    <button
      style={{
        width: 160, height: 160, borderRadius: '50%',
        background: disabled ? '#f0ece6' : pressed ? '#1a1a1a' : '#1a1a1a',
        color: disabled ? '#bbb' : '#fff',
        fontSize: disabled ? 28 : 20,
        fontWeight: 900, letterSpacing: 2,
        border: `3px solid ${disabled ? '#e0dbd4' : '#1a1a1a'}`,
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        boxShadow: disabled ? 'none' : pressed
          ? '0 2px 8px rgba(0,0,0,0.3)'
          : '0 8px 24px rgba(0,0,0,0.18)',
        transition: 'all 0.08s',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onTouchStart={handleStart}
      onMouseDown={handleStart}
    >
      {label}
    </button>
  )
}
