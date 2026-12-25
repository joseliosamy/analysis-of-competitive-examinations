'use client';

import * as React from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

export const NAVIGATION_START_EVENT = 'app:navigation-start';
export const NAVIGATION_DONE_EVENT = 'app:navigation-done';

export function emitNavigationStart(href?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT, { detail: { href } }));
}

function TopNavigationLoaderInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() ?? '';
  const routeKey = `${pathname}?${searchKey}`;

  const [visible, setVisible] = React.useState(false);
  const [progress, setProgress] = React.useState(0);

  const activeRef = React.useRef(false);
  const trickleTimerRef = React.useRef<number | null>(null);
  const finishTimerRef = React.useRef<number | null>(null);
  const safetyTimerRef = React.useRef<number | null>(null);
  const lastRouteKeyRef = React.useRef(routeKey);

  const clearTimers = React.useCallback(() => {
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const completeNavigation = React.useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimers();
    setProgress(100);
    window.dispatchEvent(new CustomEvent(NAVIGATION_DONE_EVENT));
    finishTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 220);
  }, [clearTimers]);

  const startNavigation = React.useCallback(() => {
    clearTimers();
    activeRef.current = true;
    setVisible(true);
    setProgress(18);

    trickleTimerRef.current = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 90) return prev;
        const step = prev < 50 ? 12 : prev < 75 ? 6 : 2;
        return Math.min(90, prev + step);
      });
    }, 180);

    // Fallback de seguranca para nunca ficar presa em navegacoes canceladas
    safetyTimerRef.current = window.setTimeout(() => {
      completeNavigation();
    }, 10000);
  }, [clearTimers, completeNavigation]);

  // Encerra barra assim que pathname ou searchParams mudam
  React.useEffect(() => {
    if (lastRouteKeyRef.current !== routeKey) {
      lastRouteKeyRef.current = routeKey;
      completeNavigation();
    }
  }, [routeKey, completeNavigation]);

  // Intercepta cliques em links internos e eventos customizados de navegacao
  React.useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      const rawHref = anchor.getAttribute('href');
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
        return;
      }

      let dest: URL;
      try {
        dest = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (dest.origin !== window.location.origin) return;
      if (dest.pathname.startsWith('/api/')) return;

      const currentUrl = new URL(window.location.href);
      if (dest.pathname === currentUrl.pathname && dest.search === currentUrl.search) {
        return;
      }

      startNavigation();
    }

    function handleCustomStart() {
      startNavigation();
    }

    function handlePopState() {
      startNavigation();
    }

    document.addEventListener('click', handleDocumentClick, true);
    window.addEventListener(NAVIGATION_START_EVENT, handleCustomStart);
    window.addEventListener('popstate', handlePopState);

    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
      window.removeEventListener(NAVIGATION_START_EVENT, handleCustomStart);
      window.removeEventListener('popstate', handlePopState);
      clearTimers();
    };
  }, [startNavigation, clearTimers]);

  if (!visible) return null;

  return (
    <div
      role="progressbar"
      aria-label="Carregando página"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px] overflow-hidden bg-transparent"
    >
      <div
        className="h-full bg-gradient-to-r from-[var(--brand-primary)] via-sky-400 to-indigo-500 shadow-[0_0_10px_var(--brand-primary)] transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none"
        style={{
          width: `${progress}%`,
          opacity: progress >= 100 ? 0 : 1,
        }}
      />
    </div>
  );
}

export function TopNavigationLoader() {
  return (
    <React.Suspense fallback={null}>
      <TopNavigationLoaderInner />
    </React.Suspense>
  );
}
