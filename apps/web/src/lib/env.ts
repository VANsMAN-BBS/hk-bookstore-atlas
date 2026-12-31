/**
 * Browser-visible configuration only. Vite statically replaces these direct
 * `import.meta.env.VITE_*` reads at build time. Never add a service-role key or
 * database URL here.
 */
export const env = {
  supabaseUrl: (import.meta.env.VITE_SUPABASE_URL ?? '').trim(),
  supabaseAnonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim(),
  googleMapsApiKey: (import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '').trim(),
} as const;

export const isSupabaseConfigured = env.supabaseUrl.length > 0 && env.supabaseAnonKey.length > 0;
export const isGoogleMapsConfigured = env.googleMapsApiKey.length > 0;
