// Copia LUZ (tokens, core, tema oslo y los componentes del catálogo que usa la app) a public/luz.
// El tema oslo aún no está publicado en npm: se compila desde una rama de un clon de LUZ.
// Uso: node scripts/vendor-luz.mjs <ruta-al-repo-de-luz> [rama]   (por defecto feat/oslo-theme-and-components)
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [repo, branch = 'feat/oslo-theme-and-components'] = process.argv.slice(2);
if (!repo) {
  console.error('Uso: node scripts/vendor-luz.mjs <ruta-al-repo-de-luz> [rama]');
  process.exit(1);
}
const out = new URL('../public/luz/', import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), 'luz-'));
const sh = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });
try {
  sh('git archive ' + JSON.stringify(branch) + ' | tar x -C ' + JSON.stringify(tmp), repo);
  sh('pnpm install --frozen-lockfile && pnpm tokens:build && pnpm core:build && pnpm catalog:build', tmp);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out + 'components', { recursive: true });
  mkdirSync(out + 'js', { recursive: true });
  const p = (x) => join(tmp, 'packages', x);
  cpSync(p('tokens/dist/luz-tokens.min.css'), out + 'luz-tokens.min.css');
  cpSync(p('tokens/dist/themes/oslo.min.css'), out + 'oslo.min.css');
  cpSync(p('core/dist/luz.min.css'), out + 'luz.min.css');
  for (const c of ['tool', 'choice']) cpSync(p('catalog/dist/components/' + c + '.min.css'), out + 'components/' + c + '.min.css');
  for (const f of readdirSync(p('core/dist'))) if (f.endsWith('.min.js')) cpSync(p('core/dist/' + f), out + 'js/' + f);
  cpSync(join(tmp, 'LICENSE'), out + 'LICENSE.txt');
  writeFileSync(out + 'VERSION.txt', execSync('git rev-parse --short ' + JSON.stringify(branch), { cwd: repo }).toString());
  console.log('LUZ copiado en public/luz desde ' + branch);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
