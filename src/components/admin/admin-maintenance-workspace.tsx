'use client';

import * as React from 'react';
import { AlertCircle, CheckCircle2, Loader2, Shield, Wrench } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import {
  DEFAULT_GLOBAL_MAINTENANCE_MESSAGE,
  DEFAULT_SECTION_MAINTENANCE_MESSAGE,
  MAINTENANCE_SECTION_LIST,
  type MaintenanceSectionKey,
  type SystemMaintenanceConfig,
} from '@/modules/maintenance/types';
import { cn } from '@/lib/utils';

interface AdminMaintenanceWorkspaceProps {
  initialConfig: SystemMaintenanceConfig;
}

function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
  danger = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none',
        checked
          ? danger
            ? 'bg-amber-500'
            : 'bg-[var(--brand-primary)]'
          : 'bg-slate-300 dark:bg-white/15',
      )}
    >
      <span
        className={cn(
          'pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0',
        )}
      />
    </button>
  );
}

export function AdminMaintenanceWorkspace({ initialConfig }: AdminMaintenanceWorkspaceProps) {
  const [config, setConfig] = React.useState<SystemMaintenanceConfig>(initialConfig);
  const [isSaving, setIsSaving] = React.useState(false);
  const [confirmGlobalOpen, setConfirmGlobalOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  async function persistConfig(nextConfig: SystemMaintenanceConfig) {
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/maintenance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          globalMaintenance: nextConfig.globalMaintenance,
          globalMessage: nextConfig.globalMessage,
          sections: nextConfig.sections,
        }),
      });
      const payload = (await res.json()) as {
        ok: boolean;
        data?: { config: SystemMaintenanceConfig };
        error?: { message: string };
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setFeedback({
          type: 'error',
          message: payload.error?.message ?? 'Não foi possível salvar as configurações.',
        });
        return;
      }
      setConfig(payload.data.config);
      setFeedback({
        type: 'success',
        message: 'Configurações de manutenção salvas e aplicadas imediatamente.',
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Erro de comunicação ao salvar as configurações.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  function handleGlobalToggleRequest(nextValue: boolean) {
    if (nextValue) {
      setConfirmGlobalOpen(true);
    } else {
      const updated = { ...config, globalMaintenance: false };
      setConfig(updated);
      void persistConfig(updated);
    }
  }

  function handleConfirmEnableGlobal() {
    setConfirmGlobalOpen(false);
    const updated = { ...config, globalMaintenance: true };
    setConfig(updated);
    void persistConfig(updated);
  }

  function updateSection(
    key: MaintenanceSectionKey,
    patch: { enabled?: boolean; message?: string | null },
  ) {
    setConfig((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [key]: {
          ...prev.sections[key],
          ...patch,
        },
      },
    }));
  }

  const activeSectionsCount = Object.values(config.sections).filter((s) => s.enabled).length;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary)] dark:text-sky-400">
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            Administração do Sistema
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Painel de Manutenção
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Controle o acesso global da plataforma ou coloque abas específicas em manutenção sem
            perder seu acesso administrativo.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => void persistConfig(config)}
          disabled={isSaving}
        >
          {isSaving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Salvar alterações
        </Button>
      </div>

      {feedback ? (
        <Alert
          variant={feedback.type === 'success' ? 'success' : 'error'}
          role="status"
          className="flex items-start gap-2"
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </Alert>
      ) : null}

      {/* CARD 1: MANUTENCAO GLOBAL */}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle>Manutenção Global</CardTitle>
              <Badge variant={config.globalMaintenance ? 'pending' : 'correct'}>
                {config.globalMaintenance ? 'Ativa' : 'Operando normalmente'}
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Bloqueia novos cadastros, login de usuários comuns e acesso a todas as rotas e APIs.
              Administradores continuam com acesso total.
            </p>
          </div>
          <ToggleSwitch
            checked={config.globalMaintenance}
            onChange={handleGlobalToggleRequest}
            ariaLabel="Ativar ou desativar manutenção global"
            danger
          />
        </CardHeader>
        <CardContent className="space-y-2 pt-4">
          <label
            htmlFor="global-maintenance-msg"
            className="block text-xs font-medium text-[var(--text-primary)]"
          >
            Mensagem personalizada (opcional)
          </label>
          <textarea
            id="global-maintenance-msg"
            rows={2}
            value={config.globalMessage ?? ''}
            onChange={(e) => setConfig((prev) => ({ ...prev, globalMessage: e.target.value }))}
            placeholder={DEFAULT_GLOBAL_MAINTENANCE_MESSAGE}
            className="w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--brand-primary)] focus:outline-none"
          />
          {config.updatedAt ? (
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              Última atualização: {new Date(config.updatedAt).toLocaleString('pt-BR')}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* CARD 2: MANUTENCAO POR ABA */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Manutenção por Aba
            </CardTitle>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Coloque funcionalidades específicas em manutenção mantendo o restante da plataforma
              operando normalmente.
            </p>
          </div>
          <Badge variant={activeSectionsCount > 0 ? 'pending' : 'neutral'}>
            {activeSectionsCount} em manutenção
          </Badge>
        </CardHeader>
        <CardContent className="divide-y divide-[var(--border-subtle)] pt-2">
          {MAINTENANCE_SECTION_LIST.map((section) => {
            const state = config.sections[section.key];
            return (
              <div key={section.key} className="space-y-2.5 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {section.label}
                      </p>
                      <span className="rounded bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        {section.route}
                      </span>
                      {state.enabled ? <Badge variant="pending">Manutenção</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {section.description}
                    </p>
                  </div>

                  <ToggleSwitch
                    checked={state.enabled}
                    onChange={(enabled) => updateSection(section.key, { enabled })}
                    ariaLabel={`Alternar manutenção da aba ${section.label}`}
                    danger
                  />
                </div>

                {state.enabled ? (
                  <input
                    type="text"
                    value={state.message ?? ''}
                    onChange={(e) => updateSection(section.key, { message: e.target.value })}
                    placeholder={DEFAULT_SECTION_MAINTENANCE_MESSAGE}
                    aria-label={`Mensagem de manutenção para ${section.label}`}
                    className="h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--brand-primary)] focus:outline-none"
                  />
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="button" onClick={() => void persistConfig(config)} disabled={isSaving}>
          {isSaving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          Salvar configurações
        </Button>
      </div>

      {/* Modal de confirmacao para Manutencao Global */}
      <Dialog
        open={confirmGlobalOpen}
        onClose={() => setConfirmGlobalOpen(false)}
        title="Ativar Manutenção Global?"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            Ao confirmar, todos os usuários comuns serão imediatamente bloqueados (incluindo login,
            cadastro e APIs). Apenas contas <strong>ADMIN</strong> continuarão acessando o sistema.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setConfirmGlobalOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleConfirmEnableGlobal}>
              Confirmar e ativar
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
