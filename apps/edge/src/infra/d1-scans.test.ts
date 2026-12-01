import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audit } from './scan-check';

const here = join(__dirname);
const baseline = JSON.parse(readFileSync(join(here, 'scan-baseline.json'), 'utf8')) as { accepted: { sql: string; why: string }[] };

describe('D1 cron query plans', () => {
  it('no new full-table scans of big tables in cron paths (add an index/LIMIT, memoise, or justify in scan-baseline.json)', () => {
    const { findings, checked } = audit(join(here, '..'), join(here, '../../migrations'));
    expect(checked).toBeGreaterThan(30);
    const known = new Set(baseline.accepted.map((a) => a.sql));
    const fresh = findings.filter((f) => !known.has(f.sql));
    if (fresh.length) console.log(JSON.stringify(fresh, null, 1));
    expect(fresh).toEqual([]);
  });
});
