import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/phone";
import type { SupportMessageSource } from "@prisma/client";

export type SupportMessagePublic = {
  id: string;
  body: string;
  source: SupportMessageSource;
  createdAt: string;
};

export type SupportThreadPublic = {
  id: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  telegramChatId: string | null;
  telegramName: string;
  telegramUsername: string;
  unreadCount: number;
  lastMessageAt: string;
  lastPreview: string;
  linked: boolean;
};

const previewOf = (body: string): string => body.replace(/\s+/g, " ").trim().slice(0, 280);

export const newTelegramLinkCode = (): string =>
  randomBytes(16).toString("hex");

export const toSupportMessagePublic = (row: {
  id: string;
  body: string;
  source: SupportMessageSource;
  createdAt: Date;
}): SupportMessagePublic => ({
  id: row.id,
  body: row.body,
  source: row.source,
  createdAt: row.createdAt.toISOString(),
});

export const toSupportThreadPublic = (row: {
  id: string;
  customerId: string | null;
  telegramChatId: string | null;
  telegramName: string;
  telegramUsername: string;
  unreadCount: number;
  lastMessageAt: Date;
  lastPreview: string;
  customer: { name: string; surname: string; phone: string | null } | null;
}): SupportThreadPublic => {
  const customerName = row.customer
    ? [row.customer.name, row.customer.surname].filter(Boolean).join(" ").trim()
    : "";
  return {
    id: row.id,
    customerId: row.customerId,
    customerName: customerName || row.telegramName || "Клиент",
    customerPhone: row.customer?.phone ?? null,
    telegramChatId: row.telegramChatId,
    telegramName: row.telegramName,
    telegramUsername: row.telegramUsername,
    unreadCount: row.unreadCount,
    lastMessageAt: row.lastMessageAt.toISOString(),
    lastPreview: row.lastPreview,
    linked: Boolean(row.customerId),
  };
};

const threadInclude = {
  customer: { select: { name: true, surname: true, phone: true } },
} as const;

export const listSupportThreads = async (): Promise<SupportThreadPublic[]> => {
  const rows = await prisma.supportThread.findMany({
    include: threadInclude,
    orderBy: [{ unreadCount: "desc" }, { lastMessageAt: "desc" }],
    take: 200,
  });
  return rows.map(toSupportThreadPublic);
};

export const getSupportThread = async (
  threadId: string,
): Promise<{ thread: SupportThreadPublic; messages: SupportMessagePublic[] } | null> => {
  const row = await prisma.supportThread.findUnique({
    where: { id: threadId },
    include: {
      ...threadInclude,
      messages: { orderBy: { createdAt: "asc" }, take: 300 },
    },
  });
  if (!row) return null;
  return {
    thread: toSupportThreadPublic(row),
    messages: row.messages.map(toSupportMessagePublic),
  };
};

export const markSupportThreadRead = async (threadId: string): Promise<void> => {
  await prisma.supportThread.updateMany({
    where: { id: threadId, unreadCount: { gt: 0 } },
    data: { unreadCount: 0 },
  });
};

export const countUnreadSupport = async (): Promise<number> => {
  const agg = await prisma.supportThread.aggregate({
    _sum: { unreadCount: true },
  });
  return agg._sum.unreadCount ?? 0;
};

export const appendSupportMessage = async (input: {
  threadId: string;
  customerId: string | null;
  body: string;
  source: SupportMessageSource;
  telegramMessageId?: string | null;
  incrementUnread: boolean;
  incrementCustomerUnread?: boolean;
}): Promise<SupportMessagePublic> => {
  const body = input.body.trim().slice(0, 4000);
  if (input.telegramMessageId) {
    const duplicate = await prisma.supportMessage.findFirst({
      where: {
        threadId: input.threadId,
        telegramMessageId: input.telegramMessageId,
      },
    });
    if (duplicate) return toSupportMessagePublic(duplicate);
  }
  const created = await prisma.$transaction(async (tx) => {
    const message = await tx.supportMessage.create({
      data: {
        threadId: input.threadId,
        customerId: input.customerId,
        body,
        source: input.source,
        telegramMessageId: input.telegramMessageId || null,
      },
    });
    await tx.supportThread.update({
      where: { id: input.threadId },
      data: {
        lastMessageAt: message.createdAt,
        lastPreview: previewOf(body),
        ...(input.incrementUnread ? { unreadCount: { increment: 1 } } : {}),
        ...(input.incrementCustomerUnread
          ? { customerUnreadCount: { increment: 1 } }
          : {}),
      },
    });
    return message;
  });
  return toSupportMessagePublic(created);
};

export const ensureThreadForCustomer = async (
  customerId: string,
): Promise<{ id: string; customerId: string | null }> => {
  const existing = await prisma.supportThread.findUnique({
    where: { customerId },
    select: { id: true, customerId: true },
  });
  if (existing) return existing;

  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { name: true, surname: true },
  });
  const created = await prisma.supportThread.create({
    data: {
      customerId,
      telegramName: [customer?.name, customer?.surname].filter(Boolean).join(" "),
    },
    select: { id: true, customerId: true },
  });
  return created;
};

export const ensureThreadForChat = async (input: {
  telegramChatId: string;
  telegramName: string;
  telegramUsername: string;
  customerId?: string | null;
}): Promise<{ id: string; customerId: string | null }> => {
  const existing = await prisma.supportThread.findUnique({
    where: { telegramChatId: input.telegramChatId },
    select: { id: true, customerId: true },
  });
  if (existing) {
    if (input.customerId && existing.customerId !== input.customerId) {
      await prisma.supportThread.update({
        where: { id: existing.id },
        data: {
          customerId: input.customerId,
          telegramName: input.telegramName,
          telegramUsername: input.telegramUsername,
        },
      });
      await prisma.supportMessage.updateMany({
        where: { threadId: existing.id },
        data: { customerId: input.customerId },
      });
      return { id: existing.id, customerId: input.customerId };
    }
    return existing;
  }

  if (input.customerId) {
    const byCustomer = await prisma.supportThread.findUnique({
      where: { customerId: input.customerId },
      select: { id: true },
    });
    if (byCustomer) {
      await prisma.supportThread.update({
        where: { id: byCustomer.id },
        data: {
          telegramChatId: input.telegramChatId,
          telegramName: input.telegramName,
          telegramUsername: input.telegramUsername,
        },
      });
      return { id: byCustomer.id, customerId: input.customerId };
    }
  }

  const created = await prisma.supportThread.create({
    data: {
      telegramChatId: input.telegramChatId,
      telegramName: input.telegramName,
      telegramUsername: input.telegramUsername,
      customerId: input.customerId ?? null,
    },
    select: { id: true, customerId: true },
  });
  return created;
};

export const linkCustomerTelegram = async (input: {
  customerId: string;
  telegramChatId: string;
  telegramName: string;
  telegramUsername: string;
}): Promise<void> => {
  await prisma.$transaction(async (tx) => {
    await tx.customer.updateMany({
      where: {
        telegramChatId: input.telegramChatId,
        id: { not: input.customerId },
      },
      data: { telegramChatId: null, telegramUsername: "" },
    });
    await tx.customer.update({
      where: { id: input.customerId },
      data: {
        telegramChatId: input.telegramChatId,
        telegramUsername: input.telegramUsername,
        telegramLinkCode: null,
      },
    });
  });
  await ensureThreadForChat({
    telegramChatId: input.telegramChatId,
    telegramName: input.telegramName,
    telegramUsername: input.telegramUsername,
    customerId: input.customerId,
  });
};

export const findCustomerByLinkCode = async (code: string) =>
  prisma.customer.findUnique({
    where: { telegramLinkCode: code },
    select: { id: true, name: true },
  });

export const findCustomerByPhone = async (phoneRaw: string) => {
  const phone = normalizePhone(phoneRaw);
  if (!phone) return null;
  return prisma.customer.findUnique({
    where: { phone },
    select: { id: true, name: true },
  });
};

export const findCustomerByTelegramChat = async (chatId: string) =>
  prisma.customer.findUnique({
    where: { telegramChatId: chatId },
    select: { id: true, name: true },
  });
