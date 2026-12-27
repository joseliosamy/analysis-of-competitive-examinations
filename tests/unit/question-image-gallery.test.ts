import { describe, expect, it } from 'vitest';
import {
  isSafeImageUrl,
  splitQuestionMaterials,
} from '@/components/questoes/notebooks/player/question-image-gallery';
import type { PlayerQuestionMaterialDto } from '@/components/questoes/notebooks/player/player-types';

describe('question-image-gallery helpers', () => {
  it('accepts only https URLs and safe relative paths', () => {
    expect(isSafeImageUrl('https://media.concurso-analytics.dev/questions/cebraspe/q002.webp')).toBe(
      true,
    );
    expect(isSafeImageUrl('  https://cdn.example.com/img.png?v=1  ')).toBe(true);
    expect(isSafeImageUrl('/images/q002.webp')).toBe(true);

    expect(isSafeImageUrl('')).toBe(false);
    expect(isSafeImageUrl('   ')).toBe(false);
    expect(isSafeImageUrl('http://insecure.example.com/q002.webp')).toBe(false);
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeImageUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false);
    expect(isSafeImageUrl('//evil.example.com/q002.webp')).toBe(false);
  });

  it('splits IMAGE_REF materials from textual materials and drops unsafe image URLs', () => {
    const materials: PlayerQuestionMaterialDto[] = [
      {
        id: 'm-text',
        title: 'Texto I',
        materialType: 'TEXT',
        content: 'Leia o trecho abaixo.',
      },
      {
        id: 'm-img-safe',
        title: 'Figura — Questão 2',
        materialType: 'IMAGE_REF',
        content: 'https://pub-123.r2.dev/questions/fgv/prova/q002_abcdef123456.webp',
      },
      {
        id: 'm-img-unsafe',
        title: 'Imagem inválida',
        materialType: 'image_ref',
        content: 'javascript:alert(1)',
      },
      {
        id: 'm-hyp',
        title: 'Caso hipotético',
        materialType: 'HYPOTHETICAL',
        content: 'João é servidor público federal.',
      },
    ];

    const { imageMaterials, textMaterials } = splitQuestionMaterials(materials);
    expect(imageMaterials).toHaveLength(1);
    expect(imageMaterials[0]?.id).toBe('m-img-safe');
    expect(textMaterials.map((m) => m.id)).toEqual(['m-text', 'm-hyp']);
  });
});
