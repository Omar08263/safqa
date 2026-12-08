// Riddles — 30+ Egyptian logic riddles, Arabic normalization, daily rotation.
import { describe, expect, it } from 'vitest';
import { RIDDLES, normalizeAnswer, riddleById, riddleMatches, riddleOfDay } from './riddles';

describe('riddles catalog', () => {
  it('has 30+ unique riddles with answers and alternatives', () => {
    expect(RIDDLES.length).toBeGreaterThanOrEqual(30);
    const ids = new Set(RIDDLES.map((r) => r.id));
    expect(ids.size).toBe(RIDDLES.length);
    for (const r of RIDDLES) {
      expect(r.q.length).toBeGreaterThan(10);
      expect(r.answers.length).toBeGreaterThanOrEqual(1);
      expect(r.answers[0].length).toBeGreaterThanOrEqual(2);
    }
  });
  it('riddleOfDay is deterministic per Cairo date and rotates', () => {
    expect(riddleOfDay('2026-12-08')).toBe(riddleOfDay('2026-12-08'));
    expect(riddleOfDay('2026-12-08').id).not.toBe(riddleOfDay('2026-12-09').id);
    expect(riddleById(riddleOfDay('2026-12-08').id)).toBe(riddleOfDay('2026-12-08'));
  });
});

describe('Arabic normalization', () => {
  it('strips diacritics/tatweel and unifies alef/teh/yeh', () => {
    expect(normalizeAnswer('الْحُفْرَة')).toBe(normalizeAnswer('الحفره'));
    expect(normalizeAnswer('إبرة')).toBe(normalizeAnswer('ابره'));
    expect(normalizeAnswer('الصَّمْت')).toBe('الصمت');
    expect(normalizeAnswer('كـتـاب')).toBe('كتاب');
  });
  it('matches canonical answers and alternatives', () => {
    const r = RIDDLES[0];
    expect(riddleMatches(r, r.answers[0])).toBe(true);
    expect(riddleMatches(r, `  ${r.answers[0]}  `)).toBe(true);
    if (r.answers.length > 1) expect(riddleMatches(r, r.answers[1])).toBe(true);
    expect(riddleMatches(r, 'إجابة غلط تمامًا')).toBe(false);
  });
});
