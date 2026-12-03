// Cliente da API Open de Afiliados da Shopee (GraphQL).
// Documentação: https://affiliate.shopee.com.br/open_api
//
// Autenticação: cabeçalho
//   Authorization: SHA256 Credential={AppId}, Timestamp={ts}, Signature={assinatura}
// onde assinatura = SHA256(AppId + Timestamp + corpoJSON + Secret), em hexadecimal.
// O corpo assinado precisa ser EXATAMENTE o mesmo texto enviado na requisição.

const crypto = require('node:crypto');

const ENDPOINT = process.env.SHOPEE_AFFILIATE_ENDPOINT || 'https://open-api.affiliate.shopee.com.br/graphql';
const PAGE_LIMIT = 500;   // máximo aceito pela Shopee por página
const MAX_PAGES = 40;     // até 20.000 conversões por sincronização
const MAX_DAYS = 90;      // a Shopee só consulta até ~3 meses

// Campos que sempre pedimos. Os opcionais são removidos automaticamente
// se a Shopee responder que algum deles não existe no schema.
const OPTIONAL_FIELDS = new Set([
  'clickTime', 'netCommission', 'utmContent', 'device', 'referrer', 'buyerType',
  'shopType', 'itemId', 'itemPrice', 'actualAmount', 'shopName', 'displayItemStatus',
  'channelType', 'attributionType', 'completeTime', 'refundAmount', 'fraudStatus',
]);

function buildQuery(fields, { start, end, scrollId }) {
  const f = (name) => (fields.has(name) ? name : '');
  const args = [
    `purchaseTimeStart: ${start}`,
    `purchaseTimeEnd: ${end}`,
    `limit: ${PAGE_LIMIT}`,
    scrollId ? `scrollId: ${JSON.stringify(scrollId)}` : '',
  ].filter(Boolean).join(', ');

  return `{
  conversionReport(${args}) {
    nodes {
      purchaseTime ${f('clickTime')} conversionId totalCommission ${f('netCommission')}
      ${f('utmContent')} ${f('device')} ${f('referrer')} ${f('buyerType')}
      orders {
        orderId orderStatus ${f('shopType')}
        items {
          ${f('itemId')} itemName qty ${f('itemPrice')} ${f('actualAmount')} itemTotalCommission
          ${f('shopName')} ${f('displayItemStatus')} ${f('channelType')} ${f('attributionType')}
          ${f('completeTime')} ${f('refundAmount')} ${f('fraudStatus')}
        }
      }
    }
    pageInfo { limit hasNextPage scrollId }
  }
}`.replace(/[ \t]+/g, ' ');
}

function sign(appId, secret, timestamp, payload) {
  return crypto.createHash('sha256').update(`${appId}${timestamp}${payload}${secret}`, 'utf8').digest('hex');
}

function friendlyError(error) {
  const code = error?.extensions?.code;
  const message = error?.extensions?.message || error?.message || 'Erro desconhecido';
  const known = {
    10020: 'Assinatura inválida: confira o App ID e o Secret configurados na Vercel.',
    10030: 'Limite de requisições da Shopee atingido. Aguarde alguns minutos e tente de novo.',
    10031: 'Acesso negado pela Shopee: confira se a API está liberada na sua conta de afiliado.',
    10032: 'Credencial inválida ou expirada: gere um novo Secret no painel de afiliados.',
    10035: 'Sua conta de afiliado não tem acesso a essa consulta.',
  };
  return known[code] ? `${known[code]} (código ${code})` : `${message}${code ? ` (código ${code})` : ''}`;
}

async function callShopee(appId, secret, query) {
  const payload = JSON.stringify({ query });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = sign(appId, secret, timestamp, payload);

  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`,
    },
    body: payload,
  });

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Object.assign(new Error(`A Shopee respondeu algo inesperado (HTTP ${response.status}).`), { status: 502 });
  }
  if (!response.ok && !data.errors) {
    throw Object.assign(new Error(`A Shopee respondeu HTTP ${response.status}.`), { status: 502 });
  }
  return data;
}

// Fuso do Brasil (Brasília, sem horário de verão desde 2019).
const BR_OFFSET = process.env.TIMEZONE_OFFSET || '-03:00';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Converte o pedido do painel em início/fim (segundos).
// Aceita { startDate: 'AAAA-MM-DD', endDate: 'AAAA-MM-DD' } ou { days: N }.
function resolvePeriod({ days, startDate, endDate }) {
  const now = Math.floor(Date.now() / 1000);
  if (startDate || endDate) {
    const s = startDate || endDate;
    const e = endDate || startDate;
    if (!DATE_RE.test(s) || !DATE_RE.test(e)) {
      throw Object.assign(new Error('Data inválida. Use o formato AAAA-MM-DD.'), { status: 400 });
    }
    const start = Math.floor(Date.parse(`${s}T00:00:00${BR_OFFSET}`) / 1000);
    const end = Math.min(Math.floor(Date.parse(`${e}T23:59:59${BR_OFFSET}`) / 1000), now);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
      throw Object.assign(new Error('A data inicial precisa ser anterior à data final, e não pode ser no futuro.'), { status: 400 });
    }
    if (end - start > MAX_DAYS * 86400) {
      throw Object.assign(new Error(`O período máximo é de ${MAX_DAYS} dias.`), { status: 400 });
    }
    return { start, end, days: Math.ceil((end - start) / 86400), startDate: s, endDate: e };
  }
  const safeDays = Math.min(Math.max(Number(days) || 30, 1), MAX_DAYS);
  return { start: now - safeDays * 86400, end: now, days: safeDays };
}

// Busca todas as páginas do relatório de conversões no período.
async function fetchConversions({ appId, secret, days, startDate, endDate }) {
  const period = resolvePeriod({ days, startDate, endDate });
  const { start, end } = period;
  const fields = new Set(OPTIONAL_FIELDS);
  const nodes = [];
  let scrollId = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    let data;
    // Até 20 tentativas para descartar campos opcionais que não existam no schema.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      data = await callShopee(appId, secret, buildQuery(fields, { start, end, scrollId }));
      if (!data.errors?.length) break;
      const text = data.errors.map((e) => `${e.message || ''} ${e.extensions?.message || ''}`).join(' ');
      const unknown = [...text.matchAll(/["'`](\w+)["'`]/g)].map((m) => m[1]).find((name) => fields.has(name));
      if (!unknown) break;
      fields.delete(unknown);
    }
    if (data.errors?.length) {
      throw Object.assign(new Error(friendlyError(data.errors[0])), { status: 502 });
    }

    const report = data.data?.conversionReport;
    nodes.push(...(report?.nodes || []));
    if (!report?.pageInfo?.hasNextPage || !report.pageInfo.scrollId) break;
    scrollId = report.pageInfo.scrollId;
  }

  const droppedFields = [...OPTIONAL_FIELDS].filter((name) => !fields.has(name));
  return { nodes, droppedFields, ...period };
}

const toNumber = (value) => {
  if (typeof value === 'number') return value;
  const n = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

// Converte cada item vendido em uma linha, no mesmo formato do CSV da Shopee
// (uma linha por item), para o painel calcular tudo igual ao relatório baixado.
function toDashboardRows(conversions, diag = null) {
  const rows = [];
  // A paginação pode repetir registros. Só descartamos um item quando ele é
  // idêntico (mesma conversão, pedido, item e posição) a um já visto.
  const seen = new Set();
  for (const conv of conversions) {
    const gross = toNumber(conv.totalCommission);
    const net = conv.netCommission == null ? gross : toNumber(conv.netCommission);
    const netRatio = gross > 0 ? net / gross : 1; // desconta taxa de MCN, se houver

    const subIds = String(conv.utmContent || '').split('-').map((s) => s.trim());
    const base = {
      purchaseTime: toNumber(conv.purchaseTime) || null,
      clickTime: toNumber(conv.clickTime) || null,
      subId: subIds[0] || '',
      subIds: subIds.filter(Boolean),
      conversionId: conv.conversionId,
    };

    let pushed = false;
    for (const order of conv.orders || []) {
      (order.items || []).forEach((item, index) => {
        const key = [conv.conversionId, conv.purchaseTime, order.orderId, item.itemId || item.itemName, index].join('|');
        if (seen.has(key)) {
          if (diag) diag.duplicatesRemoved += 1;
          pushed = true; // já contado antes; não cair na linha de reserva abaixo
          return;
        }
        seen.add(key);
        const itemStatus = String(item.displayItemStatus || '');
        const cancelled = /cancel|invalid|refund|reembols/i.test(itemStatus) || item.fraudStatus === 'FRAUD';
        if (diag) {
          const raw = toNumber(item.itemTotalCommission);
          const add = (bucket, name) => {
            const b = (bucket[name || '(vazio)'] ||= { itens: 0, comissao: 0 });
            b.itens += 1;
            b.comissao += raw; // arredonda só no final (buildDiagnostics)
          };
          add(diag.porStatusPedido, order.orderStatus);
          add(diag.porStatusItem, item.displayItemStatus);
          add(diag.porFraude, item.fraudStatus);
          add(diag.porCanal, item.channelType);
          add(diag.porAtribuicao, item.attributionType);
          if (netRatio !== 1) diag.itensComTaxa += 1;
        }
        rows.push({
          ...base,
          orderId: order.orderId,
          channel: item.channelType || '',
          attributionType: item.attributionType || '',
          itemQty: toNumber(item.qty) || 1,
          // Valor exato (sem arredondar item a item), como a Shopee soma.
          totalCommission: toNumber(item.itemTotalCommission) * netRatio,
          orderStatus: cancelled ? 'CANCELLED' : order.orderStatus,
          productName: item.itemName || '',
          shopName: item.shopName || '',
          orderValue: toNumber(item.actualAmount),
        });
        pushed = true;
      });
    }
    if (!pushed) {
      const order = conv.orders?.[0] || {};
      rows.push({ ...base, orderId: order.orderId || conv.conversionId, channel: '', itemQty: 1,
        totalCommission: net, orderStatus: order.orderStatus || 'PENDING', productName: '', orderValue: 0 });
    }
  }
  return rows;
}

// Resumo do que a API devolveu, para comparar com o relatório CSV da Shopee.
function buildDiagnostics(conversions, droppedFields = []) {
  const diag = {
    conversoes: conversions.length,
    somaTotalCommission: 0,
    somaNetCommission: 0,
    itensComTaxa: 0,
    duplicatesRemoved: 0,
    porStatusPedido: {},
    porStatusItem: {},
    porFraude: {},
    porCanal: {},
    porAtribuicao: {},
    camposIndisponiveis: droppedFields,
  };
  for (const conv of conversions) {
    diag.somaTotalCommission += toNumber(conv.totalCommission);
    diag.somaNetCommission += toNumber(conv.netCommission ?? conv.totalCommission);
  }
  diag.somaTotalCommission = Math.round(diag.somaTotalCommission * 100) / 100;
  diag.somaNetCommission = Math.round(diag.somaNetCommission * 100) / 100;
  const rows = toDashboardRows(conversions, diag);
  for (const bucket of [diag.porStatusPedido, diag.porStatusItem, diag.porFraude, diag.porCanal, diag.porAtribuicao]) {
    for (const b of Object.values(bucket)) b.comissao = Math.round(b.comissao * 100) / 100;
  }
  return { rows, diag };
}

// Pergunta à API quais consultas ela oferece (introspecção do GraphQL).
// Serve para descobrir, por exemplo, se existe relatório de cliques.
async function listQueries({ appId, secret }) {
  const data = await callShopee(appId, secret,
    '{ __schema { queryType { fields { name description args { name } } } } }');
  if (data.errors?.length) {
    throw Object.assign(new Error(friendlyError(data.errors[0])), { status: 502 });
  }
  const fields = data.data?.__schema?.queryType?.fields || [];
  return fields.map((f) => ({
    name: f.name,
    description: f.description || '',
    args: (f.args || []).map((a) => a.name),
  }));
}

module.exports = { listQueries, fetchConversions, toDashboardRows, buildDiagnostics, resolvePeriod, sign, buildQuery, OPTIONAL_FIELDS };
