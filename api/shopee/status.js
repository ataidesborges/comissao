// GET /api/shopee/status — diz se o servidor está com as credenciais configuradas.
const { getCredentials } = require('../../lib/auth');

module.exports = (req, res) => {
  const { configured } = getCredentials();
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    backend: true,
    configured,
    passwordConfigured: Boolean(process.env.DASHBOARD_PASSWORD),
  });
};
