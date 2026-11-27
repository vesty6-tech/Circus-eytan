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

type Slot = 1 | 2 | 3

interface Player {
  socketId: string
  slot: Slot
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  score: number
  isMovingLeft: boolean
  isMovingRight: boolean
}

interface Prize {
  id: number
  x: number
  y: number
  color: string
  grabbed: boolean
}

// ---- Constants ----

export const PLAYER_COLORS: Record<Slot, string> = {
  1: '#e74c3c',  // rouge
  2: '#3498db',  // bleu
  3: '#2ecc71',  // vert
}

const PLAYER_START_X: Record<Slot, number> = {
  1: 20,
  2: 50,
  3: 80,
}

const CLAW_SPEED = 0.4
const GRAB_SPEED = 0.7

// ---- Prize pool ----

const SILVER = '#c2c8d4'
const CREAM  = '#e8e2d8'
const YELLOW = '#e8d880'
const PINK   = '#f0b8cc'
const BLUE   = '#a8c8e8'
const GREEN  = '#b4dca8'

const INITIAL_PRIZES: Prize[] = [
  { id: 1,  x: 7,  y: 90, color: SILVER, grabbed: false },
  { id: 2,  x: 21, y: 90, color: CREAM,  grabbed: false },
  { id: 3,  x: 35, y: 90, color: SILVER, grabbed: false },
  { id: 4,  x: 49, y: 90, color: YELLOW, grabbed: false },
  { id: 5,  x: 63, y: 90, color: CREAM,  grabbed: false },
  { id: 6,  x: 77, y: 90, color: SILVER, grabbed: false },
  { id: 7,  x: 91, y: 90, color: PINK,   grabbed: false },
  { id: 8,  x: 14, y: 79, color: GREEN,  grabbed: false },
  { id: 9,  x: 28, y: 79, color: SILVER, grabbed: false },
  { id: 10, x: 42, y: 79, color: CREAM,  grabbed: false },
  { id: 11, x: 56, y: 79, color: BLUE,   grabbed: false },
  { id: 12, x: 70, y: 79, color: SILVER, grabbed: false },
  { id: 13, x: 84, y: 79, color: YELLOW, grabbed: false },
  { id: 14, x: 7,  y: 68, color: CREAM,  grabbed: false },
  { id: 15, x: 21, y: 68, color: PINK,   grabbed: false },
  { id: 16, x: 35, y: 68, color: SILVER, grabbed: false },
  { id: 17, x: 49, y: 68, color: GREEN,  grabbed: false },
  { id: 18, x: 63, y: 68, color: CREAM,  grabbed: false },
  { id: 19, x: 77, y: 68, color: BLUE,   grabbed: false },
  { id: 20, x: 14, y: 57, color: SILVER, grabbed: false },
  { id: 21, x: 28, y: 57, color: YELLOW, grabbed: false },
  { id: 22, x: 42, y: 57, color: PINK,   grabbed: false },
  { id: 23, x: 56, y: 57, color: SILVER, grabbed: false },
  { id: 24, x: 70, y: 57, color: GREEN,  grabbed: false },
]

function freshPrizes(): Prize[] {
  return INITIAL_PRIZES.map(p => ({ ...p }))
}

// ---- State ----

const players = new Map<string, Player>()
let prizes: Prize[] = freshPrizes()

function getFreeSlot(): Slot | null {
  const used = new Set([...players.values()].map(p => p.slot))
  for (const s of [1, 2, 3] as Slot[]) {
    if (!used.has(s)) return s
  }
  return null
}

function getState() {
  return {
    players: [...players.values()].map(p => ({
      slot: p.slot,
      clawX: p.clawX,
      clawY: p.clawY,
      phase: p.phase,
      grabbedPrizeId: p.grabbedPrizeId,
      score: p.score,
    })),
    prizes,
    playerCount: players.size,
  }
}

function checkGrab(player: Player) {
  const available = prizes.filter(p => !p.grabbed)
  const nearby = available.filter(p => Math.abs(p.x - player.clawX) < 14)
  if (nearby.length === 0) return
  if (Math.random() > 0.4) {
    const prize = nearby.sort(
      (a, b) => Math.abs(a.x - player.clawX) - Math.abs(b.x - player.clawX)
    )[0]
    prize.grabbed = true
    player.grabbedPrizeId = prize.id
  }
}

// ---- Game loop ~60fps ----

setInterval(() => {
  let changed = false

  for (const player of players.values()) {
    if (player.phase === 'idle') {
      if (player.isMovingLeft) {
        player.clawX = Math.max(3, player.clawX - CLAW_SPEED)
        changed = true
      } else if (player.isMovingRight) {
        player.clawX = Math.min(97, player.clawX + CLAW_SPEED)
        changed = true
      }
    }

    if (player.phase === 'descending') {
      player.clawY = Math.min(100, player.clawY + GRAB_SPEED)
      changed = true
      if (player.clawY >= 100) {
        checkGrab(player)
        player.phase = 'ascending'
      }
    }

    if (player.phase === 'ascending') {
      player.clawY = Math.max(0, player.clawY - GRAB_SPEED)
      changed = true
      if (player.clawY <= 0) {
        if (player.grabbedPrizeId !== null) {
          const prize = prizes.find(p => p.id === player.grabbedPrizeId)
          player.score++
          io.emit('win', { prize, score: player.score, slot: player.slot })
          prizes = prizes.filter(p => p.id !== player.grabbedPrizeId)
          player.grabbedPrizeId = null
          if (prizes.length === 0) {
            setTimeout(() => {
              prizes = freshPrizes()
              io.emit('reset')
              io.emit('state', getState())
            }, 3000)
          }
        }
        player.phase = 'idle'
      }
    }
  }

  if (changed) io.emit('state', getState())
}, 16)

// ---- Socket handling ----

io.on('connection', (socket: Socket) => {
  const isScreen = socket.handshake.query.type === 'screen'

  if (isScreen) {
    socket.emit('state', getState())
    return
  }

  // Controller connection
  const slot = getFreeSlot()
  if (!slot) {
    socket.emit('full')
    return
  }

  const player: Player = {
    socketId: socket.id,
    slot,
    clawX: PLAYER_START_X[slot],
    clawY: 0,
    phase: 'idle',
    grabbedPrizeId: null,
    score: 0,
    isMovingLeft: false,
    isMovingRight: false,
  }
  players.set(socket.id, player)

  socket.emit('assigned', { slot, color: PLAYER_COLORS[slot] })
  io.emit('state', getState())

  socket.on('move', ({ dir }: { dir: 'left' | 'right' | 'stop' }) => {
    const p = players.get(socket.id)
    if (!p || p.phase !== 'idle') return
    p.isMovingLeft = dir === 'left'
    p.isMovingRight = dir === 'right'
  })

  socket.on('grab', () => {
    const p = players.get(socket.id)
    if (!p || p.phase !== 'idle') return
    p.isMovingLeft = false
    p.isMovingRight = false
    p.phase = 'descending'
    io.emit('state', getState())
  })

  socket.on('disconnect', () => {
    players.delete(socket.id)
    io.emit('state', getState())
  })
})

// ---- Static files in production ----

app.use(express.static(path.join(__dirname, 'dist')))
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'))
})

const PORT = Number(process.env.PORT) || 3001
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 Claw machine server on http://localhost:${PORT}`)
  console.log(`   Grand écran  → http://localhost:3000/game`)
  console.log(`   Téléphone    → http://localhost:3000/controller`)
})
