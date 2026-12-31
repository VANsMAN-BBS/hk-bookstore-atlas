// GitHub Pages serves 404.html for unknown paths. Copying the SPA shell there
// lets BrowserRouter resolve deep links such as /bookstores/<slug> on refresh.
// The Vite base is absolute, so assets still load from the project subpath.
import { copyFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

await copyFile(path.join(distDir, 'index.html'), path.join(distDir, '404.html'));
await writeFile(path.join(distDir, '.nojekyll'), '', 'utf8');

console.log('GitHub Pages postbuild: wrote dist/404.html and dist/.nojekyll');
