import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TaxonomyError } from '@/modules/taxonomy/errors';
import { TaxonomyService } from '@/modules/taxonomy/service';
import { createIsolatedTestDatabase } from '@/server/db';
import {
  examQuestions,
  exams,
  questionClassifications,
  topicNodeClosure,
  users,
} from '@/server/db/schema';

describe('Marco 5 — Taxonomia Hierarquica (Profundidade, Ciclos, Duplicidades, Movimentacao, Exclusao e Seguranca)', () => {
  let closeDb: () => Promise<void>;
  let db: Awaited<ReturnType<typeof createIsolatedTestDatabase>>['db'];
  let service: TaxonomyService;
  let userAId: string;
  let userBId: string;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDatabase();
    db = isolated.db;
    closeDb = isolated.close;
    service = new TaxonomyService(db);

    const [uA] = await db
      .insert(users)
      .values({ name: 'Usuario Taxonomia A', email: 'tax-a@example.com' })
      .returning();
    const [uB] = await db
      .insert(users)
      .values({ name: 'Usuario Taxonomia B', email: 'tax-b@example.com' })
      .returning();

    userAId = uA!.id;
    userBId = uB!.id;
  });

  afterAll(async () => {
    await closeDb();
  });

  it('14.1, 14.2 e 14.3 — cria, edita, busca e move arvore com 8 niveis de profundidade (Nivel 0 ate Nivel 7)', async () => {
    const subject = await service.createSubject(userAId, {
      name: 'Direito Previdenciario',
      description: 'Nivel 0 — Raiz da materia',
    });

    // Cria cadeia de 7 niveis de topic_nodes abaixo da materia (Nivel 0 -> Nivel 7)
    const createdNodes: Array<{ id: string; name: string }> = [];
    let currentParentId: string | null = null;

    for (let level = 1; level <= 7; level += 1) {
      const node = await service.createTopicNode(userAId, {
        subjectId: subject.id,
        parentId: currentParentId,
        name: `Nivel ${level} — Ramo Previdenciario`,
        description: `Descricao do nivel ${level}`,
      });
      createdNodes.push({ id: node.id, name: node.name });
      currentParentId = node.id;
    }

    const deepestNode = createdNodes[6]!;
    const detailBeforeEdit = await service.getTopicNodeDetail(userAId, deepestNode.id);

    expect(detailBeforeEdit.depth).toBe(7);
    expect(detailBeforeEdit.breadcrumb).toHaveLength(8); // Materia (0) + 7 niveis
    expect(detailBeforeEdit.fullPath).toContain('Direito Previdenciario > Nivel 1');
    expect(detailBeforeEdit.fullPath).toContain('Nivel 7 — Ramo Previdenciario');

    // Edita nome e descricao preservando identificador estavel
    const edited = await service.updateTopicNode(userAId, deepestNode.id, {
      name: 'Requisitos de Concessao Profundo',
      description: 'Descricao atualizada no nivel 7',
    });
    expect(edited.id).toBe(deepestNode.id);
    expect(edited.name).toBe('Requisitos de Concessao Profundo');

    // Busca sem acento encontra o no profundo com caminho completo
    const searchResults = await service.searchTaxonomy(userAId, { q: 'concessao profundo' });
    expect(searchResults).toHaveLength(1);
    expect(searchResults[0]?.id).toBe(deepestNode.id);
    expect(searchResults[0]?.depth).toBe(7);
    expect(searchResults[0]?.fullPath).toContain('Requisitos de Concessao Profundo');

    // Arvore completa devolve toda a cadeia de 7 niveis
    const tree = await service.getTaxonomyTree(userAId);
    const subjNode = tree.find((s) => s.id === subject.id);
    expect(subjNode?.topicCount).toBe(7);
  });

  it('14.4 — bloqueia ciclos diretos, indiretos e movimentacoes concorrentes invalidas sem corromper a arvore', async () => {
    const subject = await service.createSubject(userAId, { name: 'Ciclos Teste' });
    const n1 = await service.createTopicNode(userAId, {
      subjectId: subject.id,
      parentId: null,
      name: 'Beneficios',
    });
    const n2 = await service.createTopicNode(userAId, {
      subjectId: subject.id,
      parentId: n1.id,
      name: 'Especies',
    });
    const n3 = await service.createTopicNode(userAId, {
      subjectId: subject.id,
      parentId: n2.id,
      name: 'Salario-familia',
    });

    // Caso 1: pai de si mesmo
    await expect(
      service.moveTopicNode(userAId, n1.id, { targetSubjectId: subject.id, targetParentId: n1.id }),
    ).rejects.toMatchObject({ code: 'CYCLE_DETECTED' });

    // Caso 2: ancestral movido para filho direto
    await expect(
      service.moveTopicNode(userAId, n1.id, { targetSubjectId: subject.id, targetParentId: n2.id }),
    ).rejects.toMatchObject({ code: 'CYCLE_DETECTED' });

    // Caso 3: ciclo indireto (n1 -> n3)
    await expect(
      service.moveTopicNode(userAId, n1.id, { targetSubjectId: subject.id, targetParentId: n3.id }),
    ).rejects.toMatchObject({ code: 'CYCLE_DETECTED' });

    // Concorrencia: dois nos irmaos tentando se mover um para dentro do outro simultaneamente
    const ramoA = await service.createTopicNode(userAId, {
      subjectId: subject.id,
      parentId: null,
      name: 'Ramo A',
    });
    const ramoB = await service.createTopicNode(userAId, {
      subjectId: subject.id,
      parentId: null,
      name: 'Ramo B',
    });

    const settled = await Promise.allSettled([
      service.moveTopicNode(userAId, ramoA.id, {
        targetSubjectId: subject.id,
        targetParentId: ramoB.id,
      }),
      service.moveTopicNode(userAId, ramoB.id, {
        targetSubjectId: subject.id,
        targetParentId: ramoA.id,
      }),
    ]);

    const fulfilledCount = settled.filter((r) => r.status === 'fulfilled').length;
    const rejectedCount = settled.filter((r) => r.status === 'rejected').length;
    // Exatamente um deve concluir e o segundo deve detectar o ciclo criado pela primeira transacao!
    expect(fulfilledCount).toBe(1);
    expect(rejectedCount).toBe(1);

    // Garante ausencia de ciclo na closure table (nao existe par A->B e B->A simultaneamente)
    const abLinks = await db
      .select()
      .from(topicNodeClosure)
      .where(eq(topicNodeClosure.ancestorId, ramoA.id));
    const baLinks = await db
      .select()
      .from(topicNodeClosure)
      .where(eq(topicNodeClosure.ancestorId, ramoB.id));
    const aHasB = abLinks.some((l) => l.descendantId === ramoB.id);
    const bHasA = baLinks.some((l) => l.descendantId === ramoA.id);
    expect(aHasB && bHasA).toBe(false);
  });

  it('14.5 — impede duplicidades por caixa/acentos/espacos no mesmo pai, permite homonimos em pais diferentes e protege concorrencia', async () => {
    const prev = await service.createSubject(userAId, { name: 'Duplicidade Previdenciario' });
    const constSubj = await service.createSubject(userAId, { name: 'Direito Constitucional' });

    // Duplicidade de materia com variacao de caixa/espacos/acento
    await expect(
      service.createSubject(userAId, { name: '  DUPLICIDADE   PREVIDENCIÁRIO ' }),
    ).rejects.toMatchObject({ code: 'DUPLICATE_CATEGORY' });

    const ben = await service.createTopicNode(userAId, {
      subjectId: prev.id,
      parentId: null,
      name: 'Benefícios',
    });
    const dirFund = await service.createTopicNode(userAId, {
      subjectId: constSubj.id,
      parentId: null,
      name: 'Direitos Fundamentais',
    });

    const salMat = await service.createTopicNode(userAId, {
      subjectId: prev.id,
      parentId: ben.id,
      name: 'Salário-maternidade',
    });

    // Variacoes equivalentes no mesmo pai sao rejeitadas indicando o no existente
    for (const variant of [
      'salário-maternidade',
      'SALÁRIO-MATERNIDADE',
      '  Salario-maternidade  ',
    ]) {
      try {
        await service.createTopicNode(userAId, {
          subjectId: prev.id,
          parentId: ben.id,
          name: variant,
        });
        expect.fail(`Deveria ter rejeitado variante duplicada: ${variant}`);
      } catch (error) {
        expect(error).toBeInstanceOf(TaxonomyError);
        const taxErr = error as TaxonomyError;
        expect(taxErr.code).toBe('DUPLICATE_CATEGORY');
        expect(taxErr.meta?.existingNode?.id).toBe(salMat.id);
      }
    }

    // Nomes homonimos em contextos hierarquicos diferentes sao permitidos
    const reqPrev = await service.createTopicNode(userAId, {
      subjectId: prev.id,
      parentId: ben.id,
      name: 'Requisitos',
    });
    const reqConst = await service.createTopicNode(userAId, {
      subjectId: constSubj.id,
      parentId: dirFund.id,
      name: 'Requisitos',
    });
    expect(reqPrev.id).not.toBe(reqConst.id);

    // Tentativas concorrentes de criar a mesma categoria sob o mesmo pai
    const concurrent = await Promise.allSettled([
      service.createTopicNode(userAId, {
        subjectId: prev.id,
        parentId: ben.id,
        name: 'Auxílio-reclusão',
      }),
      service.createTopicNode(userAId, {
        subjectId: prev.id,
        parentId: ben.id,
        name: 'AUXILIO-RECLUSAO',
      }),
    ]);
    expect(concurrent.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(concurrent.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it('14.6 e 14.7 — move subarvore preservando IDs/classificacoes, ordena irmaos e protege exclusao com dependencias', async () => {
    const subjOrigin = await service.createSubject(userAId, { name: 'Materia Origem' });
    const subjTarget = await service.createSubject(userAId, { name: 'Materia Destino' });

    const pai = await service.createTopicNode(userAId, {
      subjectId: subjOrigin.id,
      parentId: null,
      name: 'Custeio',
    });
    const filho = await service.createTopicNode(userAId, {
      subjectId: subjOrigin.id,
      parentId: pai.id,
      name: 'Contribuicoes',
    });
    const neto = await service.createTopicNode(userAId, {
      subjectId: subjOrigin.id,
      parentId: filho.id,
      name: 'Contribuicoes das empresas',
    });
    const irmao2 = await service.createTopicNode(userAId, {
      subjectId: subjOrigin.id,
      parentId: pai.id,
      name: 'Segurados',
    });

    // Ordena irmaos sem alterar parentId
    await service.reorderTopicNodes(userAId, {
      subjectId: subjOrigin.id,
      parentId: pai.id,
      orderedIds: [irmao2.id, filho.id],
    });
    const reorderedChildren = await service.listChildren(userAId, subjOrigin.id, pai.id);
    expect(reorderedChildren.map((c) => c.id)).toEqual([irmao2.id, filho.id]);

    // Vincula uma questao real ao no "neto"
    const [exam] = await db
      .insert(exams)
      .values({ userId: userAId, name: 'Prova Taxonomia', takenAt: '2026-12-18' })
      .returning();
    const [question] = await db
      .insert(examQuestions)
      .values({
        userId: userAId,
        examId: exam!.id,
        questionNumber: 1,
        questionType: 'TRUE_FALSE',
        answerState: 'ANSWERED',
        selectedAnswer: 'TRUE',
        officialAnswer: 'TRUE',
      })
      .returning();

    const [classification] = await db
      .insert(questionClassifications)
      .values({
        userId: userAId,
        examQuestionId: question!.id,
        subjectId: subjOrigin.id,
        topicNodeId: neto.id,
        isPrimary: true,
      })
      .returning();

    // Tenta excluir no com filhos -> bloqueado
    await expect(service.deleteTopicNode(userAId, pai.id)).rejects.toMatchObject({
      code: 'DEPENDENCY_EXISTS',
    });

    // Tenta excluir no com questao classificada -> bloqueado
    await expect(service.deleteTopicNode(userAId, neto.id)).rejects.toMatchObject({
      code: 'DEPENDENCY_EXISTS',
    });

    // Move "filho" (com seu descendente "neto") para a raiz de "subjTarget"
    const moved = await service.moveTopicNode(userAId, filho.id, {
      targetSubjectId: subjTarget.id,
      targetParentId: null,
    });
    expect(moved.id).toBe(filho.id);
    expect(moved.parentId).toBeNull();
    expect(moved.subjectId).toBe(subjTarget.id);

    // Verifica que "neto" acompanhou a subarvore, preservou o UUID e atualizou o caminho completo!
    const netoDetail = await service.getTopicNodeDetail(userAId, neto.id);
    expect(netoDetail.subjectId).toBe(subjTarget.id);
    expect(netoDetail.fullPath).toBe(
      'Materia Destino > Contribuicoes > Contribuicoes das empresas',
    );
    expect(netoDetail.directQuestionCount).toBe(1);

    // Classificacao existente preservou o mesmo ID e o mesmo topicNodeId, atualizando subjectId
    const [reloadedClassification] = await db
      .select()
      .from(questionClassifications)
      .where(eq(questionClassifications.id, classification!.id))
      .limit(1);
    expect(reloadedClassification?.topicNodeId).toBe(neto.id);
    expect(reloadedClassification?.subjectId).toBe(subjTarget.id);

    // Desativar no preserva historico e bloqueia criacao de novo filho sob ele
    await service.updateTopicNode(userAId, neto.id, { isActive: false });
    await expect(
      service.createTopicNode(userAId, {
        subjectId: subjTarget.id,
        parentId: neto.id,
        name: 'Subitem sob inativo',
      }),
    ).rejects.toMatchObject({ code: 'INACTIVE_TARGET' });

    // Excluir folha vazia (irmao2) funciona com seguranca
    const deleted = await service.deleteTopicNode(userAId, irmao2.id);
    expect(deleted.deletedId).toBe(irmao2.id);
  });

  it('14.8 — isolamento multi-tenant impede Usuario B de ler, criar, editar, mover ou excluir taxonomia do Usuario A', async () => {
    const subjA = await service.createSubject(userAId, { name: 'Materia Exclusiva de A' });
    const nodeA = await service.createTopicNode(userAId, {
      subjectId: subjA.id,
      parentId: null,
      name: 'Assunto Secreto de A',
    });

    // B nao enxerga nada de A na arvore nem na busca
    const treeB = await service.getTaxonomyTree(userBId);
    expect(treeB.some((s) => s.id === subjA.id)).toBe(false);

    const searchB = await service.searchTaxonomy(userBId, { q: 'Secreto' });
    expect(searchB).toHaveLength(0);

    // B nao consegue consultar detalhe, criar filho, editar, mover ou excluir manipulando UUIDs de A
    await expect(service.getTopicNodeDetail(userBId, nodeA.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      service.createTopicNode(userBId, {
        subjectId: subjA.id,
        parentId: nodeA.id,
        name: 'Invasao',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.updateTopicNode(userBId, nodeA.id, { name: 'Alterado por B' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      service.moveTopicNode(userBId, nodeA.id, {
        targetSubjectId: subjA.id,
        targetParentId: null,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.deleteTopicNode(userBId, nodeA.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.deleteSubject(userBId, subjA.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
