import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { AccessTracker } from '@/components/analytics/access-tracker';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { THEME_COOKIE_NAME, THEME_STORAGE_KEY, type ThemeMode } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Concurso Analytics — Análise de Provas e Simulados',
    template: '%s | Concurso Analytics',
  },
  description:
    'Plataforma de diagnóstico de desempenho para provas e simulados de concursos públicos por matéria, assunto e notas de corte históricas.',
};

const THEME_INIT_SCRIPT = `
(function(){
  try {
    var m = document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE_NAME}=(dark|light)(?:;|$)/);
    var t = m ? m[1] : null;
    if (!t) {
      var s = localStorage.getItem('${THEME_STORAGE_KEY}');
      if (s === 'dark' || s === 'light') t = s;
    }
    if (!t) {
      t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    var r = document.documentElement;
    if (t === 'dark') {
      r.classList.add('dark');
      r.classList.remove('light');
    } else {
      r.classList.remove('dark');
      r.classList.add('light');
    }
    r.dataset.theme = t;
    r.style.colorScheme = t;
    if (!m) {
      document.cookie = '${THEME_COOKIE_NAME}=' + t + '; path=/; max-age=31536000; SameSite=Lax';
    }
  } catch (e) {}
})();
`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const cookieTheme = cookieStore.get(THEME_COOKIE_NAME)?.value;
  const initialTheme: ThemeMode = cookieTheme === 'dark' ? 'dark' : 'light';

  return (
    <html
      lang="pt-BR"
      className={initialTheme}
      data-theme={initialTheme}
      style={{ colorScheme: initialTheme }}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        <ThemeProvider initialTheme={initialTheme}>
          <AccessTracker />
          <a href="#main-content" className="skip-link">
            Pular para o conteúdo principal
          </a>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
