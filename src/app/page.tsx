import {
  BarChart3,
  CheckCircle2,
  Database,
  FileJson,
  GitBranch,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getEnvDiagnostics } from '@/server/env';

const CAPABILITIES = [
  {
    icon: FileJson,
    title: 'Importação JSON Validada',
    description:
      'Receba análises geradas externamente (ChatGPT ou Gemini), valide sintaxe e schema no backend e confirme após prévia estruturada.',
  },
  {
    icon: Layers,
    title: 'Taxonomia de Profundidade Ilimitada',
    description:
      'Estruture matérias, assuntos, subassuntos e ramificações assimétricas com consolidação automática sem dupla contagem.',
  },
  {
    icon: BarChart3,
    title: 'Motor de Avaliação Configurável',
    description:
      'Calcule acertos, erros, questões em branco, anuladas, precisão e pontuação líquida conforme as regras de cada banca.',
  },
  {
    icon: ShieldCheck,
    title: 'Privacidade e Isolamento',
    description:
      'Arquitetura multi-tenant preparada para proteger o histórico individual com rotas internas bloqueadas contra indexação.',
  },
];

const ARCHITECTURE_PILLARS = [
  { label: 'Framework', value: 'Next.js App Router + TypeScript strict' },
  { label: 'Interface', value: 'Tailwind CSS + Design Tokens WCAG 2.2 AA' },
  { label: 'Banco de Dados', value: 'Neon PostgreSQL + Drizzle ORM' },
  { label: 'Qualidade', value: 'ESLint + Prettier + Vitest + Playwright' },
];

export default function HomePage() {
  const diagnostics = getEnvDiagnostics();

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-white"
              aria-hidden="true"
            >
              <BarChart3 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm leading-tight font-semibold text-[var(--text-primary)]">
                Análise de Concursos
              </p>
              <p className="hidden text-xs text-[var(--text-secondary)] sm:block">
                Diagnóstico de Desempenho
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Badge variant="info" className="whitespace-nowrap">
              <GitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Marco 3 — Fundação
            </Badge>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <section aria-labelledby="hero-heading" className="max-w-3xl">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Badge variant="correct">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Ambiente local ativo
            </Badge>
            <Badge variant={diagnostics.databaseConfigured ? 'correct' : 'pending'}>
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              {diagnostics.databaseConfigured
                ? 'Neon PostgreSQL configurado'
                : 'Neon PostgreSQL aguardando credenciais'}
            </Badge>
          </div>

          <h1
            id="hero-heading"
            className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl lg:text-4xl"
          >
            Diagnóstico analítico para provas e simulados de concursos públicos
          </h1>

          <p className="mt-4 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Transforme resultados de provas e simulados em inteligência estruturada por matéria,
            assunto e subassunto de profundidade variável. Acompanhe aproveitamento geral, precisão
            nas respondidas, pontuação líquida por banca e evolução histórica.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <a
              href="/api/health"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Verificar status do sistema (/api/health)
            </a>
            <span className="font-mono-code rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              Próximo marco: Banco de Dados e Autenticação
            </span>
          </div>
        </section>

        <section
          aria-labelledby="capabilities-heading"
          className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:mt-14"
        >
          <h2 id="capabilities-heading" className="sr-only">
            Pilares funcionais planejados
          </h2>
          {CAPABILITIES.map((item) => {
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
                    <CardTitle>{item.title}</CardTitle>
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

        <section aria-labelledby="foundation-heading" className="mt-8">
          <Card>
            <CardHeader>
              <CardTitle id="foundation-heading">Fundação Técnica Configurada</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {ARCHITECTURE_PILLARS.map((pillar) => (
                  <div
                    key={pillar.label}
                    className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5"
                  >
                    <dt className="text-xs font-medium text-[var(--text-secondary)]">
                      {pillar.label}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[var(--text-primary)]">
                      {pillar.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </section>
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-[var(--text-secondary)] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>Plataforma de Análise de Provas e Simulados — Fundação Técnica (Marco 3)</p>
          <p className="tabular-nums">Ambiente: {diagnostics.nodeEnv}</p>
        </div>
      </footer>
    </div>
  );
}
