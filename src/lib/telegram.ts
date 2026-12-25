import { createHash } from "crypto";
import {
  ORDER_STATUS_LABELS,
  type OrderPublic,
} from "@/lib/orders";
import { prisma } from "@/lib/prisma";

type TelegramSendResult = {
  ok: boolean;
  blocked?: boolean;
  description?: string;
  messageId?: string;
};

const siteOrigin = (): string => {
  const raw = process.env.SITE_URL?.trim() || "https://cafedenisov.ru";
  return raw.replace(/\/$/, "");
};

/**
 * Bot API base URL. Use the Cloudflare Worker proxy from RU hosting:
 * https://tg-proxy-denisov.and-torgomyan01.workers.dev
 * (same paths as api.telegram.org: /bot<TOKEN>/<method>)
 */
const telegramApiBase = (): string => {
  const raw =
    process.env.TELEGRAM_API_BASE?.trim() ||
    process.env.TG_API_BASE?.trim() ||
    "";
  return raw.replace(/\/$/, "");
};

const telegramBotToken = (): string =>
  process.env.TELEGRAM_BOT_TOKEN?.trim() ||
  process.env.TG_BOT_TOKEN?.trim() ||
  "";

export const isTelegramStaffNotifyConfigured = (): boolean =>
  Boolean(telegramApiBase() && telegramBotToken());

export const isTelegramBotConfigured = isTelegramStaffNotifyConfigured;

/** Secret Telegram sends back in X-Telegram-Bot-Api-Secret-Token. */
export const telegramWebhookSecret = (): string => {
  const explicit = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || "";
  if (explicit) return explicit.slice(0, 256);
  const token = telegramBotToken();
  if (!token) return "";
  return createHash("sha256").update(`denisov-webhook:${token}`).digest("hex");
};

type TelegramApiResult = {
  ok: boolean;
  description?: string;
  result?: unknown;
};

const callTelegramApi = async (
  method: string,
  payload: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<TelegramApiResult> => {
  const base = telegramApiBase();
  const token = telegramBotToken();
  if (!base || !token) return { ok: false, description: "Telegram не настроен" };
  try {
    const res = await fetch(`${base}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = (await res.json().catch(() => null)) as TelegramApiResult | null;
    if (!res.ok || !raw?.ok) {
      return {
        ok: false,
        description: raw?.description || `Telegram ${method} failed`,
      };
    }
    return { ok: true, result: raw.result };
  } catch (error) {
    return {
      ok: false,
      description: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    };
  }
};

export const getTelegramBotUsername = async (): Promise<string> => {
  const fromEnv = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "") || "";
  if (fromEnv) return fromEnv;
  const result = await callTelegramApi("getMe", {});
  const username =
    result.result &&
    typeof result.result === "object" &&
    "username" in result.result &&
    typeof result.result.username === "string"
      ? result.result.username
      : "";
  return username;
};

export const getTelegramWebhookInfo = async (): Promise<{
  url: string;
  pending: number;
}> => {
  const result = await callTelegramApi("getWebhookInfo", {});
  const info =
    result.result && typeof result.result === "object"
      ? (result.result as { url?: unknown; pending_update_count?: unknown })
      : null;
  return {
    url: typeof info?.url === "string" ? info.url : "",
    pending:
      typeof info?.pending_update_count === "number"
        ? info.pending_update_count
        : 0,
  };
};

export const deleteTelegramWebhook = async (): Promise<{
  ok: boolean;
  error?: string;
}> => {
  const result = await callTelegramApi("deleteWebhook", {
    drop_pending_updates: false,
  });
  return result.ok ? { ok: true } : { ok: false, error: result.description };
};

export type TelegramUpdate = {
  update_id?: number;
  message?: unknown;
};

export const getTelegramUpdates = async (
  offset: number,
): Promise<{ ok: boolean; updates: TelegramUpdate[]; error?: string }> => {
  const result = await callTelegramApi(
    "getUpdates",
    {
      offset,
      timeout: 20,
      allowed_updates: ["message"],
    },
    35_000,
  );
  if (!result.ok) {
    return { ok: false, updates: [], error: result.description };
  }
  const updates = Array.isArray(result.result)
    ? result.result.filter(
        (item): item is TelegramUpdate =>
          Boolean(item) && typeof item === "object",
      )
    : [];
  return { ok: true, updates };
};

export const sendTelegramContactRequest = async (
  chatId: string,
  text: string,
): Promise<TelegramSendResult> => {
  const result = await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text: text.slice(0, 4000),
    reply_markup: {
      keyboard: [[{ text: "Отправить телефон", request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
  return result.ok
    ? { ok: true }
    : { ok: false, description: result.description };
};

/** Group and supergroup chat ids are negative, for example -100… */
export const isTelegramGroupChatId = (chatId: string): boolean =>
  chatId.trim().startsWith("-");

/** Active staff Telegram recipients from DB (admin UI). */
export const getStaffTelegramRecipients = async (): Promise<
  Array<{ chatId: string; name: string; title: string }>
> => {
  try {
    const rows = await prisma.staffTelegramRecipient.findMany({
      where: { isActive: true },
      select: { chatId: true, name: true, title: true },
      orderBy: { name: "asc" },
    });
    return rows
      .map((row) => ({
        chatId: row.chatId.trim(),
        name: row.name.trim(),
        title: row.title.trim(),
      }))
      .filter((row) => row.chatId);
  } catch (error) {
    console.info("[tg-admin-recipients]", {
      error: error instanceof Error ? error.message.slice(0, 120) : "unknown",
    });
    return [];
  }
};

/** Send via Cloudflare Telegram proxy. Never throws. */
export const sendTelegramToChat = async (
  chatId: string,
  text: string,
): Promise<TelegramSendResult> => {
  try {
    const base = telegramApiBase();
    const token = telegramBotToken();
    const id = chatId.trim();
    const body = text.trim();
    if (!base || !token || !id || !body) return { ok: false };

    const res = await fetch(`${base}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: id,
        text: body.slice(0, 4000),
        disable_web_page_preview: true,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    const raw = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      error_code?: number;
      result?: { message_id?: number };
    } | null;

    if (res.status === 403 || raw?.error_code === 403) {
      return { ok: false, blocked: true, description: raw?.description };
    }
    if (!res.ok || !raw?.ok) {
      console.info("[tg-send-fail]", {
        chatId: id,
        status: res.status,
        description: raw?.description?.slice(0, 160),
      });
      return { ok: false, description: raw?.description };
    }
    return {
      ok: true,
      messageId:
        raw.result?.message_id != null ? String(raw.result.message_id) : undefined,
    };
  } catch (error) {
    console.info("[tg-send-error]", {
      chatId,
      name: error instanceof Error ? error.name : "unknown",
      message: error instanceof Error ? error.message.slice(0, 160) : "unknown",
    });
    return { ok: false };
  }
};

const formatMoneyRub = (rub: number): string =>
  `${Math.max(0, Math.round(rub)).toLocaleString("ru-RU")} ₽`;

const formatOrderWhen = (order: OrderPublic): string => {
  if (order.isPreorder && order.preorderSlotLabel) {
    return order.preorderSlotLabel;
  }
  if (order.timeMode === "scheduled" && order.scheduledAt) {
    try {
      return new Date(order.scheduledAt).toLocaleString("ru-RU", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Moscow",
      });
    } catch {
      return order.scheduledAt;
    }
  }
  return "Как можно скорее";
};

/** Full new-order alert for staff Telegram chats. */
export const formatAdminNewOrderTelegramText = (order: OrderPublic): string => {
  const adminUrl = `${siteOrigin()}/admin#order/${order.id}`;
  const mode =
    order.fulfillmentMode === "delivery" ? "Доставка" : "Самовывоз";
  const lines: string[] = [
    order.isPreorder ? "🆕 Новый НГ предзаказ · Денисов" : "🆕 Новый заказ · Денисов",
    `№ ${order.number}`,
    `Статус: ${ORDER_STATUS_LABELS[order.status]}`,
    "",
    `Клиент: ${order.customerName || "—"}`,
    `Телефон: ${order.customerPhone || "—"}`,
  ];
  if (order.customerEmail) {
    lines.push(`Email: ${order.customerEmail}`);
  }
  lines.push("", `Получение: ${mode}`, `Время: ${formatOrderWhen(order)}`);

  if (order.isPreorder) {
    lines.push(
      `Подача: ${
        order.servingMode === "own_dishes"
          ? "В вашей посуде"
          : order.servingMode === "cafe_packaging"
            ? "В упаковке кафе"
            : "—"
      }`,
    );
    if (order.prepaymentRub > 0) {
      lines.push(`Предоплата: ${formatMoneyRub(order.prepaymentRub)}`);
    }
  }

  if (order.fulfillmentMode === "pickup") {
    lines.push(`Точка: ${order.pickupPointName || "—"}`);
    if (order.pickupPointAddress) {
      lines.push(`Адрес точки: ${order.pickupPointAddress}`);
    }
  } else {
    lines.push(`Адрес: ${order.deliveryAddress || "—"}`);
    if (order.deliveryApartment) lines.push(`Кв./офис: ${order.deliveryApartment}`);
    if (order.deliveryEntrance) lines.push(`Подъезд: ${order.deliveryEntrance}`);
    if (order.deliveryFloor) lines.push(`Этаж: ${order.deliveryFloor}`);
    if (order.deliveryIntercom) lines.push(`Домофон: ${order.deliveryIntercom}`);
    if (order.deliveryCourierComment) {
      lines.push(`Комментарий курьеру: ${order.deliveryCourierComment}`);
    }
  }

  lines.push("", "Состав:");
  for (const item of order.items) {
    lines.push(
      `• ${item.name} × ${item.qty} — ${formatMoneyRub(item.lineTotalRub)}`,
    );
  }

  if (order.deliveryFeeRub > 0) {
    lines.push(`Доставка: ${formatMoneyRub(order.deliveryFeeRub)}`);
  }
  lines.push(`Итого: ${formatMoneyRub(order.totalRub)}`);

  if (order.utensils > 0) {
    lines.push(`Приборы: ${order.utensils}`);
  }
  if (order.comment.trim()) {
    lines.push(`Комментарий гостя: ${order.comment.trim()}`);
  }

  lines.push("", `Открыть в админке: ${adminUrl}`);
  return lines.join("\n");
};

/**
 * Notify staff chats about a new order.
 * Await from `after()` — fire-and-forget can be aborted when the action finishes.
 */
export const notifyAdminsNewOrder = async (
  order: OrderPublic,
): Promise<void> => {
  if (!isTelegramStaffNotifyConfigured()) {
    console.info("[tg-admin]", {
      configured: false,
      orderNumber: order.number,
    });
    return;
  }
  const recipients = await getStaffTelegramRecipients();
  if (!recipients.length) {
    console.info("[tg-admin]", { count: 0, orderNumber: order.number });
    return;
  }
  const text = formatAdminNewOrderTelegramText(order);
  const results = await Promise.all(
    recipients.map(async (recipient) => {
      const result = await sendTelegramToChat(recipient.chatId, text);
      console.info("[tg-admin-send]", {
        chatId: recipient.chatId,
        name: recipient.name,
        title: recipient.title || undefined,
        ok: result.ok,
        blocked: Boolean(result.blocked),
      });
      return result;
    }),
  );
  console.info("[tg-admin]", {
    count: recipients.length,
    ok: results.filter((r) => r.ok).length,
    orderNumber: order.number,
  });
};
