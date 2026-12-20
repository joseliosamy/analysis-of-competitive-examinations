'use client';

import * as React from 'react';
import { Check, Copy, FileCode2, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { IMPORT_SCHEMA_VERSION, MASTER_PROMPT_VERSION } from '@/modules/imports/contract';
import { IMPORT_EXAMPLES } from '@/modules/imports/master-prompt';

interface MasterPromptPanelProps {
  promptText: string;
  activeSubjectsCount: number;
  onUseExampleJson: (jsonText: string, exampleTitle: string) => void;
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback abaixo
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function MasterPromptPanel({
  promptText,
  activeSubjectsCount,
  onUseExampleJson,
}: MasterPromptPanelProps) {
  const [copiedPrompt, setCopiedPrompt] = React.useState(false);
  const [selectedExampleId, setSelectedExampleId] = React.useState(
    IMPORT_EXAMPLES[0]?.id ?? 'multiple-choice-deep',
  );

  const selectedExample =
    IMPORT_EXAMPLES.find((ex) => ex.id === selectedExampleId) ?? IMPORT_EXAMPLES[0];

  async function handleCopyPrompt() {
    const ok = await copyTextSafely(promptText);
    if (ok) {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2500);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-col items-start gap-2 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Prompt Mestre para IA Externa</CardTitle>
              <Badge variant="info">Prompt v{MASTER_PROMPT_VERSION}</Badge>
              <Badge variant="neutral">Contrato JSON v{IMPORT_SCHEMA_VERSION}</Badge>
            </div>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Copie o prompt abaixo (já atualizado com suas {activeSubjectsCount} matéria(s)
              ativa(s) da taxonomia) e cole no ChatGPT ou Gemini junto com o PDF da prova e o
              gabarito oficial.
            </p>
          </div>

          <Button
            type="button"
            onClick={handleCopyPrompt}
            className="w-full shrink-0 whitespace-nowrap sm:w-auto"
          >
            {copiedPrompt ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                Prompt copiado!
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copiar Prompt Mestre
              </>
            )}
          </Button>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <ol className="grid grid-cols-1 gap-3 text-xs text-[var(--text-secondary)] md:grid-cols-3">
            <li className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">1. Copie o Prompt Mestre</p>
              <p className="mt-1">
                O prompt já inclui sua taxonomia atual e orienta a IA a não inventar IDs nem
                gabaritos.
              </p>
            </li>
            <li className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">
                2. Anexe prova e gabarito na IA
              </p>
              <p className="mt-1">
                Envie o caderno de questões e o gabarito oficial na ferramenta externa (ChatGPT ou
                Gemini).
              </p>
            </li>
            <li className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3">
              <p className="font-semibold text-[var(--text-primary)]">3. Cole ou envie o JSON</p>
              <p className="mt-1">
                Traga o JSON gerado para a aba &ldquo;Importar Prova&rdquo;, revise a prévia e
                confirme.
              </p>
            </li>
          </ol>

          <div className="space-y-1.5">
            <label
              htmlFor="master-prompt-preview"
              className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              Conteúdo completo do Prompt Mestre (somente leitura)
            </label>
            <textarea
              id="master-prompt-preview"
              readOnly
              rows={14}
              value={promptText}
              className="font-mono-code w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] p-3 text-xs leading-relaxed text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
            <CardTitle>Exemplos Oficiais do Contrato JSON (v{IMPORT_SCHEMA_VERSION})</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="flex flex-wrap gap-2">
            {IMPORT_EXAMPLES.map((example) => (
              <Button
                key={example.id}
                type="button"
                variant={example.id === selectedExampleId ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setSelectedExampleId(example.id)}
              >
                {example.valid ? 'Válido:' : 'Inválido:'} {example.title}
              </Button>
            ))}
          </div>

          {selectedExample ? (
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-[var(--text-secondary)]">
                  {selectedExample.description}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 whitespace-nowrap"
                  onClick={() =>
                    onUseExampleJson(
                      JSON.stringify(selectedExample.payload, null, 2),
                      selectedExample.title,
                    )
                  }
                >
                  Carregar exemplo no importador
                </Button>
              </div>
              <pre className="font-mono-code max-h-80 overflow-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3 text-xs text-[var(--text-primary)]">
                {JSON.stringify(selectedExample.payload, null, 2)}
              </pre>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
