import { describe, expect, it } from 'vitest';
import { hasErrors, isValidEmail, validateLoginForm, validateRegisterForm } from './validation';

describe('auth form validation', () => {
  it('validates emails and login fields', () => {
    expect(isValidEmail('reader@example.com')).toBe(true);
    expect(isValidEmail('bad@')).toBe(false);
    expect(isValidEmail('no-at.example.com')).toBe(false);

    expect(validateLoginForm({ email: '', password: '' })).toEqual({
      email: '請輸入電郵地址。',
      password: '請輸入密碼。',
    });
    expect(validateLoginForm({ email: 'not-an-email', password: 'secret' }).email).toMatch(
      /電郵地址格式不正確/,
    );
    expect(validateLoginForm({ email: 'reader@example.com', password: 'secret' })).toEqual({});
    expect(hasErrors(validateLoginForm({ email: 'reader@example.com', password: 'secret' }))).toBe(
      false,
    );
  });

  it('validates registration fields including password strength and confirmation', () => {
    const empty = validateRegisterForm({
      displayName: '',
      email: '',
      password: '',
      confirmPassword: '',
    });
    expect(empty).toEqual({
      displayName: '請輸入顯示名稱。',
      email: '請輸入電郵地址。',
      password: '請輸入密碼。',
      confirmPassword: '請再次輸入密碼。',
    });

    expect(
      validateRegisterForm({
        displayName: 'A',
        email: 'bad',
        password: 'short',
        confirmPassword: 'different',
      }),
    ).toMatchObject({
      displayName: expect.stringMatching(/至少需要 2 個字元/),
      email: expect.stringMatching(/格式不正確/),
      password: expect.stringMatching(/至少需要 8 個字元/),
      confirmPassword: '兩次輸入的密碼不一致。',
    });

    expect(
      validateRegisterForm({
        displayName: '香港讀者',
        email: 'reader@example.com',
        password: 'onlyletters',
        confirmPassword: 'onlyletters',
      }).password,
    ).toMatch(/英文字母及數字/);

    expect(
      validateRegisterForm({
        displayName: '香港讀者',
        email: 'reader@example.com',
        password: 'reader2026',
        confirmPassword: 'reader2026',
      }),
    ).toEqual({});

    expect(
      validateRegisterForm({
        displayName: 'x'.repeat(41),
        email: 'reader@example.com',
        password: 'reader2026',
        confirmPassword: 'reader2026',
      }).displayName,
    ).toMatch(/不可超過 40/);
  });
});
