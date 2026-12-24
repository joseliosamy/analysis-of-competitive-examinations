import type {
  BatchClassificationInput,
  BatchClassificationResult,
  ClassifiedItemOutput,
  TaxonomyClassifier,
} from './types';

function pickHeuristicNodeId(
  statement: string,
  catalog: BatchClassificationInput['catalog'],
): string | null {
  if (catalog.length === 0) return null;
  const lower = statement.toLowerCase();

  const keywordPairs: Array<[RegExp, string]> = [
    [/seguridade|previdênci|previdenci|rgps|aposentador|salário-família|pensão/i, 'Direito Previdenciário'],
    [/bpc|loas|suas|pnas|assistência social/i, 'Assistência Social'],
    [/ética|decreto.*1\.171|6\.029/i, 'Ética no Serviço Público'],
    [/administra|ato administrativo|8\.112|licitaç|improbidade/i, 'Direito Administrativo'],
    [/constituiç|direitos fundamentais|nacionalidade|art\. 37/i, 'Direito Constitucional'],
    [/internet|intranet|windows|linux|e-mail|navegador|backup|planilha/i, 'Noções de Informática'],
    [/proposiç|tabela-verdade|negaç|equivalência|conjunto|probabilidade/i, 'Raciocínio Lógico'],
    [/redação oficial|ofício|pronome de tratamento/i, 'Redação Oficial'],
    [/texto|vírgula|crase|concordância|regência|pronome|oração|semântic/i, 'Língua Portuguesa'],
  ];

  for (const [regex, subjectMatch] of keywordPairs) {
    if (regex.test(lower)) {
      const candidate = catalog.find((n) => n.subjectName === subjectMatch);
      if (candidate) return candidate.id;
    }
  }

  return catalog[0]?.id ?? null;
}

/**
 * Classificador deterministico para desenvolvimento local e testes automatizados
 * quando GEMINI_API_KEY nao esta configurada.
 */
export class MockTaxonomyClassifier implements TaxonomyClassifier {
  readonly providerName = 'mock';
  readonly modelName = 'mock-heuristic-v1';

  async classifyBatch(input: BatchClassificationInput): Promise<BatchClassificationResult> {
    const items: ClassifiedItemOutput[] = input.questions.map((q) => {
      const matchedId = pickHeuristicNodeId(q.s, input.catalog);
      return {
        n: q.n,
        matched_node_id: matchedId,
        suggested_subject: matchedId ? null : 'Geral',
        suggested_path: matchedId ? [] : ['A classificar'],
        confidence: matchedId ? 'HIGH' : 'LOW',
      };
    });

    return {
      items,
      provider: this.providerName,
      model: this.modelName,
    };
  }
}
