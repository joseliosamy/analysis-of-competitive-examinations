import { describe, expect, it } from 'vitest';
import {
  buildQuestionShortPath,
  decodeQuestionShortCode,
  encodeQuestionShortCode,
  formatQuestionPublicId,
  parseQuestionPublicId,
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

  it('builds the short redirect path /q/<code> for UUIDs and /q/<publicId> for global numeric IDs', () => {
    const path = buildQuestionShortPath(sampleUuid);
    expect(path.startsWith('/q/')).toBe(true);
    expect(path).toHaveLength(25);
    expect(buildQuestionShortPath(100042)).toBe('/q/100042');
    expect(formatQuestionPublicId(100042)).toBe('#100042');
  });

  it('parses valid global numeric public IDs and rejects invalid values', () => {
    expect(parseQuestionPublicId('100042')).toBe(100042);
    expect(parseQuestionPublicId('#100042')).toBe(100042);
    expect(parseQuestionPublicId('0')).toBeNull();
    expect(parseQuestionPublicId('-5')).toBeNull();
    expect(parseQuestionPublicId('abc')).toBeNull();
    expect(parseQuestionPublicId('99999999999')).toBeNull();
  });

  it('returns null for invalid short codes', () => {
    expect(decodeQuestionShortCode('')).toBeNull();
    expect(decodeQuestionShortCode('invalid')).toBeNull();
    expect(decodeQuestionShortCode('not-a-valid-uuid-at-all!')).toBeNull();
  });
});
