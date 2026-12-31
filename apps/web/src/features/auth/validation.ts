export interface LoginFormValues {
  email: string;
  password: string;
}

export interface RegisterFormValues {
  displayName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export type FieldErrors<T> = Partial<Record<keyof T, string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

export function validateLoginForm(values: LoginFormValues): FieldErrors<LoginFormValues> {
  const errors: FieldErrors<LoginFormValues> = {};
  if (!values.email.trim()) {
    errors.email = '請輸入電郵地址。';
  } else if (!isValidEmail(values.email)) {
    errors.email = '電郵地址格式不正確，例如 name@example.com。';
  }
  if (!values.password) {
    errors.password = '請輸入密碼。';
  }
  return errors;
}

export function validateRegisterForm(values: RegisterFormValues): FieldErrors<RegisterFormValues> {
  const errors: FieldErrors<RegisterFormValues> = {};

  const name = values.displayName.trim();
  if (!name) {
    errors.displayName = '請輸入顯示名稱。';
  } else if (name.length < 2) {
    errors.displayName = '顯示名稱至少需要 2 個字元。';
  } else if (name.length > 40) {
    errors.displayName = '顯示名稱不可超過 40 個字元。';
  }

  if (!values.email.trim()) {
    errors.email = '請輸入電郵地址。';
  } else if (!isValidEmail(values.email)) {
    errors.email = '電郵地址格式不正確，例如 name@example.com。';
  }

  if (!values.password) {
    errors.password = '請輸入密碼。';
  } else if (values.password.length < 8) {
    errors.password = '密碼至少需要 8 個字元。';
  } else if (!/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) {
    errors.password = '密碼需同時包含英文字母及數字。';
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = '請再次輸入密碼。';
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = '兩次輸入的密碼不一致。';
  }

  return errors;
}

export function hasErrors<T>(errors: FieldErrors<T>): boolean {
  return Object.values(errors).some((message) => typeof message === 'string' && message.length > 0);
}
