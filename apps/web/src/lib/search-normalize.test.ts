import { describe, expect, it } from 'vitest';
import { expandQueryTerms, normalizeQuery } from './search-normalize';

describe('normalizeQuery', () => {
  it('normalizes Arabic letter variants and strips diacritics', () => {
    expect(normalizeQuery('آيفونْ')).toBe('ايفون');
    expect(normalizeQuery('غسّالة ملابس')).toBe('غساله ملابس');
    expect(normalizeQuery('مُشتَرَى')).toBe('مشتري');
  });
});

describe('expandQueryTerms', () => {
  it('expands common Arabic/English shopping synonyms', () => {
    expect(expandQueryTerms('ايفون')).toContain('iphone');
    expect(expandQueryTerms('iphone')).toContain('ايفون');
    expect(expandQueryTerms('بلايستيشن')).toContain('ps5');
    expect(expandQueryTerms('')).toEqual([]);
  });
});
