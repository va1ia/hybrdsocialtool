import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
const directory = resolve(root, 'pages-dist');
const apiOrigin = new URL(process.env.HYBRD_API_ORIGIN || 'https://hybrd-social-studio.cocoon-stora-7868.chatgpt.site').origin;
if (!apiOrigin.startsWith('https://')) throw new Error('The deployed API must use HTTPS.');
const names = ['app.js', 'model.js', 'render.js', 'storage.js', 'paths.js', 'video.js', 'logo-animation.js'];
const sources = await Promise.all(names.map(name => readFile(resolve(root, 'src', name), 'utf8')));
const html = await readFile(resolve(root, 'public/index.html'), 'utf8');
const styles = await readFile(resolve(root, 'public/style.css'), 'utf8');
const version = createHash('sha256').update(html + styles + sources.join('\n') + apiOrigin).digest('hex').slice(0, 12);
await rm(directory, { recursive: true, force: true });
await cp(resolve(root, 'public'), directory, { recursive: true });
await mkdir(resolve(directory, 'src'), { recursive: true });
for (let index = 0; index < names.length; index++) {
  const source = sources[index].replace(/from (['"])(\.\/[^'"]+\.js)\1/g, (_, quote, path) => `from ${quote}${path}?v=${version}${quote}`);
  await writeFile(resolve(directory, 'src', names[index]), source);
}
const entry = html.replace(/(src|href)="(\.\/(?:src\/app\.js|style\.css|config\.js))"/g, `$1="$2?v=${version}"`)
  .replace('</head>', `<meta name="hybrd-build" content="${version}">\n</head>`);
await writeFile(resolve(directory, 'index.html'), entry);
await writeFile(resolve(directory, 'config.js'), '// Public API origin; no service credentials.\nwindow.HYBRD_CONFIG = ' + JSON.stringify({ apiOrigin }) + ';\n');
await writeFile(resolve(directory, '.nojekyll'), '');
console.log(`Built GitHub Pages frontend ${version} in pages-dist/. API: ${apiOrigin}`);
