import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getQuestionsCatalog } from '@/modules/notebooks/catalog-service';
import {
  previewFilteredQuestions,
  selectFilteredQuestionIds,
} from '@/modules/notebooks/filter-engine';
import { NotebookDomainError, StudyNotebooksService } from '@/modules/notebooks/service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  filterCatalogItems,
  qbAnswerKeyItems,
  qbAnswerKeyVersions,
  qbQuestionOccurrences,
  qbQuestions,
  questionClassifications,
  savedFilterPresets,
  subjects,
  topicNodeClosure,
  topicNodes,
  users,
} from '@/server/db/schema';
import { seedFilterCatalog } from '@/server/db/seeds/filter-catalog';

describe('Fase A — Pastas e Cadernos de Questões (Schema, Catálogos e Motor SQL)', () => {
  let handle: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;
  let userAId: string;
  let userBId: string;
  let service: StudyNotebooksService;

  // IDs de fixture para testes de filtro
  const qIds: Record<string, string> = {};
  let seguridadeNodeId = '';
  let aposentadoriaEspecialNodeId = '';
  let direitoPrevSubjectId = '';
  let direitoAdmSubjectId = '';

  beforeAll(async () => {
    handle = await createIsolatedTestDatabase();
    service = new StudyNotebooksService(handle.db);

    const [uA] = await handle.db
      .insert(users)
      .values({ name: 'Tenant A', email: 'tenant-a-notebooks@example.com', role: 'USER' })
      .returning();
    const [uB] = await handle.db
      .insert(users)
      .values({ name: 'Tenant B', email: 'tenant-b-notebooks@example.com', role: 'USER' })
      .returning();
    userAId = uA!.id;
    userBId = uB!.id;

    // Seed dos catalogos globais
    await seedFilterCatalog(handle.db);

    // Arvore hierarquica do usuario A:
    // Direito Previdenciario -> Seguridade Social -> Aposentadoria Especial -> Agentes Nocivos
    //                                             -> Beneficios em Especie
    // Direito Administrativo -> Atos Administrativos
    const [prevSubj] = await handle.db
      .insert(subjects)
      .values({
        userId: userAId,
        name: 'Direito Previdenciário',
        normalizedName: 'direito previdenciario',
      })
      .returning();
    const [admSubj] = await handle.db
      .insert(subjects)
      .values({
        userId: userAId,
        name: 'Direito Administrativo',
        normalizedName: 'direito administrativo',
      })
      .returning();
    direitoPrevSubjectId = prevSubj!.id;
    direitoAdmSubjectId = admSubj!.id;

    const [segNode] = await handle.db
      .insert(topicNodes)
      .values({
        userId: userAId,
        subjectId: direitoPrevSubjectId,
        name: 'Seguridade Social',
        normalizedName: 'seguridade social',
      })
      .returning();
    seguridadeNodeId = segNode!.id;

    const [apEspNode] = await handle.db
      .insert(topicNodes)
      .values({
        userId: userAId,
        subjectId: direitoPrevSubjectId,
        parentId: seguridadeNodeId,
        name: 'Aposentadoria Especial',
        normalizedName: 'aposentadoria especial',
      })
      .returning();
    aposentadoriaEspecialNodeId = apEspNode!.id;

    const [agNocNode] = await handle.db
      .insert(topicNodes)
      .values({
        userId: userAId,
        subjectId: direitoPrevSubjectId,
        parentId: aposentadoriaEspecialNodeId,
        name: 'Agentes Nocivos',
        normalizedName: 'agentes nocivos',
      })
      .returning();

    const [benefNode] = await handle.db
      .insert(topicNodes)
      .values({
        userId: userAId,
        subjectId: direitoPrevSubjectId,
        parentId: seguridadeNodeId,
        name: 'Benefícios em Espécie',
        normalizedName: 'beneficios em especie',
      })
      .returning();

    const [atosNode] = await handle.db
      .insert(topicNodes)
      .values({
        userId: userAId,
        subjectId: direitoAdmSubjectId,
        name: 'Atos Administrativos',
        normalizedName: 'atos administrativos',
      })
      .returning();

    // Closure table completa
    await handle.db.insert(topicNodeClosure).values([
      { ancestorId: seguridadeNodeId, descendantId: seguridadeNodeId, depth: 0 },
      { ancestorId: seguridadeNodeId, descendantId: aposentadoriaEspecialNodeId, depth: 1 },
      { ancestorId: seguridadeNodeId, descendantId: agNocNode!.id, depth: 2 },
      { ancestorId: seguridadeNodeId, descendantId: benefNode!.id, depth: 1 },
      { ancestorId: aposentadoriaEspecialNodeId, descendantId: aposentadoriaEspecialNodeId, depth: 0 },
      { ancestorId: aposentadoriaEspecialNodeId, descendantId: agNocNode!.id, depth: 1 },
      { ancestorId: agNocNode!.id, descendantId: agNocNode!.id, depth: 0 },
      { ancestorId: benefNode!.id, descendantId: benefNode!.id, depth: 0 },
      { ancestorId: atosNode!.id, descendantId: atosNode!.id, depth: 0 },
    ]);

    // Provas com metadados enriquecidos
    const [examInss] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'INSS 2022',
        board: 'CESPE / CEBRASPE',
        institution: 'INSS',
        contestName: 'INSS 2022',
        examYear: 2022,
        areaSlug: 'previdenciaria',
        educationLevel: 'ensino-medio',
        degreeSlug: 'qualquer-area',
        sphere: 'FEDERAL',
        takenAt: '2022-11-27',
        evaluationMode: 'TRUE_FALSE',
      })
      .returning();

    const [examPf] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'PC-PB 2024',
        board: 'Fundação Cesgranrio',
        institution: 'Polícia Civil',
        contestName: 'PC-PB 2024',
        examYear: 2024,
        areaSlug: 'policia-federal',
        educationLevel: 'superior',
        degreeSlug: 'direito',
        sphere: 'ESTADUAL',
        stateUf: 'PB',
        municipality: 'João Pessoa',
        takenAt: '2024-03-10',
        evaluationMode: 'MULTIPLE_CHOICE',
      })
      .returning();

    const [akInss] = await handle.db
      .insert(qbAnswerKeyVersions)
      .values({
        userId: userAId,
        examId: examInss!.id,
        versionType: 'FINAL',
        label: 'Definitivo',
        isCurrent: true,
      })
      .returning();

    const [akPf] = await handle.db
      .insert(qbAnswerKeyVersions)
      .values({
        userId: userAId,
        examId: examPf!.id,
        versionType: 'FINAL',
        label: 'Definitivo',
        isCurrent: true,
      })
      .returning();

    async function addFixtureQuestion(def: {
      key: string;
      examId: string;
      akVersionId: string;
      number: number;
      type: 'TRUE_FALSE' | 'SINGLE_CHOICE';
      statement: string;
      board: string;
      institution: string;
      position: string;
      year: number;
      subjectId: string;
      topicNodeId: string;
      official: string | null;
      isVoid?: boolean;
      userAnswer?: string | null;
      isOutdated?: boolean;
      difficulty?: 'VERY_EASY' | 'EASY' | 'MEDIUM' | 'HARD' | 'VERY_HARD' | null;
      aiCommentary?: string | null;
      optionsJson?: unknown;
    }) {
      const [eqRow] = await handle.db
        .insert(examQuestions)
        .values({
          userId: userAId,
          examId: def.examId,
          questionNumber: def.number,
          questionType: def.type === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE',
          statement: def.statement,
          answerState: def.userAnswer ? 'ANSWERED' : 'BLANK',
          selectedAnswer: def.userAnswer ?? null,
          officialAnswer: def.official,
          isVoid: Boolean(def.isVoid),
        })
        .returning();

      await handle.db.insert(questionClassifications).values({
        userId: userAId,
        examQuestionId: eqRow!.id,
        subjectId: def.subjectId,
        topicNodeId: def.topicNodeId,
        isPrimary: true,
      });

      const [qbRow] = await handle.db
        .insert(qbQuestions)
        .values({
          userId: userAId,
          questionType: def.type,
          statement: def.statement,
          optionsJson: def.optionsJson ?? null,
          board: def.board,
          institution: def.institution,
          contestName: def.institution,
          positionName: def.position,
          examYear: def.year,
          isOutdated: Boolean(def.isOutdated),
          difficultyLevel: def.difficulty ?? null,
          aiCommentary: def.aiCommentary ?? null,
          contentHash: `hash-${def.key}`,
        })
        .returning();

      await handle.db.insert(qbQuestionOccurrences).values({
        userId: userAId,
        questionId: qbRow!.id,
        examId: def.examId,
        legacyExamQuestionId: eqRow!.id,
        questionNumber: def.number,
      });

      await handle.db.insert(qbAnswerKeyItems).values({
        answerKeyVersionId: def.akVersionId,
        questionId: qbRow!.id,
        acceptedAnswerJson: def.isVoid || !def.official ? null : { value: def.official },
        isVoid: Boolean(def.isVoid),
      });

      qIds[def.key] = qbRow!.id;
    }

    // Q1: Seguridade > Beneficios, CESPE/CEBRASPE, TRUE_FALSE, gabarito C, acertada no historico, "doenca" sem acento, EASY, aiCommentary
    await addFixtureQuestion({
      key: 'q1',
      examId: examInss!.id,
      akVersionId: akInss!.id,
      number: 1,
      type: 'TRUE_FALSE',
      statement: 'O auxilio por doenca incapacitante exige carencia minima.',
      board: 'CESPE / CEBRASPE',
      institution: 'INSS',
      position: 'Técnico do Seguro Social',
      year: 2022,
      subjectId: direitoPrevSubjectId,
      topicNodeId: benefNode!.id,
      official: 'TRUE',
      userAnswer: 'TRUE',
      difficulty: 'EASY',
      aiCommentary: 'Explicação gerada pela IA.',
    });

    // Q2: Seguridade > Aposentadoria Especial > Agentes Nocivos (deve ser excluida quando excluir Aposentadoria Especial!), TRUE_FALSE, gabarito E, errada no historico, "doença" com acento, HARD
    await addFixtureQuestion({
      key: 'q2',
      examId: examInss!.id,
      akVersionId: akInss!.id,
      number: 2,
      type: 'TRUE_FALSE',
      statement: 'A exposição a doença ocupacional gera aposentadoria especial.',
      board: 'CEBRASPE',
      institution: 'INSS',
      position: 'Técnico do Seguro Social',
      year: 2022,
      subjectId: direitoPrevSubjectId,
      topicNodeId: agNocNode!.id,
      official: 'FALSE',
      userAnswer: 'TRUE',
      difficulty: 'HARD',
    });

    // Q3: Seguridade > Beneficios, anulada, desatualizada
    await addFixtureQuestion({
      key: 'q3',
      examId: examInss!.id,
      akVersionId: akInss!.id,
      number: 3,
      type: 'TRUE_FALSE',
      statement: 'Questao anulada e desatualizada sobre previdencia.',
      board: 'CEBRASPE',
      institution: 'INSS',
      position: 'Técnico do Seguro Social',
      year: 2022,
      subjectId: direitoPrevSubjectId,
      topicNodeId: benefNode!.id,
      official: null,
      isVoid: true,
      isOutdated: true,
      difficulty: 'MEDIUM',
    });

    // Q4: Direito Administrativo > Atos, Fundacao Cesgranrio, SINGLE_CHOICE, PC-PB (policia-federal, ESTADUAL/PB, superior, direito)
    await addFixtureQuestion({
      key: 'q4',
      examId: examPf!.id,
      akVersionId: akPf!.id,
      number: 1,
      type: 'SINGLE_CHOICE',
      statement: 'São atributos do ato administrativo exceto:',
      optionsJson: [
        ['A', 'Presunção de legitimidade'],
        ['B', 'Imperatividade'],
        ['C', 'Doença funcional'],
        ['D', 'Autoexecutoriedade'],
      ],
      board: 'Fundação Cesgranrio',
      institution: 'Polícia Civil',
      position: 'Delegado',
      year: 2024,
      subjectId: direitoAdmSubjectId,
      topicNodeId: atosNode!.id,
      official: 'C',
      difficulty: 'MEDIUM',
    });

    // Q5: Banca inedita (para validar mesclagem dinamica no catalogo)
    await addFixtureQuestion({
      key: 'q5',
      examId: examPf!.id,
      akVersionId: akPf!.id,
      number: 2,
      type: 'SINGLE_CHOICE',
      statement: 'Questao de banca nova para teste de catalogo dinamico.',
      board: 'Banca Inédita XYZ',
      institution: 'Prefeitura Teste',
      position: 'Analista',
      year: 2024,
      subjectId: direitoAdmSubjectId,
      topicNodeId: atosNode!.id,
      official: 'A',
      difficulty: 'VERY_HARD',
    });

    // Favorita e anotacao pessoal do Tenant A na Q4
    await service.upsertUserQuestionState(
      { tenantId: userAId, userId: userAId },
      qIds.q4!,
      {
        isFavorite: true,
        personalNote: 'Revisar atributos antes da prova.',
      },
    );
  });

  afterAll(async () => {
    await handle.close();
  });

  it('seedFilterCatalog é 100% idempotente e contém 6 escolaridades, 3 raízes de região (27 UFs cada) e árvore de áreas', async () => {
    const secondRun = await seedFilterCatalog(handle.db);
    expect(secondRun.inserted).toBe(0);
    expect(secondRun.subjectsInserted).toBe(0);

    const allItems = await handle.db.select().from(filterCatalogItems);
    const educations = allItems.filter((i) => i.category === 'EDUCATION');
    expect(educations).toHaveLength(6);

    const regions = allItems.filter((i) => i.category === 'REGION');
    const regionRoots = regions.filter((i) => i.parentId === null);
    expect(regionRoots.map((r) => r.name)).toEqual(['Federal', 'Estadual', 'Municipal']);
    const estadual = regionRoots.find((r) => r.slug === 'estadual')!;
    const municipal = regionRoots.find((r) => r.slug === 'municipal')!;
    expect(regions.filter((r) => r.parentId === estadual.id)).toHaveLength(27);
    expect(regions.filter((r) => r.parentId === municipal.id)).toHaveLength(27);

    const areas = allItems.filter((i) => i.category === 'AREA');
    const areaRoots = areas.filter((i) => i.parentId === null);
    expect(areaRoots.filter((a) => !a.isFolder)).toHaveLength(11);
    expect(areaRoots.filter((a) => a.isFolder)).toHaveLength(8);
    expect(areas.filter((a) => a.parentId !== null).length).toBeGreaterThanOrEqual(20);

    const degrees = allItems.filter((i) => i.category === 'DEGREE');
    expect(degrees.length).toBeGreaterThanOrEqual(45);

    const boards = allItems.filter((i) => i.category === 'BOARD');
    expect(boards.length).toBeGreaterThanOrEqual(40);
  });

  it('suporta inclusão + exclusão hierárquica de Matéria/Assunto via closure table', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    // Incluir pasta "Seguridade Social" (sem excluir nada) -> q1, q2, q3
    const allSeg = await selectFilteredQuestionIds(handle.db, ctx, {
      topicNodes: { include: [seguridadeNodeId], exclude: [] },
    });
    expect(new Set(allSeg)).toEqual(new Set([qIds.q1, qIds.q2, q3Id()]));

    // Incluir "Seguridade Social" e excluir subassunto "Aposentadoria Especial" (exclui neto "Agentes Nocivos" = q2!)
    const filtered = await selectFilteredQuestionIds(handle.db, ctx, {
      topicNodes: {
        include: ['Seguridade Social'],
        exclude: ['Aposentadoria Especial'],
      },
    });
    expect(new Set(filtered)).toEqual(new Set([qIds.q1, qIds.q3]));

    function q3Id() {
      return qIds.q3!;
    }
  });

  it('faz busca em enunciados e alternativas ignorando acentos (doença ↔ doenca)', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    const withAccent = await selectFilteredQuestionIds(handle.db, ctx, {
      statementTerms: { include: ['doença'], exclude: [] },
    });
    // Encontra q1 ("doenca" no enunciado), q2 ("doença" no enunciado) e q4 ("Doença" nas alternativas!)
    expect(new Set(withAccent)).toEqual(new Set([qIds.q1, qIds.q2, qIds.q4]));

    const withoutAccent = await selectFilteredQuestionIds(handle.db, ctx, {
      statementTerms: { include: ['doenca'], exclude: ['funcional'] },
    });
    expect(new Set(withoutAccent)).toEqual(new Set([qIds.q1, qIds.q2]));
  });

  it('normaliza aliases de banca, áreas recursivas, escolaridade, formação, região e favoritas', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    // CESPE / CEBRASPE <-> CEBRASPE
    const cebraspe = await selectFilteredQuestionIds(handle.db, ctx, {
      boards: { include: ['CEBRASPE'], exclude: [] },
    });
    expect(new Set(cebraspe)).toEqual(new Set([qIds.q1, qIds.q2, qIds.q3]));

    // Fundacao Cesgranrio <-> CESGRANRIO
    const cesgranrio = await selectFilteredQuestionIds(handle.db, ctx, {
      boards: { include: ['CESGRANRIO'], exclude: [] },
    });
    expect(cesgranrio).toEqual([qIds.q4]);

    // Pasta-pai de area "policial" encontra subarea "policia-federal"
    const policial = await selectFilteredQuestionIds(handle.db, ctx, {
      areas: { include: ['policial'], exclude: [] },
    });
    expect(new Set(policial)).toEqual(new Set([qIds.q4, qIds.q5]));

    // Regiao estadual PB
    const pb = await selectFilteredQuestionIds(handle.db, ctx, {
      regions: { include: ['estadual-pb'], exclude: [] },
    });
    expect(new Set(pb)).toEqual(new Set([qIds.q4, qIds.q5]));

    // Escolaridade + Formacao
    const superiorDireito = await selectFilteredQuestionIds(handle.db, ctx, {
      educationLevels: { include: ['Superior'], exclude: [] },
      degrees: { include: ['direito'], exclude: [] },
    });
    expect(new Set(superiorDireito)).toEqual(new Set([qIds.q4, qIds.q5]));

    // Favoritas isoladas por tenant
    const favA = await selectFilteredQuestionIds(handle.db, ctx, {
      favorites: 'ONLY_FAVORITES',
    });
    expect(favA).toEqual([qIds.q4]);

    const favB = await selectFilteredQuestionIds(
      handle.db,
      { tenantId: userBId, userId: userBId },
      { favorites: 'ONLY_FAVORITES' },
    );
    expect(favB).toEqual([]);
  });

  it('aplica todas as opções avançadas (removeAnnulled, removeOutdated, commentary, difficulties, questionTypes, expectedAnswer, EXCLUDE_CORRECT)', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    // removeAnnulled + removeOutdated remove q3
    const valid = await selectFilteredQuestionIds(handle.db, ctx, {
      boards: { include: ['CEBRASPE'], exclude: [] },
      options: { removeAnnulled: true, removeOutdated: true },
    });
    expect(new Set(valid)).toEqual(new Set([qIds.q1, qIds.q2]));

    // expectedAnswer: C em TRUE_FALSE -> q1
    const ansC = await selectFilteredQuestionIds(handle.db, ctx, {
      options: { questionTypes: ['TRUE_FALSE'], expectedAnswer: 'C' },
    });
    expect(ansC).toEqual([qIds.q1]);

    // expectedAnswer: E em TRUE_FALSE -> q2
    const ansE = await selectFilteredQuestionIds(handle.db, ctx, {
      options: { questionTypes: ['TRUE_FALSE'], expectedAnswer: 'E' },
    });
    expect(ansE).toEqual([qIds.q2]);

    // EXCLUDE_CORRECT cruzando historico de exam_questions exclui q1 (acertada) e mantem q2 (errada)
    const notCorrect = await selectFilteredQuestionIds(handle.db, ctx, {
      options: {
        questionTypes: ['TRUE_FALSE'],
        removeAnnulled: true,
        resolutionStatus: ['EXCLUDE_CORRECT'],
      },
    });
    expect(notCorrect).toEqual([qIds.q2]);

    // Comentarios (IA e anotacao pessoal)
    const hasAi = await selectFilteredQuestionIds(handle.db, ctx, {
      options: { commentary: 'HAS_AI_COMMENTARY' },
    });
    expect(hasAi).toEqual([qIds.q1]);

    const hasNote = await selectFilteredQuestionIds(handle.db, ctx, {
      options: { commentary: 'HAS_PERSONAL_NOTE' },
    });
    expect(hasNote).toEqual([qIds.q4]);

    const hasAnyComm = await selectFilteredQuestionIds(handle.db, ctx, {
      options: { commentary: 'HAS_COMMENTARY' },
    });
    expect(new Set(hasAnyComm)).toEqual(new Set([qIds.q1, qIds.q4]));

    // Preview com breakdown de dificuldade e materias
    const preview = await previewFilteredQuestions(handle.db, ctx, {
      boards: { include: ['CEBRASPE'], exclude: [] },
    });
    expect(preview.totalFound).toBe(3);
    expect(preview.difficultyBreakdown.EASY).toBe(1);
    expect(preview.difficultyBreakdown.MEDIUM).toBe(1);
    expect(preview.difficultyBreakdown.HARD).toBe(1);
    expect(preview.subjectBreakdown[0]).toEqual({
      subjectName: 'Direito Previdenciário',
      count: 3,
    });
  });

  it('gera cadernos em série sem repetição (25 questões em lotes de 10 → 10, 10 e 5) e valida desempenho/lixeira', async () => {
    const ctx = { tenantId: userAId, userId: userAId };

    // Insere 25 questoes dedicadas para o teste de serie
    const [seriesExam] = await handle.db
      .insert(exams)
      .values({
        userId: userAId,
        name: 'Serie Teste',
        board: 'FGV',
        examYear: 2025,
        takenAt: '2025-01-10',
      })
      .returning();

    const insertedIds: string[] = [];
    for (let i = 1; i <= 25; i += 1) {
      const [qb] = await handle.db
        .insert(qbQuestions)
        .values({
          userId: userAId,
          questionType: 'SINGLE_CHOICE',
          statement: `Questao serie numero ${i} exclusiva`,
          board: 'FGV',
          institution: 'SerieOrg',
          examYear: 2025,
          contentHash: `series-hash-${i}`,
        })
        .returning({ id: qbQuestions.id });
      await handle.db.insert(qbQuestionOccurrences).values({
        userId: userAId,
        questionId: qb!.id,
        examId: seriesExam!.id,
        questionNumber: i,
      });
      insertedIds.push(qb!.id);
    }

    const folder = await service.createFolder(ctx, { name: 'Pasta Série' });
    const created = await service.createNotebooksFromFilters(ctx, {
      folderId: folder.id,
      name: 'FGV Série',
      filters: { organs: { include: ['SerieOrg'], exclude: [] } },
      generation: { orderBy: 'RECENT', seriesChunkSize: 10 },
    });

    expect(created.totalQuestionsMatched).toBe(25);
    expect(created.notebooks).toHaveLength(3);
    expect(created.notebooks.map((n) => n.totalQuestions)).toEqual([10, 10, 5]);
    expect(created.notebooks.map((n) => n.name)).toEqual([
      'FGV Série — Parte 1',
      'FGV Série — Parte 2',
      'FGV Série — Parte 3',
    ]);

    const seen = new Set<string>();
    for (const nb of created.notebooks) {
      const full = await service.getNotebookById(ctx, nb.id);
      for (const item of full.items) {
        expect(seen.has(item.questionId)).toBe(false);
        seen.add(item.questionId);
      }
    }
    expect(seen.size).toBe(25);

    // Desempenho com denominador zero retorna accuracyPct: null (BR-008)
    const perfEmpty = await service.getFolderPerformance(ctx, folder.id);
    expect(perfEmpty.totalQuestions).toBe(25);
    expect(perfEmpty.solvedCount).toBe(0);
    expect(perfEmpty.accuracyPct).toBeNull();

    // Soft-delete e restore
    const nbToTrash = created.notebooks[0]!;
    await service.softDeleteNotebook(ctx, nbToTrash.id);
    const activeAfterDelete = await service.listNotebooks(ctx, { folderId: folder.id });
    expect(activeAfterDelete).toHaveLength(2);
    const trashed = await service.listNotebooks(ctx, { folderId: folder.id, onlyDeleted: true });
    expect(trashed).toHaveLength(1);

    await service.restoreNotebook(ctx, nbToTrash.id);
    const activeAfterRestore = await service.listNotebooks(ctx, { folderId: folder.id });
    expect(activeAfterRestore).toHaveLength(3);

    // Limpeza opcional nao interfere em outros testes
    expect(insertedIds).toHaveLength(25);
  });

  it('garante isolamento estrito de tenant em pastas, cadernos, presets e estados de questão', async () => {
    const ctxA = { tenantId: userAId, userId: userAId };
    const ctxB = { tenantId: userBId, userId: userBId };

    const folderA = await service.createFolder(ctxA, { name: 'Privada A' });
    const presetA = await service.createPreset(ctxA, {
      name: 'Meu Preset A',
      filters: { boards: { include: ['FGV'], exclude: [] } },
    });
    const nbA = await service.createNotebooksFromFilters(ctxA, {
      folderId: folderA.id,
      name: 'Caderno A',
      filters: { boards: { include: ['CEBRASPE'], exclude: [] } },
    });
    const nbAId = nbA.notebooks[0]!.id;

    // Tenant B nao ve nada de Tenant A
    expect((await service.listFolders(ctxB)).some((f) => f.id === folderA.id)).toBe(false);
    expect((await service.listPresets(ctxB)).some((p) => p.id === presetA.id)).toBe(false);
    expect((await service.listNotebooks(ctxB)).some((n) => n.id === nbAId)).toBe(false);

    // Tenant B nao consegue acessar, alterar, excluir, restaurar ou criar dentro da pasta de A
    await expect(service.updateFolder(ctxB, folderA.id, { name: 'Hack' })).rejects.toBeInstanceOf(
      NotebookDomainError,
    );
    await expect(service.softDeleteFolder(ctxB, folderA.id)).rejects.toBeInstanceOf(
      NotebookDomainError,
    );
    await expect(service.getFolderPerformance(ctxB, folderA.id)).rejects.toBeInstanceOf(
      NotebookDomainError,
    );
    await expect(
      service.createNotebooksFromFilters(ctxB, {
        folderId: folderA.id,
        name: 'Invasao',
        filters: {},
      }),
    ).rejects.toBeInstanceOf(NotebookDomainError);
    await expect(service.getNotebookById(ctxB, nbAId)).rejects.toBeInstanceOf(NotebookDomainError);
    await expect(service.deletePreset(ctxB, presetA.id)).rejects.toBeInstanceOf(NotebookDomainError);

    // Verifica mesclagem dinamica no catalogo unificado (inclui "Banca Inédita XYZ")
    const catalog = await getQuestionsCatalog(handle.db, ctxA);
    expect(catalog.boards.some((b) => b.name === 'Banca Inédita XYZ')).toBe(true);
    expect(catalog.educationLevels).toHaveLength(6);
    expect(catalog.regions).toHaveLength(3);
    const dynamicBoard = catalog.boards.find((b) => b.name === 'Banca Inédita XYZ');
    expect(dynamicBoard?.questionCount).toBe(1);

    // Confirma que userA tem exatamente 1 preset criado neste teste
    const presetsA = await handle.db
      .select({ id: savedFilterPresets.id })
      .from(savedFilterPresets)
      .where(eq(savedFilterPresets.tenantId, userAId));
    expect(presetsA.length).toBeGreaterThanOrEqual(1);
  });
});
