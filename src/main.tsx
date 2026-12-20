import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initSounds } from './sounds';
import './styles.css';

initSounds();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline app shell, so the app still opens on the island with no signal.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
