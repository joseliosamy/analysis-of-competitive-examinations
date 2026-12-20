import { z } from 'zod';

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Informe um nome para a categoria.')
  .max(120, 'O nome deve ter no maximo 120 caracteres.');

const descriptionSchema = z
  .string()
  .trim()
  .max(500, 'A descricao deve ter no maximo 500 caracteres.')
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

const colorTokenSchema = z
  .string()
  .trim()
  .max(32)
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

export const createSubjectSchema = z.object({
  name: nameSchema,
  description: descriptionSchema,
  colorToken: colorTokenSchema,
});

export const updateSubjectSchema = z.object({
  name: nameSchema.optional(),
  description: descriptionSchema,
  colorToken: colorTokenSchema,
  isActive: z.boolean().optional(),
});

export const reorderSubjectsSchema = z.object({
  orderedIds: z.array(z.string().uuid('ID de materia invalido.')).min(1),
});

export const createTopicNodeSchema = z.object({
  subjectId: z.string().uuid('ID de materia invalido.'),
  parentId: z.string().uuid('ID de pai invalido.').nullable().optional().default(null),
  name: nameSchema,
  description: descriptionSchema,
});

export const updateTopicNodeSchema = z.object({
  name: nameSchema.optional(),
  description: descriptionSchema,
  isActive: z.boolean().optional(),
});

export const moveTopicNodeSchema = z.object({
  targetSubjectId: z.string().uuid('ID de materia destino invalido.'),
  targetParentId: z.string().uuid('ID de pai destino invalido.').nullable(),
});

export const reorderTopicNodesSchema = z.object({
  subjectId: z.string().uuid('ID de materia invalido.'),
  parentId: z.string().uuid('ID de pai invalido.').nullable(),
  orderedIds: z.array(z.string().uuid('ID de assunto invalido.')).min(1),
});

export const searchTaxonomyQuerySchema = z.object({
  q: z.string().trim().min(1, 'Informe ao menos 1 caractere para pesquisar.').max(120),
  includeInactive: z.boolean().optional().default(true),
  limit: z.number().int().min(1).max(100).optional().default(30),
});
