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
  const [winPrize, setWinPrize] = useState<{ emoji: string } | null>(null)

  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] })
    socketRef.current = socket

    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('state', (s: { phase: 'idle' | 'descending' | 'ascending'; score: number }) => {
      setPhase(s.phase)
      setScore(s.score)
    })
    socket.on('win', (ev: { prize: { emoji: string }; score: number }) => {
      setWinPrize(ev.prize)
      if (navigator.vibrate) navigator.vibrate([200, 100, 200])
      setTimeout(() => setWinPrize(null), 2000)
    })

    return () => { socket.disconnect() }
  }, [])

  const sendMove = useCallback((dir: 'left' | 'right' | 'stop') => {
    socketRef.current?.emit('move', { dir })
  }, [])

  const sendGrab = useCallback(() => {
    socketRef.current?.emit('grab')
    if (navigator.vibrate) navigator.vibrate(80)
  }, [])

  // Touch & mouse helpers
  const startLeft = () => sendMove('left')
  const startRight = () => sendMove('right')
  const stopMove = () => sendMove('stop')

  const isBusy = phase !== 'idle'

  return (
    <div
      className="fixed inset-0 select-none overflow-hidden"
      style={{ background: 'linear-gradient(135deg, #0d0d1f 0%, #1a0a2e 100%)' }}
    >
      {/* Header */}
      <div className="absolute top-0 left-0 right-0 flex items-center justify-between px-5 py-3 z-10"
           style={{ background: 'rgba(0,0,0,0.5)' }}>
        <span style={{ color: '#a29bfe', fontFamily: 'monospace', fontWeight: 'bold', fontSize: 18 }}>
          🕹️ MANETTE
        </span>
        <span style={{ color: connected ? '#00cec9' : '#ff6b6b', fontFamily: 'monospace', fontSize: 13 }}>
          {connected ? '● CONNECTÉ' : '● DÉCONNECTÉ'}
        </span>
        <span style={{ color: '#fdcb6e', fontFamily: 'monospace', fontSize: 15 }}>
          🏆 {score}
        </span>
      </div>

      {/* Win flash */}
      {winPrize && (
        <div
          className="absolute inset-0 flex items-center justify-center z-50 pointer-events-none"
          style={{ background: 'rgba(108,92,231,0.85)' }}
        >
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 80 }}>{winPrize.emoji}</div>
            <div style={{ color: '#fdcb6e', fontFamily: 'monospace', fontWeight: 900, fontSize: 36 }}>
              GAGNÉ !
            </div>
          </div>
        </div>
      )}

      {/* Phase indicator */}
      <div
        className="absolute left-0 right-0 flex justify-center"
        style={{ top: 70 }}
      >
        <span style={{
          color: isBusy ? '#ff9f43' : '#55efc4',
          fontFamily: 'monospace',
          fontSize: 14,
          letterSpacing: 2,
          background: 'rgba(0,0,0,0.5)',
          padding: '4px 16px',
          borderRadius: 20,
        }}>
          {phase === 'idle' ? '— EN ATTENTE —' : phase === 'descending' ? '⬇ DESCENTE' : '⬆ REMONTÉE'}
        </span>
      </div>

      {/* Controls layout */}
      <div
        className="absolute inset-0 flex flex-col items-center justify-center gap-6"
        style={{ paddingTop: 100, paddingBottom: 30 }}
      >
        {/* Direction row */}
        <div className="flex gap-8 items-center">
          <CtrlBtn
            label="◀"
            color="#6c5ce7"
            activeColor="#a29bfe"
            disabled={isBusy}
            onStart={startLeft}
            onEnd={stopMove}
          />
          <CtrlBtn
            label="▶"
            color="#6c5ce7"
            activeColor="#a29bfe"
            disabled={isBusy}
            onStart={startRight}
            onEnd={stopMove}
          />
        </div>

        {/* Grab button */}
        <GrabBtn
          disabled={isBusy}
          onGrab={sendGrab}
          phase={phase}
        />
      </div>

      {/* Bottom hint */}
      <div
        className="absolute bottom-4 left-0 right-0 text-center"
        style={{ color: 'rgba(162,155,254,0.4)', fontFamily: 'monospace', fontSize: 11 }}
      >
        MAINTIENS ◀ ▶ POUR DÉPLACER • APPUIE SUR GRAB POUR ATTRAPER
      </div>
    </div>
  )
}

// ---- Reusable button components ----

interface CtrlBtnProps {
  label: string
  color: string
  activeColor: string
  disabled: boolean
  onStart: () => void
  onEnd: () => void
}

function CtrlBtn({ label, color, activeColor, disabled, onStart, onEnd }: CtrlBtnProps) {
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
        width: 100,
        height: 100,
        borderRadius: 20,
        background: pressed ? activeColor : color,
        border: `3px solid ${pressed ? '#fff' : activeColor}`,
        color: pressed ? '#1a1a3e' : '#fff',
        fontSize: 36,
        fontWeight: 'bold',
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        userSelect: 'none',
        boxShadow: pressed ? `0 0 20px ${activeColor}` : `0 4px 15px rgba(0,0,0,0.5)`,
        transition: 'all 0.08s',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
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
    setTimeout(() => setPressed(false), 150)
  }

  const label = phase === 'descending' ? '⬇' : phase === 'ascending' ? '⬆' : '🎯 GRAB !'

  return (
    <button
      style={{
        width: 180,
        height: 180,
        borderRadius: '50%',
        background: disabled
          ? 'rgba(50,50,80,0.5)'
          : pressed
          ? '#fd79a8'
          : 'linear-gradient(135deg, #e84393, #c0392b)',
        border: `4px solid ${disabled ? '#555' : pressed ? '#fff' : '#fd79a8'}`,
        color: '#fff',
        fontSize: disabled ? 32 : 22,
        fontWeight: 'bold',
        fontFamily: 'monospace',
        opacity: disabled ? 0.6 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        userSelect: 'none',
        letterSpacing: 1,
        boxShadow: disabled
          ? 'none'
          : pressed
          ? '0 0 40px rgba(253,121,168,0.8)'
          : '0 0 20px rgba(232,67,147,0.5), 0 8px 25px rgba(0,0,0,0.5)',
        transition: 'all 0.1s',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onTouchStart={handleStart}
      onMouseDown={handleStart}
    >
      {label}
    </button>
  )
}
