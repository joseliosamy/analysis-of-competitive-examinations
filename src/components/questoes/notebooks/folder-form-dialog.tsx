'use client';

import * as React from 'react';
import { Folder } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { FOLDER_COLOR_PRESETS } from './types';

interface FolderFormDialogProps {
  open: boolean;
  mode: 'create' | 'rename';
  initialName?: string;
  initialIcon?: string | null;
  submitting?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (values: { name: string; icon: string }) => void;
}

export function FolderFormDialog({
  open,
  mode,
  initialName = '',
  initialIcon = 'blue',
  submitting = false,
  error = null,
  onClose,
  onSubmit,
}: FolderFormDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={mode === 'create' ? 'Nova Pasta' : 'Renomear Pasta'}
      description={
        mode === 'create'
          ? 'Organize seus cadernos de questões por matéria, concurso ou objetivo.'
          : 'Atualize o nome ou a cor de identificação desta pasta.'
      }
    >
      {open ? (
        <FolderFormInner
          key={`${mode}:${initialName}:${initialIcon ?? 'blue'}`}
          mode={mode}
          initialName={initialName}
          initialIcon={initialIcon}
          submitting={submitting}
          error={error}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </Dialog>
  );
}

function FolderFormInner({
  mode,
  initialName = '',
  initialIcon = 'blue',
  submitting = false,
  error = null,
  onClose,
  onSubmit,
}: Omit<FolderFormDialogProps, 'open'>) {
  const [name, setName] = React.useState(initialName);
  const [icon, setIcon] = React.useState(initialIcon || 'blue');
  const [localError, setLocalError] = React.useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setLocalError('Informe um nome para a pasta.');
      return;
    }
    setLocalError(null);
    onSubmit({ name: trimmed, icon });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="folder-name-input"
            className="block text-xs font-medium text-[var(--text-primary)]"
          >
            Nome da pasta
          </label>
          <Input
            id="folder-name-input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder="Ex.: Direito Administrativo, INSS 2026..."
            maxLength={120}
            autoFocus
          />
          {localError || error ? (
            <p className="text-xs text-[var(--status-incorrect-fg)]">{localError || error}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-[var(--text-primary)]">
            Cor da pasta
          </span>
          <div className="flex flex-wrap gap-2">
            {FOLDER_COLOR_PRESETS.map((preset) => {
              const selected = icon === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => setIcon(preset.key)}
                  aria-label={`Cor ${preset.label}`}
                  aria-pressed={selected}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-xs font-medium transition-all',
                    selected
                      ? 'border-[var(--brand-primary)] bg-[var(--bg-surface-subtle)] ring-1 ring-[var(--brand-primary)]/40 text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]',
                  )}
                >
                  <span className={cn('inline-flex h-5 w-5 items-center justify-center rounded', preset.className)}>
                    <Folder className="h-3 w-3" aria-hidden="true" />
                  </span>
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            loading={submitting}
            loadingText={mode === 'create' ? 'Criando...' : 'Salvando...'}
          >
            {mode === 'create' ? 'Criar pasta' : 'Salvar'}
          </Button>
        </div>
      </form>
  );
}
