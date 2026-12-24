import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  Ban,
  BookOpenCheck,
  CheckCircle2,
  CircleDashed,
  EyeOff,
  FileJson,
  GitBranch,
  Scale,
  Sparkles,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { AuthThemeToggle } from '@/components/auth/auth-theme-toggle';
import { PrismBackground } from '@/components/auth/prism-background';
import { getMaintenanceConfig } from '@/modules/maintenance/service';
import { DEFAULT_GLOBAL_MAINTENANCE_MESSAGE } from '@/modules/maintenance/types';
import { getServerAuthContext } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

const GLASS_CARD =
  'relative overflow-hidden rounded-2xl border border-white/60 bg-white/45 shadow-[0_10px_36px_-16px_rgba(15,23,42,0.12)] backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/50 dark:shadow-[0_18px_50px_-20px_rgba(0,0,0,0.65)]';

const GLASS_CAPSULE =
  'border border-white/55 bg-white/60 shadow-[0_8px_28px_rgba(15,23,42,0.06)] backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/60 dark:shadow-[0_12px_36px_rgba(0,0,0,0.42)]';

function PrismLogoMark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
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

const HERO_HIGHLIGHTS = [
  { icon: FileJson, title: 'Importação JSON v2.0', detail: 'Prova, gabarito e respostas em um envio' },
  { icon: Scale, title: 'Regras reais de banca', detail: 'Cebraspe (+1 / -1), pesos e anuladas' },
  { icon: GitBranch, title: 'Árvore de assuntos', detail: 'Profundidade ilimitada sem duplicidade' },
  { icon: BookOpenCheck, title: 'Modo resolução focado', detail: 'Enunciado integral e treino sem gabarito' },
] as const;

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Estruture sua prova',
    description:
      'Use o Prompt Mestre v2.0.1 para converter caderno de prova, gabarito oficial e folha de respostas em um único arquivo estruturado.',
  },
  {
    step: '02',
    title: 'Importe em segundos',
    description:
      'Envie o arquivo .txt ou .json na plataforma. Validamos a integridade, organizamos matérias e subassuntos e aplicamos a regra da banca.',
  },
  {
    step: '03',
    title: 'Corrija exatamente onde erra',
    description:
      'Visualize gargalos por subassunto, revise questões no modo focado sem distrações e compare sua nota com cortes históricos.',
  },
] as const;

const SUBJECT_PREVIEW_ROWS = [
  { name: 'Direito Previdenciário', ok: 52, err: 6, blank: 12, pct: '74,3%', okW: 74, errW: 9 },
  { name: 'Língua Portuguesa', ok: 12, err: 2, blank: 1, pct: '80,0%', okW: 80, errW: 13 },
  { name: 'Direito Administrativo', ok: 3, err: 4, blank: 6, pct: '23,1%', okW: 23, errW: 31 },
] as const;

export default async function HomePage() {
  const [authContext, maintenance] = await Promise.all([
    getServerAuthContext(),
    getMaintenanceConfig(),
  ]);
  if (authContext) {
    redirect('/provas');
  }
  const isAuthenticated = false;

  if (maintenance.globalMaintenance) {
    return (
      <div className="relative isolate flex min-h-dvh flex-col items-center justify-center px-4 text-[var(--text-primary)]">
        <PrismBackground />
        <div className="fixed top-4 right-4 z-20">
          <AuthThemeToggle rounded="full" />
        </div>
        <div className="relative z-10 w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-8 text-center shadow-lg">
          <p className="text-xs font-semibold tracking-wider text-amber-600 uppercase dark:text-amber-400">
            Manutenção programada
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Concurso Analytics em Manutenção
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
            {maintenance.globalMessage || DEFAULT_GLOBAL_MAINTENANCE_MESSAGE}
          </p>
          <div className="mt-6">
            <Link
              href="/login"
              className="text-xs font-medium text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
            >
              Acesso administrativo
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative isolate flex min-h-dvh flex-col text-[var(--text-primary)]">
      <PrismBackground />

      {/* NAVBAR FLUTUANTE EM CAPSULA (MESMO PADRAO DA AREA LOGADA) */}
      <header className="pointer-events-none fixed inset-x-0 top-3 z-50 px-3 sm:px-5 lg:top-4 lg:px-6">
        <div className="pointer-events-auto mx-auto flex max-w-7xl items-center justify-between gap-2 lg:gap-4">
          {/* Esquerda: Logo + Nome (sem barra inteira) */}
          <Link
            href="/"
            className="flex h-11 shrink-0 items-center gap-2.5 rounded-full pr-2 pl-1 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white shadow-[0_6px_18px_-4px_var(--accent-prism-glow)]">
              <PrismLogoMark />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight whitespace-nowrap text-slate-950 dark:text-white">
              Concurso Analytics
            </span>
          </Link>

          {/* Centro: Capsula glassmorphism + CTA azul separado */}
          <div className="hidden items-center gap-2 md:flex lg:gap-3">
            <nav
              aria-label="Navegação da página inicial"
              className={`inline-flex h-11 items-center gap-0.5 rounded-full p-1 lg:h-12 ${GLASS_CAPSULE}`}
            >
              {[
                { href: '#recursos', label: 'Recursos' },
                { href: '#como-funciona', label: 'Como funciona' },
                { href: '#analise', label: 'Análise' },
              ].map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="inline-flex h-9 items-center rounded-full px-3.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-900/8 hover:text-slate-950 lg:h-10 lg:px-4 lg:text-sm dark:text-slate-200 dark:hover:bg-white/12 dark:hover:text-white"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <Link
              href={isAuthenticated ? '/provas' : '/register'}
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand-primary)] px-4 text-xs font-semibold whitespace-nowrap text-white shadow-[0_6px_22px_-4px_var(--accent-prism-glow)] transition-colors hover:bg-[var(--brand-primary-hover)] lg:h-12 lg:px-5 lg:text-sm"
            >
              <span>{isAuthenticated ? 'Acessar painel' : 'Criar conta'}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {/* Direita: Entrar (pilula translucida) + Alternador de tema circular */}
          <div className="flex shrink-0 items-center gap-2">
            {!isAuthenticated ? (
              <Link
                href="/login"
                className={`inline-flex h-10 items-center justify-center rounded-full px-4 text-xs font-semibold whitespace-nowrap text-slate-900 transition-colors hover:bg-white/85 lg:h-11 lg:text-sm dark:text-slate-100 dark:hover:bg-slate-800/80 ${GLASS_CAPSULE}`}
              >
                Entrar
              </Link>
            ) : (
              <Link
                href="/provas"
                className="inline-flex h-10 items-center gap-1 rounded-full bg-[var(--brand-primary)] px-3.5 text-xs font-semibold whitespace-nowrap text-white md:hidden"
              >
                Painel
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
            <AuthThemeToggle rounded="full" />
          </div>
        </div>
      </header>

      <main id="main-content" className="relative z-10 flex-1">
        {/* HERO FULL-BLEED IMERSIVO (SEM CAIXA BRANCA) */}
        <section
          aria-labelledby="hero-heading"
          className="relative flex min-h-[88vh] items-center overflow-hidden pt-24 pb-12 sm:pt-28 sm:pb-16 lg:pt-32"
        >
          {/* Imagem editorial de estudos integrada com mascara direcional (sem lavar com branco opaco) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 left-0 lg:left-[26%]"
            style={{
              WebkitMaskImage:
                'linear-gradient(to left, rgba(0,0,0,0.92) 28%, rgba(0,0,0,0.52) 60%, rgba(0,0,0,0) 96%)',
              maskImage:
                'linear-gradient(to left, rgba(0,0,0,0.92) 28%, rgba(0,0,0,0.52) 60%, rgba(0,0,0,0) 96%)',
            }}
          >
            <div
              className="relative h-full w-full"
              style={{
                WebkitMaskImage:
                  'linear-gradient(to bottom, rgba(0,0,0,0.96) 65%, rgba(0,0,0,0) 100%)',
                maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.96) 65%, rgba(0,0,0,0) 100%)',
              }}
            >
              <Image
                src="/images/hero-study-editorial.jpg"
                alt="Ambiente arquitetônico moderno de estudos com livros e luminária"
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 75vw"
                className="object-cover object-center opacity-30 sm:opacity-45 lg:opacity-80 dark:opacity-55 dark:sm:opacity-70 dark:lg:opacity-90"
              />
            </div>
          </div>

          <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col justify-between gap-12 px-4 sm:px-6 lg:gap-16 lg:px-8">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/55 bg-white/40 px-3.5 py-1.5 text-xs font-medium text-slate-800 backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-slate-100">
                <Sparkles
                  className="h-3.5 w-3.5 text-[var(--brand-primary)] dark:text-sky-400"
                  aria-hidden="true"
                />
                Plataforma de análise para concursos públicos
              </div>

              <h1
                id="hero-heading"
                className="mt-6 text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl lg:text-[58px] lg:leading-[1.06] dark:text-white"
              >
                Domine seus erros.
                <br />
                Acelere sua aprovação.
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-700 sm:text-lg dark:text-slate-200/90">
                Transforme provas e simulados em diagnósticos precisos por matéria, assunto e
                subassunto — com cálculo fiel à banca e modo de resolução focado.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href={isAuthenticated ? '/provas' : '/register'}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[var(--brand-primary)] px-6 text-sm font-semibold text-white shadow-[0_10px_28px_-6px_var(--accent-prism-glow)] transition-colors hover:bg-[var(--brand-primary-hover)]"
                >
                  {isAuthenticated ? 'Acessar painel' : 'Começar agora'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                {!isAuthenticated ? (
                  <Link
                    href="/login"
                    className="inline-flex h-12 items-center justify-center rounded-full border border-white/60 bg-white/45 px-6 text-sm font-semibold text-slate-900 backdrop-blur-md transition-colors hover:bg-white/70 dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/18"
                  >
                    Já tenho conta
                  </Link>
                ) : null}
              </div>
            </div>

            {/* Faixa editorial minimalista sem caixas/pilulas */}
            <div className="grid grid-cols-1 gap-6 border-t border-slate-900/10 pt-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-slate-900/10 dark:border-white/12 dark:lg:divide-white/12">
              {HERO_HIGHLIGHTS.map((item, index) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className={`flex items-start gap-3 ${index > 0 ? 'lg:pl-6' : ''} ${index < HERO_HIGHLIGHTS.length - 1 ? 'lg:pr-6' : ''}`}
                  >
                    <Icon
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)] dark:text-sky-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-950 dark:text-white">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* BENTO GRID DE RECURSOS & ANALISE */}
        <div className="mx-auto max-w-7xl space-y-20 px-4 py-12 sm:px-6 lg:space-y-24 lg:px-8 lg:py-16">
          <section id="recursos" aria-labelledby="recursos-heading" className="scroll-mt-24 space-y-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-wider text-[var(--brand-primary)] uppercase dark:text-sky-400">
                Diagnóstico de precisão
              </p>
              <h2
                id="recursos-heading"
                className="mt-1.5 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white"
              >
                Tudo o que você precisa para estudar com método
              </h2>
              <p className="mt-2 text-sm text-slate-700 sm:text-base dark:text-slate-300">
                Cada recurso foi desenhado para substituir planilhas manuais por leitura clara,
                matemática exata e foco no que realmente gera pontos.
              </p>
            </div>

            <div id="analise" className="scroll-mt-24 grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Card 1: Analise por Materia e Subassunto */}
              <div className={`${GLASS_CARD} flex flex-col justify-between p-6 lg:col-span-7`}>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/85 to-transparent dark:via-white/25"
                />
                <div>
                  <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                    Análise por Matéria e Subassunto
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    Expanda cada matéria em profundidade ilimitada e enxergue rapidamente onde estão
                    seus pontos fortes e seus gargalos — sem contagem duplicada.
                  </p>
                </div>

                {/* Mini-previa visual estilo TEC */}
                <div className="mt-6 space-y-2.5 rounded-xl border border-white/55 bg-white/45 p-4 backdrop-blur-md dark:border-white/10 dark:bg-white/[0.04]">
                  {SUBJECT_PREVIEW_ROWS.map((row) => (
                    <div
                      key={row.name}
                      className="flex flex-col gap-1.5 border-b border-slate-900/8 pb-2.5 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between dark:border-white/8"
                    >
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {row.name}
                      </span>
                      <div className="flex items-center justify-between gap-3 sm:justify-end">
                        <div className="flex items-center gap-2.5 text-[11px] font-semibold tabular-nums">
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            {row.ok}
                          </span>
                          <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                            <XCircle className="h-3 w-3" aria-hidden="true" />
                            {row.err}
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                            <CircleDashed className="h-3 w-3" aria-hidden="true" />
                            {row.blank}
                          </span>
                        </div>
                        <div className="hidden h-2 w-24 overflow-hidden rounded-full bg-slate-900/10 sm:flex dark:bg-white/10">
                          <div className="h-full bg-emerald-500" style={{ width: `${row.okW}%` }} />
                          <div className="h-full bg-rose-500" style={{ width: `${row.errW}%` }} />
                        </div>
                        <span className="w-11 text-right text-xs font-bold text-slate-950 tabular-nums dark:text-white">
                          {row.pct}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Card 2: Calculo Fiel a Banca */}
              <div className={`${GLASS_CARD} flex flex-col justify-between p-6 lg:col-span-5`}>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/85 to-transparent dark:via-white/25"
                />
                <div>
                  <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                    Cálculo Fiel à Banca
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    Suporte nativo a Cebraspe (+1 / -1), múltipla escolha com pesos e políticas de
                    questões anuladas configuráveis por prova.
                  </p>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/12 p-3.5 backdrop-blur-sm">
                    <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                      Acerto
                    </p>
                    <p className="mt-1 text-xl font-bold text-slate-950 tabular-nums dark:text-white">
                      +1,00
                    </p>
                  </div>
                  <div className="rounded-xl border border-rose-500/25 bg-rose-500/12 p-3.5 backdrop-blur-sm">
                    <p className="text-[11px] font-medium text-rose-800 dark:text-rose-300">
                      Erro (penalidade)
                    </p>
                    <p className="mt-1 text-xl font-bold text-slate-950 tabular-nums dark:text-white">
                      -1,00
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/55 bg-white/45 p-3.5 backdrop-blur-sm dark:border-white/10 dark:bg-white/[0.05]">
                    <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Em branco
                    </p>
                    <p className="mt-1 text-xl font-bold text-slate-950 tabular-nums dark:text-white">
                      0,00
                    </p>
                  </div>
                  <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/12 p-3.5 backdrop-blur-sm">
                    <p className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-800 dark:text-indigo-300">
                      <Ban className="h-3 w-3" aria-hidden="true" />
                      Anuladas
                    </p>
                    <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Fora do total ou ponto para todos
                    </p>
                  </div>
                </div>
              </div>

              {/* Card 3: Modo Resolucao Estilo Banco de Questoes */}
              <div className={`${GLASS_CARD} flex flex-col justify-between p-6 lg:col-span-5`}>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/85 to-transparent dark:via-white/25"
                />
                <div>
                  <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                    Modo Resolução Estilo Banco de Questões
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    Revise enunciados completos e textos de apoio com atalhos de teclado e modo
                    treino para ocultar o gabarito até confirmar.
                  </p>
                </div>

                <div className="mt-6 overflow-hidden rounded-xl border border-white/55 bg-white/50 backdrop-blur-md dark:border-white/10 dark:bg-white/[0.04]">
                  <div className="flex items-center justify-between border-b border-slate-900/8 bg-white/40 px-3.5 py-2 text-[11px] dark:border-white/10 dark:bg-white/[0.04]">
                    <span className="font-semibold text-blue-700 dark:text-sky-400">
                      #14 · CEBRASPE
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                      <EyeOff className="h-3 w-3" aria-hidden="true" />
                      Ocultar gabarito
                    </span>
                  </div>
                  <div className="px-3.5 py-3 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                    A seguridade social compreende um conjunto integrado de ações destinadas à
                    saúde, previdência e assistência social.
                  </div>
                  <div className="border-t border-slate-900/8 text-xs dark:border-white/10">
                    <div className="flex items-center gap-2.5 border-b border-slate-900/8 bg-emerald-500/15 px-3.5 py-2 dark:border-white/8">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                        C
                      </span>
                      <span className="font-medium text-slate-950 dark:text-white">Certo</span>
                      <span className="ml-auto text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                        Gabarito
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 px-3.5 py-2 text-slate-700 dark:text-slate-300">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-400/70 text-[10px] font-semibold dark:border-white/25">
                        E
                      </span>
                      <span>Errado</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 4: Comparacao com Notas de Corte & Evolucao */}
              <div className={`${GLASS_CARD} flex flex-col justify-between p-6 lg:col-span-7`}>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/85 to-transparent dark:via-white/25"
                />
                <div>
                  <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                    Comparação com Notas de Corte &amp; Evolução
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    Contextualize sua nota em relação a cortes históricos verificados por cargo e
                    localidade, e acompanhe sua evolução entre simulados ao longo dos meses.
                  </p>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/55 bg-white/45 p-4 backdrop-blur-md dark:border-white/10 dark:bg-white/[0.04]">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-950 dark:text-white">
                      <Target
                        className="h-4 w-4 text-[var(--brand-primary)] dark:text-sky-400"
                        aria-hidden="true"
                      />
                      Notas de corte históricas
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      Separação clara entre nota mínima eliminatória, vagas imediatas e último
                      convocado por GEX/localidade.
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/55 bg-white/45 p-4 backdrop-blur-md dark:border-white/10 dark:bg-white/[0.04]">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-950 dark:text-white">
                      <TrendingUp
                        className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                      Histórico comparável
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      Compare provas da mesma banca ou edital, acompanhe precisão nas respondidas e
                      identifique temas de erro recorrente.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* COMO FUNCIONA — 3 PASSOS LIMPOS */}
          <section id="como-funciona" aria-labelledby="how-heading" className="scroll-mt-24 space-y-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-wider text-[var(--brand-primary)] uppercase dark:text-sky-400">
                Fluxo simples e direto
              </p>
              <h2
                id="how-heading"
                className="mt-1.5 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white"
              >
                Como funciona em 3 passos
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {HOW_IT_WORKS.map((item) => (
                <div key={item.step} className={`${GLASS_CARD} p-6`}>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/85 to-transparent dark:via-white/25"
                  />
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[var(--brand-primary-soft)] text-xs font-bold text-[var(--brand-primary)] tabular-nums dark:text-sky-400">
                    {item.step}
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-slate-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      {/* RODAPE EM GLASSMORPHISM */}
      <footer className="relative z-10 mt-8 border-t border-white/50 bg-white/40 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/50">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white">
              <PrismLogoMark />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-950 dark:text-white">
                Concurso Analytics
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Diagnóstico de aprendizagem para provas e simulados
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700 dark:text-slate-300">
            <a href="#recursos" className="hover:text-slate-950 dark:hover:text-white">
              Recursos
            </a>
            <a href="#como-funciona" className="hover:text-slate-950 dark:hover:text-white">
              Como funciona
            </a>
            <Link href="/login" className="hover:text-slate-950 dark:hover:text-white">
              Entrar
            </Link>
            <Link
              href={isAuthenticated ? '/provas' : '/register'}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--brand-primary)] px-4 font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
            >
              {isAuthenticated ? 'Acessar painel' : 'Criar conta'}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
