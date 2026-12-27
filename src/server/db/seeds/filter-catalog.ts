import { and, asc, eq } from 'drizzle-orm';
import { normalizeTaxonomyLabel } from '@/modules/taxonomy/normalize';
import type { AppDatabase } from '@/server/db';
import {
  canonicalSubjects,
  filterCatalogItems,
  type FilterCatalogCategory,
  type FilterCatalogItemRecord,
} from '@/server/db/schema';

export interface CatalogSeedNode {
  name: string;
  slug: string;
  isFolder?: boolean;
  children?: CatalogSeedNode[];
}

export interface BrazilianUfDef {
  uf: string;
  name: string;
}

export function slugifyCatalogLabel(raw: string): string {
  return normalizeTaxonomyLabel(raw)
    .replace(/&/g, ' e ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const BRAZILIAN_UFS: BrazilianUfDef[] = [
  { uf: 'AC', name: 'Acre (AC)' },
  { uf: 'AL', name: 'Alagoas (AL)' },
  { uf: 'AP', name: 'Amapá (AP)' },
  { uf: 'AM', name: 'Amazonas (AM)' },
  { uf: 'BA', name: 'Bahia (BA)' },
  { uf: 'CE', name: 'Ceará (CE)' },
  { uf: 'DF', name: 'Distrito Federal (DF)' },
  { uf: 'ES', name: 'Espírito Santo (ES)' },
  { uf: 'GO', name: 'Goiás (GO)' },
  { uf: 'MA', name: 'Maranhão (MA)' },
  { uf: 'MT', name: 'Mato Grosso (MT)' },
  { uf: 'MS', name: 'Mato Grosso do Sul (MS)' },
  { uf: 'MG', name: 'Minas Gerais (MG)' },
  { uf: 'PA', name: 'Pará (PA)' },
  { uf: 'PB', name: 'Paraíba (PB)' },
  { uf: 'PR', name: 'Paraná (PR)' },
  { uf: 'PE', name: 'Pernambuco (PE)' },
  { uf: 'PI', name: 'Piauí (PI)' },
  { uf: 'RJ', name: 'Rio de Janeiro (RJ)' },
  { uf: 'RN', name: 'Rio Grande do Norte (RN)' },
  { uf: 'RS', name: 'Rio Grande do Sul (RS)' },
  { uf: 'RO', name: 'Rondônia (RO)' },
  { uf: 'RR', name: 'Roraima (RR)' },
  { uf: 'SC', name: 'Santa Catarina (SC)' },
  { uf: 'SP', name: 'São Paulo (SP)' },
  { uf: 'SE', name: 'Sergipe (SE)' },
  { uf: 'TO', name: 'Tocantins (TO)' },
];

export const EDUCATION_CATALOG: CatalogSeedNode[] = [
  { name: 'Ensino Fundamental', slug: 'ensino-fundamental' },
  { name: 'Ensino Médio', slug: 'ensino-medio' },
  { name: 'Superior', slug: 'superior' },
  { name: 'Especialização', slug: 'especializacao' },
  { name: 'Mestrado', slug: 'mestrado' },
  { name: 'Doutorado', slug: 'doutorado' },
];

export const REGION_CATALOG: CatalogSeedNode[] = [
  { name: 'Federal', slug: 'federal', isFolder: false },
  {
    name: 'Estadual',
    slug: 'estadual',
    isFolder: true,
    children: BRAZILIAN_UFS.map((item) => ({
      name: item.name,
      slug: `estadual-${item.uf.toLowerCase()}`,
      isFolder: false,
    })),
  },
  {
    name: 'Municipal',
    slug: 'municipal',
    isFolder: true,
    children: BRAZILIAN_UFS.map((item) => ({
      name: item.name,
      slug: `municipal-${item.uf.toLowerCase()}`,
      isFolder: false,
    })),
  },
];

export const AREA_CATALOG: CatalogSeedNode[] = [
  // 11 folhas
  { name: 'Agências Reguladoras', slug: 'agencias-reguladoras' },
  { name: 'Bancária e Financeira', slug: 'bancaria-e-financeira' },
  { name: 'Conselhos de Fiscalização', slug: 'conselhos-de-fiscalizacao' },
  { name: 'Diplomacia e Comércio Exterior', slug: 'diplomacia-e-comercio-exterior' },
  { name: 'ENEM e Vestibular', slug: 'enem-e-vestibular' },
  { name: 'EP e SEM', slug: 'ep-e-sem' },
  { name: 'Estágio', slug: 'estagio' },
  { name: 'Executivo (geral)', slug: 'executivo-geral' },
  { name: 'Fiscal', slug: 'fiscal' },
  { name: 'Legislativo', slug: 'legislativo' },
  { name: 'Previdenciária', slug: 'previdenciaria' },
  // 8 pastas com subareas
  {
    name: 'Educação',
    slug: 'educacao',
    isFolder: true,
    children: [
      { name: 'Magistério', slug: 'magisterio' },
      { name: 'Técnico-Administrativo', slug: 'tecnico-administrativo' },
    ],
  },
  {
    name: 'Exames de Proficiência e Certificações',
    slug: 'exames-de-proficiencia-e-certificacoes',
    isFolder: true,
    children: [
      { name: 'OAB', slug: 'oab' },
      { name: 'CFC', slug: 'cfc' },
      { name: 'ANBIMA / Certificações', slug: 'anbima-certificacoes' },
    ],
  },
  {
    name: 'Forças Armadas',
    slug: 'forcas-armadas',
    isFolder: true,
    children: [
      { name: 'Exército', slug: 'exercito' },
      { name: 'Marinha', slug: 'marinha' },
      { name: 'Aeronáutica', slug: 'aeronautica' },
    ],
  },
  {
    name: 'Gestão e Controle',
    slug: 'gestao-e-controle',
    isFolder: true,
    children: [
      { name: 'Controle Externo', slug: 'controle-externo' },
      { name: 'Controle Interno', slug: 'controle-interno' },
      { name: 'Gestão Pública', slug: 'gestao-publica' },
    ],
  },
  {
    name: 'Judiciária (Servidores)',
    slug: 'judiciaria-servidores',
    isFolder: true,
    children: [
      { name: 'Tribunais Federais', slug: 'tribunais-federais' },
      { name: 'Tribunais Estaduais', slug: 'tribunais-estaduais' },
      { name: 'Tribunais Eleitorais', slug: 'tribunais-eleitorais' },
      { name: 'Tribunais do Trabalho', slug: 'tribunais-do-trabalho' },
      { name: 'MP / Defensoria', slug: 'mp-defensoria-servidores' },
    ],
  },
  {
    name: 'Jurídica (Autoridades)',
    slug: 'juridica-autoridades',
    isFolder: true,
    children: [
      { name: 'Magistratura', slug: 'magistratura' },
      { name: 'Ministério Público', slug: 'ministerio-publico' },
      { name: 'Defensoria', slug: 'defensoria' },
      { name: 'Advocacia Pública / Procuradorias', slug: 'advocacia-publica-procuradorias' },
    ],
  },
  {
    name: 'Policial',
    slug: 'policial',
    isFolder: true,
    children: [
      { name: 'Polícia Federal', slug: 'policia-federal' },
      { name: 'PRF', slug: 'prf' },
      { name: 'Polícia Civil', slug: 'policia-civil' },
      { name: 'Polícia Militar', slug: 'policia-militar' },
      { name: 'Polícia Penal / Guarda', slug: 'policia-penal-guarda' },
    ],
  },
  {
    name: 'Saúde',
    slug: 'saude',
    isFolder: true,
    children: [
      { name: 'Enfermagem', slug: 'saude-enfermagem' },
      { name: 'Medicina', slug: 'saude-medicina' },
      { name: 'Odontologia', slug: 'saude-odontologia' },
      { name: 'Farmácia', slug: 'saude-farmacia' },
      { name: 'Saúde Pública', slug: 'saude-publica' },
    ],
  },
];

const DEGREE_NAMES: string[] = [
  'Qualquer Área',
  'Administração',
  'Administração Pública',
  'Agronomia',
  'Análise de Infraestrutura',
  'Análise de Sistemas',
  'Análise e Desenvolvimento de Sistemas',
  'Análises Clínicas',
  'Antropologia',
  'Arquitetura de Software',
  'Arquitetura e Urbanismo',
  'Arquivologia',
  'Biblioteconomia',
  'Biologia / Biomedicina',
  'Ciência da Computação',
  'Ciências Atuariais',
  'Ciências Contábeis',
  'Ciências Econômicas',
  'Comunicação Social / Jornalismo',
  'Direito',
  'Educação Física',
  'Enfermagem',
  'Engenharia Ambiental',
  'Engenharia Civil',
  'Engenharia da Computação',
  'Engenharia de Produção',
  'Engenharia Elétrica',
  'Engenharia Mecânica',
  'Estatística',
  'Farmácia',
  'Fisioterapia',
  'Fonoaudiologia',
  'Geografia',
  'Gestão Pública',
  'História',
  'Letras',
  'Matemática',
  'Medicina',
  'Medicina Veterinária',
  'Nutrição',
  'Odontologia',
  'Pedagogia',
  'Psicologia',
  'Química',
  'Redes de Computadores',
  'Relações Internacionais',
  'Segurança da Informação',
  'Serviço Social',
  'Sistemas de Informação',
  'Tecnologia da Informação',
];

export const DEGREE_CATALOG: CatalogSeedNode[] = DEGREE_NAMES.map((name) => ({
  name,
  slug: slugifyCatalogLabel(name),
}));

const BOARD_NAMES: string[] = [
  'CEBRASPE (CESPE)',
  'FGV',
  'FCC',
  'CESGRANRIO',
  'VUNESP',
  'IBFC',
  'Instituto AOCP',
  'IDECAN',
  'Quadrix',
  'Fundatec',
  'Consulplan',
  'Instituto Consulplan',
  'IADES',
  'FEPESE',
  'ACAFE',
  'ADM&TEC',
  'CPCON',
  'FUNCERN',
  'COMPERVE',
  'FADESP',
  'FUNDEP',
  'NC-UFPR',
  'COPESE',
  'CETREDE',
  'IBAM',
  'FUVEST',
  'UNIVIDA',
  'Selecon',
  'Instituto Mais',
  'RBO',
  'OBJETIVA',
  'LEGALLE',
  'FAUEL',
  'INSTITUTO ACCESS',
  'IMPARH',
  'UPENET/IAUPE',
  'NUCEPE',
  'UECE',
  'FAPEC',
  'Ameosc',
  'Amauc',
  'IESES',
  'COPS-UEL',
  'FAPEMS',
  'IBADE',
];

export const BOARD_CATALOG: CatalogSeedNode[] = BOARD_NAMES.map((name) => ({
  name,
  slug: slugifyCatalogLabel(name),
}));

const ALL_CATALOGS: Array<{ category: FilterCatalogCategory; nodes: CatalogSeedNode[] }> = [
  { category: 'EDUCATION', nodes: EDUCATION_CATALOG },
  { category: 'REGION', nodes: REGION_CATALOG },
  { category: 'AREA', nodes: AREA_CATALOG },
  { category: 'DEGREE', nodes: DEGREE_CATALOG },
  { category: 'BOARD', nodes: BOARD_CATALOG },
];

async function upsertNodeList(
  db: AppDatabase,
  category: FilterCatalogCategory,
  nodes: CatalogSeedNode[],
  parentId: string | null,
): Promise<{ inserted: number; total: number }> {
  let inserted = 0;
  let total = 0;

  for (let idx = 0; idx < nodes.length; idx += 1) {
    const node = nodes[idx]!;
    total += 1;

    const insertedRows = await db
      .insert(filterCatalogItems)
      .values({
        category,
        parentId,
        name: node.name,
        slug: node.slug,
        isFolder: Boolean(node.isFolder),
        sortOrder: idx,
      })
      .onConflictDoNothing({
        target: [filterCatalogItems.category, filterCatalogItems.slug],
      })
      .returning({ id: filterCatalogItems.id });

    let nodeId = insertedRows[0]?.id;
    if (nodeId) {
      inserted += 1;
    } else {
      const existingRows = await db
        .select({ id: filterCatalogItems.id })
        .from(filterCatalogItems)
        .where(
          and(eq(filterCatalogItems.category, category), eq(filterCatalogItems.slug, node.slug)),
        )
        .limit(1);
      nodeId = existingRows[0]?.id;
    }

    if (nodeId && node.children && node.children.length > 0) {
      const childRes = await upsertNodeList(db, category, node.children, nodeId);
      inserted += childRes.inserted;
      total += childRes.total;
    }
  }

  return { inserted, total };
}

/**
 * Disciplinas base de concursos publicos garantidas em `canonical_subjects` de forma idempotente,
 * sem alterar `CANONICAL_TAXONOMY_SEED` (que preserva a assercao de 9 materias de regressao INSS 2016).
 */
export const CORE_CONTEST_SUBJECTS_SEED: string[] = [
  'Administração Geral e Pública',
  'AFO e Direito Financeiro',
  'Arquivologia',
  'Atualidades e Conhecimentos Gerais',
  'Auditoria',
  'Conhecimentos Bancários',
  'Contabilidade',
  'Direito Administrativo',
  'Direito Constitucional',
  'Direito Civil',
  'Direito Penal',
  'Direito Processual',
  'Direito Previdenciário',
  'Direito Tributário',
  'Direito do Trabalho',
  'Economia',
  'Estatística',
  'Ética no Serviço Público',
  'Geografia',
  'História',
  'Noções de Informática',
  'Língua Portuguesa',
  'Matemática e Raciocínio Lógico',
  'Legislação Específica e Conhecimentos Técnicos',
];

export async function seedCoreContestSubjects(
  db: AppDatabase,
): Promise<{ subjectsInserted: number; total: number }> {
  let subjectsInserted = 0;

  for (const name of CORE_CONTEST_SUBJECTS_SEED) {
    const normalizedName = normalizeTaxonomyLabel(name);
    const inserted = await db
      .insert(canonicalSubjects)
      .values({ name: name.trim(), normalizedName })
      .onConflictDoNothing({ target: canonicalSubjects.normalizedName })
      .returning({ id: canonicalSubjects.id });
    if (inserted[0]?.id) {
      subjectsInserted += 1;
    }
  }

  return { subjectsInserted, total: CORE_CONTEST_SUBJECTS_SEED.length };
}

/**
 * Popula de forma 100% idempotente a tabela global `filter_catalog_items`
 * e garante as disciplinas base em `canonical_subjects`.
 */
export async function seedFilterCatalog(
  db: AppDatabase,
): Promise<{ inserted: number; total: number; subjectsInserted: number }> {
  let inserted = 0;
  let total = 0;

  for (const group of ALL_CATALOGS) {
    const res = await upsertNodeList(db, group.category, group.nodes, null);
    inserted += res.inserted;
    total += res.total;
  }

  const subjectsRes = await seedCoreContestSubjects(db);

  return { inserted, total, subjectsInserted: subjectsRes.subjectsInserted };
}

/**
 * Bootstrap leve e seguro: roda o seed apenas se a tabela ainda estiver vazia.
 */
export async function ensureFilterCatalogSeeded(db: AppDatabase): Promise<void> {
  const existing = await db
    .select({ id: filterCatalogItems.id })
    .from(filterCatalogItems)
    .limit(1);
  if (existing.length === 0) {
    await seedFilterCatalog(db);
  }
}

export async function loadAllFilterCatalogItems(
  db: AppDatabase,
): Promise<FilterCatalogItemRecord[]> {
  await ensureFilterCatalogSeeded(db);
  return db
    .select()
    .from(filterCatalogItems)
    .orderBy(asc(filterCatalogItems.category), asc(filterCatalogItems.sortOrder));
}
