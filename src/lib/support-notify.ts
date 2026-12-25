import { prisma } from "@/lib/prisma";
import {
  getStaffTelegramRecipients,
  isTelegramGroupChatId,
  sendTelegramToChat,
} from "@/lib/telegram";

const clip = (value: string, max: number): string =>
  value.replace(/\s+/g, " ").trim().slice(0, max);

/** Sends a support message to personal staff chats. Order groups stay on order alerts only. */
export const notifyStaffAboutSupport = async (input: {
  threadId: string;
  customerName: string;
  customerPhone: string | null;
  body: string;
}): Promise<void> => {
  const staff = (await getStaffTelegramRecipients()).filter(
    (recipient) => !isTelegramGroupChatId(recipient.chatId),
  );
  if (!staff.length) return;

  const who = [input.customerName, input.customerPhone].filter(Boolean).join(" · ");
  const text = [
    "Техподдержка",
    who || "Клиент сайта",
    "",
    clip(input.body, 1500),
    "",
    "Ответьте на это сообщение — клиент увидит ответ на сайте.",
  ].join("\n");

  for (const recipient of staff) {
    const sent = await sendTelegramToChat(recipient.chatId, text);
    if (!sent.ok || !sent.messageId) continue;
    await prisma.supportStaffNotice.upsert({
      where: {
        staffChatId_telegramMessageId: {
          staffChatId: recipient.chatId,
          telegramMessageId: sent.messageId,
        },
      },
      create: {
        threadId: input.threadId,
        staffChatId: recipient.chatId,
        telegramMessageId: sent.messageId,
      },
      update: { threadId: input.threadId },
    });
  }
};
