import type { Bot } from "grammy";
import { esc, findAsa, fmtPct, fmtPrice, fmtUsd } from "./dex.js";

const DAY = 24 * 60 * 60 * 1000;

// ASA id -> { symbol, lookup timestamps }. Swap for Redis/Postgres later.
const lookups = new Map<string, { symbol: string; hits: number[] }>();

function recordLookup(id: string, symbol: string) {
  const entry = lookups.get(id) ?? { symbol, hits: [] };
  entry.hits.push(Date.now());
  entry.hits = entry.hits.filter((t) => Date.now() - t < DAY);
  lookups.set(id, entry);
}

export function registerCommands(bot: Bot) {
  bot.command("price", async (ctx) => {
    const query = ctx.match?.toString().trim();
    if (!query) {
      return ctx.reply("Usage: /price <ticker or ASA ID>\nExample: /price 31566704");
    }

    try {
      const p = await findAsa(query);
      if (!p) return ctx.reply("No Algorand pair found for that token.");

      recordLookup(p.baseToken.address, p.baseToken.symbol);

      const text = [
        `<b>${esc(p.baseToken.name)}</b> (${esc(p.baseToken.symbol)})`,
        `ASA ID: <code>${esc(p.baseToken.address)}</code>`,
        ``,
        `💰 Price: ${fmtPrice(p.priceUsd)}`,
        `⏱ 1h: ${fmtPct(p.priceChange?.h1)}`,
        `📅 24h: ${fmtPct(p.priceChange?.h24)}`,
        `📊 Vol 24h: ${fmtUsd(p.volume?.h24)}`,
        `💧 Liquidity: ${fmtUsd(p.liquidity?.usd)}`,
        `🏦 FDV: ${fmtUsd(p.fdv)}`,
        `🔁 DEX: ${esc(p.dexId)}`,
        ``,
        `<a href="${p.url}">Chart on DexScreener</a>`,
      ].join("\n");

      await ctx.reply(text, {
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
      });
    } catch (e) {
      console.error("price failed", e);
      await ctx.reply("Couldn't fetch price right now, try again in a moment.");
    }
  });

  bot.command("trending", async (ctx) => {
    const ranked = [...lookups.entries()]
      .map(([id, v]) => ({
        id,
        symbol: v.symbol,
        count: v.hits.filter((t) => Date.now() - t < DAY).length,
      }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    if (ranked.length === 0) {
      return ctx.reply("Nothing trending yet. Use /price to look up a token.");
    }

    const lines = ranked.map(
      (r, i) => `${i + 1}. <b>${esc(r.symbol)}</b> (<code>${esc(r.id)}</code>) · ${r.count} lookups`
    );

    await ctx.reply(`🔥 <b>Trending on Tealock (24h)</b>\n\n${lines.join("\n")}`, {
      parse_mode: "HTML",
    });
  });
}
