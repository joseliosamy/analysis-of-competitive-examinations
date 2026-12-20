import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Análise de Provas e Simulados de Concursos',
    template: '%s | Análise de Concursos',
  },
  description:
    'Plataforma web de diagnóstico de aprendizagem para provas e simulados de concursos públicos com taxonomia hierárquica dinâmica e importação JSON validada.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh antialiased">
        <a href="#main-content" className="skip-link">
          Pular para o conteúdo principal
        </a>
        {children}
      </body>
    </html>
  );
}
