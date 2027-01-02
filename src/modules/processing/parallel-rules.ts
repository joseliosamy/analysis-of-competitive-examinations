import type { ScoringRuleConfig } from '../assessment/engine';
import type { LocalReading, LocalReadingMetadata } from './parallel-score';

type Source = { url: string; section: string };
type Profile = {
  note?: string;
  divisor?: number;
  count: number;
  sources: Source[];
  correct?: number;
  ranges?: [number, number, number][];
  redistribute?: number;
  metadata?: Partial<LocalReadingMetadata>;
};

const bb: Profile = {
  count: 70,
  sources: [
    {
      url: 'https://www.bb.com.br/docs/portal/dipes/EditalSelExtern2022001.pdf',
      section: '7.1.2 e 7.2.2',
    },
  ],
  ranges: [
    [1, 10, 1.5],
    [11, 15, 1],
    [16, 20, 1.5],
    [21, 25, 1],
    [26, 70, 1.5],
  ],
};
const pcSE: Profile = {
  count: 70,
  sources: [{ url: 'https://fs.ibfc.org.br/arquivos/3736-7o7H.pdf', section: '9.1 e 16.9' }],
  ranges: [
    [1, 40, 1],
    [41, 70, 1.5],
  ],
};
const pmGO: Profile = {
  count: 50,
  sources: [
    {
      url: 'https://goias.gov.br/administracao/wp-content/uploads/sites/27/2016/09/edital-de-abertura-005_2016-pmgo-02-09-d02.pdf',
      section: 'Quadros 3 e 3.1, 10.2 e 11.5',
    },
  ],
  ranges: [
    [1, 15, 1],
    [16, 50, 2],
  ],
};

const alesc: Profile = {
  count: 50,
  correct: 0.2,
  sources: [
    {
      url: 'https://alesc.fepese.org.br/?go=edital&mn=1151b3eab3b069d5112ccae1943307c4',
      section: '001/2009, itens 7.2.22 e 9.3',
    },
  ],
};

// An id is assigned only after the reader verifies both PDFs byte for byte.
const profiles = new Map<string, Profile>([
  [
    '2023-sao-paulo-residencia-enfermagem-iades',
    {
      count: 60,
      ranges: [
        [1, 20, 1],
        [21, 60, 2],
      ],
      sources: [
        {
          url: 'https://www.iades.com.br/inscricao/upload/312/20220916115848103.pdf#page=27',
          section: 'Edital 02/2022, itens 11.2.1 e 15.6 e Anexo III',
        },
      ],
    },
  ],
  [
    '2026-artesp-agente-fiscalizacao-transporte',
    {
      count: 20,
      ranges: [
        [1, 10, 4.35],
        [11, 20, 5.65],
      ],
      note: 'Cargo 03 · Fiscalização externa, promoção da classe II para a III. As primeiras 10 questões valem 4,35 pontos cada. As outras 10 valem 5,65.',
      sources: [
        {
          url: 'https://do-api-publication-pdf.doe.sp.gov.br/v1/publications/00e92589-44ba-478a-7645-08df035d0dc2',
          section: '1.3 e 7.7.1',
        },
        {
          url: 'https://do-api-publication-pdf.doe.sp.gov.br/v1/publications/81c96246-b075-4857-a572-08df0495b84e',
          section: 'Retificação 02/2026',
        },
      ],
    },
  ],
  [
    '2014-tj-sp-escrevente-tecnico-judiciario',
    {
      count: 100,
      correct: 0.1,
      note: 'A nota usa a média das 100 questões na escala de 0 a 10. Cada acerto vale 0,1 ponto. Os requisitos de aprovação por bloco são separados.',
      sources: [
        {
          url: 'https://api.tjsp.jus.br/Handlers/Handler/FileFetch.ashx?codigo=62664',
          section: 'Capítulos IV e VI',
        },
      ],
    },
  ],
  [
    '2013-tj-sp-escrevente-tecnico-judiciario',
    {
      note: 'A nota é a média das três provas. Português, conhecimentos gerais e direito têm o mesmo peso, mesmo com quantidades diferentes de questões.',
      // Mean of 3 grades out of ten. Keep integer weights until the final division.
      // 10/3 * (Portuguese/30 + General/12 + Law/38)
      count: 80,
      ranges: [
        [1, 30, 38],
        [31, 42, 95],
        [43, 80, 30],
      ],
      divisor: 342,
      sources: [
        {
          url: 'https://dje.tjsp.jus.br/cdje/getPaginaDoDiario.do?cdCaderno=10&cdVolume=7&nuDiario=1338&nuSeqpagina=77',
          section: 'DJE 1338, p. 77, VI, itens 2 a 3.1',
        },
      ],
    },
  ],
  [
    '2013-pm-to-soldado-policia-militar',
    {
      count: 60,
      ranges: [
        [1, 20, 2],
        [21, 60, 1],
      ],
      sources: [
        {
          url: 'https://doe.to.gov.br/diario/2216/download',
          section: 'p. 36 e 40, itens 8.3 e 15.1.4',
        },
      ],
    },
  ],
  [
    '2009-sejuc-rn-agente-penitenciario',
    {
      count: 60,
      ranges: [
        [1, 5, 1],
        [6, 15, 2],
        [16, 20, 1],
        [21, 30, 2],
        [31, 40, 1],
        [41, 50, 1.5],
        [51, 60, 2.5],
      ],
      sources: [
        {
          url: 'https://webdisk.diariooficial.rn.gov.br/Jornal/12009-04-16.pdf',
          section: 'p. 7 a 9, itens 10.1 e 16.12',
        },
      ],
    },
  ],
  [
    '2010-mpe-rn-agente-administrativo',
    {
      count: 50,
      // Each block is scored out of ten, then the two grades are averaged 1:3.
      ranges: [
        [1, 20, 0.125],
        [21, 50, 0.25],
      ],
      sources: [
        {
          url: 'https://webdisk.diariooficial.rn.gov.br/Jornal/12010-04-08.pdf',
          section: 'p. 33 e 34, capítulos VIII e X',
        },
      ],
    },
  ],
  ['2010-al-sc-analista-de-sistemas', alesc],
  ['2010-al-sc-tecnico-legislativo', alesc],
  [
    '2014-ministerio-fazenda-assistente-tecnico-adm',
    {
      count: 70,
      ranges: [
        [1, 30, 2],
        [31, 50, 1],
        [51, 70, 2],
      ],
      sources: [
        {
          url: 'https://repositorio.enap.gov.br/items/f03ef47a-0720-497f-a11f-3ebd169bce2a/full',
          section: 'ESAF 5/2014, itens 9.2 e 10.3',
        },
      ],
    },
  ],
  [
    '2014-receita-federal-auditor-fiscal-prova-01',
    {
      count: 70,
      sources: [
        {
          url: 'https://repositorio.enap.gov.br/items/068aadb2-8e7b-48b8-b1de-4b843cf436b5/full',
          section: 'ESAF 18/2014, itens 9.2 e 11.1, alínea c',
        },
      ],
    },
  ],
  [
    '2026-al-rs-administracao',
    {
      count: 30,
      ranges: [
        [1, 10, 5],
        [11, 20, 3],
        [21, 30, 2],
      ],
      sources: [
        {
          url: 'https://concursos-publicacoes.s3.amazonaws.com/1093/publico/edital_abertura/edital_abertura_109369fb982de506e.pdf?id=6a09d44f57dde',
          section: 'p. 27 e item 8.7.1',
        },
      ],
    },
  ],
  // The local filenames say 2025. Both the cover and key identify the May 2026 exam.
  [
    '2025-mte-curso-formacao-aft',
    {
      count: 60,
      sources: [
        {
          url: 'https://www.iades.com.br/inscricao/upload/1370/202604149190567.pdf',
          section: '1/2026, itens 8.1 a 8.4',
        },
      ],
    },
  ],
  [
    '2025-esp-df-prova-objetiva-tipo-a',
    {
      count: 40,
      correct: 2.5,
      sources: [
        {
          url: 'https://www.iades.com.br/inscricao/upload/1361/20250827193113278.pdf',
          section: '8.2.2 e 10.8',
        },
      ],
    },
  ],
  [
    '2012-inss-tecnico-seguro-social',
    {
      count: 60,
      sources: [
        {
          url: 'https://www.gov.br/previdencia/pt-br/outros/imagens/arquivos/office/4a_111216-112008-699.pdf',
          section: 'p. 3, item 5 e p. 5, item 9',
        },
      ],
    },
  ],
  [
    '2026-ifal-exame-selecao-tecnico-integrado-tipo-1',
    {
      count: 40,
      sources: [
        {
          url: 'https://copeve.ufal.br/sistema/anexos/Instituto%20Federal%20de%20Alagoas%20-%20Exame%20de%20Selecao%202027.1.1%20-%20Tecnico%20Integrado%20ao%20Ensino%20Medio/Edital%20N%2044.2026%20Abertura%20Do%20Exame%20De%20Selecao%20Ifal%202027%20-%20Retificado%20em%2010.11.2026.pdf',
          section: '14.2, 14.3 e 15.2',
        },
      ],
    },
  ],
  [
    '2026-ufal-letras-libras-lingua-portuguesa',
    {
      count: 20,
      correct: 3.5,
      sources: [
        {
          url: 'https://copeve.ufal.br/sistema/anexos/Processo%20Seletivo%20UFAL%202027.1%20-%20Licenciatura%20em%20Letras%20-%20LIBRAS/Edital%2062%20-%202026%20PROGRAD.UFAL%20-%20LIBRAS-UFAL-2027.1%20%28Retif.%2030.11.2026%29.pdf',
          section: '9.55',
        },
      ],
    },
  ],
  [
    '2025-bcb-procap',
    {
      count: 40,
      sources: [
        {
          url: 'https://cdn.cebraspe.org.br/concursos/BCB_24/arquivos/ED_20_BCB_23_RES_FIN_TT_PRIMEIRA_ETAPA_CONV_PROCAP.PDF',
          section: '4.6.7 e 4.7.4',
        },
        {
          url: 'https://cdn.cebraspe.org.br/concursos/BCB_24/arquivos/ED_1_BCB_23_ABERTURA_ATUALIZADO_RET_3.PDF',
          section: '8.12.7.1',
        },
      ],
    },
  ],
  [
    '2025-inss-curso-formacao-3-turma',
    {
      count: 120,
      sources: [
        {
          url: 'https://cdn.cebraspe.org.br/concursos/inss_22/arquivos/ED_53_INSS_22_RES_FINAL_BIO_HETERO_CONV_1CHAMADA_CFP___NOVA_VERSO.PDF',
          section: '5.6.8 e 5.7.1.3',
        },
        {
          url: 'https://cdn.cebraspe.org.br/concursos/INSS_22/arquivos/ED_1_INSS_22_ABERTURA.PDF',
          section: '8.14.7.1',
        },
      ],
    },
  ],
  [
    '2024-tce-pa-auditor-controle-externo-adm-tipo-1',
    {
      count: 100,
      sources: [
        {
          url: 'https://conhecimento.fgv.br/sites/default/files/concursos/edital-tce-pa-01-2024-doe-35803-30-4_0.pdf',
          section: '9.7.6 e 14.2.4',
        },
      ],
    },
  ],
  [
    '2025-mpu-analista-arquivologia-tipo-1',
    {
      count: 80,
      sources: [
        {
          url: 'https://conhecimento.fgv.br/sites/default/files/concursos/edital-mpu_01.08_retificado.pdf',
          section: '11.1, 11.3 e 19.3.4',
        },
      ],
    },
  ],
  ['2023-banco-do-brasil-agente-comercial-prova-a-gab1', bb],
  ['2023-banco-do-brasil-agente-tecnologia-ti-gab1', bb],
  ['2014-pc-se-agente-policia-judiciaria', pcSE],
  ['2014-pc-se-escrivao-substituto', pcSE],
  ['2017-pm-go-aspirante-policia-militar', pmGO],
  ['2017-pm-go-soldado-policia-militar', pmGO],
  [
    '2010-anvisa-tecnico-administrativo',
    {
      count: 80,
      correct: 1.25,
      sources: [
        {
          url: 'https://www.gov.br/anvisa/pt-br/acessoainformacao/servidores/concursos/2010/arquivos/7631json-file-1/%40%40display-file/file',
          section: '9.2.1 e 11.7',
        },
      ],
    },
  ],
  [
    '2013-anvisa-tecnico-administrativo-area-1',
    {
      count: 80,
      ranges: [
        [1, 40, 1],
        [41, 80, 1.5],
      ],
      sources: [
        {
          url: 'https://www.gov.br/anvisa/pt-br/acessoainformacao/servidores/concursos/2013/arquivos/1-edital-ndeg-1-de-18-de-marco-de-2013-anvisa-concurso-publico.pdf/@@display-file/file',
          section: '10.1',
        },
      ],
    },
  ],
  [
    '2026-prefeitura-limoeiro-guarda-municipal-cad01',
    {
      count: 50,
      correct: 2,
      sources: [
        {
          url: 'https://www.upenet.com.br/concursos/2026/26_Guarda_limoeiro/Edital-e-Anexos/Edital_Limoeiro%202026.pdf',
          section: '11.9, 11.10 e 23.8',
        },
      ],
    },
  ],
  [
    '2026-ses-pe-residencia-medica-grupo-01',
    {
      count: 100,
      redistribute: 100,
      sources: [
        {
          url: 'https://www.upenet.com.br/concursos/2026/26_RED_MED_II/Edital-e-Anexos/EDITAL_2026.pdf',
          section: '7.18, 8.6 e 8.8',
        },
      ],
    },
  ],
  [
    '2010-ibge-recenseador-prova-branca-gab1',
    {
      count: 50,
      note: 'IBGE Censo 2010 · Recenseador (Prova Branca · Gabarito 1 · 4 alternativas A–D). Pesos progressivos impressos na capa (1,0 a 4,0 pts; Q37 anulada = +2,0 pts).',
      ranges: [
        [1, 5, 1],
        [6, 10, 2],
        [11, 15, 1.5],
        [16, 20, 2.5],
        [21, 25, 1],
        [26, 30, 2],
        [31, 35, 1],
        [36, 40, 2],
        [41, 45, 3],
        [46, 50, 4],
      ],
      metadata: {
        institution: 'IBGE',
        role: 'Recenseador',
        board: 'Cesgranrio',
        examYear: 2010,
        originalExamDate: 'Maio/2010',
        bookletVersion: 'Prova Branca · Gabarito 1',
        disciplines: [
          { name: 'Língua Portuguesa', from: 1, to: 10 },
          { name: 'Matemática', from: 11, to: 20 },
          { name: 'Conhecimentos Gerais', from: 21, to: 30 },
          { name: 'Conhecimentos Técnicos', from: 31, to: 50 },
        ],
        weightsFromCover: true,
      },
      sources: [
        {
          url: 'https://www.cesgranrio.org.br/concursos/evento.aspx?id=ibge0210',
          section: 'Capa da prova (item 01-a) e Edital IBGE Censo 2010',
        },
      ],
    },
  ],
  [
    '2022-campinas-agente-educacao-infantil-v4',
    {
      count: 50,
      note: 'Parte objetiva (50 questões · máx. 90 pontos): Português 1–10 (peso 2), Matemática 11–20 (peso 1) e Conhecimentos Específicos 21–50 (peso 2). As 2 questões dissertativas (10 pontos) ficam fora da nota objetiva.',
      ranges: [
        [1, 10, 2],
        [11, 20, 1],
        [21, 50, 2],
      ],
      metadata: {
        institution: 'Prefeitura de Campinas',
        role: 'Agente de Educação Infantil',
        board: 'Vunesp',
        examYear: 2022,
        bookletVersion: 'Versão 4',
        disciplines: [
          { name: 'Língua Portuguesa', from: 1, to: 10 },
          { name: 'Matemática', from: 11, to: 20 },
          { name: 'Conhecimentos Específicos', from: 21, to: 50 },
        ],
        weightsFromCover: false,
      },
      sources: [
        {
          url: 'https://www.vunesp.com.br/PCAM2202',
          section: 'Edital nº 01/2022 · Prefeitura de Campinas · Prova Objetiva (PCAM2202)',
        },
      ],
    },
  ],
]);

function matchVerifiedProfileByMetadata(reading: LocalReading): Profile | null {
  const m = reading.metadata;
  if (!m) return null;
  const norm = (s: string | null | undefined) =>
    (s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
  const inst = norm(m.institution);
  const role = norm(m.role);
  const board = norm(m.board);
  if (
    inst === 'PREFEITURA DE SAO PAULO' &&
    role === 'ENFERMAGEM' &&
    board === 'IADES' &&
    m.examYear === 2022 &&
    m.originalExamDate === '27/11/2022' &&
    reading.answers.length === 60 &&
    reading.choices === 'ABCDE' &&
    m.disciplines?.map((d) => `${norm(d.name)}:${d.from}-${d.to}`).join('|') ===
      'LINGUA PORTUGUESA:1-10|POLITICAS PUBLICAS DE SAUDE:11-20|CONHECIMENTOS ESPECIFICOS:21-60'
  ) {
    return profiles.get('2023-sao-paulo-residencia-enfermagem-iades') ?? null;
  }
  if (
    inst === 'IBGE' &&
    role.includes('RECENSEADOR') &&
    m.examYear === 2010 &&
    board.includes('CESGRANRIO') &&
    reading.answers.length === 50 &&
    reading.choices === 'ABCD'
  ) {
    return profiles.get('2010-ibge-recenseador-prova-branca-gab1') ?? null;
  }
  if (
    inst.includes('CAMPINAS') &&
    role.includes('EDUCACAO INFANTIL') &&
    m.examYear === 2022 &&
    board.includes('VUNESP') &&
    reading.answers.length === 50 &&
    reading.choices === 'ABCDE'
  ) {
    return profiles.get('2022-campinas-agente-educacao-infantil-v4') ?? null;
  }
  return null;
}

export function resolveLocalRule(reading: LocalReading): {
  rule: ScoringRuleConfig & { divisor?: number };
  sources: Source[];
  note?: string;
  metadata?: Partial<LocalReadingMetadata>;
} | null {
  const profile =
    (reading.id && profiles.get(reading.id)) || matchVerifiedProfileByMetadata(reading);
  if (!profile || profile.count !== reading.answers.length) return null;
  const valid = reading.answers.replaceAll('X', '').length;
  if (!valid) return null;
  const weightRules = profile.ranges?.map(([from, to, weight]) => ({ from, to, weight }));
  const isUniformDefaultWeights =
    reading.weights.length > 0 && reading.weights.every((w) => w === 1);
  if (
    reading.weights.length &&
    !(isUniformDefaultWeights && weightRules && weightRules.length > 0) &&
    reading.weights.some(
      (w, i) => w !== weightRules?.find((r) => r.from <= i + 1 && r.to >= i + 1)?.weight,
    )
  )
    return null;
  // The PE notice rounds each redistributed value to three decimal places first.
  const pointsPerCorrect = profile.redistribute
    ? Math.round((profile.redistribute * 1000) / valid) / 1000
    : (profile.correct ?? 1);
  return {
    sources: profile.sources,
    note: profile.note,
    metadata: profile.metadata,
    rule: {
      divisor: profile.divisor,
      pointsPerCorrect,
      pointsPerWrong: 0,
      pointsPerBlank: 0,
      allowNegativeScore: false,
      voidPolicy: profile.redistribute ? 'EXCLUDE_FROM_TOTAL' : 'AWARD_ALL',
      weightRules,
    },
  };
}
