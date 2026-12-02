// Reads Playwright results.json; on failure POSTs an ntfy alert.
// Topic from env NTFY_TOPIC, or file env NTFY_TOPIC_FILE (local VM: ~/workspace/deals-radar/ntfy-topic.txt).
// The topic value is never printed.
import { readFileSync } from 'node:fs';

let topic = process.env.NTFY_TOPIC || '';
if (!topic && process.env.NTFY_TOPIC_FILE) {
  try { topic = readFileSync(process.env.NTFY_TOPIC_FILE, 'utf8').trim(); } catch {}
}
let data;
try { data = JSON.parse(readFileSync(new URL('./results.json', import.meta.url), 'utf8')); }
catch { console.log('no results.json — nothing to notify'); process.exit(0); }

const failed = [];
const walk = (suites) => {
  for (const s of suites || []) {
    for (const spec of s.specs || []) {
      if (!spec.ok) failed.push(spec.title);
    }
    walk(s.suites);
  }
};
walk(data.suites);
const stats = data.stats || {};
console.log(`smoke: ${stats.expected ?? '?'} passed, ${stats.unexpected ?? failed.length} failed`);
if (!failed.length) process.exit(0);
if (!topic) { console.log('failures present but no ntfy topic configured'); process.exit(0); }

const body = `🚨 Safqa ZG smoke FAILED (${failed.length}):\n${failed.slice(0, 8).join('\n')}\n${new Date().toISOString()}`;
try {
  const res = await fetch(`https://ntfy.sh/${topic}`, {
    method: 'POST',
    headers: { Title: 'Safqa Zero Gate smoke failure', Priority: 'urgent', Tags: 'rotating_light' },
    body,
  });
  console.log('ntfy status', res.status);
  if (!res.ok) throw new Error(`ntfy ${res.status}`);
} catch (e) {
  // VM egress blocks ntfy.sh — fall back to the proven InstaBox poster (deals-radar/alert.py).
  console.log('direct ntfy failed, trying InstaBox poster:', e.message);
  const { execFileSync } = await import('node:child_process');
  const { existsSync } = await import('node:fs');
  const poster = '/home/hatch/workspace/deals-radar/alert.py';
  if (existsSync(poster)) {
    const out = execFileSync('python3', [poster, 'Safqa Zero Gate smoke failure', body.replace(/\n/g, ' | ')], { encoding: 'utf8', timeout: 360_000 });
    console.log(out.trim());
  } else {
    console.log('no fallback poster available');
    process.exit(1);
  }
}
