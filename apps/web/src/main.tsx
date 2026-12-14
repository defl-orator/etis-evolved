import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './styles/tokens.css';
import './styles/reborn.css';
import { App } from './App';
import { UnauthorizedError } from './api/client';
import { CrashErrorBoundary } from './components/CrashErrorBoundary';
import {
  initGlobalCrashListeners,
  initPresenceAndStats,
  tryRecoverFromChunkError,
} from './features/crashTelemetry';

// Безопасный fallback для Android WebView / приватного режима, где localStorage/sessionStorage === null
if (typeof window !== 'undefined') {
  const ensureStorage = (name: 'localStorage' | 'sessionStorage') => {
    try {
      const s = window[name];
      if (s && typeof s.getItem === 'function') {
        const probe = '__etis_probe__';
        s.setItem(probe, '1');
        s.removeItem(probe);
        return;
      }
    } catch {
      // fall through to in-memory Storage
    }
    const map = new Map<string, string>();
    const memStorage: Storage = {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k: string) => (map.has(k) ? (map.get(k) ?? null) : null),
      key: (i: number) => Array.from(map.keys())[i] ?? null,
      removeItem: (k: string) => {
        map.delete(k);
      },
      setItem: (k: string, v: string) => {
        map.set(String(k), String(v));
      },
    };
    try {
      Object.defineProperty(window, name, {
        configurable: true,
        enumerable: true,
        value: memStorage,
      });
    } catch {
      // ignore if non-configurable
    }
  };
  ensureStorage('localStorage');
  ensureStorage('sessionStorage');
}

initGlobalCrashListeners();
initPresenceAndStats();

// Автоматическое восстановление, если открытая вкладка пытается подгрузить устаревший JS-чанк после деплоя
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (tryRecoverFromChunkError()) {
      event.preventDefault();
    }
  });
}

// Запрет pinch-to-zoom и double-tap zoom на iOS Safari/PWA для нативного ощущения
if (typeof window !== 'undefined') {
  const blockGesture = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', blockGesture, { passive: false });
  document.addEventListener('gesturechange', blockGesture, { passive: false });
  document.addEventListener('gestureend', blockGesture, { passive: false });
  document.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );

  // Автоматическое применение обновлений PWA (особенно важно для iOS standalone-режима)
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      window.location.reload();
    });

    let lastSwCheckAt = 0;
    const SW_CHECK_THROTTLE_MS = 5 * 60 * 1000;
    const checkSwUpdate = (force = false) => {
      const now = Date.now();
      if (!force && now - lastSwCheckAt < SW_CHECK_THROTTLE_MS) return;
      lastSwCheckAt = now;
      navigator.serviceWorker
        .getRegistration('/')
        .then((reg) => {
          if (reg) return reg.update();
          return navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
          });
        })
        .catch(() => {});
    };

    window.addEventListener('load', () => checkSwUpdate(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkSwUpdate(false);
    });
    window.setInterval(() => checkSwUpdate(false), 10 * 60 * 1000);
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: (failureCount, error) => !(error instanceof UnauthorizedError) && failureCount < 1,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CrashErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </CrashErrorBoundary>
  </StrictMode>,
);
