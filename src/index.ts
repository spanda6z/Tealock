import { Bot, InlineKeyboard } from "grammy";
import { registerCommands } from "./commands.js";

const token = process.env.BOT_TOKEN;
if (!token) throw new Error("BOT_TOKEN is required");

const TIMEOUT_SEC = Number(process.env.VERIFY_TIMEOUT_SEC ?? 120);
const bot = new Bot(token);

// key = `${chatId}:${userId}`
// Swap for Redis later so pending checks survive restarts
const pending = new Map<
  string,
  { msgId: number; timer: NodeJS.Timeout }
>();

const key = (chatId: number, userId: number) => `${chatId}:${userId}`;

async function kick(chatId: number, userId: number) {
  try {
    await bot.api.banChatMember(chatId, userId);
    await bot.api.unbanChatMember(chatId, userId); // lets them rejoin later
  } catch (e) {
    console.error("kick failed", e);
  }
}

// New member joins -> mute + show captcha
bot.on("chat_member", async (ctx) => {
  const upd = ctx.chatMember;
  const wasOut = ["left", "kicked"].includes(upd.old_chat_member.status);
  const isIn = upd.new_chat_member.status === "member";
  if (!wasOut || !isIn) return;

  const user = upd.new_chat_member.user;
  if (user.is_bot) return;
  const chatId = ctx.chat.id;

  await ctx.api.restrictChatMember(chatId, user.id, {
    can_send_messages: false,
    can_send_other_messages: false,
    can_add_web_page_previews: false,
  });

  const kb = new InlineKeyboard().text(
    "✅ I'm human",
    `verify:${user.id}`
  );

  const msg = await ctx.api.sendMessage(
    chatId,
    `Welcome ${user.first_name}! Tap the button within ${TIMEOUT_SEC}s to unlock the chat.`,
    { reply_markup: kb }
  );

  const timer = setTimeout(async () => {
    pending.delete(key(chatId, user.id));
    await kick(chatId, user.id);
    ctx.api.deleteMessage(chatId, msg.message_id).catch(() => {});
  }, TIMEOUT_SEC * 1000);

  pending.set(key(chatId, user.id), { msgId: msg.message_id, timer });
});

// Button press
bot.callbackQuery(/^verify:(\d+)$/, async (ctx) => {
  const targetId = Number(ctx.match[1]);
  const chatId = ctx.chat!.id;

  if (ctx.from.id !== targetId) {
    return ctx.answerCallbackQuery({
      text: "This button isn't for you.",
      show_alert: true,
    });
  }

  const entry = pending.get(key(chatId, targetId));
  if (entry) {
    clearTimeout(entry.timer);
    pending.delete(key(chatId, targetId));
  }

  // Restore the group's default permissions
  const chat = await ctx.api.getChat(chatId);
  const perms = "permissions" in chat && chat.permissions
    ? chat.permissions
    : { can_send_messages: true };
  await ctx.api.restrictChatMember(chatId, targetId, perms);

  await ctx.answerCallbackQuery({ text: "Verified ✅" });
  await ctx.deleteMessage().catch(() => {});
});

// Stage 2: /price and /trending
registerCommands(bot);

bot.catch((err) => console.error("bot error", err));

bot.start({
  allowed_updates: ["chat_member", "message", "callback_query"],
  drop_pending_updates: true,
});
console.log("Tealock running");

// Release polling cleanly when Railway stops the old deployment
const shutdown = async () => {
  await bot.stop();
  process.exit(0);
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
