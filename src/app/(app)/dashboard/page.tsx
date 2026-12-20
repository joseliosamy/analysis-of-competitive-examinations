import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CheckCircle2,
  ClipboardCheck,
  Database,
  FolderTree,
  Lock,
  Settings,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { requireUser } from '@/server/auth/session';
import { checkDatabaseHealth } from '@/server/db';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Área Privada',
};

export default async function ProtectedDashboardPage() {
  const { user, session } = await requireUser('/dashboard');
  const dbHealth = await checkDatabaseHealth();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Olá, {user.name}</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Sua sessão autenticada está ativa e isolada no servidor pelo seu identificador de
            usuário.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/exams"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            Provas e Avaliações
          </Link>
          <Link
            href="/imports"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Importar Prova (JSON)
          </Link>
          <Link
            href="/taxonomy"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <FolderTree className="h-4 w-4" aria-hidden="true" />
            Gerenciar Taxonomia
          </Link>
          <Link
            href="/settings"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-subtle)]"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Conta e sessões
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Sessão Autenticada</CardTitle>
              <Badge variant="correct">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Ativa
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-1 text-sm text-[var(--text-secondary)]">
            <p>
              <strong className="text-[var(--text-primary)]">Conta:</strong> {user.email}
            </p>
            <p className="text-xs tabular-nums">
              Expira em: {session.expiresAt.toLocaleDateString('pt-BR')}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Isolamento de Dados</CardTitle>
              <Badge variant="info">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Protegido
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="text-sm text-[var(--text-secondary)]">
            Todas as operações no backend exigem sessão válida e escopo obrigatório por proprietário
            (anti-IDOR).
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Persistência PostgreSQL</CardTitle>
              <Badge variant={dbHealth.connected ? 'correct' : 'pending'}>
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                {dbHealth.connected ? 'Conectado' : 'Indisponível'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="text-sm text-[var(--text-secondary)]">
            Driver ativo:{' '}
            <span className="font-mono-code text-xs text-[var(--text-primary)]">
              {dbHealth.driver}
            </span>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--brand-primary)]" aria-hidden="true" />
            <CardTitle>Próximos módulos em preparação</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-[var(--text-secondary)]">
          O banco relacional, a autenticação Better Auth, o isolamento multi-tenant, a{' '}
          <strong className="text-[var(--text-primary)]">
            Taxonomia Hierárquica de Profundidade Variável
          </strong>
          , o{' '}
          <strong className="text-[var(--text-primary)]">
            Importador JSON com Prompt Mestre (v1.0)
          </strong>{' '}
          e o{' '}
          <strong className="text-[var(--text-primary)]">
            Motor de Avaliação Determinístico (v1.0.0)
          </strong>{' '}
          estão operacionais. A partir do{' '}
          <strong className="text-[var(--text-primary)]">Marco 8 — Dashboard e Analytics</strong>,
          os painéis analíticos globais e indicadores consolidados serão construídos sobre estes
          resultados.
        </CardContent>
      </Card>
    </div>
  );
}
