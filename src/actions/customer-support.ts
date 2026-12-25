"use server";

import { requireCustomer } from "@/lib/customer-auth";
import { newTelegramLinkCode } from "@/lib/support";
import { getTelegramBotUsername } from "@/lib/telegram";
import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/types/site";

export const createTelegramSupportLinkAction = async (): Promise<
  ActionResult<{ url: string; linked: boolean }>
> => {
  try {
    const customer = await requireCustomer();
    const row = await prisma.customer.findUnique({
      where: { id: customer.id },
      select: { telegramChatId: true },
    });
    if (row?.telegramChatId) {
      return { success: true, data: { url: "", linked: true } };
    }
    const username = await getTelegramBotUsername();
    if (!username) {
      return { success: false, error: "Telegram-бот пока не настроен" };
    }
    const code = newTelegramLinkCode();
    await prisma.customer.update({
      where: { id: customer.id },
      data: { telegramLinkCode: code },
    });
    return {
      success: true,
      data: {
        linked: false,
        url: `https://t.me/${username}?start=link_${code}`,
      },
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message === "Unauthorized"
        ? "Войдите в аккаунт"
        : "Не удалось создать ссылку";
    return { success: false, error: message };
  }
};
