import { createRoot } from 'react-dom/client'
import './style.css'
import './sentinel.css'
import App from './App'

document.title = 'SENTINEL · 公链节点升级与充提变更评估台'
createRoot(document.getElementById('root')!).render(<App />)
