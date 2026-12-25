import { prisma } from "@/lib/prisma";
import {
  appendSupportMessage,
  ensureThreadForChat,
  findCustomerByLinkCode,
  findCustomerByPhone,
  findCustomerByTelegramChat,
  linkCustomerTelegram,
  markSupportThreadRead,
} from "@/lib/support";
import { notifyStaffAboutSupport } from "@/lib/support-notify";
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
  reply_to_message?: { message_id?: number };
};

const displayName = (from: TelegramUser | undefined): string =>
  [from?.first_name, from?.last_name].filter(Boolean).join(" ").trim();

const asMessage = (value: unknown): TelegramInboundMessage | null => {
  if (!value || typeof value !== "object") return null;
  return value as TelegramInboundMessage;
};

const saveStaffSupportReply = async (
  chatId: string,
  message: TelegramInboundMessage,
): Promise<void> => {
  const replyId = message.reply_to_message?.message_id;
  const text = message.text?.trim() || "";
  if (replyId == null || !text || text.startsWith("/")) return;

  const notice = await prisma.supportStaffNotice.findUnique({
    where: {
      staffChatId_telegramMessageId: {
        staffChatId: chatId,
        telegramMessageId: String(replyId),
      },
    },
    select: {
      threadId: true,
      thread: { select: { customerId: true, telegramChatId: true } },
    },
  });
  if (!notice) return;

  await appendSupportMessage({
    threadId: notice.threadId,
    customerId: notice.thread.customerId,
    body: text,
    source: "admin",
    telegramMessageId:
      message.message_id != null ? `staff:${chatId}:${message.message_id}` : null,
    incrementUnread: false,
    incrementCustomerUnread: true,
  });
  await markSupportThreadRead(notice.threadId);
  if (notice.thread.telegramChatId) {
    await sendTelegramToChat(notice.thread.telegramChatId, text);
  }
  await sendTelegramToChat(chatId, "Ответ отправлен клиенту.");
};

/** Saves a customer message. Staff can answer by replying to the Telegram notice. */
export const handleTelegramInboundUpdate = async (
  update: unknown,
): Promise<void> => {
  const message = asMessage(
    update && typeof update === "object" && "message" in update
      ? update.message
      : null,
  );
  const chatId = message?.chat?.id != null ? String(message.chat.id) : "";
  if (!message || !chatId) return;

  const staff = await getStaffTelegramRecipients();
  if (staff.some((row) => row.chatId === chatId)) {
    await saveStaffSupportReply(chatId, message);
    return;
  }
  if (message.chat?.type !== "private") return;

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
          "Этот телефон не найден среди клиентов сайта. Напишите в поддержку кнопкой «Поддержка» на сайте.",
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
            "Ссылка устарела. Напишите в поддержку кнопкой «Поддержка» на сайте.",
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
        "Здравствуйте! Напишите в поддержку кнопкой «Поддержка» на сайте. Если удобнее здесь, отправьте телефон из аккаунта.",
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
    const customer = thread.customerId
      ? await prisma.customer.findUnique({
          where: { id: thread.customerId },
          select: { name: true, surname: true, phone: true },
        })
      : null;
    await notifyStaffAboutSupport({
      threadId: thread.id,
      customerName:
        [customer?.name, customer?.surname].filter(Boolean).join(" ") ||
        telegramName,
      customerPhone: customer?.phone ?? null,
      body: text,
    });
  } catch (error) {
    console.info("[tg-inbound]", {
      error: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });
  }
};
