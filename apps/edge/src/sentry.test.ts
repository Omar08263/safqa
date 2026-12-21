import { describe, expect, it } from 'vitest';
import { reportEdgeError } from './sentry';

describe('reportEdgeError', () => {
  it('no-ops silently when DSN is unset or invalid', async () => {
    await expect(reportEdgeError(undefined, new Error('boom'))).resolves.toBeUndefined();
    await expect(reportEdgeError('', new Error('boom'))).resolves.toBeUndefined();
    await expect(reportEdgeError('http://insecure.example/1', new Error('boom'))).resolves.toBeUndefined();
    await expect(reportEdgeError('not-a-url', new Error('boom'))).resolves.toBeUndefined();
  });
});
