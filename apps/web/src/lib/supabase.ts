import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, isSupabaseConfigured } from './env';

let browserClient: SupabaseClient | null = null;

/**
 * Lazily create the single browser Supabase client using the public anon key.
 * Returns null when environment variables are absent so the UI can explain the
 * configuration gap instead of pretending to have a backend.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }
  browserClient ??= createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
  return browserClient;
}

/** Test-only reset hook; production code never calls this. */
export function resetSupabaseClientForTests(): void {
  browserClient = null;
}
