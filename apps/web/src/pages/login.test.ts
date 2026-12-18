import { ApiError } from '@safqa/api-client';
import { describe, expect, it } from 'vitest';
import { formatAuthError } from '../lib/auth-errors';

const ar = (a: string, _e: string) => a;

describe('formatAuthError', () => {
  it('maps 401 invalid credentials to clear Arabic message', () => {
    const msg = formatAuthError(new ApiError(401, 'invalid_credentials', 'Wrong'), ar);
    expect(msg).toContain('الإيميل أو الباسورد غلط');
  });

  it('maps 409 email_taken to clear Arabic message', () => {
    const msg = formatAuthError(new ApiError(409, 'email_taken', 'Taken'), ar);
    expect(msg).toContain('متسجل قبل كده');
  });

  it('maps 503 budget_limited / offline to server busy message', () => {
    const err = Object.assign(new Error(''), { status: 503, code: 'budget_limited' });
    const msg = formatAuthError(err, ar);
    expect(msg).toContain('السيرفر مشغول دلوقتي');
  });

  it('maps network TypeError to Arabic connectivity message', () => {
    const msg = formatAuthError(new TypeError('Failed to fetch'), ar);
    expect(msg).toContain('مفيش اتصال بالإنترنت');
  });

  it('never returns an empty string for unknown errors', () => {
    expect(formatAuthError(null, ar).length).toBeGreaterThan(10);
    expect(formatAuthError(new Error(''), ar).length).toBeGreaterThan(10);
  });
});
