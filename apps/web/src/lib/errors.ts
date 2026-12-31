export function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error) {
    return error;
  }
  return '發生未知錯誤，請稍後再試。';
}

/** Translate common Supabase Auth errors while keeping an honest fallback. */
export function friendlyAuthError(message: string | undefined | null): string {
  const raw = (message ?? '').trim();
  const lower = raw.toLowerCase();
  if (!raw) {
    return '未能完成認證，請稍後再試。';
  }
  if (lower.includes('invalid login credentials')) {
    return '電郵或密碼不正確。';
  }
  if (lower.includes('email not confirmed')) {
    return '請先點擊驗證電郵中的連結，然後再登入。';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return '此電郵已經註冊，請直接登入。';
  }
  if (lower.includes('password should be at least') || lower.includes('password is too short')) {
    return '密碼長度不足，請使用至少 8 個字元。';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return '嘗試次數過於頻繁，請稍後再試。';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return '未能連接認證服務，請檢查網絡後再試。';
  }
  return `未能完成操作：${raw}`;
}
