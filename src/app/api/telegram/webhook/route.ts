import { NextRequest, NextResponse } from "next/server";
import {
  appendSupportMessage,
  ensureThreadForChat,
  findCustomerByLinkCode,
  findCustomerByPhone,
  findCustomerByTelegramChat,
  linkCustomerTelegram,
} from "@/lib/support";
import {
  getStaffTelegramRecipients,
  sendTelegramContactRequest,
  sendTelegramToChat,
  telegramWebhookSecret,
} from "@/lib/telegram";

export const dynamic = "force-dynamic";

type TelegramUser = {
  id?: number;
  first_name?: string;
  last_name?: string;
  username?: string;
};

type TelegramMessage = {
  message_id?: number;
  text?: string;
  chat?: { id?: number; type?: string };
  from?: TelegramUser;
  contact?: { phone_number?: string; user_id?: number };
};

const displayName = (from: TelegramUser | undefined): string =>
  [from?.first_name, from?.last_name].filter(Boolean).join(" ").trim();

const ok = () => NextResponse.json({ ok: true });

export const POST = async (request: NextRequest) => {
  const secret = telegramWebhookSecret();
  const header = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!secret || header !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let update: { message?: TelegramMessage } = {};
  try {
    update = (await request.json()) as { message?: TelegramMessage };
  } catch {
    return ok();
  }

  const message = update.message;
  const chatId = message?.chat?.id != null ? String(message.chat.id) : "";
  if (!message || !chatId || message.chat?.type !== "private") return ok();

  const staff = await getStaffTelegramRecipients();
  if (staff.some((row) => row.chatId === chatId)) return ok();

  const telegramName = displayName(message.from);
  const telegramUsername = message.from?.username?.trim() || "";
  const text = message.text?.trim() || "";

  try {
    if (message.contact?.phone_number) {
      if (
        message.contact.user_id != null &&
        message.from?.id != null &&
        message.contact.user_id !== message.from.id
      ) {
        await sendTelegramToChat(chatId, "Отправьте свой номер телефона.");
        return ok();
      }
      const customer = await findCustomerByPhone(message.contact.phone_number);
      if (!customer) {
        await sendTelegramToChat(
          chatId,
          "Этот телефон не найден среди клиентов сайта. Войдите в личный кабинет и нажмите «Подключить Telegram».",
        );
        return ok();
      }
      await linkCustomerTelegram({
        customerId: customer.id,
        telegramChatId: chatId,
        telegramName,
        telegramUsername,
      });
      await sendTelegramToChat(
        chatId,
        "Telegram подключён. Напишите вопрос — кафе ответит здесь.",
      );
      return ok();
    }

    const startMatch = /^\/start(?:\s+link_([a-f0-9]{32}))?$/i.exec(text);
    if (startMatch) {
      const code = startMatch[1] || "";
      if (code) {
        const customer = await findCustomerByLinkCode(code);
        if (!customer) {
          await sendTelegramToChat(
            chatId,
            "Ссылка устарела. Откройте личный кабинет и подключите Telegram ещё раз.",
          );
          return ok();
        }
        await linkCustomerTelegram({
          customerId: customer.id,
          telegramChatId: chatId,
          telegramName,
          telegramUsername,
        });
        await sendTelegramToChat(
          chatId,
          "Telegram подключён. Напишите вопрос — кафе ответит здесь.",
        );
        return ok();
      }

      const linked = await findCustomerByTelegramChat(chatId);
      if (linked) {
        await sendTelegramToChat(
          chatId,
          "Вы уже на связи с кафе. Напишите вопрос — ответим здесь.",
        );
        return ok();
      }
      await sendTelegramContactRequest(
        chatId,
        "Здравствуйте! Чтобы писать в поддержку кафе «Денисов», отправьте телефон из аккаунта на сайте или откройте ссылку из личного кабинета.",
      );
      return ok();
    }

    if (!text || text.startsWith("/")) return ok();

    const linked = await findCustomerByTelegramChat(chatId);
    const thread = await ensureThreadForChat({
      telegramChatId: chatId,
      telegramName,
      telegramUsername,
      customerId: linked?.id ?? null,
    });
    await appendSupportMessage({
      threadId: thread.id,
      customerId: thread.customerId,
      body: text,
      source: "telegram",
      telegramMessageId:
        message.message_id != null ? String(message.message_id) : null,
      incrementUnread: true,
    });
    return ok();
  } catch (error) {
    console.info("[tg-webhook]", {
      error: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });
    return ok();
  }
};
