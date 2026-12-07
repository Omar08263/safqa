import { describe, expect, it } from 'vitest';
import { agentCard, maskExternalAgent } from './a2a';
import { OPEN_MODEL, PRESETS } from './providers';

describe('Safqa Nexus OS — A2A & GitHub Models', () => {
  it('publishes a valid A2A Agent Card with MCP & Hub extensions', () => {
    const card = agentCard('https://safqa-api.safqaeg.workers.dev');
    expect(card.name).toBe('Safqa Nexus OS');
    expect(card.url).toBe('https://safqa-api.safqaeg.workers.dev/a2a');
    expect(card.extensions.mcp.url).toBe('https://safqa-api.safqaeg.workers.dev/mcp');
    expect(card.skills.length).toBeGreaterThanOrEqual(5);
    expect(card.authentication.schemes).toContain('Bearer');
  });

  it('masks external agent tokens before exposing state to the Hub', () => {
    const masked = maskExternalAgent({
      id: 'ext_1',
      kind: 'a2a',
      name: 'External Coder',
      url: 'https://agent.example.com/a2a',
      description: 'Remote A2A agent',
      skills: ['code.fix'],
      token: 'enc:v1:secret',
      enabled: true,
      addedAt: '2026-12-07T00:00:00Z',
    });
    expect(masked.hasToken).toBe(true);
    expect('token' in masked).toBe(false);
  });

  it('includes GitHub Models free preset with open-weight models only', () => {
    expect(PRESETS.github.base).toBe('https://models.github.ai/inference');
    expect(PRESETS.github.models.length).toBeGreaterThan(0);
    for (const m of PRESETS.github.models) {
      expect(OPEN_MODEL.test(m)).toBe(true);
    }
  });
});
