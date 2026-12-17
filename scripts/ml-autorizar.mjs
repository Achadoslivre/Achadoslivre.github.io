import { spawnSync } from 'node:child_process';
const { ML_CODE, ML_CLIENT_ID, ML_CLIENT_SECRET, ML_REDIRECT_URI, GH_PAT } = process.env;
const resp = await fetch('https://api.mercadolibre.com/oauth/token', {
  method: 'POST',
  headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'authorization_code', client_id: ML_CLIENT_ID, client_secret: ML_CLIENT_SECRET, code: ML_CODE, redirect_uri: ML_REDIRECT_URI }),
});
const tok = await resp.json().catch(() => ({}));
if (!resp.ok || !tok.refresh_token) { console.error('ERRO autorização', resp.status, tok.message || tok.error || ''); process.exit(1); }
const r = spawnSync('gh', ['secret', 'set', 'ML_REFRESH_TOKEN', '--repo', process.env.GITHUB_REPOSITORY], { input: tok.refresh_token, encoding: 'utf8', env: { ...process.env, GH_TOKEN: GH_PAT } });
if (r.status !== 0) { console.error('ERRO guardar segredo', r.stderr); process.exit(1); }
console.log('Autorizado e guardado.');
