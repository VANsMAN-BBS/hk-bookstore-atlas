import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, isSupabaseConfigured } from './env';

let browserClient: SupabaseClient | null = null;

/**
 * Lazily create the single browser Supabase client using the publishable key.
 * It is used for public data reads only. Stage 2 removed all in-app account and
 * submission flows (data is submitted through GitHub Issue Forms instead), so
 * the client never persists, refreshes or detects auth sessions in the browser.
 * Returns null when environment variables are absent so the UI can explain the
 * configuration gap instead of pretending to have a backend.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) {
    return null;
  }
  browserClient ??= createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return browserClient;
}

/** Test-only reset hook; production code never calls this. */
export function resetSupabaseClientForTests(): void {
  browserClient = null;
}
