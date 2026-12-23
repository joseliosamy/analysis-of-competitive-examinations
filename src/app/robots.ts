import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/provas',
          '/desempenho',
          '/notas-de-corte',
          '/conta',
          '/dashboard',
          '/subjects',
          '/exams',
          '/imports',
          '/history',
          '/taxonomy',
          '/simulator',
          '/settings',
          '/api/',
        ],
      },
    ],
  };
}
