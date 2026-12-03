"""Genera el código para la herramienta execute del MCP de Cloudflare.

El Worker se sube con sus módulos; los archivos de public/ se meten en assets.js y los
iconos se dibujan allí mismo (tools/icons.js), para no tener que copiar PNG en base64.
Uso: python tools/deploy_script.py [--check]   → /home/claude/secrets/deploy.js
"""
import json, sys, os
ROOT = os.path.join(os.path.dirname(__file__), '..')
SRC = {'worker.js': 'src/worker.js', 'push.js': 'src/push.js', 'index.html': 'public/index.html',
       'sw.js': 'public/sw.js', 'manifest.json': 'public/manifest.json'}
lines = lambda t: '[\n' + ',\n'.join(json.dumps(l, ensure_ascii=False) for l in t.split('\n')) + '\n].join("\\n")'
files = '{\n' + ',\n'.join(f'{json.dumps(k)}: {lines(open(os.path.join(ROOT, p)).read())}' for k, p in SRC.items()) + '\n}'
# Clave pública VAPID (la privada solo existe como secreto del Worker: VAPID_PRIVATE_JWK)
pub = 'BGrcKahaWP-xbzNURt0AcQRktmboOFLzYx5MYCR9QOr0FuvCFrjEUPjn9-Ihswp6zavUZNr525Nt2I4OQUrSZ9s'
code = '''async () => {
const F = __FILES__;
const hex = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
const sums = {}; for (const [n, c] of Object.entries(F)) sums[n] = await hex(c);
__ICONS__
const A = {
  "/index.html": { type: "text/html; charset=utf-8", b64: false, body: F["index.html"] },
  "/sw.js": { type: "text/javascript; charset=utf-8", b64: false, body: F["sw.js"] },
  "/manifest.json": { type: "application/manifest+json", b64: false, body: F["manifest.json"] },
};
for (const [p, b] of Object.entries(icons)) A[p] = { type: "image/png", b64: true, body: b };
const assets = "export const ASSETS = " + JSON.stringify(A) + ";\\n";
if (__CHECK__) return { sums, assets: assets.length };
const metadata = { main_module: "worker.js", compatibility_date: "2026-11-01", keep_bindings: ["secret_text"], bindings: [
 { type: "d1", name: "DB", id: "39cfae9b-a392-4d55-ac6e-1274492ccddf" },
 { type: "plain_text", name: "ACCESS_TEAM", text: "lingering-shape-4ff0.cloudflareaccess.com" },
 { type: "plain_text", name: "ACCESS_AUD", text: "8d3bb5e02f808cd5052f87417e5c9b1b4824723cf5fc31f142188a8faed365b5" },
 { type: "plain_text", name: "VAPID_SUBJECT", text: "https://cuadraditos.edugamboa.com" },
 { type: "plain_text", name: "VAPID_PUBLIC", text: "__PUB__" } ], observability: { enabled: true } };
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
for (const n of ["worker.js", "push.js"]) form.append(n, new Blob([F[n]], { type: "application/javascript+module" }), n);
form.append("assets.js", new Blob([assets], { type: "application/javascript+module" }), "assets.js");
const r = await cloudflare.request({ method: "PUT", path: `/accounts/${accountId}/workers/scripts/cuadraditos`, body: form });
return { ok: r.success, etag: r.result?.etag, sums };
}'''
icons_js = open(os.path.join(ROOT, 'tools/icons.js')).read() + '\nconst icons = await makeIcons();'
code = code.replace('__ICONS__', icons_js).replace('__CHECK__', 'true' if '--check' in sys.argv else 'false').replace('__PUB__', pub).replace('__FILES__', files)
open('/home/claude/secrets/deploy.js', 'w').write(code)
import hashlib
print(len(code), {k: hashlib.sha256(open(os.path.join(ROOT, p), 'rb').read()).hexdigest()[:12] for k, p in SRC.items()})
