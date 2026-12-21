'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, ChevronDown, Loader2, LogOut, Menu, Plus, User, X } from 'lucide-react';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

interface AppNavbarProps {
  userName: string;
  userEmail: string;
}

const NAV_ITEMS = [
  { href: '/provas', label: 'Minhas Provas' },
  { href: '/desempenho', label: 'Desempenho' },
  { href: '/notas-de-corte', label: 'Notas de Corte' },
] as const;

export function AppNavbar({ userName, userEmail }: AppNavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [dropdownOpen, setDropdownOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);
  const dropdownRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
        setMobileMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const [prevPathname, setPrevPathname] = React.useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setDropdownOpen(false);
    setMobileMenuOpen(false);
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

  function isActive(href: string): boolean {
    if (href === '/provas') {
      return (
        pathname === '/provas' || (pathname.startsWith('/provas/') && pathname !== '/provas/nova')
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const firstName = userName.trim().split(/\s+/)[0] || userName;

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Esquerda: Marca */}
        <Link
          href="/provas"
          className="flex shrink-0 items-center gap-2.5 rounded-[var(--radius-sm)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-white"
            aria-hidden="true"
          >
            <BarChart3 className="h-5 w-5" />
          </div>
          <span className="text-sm font-semibold tracking-tight whitespace-nowrap text-[var(--text-primary)] sm:text-base">
            Concurso Analytics
          </span>
        </Link>

        {/* Centro: Exatamente 3 itens principais */}
        <nav aria-label="Navegação principal" className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-[var(--radius-sm)] px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
                  active
                    ? 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Direita: CTA + Dropdown do usuario */}
        <div className="hidden items-center gap-2.5 lg:flex">
          <Link
            href="/provas/nova"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-3.5 text-sm font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Adicionar Prova
          </Link>

          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setDropdownOpen((prev) => !prev)}
              aria-expanded={dropdownOpen}
              aria-haspopup="menu"
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <span className="max-w-[120px] truncate">{firstName}</span>
              <ChevronDown
                className={cn(
                  'h-4 w-4 text-[var(--text-secondary)] transition-transform',
                  dropdownOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>

            {dropdownOpen ? (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-56 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-lg"
              >
                <div className="border-b border-[var(--border-subtle)] px-2.5 py-2">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {userName}
                  </p>
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">{userEmail}</p>
                </div>
                <Link
                  href="/conta"
                  role="menuitem"
                  className="mt-1 flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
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

        {/* Mobile / Tablet: Botao Adicionar + Menu */}
        <div className="flex items-center gap-2 lg:hidden">
          <Link
            href="/provas/nova"
            className="inline-flex h-9 items-center justify-center gap-1 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-2.5 text-xs font-medium whitespace-nowrap text-white hover:bg-[var(--brand-primary-hover)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Adicionar
          </Link>
          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Menu Mobile / Tablet */}
      {mobileMenuOpen ? (
        <nav
          aria-label="Navegação móvel"
          className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 lg:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'rounded-[var(--radius-sm)] px-3 py-2 text-sm font-medium',
                    active
                      ? 'bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]',
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>

          <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
            <p className="px-3 text-xs font-semibold text-[var(--text-primary)]">{userName}</p>
            <p className="px-3 text-[11px] text-[var(--text-secondary)]">{userEmail}</p>
            <div className="mt-2 flex flex-col gap-1">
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
                className="flex items-center gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm text-[var(--status-incorrect-fg)] hover:bg-[var(--bg-surface-subtle)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                {isLoggingOut ? 'Saindo...' : 'Sair'}
              </button>
            </div>
          </div>
        </nav>
      ) : null}
    </header>
  );
}
