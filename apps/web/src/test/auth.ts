import { vi } from 'vitest';
import type { User } from '@supabase/supabase-js';
import type { AuthContextValue } from '@/features/auth/AuthProvider';

export function makeTestUser(
  overrides: { id?: string; email?: string; displayName?: string } = {},
): User {
  const id = overrides.id ?? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const email = overrides.email ?? 'reader@example.test';
  return {
    id,
    email,
    app_metadata: {},
    user_metadata: { display_name: overrides.displayName ?? '香港讀者' },
    aud: 'authenticated',
    created_at: '2026-01-01T00:00:00.000Z',
  } as User;
}

export function makeAuthValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: null,
    loading: false,
    configured: true,
    signIn: vi.fn(async () => ({ error: null })),
    signUp: vi.fn(async () => ({ error: null, needsEmailConfirmation: false })),
    signOut: vi.fn(async () => undefined),
    ...overrides,
  };
}
