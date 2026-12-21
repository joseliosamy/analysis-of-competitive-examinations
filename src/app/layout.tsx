import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import type { Metadata } from 'next';
import { ThemeProvider } from '@/components/theme/theme-provider';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Concurso Analytics — Análise de Provas e Simulados',
    template: '%s | Concurso Analytics',
  },
  description:
    'Plataforma de diagnóstico de desempenho para provas e simulados de concursos públicos por matéria, assunto e notas de corte históricas.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <ThemeProvider>
          <a href="#main-content" className="skip-link">
            Pular para o conteúdo principal
          </a>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
