import Link from 'next/link';
import { BarChart3, CheckCircle2, Layers, LogIn, Target, UserPlus } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const FEATURES = [
  {
    icon: CheckCircle2,
    title: 'Correção automática por banca',
    description:
      'Informe suas respostas e o gabarito oficial para ver acertos, erros, questões em branco, anuladas e sua pontuação final.',
  },
  {
    icon: Layers,
    title: 'Desempenho por matéria e assunto',
    description:
      'Descubra exatamente em quais matérias, assuntos e subassuntos você está perdendo mais pontos, sem contagem dupla.',
  },
  {
    icon: Target,
    title: 'Consulta de notas de corte',
    description:
      'Compare sua pontuação com notas de corte históricas verificadas por cargo, localidade de lotação e modalidade.',
  },
];

export default function HomePage() {
  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-white"
              aria-hidden="true"
            >
              <BarChart3 className="h-5 w-5" />
            </div>
            <p className="truncate text-sm font-semibold text-[var(--text-primary)] sm:text-base">
              Concurso Analytics
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/login"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)] sm:text-sm"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Entrar
            </Link>
            <Link
              href="/register"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-3 text-xs font-medium whitespace-nowrap text-white transition-colors hover:bg-[var(--brand-primary-hover)] sm:text-sm"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Criar conta
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <section aria-labelledby="hero-heading" className="max-w-3xl">
          <h1
            id="hero-heading"
            className="text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl"
          >
            Analise suas provas e simulados de concursos públicos com clareza
          </h1>

          <p className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Registre suas provas realizadas, confira seu resultado automaticamente por matéria e
            assunto, acompanhe sua evolução ao longo do tempo e consulte notas de corte históricas.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              href="/register"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Criar conta gratuita
            </Link>
            <Link
              href="/login"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              Já tenho conta
            </Link>
          </div>
        </section>

        <section
          aria-labelledby="features-heading"
          className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          <h2 id="features-heading" className="sr-only">
            Recursos principais
          </h2>
          {FEATURES.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title}>
                <CardHeader>
                  <div className="flex items-center gap-2.5">
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-primary-soft)] text-[var(--brand-primary)]"
                      aria-hidden="true"
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <CardTitle className="text-base">{item.title}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                    {item.description}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </section>
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-6 text-xs text-[var(--text-secondary)] sm:px-6 lg:px-8">
          <p>Concurso Analytics — Análise de provas e simulados</p>
        </div>
      </footer>
    </div>
  );
}
