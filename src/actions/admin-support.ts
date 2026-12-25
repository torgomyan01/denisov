"use server";

import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import {
  appendSupportMessage,
  countUnreadSupport,
  ensureThreadForChat,
  getSupportThread,
  listSupportThreads,
  markSupportThreadRead,
  type SupportMessagePublic,
  type SupportThreadPublic,
} from "@/lib/support";
import {
  getTelegramWebhookInfo,
  isTelegramBotConfigured,
  sendTelegramToChat,
  setTelegramWebhook,
} from "@/lib/telegram";
import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/types/site";

const authError = (error: unknown): string =>
  error instanceof Error && error.message === "Unauthorized"
    ? "Требуется авторизация"
    : error instanceof Error
      ? error.message
      : "Ошибка";

export const listSupportThreadsAction = async (): Promise<
  ActionResult<SupportThreadPublic[]>
> => {
  try {
    await requireAuth();
    return { success: true, data: await listSupportThreads() };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};

export const getSupportThreadAction = async (
  threadId: string,
): Promise<
  ActionResult<{ thread: SupportThreadPublic; messages: SupportMessagePublic[] }>
> => {
  try {
    await requireAuth();
    const id = z.string().trim().min(1).max(64).parse(threadId);
    const data = await getSupportThread(id);
    if (!data) return { success: false, error: "Переписка не найдена" };
    await markSupportThreadRead(id);
    return {
      success: true,
      data: { ...data, thread: { ...data.thread, unreadCount: 0 } },
    };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};

export const getCustomerSupportAction = async (
  customerId: string,
): Promise<
  ActionResult<{
    thread: SupportThreadPublic | null;
    messages: SupportMessagePublic[];
    telegramLinked: boolean;
  }>
> => {
  try {
    await requireAuth();
    const id = z.string().trim().min(1).max(64).parse(customerId);
    const customer = await prisma.customer.findUnique({
      where: { id },
      select: {
        name: true,
        surname: true,
        telegramChatId: true,
        telegramUsername: true,
        supportThread: { select: { id: true } },
      },
    });
    if (!customer) return { success: false, error: "Клиент не найден" };
    if (!customer.supportThread && customer.telegramChatId) {
      await ensureThreadForChat({
        telegramChatId: customer.telegramChatId,
        telegramName: [customer.name, customer.surname].filter(Boolean).join(" "),
        telegramUsername: customer.telegramUsername,
        customerId: id,
      });
    }
    const threadId =
      customer.supportThread?.id ??
      (
        await prisma.supportThread.findUnique({
          where: { customerId: id },
          select: { id: true },
        })
      )?.id;
    if (!threadId) {
      return {
        success: true,
        data: {
          thread: null,
          messages: [],
          telegramLinked: Boolean(customer.telegramChatId),
        },
      };
    }
    const data = await getSupportThread(threadId);
    if (data) await markSupportThreadRead(data.thread.id);
    return {
      success: true,
      data: {
        thread: data ? { ...data.thread, unreadCount: 0 } : null,
        messages: data?.messages ?? [],
        telegramLinked: Boolean(customer.telegramChatId),
      },
    };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};

export const countUnreadSupportAction = async (): Promise<
  ActionResult<{ count: number }>
> => {
  try {
    await requireAuth();
    return { success: true, data: { count: await countUnreadSupport() } };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};

const replySchema = z.object({
  threadId: z.string().trim().min(1).max(64),
  body: z.string().trim().min(1, "Введите ответ").max(4000),
});

export const replySupportAction = async (
  input: unknown,
): Promise<
  ActionResult<{ message: SupportMessagePublic; telegramSent: boolean }>
> => {
  try {
    await requireAuth();
    const parsed = replySchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Проверьте ответ",
      };
    }
    const thread = await prisma.supportThread.findUnique({
      where: { id: parsed.data.threadId },
      select: { id: true, customerId: true, telegramChatId: true },
    });
    if (!thread) return { success: false, error: "Переписка не найдена" };

    const message = await appendSupportMessage({
      threadId: thread.id,
      customerId: thread.customerId,
      body: parsed.data.body,
      source: "admin",
      incrementUnread: false,
    });
    await markSupportThreadRead(thread.id);

    const sent = await sendTelegramToChat(
      thread.telegramChatId,
      parsed.data.body,
    );
    return {
      success: true,
      data: { message, telegramSent: sent.ok },
    };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};

export const attachSupportThreadAction = async (input: {
  threadId: string;
  customerId: string;
}): Promise<ActionResult<SupportThreadPublic>> => {
  try {
    await requireAuth();
    const threadId = z.string().trim().min(1).max(64).parse(input.threadId);
    const customerId = z.string().trim().min(1).max(64).parse(input.customerId);
    const [thread, customer] = await Promise.all([
      prisma.supportThread.findUnique({ where: { id: threadId } }),
      prisma.customer.findUnique({
        where: { id: customerId },
        select: { id: true },
      }),
    ]);
    if (!thread) return { success: false, error: "Переписка не найдена" };
    if (!customer) return { success: false, error: "Клиент не найден" };

    await prisma.customer.updateMany({
      where: { telegramChatId: thread.telegramChatId, id: { not: customerId } },
      data: { telegramChatId: null, telegramUsername: "" },
    });
    await prisma.supportThread.updateMany({
      where: { customerId, id: { not: threadId } },
      data: { customerId: null },
    });
    await prisma.customer.update({
      where: { id: customerId },
      data: {
        telegramChatId: thread.telegramChatId,
        telegramUsername: thread.telegramUsername,
      },
    });
    await prisma.supportThread.update({
      where: { id: threadId },
      data: { customerId },
    });
    await prisma.supportMessage.updateMany({
      where: { threadId },
      data: { customerId },
    });
    const fresh = await getSupportThread(threadId);
    if (!fresh) return { success: false, error: "Переписка не найдена" };
    return { success: true, data: fresh.thread };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};

export const getSupportWebhookStatusAction = async (): Promise<
  ActionResult<{ configured: boolean; url: string; expectedUrl: string }>
> => {
  try {
    await requireAuth();
    const origin = (process.env.SITE_URL?.trim() || "https://cafedenisov.ru").replace(
      /\/$/,
      "",
    );
    const info = isTelegramBotConfigured()
      ? await getTelegramWebhookInfo()
      : { url: "", pending: 0 };
    return {
      success: true,
      data: {
        configured: isTelegramBotConfigured(),
        url: info.url,
        expectedUrl: `${origin}/api/telegram/webhook`,
      },
    };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};

export const connectSupportWebhookAction = async (): Promise<
  ActionResult<{ url: string }>
> => {
  try {
    await requireAuth();
    const origin = (process.env.SITE_URL?.trim() || "").replace(/\/$/, "");
    if (!origin.startsWith("https://")) {
      return {
        success: false,
        error: "Webhook нужен публичный HTTPS-адрес в SITE_URL",
      };
    }
    const url = `${origin}/api/telegram/webhook`;
    const result = await setTelegramWebhook(url);
    if (!result.ok) {
      return { success: false, error: result.error || "Не удалось включить webhook" };
    }
    return { success: true, data: { url } };
  } catch (error) {
    return { success: false, error: authError(error) };
  }
};
