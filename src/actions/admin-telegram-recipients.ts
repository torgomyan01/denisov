"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  isTelegramStaffNotifyConfigured,
  sendTelegramToChat,
} from "@/lib/telegram";
import type { ActionResult } from "@/types/site";

export type StaffTelegramRecipientRow = {
  id: string;
  chatId: string;
  name: string;
  title: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

const chatIdSchema = z
  .string()
  .trim()
  .regex(/^-?\d{5,20}$/, "Chat id — число (например 809580214)");

const createSchema = z.object({
  chatId: chatIdSchema,
  name: z.string().trim().min(1, "Укажите имя").max(120),
  title: z.string().trim().max(120).optional(),
});

const updateSchema = z.object({
  id: z.string().min(1),
  chatId: chatIdSchema,
  name: z.string().trim().min(1, "Укажите имя").max(120),
  title: z.string().trim().max(120).optional(),
  isActive: z.boolean().optional(),
});

const toRow = (row: {
  id: string;
  chatId: string;
  name: string;
  title: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): StaffTelegramRecipientRow => ({
  id: row.id,
  chatId: row.chatId,
  name: row.name,
  title: row.title,
  isActive: row.isActive,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const actionError = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message === "Unauthorized") {
    return "Требуется авторизация";
  }
  if (
    error instanceof Error &&
    (/staffTelegramRecipient/i.test(error.message) ||
      /Cannot read properties of undefined/i.test(error.message))
  ) {
    return "Prisma client устарел — перезапустите npm run dev";
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  ) {
    return "Этот chat id уже добавлен";
  }
  if (error instanceof Error && error.message.trim()) {
    console.error("[staff-telegram]", error.message);
    return error.message.slice(0, 180);
  }
  return fallback;
};

export const listStaffTelegramRecipientsAction = async (): Promise<
  ActionResult<StaffTelegramRecipientRow[]>
> => {
  try {
    await requireAuth();
    const rows = await prisma.staffTelegramRecipient.findMany({
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    });
    return { success: true, data: rows.map(toRow) };
  } catch (error) {
    return { success: false, error: actionError(error, "Нет доступа") };
  }
};

export const createStaffTelegramRecipientAction = async (
  input: unknown,
): Promise<ActionResult<StaffTelegramRecipientRow>> => {
  try {
    await requireAuth();
    const parsed = createSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Проверьте данные",
      };
    }

    const chatId = parsed.data.chatId;
    const existing = await prisma.staffTelegramRecipient.findUnique({
      where: { chatId },
    });
    if (existing) {
      return { success: false, error: "Этот chat id уже добавлен" };
    }

    const row = await prisma.staffTelegramRecipient.create({
      data: {
        chatId,
        name: parsed.data.name,
        title: (parsed.data.title ?? "").trim(),
        isActive: true,
      },
    });
    revalidatePath("/admin");
    return { success: true, data: toRow(row) };
  } catch (error) {
    return { success: false, error: actionError(error, "Не удалось добавить") };
  }
};

export const updateStaffTelegramRecipientAction = async (
  input: unknown,
): Promise<ActionResult<StaffTelegramRecipientRow>> => {
  try {
    await requireAuth();
    const parsed = updateSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Проверьте данные",
      };
    }

    const clash = await prisma.staffTelegramRecipient.findFirst({
      where: {
        chatId: parsed.data.chatId,
        NOT: { id: parsed.data.id },
      },
    });
    if (clash) {
      return { success: false, error: "Этот chat id уже используется" };
    }

    const row = await prisma.staffTelegramRecipient.update({
      where: { id: parsed.data.id },
      data: {
        chatId: parsed.data.chatId,
        name: parsed.data.name,
        title: (parsed.data.title ?? "").trim(),
        ...(typeof parsed.data.isActive === "boolean"
          ? { isActive: parsed.data.isActive }
          : {}),
      },
    });
    revalidatePath("/admin");
    return { success: true, data: toRow(row) };
  } catch (error) {
    return { success: false, error: actionError(error, "Не удалось сохранить") };
  }
};

export const deleteStaffTelegramRecipientAction = async (
  id: string,
): Promise<ActionResult<{ ok: true }>> => {
  try {
    await requireAuth();
    if (!id?.trim()) {
      return { success: false, error: "Не найден" };
    }
    await prisma.staffTelegramRecipient.delete({ where: { id } });
    revalidatePath("/admin");
    return { success: true, data: { ok: true } };
  } catch (error) {
    return { success: false, error: actionError(error, "Не удалось удалить") };
  }
};

/** Send a short test message to one staff chat via the Cloudflare proxy. */
export const testStaffTelegramRecipientAction = async (
  id: string,
): Promise<ActionResult<{ ok: true }>> => {
  try {
    await requireAuth();
    if (!id?.trim()) {
      return { success: false, error: "Не найден" };
    }
    const row = await prisma.staffTelegramRecipient.findUnique({
      where: { id },
    });
    if (!row) {
      return { success: false, error: "Получатель не найден" };
    }
    if (!isTelegramStaffNotifyConfigured()) {
      return {
        success: false,
        error: "Не настроен TELEGRAM_API_BASE / TG_BOT_TOKEN",
      };
    }
    const result = await sendTelegramToChat(
      row.chatId,
      `✅ Тест Денисов\nПолучатель: ${row.name}${row.title ? ` (${row.title})` : ""}\nАлерты о новых заказах работают.`,
    );
    if (!result.ok) {
      return {
        success: false,
        error: result.blocked
          ? "Бот заблокирован этим чатом — попросите написать /start"
          : result.description || "Не удалось отправить",
      };
    }
    return { success: true, data: { ok: true } };
  } catch (error) {
    return { success: false, error: actionError(error, "Ошибка теста") };
  }
};
