// POST /api/shopee/sync — busca as conversões na API de Afiliados da Shopee.
// Corpo: { "startDate": "2026-12-02", "endDate": "2026-12-02" } ou { "days": 30 }
// Cabeçalho: x-dashboard-password
const { checkPassword, getCredentials } = require('../../lib/auth');
const { fetchConversions, buildDiagnostics } = require('../../lib/shopee');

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
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const result = await fetchConversions({
      appId, secret, days: body.days, startDate: body.startDate, endDate: body.endDate,
    });
    const { rows: nodes, diag } = buildDiagnostics(result.nodes, result.droppedFields);
    return res.status(200).json({
      ok: true,
      nodes,
      diagnostics: diag,
      count: nodes.length,
      conversions: result.nodes.length,
      period: {
        start: result.start, end: result.end, days: result.days,
        startDate: result.startDate || null, endDate: result.endDate || null,
      },
    });
  } catch (error) {
    console.error('Erro na API Shopee:', error.message);
    return res.status(error.status || 500).json({ ok: false, error: error.message || 'Erro interno.' });
  }
};
