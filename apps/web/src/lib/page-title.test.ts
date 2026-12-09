import { describe, expect, it } from 'vitest';
import { titleFor } from './page-title';

describe('titleFor', () => {
  it('names listed routes in both languages, tolerating a trailing slash', () => {
    expect(titleFor('/hot', true)).toBe('الصفقات السخنة — صفقة');
    expect(titleFor('/hot/', false)).toBe('Hot deals — Safqa');
  });
  it('leaves self-titled and unknown routes alone', () => {
    expect(titleFor('/p/pf7da23b429d2c886b37c', true)).toBeNull();
    expect(titleFor('/', true)).toBeNull();
    expect(titleFor('/nonexistent', true)).toBeNull();
  });
});
