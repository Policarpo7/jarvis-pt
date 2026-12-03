// (adicionado) Liga o Google Agenda ao Jarvis pelo servidor MCP oficial do Google, de graça.
// Uso: node conectar-google-agenda.mjs <arquivo client_secret_....json baixado do Google Cloud>
// Lê o client id e a chave secreta do arquivo, guarda a chave no cofre do Jarvis (DPAPI no Windows) e cria a
// conexão "google-agenda" no mcp.json. Nada secreto é mostrado na tela nem gravado em texto puro.
// Depois: reabrir o Jarvis e clicar em "Entrar" na conexão (Habilidades → Conexões).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SIDECAR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'showcase', 'tauri', 'sidecar');
const { createSecrets } = await import(pathToFileURL(path.join(SIDECAR, 'secrets.mjs')).href);
const { SECRET_MARK, mcpSecretName } = await import(pathToFileURL(path.join(SIDECAR, 'mcp.mjs')).href);

const NAME = 'google-agenda';
const URL_MCP = 'https://calendarmcp.googleapis.com/mcp/v1self';
// Só agenda e eventos: ler a lista de agendas, ver livre/ocupado, ler e criar/alterar eventos.
const SCOPE = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.freebusy',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.events',
].join(' ');

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('Passe o caminho do arquivo JSON baixado do Google Cloud.'); process.exit(2); }
let j;
try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { console.error('O arquivo não é um JSON válido.'); process.exit(2); }
const c = j.installed ?? j.web;
if (!c?.client_id || !c?.client_secret) { console.error('O arquivo não tem client_id e client_secret (é o JSON do cliente OAuth?).'); process.exit(2); }
const kind = j.installed ? 'app para computador' : 'aplicativo da Web';

const dataDir = process.env.JARVIS_DATA_DIR || path.join(os.homedir(), 'Jarvis', 'Data');
const secrets = createSecrets({ platform: process.platform, dataDir });
await secrets.set(mcpSecretName(NAME, 'oauth:clientSecret'), c.client_secret);
if (await secrets.get(mcpSecretName(NAME, 'oauth:clientSecret')) !== c.client_secret) { console.error('Não consegui guardar a chave no cofre do Jarvis.'); process.exit(1); }

const mcpFile = path.join(dataDir, 'mcp.json');
let cur = { mcpServers: {} };
try { cur = JSON.parse(fs.readFileSync(mcpFile, 'utf8')); cur.mcpServers ??= {}; } catch {}
if (fs.existsSync(mcpFile)) fs.copyFileSync(mcpFile, `${mcpFile}.bak`);
cur.mcpServers[NAME] = { url: URL_MCP, type: 'http', oauth: { clientId: c.client_id, clientSecret: SECRET_MARK, scope: SCOPE }, enabled: true };
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(mcpFile, JSON.stringify(cur, null, 2));

// Um login antigo de outro cliente não serve: some, para o próximo "Entrar" pedir um novo.
const ggAuth = path.join(os.homedir(), '.gg', 'mcp-auth.json');
try {
  const a = JSON.parse(fs.readFileSync(ggAuth, 'utf8'));
  if (a.servers?.[NAME]) { delete a.servers[NAME]; fs.writeFileSync(ggAuth, JSON.stringify(a, null, 2)); }
} catch {}

const idTail = c.client_id.split('.')[0].slice(-6);
console.log(`Pronto: conexão "${NAME}" criada (cliente ${kind}, id terminando em ${idTail}). A chave secreta ficou no cofre do Jarvis.`);
