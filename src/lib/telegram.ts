import {
  ORDER_STATUS_LABELS,
  type OrderPublic,
} from "@/lib/orders";
import { prisma } from "@/lib/prisma";

type TelegramSendResult = {
  ok: boolean;
  blocked?: boolean;
  description?: string;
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
    return { ok: true };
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
