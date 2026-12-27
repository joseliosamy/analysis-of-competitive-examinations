import { describe, expect, it } from 'vitest';
import {
  buildQuestionShortPath,
  decodeQuestionShortCode,
  encodeQuestionShortCode,
} from '@/lib/question-short-link';

describe('question-short-link', () => {
  const sampleUuid = '550e8400-e29b-41d4-a716-446655440000';

  it('encodes a UUID into a 22-char URL-safe base64url short code', () => {
    const code = encodeQuestionShortCode(sampleUuid);
    expect(code).toHaveLength(22);
    expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('decodes the short code back to the exact canonical UUID', () => {
    const code = encodeQuestionShortCode(sampleUuid);
    expect(decodeQuestionShortCode(code)).toBe(sampleUuid);
  });

  it('handles uppercase UUIDs and normalizes to lowercase', () => {
    const upper = sampleUuid.toUpperCase();
    const code = encodeQuestionShortCode(upper);
    expect(decodeQuestionShortCode(code)).toBe(sampleUuid);
    expect(decodeQuestionShortCode(upper)).toBe(sampleUuid);
  });

  it('builds the short redirect path /q/<code>', () => {
    const path = buildQuestionShortPath(sampleUuid);
    expect(path.startsWith('/q/')).toBe(true);
    expect(path).toHaveLength(25);
  });

  it('returns null for invalid short codes', () => {
    expect(decodeQuestionShortCode('')).toBeNull();
    expect(decodeQuestionShortCode('invalid')).toBeNull();
    expect(decodeQuestionShortCode('not-a-valid-uuid-at-all!')).toBeNull();
  });
});
