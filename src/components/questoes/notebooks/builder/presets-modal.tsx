'use client';

import * as React from 'react';
import { BookOpen, Bookmark, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { BuilderFiltersState } from './builder-state';

export interface SavedPresetClientDto {
  id: string;
  name: string;
  filtersJson: Record<string, unknown>;
  createdAt: string;
}

export interface NotebookPresetSourceDto {
  id: string;
  name: string;
  totalQuestions: number;
  filtersJson: Record<string, unknown>;
}

interface PresetsModalProps {
  open: boolean;
  mode: 'save' | 'load';
  currentFilters: BuilderFiltersState;
  presets: SavedPresetClientDto[];
  notebooks: NotebookPresetSourceDto[];
  onClose: () => void;
  onPresetSaved: (preset: SavedPresetClientDto) => void;
  onPresetDeleted: (presetId: string) => void;
  onApplyFilters: (rawFilters: Record<string, unknown>, label: string) => void;
}

export function PresetsModal({
  open,
  mode,
  currentFilters,
  presets,
  notebooks,
  onClose,
  onPresetSaved,
  onPresetDeleted,
  onApplyFilters,
}: PresetsModalProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={mode === 'save' ? 'Salvar combinação de filtros' : 'Carregar filtros'}
      description={
        mode === 'save'
          ? 'Salve os filtros atuais para reutilizar rapidamente em novos cadernos.'
          : 'Aplique um filtro salvo ou copie os filtros de um caderno existente.'
      }
    >
      {open ? (
        mode === 'save' ? (
          <SavePresetForm
            currentFilters={currentFilters}
            onClose={onClose}
            onPresetSaved={onPresetSaved}
          />
        ) : (
          <LoadPresetTabs
            presets={presets}
            notebooks={notebooks}
            onClose={onClose}
            onPresetDeleted={onPresetDeleted}
            onApplyFilters={onApplyFilters}
          />
        )
      ) : null}
    </Dialog>
  );
}

function SavePresetForm({
  currentFilters,
  onClose,
  onPresetSaved,
}: {
  currentFilters: BuilderFiltersState;
  onClose: () => void;
  onPresetSaved: (preset: SavedPresetClientDto) => void;
}) {
  const [name, setName] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Informe um nome para este filtro.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/filter-presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, filters: currentFilters }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: { preset: SavedPresetClientDto };
        error?: { message: string };
      };
      if (!res.ok || !json.ok || !json.data?.preset) {
        setError(json.error?.message ?? 'Não foi possível salvar o filtro.');
        return;
      }
      onPresetSaved(json.data.preset);
      onClose();
    } catch {
      setError('Erro de comunicação ao salvar o filtro.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor="preset-name-input"
          className="block text-xs font-medium text-[var(--text-primary)]"
        >
          Nome do filtro
        </label>
        <Input
          id="preset-name-input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          placeholder="Ex.: Previdenciário CEBRASPE sem anuladas"
          maxLength={120}
          autoFocus
        />
        {error ? <p className="text-xs text-[var(--status-incorrect-fg)]">{error}</p> : null}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button type="submit" loading={saving} loadingText="Salvando...">
          Salvar filtro
        </Button>
      </div>
    </form>
  );
}

function LoadPresetTabs({
  presets,
  notebooks,
  onClose,
  onPresetDeleted,
  onApplyFilters,
}: {
  presets: SavedPresetClientDto[];
  notebooks: NotebookPresetSourceDto[];
  onClose: () => void;
  onPresetDeleted: (presetId: string) => void;
  onApplyFilters: (rawFilters: Record<string, unknown>, label: string) => void;
}) {
  const [tab, setTab] = React.useState<'presets' | 'notebooks'>('presets');
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  async function handleDeletePreset(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/filter-presets/${id}`, { method: 'DELETE' });
      if (res.ok) {
        onPresetDeleted(id);
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2 border-b border-[var(--border-subtle)] pb-2.5">
        <button
          type="button"
          onClick={() => setTab('presets')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-semibold transition-colors',
            tab === 'presets'
              ? 'bg-[var(--brand-primary)] text-white'
              : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
          Meus filtros salvos ({presets.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('notebooks')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-semibold transition-colors',
            tab === 'notebooks'
              ? 'bg-[var(--brand-primary)] text-white'
              : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
          )}
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          Copiar de um caderno ({notebooks.length})
        </button>
      </div>

      {tab === 'presets' ? (
        presets.length === 0 ? (
          <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] p-6 text-center text-xs text-[var(--text-secondary)]">
            Você ainda não salvou nenhum filtro.
          </p>
        ) : (
          <ul className="scroll-stable max-h-72 space-y-2 overflow-y-auto pr-1">
            {presets.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2.5"
              >
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text-primary)]">
                  {p.name}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onApplyFilters(p.filtersJson, p.name);
                      onClose();
                    }}
                  >
                    Aplicar
                  </Button>
                  <button
                    type="button"
                    disabled={deletingId === p.id}
                    onClick={() => void handleDeletePreset(p.id)}
                    aria-label={`Excluir filtro ${p.name}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--status-incorrect-bg)] hover:text-[var(--status-incorrect-fg)] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : notebooks.length === 0 ? (
        <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] p-6 text-center text-xs text-[var(--text-secondary)]">
          Nenhum caderno ativo encontrado para copiar filtros.
        </p>
      ) : (
        <ul className="scroll-stable max-h-72 space-y-2 overflow-y-auto pr-1">
          {notebooks.map((nb) => (
            <li
              key={nb.id}
              className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">{nb.name}</p>
                <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                  {nb.totalQuestions} questões
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onApplyFilters(nb.filtersJson, nb.name);
                  onClose();
                }}
              >
                Copiar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
