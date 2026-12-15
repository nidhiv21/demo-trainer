import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { Home } from './Home'
import { Toolbar } from './Toolbar'

const isToolbar = window.location.hash === '#toolbar'
document.body.className = isToolbar ? 'toolbar-body' : 'home-body'

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>{isToolbar ? <Toolbar /> : <Home />}</StrictMode>
)
