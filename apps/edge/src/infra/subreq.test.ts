import { describe, expect, it } from 'vitest';
import { LIMIT, resetSubreq, step, subreqLeft, summary } from './subreq';

describe('subrequest step gate', () => {
  it('runs a job when budget remains and logs it', async () => {
    resetSubreq();
    expect(await step('a', 5, async () => 7)).toBe(7);
    expect(subreqLeft()).toBe(LIMIT);
    expect(summary('t')).toContain('a:0');
  });
  it('skips (never throws) when the budget is below the job need', async () => {
    resetSubreq();
    let ran = false;
    expect(await step('big', LIMIT + 1, async () => { ran = true; return 1; })).toBeUndefined();
    expect(ran).toBe(false);
    expect(summary('t')).toContain('big:skip@0');
  });
  it('a failing job still records its cost and rethrows', async () => {
    resetSubreq();
    await expect(step('x', 1, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(summary('t')).toContain('x:0');
  });
});
