import { and, asc, eq, isNull } from 'drizzle-orm';
import { normalizeTaxonomyLabel } from '@/modules/taxonomy/normalize';
import type { AppDatabase } from '@/server/db';
import { canonicalSubjects, canonicalTopicNodes } from '@/server/db/schema';

export interface SeedTopicNode {
  name: string;
  children?: SeedTopicNode[];
}

export interface SeedSubject {
  name: string;
  topics: SeedTopicNode[];
}

/**
 * Arvore canonica enxuta cobrindo as principais areas de concursos publicos
 * e 100% do edital INSS 2016 (Tecnico do Seguro Social).
 */
export const CANONICAL_TAXONOMY_SEED: SeedSubject[] = [
  {
    name: 'Língua Portuguesa',
    topics: [
      {
        name: 'Compreensão e Interpretação de Textos',
        children: [
          { name: 'Inferência e ideias implícitas' },
          { name: 'Tipologia e gêneros textuais' },
          { name: 'Referenciação e coesão textual' },
        ],
      },
      {
        name: 'Semântica',
        children: [
          { name: 'Sentido próprio e figurado' },
          { name: 'Sinonímia, antonímia e equivalência' },
        ],
      },
      {
        name: 'Morfossintaxe',
        children: [
          { name: 'Concordância verbal e nominal' },
          { name: 'Regência verbal e nominal' },
          { name: 'Crase' },
          { name: 'Pronomes e colocação pronominal' },
          { name: 'Tempos, modos e vozes verbais' },
          { name: 'Orações coordenadas e subordinadas' },
        ],
      },
      { name: 'Pontuação' },
      { name: 'Ortografia e acentuação gráfica' },
      { name: 'Reescrita de frases e equivalência gramatical' },
    ],
  },
  {
    name: 'Redação Oficial',
    topics: [
      { name: 'Princípios da redação oficial' },
      { name: 'Pronomes de tratamento e fechos' },
      { name: 'Padrão Ofício e tipos de expediente' },
    ],
  },
  {
    name: 'Ética no Serviço Público',
    topics: [
      { name: 'Decreto nº 1.171/1994 (Código de Ética Profissional)' },
      { name: 'Decreto nº 6.029/2007 (Sistema de Gestão da Ética)' },
      { name: 'Deveres, vedações e princípios éticos' },
    ],
  },
  {
    name: 'Direito Administrativo',
    topics: [
      { name: 'Princípios da Administração Pública' },
      { name: 'Organização Administrativa (Administração Direta e Indireta)' },
      { name: 'Poderes administrativos' },
      {
        name: 'Atos administrativos',
        children: [
          { name: 'Elementos e atributos' },
          { name: 'Anulação, revogação e convalidação' },
        ],
      },
      { name: 'Agentes públicos e Lei nº 8.112/1990' },
      { name: 'Responsabilidade civil do Estado' },
      { name: 'Serviços públicos' },
      { name: 'Licitações e contratos administrativos' },
      { name: 'Controle da Administração Pública e improbidade' },
    ],
  },
  {
    name: 'Direito Constitucional',
    topics: [
      { name: 'Princípios fundamentais' },
      {
        name: 'Direitos e garantias fundamentais',
        children: [
          { name: 'Direitos e deveres individuais e coletivos' },
          { name: 'Direitos sociais' },
          { name: 'Nacionalidade e direitos políticos' },
        ],
      },
      { name: 'Organização do Estado e da Administração Pública (arts. 37 a 41)' },
      { name: 'Ordem Social e Seguridade Social na CF/88' },
    ],
  },
  {
    name: 'Noções de Informática',
    topics: [
      { name: 'Conceitos de Internet, Intranet e navegadores' },
      { name: 'Segurança da informação (ameaças, backup e criptografia)' },
      { name: 'Correio eletrônico e webmail' },
      { name: 'Sistemas operacionais (Windows e Linux)' },
      { name: 'Suítes de escritório (editor de texto, planilha e apresentação)' },
      { name: 'Computação em nuvem e armazenamento' },
    ],
  },
  {
    name: 'Raciocínio Lógico',
    topics: [
      { name: 'Estruturas lógicas e proposições' },
      { name: 'Lógica de argumentação e tabelas-verdade' },
      { name: 'Equivalências e negações lógicas' },
      { name: 'Operações com conjuntos e diagramas lógicos' },
      { name: 'Análise combinatória e probabilidade' },
      { name: 'Porcentagem e matemática básica' },
    ],
  },
  {
    name: 'Direito Previdenciário',
    topics: [
      { name: 'Princípios e organização da Seguridade Social' },
      {
        name: 'Segurados do RGPS',
        children: [
          { name: 'Empregado, doméstico e trabalhador avulso' },
          { name: 'Contribuinte individual e segurado especial' },
          { name: 'Segurado facultativo' },
          { name: 'Manutenção e perda da qualidade de segurado' },
        ],
      },
      { name: 'Dependentes no RGPS' },
      { name: 'Carência e salário de benefício' },
      {
        name: 'Benefícios em espécie',
        children: [
          { name: 'Aposentadorias' },
          { name: 'Auxílio por incapacidade temporária e auxílio-acidente' },
          { name: 'Salário-família e salário-maternidade' },
          { name: 'Pensão por morte e auxílio-reclusão' },
        ],
      },
      {
        name: 'Custeio da Seguridade Social',
        children: [
          { name: 'Contribuições dos segurados e das empresas' },
          { name: 'Receitas da Seguridade Social e salário de contribuição' },
        ],
      },
      { name: 'Crimes e infrações previdenciárias' },
      { name: 'Competência e organização do INSS' },
    ],
  },
  {
    name: 'Assistência Social',
    topics: [
      { name: 'LOAS (Lei nº 8.742/1993)' },
      { name: 'Benefício de Prestação Continuada (BPC)' },
      { name: 'PNAS, SUAS e CNAS' },
      { name: 'Serviços, programas e projetos socioassistenciais' },
    ],
  },
];

export interface CanonicalCatalogNode {
  id: string;
  subjectId: string;
  subjectName: string;
  topicPath: string[];
  fullPath: string;
}

async function ensureTopicNodeRecursive(
  db: AppDatabase,
  subjectId: string,
  parentId: string | null,
  node: SeedTopicNode,
): Promise<number> {
  const normalizedName = normalizeTaxonomyLabel(node.name);
  const existing = await db
    .select({ id: canonicalTopicNodes.id })
    .from(canonicalTopicNodes)
    .where(
      and(
        eq(canonicalTopicNodes.subjectId, subjectId),
        parentId === null
          ? isNull(canonicalTopicNodes.parentId)
          : eq(canonicalTopicNodes.parentId, parentId),
        eq(canonicalTopicNodes.normalizedName, normalizedName),
      ),
    )
    .limit(1);

  let nodeId = existing[0]?.id;
  let insertedCount = 0;

  if (!nodeId) {
    const [inserted] = await db
      .insert(canonicalTopicNodes)
      .values({
        subjectId,
        parentId,
        name: node.name.trim(),
        normalizedName,
      })
      .returning({ id: canonicalTopicNodes.id });
    nodeId = inserted!.id;
    insertedCount += 1;
  }

  for (const child of node.children ?? []) {
    insertedCount += await ensureTopicNodeRecursive(db, subjectId, nodeId, child);
  }

  return insertedCount;
}

/**
 * Popula de forma idempotente o catalogo taxonomico canonico global.
 */
export async function seedCanonicalTaxonomy(db: AppDatabase): Promise<{
  subjectsInserted: number;
  topicsInserted: number;
}> {
  let subjectsInserted = 0;
  let topicsInserted = 0;

  for (const subj of CANONICAL_TAXONOMY_SEED) {
    const normalizedName = normalizeTaxonomyLabel(subj.name);
    const existing = await db
      .select({ id: canonicalSubjects.id })
      .from(canonicalSubjects)
      .where(eq(canonicalSubjects.normalizedName, normalizedName))
      .limit(1);

    let subjectId = existing[0]?.id;
    if (!subjectId) {
      const [inserted] = await db
        .insert(canonicalSubjects)
        .values({ name: subj.name.trim(), normalizedName })
        .returning({ id: canonicalSubjects.id });
      subjectId = inserted!.id;
      subjectsInserted += 1;
    }

    for (const topic of subj.topics) {
      topicsInserted += await ensureTopicNodeRecursive(db, subjectId, null, topic);
    }
  }

  return { subjectsInserted, topicsInserted };
}

/**
 * Carrega o catalogo canonico completo com caminhos resolvidos.
 */
export async function loadCanonicalTaxonomyCatalog(
  db: AppDatabase,
): Promise<CanonicalCatalogNode[]> {
  const [subjectRows, topicRows] = await Promise.all([
    db.select().from(canonicalSubjects).orderBy(asc(canonicalSubjects.name)),
    db.select().from(canonicalTopicNodes).orderBy(asc(canonicalTopicNodes.name)),
  ]);

  const subjectById = new Map(subjectRows.map((s) => [s.id, s]));
  const topicById = new Map(topicRows.map((t) => [t.id, t]));

  const nodes: CanonicalCatalogNode[] = [];

  for (const topic of topicRows) {
    const subj = subjectById.get(topic.subjectId);
    if (!subj) continue;

    const pathSegments: string[] = [];
    const visited = new Set<string>();
    let cursor: string | null = topic.id;
    while (cursor && !visited.has(cursor) && pathSegments.length < 20) {
      visited.add(cursor);
      const t = topicById.get(cursor);
      if (!t) break;
      pathSegments.unshift(t.name);
      cursor = t.parentId;
    }

    nodes.push({
      id: topic.id,
      subjectId: subj.id,
      subjectName: subj.name,
      topicPath: pathSegments,
      fullPath: `${subj.name} > ${pathSegments.join(' > ')}`,
    });
  }

  return nodes.sort((a, b) => a.fullPath.localeCompare(b.fullPath, 'pt-BR'));
}

/**
 * Faz upsert idempotente de uma materia e caminho de assunto/subassunto no catalogo canonico global.
 * Evita duplicatas por acento, caixa ou espacos extras via `normalizeTaxonomyLabel`.
 */
export async function ensureCanonicalTaxonomyPath(
  db: AppDatabase,
  subjectName: string,
  topicPath: string[],
): Promise<CanonicalCatalogNode> {
  const cleanSubject = subjectName.trim().replace(/\s+/g, ' ') || 'Geral';
  const normalizedSubject = normalizeTaxonomyLabel(cleanSubject);

  const existingSubject = await db
    .select()
    .from(canonicalSubjects)
    .where(eq(canonicalSubjects.normalizedName, normalizedSubject))
    .limit(1);

  let subjectId = existingSubject[0]?.id;
  let resolvedSubjectName = existingSubject[0]?.name ?? cleanSubject;
  if (!subjectId) {
    const [inserted] = await db
      .insert(canonicalSubjects)
      .values({ name: cleanSubject, normalizedName: normalizedSubject })
      .returning();
    subjectId = inserted!.id;
    resolvedSubjectName = inserted!.name;
  }

  const cleanSegments = topicPath
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  if (cleanSegments.length === 0) {
    cleanSegments.push('Geral');
  }

  let parentId: string | null = null;
  let leafId = '';
  const resolvedPath: string[] = [];

  for (const seg of cleanSegments) {
    const normalizedSeg = normalizeTaxonomyLabel(seg);
    const currentParentId: string | null = parentId;
    const existingNode: Array<{ id: string; name: string }> = await db
      .select({ id: canonicalTopicNodes.id, name: canonicalTopicNodes.name })
      .from(canonicalTopicNodes)
      .where(
        and(
          eq(canonicalTopicNodes.subjectId, subjectId),
          currentParentId === null
            ? isNull(canonicalTopicNodes.parentId)
            : eq(canonicalTopicNodes.parentId, currentParentId),
          eq(canonicalTopicNodes.normalizedName, normalizedSeg),
        ),
      )
      .limit(1);

    let nodeId: string | undefined = existingNode[0]?.id;
    let nodeName: string = existingNode[0]?.name ?? seg;
    if (!nodeId) {
      const insertedRows: Array<{ id: string; name: string }> = await db
        .insert(canonicalTopicNodes)
        .values({
          subjectId,
          parentId: currentParentId,
          name: seg,
          normalizedName: normalizedSeg,
        })
        .returning({ id: canonicalTopicNodes.id, name: canonicalTopicNodes.name });
      nodeId = insertedRows[0]!.id;
      nodeName = insertedRows[0]!.name;
    }

    parentId = nodeId;
    leafId = nodeId;
    resolvedPath.push(nodeName);
  }

  return {
    id: leafId,
    subjectId,
    subjectName: resolvedSubjectName,
    topicPath: resolvedPath,
    fullPath: `${resolvedSubjectName} > ${resolvedPath.join(' > ')}`,
  };
}

/**
 * Serializa o catalogo canonico de forma compacta (`id | subject > path`) para economia de tokens.
 */
export function serializeCatalogForPrompt(nodes: CanonicalCatalogNode[]): string {
  return nodes.map((n) => `${n.id} | ${n.fullPath}`).join('\n');
}
