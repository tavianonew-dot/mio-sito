const crypto = require("node:crypto");

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function esc(value) {
  return String(value ?? "—").replace(/[&<>"]/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
  }[c]));
}

function price(value) {
  if (value === null || value === undefined || value === "null") return "—";
  return esc(value);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const expectedSecret = process.env.TRADINGVIEW_WEBHOOK_SECRET;
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!expectedSecret || !botToken || !chatId) {
    return res.status(503).json({ ok: false, error: "Webhook is not configured" });
  }

  let payload = req.body;
  if (typeof payload === "string") {
    try { payload = JSON.parse(payload); }
    catch { return res.status(400).json({ ok: false, error: "Invalid JSON" }); }
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return res.status(400).json({ ok: false, error: "Expected a JSON object" });
  }

  if (!safeEqual(payload.secret, expectedSecret)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  const event = payload.event;
  if (event !== "LONG_SETUP" && event !== "SHORT_SETUP") {
    return res.status(200).json({ ok: true, ignored: true, reason: "Not a new BUY/SELL setup" });
  }

  const trade = payload.trade || {};
  const scores = payload.scores || {};
  const isBuy = event === "LONG_SETUP";
  const side = isBuy ? "BUY" : "SELL";
  const emoji = isBuy ? "🟢" : "🔴";
  const text = [
    `<b>${emoji} AI AGENT LENS — ${side}</b>`,
    `<b>Asset:</b> ${esc(payload.symbol || "—")}`,
    `<b>Timeframe:</b> ${esc(payload.timeframe || "—")}`,
    `<b>Entry:</b> ${price(trade.entry ?? payload.candle?.close)}`,
    `<b>Stop Loss:</b> ${price(trade.stop)}`,
    `<b>Target 1:</b> ${price(trade.target_1)}`,
    `<b>Target 2:</b> ${price(trade.target_2)}`,
    `<b>Score LONG / SHORT:</b> ${esc(scores.long ?? "—")} / ${esc(scores.short ?? "—")}`,
    `<b>Regime:</b> ${esc(payload.regime || "—")}`,
    `<b>Time:</b> ${esc(payload.time || "—")}`,
    "",
    "<i>Segnale tecnico automatico: verificare il mercato prima di operare.</i>"
  ].join("\n");

  try {
    const tg = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(10000)
    });
    const result = await tg.json();
    if (!tg.ok || !result.ok) {
      return res.status(502).json({ ok: false, error: "Telegram delivery failed" });
    }
    return res.status(200).json({ ok: true, sent: true, event });
  } catch {
    return res.status(502).json({ ok: false, error: "Telegram request failed" });
  }
};
