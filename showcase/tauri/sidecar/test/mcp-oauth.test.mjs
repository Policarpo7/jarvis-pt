// (adicionado) Conexões com cliente OAuth próprio, como o Google Agenda: a chave secreta do cliente fica no cofre
// (nunca no mcp.json), é entregue ao SDK na hora do login/renovação, e sem login a conexão aparece como
// "precisa entrar" mesmo que o servidor liste as ferramentas para qualquer um. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-mcp-oauth-test-'));
process.env.HOME = TMP; process.env.USERPROFILE = TMP; delete process.env.JARVIS_DATA_DIR;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const { SECRET_MARK, OAUTH_SECRETS, createMcp, mcpSecretName, patchOAuthSecret } = await import('../mcp.mjs');

// patchOAuthSecret: o provedor do gg só conhece o client id; depois do patch ele entrega também o secret.
class FakeProvider {
  constructor(serverName, clientId, stored) { this.serverName = serverName; this.clientId = clientId; this.stored = stored; }
  async clientInformation() { return this.stored ?? (this.clientId ? { client_id: this.clientId } : undefined); }
}
const secretsMap = new Map([['agenda', 's3cr3t']]);
patchOAuthSecret(FakeProvider, secretsMap);
patchOAuthSecret(FakeProvider, secretsMap); // twice: still one wrapper
assert.deepEqual(await new FakeProvider('agenda', 'id-1').clientInformation(), { client_id: 'id-1', client_secret: 's3cr3t' });
assert.deepEqual(await new FakeProvider('outro', 'id-2').clientInformation(), { client_id: 'id-2' }, 'sem secret guardado: como antes');
assert.equal(await new FakeProvider('agenda', undefined).clientInformation(), undefined, 'sem client id: nada muda');
assert.deepEqual(await new FakeProvider('agenda', 'id-1', { client_id: 'id-1', client_secret: 'já' }).clientInformation(), { client_id: 'id-1', client_secret: 'já' }, 'não sobrescreve');
assert.deepEqual(await new FakeProvider('agenda', 'id-1', { client_id: 'dcr-x' }).clientInformation(), { client_id: 'dcr-x' }, 'outro cliente: não recebe o secret');

// A conexão: o servidor responde (lista as ferramentas) mas ainda não há tokens → "needs-login"; o secret vem do cofre.
const seen = [];
let tokens = false;
const fake = {
  async connectAllDetailed(cfgs) { return cfgs.map((c) => { seen.push(c); return { name: c.name, ok: true, toolCount: 1, tools: [{ name: `mcp__${c.name}__list_events`, description: 'x' }] }; }); },
  async login(c, onUrl) { seen.push(['login', c]); onUrl('https://accounts.google.com/o/oauth2/v2/auth?x'); tokens = true; return { ok: true, toolCount: 1 }; },
  async disconnect() {},
};
const kept = new Map();
const secrets = { get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, delete: async (k) => { kept.delete(k); } };
const file = path.join(TMP, 'mcp.json');
fs.writeFileSync(file, JSON.stringify({ mcpServers: { 'google-agenda': { url: 'https://calendarmcp.googleapis.com/mcp/v1self', type: 'http', oauth: { clientId: 'cid.apps.googleusercontent.com', clientSecret: SECRET_MARK }, enabled: true } } }));
const oauthLogin = async (c, onUrl) => { seen.push(['oauthLogin', c]); onUrl('https://accounts.google.com/o/oauth2/v2/auth?x'); tokens = true; return { ok: true }; };
const mcp = createMcp({ file, secrets, manager: fake, paths: {}, hasTokens: async () => tokens, oauthLogin });

await mcp.ready();
assert.equal(mcp.status()[0].state, 'needs-key', 'secret ainda não está no cofre');
assert.equal(seen.length, 0, 'nem tenta conectar sem o secret');

await secrets.set(mcpSecretName('google-agenda', 'oauth:clientSecret'), 'GOCSPX-teste');
await mcp.setEnabled('google-agenda', true);
assert.equal(mcp.status()[0].state, 'needs-login', 'sem tokens: precisa entrar');
assert.deepEqual(seen[0].oauth, { clientId: 'cid.apps.googleusercontent.com' }, 'o gg recebe só o client id');
assert.equal(OAUTH_SECRETS.get('google-agenda'), 'GOCSPX-teste', 'o secret vai pelo mapa, não pela config');
assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))).includes('GOCSPX'), 'secret nunca no arquivo');

let opened = null;
await mcp.login('google-agenda', (u) => { opened = u; });
assert.match(opened, /accounts\.google\.com/);
assert.ok(seen.some((x) => x[0] === 'oauthLogin' && x[1].oauth.clientId === 'cid.apps.googleusercontent.com' && !('clientSecret' in x[1].oauth)), 'login próprio, sem o secret na config');
assert.ok(!seen.some((x) => x[0] === 'login'), 'o login do gg não é usado');
assert.equal(mcp.status()[0].state, 'connected', 'depois do login: conectado');
assert.equal(mcp.status()[0].toolCount, 1);

await mcp.remove('google-agenda');
assert.equal(kept.size, 0, 'remover apaga o secret do cofre');
assert.equal(OAUTH_SECRETS.has('google-agenda'), false);
console.log('mcp oauth ok');

// O login usa o fluxo próprio (não o do gg) e recebe só o client id.
{
  const { withOfflineAccess } = await import('../mcp.mjs');
  const g = new URL(withOfflineAccess('https://accounts.google.com/o/oauth2/v2/auth?client_id=a&scope=b'));
  assert.equal(g.searchParams.get('access_type'), 'offline');
  assert.equal(g.searchParams.get('prompt'), 'consent');
  assert.equal(g.searchParams.get('client_id'), 'a');
  assert.equal(withOfflineAccess('https://linear.app/oauth?x=1'), 'https://linear.app/oauth?x=1', 'outros provedores: igual');
  console.log('offline access ok');
}
