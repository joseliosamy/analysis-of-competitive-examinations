import type { SubjectTreeDto, TopicNodeTreeDto } from '@/modules/taxonomy/normalize';
import {
  type AssessmentSummary,
  type EvaluatedQuestionResult,
  summarizeEvaluatedQuestions,
} from './engine';

export interface QuestionClassificationLink {
  questionId: string;
  subjectId: string;
  topicNodeId: string | null;
}

export interface TopicPerformanceNode {
  id: string;
  subjectId: string;
  parentId: string | null;
  name: string;
  depth: number;
  fullPath: string;
  directQuestionCount: number;
  summary: AssessmentSummary;
  children: TopicPerformanceNode[];
}

export interface SubjectPerformanceNode {
  id: string;
  name: string;
  directSubjectOnlyQuestionCount: number;
  summary: AssessmentSummary;
  topics: TopicPerformanceNode[];
}

export interface TaxonomyPerformanceRollup {
  subjects: SubjectPerformanceNode[];
  unclassified: {
    questionIds: string[];
    questionNumbers: number[];
    summary: AssessmentSummary;
  };
}

/**
 * Consolida bottom-up os resultados da prova pela taxonomia hierarquica de profundidade ilimitada (BR-015)
 * sem jamais contar a mesma questao duas vezes em um ancestral e isolando questoes nao classificadas (BR-016).
 */
export function buildTaxonomyPerformanceRollup(params: {
  evaluatedQuestions: EvaluatedQuestionResult[];
  classifications: QuestionClassificationLink[];
  taxonomyTree: SubjectTreeDto[];
  allowNegativeScore: boolean;
}): TaxonomyPerformanceRollup {
  const evaluatedById = new Map<string, EvaluatedQuestionResult>();
  for (const eqItem of params.evaluatedQuestions) {
    evaluatedById.set(eqItem.questionId, eqItem);
  }

  const directByTopicId = new Map<string, Set<string>>();
  const directBySubjectOnlyId = new Map<string, Set<string>>();
  const classifiedQuestionIds = new Set<string>();

  // Indexa nos ativos da arvore para verificar se o vinculo pertence a arvore fornecida
  const knownSubjectIds = new Set<string>();
  const knownTopicIds = new Set<string>();

  function indexNodes(nodes: TopicNodeTreeDto[]) {
    for (const n of nodes) {
      knownTopicIds.add(n.id);
      indexNodes(n.children);
    }
  }
  for (const s of params.taxonomyTree) {
    knownSubjectIds.add(s.id);
    indexNodes(s.children);
  }

  for (const link of params.classifications) {
    if (!evaluatedById.has(link.questionId)) continue;
    if (!knownSubjectIds.has(link.subjectId)) continue;

    if (link.topicNodeId && knownTopicIds.has(link.topicNodeId)) {
      const set = directByTopicId.get(link.topicNodeId) ?? new Set<string>();
      set.add(link.questionId);
      directByTopicId.set(link.topicNodeId, set);
      classifiedQuestionIds.add(link.questionId);
    } else {
      const set = directBySubjectOnlyId.get(link.subjectId) ?? new Set<string>();
      set.add(link.questionId);
      directBySubjectOnlyId.set(link.subjectId, set);
      classifiedQuestionIds.add(link.questionId);
    }
  }

  function mapIdsToEvaluated(ids: Iterable<string>): EvaluatedQuestionResult[] {
    const list: EvaluatedQuestionResult[] = [];
    for (const id of ids) {
      const item = evaluatedById.get(id);
      if (item) list.push(item);
    }
    list.sort((a, b) => a.questionNumber - b.questionNumber);
    return list;
  }

  function buildTopicRollup(
    node: TopicNodeTreeDto,
    prefixPath: string,
  ): { perfNode: TopicPerformanceNode; subtreeQuestionIds: Set<string> } | null {
    const fullPath = `${prefixPath} > ${node.name}`;
    const directIds = directByTopicId.get(node.id) ?? new Set<string>();
    const subtreeIds = new Set<string>(directIds);

    const childrenPerf: TopicPerformanceNode[] = [];
    for (const child of node.children) {
      const childBuilt = buildTopicRollup(child, fullPath);
      if (childBuilt) {
        childrenPerf.push(childBuilt.perfNode);
        for (const qId of childBuilt.subtreeQuestionIds) {
          subtreeIds.add(qId); // Set garante zero contagem dupla (BR-015)
        }
      }
    }

    if (subtreeIds.size === 0) {
      return null;
    }

    const summary = summarizeEvaluatedQuestions(
      mapIdsToEvaluated(subtreeIds),
      params.allowNegativeScore,
    );

    return {
      perfNode: {
        id: node.id,
        subjectId: node.subjectId,
        parentId: node.parentId,
        name: node.name,
        depth: node.depth,
        fullPath,
        directQuestionCount: directIds.size,
        summary,
        children: childrenPerf,
      },
      subtreeQuestionIds: subtreeIds,
    };
  }

  const subjectNodes: SubjectPerformanceNode[] = [];

  for (const subject of params.taxonomyTree) {
    const directSubjectOnly = directBySubjectOnlyId.get(subject.id) ?? new Set<string>();
    const subjectQuestionIds = new Set<string>(directSubjectOnly);
    const topicPerfNodes: TopicPerformanceNode[] = [];

    for (const topic of subject.children) {
      const built = buildTopicRollup(topic, subject.name);
      if (built) {
        topicPerfNodes.push(built.perfNode);
        for (const qId of built.subtreeQuestionIds) {
          subjectQuestionIds.add(qId); // Set deduplica entre ramos
        }
      }
    }

    if (subjectQuestionIds.size === 0) {
      continue;
    }

    const summary = summarizeEvaluatedQuestions(
      mapIdsToEvaluated(subjectQuestionIds),
      params.allowNegativeScore,
    );

    subjectNodes.push({
      id: subject.id,
      name: subject.name,
      directSubjectOnlyQuestionCount: directSubjectOnly.size,
      summary,
      topics: topicPerfNodes,
    });
  }

  // Questoes nao classificadas isoladas explicitamente (BR-016)
  const unclassifiedEvaluated = params.evaluatedQuestions.filter(
    (q) => !classifiedQuestionIds.has(q.questionId),
  );

  return {
    subjects: subjectNodes,
    unclassified: {
      questionIds: unclassifiedEvaluated.map((q) => q.questionId),
      questionNumbers: unclassifiedEvaluated.map((q) => q.questionNumber),
      summary: summarizeEvaluatedQuestions(unclassifiedEvaluated, params.allowNegativeScore),
    },
  };
}
