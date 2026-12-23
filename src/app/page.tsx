import Image from 'next/image';
import Link from 'next/link';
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
import { getServerAuthContext } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

function PrismLogoMark({ className = 'h-5 w-5' }: { className?: string }) {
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

const HERO_PILLS = [
  { icon: FileJson, label: 'Importação JSON v2.0' },
  { icon: Scale, label: 'Regras reais de banca (+1 / -1)' },
  { icon: GitBranch, label: 'Árvore de assuntos' },
  { icon: BookOpenCheck, label: 'Modo resolução focado' },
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
  const authContext = await getServerAuthContext();
  const isAuthenticated = Boolean(authContext);

  return (
    <div className="relative isolate flex min-h-dvh flex-col text-[var(--text-primary)]">
      <PrismBackground />

      {/* HEADER MINIMALISTA INTEGRADO AO TOPO */}
      <header className="relative z-20 border-b border-slate-200/70 bg-white/65 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/55">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2.5 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white shadow-[0_6px_18px_-4px_var(--accent-prism-glow)]">
              <PrismLogoMark />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight text-slate-950 sm:text-base dark:text-white">
              Concurso Analytics
            </span>
          </Link>

          <nav
            aria-label="Navegação da página inicial"
            className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex dark:text-slate-300"
          >
            <a
              href="#recursos"
              className="transition-colors hover:text-slate-950 dark:hover:text-white"
            >
              Recursos
            </a>
            <a
              href="#como-funciona"
              className="transition-colors hover:text-slate-950 dark:hover:text-white"
            >
              Como funciona
            </a>
            <a
              href="#analise"
              className="transition-colors hover:text-slate-950 dark:hover:text-white"
            >
              Análise
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <AuthThemeToggle />
            {isAuthenticated ? (
              <Link
                href="/provas"
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-[var(--brand-primary)] px-4 text-xs font-semibold whitespace-nowrap text-white shadow-[0_6px_20px_-4px_var(--accent-prism-glow)] transition-colors hover:bg-[var(--brand-primary-hover)] sm:text-sm"
              >
                Acessar painel
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex h-10 items-center justify-center rounded-md border border-slate-300/80 bg-white/80 px-3.5 text-xs font-medium whitespace-nowrap text-slate-900 transition-colors hover:bg-white sm:text-sm dark:border-white/15 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
                >
                  Entrar
                </Link>
                <Link
                  href="/register"
                  className="inline-flex h-10 items-center justify-center rounded-md bg-[var(--brand-primary)] px-3.5 text-xs font-semibold whitespace-nowrap text-white shadow-[0_6px_20px_-4px_var(--accent-prism-glow)] transition-colors hover:bg-[var(--brand-primary-hover)] sm:px-4 sm:text-sm"
                >
                  Criar conta
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="relative z-10 mx-auto w-full max-w-7xl flex-1 space-y-16 px-4 py-8 sm:px-6 sm:py-12 lg:space-y-24 lg:px-8 lg:py-14"
      >
        {/* HERO EDITORIAL EM CONTAINER AMPLO */}
        <section
          aria-labelledby="hero-heading"
          className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white/75 shadow-[0_28px_80px_-24px_rgba(15,23,42,0.18)] backdrop-blur-md dark:border-white/12 dark:bg-[#090b12]/80 dark:shadow-[0_32px_90px_-24px_rgba(0,0,0,0.85)]"
        >
          {/* Imagem editorial de educacao / mesa de estudos arquitetonica */}
          <div className="pointer-events-none absolute inset-0">
            <Image
              src="/images/hero-study-editorial.jpg"
              alt="Ambiente arquitetônico moderno de estudos com livros e luminária"
              fill
              priority
              sizes="(max-width: 1280px) 100vw, 1280px"
              className="object-cover object-right opacity-35 dark:opacity-75"
            />
            {/* Mascara lateral e inferior para garantir contraste AA/AAA nos dois temas */}
            <div className="absolute inset-0 bg-gradient-to-r from-white/95 via-white/88 to-white/25 dark:from-[#080a11]/95 dark:via-[#080a11]/82 dark:to-[#080a11]/25" />
            <div className="absolute inset-0 bg-gradient-to-t from-white/95 via-transparent to-white/20 dark:from-[#080a11]/92 dark:via-transparent dark:to-[#080a11]/25" />
          </div>

          {/* Linha especular Prism na borda superior */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-500/60 via-40% to-transparent dark:via-cyan-400/60"
          />

          <div className="relative z-10 px-6 pt-10 pb-8 sm:px-10 sm:pt-14 sm:pb-10 lg:px-14 lg:pt-20 lg:pb-12">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-300/70 bg-white/80 px-3 py-1 text-xs font-medium text-slate-700 backdrop-blur-md dark:border-white/15 dark:bg-white/8 dark:text-slate-200">
                <Sparkles className="h-3.5 w-3.5 text-[var(--brand-primary)] dark:text-sky-400" aria-hidden="true" />
                Plataforma de análise para concursos públicos
              </div>

              <h1
                id="hero-heading"
                className="mt-5 text-3xl font-bold tracking-tight text-slate-950 sm:text-5xl lg:text-[54px] lg:leading-[1.08] dark:text-white"
              >
                Domine seus erros.
                <br />
                Acelere sua aprovação.
              </h1>

              <p className="mt-5 max-w-xl text-sm leading-relaxed text-slate-700 sm:text-base lg:text-lg dark:text-slate-300">
                Transforme provas e simulados em diagnósticos precisos por matéria, assunto e
                subassunto — com cálculo fiel à banca e modo de resolução focado.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href={isAuthenticated ? '/provas' : '/register'}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--brand-primary)] px-6 text-sm font-semibold text-white shadow-[0_8px_24px_-6px_var(--accent-prism-glow)] transition-colors hover:bg-[var(--brand-primary-hover)]"
                >
                  {isAuthenticated ? 'Acessar painel' : 'Começar agora'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                {!isAuthenticated ? (
                  <Link
                    href="/login"
                    className="inline-flex h-11 items-center justify-center rounded-md border border-slate-300/90 bg-white/85 px-6 text-sm font-semibold text-slate-900 backdrop-blur-md transition-colors hover:bg-white dark:border-white/15 dark:bg-white/8 dark:text-white dark:hover:bg-white/14"
                  >
                    Já tenho conta
                  </Link>
                ) : null}
              </div>
            </div>

            {/* Faixa inferior flutuante (glassmorphism) com diferenciais reais */}
            <div className="mt-12 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:mt-16 lg:grid-cols-4">
              {HERO_PILLS.map((pill) => {
                const Icon = pill.icon;
                return (
                  <div
                    key={pill.label}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white/75 px-3.5 py-2.5 text-xs font-medium text-slate-800 backdrop-blur-xl dark:border-white/12 dark:bg-slate-950/60 dark:text-slate-200"
                  >
                    <Icon
                      className="h-4 w-4 shrink-0 text-[var(--brand-primary)] dark:text-sky-400"
                      aria-hidden="true"
                    />
                    <span className="truncate">{pill.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* BENTO GRID DE RECURSOS & ANALISE */}
        <section id="recursos" aria-labelledby="recursos-heading" className="space-y-6">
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
            <p className="mt-2 text-sm text-slate-600 sm:text-base dark:text-slate-300">
              Cada recurso foi desenhado para substituir planilhas manuais por leitura clara,
              matemática exata e foco no que realmente gera pontos.
            </p>
          </div>

          <div id="analise" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Card 1: Analise por Materia e Subassunto */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/85 bg-white/80 p-6 shadow-sm backdrop-blur-md lg:col-span-7 dark:border-white/10 dark:bg-slate-950/65">
              <div>
                <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Análise por Matéria e Subassunto
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Expanda cada matéria em profundidade ilimitada e enxergue rapidamente onde estão
                  seus pontos fortes e seus gargalos — sem contagem duplicada.
                </p>
              </div>

              {/* Mini-previa visual estilo TEC */}
              <div className="mt-6 space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/85 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                {SUBJECT_PREVIEW_ROWS.map((row) => (
                  <div
                    key={row.name}
                    className="flex flex-col gap-1.5 border-b border-slate-200/70 pb-2.5 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between dark:border-white/8"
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
                        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                          <CircleDashed className="h-3 w-3" aria-hidden="true" />
                          {row.blank}
                        </span>
                      </div>
                      <div className="hidden h-2 w-24 overflow-hidden rounded-full bg-slate-200/80 sm:flex dark:bg-white/10">
                        <div className="h-full bg-emerald-500" style={{ width: `${row.okW}%` }} />
                        <div className="h-full bg-rose-500" style={{ width: `${row.errW}%` }} />
                      </div>
                      <span className="w-11 text-right text-xs font-bold text-slate-900 tabular-nums dark:text-white">
                        {row.pct}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Card 2: Calculo Fiel a Banca */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/85 bg-white/80 p-6 shadow-sm backdrop-blur-md lg:col-span-5 dark:border-white/10 dark:bg-slate-950/65">
              <div>
                <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Cálculo Fiel à Banca
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Suporte nativo a Cebraspe (+1 / -1), múltipla escolha com pesos e políticas de
                  questões anuladas configuráveis por prova.
                </p>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5">
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    Acerto
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-950 tabular-nums dark:text-white">
                    +1,00
                  </p>
                </div>
                <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5">
                  <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                    Erro (penalidade)
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-950 tabular-nums dark:text-white">
                    -1,00
                  </p>
                </div>
                <div className="rounded-xl border border-slate-300/70 bg-slate-100/80 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                  <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Em branco
                  </p>
                  <p className="mt-1 text-xl font-bold text-slate-950 tabular-nums dark:text-white">
                    0,00
                  </p>
                </div>
                <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3.5">
                  <p className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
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
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/85 bg-white/80 p-6 shadow-sm backdrop-blur-md lg:col-span-5 dark:border-white/10 dark:bg-slate-950/65">
              <div>
                <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Modo Resolução Estilo Banco de Questões
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Revise enunciados completos e textos de apoio com atalhos de teclado e modo treino
                  para ocultar o gabarito até confirmar.
                </p>
              </div>

              <div className="mt-6 overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#12141b]">
                <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50 px-3.5 py-2 text-[11px] dark:border-white/10 dark:bg-white/[0.03]">
                  <span className="font-semibold text-blue-600 dark:text-sky-400">
                    #14 · CEBRASPE
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <EyeOff className="h-3 w-3" aria-hidden="true" />
                    Ocultar gabarito
                  </span>
                </div>
                <div className="px-3.5 py-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  A seguridade social compreende um conjunto integrado de ações destinadas à saúde,
                  previdência e assistência social.
                </div>
                <div className="border-t border-slate-200/80 text-xs dark:border-white/10">
                  <div className="flex items-center gap-2.5 border-b border-slate-200/70 bg-emerald-50/90 px-3.5 py-2 dark:border-white/8 dark:bg-emerald-500/15">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                      C
                    </span>
                    <span className="font-medium text-slate-900 dark:text-white">Certo</span>
                    <span className="ml-auto text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Gabarito
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 px-3.5 py-2 text-slate-600 dark:text-slate-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 text-[10px] font-semibold dark:border-white/20">
                      E
                    </span>
                    <span>Errado</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 4: Comparacao com Notas de Corte & Evolucao */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/85 bg-white/80 p-6 shadow-sm backdrop-blur-md lg:col-span-7 dark:border-white/10 dark:bg-slate-950/65">
              <div>
                <h3 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Comparação com Notas de Corte &amp; Evolução
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  Contextualize sua nota em relação a cortes históricos verificados por cargo e
                  localidade, e acompanhe sua evolução entre simulados ao longo dos meses.
                </p>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/85 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                    <Target className="h-4 w-4 text-[var(--brand-primary)] dark:text-sky-400" aria-hidden="true" />
                    Notas de corte históricas
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Separação clara entre nota mínima eliminatória, vagas imediatas e último
                    convocado por GEX/localidade.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/85 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                    <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    Histórico comparável
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Compare provas da mesma banca ou edital, acompanhe precisão nas respondidas e
                    identifique temas de erro recorrente.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* COMO FUNCIONA — 3 PASSOS LIMPOS */}
        <section id="como-funciona" aria-labelledby="how-heading" className="space-y-6">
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
              <div
                key={item.step}
                className="rounded-2xl border border-slate-200/85 bg-white/80 p-6 backdrop-blur-md dark:border-white/10 dark:bg-slate-950/65"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[var(--brand-primary-soft)] text-xs font-bold text-[var(--brand-primary)] tabular-nums dark:text-sky-400">
                  {item.step}
                </span>
                <h3 className="mt-4 text-base font-semibold text-slate-950 dark:text-white">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* RODAPE LIMPO COM CTA FINAL */}
      <footer className="relative z-10 mt-12 border-t border-slate-200/75 bg-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/65">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-gradient-to-br from-[var(--brand-primary)] to-indigo-600 text-white">
              <PrismLogoMark className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-950 dark:text-white">
                Concurso Analytics
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Diagnóstico de aprendizagem para provas e simulados
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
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
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--brand-primary)] px-4 font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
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
