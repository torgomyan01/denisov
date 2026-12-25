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
} from "@/lib/telegram";

type TelegramUser = {
  id?: number;
  first_name?: string;
  last_name?: string;
  username?: string;
};

export type TelegramInboundMessage = {
  message_id?: number;
  text?: string;
  chat?: { id?: number; type?: string };
  from?: TelegramUser;
  contact?: { phone_number?: string; user_id?: number };
};

const displayName = (from: TelegramUser | undefined): string =>
  [from?.first_name, from?.last_name].filter(Boolean).join(" ").trim();

const asMessage = (value: unknown): TelegramInboundMessage | null => {
  if (!value || typeof value !== "object") return null;
  return value as TelegramInboundMessage;
};

/** Saves a private customer message. Staff order-alert chats are ignored. */
export const handleTelegramInboundUpdate = async (
  update: unknown,
): Promise<void> => {
  const message = asMessage(
    update && typeof update === "object" && "message" in update
      ? update.message
      : null,
  );
  const chatId = message?.chat?.id != null ? String(message.chat.id) : "";
  if (!message || !chatId || message.chat?.type !== "private") return;

  const staff = await getStaffTelegramRecipients();
  if (staff.some((row) => row.chatId === chatId)) return;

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
        return;
      }
      const customer = await findCustomerByPhone(message.contact.phone_number);
      if (!customer) {
        await sendTelegramToChat(
          chatId,
          "Этот телефон не найден среди клиентов сайта. Войдите в личный кабинет и нажмите «Подключить Telegram».",
        );
        return;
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
      return;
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
          return;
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
        return;
      }

      const linked = await findCustomerByTelegramChat(chatId);
      if (linked) {
        await sendTelegramToChat(
          chatId,
          "Вы уже на связи с кафе. Напишите вопрос — ответим здесь.",
        );
        return;
      }
      await sendTelegramContactRequest(
        chatId,
        "Здравствуйте! Чтобы писать в поддержку кафе «Денисов», отправьте телефон из аккаунта на сайте или откройте ссылку из личного кабинета.",
      );
      return;
    }

    if (!text || text.startsWith("/")) return;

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
  } catch (error) {
    console.info("[tg-inbound]", {
      error: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });
  }
};
