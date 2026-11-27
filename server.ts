import express from 'express'
import { createServer } from 'http'
import { Server, Socket } from 'socket.io'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, { cors: { origin: '*' } })

// ---- Types ----

interface Prize {
  id: number
  x: number    // 0-100 (% horizontal in glass)
  y: number    // 0-100 (% vertical in glass)
  emoji: string
  color: string
  grabbed: boolean
}

interface GameState {
  clawX: number
  clawY: number    // 0=top, 100=fully descended
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  prizes: Prize[]
  score: number
  players: number
  isMovingLeft: boolean
  isMovingRight: boolean
}

// ---- Initial prizes ----

const INITIAL_PRIZES: Prize[] = [
  { id: 1,  x: 12, y: 70, emoji: '🧸', color: '#ff6b6b', grabbed: false },
  { id: 2,  x: 25, y: 78, emoji: '🐻', color: '#ffd700', grabbed: false },
  { id: 3,  x: 40, y: 68, emoji: '🦊', color: '#ff9f43', grabbed: false },
  { id: 4,  x: 54, y: 76, emoji: '🐱', color: '#a29bfe', grabbed: false },
  { id: 5,  x: 68, y: 71, emoji: '🐸', color: '#00b894', grabbed: false },
  { id: 6,  x: 82, y: 80, emoji: '🦋', color: '#fd79a8', grabbed: false },
  { id: 7,  x: 20, y: 58, emoji: '⭐', color: '#fdcb6e', grabbed: false },
  { id: 8,  x: 48, y: 86, emoji: '🌸', color: '#e17055', grabbed: false },
  { id: 9,  x: 72, y: 62, emoji: '🎀', color: '#a29bfe', grabbed: false },
  { id: 10, x: 35, y: 90, emoji: '🐧', color: '#74b9ff', grabbed: false },
]

function freshPrizes(): Prize[] {
  return INITIAL_PRIZES.map(p => ({ ...p }))
}

// ---- Game state ----

let state: GameState = {
  clawX: 50,
  clawY: 0,
  phase: 'idle',
  grabbedPrizeId: null,
  prizes: freshPrizes(),
  score: 0,
  players: 0,
  isMovingLeft: false,
  isMovingRight: false,
}

const CLAW_SPEED = 0.4   // % per frame
const GRAB_SPEED = 0.7   // % per frame

function checkGrab() {
  const available = state.prizes.filter(p => !p.grabbed)
  const nearby = available.filter(p => Math.abs(p.x - state.clawX) < 14)
  if (nearby.length === 0) return
  if (Math.random() > 0.4) {
    const prize = nearby.sort((a, b) => Math.abs(a.x - state.clawX) - Math.abs(b.x - state.clawX))[0]
    prize.grabbed = true
    state.grabbedPrizeId = prize.id
  }
}

// ---- Game loop ~60fps ----

setInterval(() => {
  let changed = false

  if (state.phase === 'idle') {
    if (state.isMovingLeft) {
      state.clawX = Math.max(3, state.clawX - CLAW_SPEED)
      changed = true
    } else if (state.isMovingRight) {
      state.clawX = Math.min(97, state.clawX + CLAW_SPEED)
      changed = true
    }
  }

  if (state.phase === 'descending') {
    state.clawY = Math.min(100, state.clawY + GRAB_SPEED)
    changed = true
    if (state.clawY >= 100) {
      checkGrab()
      state.phase = 'ascending'
    }
  }

  if (state.phase === 'ascending') {
    state.clawY = Math.max(0, state.clawY - GRAB_SPEED)
    changed = true
    if (state.clawY <= 0) {
      if (state.grabbedPrizeId !== null) {
        const prize = state.prizes.find(p => p.id === state.grabbedPrizeId)
        state.score++
        io.emit('win', { prize, score: state.score })
        state.prizes = state.prizes.filter(p => p.id !== state.grabbedPrizeId)
        state.grabbedPrizeId = null
        if (state.prizes.length === 0) {
          setTimeout(() => {
            state.prizes = freshPrizes()
            io.emit('reset')
            io.emit('state', state)
          }, 3000)
        }
      }
      state.phase = 'idle'
    }
  }

  if (changed) io.emit('state', state)
}, 16)

// ---- Socket events ----

io.on('connection', (socket: Socket) => {
  state.players++
  socket.emit('state', state)
  io.emit('players', state.players)

  socket.on('move', ({ dir }: { dir: 'left' | 'right' | 'stop' }) => {
    if (state.phase !== 'idle') return
    state.isMovingLeft = dir === 'left'
    state.isMovingRight = dir === 'right'
  })

  socket.on('grab', () => {
    if (state.phase === 'idle') {
      state.isMovingLeft = false
      state.isMovingRight = false
      state.phase = 'descending'
      io.emit('state', state)
    }
  })

  socket.on('disconnect', () => {
    state.players = Math.max(0, state.players - 1)
    io.emit('players', state.players)
  })
})

// ---- Static files in production ----

app.use(express.static(path.join(__dirname, 'dist')))
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'))
})

const PORT = Number(process.env.PORT) || 3001
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 Claw machine server running on http://localhost:${PORT}`)
})
