'use client';

import * as React from 'react';
import { Download, ExternalLink, FolderInput, Link2, Search } from 'lucide-react';
import { LoadingButton } from '@/components/ui/loading-button';
import {
  ALLOWED_SPIDER_KEYS,
  SPIDER_LABELS,
  type AllowedSpiderKey,
  type ParsedManualDownloadLink,
  type ParsedManualLinksSummary,
} from './ingestor-control.utils';

interface AdminManualLinksCardProps {
  links: ParsedManualDownloadLink[];
  summary: ParsedManualLinksSummary;
  lakeRoot: string | null;
  disabled: boolean;
  catalogSubmitting: boolean;
  dropzoneSubmitting: boolean;
  onCatalogLinks: (boards: AllowedSpiderKey[], includePciFallback: boolean) => void;
  onScanDropzone: () => void;
}

const KIND_BADGE: Record<
  ParsedManualDownloadLink['linkKind'],
  { label: string; className: string; actionLabel: string }
> = {
  DIRECT_PDF: {
    label: 'PDF direto',
    className:
      'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    actionLabel: 'Baixar PDF',
  },
  CONTEST_PAGE: {
    label: 'Página oficial',
    className: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    actionLabel: 'Abrir página',
  },
  AGGREGATOR_PAGE: {
    label: 'PCI (página)',
    className: 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300',
    actionLabel: 'Abrir PCI',
  },
};

const ManualLinkRow = React.memo(function ManualLinkRow({
  item,
}: {
  item: ParsedManualDownloadLink;
}) {
  const badge = KIND_BADGE[item.linkKind];
  const isDirectPdf = item.linkKind === 'DIRECT_PDF';

  return (
    <tr className="border-b border-[var(--border-subtle)] last:border-b-0">
      <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">{item.board}</td>
      <td className="py-2 pr-3 text-[var(--text-secondary)] tabular-nums">
        {item.year ?? '—'}
      </td>
      <td className="py-2 pr-3">
        <span
          className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
        >
          {badge.label}
        </span>
      </td>
      <td className="max-w-[320px] py-2 pr-3">
        <div className="truncate font-medium text-[var(--text-primary)]" title={item.title}>
          {item.title}
        </div>
        {item.label ? (
          <div className="truncate text-[11px] text-[var(--text-secondary)]" title={item.note ?? item.label}>
            {item.label}
          </div>
        ) : null}
      </td>
      <td className="py-2 text-right">
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          download={isDirectPdf ? '' : undefined}
          title={item.note ?? item.url}
          className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1 text-[11px] font-semibold text-[var(--brand-primary)] transition-colors hover:border-[var(--brand-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
        >
          {isDirectPdf ? (
            <Download className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          )}
          {badge.actionLabel}
        </a>
      </td>
    </tr>
  );
});

export function AdminManualLinksCard({
  links,
  summary,
  lakeRoot,
  disabled,
  catalogSubmitting,
  dropzoneSubmitting,
  onCatalogLinks,
  onScanDropzone,
}: AdminManualLinksCardProps) {
  const [selectedBoards, setSelectedBoards] = React.useState<AllowedSpiderKey[]>([
    'vunesp',
    'fgv',
    'cebraspe',
  ]);
  const [includePciFallback, setIncludePciFallback] = React.useState(true);
  const [boardFilter, setBoardFilter] = React.useState('');
  const [kindFilter, setKindFilter] = React.useState('');
  const [query, setQuery] = React.useState('');

  const toggleBoard = React.useCallback((key: AllowedSpiderKey) => {
    setSelectedBoards((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }, []);

  const availableBoards = React.useMemo(
    () => Array.from(new Set(links.map((item) => item.board))).sort(),
    [links],
  );

  const filteredLinks = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return links.filter((item) => {
      if (boardFilter && item.board !== boardFilter) return false;
      if (kindFilter && item.linkKind !== kindFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.board} ${item.label ?? ''} ${item.year ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [links, boardFilter, kindFilter, query]);

  const dropzonePath = lakeRoot ? `${lakeRoot.replace(/[\\/]+$/, '')}\\dropzone` : 'D:\\ConcursoAnalyticsLake\\dropzone';

  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Link2 className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
            Catálogo de Links (Download em 1 Clique) &amp; Dropzone
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Prioriza <strong>PDF direto no site oficial</strong> da banca. Quando o subdomínio bloqueia crawlers no{' '}
            <code className="rounded bg-[var(--bg-surface-subtle)] px-1 py-0.5 text-[11px]">robots.txt</code>{' '}
            (ex.: VUNESP), lista a página oficial do certame e, opcionalmente, páginas HTML permitidas do PCI.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LoadingButton
            type="button"
            variant="secondary"
            size="sm"
            loading={catalogSubmitting}
            disabled={disabled || selectedBoards.length === 0}
            loadingText="Catalogando..."
            onClick={() => onCatalogLinks(selectedBoards, includePciFallback)}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            Catalogar Links
          </LoadingButton>
          <LoadingButton
            type="button"
            variant="primary"
            size="sm"
            loading={dropzoneSubmitting}
            disabled={disabled}
            loadingText="Escaneando..."
            onClick={onScanDropzone}
          >
            <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
            Escanear Dropzone
          </LoadingButton>
        </div>
      </div>

      {/* Configuracao rapida da catalogacao */}
      <div className="mt-4 flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {ALLOWED_SPIDER_KEYS.filter((k) => k !== 'pci_public' && k !== 'gov_archive').map((key) => {
            const active = selectedBoards.includes(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => toggleBoard(key)}
                aria-pressed={active}
                className={`cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {SPIDER_LABELS[key].label}
              </button>
            );
          })}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={includePciFallback}
            onChange={(e) => setIncludePciFallback(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--brand-primary)]"
          />
          Incluir fallback PCI quando não houver PDF direto
        </label>
      </div>

      {/* Resumo + instrucao Dropzone */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span>
            Total: <strong className="text-[var(--text-primary)]">{summary.total}</strong>
          </span>
          <span className="text-emerald-700 dark:text-emerald-300">
            PDF direto: <strong>{summary.directPdf}</strong>
          </span>
          <span className="text-sky-700 dark:text-sky-300">
            Página oficial: <strong>{summary.contestPage}</strong>
          </span>
          <span className="text-amber-800 dark:text-amber-300">
            PCI: <strong>{summary.aggregatorPage}</strong>
          </span>
        </div>
        <span className="text-[11px]">
          Dropzone:{' '}
          <code className="rounded bg-[var(--bg-surface-subtle)] px-1.5 py-0.5 font-mono text-[var(--text-primary)]">
            {dropzonePath}
          </code>
        </span>
      </div>

      {/* Filtros + tabela rolavel */}
      {links.length === 0 ? (
        <p className="mt-4 text-xs text-[var(--text-secondary)]">
          Nenhum link catalogado ainda. Selecione as bancas acima e clique em{' '}
          <strong>Catalogar Links</strong>.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar órgão, título ou ano..."
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
              />
            </div>
            <select
              value={boardFilter}
              onChange={(e) => setBoardFilter(e.target.value)}
              aria-label="Filtrar por banca"
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <option value="">Todas as bancas</option>
              {availableBoards.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              aria-label="Filtrar por tipo de link"
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <option value="">Todos os tipos</option>
              <option value="DIRECT_PDF">PDF direto (oficial)</option>
              <option value="CONTEST_PAGE">Página oficial</option>
              <option value="AGGREGATOR_PAGE">PCI (página)</option>
            </select>
          </div>

          <div className="scroll-stable max-h-[380px] overflow-x-auto overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] px-3">
            <table className="w-full min-w-[620px] border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bg-surface)]">
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-3 font-medium">Banca</th>
                  <th className="py-2 pr-3 font-medium">Ano</th>
                  <th className="py-2 pr-3 font-medium">Tipo</th>
                  <th className="py-2 pr-3 font-medium">Prova / Documento</th>
                  <th className="py-2 text-right font-medium">Ação</th>
                </tr>
              </thead>
              <tbody>
                {filteredLinks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-4 text-center text-[var(--text-secondary)]">
                      Nenhum link corresponde aos filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  filteredLinks.map((item) => <ManualLinkRow key={item.linkKey} item={item} />)
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
