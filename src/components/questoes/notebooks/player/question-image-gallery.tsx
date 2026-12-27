'use client';

import * as React from 'react';
import {
  AlertCircle,
  Image as ImageIcon,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PlayerQuestionMaterialDto } from './player-types';

const ZOOM_STEPS = [1, 1.5, 2, 2.5] as const;

/**
 * Aceita apenas URLs HTTPS absolutas ou caminhos relativos seguros iniciados por `/`
 * (excluindo protocol-relative `//`), bloqueando `javascript:`, `data:` e `http:`.
 */
export function isSafeImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Separa materiais visuais (`IMAGE_REF` com URL segura) dos materiais textuais.
 * Materiais `IMAGE_REF` com URL insegura são descartados silenciosamente.
 */
export function splitQuestionMaterials(materials: PlayerQuestionMaterialDto[]): {
  imageMaterials: PlayerQuestionMaterialDto[];
  textMaterials: PlayerQuestionMaterialDto[];
} {
  const imageMaterials: PlayerQuestionMaterialDto[] = [];
  const textMaterials: PlayerQuestionMaterialDto[] = [];

  for (const mat of materials) {
    if (mat.materialType.trim().toUpperCase() === 'IMAGE_REF') {
      if (isSafeImageUrl(mat.content)) {
        imageMaterials.push({ ...mat, content: mat.content.trim() });
      }
      continue;
    }
    textMaterials.push(mat);
  }

  return { imageMaterials, textMaterials };
}

interface SingleImageCardProps {
  material: PlayerQuestionMaterialDto;
  onOpenZoom: (material: PlayerQuestionMaterialDto) => void;
}

function SingleImageCard({ material, onOpenZoom }: SingleImageCardProps) {
  const [loaded, setLoaded] = React.useState(false);
  const [hasError, setHasError] = React.useState(false);
  const [retryCount, setRetryCount] = React.useState(0);

  const altLabel = material.title?.trim() || 'Figura da questão';
  const imgSrc =
    retryCount > 0
      ? `${material.content}${material.content.includes('?') ? '&' : '?'}retry=${retryCount}`
      : material.content;

  return (
    <figure className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]">
      <div className="relative flex min-h-[140px] w-full items-center justify-center p-2 sm:p-3">
        {!loaded && !hasError ? (
          <div
            aria-hidden="true"
            className="absolute inset-2 animate-pulse rounded-md bg-slate-200/70 dark:bg-slate-800/70"
          />
        ) : null}

        {hasError ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center gap-2 py-6 text-center text-xs text-[var(--text-secondary)]"
          >
            <AlertCircle className="h-5 w-5 text-amber-500" aria-hidden="true" />
            <span>Não foi possível carregar a imagem da questão.</span>
            <button
              type="button"
              onClick={() => {
                setHasError(false);
                setLoaded(false);
                setRetryCount((c) => c + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-hover)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Tentar novamente
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpenZoom(material)}
            aria-label={`Ampliar ${altLabel}`}
            className="group relative flex w-full items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={retryCount}
              src={imgSrc}
              alt={altLabel}
              loading="lazy"
              decoding="async"
              onLoad={() => setLoaded(true)}
              onError={() => setHasError(true)}
              className={cn(
                'max-h-[420px] w-full rounded-md object-contain transition-opacity duration-200',
                loaded ? 'opacity-100' : 'opacity-0',
              )}
            />
            {loaded ? (
              <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-slate-900/75 px-2 py-1 text-[11px] font-medium text-white opacity-90 shadow-sm backdrop-blur-xs transition-opacity group-hover:opacity-100">
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                Ampliar
              </span>
            ) : null}
          </button>
        )}
      </div>

      <figcaption className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
          <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" aria-hidden="true" />
          <span className="truncate font-medium text-[var(--text-primary)]">{altLabel}</span>
        </span>
        {!hasError ? (
          <button
            type="button"
            onClick={() => onOpenZoom(material)}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-blue-600 hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none dark:text-blue-400"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Zoom</span>
          </button>
        ) : null}
      </figcaption>
    </figure>
  );
}

export interface QuestionImageGalleryProps {
  images: PlayerQuestionMaterialDto[];
  className?: string;
}

export function QuestionImageGallery({ images, className }: QuestionImageGalleryProps) {
  const [activeImage, setActiveImage] = React.useState<PlayerQuestionMaterialDto | null>(null);
  const [zoomIndex, setZoomIndex] = React.useState(0);

  const zoomLevel = ZOOM_STEPS[zoomIndex] ?? 1;

  React.useEffect(() => {
    if (!activeImage) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveImage(null);
      } else if (event.key === '+' || event.key === '=') {
        setZoomIndex((i) => Math.min(ZOOM_STEPS.length - 1, i + 1));
      } else if (event.key === '-') {
        setZoomIndex((i) => Math.max(0, i - 1));
      } else if (event.key === '0') {
        setZoomIndex(0);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeImage]);

  if (images.length === 0) return null;

  const openModal = (material: PlayerQuestionMaterialDto) => {
    setZoomIndex(0);
    setActiveImage(material);
  };

  return (
    <>
      <div
        data-testid="question-image-gallery"
        className={cn('mb-5 space-y-3', className)}
      >
        {images.map((mat) => (
          <SingleImageCard key={mat.id} material={mat} onOpenZoom={openModal} />
        ))}
      </div>

      {activeImage ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeImage.title?.trim() || 'Visualização ampliada da figura'}
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveImage(null);
          }}
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/85 p-3 backdrop-blur-xs sm:p-6"
        >
          {/* Barra superior do lightbox */}
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 rounded-t-lg border border-white/15 bg-slate-900/95 px-4 py-2.5 text-slate-100">
            <span className="truncate text-sm font-semibold">
              {activeImage.title?.trim() || 'Figura da questão'}
            </span>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={zoomIndex <= 0}
                onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
                aria-label="Reduzir zoom"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/15 text-slate-100 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ZoomOut className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="min-w-[48px] text-center text-xs font-semibold tabular-nums">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                disabled={zoomIndex >= ZOOM_STEPS.length - 1}
                onClick={() => setZoomIndex((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
                aria-label="Aumentar zoom"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/15 text-slate-100 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ZoomIn className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoomIndex(0)}
                aria-label="Resetar zoom"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/15 text-slate-100 transition-colors hover:bg-white/10"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setActiveImage(null)}
                aria-label="Fechar visualização ampliada"
                className="ml-1 inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Area rolavel com scroll-stable (0px layout shift) */}
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveImage(null);
            }}
            className="scroll-stable mx-auto flex min-h-0 w-full max-w-6xl flex-1 items-center justify-center overflow-auto rounded-b-lg border-x border-b border-white/15 bg-slate-950/90 p-4"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeImage.content}
              alt={activeImage.title?.trim() || 'Figura ampliada da questão'}
              style={{
                width: `${zoomLevel * 100}%`,
                maxWidth: zoomLevel === 1 ? '100%' : 'none',
              }}
              className="h-auto rounded-md bg-white object-contain shadow-2xl transition-[width] duration-150"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
