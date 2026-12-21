import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type {
  FulfillmentMode,
  PickupTimeMode,
} from "@/lib/cart-fulfillment";
import {
  CART_QTY_HARD_CAP,
  cartProductQty,
  effectiveStockMax,
} from "@/lib/cart-stock";
import type { PreorderServingMode } from "@/lib/preorder";
import { buildCartLineKey } from "@/lib/menu-modifiers";
import {
  MAX_CART_UTENSILS,
  MIN_CART_UTENSILS,
  clampCartUtensils,
} from "@/lib/customer-cart-schema";

export type CartModifier = {
  groupId: string;
  groupName: string;
  productId: string;
  name: string;
  amount: number;
  /** Unit price of the modifier from the iiko menu. */
  price?: number;
};

export type CartProduct = {
  /** iiko / menu product id */
  id: string;
  /** Unique cart row id (product + selected modifiers). */
  lineKey: string;
  name: string;
  price: string;
  image: string;
  categoryId: string;
  categoryName: string;
  modifiers: CartModifier[];
  isPreorder?: boolean;
  /**
   * Max total qty for this product id (all lines), from iiko stop-list.
   * `null` / omitted = unlimited up to hard cap.
   */
  stockQty?: number | null;
};

export type CartLine = CartProduct & {
  qty: number;
};

export type PersistedCart = {
  items: CartLine[];
  utensils: number;
  comment: string;
  fulfillmentMode: FulfillmentMode;
  pickupPointId: string | null;
  deliveryAddress: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  timeMode: PickupTimeMode;
  scheduledAt: string | null;
  /** Pre-order only: how dishes are packed. */
  servingMode: PreorderServingMode;
};

type CartState = {
  items: CartLine[];
  utensils: number;
  comment: string;
  commentOpen: boolean;
  fulfillmentMode: FulfillmentMode;
  pickupPointId: string | null;
  deliveryAddress: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  deliveryApartment: string;
  deliveryEntrance: string;
  deliveryFloor: string;
  deliveryIntercom: string;
  deliveryCourierComment: string;
  timeMode: PickupTimeMode;
  scheduledAt: string | null;
  servingMode: PreorderServingMode;
  isOpen: boolean;
};

const STORAGE_KEY = "denisov_cart_v6";

const normalizeModifiers = (raw: unknown): CartModifier[] => {
  if (!Array.isArray(raw)) return [];
  const out: CartModifier[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const productId = typeof r.productId === "string" ? r.productId.trim() : "";
    const groupId = typeof r.groupId === "string" ? r.groupId.trim() : "";
    if (!productId || !groupId) continue;
    const amountRaw = typeof r.amount === "number" ? r.amount : 1;
    const priceRaw = typeof r.price === "number" ? r.price : Number(r.price);
    out.push({
      groupId,
      groupName: typeof r.groupName === "string" ? r.groupName : "",
      productId,
      name: typeof r.name === "string" ? r.name : "",
      amount: Math.max(1, Math.min(99, Math.round(amountRaw))),
      ...(Number.isFinite(priceRaw) ? { price: Math.max(0, priceRaw) } : {}),
    });
  }
  return out;
};

const normalizeCoord = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
};

export const parsePriceNumber = (price: string): number => {
  const match = String(price ?? "").replace(",", ".").match(/[\d.]+/);
  if (!match) return 0;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : 0;
};

export const cartLineTotal = (line: CartLine): number =>
  parsePriceNumber(line.price) * line.qty;

export const cartSubtotal = (items: CartLine[]): number =>
  items.reduce((sum, line) => sum + cartLineTotal(line), 0);

export const cartItemCount = (items: CartLine[]): number =>
  items.reduce((sum, line) => sum + line.qty, 0);

const emptyPersisted = (): PersistedCart => ({
  items: [],
  utensils: MIN_CART_UTENSILS,
  comment: "",
  fulfillmentMode: "pickup",
  pickupPointId: null,
  deliveryAddress: "",
  deliveryLat: null,
  deliveryLng: null,
  timeMode: "asap",
  scheduledAt: null,
  servingMode: "cafe_packaging",
});

const normalizeLine = (row: unknown): CartLine | null => {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : "";
  const name = typeof r.name === "string" ? r.name : "";
  if (!id || !name) return null;
  const qtyRaw = typeof r.qty === "number" ? r.qty : 1;
  const modifiers = normalizeModifiers(r.modifiers);
  const lineKeyRaw = typeof r.lineKey === "string" ? r.lineKey.trim() : "";
  const lineKey = lineKeyRaw || buildCartLineKey(id, modifiers);
  const stockRaw = r.stockQty;
  const stockQty =
    typeof stockRaw === "number" && Number.isFinite(stockRaw)
      ? Math.max(0, Math.floor(stockRaw))
      : stockRaw === null
        ? null
        : undefined;

  return {
    id,
    lineKey,
    name,
    price: typeof r.price === "string" ? r.price : "",
    image: typeof r.image === "string" ? r.image : "",
    categoryId: typeof r.categoryId === "string" ? r.categoryId : "",
    categoryName: typeof r.categoryName === "string" ? r.categoryName : "",
    modifiers,
    qty: Math.max(1, Math.min(CART_QTY_HARD_CAP, Math.round(qtyRaw))),
    ...(r.isPreorder === true ? { isPreorder: true } : {}),
    ...(stockQty !== undefined ? { stockQty } : {}),
  };
};

const resolveStockMax = (
  items: CartLine[],
  productId: string,
  hint?: number | null,
): number => {
  if (hint !== undefined) return effectiveStockMax(hint);
  const fromLine = items.find((line) => line.id === productId)?.stockQty;
  return effectiveStockMax(fromLine);
};

const stampStockQty = (
  items: CartLine[],
  productId: string,
  stockQty: number | null | undefined,
): void => {
  if (stockQty === undefined) return;
  for (const line of items) {
    if (line.id === productId) line.stockQty = stockQty;
  }
};

const normalizeMode = (value: unknown): FulfillmentMode =>
  value === "delivery" ? "delivery" : "pickup";

const normalizeTimeMode = (value: unknown): PickupTimeMode =>
  value === "scheduled" ? "scheduled" : "asap";

const normalizeServingMode = (value: unknown): PreorderServingMode =>
  value === "own_dishes" ? "own_dishes" : "cafe_packaging";

export const loadPersistedCart = (): PersistedCart => {
  if (typeof window === "undefined") return emptyPersisted();
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem("denisov_cart_v5") ||
      window.localStorage.getItem("denisov_cart_v4") ||
      window.localStorage.getItem("denisov_cart_v3") ||
      window.localStorage.getItem("denisov_cart_v2") ||
      window.localStorage.getItem("denisov_cart_v1");
    if (!raw) return emptyPersisted();

    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        ...emptyPersisted(),
        items: parsed
          .map(normalizeLine)
          .filter((row): row is CartLine => Boolean(row)),
      };
    }
    if (!parsed || typeof parsed !== "object") return emptyPersisted();

    const data = parsed as Record<string, unknown>;
    const items = Array.isArray(data.items)
      ? data.items
          .map(normalizeLine)
          .filter((row): row is CartLine => Boolean(row))
      : [];
    const utensilsRaw =
      typeof data.utensils === "number" ? data.utensils : MIN_CART_UTENSILS;
    const comment = typeof data.comment === "string" ? data.comment : "";
    const deliveryAddress =
      typeof data.deliveryAddress === "string" ? data.deliveryAddress : "";
    const pickupPointId =
      typeof data.pickupPointId === "string" && data.pickupPointId
        ? data.pickupPointId
        : null;
    const scheduledRaw =
      typeof data.scheduledAt === "string" ? data.scheduledAt : null;
    const scheduledAt =
      scheduledRaw && !Number.isNaN(new Date(scheduledRaw).getTime())
        ? scheduledRaw
        : null;

    return {
      items,
      utensils: clampCartUtensils(utensilsRaw),
      comment: comment.slice(0, 500),
      fulfillmentMode: normalizeMode(data.fulfillmentMode),
      pickupPointId,
      deliveryAddress: deliveryAddress.slice(0, 240),
      deliveryLat: normalizeCoord(data.deliveryLat),
      deliveryLng: normalizeCoord(data.deliveryLng),
      timeMode: normalizeTimeMode(data.timeMode),
      scheduledAt,
      servingMode: normalizeServingMode(data.servingMode),
    };
  } catch {
    return emptyPersisted();
  }
};

export const cartSnapshot = (state: {
  items: CartLine[];
  utensils: number;
  comment: string;
  fulfillmentMode: FulfillmentMode;
  pickupPointId: string | null;
  deliveryAddress: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  timeMode: PickupTimeMode;
  scheduledAt: string | null;
  servingMode: PreorderServingMode;
}): PersistedCart => ({
  items: state.items,
  utensils: state.utensils,
  comment: state.comment,
  fulfillmentMode: state.fulfillmentMode,
  pickupPointId: state.pickupPointId,
  deliveryAddress: state.deliveryAddress,
  deliveryLat: state.deliveryLat,
  deliveryLng: state.deliveryLng,
  timeMode: state.timeMode,
  scheduledAt: state.scheduledAt,
  servingMode: state.servingMode,
});

/** When true, mutations still update Redux; localStorage writes are skipped (DB sync owns persistence). */
let cloudPersist = false;
/** Block persist until CartSync hydrates, so mount effects cannot wipe a saved cart. */
let cartReady = false;

export const setCartCloudPersist = (enabled: boolean): void => {
  cloudPersist = enabled;
};

export const setCartReady = (ready: boolean): void => {
  cartReady = ready;
};

export const isCartCloudPersist = (): boolean => cloudPersist;

export const persistCart = (state: {
  items: CartLine[];
  utensils: number;
  comment: string;
  fulfillmentMode: FulfillmentMode;
  pickupPointId: string | null;
  deliveryAddress: string;
  deliveryLat: number | null;
  deliveryLng: number | null;
  timeMode: PickupTimeMode;
  scheduledAt: string | null;
  servingMode: PreorderServingMode;
}): void => {
  if (typeof window === "undefined") return;
  if (!cartReady || cloudPersist) return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(cartSnapshot(state)),
    );
  } catch {
    /* ignore quota */
  }
};

export const clearPersistedCart = (): void => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem("denisov_cart_v5");
    window.localStorage.removeItem("denisov_cart_v4");
    window.localStorage.removeItem("denisov_cart_v3");
    window.localStorage.removeItem("denisov_cart_v2");
    window.localStorage.removeItem("denisov_cart_v1");
  } catch {
    /* ignore */
  }
};

const initialState: CartState = {
  items: [],
  utensils: MIN_CART_UTENSILS,
  comment: "",
  commentOpen: false,
  fulfillmentMode: "pickup",
  pickupPointId: null,
  deliveryAddress: "",
  deliveryLat: null,
  deliveryLng: null,
  deliveryApartment: "",
  deliveryEntrance: "",
  deliveryFloor: "",
  deliveryIntercom: "",
  deliveryCourierComment: "",
  timeMode: "asap",
  scheduledAt: null,
  servingMode: "cafe_packaging",
  isOpen: false,
};

const cartSlice = createSlice({
  name: "cart",
  initialState,
  reducers: {
    hydrateCart(state, action: PayloadAction<PersistedCart>) {
      state.items = action.payload.items;
      state.utensils = clampCartUtensils(action.payload.utensils);
      state.comment = action.payload.comment;
      state.fulfillmentMode = action.payload.fulfillmentMode;
      state.pickupPointId = action.payload.pickupPointId;
      state.deliveryAddress = action.payload.deliveryAddress;
      state.deliveryLat = action.payload.deliveryLat;
      state.deliveryLng = action.payload.deliveryLng;
      state.timeMode = action.payload.timeMode;
      state.scheduledAt = action.payload.scheduledAt;
      state.servingMode = action.payload.servingMode;
    },
    openCart(state) {
      state.isOpen = true;
    },
    closeCart(state) {
      state.isOpen = false;
      state.commentOpen = false;
    },
    toggleCart(state) {
      state.isOpen = !state.isOpen;
      if (!state.isOpen) state.commentOpen = false;
    },
    addToCart(state, action: PayloadAction<CartProduct>) {
      const product = {
        ...action.payload,
        modifiers: action.payload.modifiers || [],
        lineKey:
          action.payload.lineKey ||
          buildCartLineKey(action.payload.id, action.payload.modifiers || []),
      };
      stampStockQty(state.items, product.id, product.stockQty);
      const max = resolveStockMax(state.items, product.id, product.stockQty);
      if (cartProductQty(state.items, product.id) >= max) return;

      const existing = state.items.find((line) => line.lineKey === product.lineKey);
      if (existing) {
        existing.qty += 1;
        if (product.stockQty !== undefined) existing.stockQty = product.stockQty;
      } else {
        state.items.push({
          ...product,
          qty: 1,
          ...(product.stockQty !== undefined
            ? { stockQty: product.stockQty }
            : {}),
        });
      }
      state.isOpen = true;
      persistCart(state);
    },
    /** Add without opening the drawer (catalog / modal). */
    addToCartQuiet(state, action: PayloadAction<CartProduct>) {
      const product = {
        ...action.payload,
        modifiers: action.payload.modifiers || [],
        lineKey:
          action.payload.lineKey ||
          buildCartLineKey(action.payload.id, action.payload.modifiers || []),
      };
      stampStockQty(state.items, product.id, product.stockQty);
      const max = resolveStockMax(state.items, product.id, product.stockQty);
      if (cartProductQty(state.items, product.id) >= max) return;

      const existing = state.items.find((line) => line.lineKey === product.lineKey);
      if (existing) {
        existing.qty += 1;
        if (product.stockQty !== undefined) existing.stockQty = product.stockQty;
      } else {
        state.items.push({
          ...product,
          qty: 1,
          ...(product.stockQty !== undefined
            ? { stockQty: product.stockQty }
            : {}),
        });
      }
      persistCart(state);
    },
    setQty(
      state,
      action: PayloadAction<{
        id: string;
        qty: number;
        stockQty?: number | null;
      }>,
    ) {
      const key = action.payload.id;
      const line = state.items.find(
        (row) => row.lineKey === key || row.id === key,
      );
      if (!line) return;
      if (action.payload.stockQty !== undefined) {
        stampStockQty(state.items, line.id, action.payload.stockQty);
      }
      const next = Math.round(action.payload.qty);
      if (next <= 0) {
        state.items = state.items.filter(
          (row) => row.lineKey !== line.lineKey,
        );
      } else {
        const others = cartProductQty(state.items, line.id) - line.qty;
        const max = resolveStockMax(
          state.items,
          line.id,
          action.payload.stockQty,
        );
        line.qty = Math.min(CART_QTY_HARD_CAP, Math.max(1, next), max - others);
      }
      persistCart(state);
    },
    incrementQty(
      state,
      action: PayloadAction<string | { id: string; stockQty?: number | null }>,
    ) {
      const key =
        typeof action.payload === "string" ? action.payload : action.payload.id;
      const stockHint =
        typeof action.payload === "string"
          ? undefined
          : action.payload.stockQty;
      const line = state.items.find(
        (row) => row.lineKey === key || row.id === key,
      );
      if (!line) return;
      if (stockHint !== undefined) {
        stampStockQty(state.items, line.id, stockHint);
      }
      const max = resolveStockMax(state.items, line.id, stockHint);
      if (cartProductQty(state.items, line.id) >= max) return;
      line.qty += 1;
      persistCart(state);
    },
    /** Refresh stock caps from live menu and clamp overflowing lines. */
    syncCartStock(
      state,
      action: PayloadAction<Record<string, number | null>>,
    ) {
      const stockMap = action.payload;
      let changed = false;
      for (const line of state.items) {
        if (!(line.id in stockMap)) continue;
        const next = stockMap[line.id] ?? null;
        if (line.stockQty !== next) {
          line.stockQty = next;
          changed = true;
        }
      }
      const totals = new Map<string, number>();
      for (const line of state.items) {
        totals.set(line.id, (totals.get(line.id) ?? 0) + line.qty);
      }
      for (const [productId, total] of totals) {
        if (!(productId in stockMap)) continue;
        const max = effectiveStockMax(stockMap[productId]);
        if (total <= max) continue;
        let overflow = total - max;
        for (let i = state.items.length - 1; i >= 0 && overflow > 0; i -= 1) {
          const line = state.items[i];
          if (line.id !== productId) continue;
          const cut = Math.min(line.qty, overflow);
          line.qty -= cut;
          overflow -= cut;
          changed = true;
          if (line.qty <= 0) {
            state.items.splice(i, 1);
          }
        }
      }
      if (changed) persistCart(state);
    },
    decrementQty(state, action: PayloadAction<string>) {
      const key = action.payload;
      const line = state.items.find(
        (row) => row.lineKey === key || row.id === key,
      );
      if (!line) return;
      if (line.qty <= 1) {
        state.items = state.items.filter(
          (row) => row.lineKey !== line.lineKey,
        );
      } else {
        line.qty -= 1;
      }
      persistCart(state);
    },
    removeFromCart(state, action: PayloadAction<string>) {
      const key = action.payload;
      if (state.items.some((row) => row.lineKey === key)) {
        state.items = state.items.filter((row) => row.lineKey !== key);
      } else {
        state.items = state.items.filter((row) => row.id !== key);
      }
      persistCart(state);
    },
    /** Clears line items / extras; keeps pickup / delivery choice until the user changes it. */
    clearCart(state) {
      state.items = [];
      state.utensils = MIN_CART_UTENSILS;
      state.comment = "";
      state.commentOpen = false;
      state.timeMode = "asap";
      state.scheduledAt = null;
      persistCart(state);
    },
    setUtensils(state, action: PayloadAction<number>) {
      state.utensils = clampCartUtensils(action.payload);
      persistCart(state);
    },
    incrementUtensils(state) {
      state.utensils = Math.min(MAX_CART_UTENSILS, state.utensils + 1);
      persistCart(state);
    },
    decrementUtensils(state) {
      state.utensils = Math.max(MIN_CART_UTENSILS, state.utensils - 1);
      persistCart(state);
    },
    setComment(state, action: PayloadAction<string>) {
      state.comment = action.payload.slice(0, 500);
      persistCart(state);
    },
    openComment(state) {
      state.commentOpen = true;
    },
    closeComment(state) {
      state.commentOpen = false;
    },
    toggleComment(state) {
      state.commentOpen = !state.commentOpen;
    },
    setFulfillmentMode(state, action: PayloadAction<FulfillmentMode>) {
      state.fulfillmentMode = action.payload;
      persistCart(state);
    },
    setPickupPointId(state, action: PayloadAction<string | null>) {
      state.pickupPointId = action.payload;
      persistCart(state);
    },
    setServingMode(state, action: PayloadAction<PreorderServingMode>) {
      state.servingMode = action.payload;
      persistCart(state);
    },
    setDeliveryAddress(state, action: PayloadAction<string>) {
      state.deliveryAddress = action.payload.slice(0, 240);
      persistCart(state);
    },
    setDeliveryLocation(
      state,
      action: PayloadAction<{
        lat: number;
        lng: number;
        address?: string;
      }>,
    ) {
      const { lat, lng, address } = action.payload;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      state.deliveryLat = Number(lat.toFixed(6));
      state.deliveryLng = Number(lng.toFixed(6));
      if (typeof address === "string") {
        state.deliveryAddress = address.slice(0, 240);
      } else if (!state.deliveryAddress.trim()) {
        state.deliveryAddress = "Адрес на карте";
      }
      state.fulfillmentMode = "delivery";
      persistCart(state);
    },
    clearDeliveryLocation(state) {
      state.deliveryAddress = "";
      state.deliveryLat = null;
      state.deliveryLng = null;
      persistCart(state);
    },
    setDeliveryDetails(
      state,
      action: PayloadAction<{
        apartment?: string;
        entrance?: string;
        floor?: string;
        intercom?: string;
        courierComment?: string;
      }>,
    ) {
      const p = action.payload;
      if (p.apartment !== undefined) {
        state.deliveryApartment = p.apartment.slice(0, 10);
      }
      if (p.entrance !== undefined) {
        state.deliveryEntrance = p.entrance.slice(0, 10);
      }
      if (p.floor !== undefined) {
        state.deliveryFloor = p.floor.slice(0, 10);
      }
      if (p.intercom !== undefined) {
        state.deliveryIntercom = p.intercom.slice(0, 10);
      }
      if (p.courierComment !== undefined) {
        state.deliveryCourierComment = p.courierComment.slice(0, 500);
      }
    },
    setTimeMode(state, action: PayloadAction<PickupTimeMode>) {
      state.timeMode = action.payload;
      if (action.payload === "asap") state.scheduledAt = null;
      persistCart(state);
    },
    setScheduledAt(state, action: PayloadAction<string>) {
      const raw = action.payload;
      if (!raw || Number.isNaN(new Date(raw).getTime())) return;
      state.timeMode = "scheduled";
      state.scheduledAt = raw;
      persistCart(state);
    },
    clearScheduledAt(state) {
      state.scheduledAt = null;
      persistCart(state);
    },
  },
});

export const {
  hydrateCart,
  openCart,
  closeCart,
  toggleCart,
  addToCart,
  addToCartQuiet,
  setQty,
  incrementQty,
  syncCartStock,
  decrementQty,
  removeFromCart,
  clearCart,
  setUtensils,
  incrementUtensils,
  decrementUtensils,
  setComment,
  openComment,
  closeComment,
  toggleComment,
  setFulfillmentMode,
  setPickupPointId,
  setServingMode,
  setDeliveryAddress,
  setDeliveryLocation,
  clearDeliveryLocation,
  setDeliveryDetails,
  setTimeMode,
  setScheduledAt,
  clearScheduledAt,
} = cartSlice.actions;

export default cartSlice.reducer;
