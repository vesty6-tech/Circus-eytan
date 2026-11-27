import React, { StrictMode, ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import GameScreen from './game/GameScreen.tsx'
import Controller from './game/Controller.tsx'
import './index.css'

const path = window.location.pathname
let Page: ComponentType

if (path === '/game') {
  Page = GameScreen
} else if (path === '/controller') {
  Page = Controller
} else {
  Page = App
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
