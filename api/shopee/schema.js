// POST /api/shopee/schema — lista as consultas que a API de Afiliados oferece
// para esta conta (ex.: para saber se existe relatório de cliques).
// Cabeçalho: x-dashboard-password
const { checkPassword, getCredentials } = require('../../lib/auth');
const { listQueries } = require('../../lib/shopee');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST.' });

  const auth = checkPassword(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

  const { appId, secret, configured } = getCredentials();
  if (!configured) {
    return res.status(500).json({ ok: false, error: 'Configure SHOPEE_APP_ID e SHOPEE_SECRET na Vercel.' });
  }

  try {
    const queries = await listQueries({ appId, secret });
    const clickQueries = queries.filter((q) => /click|clique/i.test(`${q.name} ${q.description} ${q.args.join(' ')}`));
    return res.status(200).json({ ok: true, queries, clickQueries });
  } catch (error) {
    console.error('Erro ao listar consultas:', error.message);
    return res.status(error.status || 500).json({ ok: false, error: error.message || 'Erro interno.' });
  }
};
