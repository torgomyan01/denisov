import type {
  OrderPublic,
  OrderStatus,
  PaymentStatus,
} from "@/lib/orders";

export type AdminOrderBucket =
  | "all"
  | "new"
  | "kitchen"
  | "handoff"
  | "onway"
  | "problems";

export type AdminOrderFilters = {
  bucket: AdminOrderBucket;
  query: string;
  status: OrderStatus | "all";
  payment: PaymentStatus | "all";
  fulfillment: "all" | "pickup" | "delivery";
  preorder: "all" | "yes" | "no";
};

export const DEFAULT_ADMIN_ORDER_FILTERS: AdminOrderFilters = {
  bucket: "all",
  query: "",
  status: "all",
  payment: "all",
  fulfillment: "all",
  preorder: "all",
};

const KITCHEN_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "WaitCooking",
  "ReadyForCooking",
  "CookingStarted",
  "CookingCompleted",
]);

const HANDOFF_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "Waiting",
  "Delivered",
]);

export const isNewOrder = (order: OrderPublic): boolean =>
  order.status === "Unconfirmed";

export const isProblemOrder = (order: OrderPublic): boolean => {
  if (order.paymentStatus === "failed") return true;
  if (order.iikoCreationStatus === "Error") return true;
  if (order.iikoSyncError?.trim()) return true;
  return false;
};

export const matchesAdminOrderBucket = (
  order: OrderPublic,
  bucket: AdminOrderBucket,
): boolean => {
  switch (bucket) {
    case "all":
      return true;
    case "new":
      return isNewOrder(order);
    case "kitchen":
      return KITCHEN_STATUSES.has(order.status);
    case "handoff":
      return HANDOFF_STATUSES.has(order.status);
    case "onway":
      return order.status === "OnWay";
    case "problems":
      return isProblemOrder(order);
    default:
      return true;
  }
};

export type AdminOrderBucketCounts = Record<AdminOrderBucket, number>;

export const countAdminOrderBuckets = (
  orders: readonly OrderPublic[],
): AdminOrderBucketCounts => {
  const counts: AdminOrderBucketCounts = {
    all: orders.length,
    new: 0,
    kitchen: 0,
    handoff: 0,
    onway: 0,
    problems: 0,
  };
  for (const order of orders) {
    if (isNewOrder(order)) counts.new += 1;
    if (KITCHEN_STATUSES.has(order.status)) counts.kitchen += 1;
    if (HANDOFF_STATUSES.has(order.status)) counts.handoff += 1;
    if (order.status === "OnWay") counts.onway += 1;
    if (isProblemOrder(order)) counts.problems += 1;
  }
  return counts;
};

const orderMatchesQuery = (order: OrderPublic, rawQuery: string): boolean => {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    order.number,
    order.customerName,
    order.customerPhone,
    order.customerEmail,
    order.deliveryAddress,
    order.pickupPointName,
    order.preorderSlotLabel,
    order.iikoOrderId ?? "",
    ...order.items.map((item) => item.name),
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
};

export const filterAdminOrders = (
  orders: readonly OrderPublic[],
  filters: AdminOrderFilters,
): OrderPublic[] =>
  orders.filter((order) => {
    if (!matchesAdminOrderBucket(order, filters.bucket)) return false;
    if (filters.status !== "all" && order.status !== filters.status) {
      return false;
    }
    if (filters.payment !== "all" && order.paymentStatus !== filters.payment) {
      return false;
    }
    if (
      filters.fulfillment !== "all" &&
      order.fulfillmentMode !== filters.fulfillment
    ) {
      return false;
    }
    if (filters.preorder === "yes" && !order.isPreorder) return false;
    if (filters.preorder === "no" && order.isPreorder) return false;
    if (!orderMatchesQuery(order, filters.query)) return false;
    return true;
  });

const FILTERS_STORAGE_KEY = "denisov_admin_orders_filters";

const isOrderStatus = (value: string): value is OrderStatus =>
  [
    "Unconfirmed",
    "WaitCooking",
    "ReadyForCooking",
    "CookingStarted",
    "CookingCompleted",
    "Waiting",
    "OnWay",
    "Delivered",
    "Closed",
    "Cancelled",
  ].includes(value);

const isPaymentStatus = (value: string): value is PaymentStatus =>
  ["pending", "paid", "failed", "refunded"].includes(value);

const isBucket = (value: string): value is AdminOrderBucket =>
  ["all", "new", "kitchen", "handoff", "onway", "problems"].includes(value);

export const loadAdminOrderFilters = (): AdminOrderFilters => {
  if (typeof window === "undefined") return DEFAULT_ADMIN_ORDER_FILTERS;
  try {
    const raw = window.sessionStorage.getItem(FILTERS_STORAGE_KEY);
    if (!raw) return DEFAULT_ADMIN_ORDER_FILTERS;
    const parsed = JSON.parse(raw) as Partial<AdminOrderFilters>;
    return {
      bucket: isBucket(String(parsed.bucket ?? ""))
        ? (parsed.bucket as AdminOrderBucket)
        : "all",
      query: typeof parsed.query === "string" ? parsed.query : "",
      status:
        parsed.status === "all" ||
        (typeof parsed.status === "string" && isOrderStatus(parsed.status))
          ? parsed.status
          : "all",
      payment:
        parsed.payment === "all" ||
        (typeof parsed.payment === "string" && isPaymentStatus(parsed.payment))
          ? parsed.payment
          : "all",
      fulfillment:
        parsed.fulfillment === "pickup" ||
        parsed.fulfillment === "delivery" ||
        parsed.fulfillment === "all"
          ? parsed.fulfillment
          : "all",
      preorder:
        parsed.preorder === "yes" ||
        parsed.preorder === "no" ||
        parsed.preorder === "all"
          ? parsed.preorder
          : "all",
    };
  } catch {
    return DEFAULT_ADMIN_ORDER_FILTERS;
  }
};

export const saveAdminOrderFilters = (filters: AdminOrderFilters): void => {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filters));
  } catch {
    /* ignore */
  }
};

export const ADMIN_ORDER_BUCKET_LABELS: Record<AdminOrderBucket, string> = {
  all: "Все",
  new: "Новые",
  kitchen: "Кухня",
  handoff: "К выдаче",
  onway: "В пути",
  problems: "Проблемы",
};

export const iikoStatusLabel = (order: OrderPublic): string => {
  if (order.iikoCreationStatus === "skipped") return "Сайт";
  if (order.iikoCreationStatus === "Success" && order.iikoOrderId) return "iiko";
  if (order.iikoCreationStatus === "InProgress") return "Ждёт";
  if (order.iikoCreationStatus === "Error" || order.iikoSyncError?.trim()) {
    return "Ошибка";
  }
  if (!order.iikoOrderId) return "—";
  return order.iikoCreationStatus || "—";
};
