import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

const APP_ROUTE = /^#(\/[A-Za-z0-9/_-]*)$/;

/** The route in a `{ type: 'reptender-open', url: '#/…' }` message from public/push-sw.js, or undefined. */
export function openRoute(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { type, url } = data as { type?: unknown; url?: unknown };
  if (type !== 'reptender-open' || typeof url !== 'string') return undefined;
  return APP_ROUTE.exec(url)?.[1];
}

/** A tapped notification while the app is open: the service worker asks for the reminder's screen. Renders nothing. */
export default function NotificationOpen() {
  const navigate = useNavigate();
  useEffect(() => {
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
    if (!sw) return;
    const onMessage = (event: MessageEvent) => {
      const route = openRoute(event.data);
      if (route) navigate(route);
    };
    sw.addEventListener('message', onMessage);
    sw.startMessages();
    return () => sw.removeEventListener('message', onMessage);
  }, [navigate]);
  return null;
}
