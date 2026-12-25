'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Loader2,
  LogOut,
  Moon,
  Plus,
  Shield,
  Sun,
  Target,
  User,
} from 'lucide-react';
import {
  AdminMaintenanceBanner,
  MaintenanceScreen,
} from '@/components/maintenance/maintenance-screen';
import { useTheme } from '@/components/theme/theme-provider';
import {
  NAVIGATION_DONE_EVENT,
  TopNavigationLoader,
} from '@/components/ui/top-navigation-loader';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import {
  createDefaultMaintenanceConfig,
  evaluateMaintenanceAccess,
  MAINTENANCE_SECTION_LIST,
  type MaintenanceSectionKey,
  type SystemMaintenanceConfig,
  type UserRole,
} from '@/modules/maintenance/types';

interface AppShellProps {
  userName: string;
  userEmail: string;
  userRole?: UserRole;
  maintenanceConfig?: SystemMaintenanceConfig;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  {
    href: '/provas',
    label: 'Minhas Provas',
    shortLabel: 'Provas',
    sectionKey: 'provas' as MaintenanceSectionKey,
    icon: ClipboardList,
  },
  {
    href: '/questoes',
    label: 'Questões',
    shortLabel: 'Questões',
    sectionKey: 'questoes' as MaintenanceSectionKey,
    icon: BookOpen,
  },
  {
    href: '/desempenho',
    label: 'Desempenho',
    shortLabel: 'Desempenho',
    sectionKey: 'desempenho' as MaintenanceSectionKey,
    icon: BarChart3,
  },
  {
    href: '/notas-de-corte',
    label: 'Notas de Corte',
    shortLabel: 'Cortes',
    sectionKey: 'notas_corte' as MaintenanceSectionKey,
    icon: Target,
  },
] as const;

function resolveSectionFromPathname(pathname: string): MaintenanceSectionKey | undefined {
  if (pathname === '/provas/nova' || pathname.startsWith('/imports')) return 'adicionar_prova';
  if (pathname === '/provas' || pathname.startsWith('/provas/') || pathname.startsWith('/exams')) {
    return 'provas';
  }
  if (pathname === '/questoes' || pathname.startsWith('/questoes/')) return 'questoes';
  if (
    pathname === '/desempenho' ||
    pathname.startsWith('/desempenho/') ||
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/history')
  ) {
    return 'desempenho';
  }
  if (
    pathname === '/notas-de-corte' ||
    pathname.startsWith('/notas-de-corte/') ||
    pathname.startsWith('/simulator')
  ) {
    return 'notas_corte';
  }
  return undefined;
}

const GLASS_SURFACE =
  'border border-slate-200/80 bg-white/75 shadow-[0_8px_30px_rgba(15,23,42,0.06)] backdrop-blur-md dark:border-white/10 dark:bg-slate-900/65 dark:shadow-[0_12px_36px_rgba(0,0,0,0.42)]';

function PrismLogoIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn('h-5 w-5', className)}>
      <path
        d="M12 3L21 19H3L12 3Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M12 3V19" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.65" />
      <path d="M7.5 11L16.5 19" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.45" />
    </svg>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CA';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export function AppShell({
  userName,
  userEmail,
  userRole = 'USER',
  maintenanceConfig,
  children,
}: AppShellProps) {
  const effectiveMaintenance = maintenanceConfig ?? createDefaultMaintenanceConfig();
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);
  const [pendingNavHref, setPendingNavHref] = React.useState<string | null>(null);
  const pendingTimerRef = React.useRef<number | null>(null);

  const startNavFeedback = React.useCallback(
    (href: string) => {
      if (pathname === href) return;
      setPendingNavHref(href);
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
      }
      pendingTimerRef.current = window.setTimeout(() => {
        setPendingNavHref(null);
      }, 8000);
    },
    [pathname],
  );

  React.useEffect(() => {
    function handleDone() {
      setPendingNavHref(null);
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
    }
    window.addEventListener(NAVIGATION_DONE_EVENT, handleDone);
    return () => {
      window.removeEventListener(NAVIGATION_DONE_EVENT, handleDone);
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
      }
    };
  }, []);

  const menuContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mobileMenuContainerRef = React.useRef<HTMLDivElement | null>(null);
  const navRef = React.useRef<HTMLElement | null>(null);
  const linkRefs = React.useRef<Record<string, HTMLAnchorElement | null>>({});
  const [indicator, setIndicator] = React.useState<{ left: number; width: number } | null>(null);

  const [prevPath, setPrevPath] = React.useState(pathname);
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    setUserMenuOpen(false);
    setPendingNavHref(null);
  }

  const activeNavHref = React.useMemo(() => {
    for (const item of NAV_ITEMS) {
      if (item.href === '/provas') {
        if (
          pathname === '/provas' ||
          (pathname.startsWith('/provas/') && pathname !== '/provas/nova')
        ) {
          return item.href;
        }
      } else if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
        return item.href;
      }
    }
    return null;
  }, [pathname]);

  const isAddActive = pathname === '/provas/nova';

  // Mede a pilula ativa para transicao fluida na capsula desktop/tablet
  const updateIndicator = React.useCallback(() => {
    if (!activeNavHref || !navRef.current) {
      setIndicator(null);
      return;
    }
    const activeEl = linkRefs.current[activeNavHref];
    if (!activeEl) {
      setIndicator(null);
      return;
    }
    setIndicator({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
    });
  }, [activeNavHref]);

  React.useLayoutEffect(() => {
    updateIndicator();
  }, [updateIndicator]);

  React.useEffect(() => {
    const navEl = navRef.current;
    if (!navEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => updateIndicator());
    ro.observe(navEl);
    window.addEventListener('resize', updateIndicator);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateIndicator);
    };
  }, [updateIndicator]);

  // Fecha dropdown ao clicar fora ou pressionar Escape
  React.useEffect(() => {
    if (!userMenuOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        menuContainerRef.current?.contains(target) ||
        mobileMenuContainerRef.current?.contains(target)
      ) {
        return;
      }
      setUserMenuOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setUserMenuOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen]);

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await authClient.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setIsLoggingOut(false);
    }
  }

  const initials = getInitials(userName);

  const currentSection = resolveSectionFromPathname(pathname);
  const maintenanceDecision = evaluateMaintenanceAccess(
    effectiveMaintenance,
    userRole,
    currentSection,
  );
  const currentSectionMeta = currentSection
    ? MAINTENANCE_SECTION_LIST.find((s) => s.key === currentSection)
    : undefined;

  const userDropdown = (
    <div
      role="menu"
      aria-label="Menu da conta"
      className={cn(
        'absolute top-full right-0 z-50 mt-2 w-60 rounded-2xl p-1.5',
        'border border-slate-200/90 bg-white/95 shadow-xl backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/95 dark:shadow-[0_18px_48px_rgba(0,0,0,0.55)]',
      )}
    >
      <div className="border-b border-[var(--border-subtle)] px-3 py-2.5">
        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{userName}</p>
        <p className="truncate text-[11px] text-[var(--text-secondary)]">{userEmail}</p>
      </div>
      <div className="pt-1">
        {userRole === 'ADMIN' ? (
          <Link
            href="/admin"
            role="menuitem"
            onClick={() => startNavFeedback('/admin')}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm font-medium text-[var(--brand-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] dark:text-sky-400"
          >
            {pendingNavHref === '/admin' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Shield className="h-4 w-4" aria-hidden="true" />
            )}
            Painel Admin
          </Link>
        ) : null}
        <Link
          href="/conta"
          role="menuitem"
          onClick={() => startNavFeedback('/conta')}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
        >
          {pendingNavHref === '/conta' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-primary)]" aria-hidden="true" />
          ) : (
            <User className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
          )}
          Minha Conta
        </Link>
        <button
          type="button"
          role="menuitem"
          onClick={handleLogout}
          disabled={isLoggingOut}
          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-sm text-[var(--status-incorrect-fg)] transition-colors hover:bg-[var(--bg-surface-subtle)] disabled:opacity-60"
        >
          {isLoggingOut ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="h-4 w-4" aria-hidden="true" />
          )}
          {isLoggingOut ? 'Saindo...' : 'Sair'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <TopNavigationLoader />
      {/* NAVBAR SUPERIOR FLUTUANTE — TABLET & DESKTOP (>= 768px) */}
      <header className="pointer-events-none fixed inset-x-0 top-3 z-50 hidden px-3 md:block lg:top-4 lg:px-6">
        <div className="pointer-events-auto mx-auto flex max-w-7xl items-center justify-between gap-2 lg:gap-4">
          {/* Esquerda: Logo compacta */}
          <Link
            href="/provas"
            prefetch={true}
            title="Concurso Analytics"
            className={cn(
              'flex h-11 shrink-0 items-center gap-2 rounded-full pr-3.5 pl-2 transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none lg:h-12 lg:gap-2.5 lg:pr-4 lg:pl-2.5',
              GLASS_SURFACE,
            )}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white shadow-[0_0_16px_-3px_var(--accent-prism-glow)] lg:h-8 lg:w-8">
              <PrismLogoIcon className="h-4 w-4" />
            </div>
            <span className="hidden text-xs font-semibold tracking-tight whitespace-nowrap text-[var(--text-primary)] lg:inline lg:text-sm">
              Concurso Analytics
            </span>
          </Link>

          {/* Centro: Capsula em vidro fosco + CTA separado "+ Adicionar Prova" */}
          <div className="flex items-center gap-2 lg:gap-3">
            <nav
              ref={navRef}
              aria-label="Navegação principal"
              className={cn(
                'relative inline-flex h-11 items-center gap-0.5 rounded-full p-1 lg:h-12',
                GLASS_SURFACE,
              )}
            >
              {/* Pilula interna animada */}
              {indicator ? (
                <span
                  aria-hidden="true"
                  style={{
                    transform: `translate3d(${indicator.left}px, 0, 0)`,
                    width: `${indicator.width}px`,
                  }}
                  className={cn(
                    'pointer-events-none absolute top-1 bottom-1 left-0 rounded-full',
                    'bg-slate-900/8 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.06)] dark:bg-white/14 dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14),0_2px_10px_rgba(0,0,0,0.28)]',
                    'transition-[transform,width] duration-250 ease-out motion-reduce:transition-none',
                  )}
                />
              ) : null}

              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNavHref === item.href;
                const isPending = pendingNavHref === item.href && !active;
                const inMaint = effectiveMaintenance.sections[item.sectionKey]?.enabled;
                return (
                  <Link
                    key={item.href}
                    ref={(el) => {
                      linkRefs.current[item.href] = el;
                    }}
                    href={item.href}
                    prefetch={true}
                    onClick={() => startNavFeedback(item.href)}
                    title={inMaint ? `${item.label} — Em manutenção` : item.label}
                    aria-current={active ? 'page' : undefined}
                    aria-busy={isPending || undefined}
                    className={cn(
                      'relative z-10 inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none motion-reduce:transition-none lg:h-10 lg:gap-2 lg:px-4 lg:text-sm',
                      active
                        ? 'text-slate-950 dark:text-white'
                        : isPending
                          ? 'bg-slate-900/5 text-[var(--brand-primary)] dark:bg-white/10 dark:text-sky-400'
                          : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white',
                    )}
                  >
                    {isPending ? (
                      <Loader2
                        className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--brand-primary)] dark:text-sky-400 lg:h-4 lg:w-4"
                        aria-hidden="true"
                      />
                    ) : (
                      <Icon
                        className={cn(
                          'h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4',
                          active ? 'text-[var(--brand-primary)] dark:text-sky-400' : 'opacity-80',
                        )}
                        aria-hidden="true"
                      />
                    )}
                    <span>{item.label}</span>
                    {inMaint ? (
                      <span
                        aria-label="Em manutenção"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                      />
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            <Link
              href="/provas/nova"
              prefetch={true}
              onClick={() => startNavFeedback('/provas/nova')}
              aria-current={isAddActive ? 'page' : undefined}
              aria-busy={pendingNavHref === '/provas/nova' || undefined}
              className={cn(
                'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand-primary)] px-3 text-xs font-semibold whitespace-nowrap text-white shadow-[0_6px_22px_-4px_var(--accent-prism-glow)] transition-all hover:bg-[var(--brand-primary-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none motion-reduce:transition-none lg:h-12 lg:gap-2 lg:px-4 lg:text-sm',
                isAddActive && 'ring-2 ring-blue-400/60 ring-offset-2 ring-offset-transparent',
                pendingNavHref === '/provas/nova' && 'opacity-90',
              )}
            >
              {pendingNavHref === '/provas/nova' ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin lg:h-4 lg:w-4" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0 lg:h-4 lg:w-4" aria-hidden="true" />
              )}
              <span>Adicionar Prova</span>
            </Link>
          </div>

          {/* Direita: Alternador de tema + Avatar */}
          <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'
              }
              title={theme === 'dark' ? 'Modo Claro' : 'Modo Escuro'}
              className={cn(
                'inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-primary)] transition-colors hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:hover:bg-slate-800/80 lg:h-12 lg:w-12',
                GLASS_SURFACE,
              )}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              )}
            </button>

            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((p) => !p)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                aria-label="Abrir menu do usuário"
                title={userName}
                className={cn(
                  'inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-white/90 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:hover:bg-slate-800/80 lg:h-12 lg:w-12',
                  GLASS_SURFACE,
                )}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-[11px] font-semibold text-[var(--brand-primary)] lg:h-8 lg:w-8 lg:text-xs">
                  {initials}
                </span>
              </button>

              {userMenuOpen ? userDropdown : null}
            </div>
          </div>
        </div>
      </header>

      {/* HEADER MOBILE (< 768px) */}
      <header className="pointer-events-none fixed inset-x-0 top-3 z-50 px-3 md:hidden">
        <div
          className={cn(
            'pointer-events-auto flex h-12 items-center justify-between gap-2 rounded-full pr-2 pl-2',
            GLASS_SURFACE,
          )}
        >
          <Link
            href="/provas"
            className="flex min-w-0 items-center gap-2 rounded-full focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white">
              <PrismLogoIcon className="h-4 w-4" />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              Concurso Analytics
            </span>
          </Link>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              )}
            </button>

            <div ref={mobileMenuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((p) => !p)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                aria-label="Abrir menu do usuário"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-xs font-semibold text-[var(--brand-primary)]"
              >
                {initials}
              </button>

              {userMenuOpen ? userDropdown : null}
            </div>
          </div>
        </div>
      </header>

      {/* DOCK INFERIOR FLUTUANTE MOBILE (< 768px) */}
      <nav
        aria-label="Navegação principal móvel"
        className="pointer-events-none fixed inset-x-0 bottom-3 z-50 px-3 md:hidden"
      >
        <div
          className={cn(
            'pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-center gap-0.5 rounded-full p-1.5',
            GLASS_SURFACE,
          )}
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNavHref === item.href;
            const isPending = pendingNavHref === item.href && !active;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                onClick={() => startNavFeedback(item.href)}
                aria-current={active ? 'page' : undefined}
                aria-busy={isPending || undefined}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[10px] font-medium whitespace-nowrap transition-colors motion-reduce:transition-none',
                  active
                    ? 'bg-slate-900/10 text-slate-950 dark:bg-white/14 dark:text-white'
                    : isPending
                      ? 'bg-slate-900/5 text-[var(--brand-primary)] dark:bg-white/10 dark:text-sky-400'
                      : 'text-slate-600 dark:text-slate-300',
                )}
              >
                {isPending ? (
                  <Loader2
                    className="h-4 w-4 shrink-0 animate-spin text-[var(--brand-primary)] dark:text-sky-400"
                    aria-hidden="true"
                  />
                ) : (
                  <Icon
                    className={cn(
                      'h-4 w-4 shrink-0',
                      active && 'text-[var(--brand-primary)] dark:text-sky-400',
                    )}
                    aria-hidden="true"
                  />
                )}
                <span>{item.shortLabel}</span>
              </Link>
            );
          })}

          <Link
            href="/provas/nova"
            prefetch={true}
            onClick={() => startNavFeedback('/provas/nova')}
            aria-current={isAddActive ? 'page' : undefined}
            aria-busy={pendingNavHref === '/provas/nova' || undefined}
            className="flex flex-col items-center justify-center gap-0.5 rounded-full bg-[var(--brand-primary)] px-1 py-1.5 text-[10px] font-semibold whitespace-nowrap text-white shadow-[0_4px_14px_-2px_var(--accent-prism-glow)]"
          >
            {pendingNavHref === '/provas/nova' ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>Adicionar</span>
          </Link>
        </div>
      </nav>

      {/* AREA DE CONTEUDO PRINCIPAL */}
      <main
        id="main-content"
        className="min-w-0 flex-1 px-4 pt-20 pb-24 sm:px-6 md:pt-22 md:pb-10 lg:px-8 lg:pt-24"
      >
        <div className="mx-auto max-w-7xl">
          {!maintenanceDecision.blocked && maintenanceDecision.adminBypassScope === 'GLOBAL' ? (
            <AdminMaintenanceBanner scope="GLOBAL" />
          ) : null}
          {!maintenanceDecision.blocked &&
          maintenanceDecision.adminBypassScope === 'SECTION' &&
          currentSectionMeta ? (
            <AdminMaintenanceBanner scope="SECTION" sectionLabel={currentSectionMeta.label} />
          ) : null}

          {maintenanceDecision.blocked ? (
            <MaintenanceScreen
              scope={maintenanceDecision.scope}
              sectionLabel={currentSectionMeta?.label}
              message={maintenanceDecision.message}
              allowSignOut={maintenanceDecision.scope === 'GLOBAL'}
            />
          ) : (
            children
          )}
        </div>
      </main>
    </div>
  );
}
