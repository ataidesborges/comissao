// Protege as rotas da API com a senha do painel (variável DASHBOARD_PASSWORD).
// Sem isso, qualquer pessoa com o link conseguiria ver suas comissões.

const crypto = require('node:crypto');

function checkPassword(req) {
  const expected = process.env.DASHBOARD_PASSWORD || '';
  if (!expected) return { ok: false, status: 500, error: 'Configure a variável DASHBOARD_PASSWORD na Vercel.' };
  const given = String(req.headers['x-dashboard-password'] || '');
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  if (!crypto.timingSafeEqual(a, b)) return { ok: false, status: 401, error: 'Senha do painel incorreta.' };
  return { ok: true };
}

function getCredentials() {
  const appId = String(process.env.SHOPEE_APP_ID || '').trim();
  const secret = String(process.env.SHOPEE_SECRET || '').trim();
  return { appId, secret, configured: Boolean(appId && secret) };
}

module.exports = { checkPassword, getCredentials };
