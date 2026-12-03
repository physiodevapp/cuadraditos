// Ejecuta en local el código de despliegue (tools/deploy_script.py) con un «cloudflare» falso
// y deja en /tmp/up los módulos que se subirían. Así las pruebas usan exactamente lo mismo.
import fs from 'fs';
const s = fs.readFileSync(process.argv[2] || '/home/claude/secrets/deploy.js', 'utf8');
let form;
globalThis.cloudflare = { request: async (o) => { form = o.body; return { success: true, result: {} }; } };
globalThis.accountId = 'local';
const r = await eval('(' + s + ')')();
if (!form) { console.log(r); process.exit(1); }
fs.mkdirSync('/tmp/up', { recursive: true });
for (const [k, v] of form.entries()) if (k !== 'metadata') fs.writeFileSync('/tmp/up/' + k, await v.text());
console.log('módulos en /tmp/up', r.sums);
