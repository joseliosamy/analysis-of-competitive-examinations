'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  ClipboardList,
  Loader2,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sun,
  Target,
  User,
  X,
} from 'lucide-react';
import { useTheme } from '@/components/theme/theme-provider';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

interface AppShellProps {
  userName: string;
  userEmail: string;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: '/provas', label: 'Minhas Provas', icon: ClipboardList },
  { href: '/desempenho', label: 'Desempenho', icon: BarChart3 },
  { href: '/notas-de-corte', label: 'Notas de Corte', icon: Target },
] as const;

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

export function AppShell({ userName, userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);

  const [prevPath, setPrevPath] = React.useState(pathname);
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    setMobileOpen(false);
    setUserMenuOpen(false);
  }

  function isActive(href: string): boolean {
    if (href === '/provas') {
      return (
        pathname === '/provas' || (pathname.startsWith('/provas/') && pathname !== '/provas/nova')
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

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

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      {/* SIDEBAR DESKTOP (240px <-> 72px) */}
      <aside
        aria-label="Barra lateral de navegação"
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] backdrop-blur-xl transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[72px]' : 'w-60',
        )}
      >
        {/* Topo: Logo + Botao colapsar */}
        <div
          className={cn(
            'flex h-16 items-center border-b border-[var(--border-subtle)] px-3',
            collapsed ? 'justify-center' : 'justify-between',
          )}
        >
          <Link
            href="/provas"
            className="flex min-w-0 items-center gap-2.5 rounded-[var(--radius-sm)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            title="Concurso Analytics"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white shadow-[0_0_20px_-4px_var(--accent-prism-glow)]">
              <PrismLogoIcon />
            </div>
            {!collapsed ? (
              <span className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Concurso Analytics
              </span>
            ) : null}
          </Link>

          {!collapsed ? (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Recolher barra lateral"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* CTA Principal + Adicionar Prova */}
        <div className="p-3">
          <Link
            href="/provas/nova"
            title="Adicionar Prova"
            className={cn(
              'inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--brand-primary)] font-medium text-white shadow-[0_4px_16px_-4px_var(--accent-prism-glow)] transition-all hover:bg-[var(--brand-primary-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
              collapsed ? 'px-0' : 'px-3.5 text-sm',
            )}
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed ? <span className="whitespace-nowrap">Adicionar Prova</span> : null}
          </Link>
        </div>

        {/* Navegacao Principal (exatamente 3 itens) */}
        <nav aria-label="Navegação principal" className="flex-1 space-y-1 px-3 py-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-[var(--radius-md)] py-2.5 text-sm font-medium transition-all focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                  collapsed ? 'justify-center px-0' : 'px-3',
                  active
                    ? 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)] shadow-[inset_0_0_0_1px_var(--prism-hero-border)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </Link>
            );
          })}
        </nav>

        {/* Rodape da Sidebar: Expandir (se colapsada) + Tema + Usuario */}
        <div className="space-y-2 border-t border-[var(--border-subtle)] p-3">
          {collapsed ? (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expandir barra lateral"
              title="Expandir barra lateral"
              className="flex h-9 w-full items-center justify-center rounded-[var(--radius-md)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
            title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
            className={cn(
              'flex h-9 w-full items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]',
              collapsed ? 'justify-center px-0' : 'px-3',
            )}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />
            )}
            {!collapsed ? <span>{theme === 'dark' ? 'Modo Claro' : 'Modo Escuro'}</span> : null}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((p) => !p)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              title={userName}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-[var(--radius-md)] p-1.5 text-left transition-colors hover:bg-[var(--bg-surface-subtle)]',
                collapsed && 'justify-center',
              )}
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-xs font-semibold text-[var(--brand-primary)]">
                {initials}
              </div>
              {!collapsed ? (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {userName}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">{userEmail}</p>
                </div>
              ) : null}
            </button>

            {userMenuOpen ? (
              <div
                role="menu"
                className="absolute bottom-full left-0 z-40 mb-2 w-52 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-1.5 shadow-xl"
              >
                <Link
                  href="/conta"
                  role="menuitem"
                  className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
                >
                  <User className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                  Minha Conta
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-sm text-[var(--status-incorrect-fg)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-60"
                >
                  {isLoggingOut ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                  )}
                  {isLoggingOut ? 'Saindo...' : 'Sair'}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </aside>

      {/* HEADER MOBILE / TABLET (< lg) */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] backdrop-blur-xl lg:hidden">
        <div className="flex h-14 items-center justify-between gap-2 px-4">
          <Link href="/provas" className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white">
              <PrismLogoIcon className="h-4 w-4" />
            </div>
            <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
              Concurso Analytics
            </span>
          </Link>

          <div className="flex items-center gap-1.5">
            <Link
              href="/provas/nova"
              className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-2.5 text-xs font-medium whitespace-nowrap text-white hover:bg-[var(--brand-primary-hover)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Adicionar
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? 'Alternar para tema claro' : 'Alternar para tema escuro'
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((p) => !p)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
            >
              {mobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileOpen ? (
          <nav
            aria-label="Navegação móvel"
            className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-4 py-3"
          >
            <div className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm font-medium',
                      active
                        ? 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}
            </div>

            <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
              <div className="mb-2 flex items-center gap-2.5 px-3">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--brand-primary-soft)] text-xs font-semibold text-[var(--brand-primary)]">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {userName}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">{userEmail}</p>
                </div>
              </div>
              <Link
                href="/conta"
                className="flex items-center gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
              >
                <User className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
                Minha Conta
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm text-[var(--status-incorrect-fg)] hover:bg-[var(--bg-surface-subtle)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                {isLoggingOut ? 'Saindo...' : 'Sair'}
              </button>
            </div>
          </nav>
        ) : null}
      </header>

      {/* AREA DE CONTEUDO PRINCIPAL */}
      <main id="main-content" className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-9">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
