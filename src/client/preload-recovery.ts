import { refreshClientOnce } from './refresh-client';

// An open tab can request a lazy chunk from a deployment Pages has replaced.
window.addEventListener('vite:preloadError', (event) => {
  if (refreshClientOnce()) event.preventDefault();
});
