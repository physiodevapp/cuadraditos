// Genera la demo pública en demo-dist/ (la publica .github/workflows/demo.yml en GitHub Pages:
// https://edugamboa.com/cuadraditos/). No toca public/ ni el Worker: copia la PWA y le hace unos cambios para que
// funcione como página estática en una subcarpeta, con la API simulada de tools/demo-api.js y las reglas de
// src/rules.js. Sin service worker, sin avisos y sin instalación. Uso: node tools/demo.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = root + 'demo-dist/';
const read = (p) => readFileSync(root + p, 'utf8');

// Cada cambio tiene que aplicarse exactamente una vez: si la app cambia y alguno deja de encajar, la demo no se genera
function swap(html, from, to) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`demo: «${from}» aparece ${n} veces en public/index.html (se esperaba 1)`);
  return html.replace(from, () => to);
}

const rules = read('src/rules.js').replace(/^export /gm, '');
const shim = `<meta name="robots" content="noindex">\n<script>\n{\n${rules}\n${read('tools/demo-api.js')}\n}\n</script>`;

let html = read('public/index.html');
html = swap(html, '<meta charset="utf-8">', '<meta charset="utf-8">\n' + shim);
html = swap(html, '<link rel="manifest" href="/manifest.json">\n', '');
html = swap(html, '<link rel="icon" href="/icon-192.png">', '<link rel="icon" href="icon-192.png">');
html = swap(html, '<link rel="apple-touch-icon" href="/icon-192.png">', '<link rel="apple-touch-icon" href="icon-192.png">');
html = swap(html, "navigator.serviceWorker.register('/sw.js').catch(()=>{});", '');
html = swap(html, 'const pushOK=()=>', 'const pushOK=()=>false&&');
html = swap(html, "'Sincronizado · v'+VERSION", "'Demo con datos de ejemplo · v'+VERSION");
html = swap(html, "history.replaceState(null,'','/')", "history.replaceState(null,'',location.pathname)");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(out + 'index.html', html);
copyFileSync(root + 'public/icon-192.png', out + 'icon-192.png');
console.log('Demo generada en demo-dist/');
