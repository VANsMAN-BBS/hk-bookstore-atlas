import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

/**
 * Normalize a public base path for Vite / GitHub Pages project sites.
 * "" and "/" both mean the domain root; "repo" becomes "/repo/".
 */
export function normalizeBasePath(rawBase: string | undefined): string {
  const trimmed = (rawBase ?? '').trim();
  if (!trimmed || trimmed === '/') {
    return '/';
  }
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeadingSlash.endsWith('/') ? withLeadingSlash : `${withLeadingSlash}/`;
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Local dev always runs at "/". Production builds default to the GitHub Pages
  // project path and can be overridden with VITE_BASE_PATH (e.g. "/" for a
  // custom domain or local preview).
  const base =
    command === 'build' ? normalizeBasePath(env.VITE_BASE_PATH ?? '/hk-bookstore-atlas/') : '/';

  return {
    base,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      outDir: 'dist',
      target: 'es2022',
      sourcemap: false,
    },
  };
});
