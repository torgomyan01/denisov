"use server";

import { z } from "zod";
import { getCustomer, requireCustomer } from "@/lib/customer-auth";
import { prisma } from "@/lib/prisma";
import {
  appendSupportMessage,
  ensureThreadForCustomer,
  toSupportMessagePublic,
  type SupportMessagePublic,
} from "@/lib/support";
import { notifyStaffAboutSupport } from "@/lib/support-notify";
import type { ActionResult } from "@/types/site";

const bodySchema = z.object({
  body: z.string().trim().min(1, "Введите сообщение").max(4000),
});

export type CustomerSupportState = {
  loggedIn: boolean;
  unread: number;
  messages: SupportMessagePublic[];
};

const loadMessages = async (
  threadId: string,
): Promise<SupportMessagePublic[]> => {
  const rows = await prisma.supportMessage.findMany({
    where: { threadId },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  return rows.map(toSupportMessagePublic);
};

export const getCustomerSupportAction = async (): Promise<
  ActionResult<CustomerSupportState>
> => {
  try {
    const customer = await getCustomer();
    if (!customer) {
      return {
        success: true,
        data: { loggedIn: false, unread: 0, messages: [] },
      };
    }
    const thread = await prisma.supportThread.findUnique({
      where: { customerId: customer.id },
      select: { id: true, customerUnreadCount: true },
    });
    if (!thread) {
      return {
        success: true,
        data: { loggedIn: true, unread: 0, messages: [] },
      };
    }
    return {
      success: true,
      data: {
        loggedIn: true,
        unread: thread.customerUnreadCount,
        messages: await loadMessages(thread.id),
      },
    };
  } catch {
    return { success: false, error: "Не удалось загрузить переписку" };
  }
};

export const markCustomerSupportReadAction = async (): Promise<
  ActionResult<{ unread: number }>
> => {
  try {
    const customer = await requireCustomer();
    await prisma.supportThread.updateMany({
      where: { customerId: customer.id, customerUnreadCount: { gt: 0 } },
      data: { customerUnreadCount: 0 },
    });
    return { success: true, data: { unread: 0 } };
  } catch (error) {
    const message =
      error instanceof Error && error.message === "Unauthorized"
        ? "Войдите в аккаунт"
        : "Не удалось отметить прочитанным";
    return { success: false, error: message };
  }
};

export const sendCustomerSupportAction = async (
  input: unknown,
): Promise<ActionResult<CustomerSupportState>> => {
  try {
    const customer = await requireCustomer();
    const parsed = bodySchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Введите сообщение",
      };
    }

    const thread = await ensureThreadForCustomer(customer.id);
    await appendSupportMessage({
      threadId: thread.id,
      customerId: customer.id,
      body: parsed.data.body,
      source: "site",
      incrementUnread: true,
    });
    await prisma.supportThread.update({
      where: { id: thread.id },
      data: { customerUnreadCount: 0 },
    });

    const profile = await prisma.customer.findUnique({
      where: { id: customer.id },
      select: { name: true, surname: true, phone: true },
    });
    await notifyStaffAboutSupport({
      threadId: thread.id,
      customerName: [profile?.name, profile?.surname].filter(Boolean).join(" "),
      customerPhone: profile?.phone ?? null,
      body: parsed.data.body,
    });

    return {
      success: true,
      data: {
        loggedIn: true,
        unread: 0,
        messages: await loadMessages(thread.id),
      },
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message === "Unauthorized"
        ? "Войдите в аккаунт"
        : "Не удалось отправить сообщение";
    return { success: false, error: message };
  }
};
