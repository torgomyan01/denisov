"use client";

import {
  btnLine,
  cx,
  iikoBadgeClass,
  inputClass,
  opsChipClass,
  opsChipCountClass,
  orderBadgeClass,
  paymentBadgeClass,
} from "@/components/admin/styles";
import { ConfirmModal } from "@/components/admin/ui";
import { RefreshCw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  deleteOrderAdminAction,
  listOrdersAdminAction,
} from "@/actions/orders";
import {
  ADMIN_ORDER_BUCKET_LABELS,
  DEFAULT_ADMIN_ORDER_FILTERS,
  countAdminOrderBuckets,
  filterAdminOrders,
  iikoStatusLabel,
  isProblemOrder,
  loadAdminOrderFilters,
  saveAdminOrderFilters,
  type AdminOrderBucket,
  type AdminOrderFilters,
} from "@/lib/admin-orders-filters";
import { formatPhoneDisplay } from "@/lib/phone";
import {
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type OrderPublic,
  type OrderStatus,
  type PaymentStatus,
} from "@/lib/orders";

const formatWhen = (iso: string): string => {
  try {
    return new Date(iso).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

const formatMoney = (rub: number): string =>
  `${Math.round(rub).toLocaleString("ru-RU")} ₽`;

const iikoTone = (
  order: OrderPublic,
): "ok" | "wait" | "error" | "skip" | "none" => {
  if (order.iikoCreationStatus === "skipped") return "skip";
  if (order.iikoCreationStatus === "Error" || order.iikoSyncError?.trim()) {
    return "error";
  }
  if (order.iikoCreationStatus === "InProgress") return "wait";
  if (order.iikoCreationStatus === "Success" && order.iikoOrderId) return "ok";
  return "none";
};

const BUCKETS: AdminOrderBucket[] = [
  "new",
  "kitchen",
  "handoff",
  "onway",
  "problems",
  "all",
];

const selectClass = inputClass({ compact: true });

interface OrdersPanelProps {
  busy: boolean;
  setBusy: (v: boolean) => void;
  showToast: (msg: string, tone?: "success" | "error") => void;
  onOrdersChanged?: () => void;
  onOpenOrder: (orderId: string) => void;
}

export const OrdersPanel = ({
  busy,
  showToast,
  onOrdersChanged,
  onOpenOrder,
}: OrdersPanelProps) => {
  const [orders, setOrders] = useState<OrderPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<OrderPublic | null>(null);
  const [filters, setFilters] = useState<AdminOrderFilters>(
    DEFAULT_ADMIN_ORDER_FILTERS,
  );
  const [filtersReady, setFiltersReady] = useState(false);

  useEffect(() => {
    setFilters(loadAdminOrderFilters());
    setFiltersReady(true);
  }, []);

  useEffect(() => {
    if (!filtersReady) return;
    saveAdminOrderFilters(filters);
  }, [filters, filtersReady]);

  const patchFilters = useCallback((patch: Partial<AdminOrderFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await listOrdersAdminAction();
    setLoading(false);
    if (!result.success || !result.data) {
      showToast(result.success ? "Ошибка" : result.error, "error");
      return;
    }
    setOrders(result.data);
    onOrdersChanged?.();
  }, [showToast, onOrdersChanged]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const buckets = useMemo(() => countAdminOrderBuckets(orders), [orders]);
  const filtered = useMemo(
    () => filterAdminOrders(orders, filters),
    [orders, filters],
  );

  const hasSecondaryFilters =
    filters.query.trim() !== "" ||
    filters.status !== "all" ||
    filters.payment !== "all" ||
    filters.fulfillment !== "all" ||
    filters.preorder !== "all";

  const clearSecondary = () => {
    patchFilters({
      query: "",
      status: "all",
      payment: "all",
      fulfillment: "all",
      preorder: "all",
    });
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    const result = await deleteOrderAdminAction({ orderId: pendingDelete.id });
    setDeleting(false);
    if (!result.success) {
      showToast(result.error, "error");
      setPendingDelete(null);
      return;
    }
    const removedId = pendingDelete.id;
    setPendingDelete(null);
    setOrders((prev) => prev.filter((order) => order.id !== removedId));
    showToast("Заказ удалён");
    try {
      window.localStorage.setItem(
        "denisov_admin_orders_bump",
        String(Date.now()),
      );
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event("denisov-orders-changed"));
    onOrdersChanged?.();
  };

  const renderMeta = (order: OrderPublic) => (
    <>
      {order.isPreorder ? (
        <span className="rounded-full bg-[#E0892F]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#9A5312]">
          НГ
        </span>
      ) : null}
      {isProblemOrder(order) ? (
        <span className="rounded-full bg-danger/12 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#8a2f22]">
          Проблема
        </span>
      ) : null}
    </>
  );

  return (
    <section className="animate-panel-in">
      <div className="rounded-3xl border border-ink/12 bg-white/78 shadow-[0_14px_40px_rgba(33,30,25,0.045)] backdrop-blur-[10px]">
        <div className="sticky top-0 z-10 rounded-t-3xl border-b border-ink/8 bg-[#fbf8f1]/92 px-[1.15rem] py-4 backdrop-blur-md md:px-[1.55rem]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="m-0 font-serif text-[clamp(1.55rem,2.4vw,1.95rem)] leading-[1.15] tracking-[0.02em]">
                Заказы
              </h2>
              <p className="mt-1 text-[0.88rem] text-ink/48">
                {loading
                  ? "Обновляем…"
                  : `${filtered.length} из ${orders.length} · синхрон iiko при обновлении`}
              </p>
            </div>
            <button
              type="button"
              className={btnLine}
              disabled={loading || busy || deleting}
              onClick={() => void load()}
            >
              <RefreshCw
                size={14}
                strokeWidth={2}
                className={loading ? "animate-spin" : undefined}
                aria-hidden="true"
              />
              Обновить
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {BUCKETS.map((bucket) => {
              const active = filters.bucket === bucket;
              const danger = bucket === "problems";
              return (
                <button
                  key={bucket}
                  type="button"
                  className={opsChipClass(active, danger)}
                  onClick={() => patchFilters({ bucket })}
                >
                  {ADMIN_ORDER_BUCKET_LABELS[bucket]}
                  <span className={opsChipCountClass(active)}>
                    {buckets[bucket]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-b border-ink/8 px-[1.15rem] py-4 md:px-[1.55rem]">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] md:items-end">
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/45">
                Поиск
              </span>
              <div className="relative">
                <Search
                  size={15}
                  strokeWidth={2}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink/35"
                  aria-hidden="true"
                />
                <input
                  className={cx(selectClass, "pl-9")}
                  value={filters.query}
                  onChange={(e) => patchFilters({ query: e.target.value })}
                  placeholder="Номер, имя, телефон, блюдо…"
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/45">
                Статус
              </span>
              <select
                className={selectClass}
                value={filters.status}
                onChange={(e) =>
                  patchFilters({
                    status: e.target.value as OrderStatus | "all",
                  })
                }
              >
                <option value="all">Все</option>
                {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {ORDER_STATUS_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/45">
                Оплата
              </span>
              <select
                className={selectClass}
                value={filters.payment}
                onChange={(e) =>
                  patchFilters({
                    payment: e.target.value as PaymentStatus | "all",
                  })
                }
              >
                <option value="all">Все</option>
                {(Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {PAYMENT_STATUS_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/45">
                Получение
              </span>
              <select
                className={selectClass}
                value={filters.fulfillment}
                onChange={(e) =>
                  patchFilters({
                    fulfillment: e.target.value as
                      | "all"
                      | "pickup"
                      | "delivery",
                  })
                }
              >
                <option value="all">Все</option>
                <option value="pickup">Самовывоз</option>
                <option value="delivery">Доставка</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/45">
                Тип
              </span>
              <select
                className={selectClass}
                value={filters.preorder}
                onChange={(e) =>
                  patchFilters({
                    preorder: e.target.value as "all" | "yes" | "no",
                  })
                }
              >
                <option value="all">Все</option>
                <option value="yes">НГ предзаказ</option>
                <option value="no">Обычные</option>
              </select>
            </label>
          </div>

          {hasSecondaryFilters ? (
            <div className="mt-3">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-[11px] font-semibold uppercase tracking-[0.12em] text-clay hover:text-ink"
                onClick={clearSecondary}
              >
                <X size={13} strokeWidth={2} aria-hidden="true" />
                Сбросить фильтры
              </button>
            </div>
          ) : null}
        </div>

        <div className="px-[0.65rem] py-3 md:px-[1rem] md:py-4">
          {loading && !orders.length ? (
            <p className="px-4 py-10 text-center text-sm text-ink/48">
              Загрузка заказов…
            </p>
          ) : filtered.length === 0 ? (
            <p className="px-4 py-10 text-center font-serif text-ink/45 italic">
              Нет заказов по выбранным фильтрам
            </p>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[920px] border-collapse text-left text-[0.9rem]">
                  <thead>
                    <tr className="border-b border-ink/10 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/42">
                      <th className="px-3 py-2.5 font-semibold">Заказ</th>
                      <th className="px-3 py-2.5 font-semibold">Когда</th>
                      <th className="px-3 py-2.5 font-semibold">Клиент</th>
                      <th className="px-3 py-2.5 font-semibold">Получение</th>
                      <th className="px-3 py-2.5 font-semibold">Оплата</th>
                      <th className="px-3 py-2.5 font-semibold">Статус</th>
                      <th className="px-3 py-2.5 font-semibold">iiko</th>
                      <th className="px-3 py-2.5 text-right font-semibold">
                        Итого
                      </th>
                      <th className="px-2 py-2.5 font-semibold" />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((order) => (
                      <tr
                        key={order.id}
                        className={cx(
                          "group cursor-pointer border-b border-ink/6 transition-colors hover:bg-clay/6",
                          isNewOrderRow(order) && "bg-clay/4",
                          isProblemOrder(order) && "bg-danger/[0.03]",
                        )}
                        onClick={() => onOpenOrder(order.id)}
                      >
                        <td className="px-3 py-3 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-[650] text-ink">
                              {order.number}
                            </span>
                            {renderMeta(order)}
                          </div>
                          {order.isPreorder && order.preorderSlotLabel ? (
                            <p className="mt-0.5 text-[11px] text-clay">
                              {order.preorderSlotLabel}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-3 align-middle whitespace-nowrap text-ink/65">
                          {formatWhen(order.createdAt)}
                        </td>
                        <td className="px-3 py-3 align-middle">
                          <p className="m-0 font-[650] text-ink">
                            {order.customerName || "Клиент"}
                          </p>
                          <p className="m-0 text-[12px] text-ink/48">
                            {formatPhoneDisplay(order.customerPhone) || "—"}
                          </p>
                        </td>
                        <td className="px-3 py-3 align-middle text-ink/70">
                          {order.fulfillmentMode === "delivery"
                            ? "Доставка"
                            : "Самовывоз"}
                          <span className="text-ink/40">
                            {" "}
                            ·{" "}
                            {order.items.reduce((sum, item) => sum + item.qty, 0)}{" "}
                            шт.
                          </span>
                        </td>
                        <td className="px-3 py-3 align-middle">
                          <span
                            className={paymentBadgeClass(order.paymentStatus)}
                          >
                            {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                          </span>
                        </td>
                        <td className="px-3 py-3 align-middle">
                          <span className={orderBadgeClass(order.status)}>
                            {ORDER_STATUS_LABELS[order.status]}
                          </span>
                        </td>
                        <td className="px-3 py-3 align-middle">
                          <span className={iikoBadgeClass(iikoTone(order))}>
                            {iikoStatusLabel(order)}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right align-middle font-[650] tabular-nums text-ink">
                          {formatMoney(order.totalRub)}
                        </td>
                        <td className="px-2 py-3 align-middle">
                          <button
                            type="button"
                            className="inline-grid size-8 place-items-center rounded-lg border-0 bg-transparent text-ink/30 opacity-0 transition group-hover:opacity-100 hover:bg-danger/10 hover:text-danger disabled:opacity-40"
                            aria-label={`Удалить заказ ${order.number}`}
                            disabled={busy || deleting}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingDelete(order);
                            }}
                          >
                            <Trash2 size={15} strokeWidth={2} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile stacked rows */}
              <ul className="m-0 grid list-none gap-2 p-0 md:hidden">
                {filtered.map((order) => (
                  <li key={order.id}>
                    <div className="relative overflow-hidden rounded-2xl border border-ink/10 bg-white/90">
                      <button
                        type="button"
                        className="w-full cursor-pointer border-0 bg-transparent px-3.5 py-3.5 pr-11 text-left text-ink"
                        onClick={() => onOpenOrder(order.id)}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-[0.98rem]">{order.number}</strong>
                          {renderMeta(order)}
                          <span className={orderBadgeClass(order.status)}>
                            {ORDER_STATUS_LABELS[order.status]}
                          </span>
                        </div>
                        <p className="mt-1.5 m-0 text-[0.88rem] text-ink/70">
                          {order.customerName || "Клиент"} ·{" "}
                          {formatPhoneDisplay(order.customerPhone) || "—"}
                        </p>
                        <p className="mt-1 m-0 text-[0.82rem] text-ink/48">
                          {formatWhen(order.createdAt)} ·{" "}
                          {order.fulfillmentMode === "delivery"
                            ? "Доставка"
                            : "Самовывоз"}{" "}
                          · {formatMoney(order.totalRub)}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <span
                            className={paymentBadgeClass(order.paymentStatus)}
                          >
                            {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                          </span>
                          <span className={iikoBadgeClass(iikoTone(order))}>
                            {iikoStatusLabel(order)}
                          </span>
                        </div>
                        {order.isPreorder && order.preorderSlotLabel ? (
                          <p className="mt-1.5 m-0 text-[11px] text-clay">
                            {order.preorderSlotLabel}
                          </p>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        className="absolute top-2.5 right-2.5 inline-grid size-8 place-items-center rounded-lg border-0 bg-transparent text-ink/35 hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                        aria-label={`Удалить заказ ${order.number}`}
                        disabled={busy || deleting}
                        onClick={() => setPendingDelete(order)}
                      >
                        <Trash2 size={15} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Удалить заказ?"
        message={
          pendingDelete
            ? `Заказ ${pendingDelete.number} будет удалён с сайта безвозвратно. В iiko он останется без изменений.`
            : ""
        }
        confirmLabel={deleting ? "Удаление…" : "Удалить"}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
};

const isNewOrderRow = (order: OrderPublic): boolean =>
  order.status === "Unconfirmed";
