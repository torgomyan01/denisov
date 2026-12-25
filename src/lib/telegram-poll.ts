import { handleTelegramInboundUpdate } from "@/lib/telegram-inbound";
import {
  deleteTelegramWebhook,
  getTelegramUpdates,
  isTelegramBotConfigured,
} from "@/lib/telegram";

const globalPoll = globalThis as typeof globalThis & {
  denisovTelegramPoll?: boolean;
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const shouldPoll = (): boolean => {
  if (!isTelegramBotConfigured()) return false;
  const origin = (process.env.SITE_URL?.trim() || "").replace(/\/$/, "");
  return origin === "https://cafedenisov.ru";
};

/**
 * Telegram cannot reach the RU host, so inbound messages are pulled
 * through the same Cloudflare proxy used for outgoing Bot API calls.
 */
export const startTelegramInboundPoll = (): void => {
  if (globalPoll.denisovTelegramPoll || !shouldPoll()) return;
  globalPoll.denisovTelegramPoll = true;
  void runPollLoop();
};

const runPollLoop = async (): Promise<void> => {
  console.info("[tg-poll]", { started: true });
  let offset = 0;
  const cleared = await deleteTelegramWebhook();
  if (!cleared.ok) {
    console.info("[tg-poll]", {
      error: cleared.error?.slice(0, 160) || "deleteWebhook failed",
    });
  }

  while (true) {
    const result = await getTelegramUpdates(offset);
    if (!result.ok) {
      const error = result.error || "getUpdates failed";
      console.info("[tg-poll]", { error: error.slice(0, 160) });
      if (/webhook/i.test(error)) {
        await deleteTelegramWebhook();
      }
      await sleep(3000);
      continue;
    }

    for (const update of result.updates) {
      if (typeof update.update_id === "number") {
        offset = update.update_id + 1;
      }
      await handleTelegramInboundUpdate(update);
    }
  }
};
