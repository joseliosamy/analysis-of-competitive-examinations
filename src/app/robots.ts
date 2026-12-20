import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/dashboard',
          '/subjects',
          '/exams',
          '/imports',
          '/history',
          '/taxonomy',
          '/settings',
          '/api/',
        ],
      },
    ],
  };
}
