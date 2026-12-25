import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDiscordiaServer } from './server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '0.0.0.0';
const webDir = process.env.WEB_DIR || path.join(here, 'public');
const dataDir = process.env.DATA_DIR || path.join(here, '.data');
const dbPath = process.env.DB_PATH || path.join(dataDir, 'discordia.sqlite');

const server = createDiscordiaServer({ webDir, dbPath });
const addr = await server.listen(port, host);
console.log(`[discordia] servidor escutando em ${addr.address}:${addr.port}`);
console.log(`[discordia] banco SQLite em ${dbPath}`);
if (!process.env.TURN_URLS) {
  console.log('[discordia] sem TURN configurado: amigos atrás de NAT muito restrito podem não conectar (veja o README).');
}
if (!process.env.RESEND_API_KEY && !process.env.SMTP_HOST) {
  console.log('[discordia] sem e-mail configurado (RESEND_API_KEY ou SMTP_HOST): links de recuperação aparecem apenas no log.');
}
if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
  console.log('[discordia] login com Google desativado (defina GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET para ativar).');
}
if (!process.env.ANTHROPIC_API_KEY) {
  console.log('[discordia] bot de voz desativado (defina ANTHROPIC_API_KEY para ativar).');
} else if (!server.bot.enabled) {
  console.log('[discordia] bot de voz desativado: faltam os modelos de voz (rode: sh get-models.sh ./models).');
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await server.close();
    process.exit(0);
  });
}
