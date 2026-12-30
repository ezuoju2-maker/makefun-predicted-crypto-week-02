// predicted-crypto-week-02 live bot. Node 22 standard library only.
// Each cycle: read account and positions, add one fresh close per symbol, then rebalance long or flat.

const API_KEY = process.env.CT_API_KEY ?? '';
if (!API_KEY) {
  console.error('CT_API_KEY is required');
  process.exit(1);
}

const COMMIT8 = String(process.env.RACE_COMMIT8 ?? '').trim().toLowerCase();
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) {
  console.error('RACE_COMMIT8 must be exactly 8 hex characters');
  process.exit(1);
}

const API_URL = (process.env.PREDICTED_API_URL || process.env.CT_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const SYMBOLS = (process.env.TRADE_SYMBOLS || 'BTC-USD,ETH-USD,SOL-USD')
  .split(',')
  .map((s) => s.trim().toUpperCase())
  .filter(Boolean);
const MAX_POSITION_FRAC = Number(process.env.MAX_POSITION_FRAC ?? '0.25');
const POLL_INTERVAL_SEC = Number(process.env.POLL_INTERVAL_SEC ?? '60');
const ONCE = process.env.ONCE === '1';

const HISTORY_LEN = 60;
const FAST_N = 2;
const SLOW_N = 6;
const MOMENTUM_THRESHOLD = 0.002;
const MAX_PRICE_AGE_MS = 5 * 60 * 1000;

// Rolling price history per symbol, kept across cycles for the life of the process.
// Each entry is { price, at } so the cycle can tell a fresh quote from a stale one.
const history = new Map(SYMBOLS.map((s) => [s, []]));

// Order numbers start from the current epoch second, so a restart picks a higher n and never repeats.
let orderSeq = Math.floor(Date.now() / 1000);

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} ${url}`);
    err.body = body;
    throw err;
  }
  return body;
}

function authHeaders(extra = {}) {
  return { Authorization: `Bearer ${API_KEY}`, ...extra };
}

async function getAccount() {
  return requestJson(`${API_URL}/v1/account`, { headers: authHeaders() });
}

async function getPositions() {
  return requestJson(`${API_URL}/v1/positions`, { headers: authHeaders() });
}

async function fetchKrakenPrices() {
  const pairs = SYMBOLS.filter((s) => s.endsWith('-USD')).map((s) => s.replace('-', '/'));
  const prices = new Map();
  for (let i = 0; i < pairs.length; i += 10) {
    const chunk = pairs.slice(i, i + 10);
    const url = `https://api.kraken.com/0/public/Ticker?assetVersion=1&pair=${chunk.map(encodeURIComponent).join(',')}`;
    let body;
    try {
      const res = await fetch(url);
      body = await res.json();
    } catch (err) {
      console.error(`price fetch failed: ${err.message}`);
      continue;
    }
    if (Array.isArray(body?.error) && body.error.length) {
      console.error(`price fetch error: ${body.error.join('; ')}`);
    }
    const result = body?.result ?? {};
    for (const pair of chunk) {
      const symbol = pair.replace('/', '-');
      const ticker = result[pair];
      if (!ticker) continue;
      const ask = num(ticker.a?.[0]);
      const bid = num(ticker.b?.[0]);
      if (ask > 0 && bid > 0) prices.set(symbol, (ask + bid) / 2);
    }
  }
  return prices;
}

function equityOf(account) {
  const a = account?.account ?? account ?? {};
  return num(a.equity ?? a.total_equity ?? a.equity_usd ?? 0);
}

function positionQtyOf(positionsBody, symbol) {
  const positions = positionsBody?.items ?? positionsBody?.positions ?? positionsBody ?? [];
  if (Array.isArray(positions)) {
    const hit = positions.find((p) => String(p?.symbol ?? '').toUpperCase() === symbol);
    return num(hit?.qty ?? hit?.quantity ?? 0);
  }
  if (positions && typeof positions === 'object') {
    const hit = positions[symbol];
    if (hit) return num(hit.qty ?? hit.quantity ?? 0);
  }
  return 0;
}

// Long (1) when the model is ready and the last 2 closes beat the last 6 by more than 0.2%, else flat (0).
function targetExposure(symbol) {
  const closes = history.get(symbol) ?? [];
  if (closes.length < SLOW_N) return null;
  const recent = closes.slice(-SLOW_N).map((entry) => entry.price);
  const fast = recent.slice(-FAST_N).reduce((a, b) => a + b, 0) / FAST_N;
  const slow = recent.reduce((a, b) => a + b, 0) / SLOW_N;
  if (slow <= 0) return 0;
  return (fast - slow) / slow > MOMENTUM_THRESHOLD ? 1 : 0;
}

async function sendOrder(order) {
  const clientOrderId = `mf1.${COMMIT8}.${orderSeq++}`;
  const payload = {
    symbol: order.symbol,
    type: 'market',
    side: order.side,
    ...(order.side === 'buy' ? { notional: order.notional } : { qty: order.qty }),
    asset_class: 'crypto',
    time_in_force: 'gtc',
    client_order_id: clientOrderId,
  };
  const shownSize = order.side === 'buy' ? order.notional : order.qty;
  try {
    const resp = await requestJson(`${API_URL}/v1/orders`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    const orderId = resp?.order?.id ?? resp?.id ?? 'unknown';
    console.log(`order ${order.symbol} ${order.side} ${shownSize} ${clientOrderId} ${orderId}`);
  } catch (err) {
    console.error(`order refused for ${order.symbol}: ${order.side} ${shownSize} ${clientOrderId} rejected (${err.message})`);
  }
}

async function runCycle() {
  const prices = await fetchKrakenPrices();
  for (const [symbol, price] of prices) {
    const closes = history.get(symbol);
    closes.push({ price, at: Date.now() });
    if (closes.length > HISTORY_LEN) closes.splice(0, closes.length - HISTORY_LEN);
  }

  let account;
  let positions;
  try {
    account = await getAccount();
    positions = await getPositions();
  } catch (err) {
    console.error(`account/positions failed: ${err.message}`);
    return;
  }
  const equity = equityOf(account);

  const now = Date.now();
  for (const symbol of SYMBOLS) {
    const closes = history.get(symbol);
    const newest = closes?.[closes.length - 1];
    if (!newest || now - newest.at > MAX_PRICE_AGE_MS) continue;
    const exposure = targetExposure(symbol);
    if (exposure === null) continue;
    const price = newest.price;
    if (!(price > 0)) continue;

    const currentQty = positionQtyOf(positions, symbol);
    const currentNotional = currentQty * price;
    const targetNotional = exposure === 1 ? equity * MAX_POSITION_FRAC : 0;

    if (targetNotional > currentNotional) {
      const notional = Math.floor((targetNotional - currentNotional) * 1e6) / 1e6;
      if (notional <= 0) continue;
      await sendOrder({ symbol, side: 'buy', notional: notional.toFixed(6) });
    } else if (targetNotional < currentNotional) {
      const qty = targetNotional === 0
        ? Math.floor(currentQty * 1e6) / 1e6
        : Math.floor((targetNotional / price + 1e-9) * 1e6) / 1e6;
      if (qty <= 0) continue;
      await sendOrder({ symbol, side: 'sell', qty: qty.toFixed(6) });
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  for (;;) {
    try {
      await runCycle();
    } catch (err) {
      console.error(`cycle failed: ${err.message}`);
    }
    if (ONCE) break;
    await sleep(Math.max(1, POLL_INTERVAL_SEC) * 1000);
  }
}

await main();
