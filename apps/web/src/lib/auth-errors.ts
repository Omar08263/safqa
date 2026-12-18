import { ApiError } from '@safqa/api-client';

export function formatAuthError(
  caught: unknown,
  tr: (ar: string, en: string) => string,
): string {
  const status =
    caught instanceof ApiError
      ? caught.status
      : typeof (caught as { status?: unknown })?.status === 'number'
        ? Number((caught as { status: number }).status)
        : 0;
  const code =
    caught instanceof ApiError
      ? caught.code
      : typeof (caught as { code?: unknown })?.code === 'string'
        ? String((caught as { code: string }).code)
        : '';
  const rawMsg =
    caught instanceof Error && caught.message ? caught.message.trim() : '';

  if (status === 404) {
    return tr('استعادة الباسورد مش متاحة هنا دلوقتي.', 'Password recovery is not available here right now.');
  }
  if (status === 401 || code === 'invalid_credentials') {
    return tr(
      'الإيميل أو الباسورد غلط — اتأكد منهم أو سجّل الدخول بحساب جوجل.',
      'Wrong email or password — check them or continue with Google.',
    );
  }
  if (status === 409 || code === 'email_taken') {
    return tr(
      'الإيميل ده متسجل قبل كده — جرّب تسجّل دخول أو ادخل بحساب جوجل.',
      'This email is already registered — try signing in or use Google.',
    );
  }
  if (status === 423 || code === 'account_locked') {
    return rawMsg || tr(
      'الدخول بالباسورد اتقفل مؤقتاً بسبب محاولات غلط كتير — جرّب بعد شوية أو ادخل بجوجل.',
      'Password sign-in is temporarily locked after too many attempts — try later or use Google.',
    );
  }
  if (status === 429 || code === 'rate_limited') {
    return tr('محاولات كتير في وقت قصير — استنى شوية وجرّب تاني.', 'Too many attempts — wait a moment and try again.');
  }
  if (status === 503 || code === 'budget_limited' || code === 'offline') {
    return tr('السيرفر مشغول دلوقتي — جرّب تاني بعد ثواني.', 'Server is busy right now — please try again in a few seconds.');
  }
  if (
    caught instanceof TypeError ||
    /failed to fetch|networkerror|load failed/i.test(rawMsg)
  ) {
    return tr('مفيش اتصال بالإنترنت — اتأكد من الشبكة وجرّب تاني.', 'Network error — check your connection and try again.');
  }
  if (rawMsg && !/^HTTP \d+$/i.test(rawMsg) && !/^Failed$/i.test(rawMsg)) {
    return rawMsg;
  }
  return tr('حصل خطأ أثناء تسجيل الدخول — جرّب تاني أو ادخل بحساب جوجل.', 'Sign-in failed — please try again or continue with Google.');
}
