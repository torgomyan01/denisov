import { cafeWallTimeToUtc, parseHmToMinutes } from "@/lib/cafe-time";

export type PreorderSlotMode = "both" | "pickup" | "delivery";

export interface PreorderSlot {
  id: string;
  /** YYYY-MM-DD, e.g. "2026-12-30" */
  date: string;
  /** Display date label, e.g. "30 декабря" */
  dateLabel: string;
  /** HH:MM, e.g. "12:00" */
  timeFrom: string;
  /** HH:MM, e.g. "15:00" */
  timeTo: string;
  /** Max orders in this slot (0 = unlimited) */
  limit: number;
  mode: PreorderSlotMode;
}

export interface PreorderSlotAvailability extends PreorderSlot {
  booked: number;
  remaining: number | null;
  available: boolean;
}

export interface PreorderSetItemRow {
  name: string;
  weight: string;
  /** iiko product UUID — when set, this line expands into the kitchen order. */
  productId?: string;
  /** How many of that iiko product per 1 set (portions / pieces). Default 1. */
  qty?: number;
}

export interface PreorderSetData {
  id: string;
  name: string;
  guestsLabel: string;
  image: string;
  items: PreorderSetItemRow[];
  priceRub: number;
  compareAtRub: number | null;
  landings: string;
  showInMenu: boolean;
  isActive: boolean;
  inStock: boolean;
  sortOrder: number;
}

export interface PreorderSettingsData {
  enabled: boolean;
  /** ISO string or null */
  acceptUntil: string | null;
  dishDropoffUntil: string;
  pickupDatesLabel: string;
  slots: PreorderSlot[];
  deliveryFeeRub: number;
  freeDeliveryFromRub: number;
  prepaymentPercent: number;
  paymentTimeoutMinutes: number;
  cartBannerText: string;
  heroImage: string;
}

export type PreorderServingMode = "cafe_packaging" | "own_dishes";

export const PREORDER_SERVING_OPTIONS: ReadonlyArray<{
  value: PreorderServingMode;
  label: string;
  hint: string;
}> = [
  {
    value: "cafe_packaging",
    label: "В упаковке кафе",
    hint: "Аккуратно упакуем каждое блюдо отдельно с рекомендациями по хранению",
  },
  {
    value: "own_dishes",
    label: "В вашей посуде",
    hint: "Привезите подписанные салатницы и блюда заранее — мы наполним их к выдаче",
  },
];

export const DEFAULT_PREORDER_SLOTS: PreorderSlot[] = [
  {
    id: "dec30-12-16",
    date: "2026-12-30",
    dateLabel: "30 декабря",
    timeFrom: "12:00",
    timeTo: "16:00",
    limit: 25,
    mode: "both",
  },
  {
    id: "dec30-16-20",
    date: "2026-12-30",
    dateLabel: "30 декабря",
    timeFrom: "16:00",
    timeTo: "20:00",
    limit: 25,
    mode: "both",
  },
  {
    id: "dec31-10-14",
    date: "2026-12-31",
    dateLabel: "31 декабря",
    timeFrom: "10:00",
    timeTo: "14:00",
    limit: 30,
    mode: "both",
  },
  {
    id: "dec31-14-18",
    date: "2026-12-31",
    dateLabel: "31 декабря",
    timeFrom: "14:00",
    timeTo: "18:00",
    limit: 30,
    mode: "both",
  },
];

export const createDefaultPreorderSettings = (): PreorderSettingsData => ({
  enabled: true,
  acceptUntil: null,
  dishDropoffUntil: "27 декабря",
  pickupDatesLabel: "30 и 31 декабря",
  slots: DEFAULT_PREORDER_SLOTS,
  deliveryFeeRub: 500,
  freeDeliveryFromRub: 0,
  prepaymentPercent: 100,
  paymentTimeoutMinutes: 30,
  cartBannerText: "Новогодний предзаказ — выдача 30 и 31 декабря",
  heroImage: "",
});

export const parsePreorderSlots = (raw: string | null | undefined): PreorderSlot[] => {
  if (!raw) return DEFAULT_PREORDER_SLOTS;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_PREORDER_SLOTS;
    const out: PreorderSlot[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      const id = String(e.id ?? "").trim();
      const date = String(e.date ?? "").trim();
      const dateLabel = String(e.dateLabel ?? "").trim();
      const timeFrom = String(e.timeFrom ?? "").trim();
      const timeTo = String(e.timeTo ?? "").trim();
      if (!id || !dateLabel || !timeFrom || !timeTo) continue;
      const limitNum = Number(e.limit ?? 0);
      const mode: PreorderSlotMode =
        e.mode === "pickup" || e.mode === "delivery" ? e.mode : "both";
      out.push({
        id,
        date,
        dateLabel,
        timeFrom,
        timeTo,
        limit: Number.isFinite(limitNum) && limitNum > 0 ? Math.round(limitNum) : 0,
        mode,
      });
    }
    return out.length > 0 ? out : DEFAULT_PREORDER_SLOTS;
  } catch {
    return DEFAULT_PREORDER_SLOTS;
  }
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const parsePreorderSetItems = (
  raw: string | null | undefined,
): PreorderSetItemRow[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: PreorderSetItemRow[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      const name = String(e.name ?? "").trim();
      const weight = String(e.weight ?? "").trim();
      if (!name) continue;
      const productIdRaw = String(e.productId ?? "").trim();
      const productId = UUID_RE.test(productIdRaw) ? productIdRaw : undefined;
      const qtyNum = Number(e.qty ?? 1);
      const qty =
        Number.isFinite(qtyNum) && qtyNum > 0
          ? Math.min(99, Math.round(qtyNum))
          : 1;
      out.push(
        productId
          ? { name, weight, productId, qty }
          : qty > 1
            ? { name, weight, qty }
            : { name, weight },
      );
    }
    return out;
  } catch {
    return [];
  }
};

/** Parse grams / pieces from labels like "200 г", "3 шт", "2 пор.". */
export const parsePortionAmount = (raw: string): {
  kind: "grams" | "pieces" | "unknown";
  value: number;
} => {
  const s = raw.trim().toLowerCase().replace(",", ".");
  const piece = s.match(/(\d+(?:\.\d+)?)\s*(шт|пор\.?|порц)/i);
  if (piece) {
    return { kind: "pieces", value: Number(piece[1]) };
  }
  const grams = s.match(/(\d+(?:\.\d+)?)\s*(?:г|гр\.?|g)(?!\p{L})/iu);
  if (grams) {
    return { kind: "grams", value: Number(grams[1]) };
  }
  const bare = Number(s.replace(/[^\d.]/g, ""));
  if (Number.isFinite(bare) && bare > 0) {
    return { kind: "unknown", value: bare };
  }
  return { kind: "unknown", value: 0 };
};

/**
 * Expand a curated set into iiko product lines (one order, many kitchen items).
 * Unmapped rows are listed in `missing` and omitted from `lines`.
 */
export const expandPreorderSetToIikoLines = (
  items: PreorderSetItemRow[],
  setQty: number,
  priceByProductId?: ReadonlyMap<string, string>,
): {
  lines: Array<{
    productId: string;
    name: string;
    price: string;
    qty: number;
  }>;
  missing: string[];
} => {
  const setCount = Math.max(1, Math.min(99, Math.round(setQty) || 1));
  const merged = new Map<
    string,
    { productId: string; name: string; price: string; qty: number }
  >();
  const missing: string[] = [];

  for (const row of items) {
    const productId = (row.productId || "").trim();
    if (!UUID_RE.test(productId)) {
      missing.push(row.weight ? `${row.name} (${row.weight})` : row.name);
      continue;
    }
    const unitQty = Math.max(1, Math.min(99, Math.round(row.qty ?? 1) || 1));
    const qty = unitQty * setCount;
    const prev = merged.get(productId);
    if (prev) {
      prev.qty += qty;
      continue;
    }
    merged.set(productId, {
      productId,
      name: row.name.slice(0, 255),
      price: (priceByProductId?.get(productId) || "").slice(0, 64),
      qty,
    });
  }

  return { lines: [...merged.values()], missing };
};

export const hasLandingTag = (landings: string, slug: string): boolean => {
  if (!landings) return false;
  const target = slug.trim().toLowerCase();
  return landings
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .includes(target);
};

/** /sbudetsa dishes stay orderable as a New Year preorder when hidden from /menu. */
export const isSbudetsaCheckoutItem = (
  landings: string,
  isPreorderCheckout: boolean,
): boolean => isPreorderCheckout && hasLandingTag(landings, "sbudetsa");

export const checkoutBasePrice = (
  item: { price: string; landingPrice: string; landings: string },
  isPreorderCheckout: boolean,
): string => {
  if (!isSbudetsaCheckoutItem(item.landings, isPreorderCheckout)) {
    return item.price;
  }
  return item.landingPrice.trim() || item.price;
};

export const isPreorderOpen = (
  settings: Pick<PreorderSettingsData, "enabled" | "acceptUntil">,
  now: Date = new Date(),
): boolean => {
  if (!settings.enabled) return false;
  if (!settings.acceptUntil) return true;
  const deadline = new Date(settings.acceptUntil);
  if (Number.isNaN(deadline.getTime())) return true;
  return now.getTime() <= deadline.getTime();
};

export const formatAcceptUntilLabel = (
  acceptUntil: string | null,
  fallback = "27 декабря",
): string => {
  if (!acceptUntil) return fallback;
  const d = new Date(acceptUntil);
  if (Number.isNaN(d.getTime())) return fallback;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Moscow",
  }).format(d);
};

export const formatSlotLabel = (slot: PreorderSlot): string =>
  `${slot.dateLabel}, ${slot.timeFrom}–${slot.timeTo}`;

/** Slot is closed after its Moscow end time. Missing date stays bookable. */
export const isPreorderSlotStillOpen = (
  slot: Pick<PreorderSlot, "date" | "timeTo">,
  now: Date = new Date(),
): boolean => {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(slot.date.trim());
  const endMinutes = parseHmToMinutes(slot.timeTo);
  if (!dateMatch || endMinutes == null) return true;
  const end = cafeWallTimeToUtc(
    Number(dateMatch[1]),
    Number(dateMatch[2]),
    Number(dateMatch[3]),
    Math.floor(endMinutes / 60),
    endMinutes % 60,
  );
  return now.getTime() < end.getTime();
};

const preorderSlotInstant = (
  date: string,
  hm: string,
): Date | null => {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const minutes = parseHmToMinutes(hm);
  if (!dateMatch || minutes == null) return null;
  return cafeWallTimeToUtc(
    Number(dateMatch[1]),
    Number(dateMatch[2]),
    Number(dateMatch[3]),
    Math.floor(minutes / 60),
    minutes % 60,
  );
};

/**
 * iiko completeBefore for a preorder slot.
 * If the slot has already started, use its end so the POS does not reject a past time.
 */
export const preorderSlotCompleteBefore = (
  slot: Pick<PreorderSlot, "date" | "timeFrom" | "timeTo">,
  now: Date = new Date(),
): Date | null => {
  const start = preorderSlotInstant(slot.date, slot.timeFrom);
  const end = preorderSlotInstant(slot.date, slot.timeTo);
  if (!start || !end) return null;
  if (start.getTime() > now.getTime() + 60_000) return start;
  if (end.getTime() > now.getTime() + 60_000) return end;
  return null;
};

export const computePrepaymentRub = (
  totalRub: number,
  prepaymentPercent: number,
): number => {
  const pct = Math.min(100, Math.max(1, Math.round(prepaymentPercent || 100)));
  if (pct >= 100) return Math.max(0, Math.round(totalRub));
  return Math.max(1, Math.round((totalRub * pct) / 100));
};

/** Pre-order delivery is offered only from this items subtotal (before delivery fee). */
export const PREORDER_DELIVERY_MIN_SUBTOTAL_RUB = 10_000;

/**
 * Why delivery is unavailable for a pre-order cart, or `null` when it is allowed.
 * Shared by the cart drawer (UI) and `placeOrderAction` (server guard).
 */
export const getPreorderDeliveryBlockReason = (
  itemsSubtotalRub: number,
  servingMode: PreorderServingMode,
): string | null => {
  if (servingMode === "own_dishes") {
    return "При подаче в вашей посуде доставки нет — только самовывоз";
  }
  if (itemsSubtotalRub < PREORDER_DELIVERY_MIN_SUBTOTAL_RUB) {
    return `Доставка от ${PREORDER_DELIVERY_MIN_SUBTOTAL_RUB.toLocaleString("ru-RU")} ₽ товаров`;
  }
  return null;
};

/** Fallback showcase sets for /sbudetsa before admin creates custom sets. */
export const DEFAULT_SBUDETSA_SETS: PreorderSetData[] = [
  {
    id: "set-kamerny",
    name: "Камерный",
    guestsLabel: "На 2–3 гостей",
    image: "",
    items: [
      { name: "Оливье", weight: "300 г" },
      { name: "Сельдь под шубой", weight: "300 г" },
      { name: "Форель слабой соли", weight: "100 г" },
      { name: "Пирожки", weight: "3 шт" },
    ],
    priceRub: 2990,
    compareAtRub: 3450,
    landings: "sbudetsa",
    showInMenu: false,
    isActive: true,
    inStock: true,
    sortOrder: 0,
  },
  {
    id: "set-semeiny",
    name: "Семейный",
    guestsLabel: "На 4–6 гостей",
    image: "",
    items: [
      { name: "Оливье", weight: "500 г" },
      { name: "Сельдь под шубой", weight: "500 г" },
      { name: "Винегрет с килькой", weight: "450 г" },
      { name: "Форель слабой соли", weight: "200 г" },
      { name: "Холодец", weight: "600 г" },
      { name: "Новогодний цыплёнок", weight: "1 шт" },
    ],
    priceRub: 6490,
    compareAtRub: 7380,
    landings: "sbudetsa",
    showInMenu: false,
    isActive: true,
    inStock: true,
    sortOrder: 1,
  },
  {
    id: "set-bolshoi",
    name: "Большой праздник",
    guestsLabel: "На 8–10 гостей",
    image: "",
    items: [
      { name: "Оливье", weight: "1 кг" },
      { name: "Сельдь под шубой", weight: "1 кг" },
      { name: "Винегрет с килькой", weight: "900 г" },
      { name: "Форель слабой соли", weight: "400 г" },
      { name: "Холодец", weight: "1,2 кг" },
      { name: "Блины с красной икрой", weight: "6 шт" },
    ],
    priceRub: 11900,
    compareAtRub: 13500,
    landings: "sbudetsa",
    showInMenu: false,
    isActive: true,
    inStock: true,
    sortOrder: 2,
  },
];
