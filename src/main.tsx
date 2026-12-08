import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

// No StrictMode on purpose: it mounts components twice in development,
// which would create the WebGL engine twice on the same canvas.
createRoot(document.getElementById('root')!).render(<App />)
