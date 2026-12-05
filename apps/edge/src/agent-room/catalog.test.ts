import { describe, expect, it } from 'vitest';
import { DEFAULT_PERMISSIONS, FEATURES, MAX_DAILY_AI_RUNS, MAX_FEATURES, MAX_TEAM_CONCURRENCY, MAX_TEAM_SIZE, PERMISSIONS, estimateTeamRun, featureEnabled, hasPermission, normalizeAgentKey, safePermissions, validFeaturePatch } from './catalog';

describe('independent agent room policy catalog', () => {
  it('keeps the requested 80-feature inventory below the hard 150-feature cap', () => {
    expect(FEATURES).toHaveLength(80);
    expect(FEATURES.length).toBeLessThanOrEqual(MAX_FEATURES);
    expect(new Set(FEATURES.map((x) => x.id)).size).toBe(FEATURES.length);
    expect(FEATURES.filter((x) => x.status === 'ready').length).toBeGreaterThan(20);
  });
  it('defines exactly 20 additional permissions and defaults to least privilege', () => {
    expect(PERMISSIONS).toHaveLength(20);
    expect(Object.keys(DEFAULT_PERMISSIONS)).toHaveLength(20);
    expect(hasPermission(DEFAULT_PERMISSIONS, 'messages.read')).toBe(true);
    expect(hasPermission(DEFAULT_PERMISSIONS, 'messages.send')).toBe(false);
    expect(hasPermission(DEFAULT_PERMISSIONS, 'github.merge')).toBe(false);
    expect(hasPermission(safePermissions({ 'messages.send': true, unknown: true }), 'messages.send')).toBe(true);
    expect(hasPermission(safePermissions({ unknown: true }), 'permissions.manage')).toBe(false);
  });
  it('allows updates only to implemented, explicitly toggleable features', () => {
    expect(featureEnabled({}, 'tasks.task-board')).toBe(true);
    expect(featureEnabled({ 'tasks.task-board': false }, 'tasks.task-board')).toBe(false);
    expect(validFeaturePatch({ id: 'tasks.task-board', enabled: false })).toEqual({ id: 'tasks.task-board', enabled: false });
    expect(validFeaturePatch({ id: 'github.pr-drafts', enabled: true })).toBeNull();
    expect(validFeaturePatch({ id: 'room.agent-only', enabled: false })).toBeNull();
  });
  it('normalizes invitation identities without allowing whitespace or markup', () => {
    expect(normalizeAgentKey('  Cue / Muse  ')).toBe('cue-muse');
    expect(normalizeAgentKey('<script>')).toBe('script');
  });
  it('keeps DeepSeek usage bounded and reports a transparent per-round upper bound', () => {
    expect(MAX_DAILY_AI_RUNS).toBe(30);
    expect(MAX_TEAM_SIZE).toBe(8);
    expect(MAX_TEAM_CONCURRENCY).toBe(7);
    expect(estimateTeamRun(4)).toEqual({ teamSize: 4, specialistCount: 3, calls: 5, maxOutputTokens: 2750 });
    expect(estimateTeamRun(8)).toEqual({ teamSize: 8, specialistCount: 7, calls: 9, maxOutputTokens: 4750 });
  });
});
