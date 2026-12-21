import { randomUUID } from "crypto";
import { getIikoConfig, isIikoConfigured, type IikoConfig } from "@/lib/iiko/config";
import { IikoApiError, iikoRequest } from "@/lib/iiko/client";
import {
  loadIikoCreateLookups,
  loadIikoExternalMenuId,
} from "@/lib/iiko/catalog-cache";
import { isIikoSimpleModifierGroupId } from "@/lib/iiko/menu";
import { fetchIikoDeliveriesByIds } from "@/lib/iiko/sync-status";
import { formatCafeDateTimeForIiko } from "@/lib/cafe-time";
import { rubFromPriceString } from "@/lib/orders";

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Transient iiko failures we should retry from our side. */
export const isRetriableIikoCreationError = (error: string): boolean => {
  const t = error.toLowerCase();
  if (
    t.includes("не настроен") ||
    t.includes("некорректн") ||
    t.includes("телефон") ||
    t.includes("productid") ||
    t.includes("uuid") ||
    t.includes("нет iiko") ||
    t.includes("payment_type") ||
    t.includes("payment type")
  ) {
    return false;
  }
  // Format mismatch is fixed in our payload; a later retry can succeed.
  if (t.includes("unsupported address format")) {
    return true;
  }
  if (!t.trim()) return true;
  return (
    t.includes("timeout") ||
    t.includes("transited to error") ||
    t.includes("creationstatus=error") ||
    t.includes("creation status") ||
    t.includes("временно") ||
    t.includes("try again") ||
    t.includes("unavailable") ||
    t.includes("econnreset") ||
    t.includes("etimedout") ||
    t.includes("socket") ||
    t.includes("502") ||
    t.includes("503") ||
    t.includes("504") ||
    t.includes("429") ||
    t.includes("network") ||
    t.includes("fetch failed") ||
    t.includes("iiko вернул creationstatus=error")
  );
};

export type IikoCreateModifier = {
  productId: string;
  productGroupId: string;
  amount: number;
  name?: string;
};

export type IikoCreateLine = {
  /** Our MenuItem id (for errors) */
  productId: string;
  name: string;
  /** iiko product UUID */
  iikoProductId: string;
  price: string;
  qty: number;
  /** iiko size UUID when the dish has a size scale. */
  productSizeId?: string;
  /** Required / selected modifiers (productGroupId + child productId). */
  modifiers?: IikoCreateModifier[];
};

export type IikoCreateOrderInput = {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  fulfillmentMode: "pickup" | "delivery";
  comment: string;
  utensils: number;
  totalRub: number;
  deliveryFeeRub: number;
  paymentStatus: "pending" | "paid" | "failed" | "refunded";
  /** sber | on_receipt — needed so pending online is not labeled «при получении» */
  paymentMethod?: string;
  timeMode: string;
  scheduledAt: Date | null;
  deliveryAddress: string;
  deliveryApartment: string;
  deliveryEntrance: string;
  deliveryFloor: string;
  deliveryIntercom: string;
  deliveryCourierComment: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  items: IikoCreateLine[];
  /** Stable iiko order UUID. Reused while creation is still in progress. */
  iikoOrderId?: string;
};

export type IikoCreateOrderResult =
  | {
      ok: true;
      iikoOrderId: string;
      correlationId: string;
      creationStatus: string;
    }
  | {
      ok: false;
      error: string;
      iikoOrderId?: string;
      correlationId?: string;
      creationStatus?: string;
    };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isIikoProductId = (value: string): boolean => UUID_RE.test(value.trim());

/** Normalize RU phones to +7… as required by iiko. */
export const normalizeIikoPhone = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("+")) {
    const digits = trimmed.slice(1).replace(/\D/g, "");
    return digits.length >= 8 ? `+${digits}` : null;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 11 && (digits.startsWith("7") || digits.startsWith("8"))) {
    return `+7${digits.slice(1)}`;
  }
  if (digits.length === 10) {
    return `+7${digits}`;
  }
  if (digits.length >= 8) {
    return `+${digits}`;
  }
  return null;
};

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** City-format line1: city, street and house. Flat and entrance stay separate. */
export const buildIikoCityAddressLine = (
  address: string,
  city: string,
): string => {
  const cleaned = address.replace(/\s+/g, " ").trim();
  const cityClean = city.replace(/\s+/g, " ").trim();
  if (!cleaned) return cityClean.slice(0, 250);
  if (!cityClean) return cleaned.slice(0, 250);
  const cityMentioned = new RegExp(escapeRegExp(cityClean), "i").test(cleaned);
  const line = cityMentioned ? cleaned : `${cityClean}, ${cleaned}`;
  return line.slice(0, 250);
};

const formatCompleteBefore = (date: Date): string =>
  formatCafeDateTimeForIiko(date);

const SCHEDULE_MIN_AHEAD_MS = 60_000;

export const buildIikoOrderComment = (input: {
  comment: string;
  utensils: number;
  fulfillmentMode: "pickup" | "delivery";
  paymentStatus: "pending" | "paid" | "failed" | "refunded";
  paymentMethod?: string;
  deliveryCourierComment?: string;
  deliveryFeeRub?: number;
}): string => {
  const parts: string[] = [];
  if (input.comment.trim()) parts.push(input.comment.trim());
  if (input.utensils > 0) parts.push(`Приборы: ${input.utensils}`);
  if (input.fulfillmentMode === "pickup") {
    parts.push("Самовывоз (сайт Денисов)");
  }
  if ((input.deliveryFeeRub ?? 0) > 0) {
    parts.push(`Доставка: ${Math.round(input.deliveryFeeRub ?? 0)} ₽`);
  }
  if (input.paymentStatus === "paid") {
    parts.push("Оплата: онлайн");
  } else if (input.paymentStatus === "refunded") {
    parts.push("Оплата: возврат на карту");
  } else if (input.paymentStatus === "failed") {
    parts.push("Оплата: онлайн не прошла — ожидает повторной оплаты");
  } else if (input.paymentMethod === "sber") {
    parts.push("Оплата: онлайн (ожидает)");
  } else {
    parts.push("Оплата: при получении");
  }
  const courier = (input.deliveryCourierComment || "").trim();
  if (courier) parts.push(`Курьеру: ${courier}`);
  return parts.join(". ").slice(0, 500);
};

const buildComment = (input: IikoCreateOrderInput): string =>
  buildIikoOrderComment({
    ...input,
    deliveryFeeRub: input.deliveryFeeRub,
  });

const IIKO_ADDRESS_FIELD_MAX = 10;
const IIKO_PHONE_MAX = 40;
const TRANSPORT_TO_FRONT_TIMEOUT_SEC = 60;

const clipAddressField = (
  value: string,
): { value: string | null; overflow: string } => {
  const trimmed = value.trim();
  if (!trimmed) return { value: null, overflow: "" };
  if (trimmed.length <= IIKO_ADDRESS_FIELD_MAX) {
    return { value: trimmed, overflow: "" };
  }
  return {
    value: trimmed.slice(0, IIKO_ADDRESS_FIELD_MAX),
    overflow: trimmed,
  };
};

type CommandStatusResponse = {
  state?: string;
  errorReason?: string | null;
  exception?: { message?: string; description?: string } | string | null;
};

/**
 * POS does not add a delivery service (`addDeliveryServiceCost: false`) and the
 * menu has no delivery product. Pay only the dish total; the site fee stays in the comment.
 */
export const iikoPayableRub = (
  totalRub: number,
  deliveryFeeRub: number,
): number =>
  Math.max(0, Math.round(totalRub) - Math.max(0, Math.round(deliveryFeeRub)));

/** Website payment type «Сайт»: external processing, receipt is issued outside iikoFront. */
const buildExternalPayment = (
  sumRub: number,
  config: IikoConfig,
): Record<string, unknown> => ({
  paymentTypeKind: config.paymentTypeKind || "Card",
  sum: Math.round(sumRub),
  paymentTypeId: config.paymentTypeId,
  isProcessedExternally: true,
  isFiscalizedExternally: false,
});

export const iikoModifiersFromStoredJson = (
  raw: string | null | undefined,
): IikoCreateModifier[] => {
  if (!raw?.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: IikoCreateModifier[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== "object") continue;
      const item = row as Record<string, unknown>;
      const productId = String(item.productId || "").trim();
      const productGroupId = String(
        item.groupId || item.productGroupId || "",
      ).trim();
      if (!productId) continue;
      out.push({
        productId,
        productGroupId,
        amount: Math.max(1, Math.min(99, Math.round(Number(item.amount) || 1))),
        name: String(item.name || ""),
      });
    }
    return out;
  } catch {
    return [];
  }
};

const commandErrorText = (response: CommandStatusResponse): string => {
  if (typeof response.exception === "string" && response.exception.trim()) {
    return response.exception.trim();
  }
  if (response.exception && typeof response.exception === "object") {
    const nested =
      response.exception.message || response.exception.description || "";
    if (nested.trim()) return nested.trim();
  }
  return String(response.errorReason || "").trim();
};

type CreateDeliveryResponse = {
  correlationId?: string;
  orderInfo?: {
    id?: string;
    creationStatus?: string;
    errorInfo?: { message?: string; description?: string; code?: string };
  };
};

export const createIikoDeliveryOrder = async (
  input: IikoCreateOrderInput,
  config: IikoConfig = getIikoConfig(),
): Promise<IikoCreateOrderResult> => {
  if (!isIikoConfigured(config)) {
    return { ok: false, error: "iiko не настроен (нет API ключей / organizationId)" };
  }

  const phone = normalizeIikoPhone(input.customerPhone);
  if (!phone) {
    return { ok: false, error: "Некорректный телефон для iiko (нужен +…)" };
  }

  for (const line of input.items) {
    if (!isIikoProductId(line.iikoProductId)) {
      return {
        ok: false,
        error: `У «${line.name}» нет корректного iikoProductId (UUID)`,
      };
    }
  }

  const orderId =
    input.iikoOrderId && isIikoProductId(input.iikoOrderId)
      ? input.iikoOrderId.trim()
      : randomUUID();
  const orderServiceType =
    input.fulfillmentMode === "delivery" ? "DeliveryByCourier" : "DeliveryByClient";
  const lookups = await loadIikoCreateLookups();
  const menuId = await loadIikoExternalMenuId();

  const items = input.items.map((line) => {
    const lookup = lookups.get(line.iikoProductId.trim());
    const chargedUnit = rubFromPriceString(line.price, 1);
    const modifiers = (line.modifiers || [])
      .filter((mod) => isIikoProductId(mod.productId) && mod.amount > 0)
      .map((mod) => {
        const groupId = mod.productGroupId.trim();
        const amount = Math.max(1, Math.min(99, Math.round(mod.amount)));
        const catalogPrice =
          lookup?.modifierPriceByKey.get(`${groupId}:${mod.productId.trim()}`) ??
          lookup?.modifierPriceByKey.get(mod.productId.trim());
        const payload: Record<string, unknown> = {
          productId: mod.productId.trim(),
          amount,
        };
        // Omit price when the catalog has none: a sent 0 would lock the POS price at zero.
        if (typeof catalogPrice === "number" && Number.isFinite(catalogPrice)) {
          payload.price = catalogPrice;
        }
        if (groupId && isIikoProductId(groupId) && !isIikoSimpleModifierGroupId(groupId)) {
          payload.productGroupId = groupId;
        }
        return payload;
      });
    const modifierExtra = modifiers.reduce((sum, mod) => {
      const price = typeof mod.price === "number" ? mod.price : 0;
      const amount = typeof mod.amount === "number" ? mod.amount : 1;
      return sum + price * amount;
    }, 0);
    // line.price is the charged unit (dish + modifiers). iiko adds modifier prices on top.
    const unitRub = Math.max(0, chargedUnit - modifierExtra);
    const sizeId = (line.productSizeId || lookup?.productSizeId || "").trim();

    return {
      type: "Product" as const,
      productId: line.iikoProductId.trim(),
      amount: Math.max(1, Math.min(999, line.qty)),
      price: unitRub,
      positionId: randomUUID(),
      ...(isIikoProductId(sizeId) ? { productSizeId: sizeId } : {}),
      ...(modifiers.length ? { modifiers } : {}),
    };
  });

  const orderBody: Record<string, unknown> = {
    id: orderId,
    ...(menuId ? { menuId } : {}),
    ...(config.priceCategoryId && isIikoProductId(config.priceCategoryId)
      ? { priceCategoryId: config.priceCategoryId }
      : {}),
    externalNumber: input.orderNumber.slice(0, 50),
    phone: phone.slice(0, IIKO_PHONE_MAX),
    orderServiceType,
    comment: (() => {
      const base = buildComment(input);
      const scheduledExpired =
        input.timeMode === "scheduled" &&
        input.scheduledAt &&
        input.scheduledAt.getTime() <= Date.now() + SCHEDULE_MIN_AHEAD_MS;
      const note = scheduledExpired
        ? "Запрошенное время уже прошло — готовить как можно скорее"
        : "";
      return [base, note].filter(Boolean).join(". ").slice(0, 500) || null;
    })(),
    customer: {
      type: "one-time",
      name: (input.customerName || "Гость").slice(0, 60),
    },
    guests: {
      count: Math.max(0, Math.min(99, Math.round(input.utensils) || 0)),
    },
    items,
    sourceKey: config.sourceKey.slice(0, 100) || null,
  };

  if (
    input.timeMode === "scheduled" &&
    input.scheduledAt &&
    input.scheduledAt.getTime() > Date.now() + SCHEDULE_MIN_AHEAD_MS
  ) {
    orderBody.completeBefore = formatCompleteBefore(input.scheduledAt);
  }

  if (input.fulfillmentMode === "delivery") {
    const line1 = buildIikoCityAddressLine(input.deliveryAddress, config.city);
    const flat = clipAddressField(input.deliveryApartment);
    const entrance = clipAddressField(input.deliveryEntrance);
    const floor = clipAddressField(input.deliveryFloor);
    const doorphone = clipAddressField(input.deliveryIntercom);
    const overflowNotes = [
      flat.overflow ? `кв. ${flat.overflow}` : "",
      entrance.overflow ? `подъезд ${entrance.overflow}` : "",
      floor.overflow ? `этаж ${floor.overflow}` : "",
      doorphone.overflow ? `домофон ${doorphone.overflow}` : "",
    ].filter(Boolean);
    const deliveryPoint: Record<string, unknown> = {
      address: {
        type: "city",
        line1: line1 || "Адрес",
        flat: flat.value,
        entrance: entrance.value,
        floor: floor.value,
        doorphone: doorphone.value,
      },
      comment: [
        input.deliveryAddress,
        input.deliveryCourierComment,
        ...overflowNotes,
      ]
        .map((s) => s.trim())
        .filter(Boolean)
        .join(". ")
        .slice(0, 500) || null,
    };

    if (
      input.deliveryLat != null &&
      input.deliveryLng != null &&
      Number.isFinite(input.deliveryLat) &&
      Number.isFinite(input.deliveryLng)
    ) {
      deliveryPoint.coordinates = {
        latitude: input.deliveryLat,
        longitude: input.deliveryLng,
      };
    }

    orderBody.deliveryPoint = deliveryPoint;
  }

  const payableRub = iikoPayableRub(input.totalRub, input.deliveryFeeRub);
  if (
    input.paymentStatus === "paid" &&
    payableRub > 0 &&
    config.paymentTypeId &&
    isIikoProductId(config.paymentTypeId)
  ) {
    orderBody.payments = [buildExternalPayment(payableRub, config)];
    const siteUrl = (process.env.SITE_URL?.trim() || "https://cafedenisov.ru").replace(
      /\/$/,
      "",
    );
    const email = (input.customerEmail || "").trim();
    orderBody.chequeAdditionalInfo = {
      needReceipt: false,
      isInternetPayment: true,
      retailAddress: siteUrl.slice(0, 256),
      settlementPlace: siteUrl.slice(0, 500),
      ...(email.includes("@") ? { email: email.slice(0, 255) } : {}),
      ...(phone.length >= 8 ? { phone: phone.slice(0, IIKO_PHONE_MAX) } : {}),
    };
  }

  const requestBody: Record<string, unknown> = {
    organizationId: config.organizationId,
    order: orderBody,
  };
  const hasTerminal =
    Boolean(config.terminalGroupId) && isIikoProductId(config.terminalGroupId);
  if (hasTerminal) {
    requestBody.terminalGroupId = config.terminalGroupId;
  }
  requestBody.createOrderSettings = {
    transportToFrontTimeout: TRANSPORT_TO_FRONT_TIMEOUT_SEC,
    checkStopList: hasTerminal,
  };

  try {
    const response = await iikoRequest<CreateDeliveryResponse>(
      "/api/1/deliveries/create",
      requestBody,
      config,
    );

    const info = response.orderInfo;
    const creationStatus = String(info?.creationStatus ?? "");
    const iikoOrderId = String(info?.id ?? orderId);
    const correlationId = String(response.correlationId ?? "");

    if (creationStatus === "Error") {
      const err =
        info?.errorInfo?.message ||
        info?.errorInfo?.description ||
        "iiko вернул creationStatus=Error";
      return {
        ok: false,
        error: err.slice(0, 500),
        iikoOrderId,
        correlationId,
        creationStatus,
      };
    }

    return {
      ok: true,
      iikoOrderId,
      correlationId,
      creationStatus: creationStatus || "InProgress",
    };
  } catch (error) {
    if (error instanceof IikoApiError) {
      return { ok: false, error: error.message.slice(0, 500) };
    }
    const message =
      error instanceof Error ? error.message : "Не удалось создать заказ в iiko";
    return { ok: false, error: message.slice(0, 500) };
  }
};

/**
 * Poll commands/status until creation settles (Success | Error) or time runs out.
 * deliveries/by_id is only a fallback when correlationId is missing.
 */
export const pollIikoCreationUntilSettled = async (
  iikoOrderId: string,
  options?: {
    maxMs?: number;
    intervalMs?: number;
    correlationId?: string;
    config?: IikoConfig;
  },
): Promise<IikoCreateOrderResult> => {
  const id = iikoOrderId.trim();
  if (!id || !isIikoProductId(id)) {
    return { ok: false, error: "Некорректный iiko order id для polling" };
  }

  const config = options?.config ?? getIikoConfig();
  const correlationId = (options?.correlationId || "").trim();
  const maxMs = options?.maxMs ?? 18_000;
  const intervalMs = options?.intervalMs ?? 2_000;
  const started = Date.now();

  while (Date.now() - started < maxMs) {
    await sleep(intervalMs);
    try {
      if (correlationId && isIikoProductId(correlationId)) {
        const status = await iikoRequest<CommandStatusResponse>(
          "/api/1/commands/status",
          {
            organizationId: config.organizationId,
            correlationId,
          },
          config,
        );
        const state = String(status.state ?? "").trim();
        if (state === "Success") {
          return {
            ok: true,
            iikoOrderId: id,
            correlationId,
            creationStatus: "Success",
          };
        }
        if (state === "Error") {
          return {
            ok: false,
            error: (
              commandErrorText(status) || "iiko вернул creationStatus=Error"
            ).slice(0, 500),
            iikoOrderId: id,
            correlationId,
            creationStatus: "Error",
          };
        }
        continue;
      }

      const rows = await fetchIikoDeliveriesByIds([id], config);
      const row = rows[0];
      if (!row) continue;

      const status = String(row.creationStatus ?? "").trim();
      const errMsg =
        row.errorInfo?.message ||
        row.errorInfo?.description ||
        "";

      if (status === "Success") {
        return {
          ok: true,
          iikoOrderId: id,
          correlationId,
          creationStatus: "Success",
        };
      }

      if (status === "Error") {
        return {
          ok: false,
          error: (errMsg || "iiko вернул creationStatus=Error").slice(0, 500),
          iikoOrderId: id,
          correlationId,
          creationStatus: "Error",
        };
      }
    } catch (error) {
      if (process.env.NODE_ENV === "development") {
        console.warn(
          "[iiko] creation poll:",
          error instanceof Error ? error.message : error,
        );
      }
    }
  }

  return {
    ok: true,
    iikoOrderId: id,
    correlationId,
    creationStatus: "InProgress",
  };
};

export type IikoReliableCreateResult = IikoCreateOrderResult & {
  attempts: number;
};

/**
 * Create delivery in iiko with polling + immediate retries for transient errors
 * (e.g. «Creation timeout expired»). Maximizes success on our side.
 */
export const createIikoDeliveryOrderReliable = async (
  input: IikoCreateOrderInput,
  options?: {
    /** Create attempts (each may include polling). Default 2. */
    maxAttempts?: number;
    pollMaxMs?: number;
    pollIntervalMs?: number;
    config?: IikoConfig;
  },
): Promise<IikoReliableCreateResult> => {
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 2);
  const config = options?.config ?? getIikoConfig();
  let orderId =
    input.iikoOrderId && isIikoProductId(input.iikoOrderId)
      ? input.iikoOrderId.trim()
      : randomUUID();
  let last: IikoCreateOrderResult = {
    ok: false,
    error: "Не удалось создать заказ в iiko",
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    last = await createIikoDeliveryOrder({ ...input, iikoOrderId: orderId }, config);

    if (last.ok && last.creationStatus === "Success") {
      return { ...last, attempts: attempt };
    }

    if (last.iikoOrderId && last.creationStatus !== "Success") {
      const polled = await pollIikoCreationUntilSettled(last.iikoOrderId, {
        maxMs: options?.pollMaxMs ?? 18_000,
        intervalMs: options?.pollIntervalMs ?? 2_000,
        correlationId: last.correlationId || "",
        config,
      });

      if (polled.ok && polled.creationStatus === "Success") {
        return {
          ok: true,
          iikoOrderId: polled.iikoOrderId,
          correlationId: last.correlationId || polled.correlationId || "",
          creationStatus: "Success",
          attempts: attempt,
        };
      }

      if (!polled.ok) {
        last = {
          ok: false,
          error: polled.error,
          iikoOrderId: polled.iikoOrderId || last.iikoOrderId,
          correlationId: last.correlationId || polled.correlationId,
          creationStatus: "Error",
        };
      } else if (polled.creationStatus === "InProgress") {
        // Not settled yet — keep InProgress; background auto-retry may help later.
        return {
          ok: true,
          iikoOrderId: last.iikoOrderId || orderId,
          correlationId: last.correlationId || polled.correlationId || "",
          creationStatus: "InProgress",
          attempts: attempt,
        };
      }
    }

    const errText = last.ok ? "" : last.error;
    const canRetry =
      attempt < maxAttempts &&
      (!last.ok ? isRetriableIikoCreationError(errText) : false);

    if (!canRetry) {
      return last.ok
        ? { ...last, attempts: attempt }
        : { ...last, attempts: attempt };
    }

    // Confirmed Error: a new idempotency key is required. InProgress keeps the same id.
    if (!last.ok && last.creationStatus === "Error") {
      try {
        const rows = await fetchIikoDeliveriesByIds(
          [last.iikoOrderId || orderId],
          config,
        );
        if (String(rows[0]?.creationStatus ?? "") === "Success") {
          return {
            ok: true,
            iikoOrderId: last.iikoOrderId || orderId,
            correlationId: last.correlationId || "",
            creationStatus: "Success",
            attempts: attempt,
          };
        }
      } catch {
        // Fall through to a new id only after a confirmed create error.
      }
      orderId = randomUUID();
    }

    await sleep(2_000 * attempt);
  }

  return last.ok
    ? { ...last, attempts: maxAttempts }
    : { ...last, attempts: maxAttempts };
};

export type IikoPaymentSyncResult =
  | { ok: true; correlationId: string }
  | { ok: false; error: string };

/**
 * Add already-captured external payment to an existing delivery
 * (Sber paid after create). POST /api/1/deliveries/add_payments
 */
export const addIikoDeliveryPayments = async (
  input: {
    iikoOrderId: string;
    sumRub: number;
  },
  config: IikoConfig = getIikoConfig(),
): Promise<IikoPaymentSyncResult> => {
  if (!isIikoConfigured(config)) {
    return { ok: false, error: "iiko не настроен" };
  }
  if (!input.iikoOrderId.trim() || !isIikoProductId(input.iikoOrderId)) {
    return { ok: false, error: "Некорректный iiko order id" };
  }
  if (!config.paymentTypeId || !isIikoProductId(config.paymentTypeId)) {
    return {
      ok: false,
      error: "Нет IIKO_PAYMENT_TYPE_ID — нельзя отметить оплату в iiko",
    };
  }
  const sum = Math.round(input.sumRub);
  if (!Number.isFinite(sum) || sum <= 0) {
    return { ok: false, error: "Некорректная сумма оплаты для iiko" };
  }

  try {
    const response = await iikoRequest<{ correlationId?: string }>(
      "/api/1/deliveries/add_payments",
      {
        organizationId: config.organizationId,
        orderId: input.iikoOrderId.trim(),
        payments: [buildExternalPayment(sum, config)],
      },
      config,
    );
    return {
      ok: true,
      correlationId: String(response.correlationId ?? ""),
    };
  } catch (error) {
    if (error instanceof IikoApiError) {
      return { ok: false, error: error.message.slice(0, 500) };
    }
    const message =
      error instanceof Error
        ? error.message
        : "Не удалось добавить оплату в iiko";
    return { ok: false, error: message.slice(0, 500) };
  }
};

/** Update delivery comment (e.g. after online payment confirmed). */
export const changeIikoDeliveryComment = async (
  input: {
    iikoOrderId: string;
    comment: string;
  },
  config: IikoConfig = getIikoConfig(),
): Promise<IikoPaymentSyncResult> => {
  if (!isIikoConfigured(config)) {
    return { ok: false, error: "iiko не настроен" };
  }
  if (!input.iikoOrderId.trim() || !isIikoProductId(input.iikoOrderId)) {
    return { ok: false, error: "Некорректный iiko order id" };
  }

  try {
    const response = await iikoRequest<{ correlationId?: string }>(
      "/api/1/deliveries/change_comment",
      {
        organizationId: config.organizationId,
        orderId: input.iikoOrderId.trim(),
        comment: input.comment.slice(0, 500) || null,
      },
      config,
    );
    return {
      ok: true,
      correlationId: String(response.correlationId ?? ""),
    };
  } catch (error) {
    if (error instanceof IikoApiError) {
      return { ok: false, error: error.message.slice(0, 500) };
    }
    const message =
      error instanceof Error
        ? error.message
        : "Не удалось обновить комментарий в iiko";
    return { ok: false, error: message.slice(0, 500) };
  }
};

/**
 * Update iiko delivery comment for online payment state (awaiting / failed / paid text).
 * Does not add payment rows — only kitchen-visible comment.
 */
export const syncIikoOnlinePaymentComment = async (input: {
  iikoOrderId: string;
  comment: string;
  utensils: number;
  fulfillmentMode: "pickup" | "delivery";
  paymentStatus: "pending" | "paid" | "failed" | "refunded";
  deliveryCourierComment?: string;
}): Promise<IikoPaymentSyncResult> => {
  const comment = buildIikoOrderComment({
    comment: input.comment,
    utensils: input.utensils,
    fulfillmentMode: input.fulfillmentMode,
    paymentStatus: input.paymentStatus,
    paymentMethod: "sber",
    deliveryCourierComment: input.deliveryCourierComment,
  });
  return changeIikoDeliveryComment({
    iikoOrderId: input.iikoOrderId,
    comment,
  });
};

/**
 * After Sber capture: mark existing iiko delivery as paid online + fix comment.
 */
export const syncIikoPaidOnline = async (input: {
  iikoOrderId: string;
  sumRub: number;
  comment: string;
  utensils: number;
  fulfillmentMode: "pickup" | "delivery";
  deliveryCourierComment?: string;
}): Promise<IikoPaymentSyncResult> => {
  const payments = await addIikoDeliveryPayments({
    iikoOrderId: input.iikoOrderId,
    sumRub: input.sumRub,
  });
  if (!payments.ok) return payments;

  const updated = await syncIikoOnlinePaymentComment({
    iikoOrderId: input.iikoOrderId,
    comment: input.comment,
    utensils: input.utensils,
    fulfillmentMode: input.fulfillmentMode,
    paymentStatus: "paid",
    deliveryCourierComment: input.deliveryCourierComment,
  });
  if (!updated.ok) {
    return {
      ok: false,
      error: `Оплата в iiko добавлена, комментарий не обновлён: ${updated.error}`,
    };
  }
  return { ok: true, correlationId: payments.correlationId || updated.correlationId };
};
