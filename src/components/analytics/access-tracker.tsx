'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';

const VISITOR_STORAGE_KEY = 'ca_visitor_hint_v1';

// Evita disparos duplicados do React StrictMode em dev para o mesmo pathname em sequencia imediata
let lastTrackedPath: string | null = null;
let lastTrackedAt = 0;

function getOrCreateVisitorHint(): string | undefined {
  try {
    const existing = window.sessionStorage.getItem(VISITOR_STORAGE_KEY);
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 24)
        : Math.random().toString(36).slice(2, 18);
    window.sessionStorage.setItem(VISITOR_STORAGE_KEY, generated);
    return generated;
  } catch {
    return undefined;
  }
}

export function AccessTracker() {
  const pathname = usePathname();

  React.useEffect(() => {
    if (!pathname || pathname.startsWith('/api')) return;

    const now = Date.now();
    if (lastTrackedPath === pathname && now - lastTrackedAt < 1500) {
      return;
    }
    lastTrackedPath = pathname;
    lastTrackedAt = now;

    const payload = JSON.stringify({
      path: pathname,
      visitorHint: getOrCreateVisitorHint(),
    });

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'application/json' });
        const queued = navigator.sendBeacon('/api/analytics/pageview', blob);
        if (queued) return;
      }

      void fetch('/api/analytics/pageview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
        credentials: 'same-origin',
      }).catch(() => {
        // Telemetria 100% silenciosa
      });
    } catch {
      // Silencioso
    }
  }, [pathname]);

  return null;
}
