"use server";

import { revalidatePath } from "next/cache";
import { hasHouseNumber } from "@/lib/address-validation";
import { requireAuth } from "@/lib/auth";
import { getCustomer, requireCustomer } from "@/lib/customer-auth";
import {
  clearCartItemsKeepingFulfillment,
  saveCustomerCart,
} from "@/lib/customer-cart";
import { clampCartUtensils } from "@/lib/customer-cart-schema";
import {
  deleteOrderSchema,
  placeOrderSchema,
  refundSberOrderSchema,
  retrySberPaymentSchema,
} from "@/lib/order-schema";
import {
  canRetryOnlinePayment,
  generateOrderNumber,
  rubFromPriceString,
  toOrderPublic,
  type OrderPublic,
  type OrderStatus,
} from "@/lib/orders";
import {
  calcDeliveryTotals,
  isPointInDeliveryZone,
} from "@/lib/delivery-pricing";
import {
  STALE_PICKUP_TIME_ERROR,
  isCafeOpenNow,
  isScheduledPickupAvailable,
} from "@/lib/cart-fulfillment";
import {
  categoryUnavailableMessage,
  isCategoryAvailableNow,
} from "@/lib/delivery-availability";
import { getPreorderSlotAvailability } from "@/actions/preorder";
import {
  checkoutBasePrice,
  computePrepaymentRub,
  formatSlotLabel,
  getPreorderDeliveryBlockReason,
  isPreorderOpen,
  isSbudetsaCheckoutItem,
  preorderSlotCompleteBefore,
  parsePreorderSetItems,
  type PreorderServingMode,
} from "@/lib/preorder";
import { resolveOrderLinesForIiko } from "@/lib/preorder-iiko";
import { createDefaultDeliverySettings } from "@/lib/delivery-defaults";
import { isIikoConfigured } from "@/lib/iiko/config";
import { autoRetryFailedIikoCreations } from "@/lib/iiko/auto-retry-create";
import {
  createIikoDeliveryOrderReliable,
  iikoModifiersFromStoredJson,
  iikoPayableRub,
  isIikoProductId,
  syncIikoOnlinePaymentComment,
  syncIikoPaidOnline,
  type IikoCreateModifier,
} from "@/lib/iiko/create-delivery";
import { loadIikoDefaultModifiersByProductId } from "@/lib/iiko/catalog-cache";
import {
  cartModifiersIssue,
  cartUnitPriceWithModifiers,
} from "@/lib/menu-modifiers";
import { syncOpenOrdersFromIiko } from "@/lib/iiko/sync-status";
import { prisma } from "@/lib/prisma";
import { sberRefundOrReverseOrder, sberRegisterOrder } from "@/lib/sber/client";
import { isSberConfigured } from "@/lib/sber/config";
import { markSberOrderRefunded } from "@/lib/sber/fulfill-paid-order";
import { getSite } from "@/lib/site";
import { notifyAdminsNewOrder } from "@/lib/telegram";
import { notifyCustomerOrderStatus } from "@/lib/web-push";
import type { ActionResult } from "@/types/site";

const orderInclude = {
  items: true,
  statusLogs: { orderBy: { createdAt: "asc" as const } },
} as const;

/** Keep Web Push alive after the Server Action response (prod). */
const scheduleCustomerOrderStatusNotify = async (input: {
  customerId: string | null | undefined;
  status: OrderStatus;
  orderId: string;
  orderNumber: string;
  fulfillmentMode: OrderPublic["fulfillmentMode"];
}): Promise<void> => {
  try {
    const { after } = await import("next/server");
    after(() => {
      void notifyCustomerOrderStatus(input);
    });
  } catch {
    void notifyCustomerOrderStatus(input);
  }
};

/** Staff Telegram new-order alert via Cloudflare Bot API proxy. */
const scheduleAdminsNewOrderNotify = async (
  order: OrderPublic,
): Promise<void> => {
  try {
    const { after } = await import("next/server");
    after(() => {
      void notifyAdminsNewOrder(order);
    });
  } catch {
    void notifyAdminsNewOrder(order);
  }
};

export const placeOrderAction = async (
  input: unknown,
): Promise<ActionResult<{ order: OrderPublic; paymentUrl?: string }>> => {
  try {
    const customer = await requireCustomer();
    const parsed = placeOrderSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Проверьте данные заказа",
      };
    }

    const { cart, customerName, customerPhone, payment, deliveryDetails, preorder } =
      parsed.data;

    let preorderMeta: {
      slotId: string;
      slotLabel: string;
      completeBefore: Date;
      servingMode: PreorderServingMode;
      prepaymentPercent: number;
      utmSource: string;
      utmMedium: string;
      utmCampaign: string;
    } | null = null;

    if (preorder) {
      if (payment.method !== "card") {
        return {
          success: false,
          error: "Новогодний предзаказ оформляется только с онлайн-оплатой",
        };
      }
      const { settings: preSettings, slots: preSlots } =
        await getPreorderSlotAvailability();
      if (!isPreorderOpen(preSettings)) {
        return {
          success: false,
          error: "Приём новогодних предзаказов завершён",
        };
      }
      const chosenSlot = preSlots.find((s) => s.id === preorder.slotId);
      if (
        !chosenSlot ||
        !chosenSlot.available ||
        (chosenSlot.mode !== "both" &&
          chosenSlot.mode !== cart.fulfillmentMode)
      ) {
        return {
          success: false,
          error: "Выбранный интервал недоступен — выберите другое время",
        };
      }
      const completeBefore = preorderSlotCompleteBefore(chosenSlot);
      if (!completeBefore) {
        return {
          success: false,
          error: "Выбранный интервал недоступен — выберите другое время",
        };
      }
      preorderMeta = {
        slotId: chosenSlot.id,
        slotLabel: formatSlotLabel(chosenSlot),
        completeBefore,
        servingMode: preorder.servingMode,
        prepaymentPercent: preSettings.prepaymentPercent,
        utmSource: preorder.utmSource || "",
        utmMedium: preorder.utmMedium || "",
        utmCampaign: preorder.utmCampaign || "",
      };
    }

    if (!cart.items.length) {
      return { success: false, error: "Корзина пуста" };
    }

    const preorderLineCount = cart.items.filter((line) => line.isPreorder).length;
    if (preorder && preorderLineCount !== cart.items.length) {
      return {
        success: false,
        error: "В новогодний предзаказ нельзя добавить обычные блюда — оформите их отдельно",
      };
    }
    if (!preorder && preorderLineCount > 0) {
      return {
        success: false,
        error: "Новогодние блюда оформляются только как предзаказ",
      };
    }

    if (cart.fulfillmentMode === "pickup" && !cart.pickupPointId) {
      return { success: false, error: "Выберите точку самовывоза" };
    }

    if (
      cart.fulfillmentMode === "delivery" &&
      (cart.deliveryLat == null || cart.deliveryLng == null)
    ) {
      return { success: false, error: "Укажите адрес доставки на карте" };
    }

    if (cart.fulfillmentMode === "delivery" && !deliveryDetails?.apartment) {
      return { success: false, error: "Укажите квартиру или офис" };
    }

    const door = {
      apartment: (deliveryDetails?.apartment ?? "").slice(0, 10),
      entrance: (deliveryDetails?.entrance ?? "").slice(0, 10),
      floor: (deliveryDetails?.floor ?? "").slice(0, 10),
      intercom: (deliveryDetails?.intercom ?? "").slice(0, 10),
      courierComment: (deliveryDetails?.courierComment ?? "").slice(0, 500),
    };

    if (cart.timeMode === "scheduled" && !cart.scheduledAt) {
      return { success: false, error: "Выберите время получения" };
    }

    const isPrepaid = payment.method === "card";

    const site = await getSite();
    const deliverySettings =
      site.delivery ?? createDefaultDeliverySettings();

    // Pre-order carts have no ASAP choice: the slot from checkout is the time.
    if (
      !preorderMeta &&
      cart.timeMode === "asap" &&
      !isCafeOpenNow(site.contacts.hours)
    ) {
      return {
        success: false,
        error: "Кафе сейчас закрыто — выберите время получения",
      };
    }

    if (
      !preorderMeta &&
      cart.timeMode === "scheduled" &&
      !isScheduledPickupAvailable(cart.scheduledAt, site.contacts.hours)
    ) {
      return {
        success: false,
        error: cart.scheduledAt
          ? STALE_PICKUP_TIME_ERROR
          : "Выберите время получения",
      };
    }

    if (!deliverySettings.ordersEnabled) {
      return {
        success: false,
        error: "Приём заказов временно приостановлен",
      };
    }

    if (
      cart.fulfillmentMode === "pickup" &&
      deliverySettings.pickupEnabled === false
    ) {
      return {
        success: false,
        error: "Самовывоз временно недоступен",
      };
    }

    if (
      cart.fulfillmentMode === "delivery" &&
      deliverySettings.deliveryEnabled === false
    ) {
      return {
        success: false,
        error: "Доставка курьером временно недоступна",
      };
    }

    const deliveryOnlyOnline =
      cart.fulfillmentMode === "delivery" &&
      deliverySettings.deliveryPayOnReceiptEnabled !== true;

    // External courier by default — on_receipt for delivery only if admin enables it.
    if (deliveryOnlyOnline && !isPrepaid) {
      return {
        success: false,
        error: "Доставка только с онлайн-оплатой",
      };
    }

    if (isPrepaid && !isSberConfigured()) {
      return {
        success: false,
        error: deliveryOnlyOnline
          ? "Онлайн-оплата временно недоступна. Доставка без предоплаты невозможна — попробуйте позже или выберите самовывоз."
          : "Онлайн-оплата временно недоступна. Выберите оплату при получении или попробуйте позже.",
      };
    }

    const menuById = new Map(
      (site.menu.categories || []).flatMap((category) =>
        (category.items || [])
          .filter((item) => item?.id)
          .map((item) => [item.id, item] as const),
      ),
    );
    const categoryByItemId = new Map(
      (site.menu.categories || []).flatMap((category) =>
        (category.items || [])
          .filter((item) => item?.id)
          .map((item) => [item.id, category] as const),
      ),
    );

    // Preorder sets live in our DB (cuid), not in the iiko catalog — resolve them separately.
    const unresolvedIds = [
      ...new Set(
        cart.items
          .map((line) => line.id)
          .filter((id) => id && !menuById.has(id)),
      ),
    ];
    const preorderSetRows =
      unresolvedIds.length > 0
        ? await prisma.preorderSet.findMany({
            where: { id: { in: unresolvedIds } },
          })
        : [];
    const preorderSetById = new Map(
      preorderSetRows.map((row) => [row.id, row] as const),
    );

    const qtyByProductId = new Map<string, number>();
    for (const line of cart.items) {
      qtyByProductId.set(
        line.id,
        (qtyByProductId.get(line.id) ?? 0) + Math.max(0, line.qty),
      );
    }

    for (const line of cart.items) {
      const menuItem = menuById.get(line.id);
      if (menuItem) {
        const category = categoryByItemId.get(line.id);
        if (!preorderMeta && category && !isCategoryAvailableNow(category)) {
          return {
            success: false,
            error: `«${menuItem.name}»: ${categoryUnavailableMessage(category)}`,
          };
        }
        if (menuItem.inStock === false || menuItem.stockQty === 0) {
          return {
            success: false,
            error: `«${menuItem.name}» закончилось. Уберите из корзины.`,
          };
        }
        if (
          menuItem.showInDelivery === false &&
          !isSbudetsaCheckoutItem(menuItem.landings, Boolean(preorderMeta))
        ) {
          return {
            success: false,
            error: `«${menuItem.name}» только в кафе и не оформляется в заказ.`,
          };
        }
        if (
          menuItem.stockQty != null &&
          (qtyByProductId.get(line.id) ?? 0) > menuItem.stockQty
        ) {
          return {
            success: false,
            error: `«${menuItem.name}» — осталось ${menuItem.stockQty} шт. Уменьшите количество в корзине.`,
          };
        }
        continue;
      }

      const setRow = preorderSetById.get(line.id);
      if (!setRow || !setRow.isActive) {
        return {
          success: false,
          error: `Блюдо «${line.name}» больше недоступно. Обновите корзину.`,
        };
      }
      if (!setRow.inStock) {
        return {
          success: false,
          error: `«Сет «${setRow.name}»» разобрали. Уберите из корзины.`,
        };
      }
    }

    let pickupPointName = "";
    let pickupPointAddress = "";
    if (cart.fulfillmentMode === "pickup" && cart.pickupPointId) {
      const point = await prisma.pickupPoint.findUnique({
        where: { id: cart.pickupPointId },
      });
      if (!point || !point.isActive) {
        return { success: false, error: "Точка самовывоза недоступна" };
      }
      pickupPointName = point.name;
      pickupPointAddress = point.address;
    }

    if (cart.fulfillmentMode === "delivery") {
      if (cart.deliveryLat == null || cart.deliveryLng == null) {
        return {
          success: false,
          error: "Выберите улицу и дом доставки",
        };
      }
      if (!hasHouseNumber(cart.deliveryAddress)) {
        return {
          success: false,
          error: "Укажите номер дома для доставки",
        };
      }
    }

    if (
      cart.fulfillmentMode === "delivery" &&
      cart.deliveryLat != null &&
      cart.deliveryLng != null &&
      !isPointInDeliveryZone(
        deliverySettings,
        cart.deliveryLat,
        cart.deliveryLng,
      )
    ) {
      return {
        success: false,
        error:
          "В эту зону доставки нет — выберите адрес внутри зоны или самовывоз",
      };
    }

    const itemsData = cart.items.map((line) => {
      const modifiers = (line.modifiers || []).map((mod) => ({
        groupId: mod.groupId,
        groupName: mod.groupName || "",
        productId: mod.productId,
        name: mod.name || "",
        amount: Math.max(1, Math.min(99, mod.amount || 1)),
      }));
      const setRow = preorderSetById.get(line.id);
      const qty = Math.max(1, Math.min(99, line.qty));
      // Authoritative price for curated sets (ignore client-side cart price).
      const price = setRow
        ? String(setRow.priceRub)
        : String(line.price ?? "");
      const name = setRow
        ? `Сет «${setRow.name}»`.slice(0, 255)
        : line.name.slice(0, 255);
      const image = setRow
        ? (setRow.image || String(line.image ?? "")).slice(0, 500)
        : String(line.image ?? "").slice(0, 500);
      return {
        productId: line.id,
        name,
        price: price.slice(0, 64),
        image,
        categoryId: String(line.categoryId ?? "").slice(0, 64),
        categoryName: setRow
          ? "Готовые сеты"
          : String(line.categoryName ?? "").slice(0, 255),
        qty,
        lineTotalRub: setRow
          ? setRow.priceRub * qty
          : rubFromPriceString(line.price, qty),
        modifiersJson: JSON.stringify(modifiers).slice(0, 2000),
        modifiers,
        isPreorderSet: Boolean(setRow),
      };
    });

    const menuItemById = new Map(
      site.menu.categories.flatMap((category) =>
        category.items.map((item) => [item.id, item] as const),
      ),
    );
    for (const line of itemsData) {
      if (line.isPreorderSet) continue;
      const menuItem = menuItemById.get(line.productId);
      if (!menuItem) continue;
      const modifiers = line.modifiers.map((mod) => {
        const group = (menuItem.modifierGroups || []).find(
          (row) => row.id === mod.groupId,
        );
        const option = group?.options.find(
          (row) => row.productId === mod.productId,
        );
        return {
          ...mod,
          price: option?.price ?? 0,
        };
      });
      const modifierIssue = cartModifiersIssue(
        menuItem.name,
        menuItem.modifierGroups || [],
        modifiers,
      );
      if (modifierIssue) {
        return { success: false, error: modifierIssue };
      }
      const price = cartUnitPriceWithModifiers(
        checkoutBasePrice(menuItem, Boolean(preorderMeta)),
        modifiers,
      );
      line.modifiers = modifiers;
      line.price = price.slice(0, 64);
      line.lineTotalRub = rubFromPriceString(price, line.qty);
      line.modifiersJson = JSON.stringify(modifiers).slice(0, 2000);
    }

    const iikoEnabled = isIikoConfigured();
    if (iikoEnabled) {
      for (const line of itemsData) {
        if (line.isPreorderSet) {
          const setRow = preorderSetById.get(line.productId);
          const composition = setRow
            ? parsePreorderSetItems(setRow.itemsJson)
            : [];
          const linked = composition.filter(
            (row) => row.productId && isIikoProductId(row.productId),
          );
          if (!linked.length) {
            return {
              success: false,
              error: `«${line.name}»: состав не привязан к iiko — обновите сет в админке`,
            };
          }
          continue;
        }
        if (!isIikoProductId(line.productId)) {
          return {
            success: false,
            error: `«${line.name}» без корректного iiko productId`,
          };
        }
      }
    }

    const setCommentParts = itemsData
      .filter((line) => line.isPreorderSet)
      .map((line) => {
        const setRow = preorderSetById.get(line.productId);
        const composition = setRow
          ? parsePreorderSetItems(setRow.itemsJson)
              .map((row) => (row.weight ? `${row.name} (${row.weight})` : row.name))
              .join(", ")
          : "";
        return composition
          ? `${line.name} ×${line.qty}: ${composition}`
          : `${line.name} ×${line.qty}`;
      });
    const orderCommentParts = [
      cart.comment.trim(),
      preorderMeta
        ? `НГ предзаказ · ${preorderMeta.slotLabel}${
            preorderMeta.servingMode === "own_dishes"
              ? " · в вашей посуде"
              : " · в упаковке кафе"
          }`
        : "",
      ...setCommentParts,
    ].filter(Boolean);
    const orderComment = orderCommentParts.join(". ").slice(0, 500);

    const itemsSubtotal = itemsData.reduce(
      (sum, row) => sum + row.lineTotalRub,
      0,
    );
    const totals = calcDeliveryTotals(
      deliverySettings,
      itemsSubtotal,
      cart.fulfillmentMode,
      cart.deliveryLat != null && cart.deliveryLng != null
        ? { lat: cart.deliveryLat, lng: cart.deliveryLng }
        : null,
    );
    if (preorderMeta && cart.fulfillmentMode === "delivery") {
      const deliveryBlock = getPreorderDeliveryBlockReason(
        itemsSubtotal,
        preorderMeta.servingMode,
      );
      if (deliveryBlock) {
        return { success: false, error: deliveryBlock };
      }
    }
    if (cart.fulfillmentMode === "delivery" && !totals.meetsMinimum) {
      return {
        success: false,
        error: `Минимальная сумма доставки — ${totals.minOrderAmount} ₽ (ещё ${totals.minRemainingRub} ₽)`,
      };
    }
    const totalRub = totals.totalRub;
    const deliveryFeeRub = totals.deliveryFeeRub;
    const scheduledAt = preorderMeta
      ? preorderMeta.completeBefore
      : cart.timeMode === "scheduled" && cart.scheduledAt
        ? new Date(cart.scheduledAt)
        : null;
    const now = new Date();

    let order = await prisma.$transaction(async (tx) => {
      let number = generateOrderNumber();
      for (let i = 0; i < 5; i += 1) {
        const clash = await tx.order.findUnique({
          where: { number },
          select: { id: true },
        });
        if (!clash) break;
        number = generateOrderNumber();
      }

      const created = await tx.order.create({
        data: {
          number,
          customerId: customer.id,
          customerName: customerName.slice(0, 255),
          customerPhone: customerPhone.slice(0, 32),
          customerEmail: (customer.email ?? "").slice(0, 255),
          fulfillmentMode: cart.fulfillmentMode,
          status: "Unconfirmed",
          paymentStatus: "pending",
          paymentMethod: isPrepaid ? "sber" : "on_receipt",
          totalRub,
          deliveryFeeRub,
          utensils: clampCartUtensils(cart.utensils),
          comment: orderComment,
          pickupPointId: cart.pickupPointId,
          pickupPointName,
          pickupPointAddress,
          deliveryAddress: cart.deliveryAddress.slice(0, 500),
          deliveryApartment: door.apartment,
          deliveryEntrance: door.entrance,
          deliveryFloor: door.floor,
          deliveryIntercom: door.intercom,
          deliveryCourierComment: door.courierComment,
          deliveryLat: cart.deliveryLat,
          deliveryLng: cart.deliveryLng,
          timeMode: preorderMeta ? "scheduled" : cart.timeMode,
          scheduledAt:
            scheduledAt && !Number.isNaN(scheduledAt.getTime())
              ? scheduledAt
              : null,
          isPreorder: Boolean(preorderMeta),
          preorderSlotId: preorderMeta?.slotId ?? null,
          preorderSlotLabel: preorderMeta?.slotLabel ?? "",
          servingMode: preorderMeta?.servingMode ?? "",
          prepaymentRub: preorderMeta
            ? computePrepaymentRub(totalRub, preorderMeta.prepaymentPercent)
            : 0,
          utmSource: preorderMeta?.utmSource ?? "",
          utmMedium: preorderMeta?.utmMedium ?? "",
          utmCampaign: preorderMeta?.utmCampaign ?? "",
          paidAt: null,
          statusUpdatedAt: now,
          items: {
            create: itemsData.map(
              ({ modifiers, isPreorderSet, ...row }) => {
                void modifiers;
                void isPreorderSet;
                return row;
              },
            ),
          },
          statusLogs: {
            create: {
              status: "Unconfirmed",
              note: isPrepaid
                ? "Заказ создан, ожидает оплаты Sber"
                : "Заказ оформлен (оплата при получении)",
            },
          },
        },
        include: orderInclude,
      });

      return created;
    });

    let paymentUrl: string | undefined;

    if (isPrepaid) {
      const chargeRub =
        order.isPreorder && order.prepaymentRub > 0
          ? order.prepaymentRub
          : order.totalRub;
      const registered = await sberRegisterOrder({
        orderNumber: order.number,
        amountRub: chargeRub,
        description: `Заказ ${order.number} - ДЕНИСОВ`,
        customerEmail: order.customerEmail || undefined,
        customerPhone: order.customerPhone,
      });

      if (!registered.ok) {
        await prisma.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: "failed",
            status: "Cancelled",
            statusLogs: {
              create: {
                status: "Cancelled",
                note: `Оплата не создана: ${registered.error}`.slice(0, 255),
              },
            },
          },
        });
        return {
          success: false,
          error: `Не удалось начать оплату: ${registered.error}`,
        };
      }

      order = await prisma.order.update({
        where: { id: order.id },
        data: {
          sberOrderId: registered.orderId,
          sberFormUrl: registered.formUrl.slice(0, 1000),
          statusLogs: {
            create: {
              status: "Unconfirmed",
              note: "Ссылка на оплату Sber создана",
            },
          },
        },
        include: orderInclude,
      });
      paymentUrl = registered.formUrl;
    }

    // Все заказы (в т.ч. Sber pending) сразу уходят в iiko — кухня видит их до оплаты.
    // НГ-сеты раскрываются в позиции iiko по productId в составе сета.
    let orderWithIiko = order;

    if (iikoEnabled) {
      const resolved = await resolveOrderLinesForIiko(
        itemsData.map((line) => ({
          productId: line.productId,
          name: line.name,
          price: line.price,
          qty: line.qty,
          modifiersJson: line.modifiersJson,
        })),
      );
      const missingNote = resolved.missingBySet.length
        ? `; без iiko: ${resolved.missingBySet
            .map((m) => `${m.setName} (${m.missing.join(", ")})`)
            .join("; ")}`
        : "";

      if (!resolved.lines.length) {
        orderWithIiko = await prisma.order.update({
          where: { id: order.id },
          data: {
            iikoCreationStatus: "Error",
            iikoSyncError:
              "Не удалось собрать позиции iiko (проверьте привязку сетов)",
            statusLogs: {
              create: {
                status: order.status,
                note: "iiko: сет без привязанных позиций",
              },
            },
          },
          include: orderInclude,
        });
      } else {
      const defaultModifiersByProduct =
        await loadIikoDefaultModifiersByProductId();
      const iikoResult = await createIikoDeliveryOrderReliable({
        iikoOrderId:
          order.iikoOrderId && order.iikoCreationStatus !== "Error"
            ? order.iikoOrderId
            : undefined,
        orderNumber: order.number,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        customerEmail: order.customerEmail,
        fulfillmentMode: order.fulfillmentMode,
        comment: order.comment,
        utensils: order.utensils,
        totalRub: order.totalRub,
        deliveryFeeRub: order.deliveryFeeRub,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        timeMode: order.timeMode,
        scheduledAt: order.scheduledAt,
        deliveryAddress: order.deliveryAddress,
        deliveryApartment: order.deliveryApartment,
        deliveryEntrance: order.deliveryEntrance,
        deliveryFloor: order.deliveryFloor,
        deliveryIntercom: order.deliveryIntercom,
        deliveryCourierComment: order.deliveryCourierComment,
        deliveryLat: order.deliveryLat,
        deliveryLng: order.deliveryLng,
        items: resolved.lines.map((line) => {
          const fromCart: IikoCreateModifier[] = iikoModifiersFromStoredJson(
            line.modifiersJson,
          );
          const defaults = defaultModifiersByProduct.get(line.productId) || [];
          const fallback: IikoCreateModifier[] = defaults.map((mod) => ({
            productId: mod.productId,
            productGroupId: mod.productGroupId,
            amount: mod.amount,
            name: mod.name,
          }));
          const modifiers = fromCart.length ? fromCart : fallback;
          return {
            productId: line.productId,
            name: line.name,
            iikoProductId: line.productId,
            price: line.price,
            qty: line.qty,
            ...(modifiers.length ? { modifiers } : {}),
          };
        }),
      });

      orderWithIiko = await prisma.order.update({
        where: { id: order.id },
        data: iikoResult.ok
          ? {
              iikoOrderId: iikoResult.iikoOrderId,
              iikoCorrelationId: iikoResult.correlationId || null,
              iikoCreationStatus: iikoResult.creationStatus,
              iikoSyncError: "",
              statusLogs: {
                create: {
                  status: order.status,
                  note: `Отправлено в iiko (${iikoResult.creationStatus}, попыток: ${iikoResult.attempts})${
                    resolved.expandedSetNames.length
                      ? `; сеты → ${resolved.lines.length} поз.`
                      : ""
                  }${missingNote}`.slice(0, 255),
                },
              },
            }
          : {
              iikoOrderId: iikoResult.iikoOrderId || null,
              iikoCorrelationId: iikoResult.correlationId || null,
              iikoCreationStatus: iikoResult.creationStatus || "Error",
              iikoSyncError: iikoResult.error.slice(0, 500),
              statusLogs: {
                create: {
                  status: order.status,
                  note: `iiko: ${iikoResult.error} (попыток: ${iikoResult.attempts})`.slice(
                    0,
                    255,
                  ),
                },
              },
            },
          include: orderInclude,
        });
      }
    }

    if (cart.fulfillmentMode === "delivery") {
      await prisma.customer.update({
        where: { id: customer.id },
        data: {
          deliveryApartment: door.apartment || null,
          deliveryEntrance: door.entrance || null,
          deliveryFloor: door.floor || null,
          deliveryIntercom: door.intercom || null,
          deliveryCourierComment: door.courierComment || null,
        },
      });
    }

    await saveCustomerCart(
      customer.id,
      clearCartItemsKeepingFulfillment(cart),
    );

    const orderPublic = toOrderPublic(orderWithIiko);
    await scheduleAdminsNewOrderNotify(orderPublic);

    revalidatePath("/");
    revalidatePath("/admin");
    revalidatePath("/profile");
    revalidatePath("/profile/orders");

    return {
      success: true,
      data: {
        order: orderPublic,
        ...(paymentUrl ? { paymentUrl } : {}),
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Unauthorized") {
      return {
        success: false,
        error: "Не удалось оформить заказ. Войдите в аккаунт и попробуйте снова.",
      };
    }
    console.error("placeOrderAction failed:", error);
    return {
      success: false,
      error:
        message && !message.includes("Invalid `")
          ? message
          : "Не удалось оформить заказ. Попробуйте ещё раз.",
    };
  }
};

const notifySyncedStatusChanges = async (
  syncResults: Awaited<ReturnType<typeof syncOpenOrdersFromIiko>>,
): Promise<void> => {
  for (const row of syncResults) {
    if (!row.statusChanged) continue;
    await scheduleCustomerOrderStatusNotify({
      customerId: row.customerId,
      status: row.status,
      orderId: row.orderId,
      orderNumber: row.orderNumber,
      fulfillmentMode: row.fulfillmentMode,
    });
  }
};

/** Pull open-order statuses from iiko into the local DB (admin / customer views). */
export const syncOrdersFromIikoAction = async (input?: {
  orderId?: string;
}): Promise<ActionResult<{ updated: number }>> => {
  try {
    await requireAuth();
    if (!isIikoConfigured()) {
      return { success: true, data: { updated: 0 } };
    }
    const syncResults = await syncOpenOrdersFromIiko(
      input?.orderId ? { localOrderIds: [input.orderId] } : undefined,
    );
    await notifySyncedStatusChanges(syncResults);
    const autoRetries = await autoRetryFailedIikoCreations();
    const updated =
      syncResults.filter((row) => row.changed).length +
      autoRetries.filter((row) => row.retried).length;
    if (updated > 0) {
      revalidatePath("/admin");
      revalidatePath("/profile/orders");
    }
    return { success: true, data: { updated } };
  } catch {
    return { success: false, error: "Не удалось синхронизировать статусы iiko" };
  }
};

/** Shared throttle so many open tabs don't hammer iiko. */
let lastPublicIikoSyncAtMs = 0;
const PUBLIC_IIKO_SYNC_MIN_GAP_MS = 25_000;

/**
 * Public site-wide sync of open delivery statuses from iiko.
 * Works for guests and logged-in customers (no order data returned).
 * Throttled ~25s across all callers in this process.
 */
export const syncOpenSiteOrdersFromIikoAction = async (): Promise<
  ActionResult<{ updated: number; throttled: boolean }>
> => {
  try {
    if (!isIikoConfigured()) {
      return { success: true, data: { updated: 0, throttled: false } };
    }

    const now = Date.now();
    if (now - lastPublicIikoSyncAtMs < PUBLIC_IIKO_SYNC_MIN_GAP_MS) {
      return { success: true, data: { updated: 0, throttled: true } };
    }
    lastPublicIikoSyncAtMs = now;

    const syncResults = await syncOpenOrdersFromIiko({ take: 80 });
    await notifySyncedStatusChanges(syncResults);
    const autoRetries = await autoRetryFailedIikoCreations();
    const updated =
      syncResults.filter((row) => row.changed).length +
      autoRetries.filter((row) => row.retried).length;
    if (updated > 0) {
      revalidatePath("/profile");
      revalidatePath("/profile/orders");
      revalidatePath("/admin");
    }
    return { success: true, data: { updated, throttled: false } };
  } catch {
    return { success: false, error: "Не удалось синхронизировать статусы" };
  }
};

/** Resend a local order to iiko if create previously failed. */
export const retryIikoOrderSyncAction = async (
  orderId: string,
): Promise<ActionResult<OrderPublic>> => {
  try {
    await requireAuth();
    if (!isIikoConfigured()) {
      return { success: false, error: "iiko не настроен" };
    }
    if (!orderId?.trim()) {
      return { success: false, error: "Заказ не найден" };
    }

    const existing = await prisma.order.findUnique({
      where: { id: orderId },
      include: orderInclude,
    });
    if (!existing) {
      return { success: false, error: "Заказ не найден" };
    }
    // Already in iiko: if Sber paid but payment block missing — push payments now
    if (existing.iikoOrderId && existing.iikoCreationStatus === "Success") {
      if (
        existing.paymentMethod === "sber" &&
        existing.paymentStatus === "paid"
      ) {
        const paidSync = await syncIikoPaidOnline({
          iikoOrderId: existing.iikoOrderId,
          sumRub: iikoPayableRub(existing.totalRub, existing.deliveryFeeRub),
          comment: existing.comment,
          utensils: existing.utensils,
          fulfillmentMode: existing.fulfillmentMode,
          deliveryCourierComment: existing.deliveryCourierComment,
        });
        const updated = await prisma.order.update({
          where: { id: existing.id },
          data: paidSync.ok
            ? {
                iikoSyncError: "",
                statusLogs: {
                  create: {
                    status: existing.status,
                    note: "iiko: оплата онлайн дослана вручную",
                  },
                },
              }
            : {
                iikoSyncError: paidSync.error.slice(0, 500),
                statusLogs: {
                  create: {
                    status: existing.status,
                    note: `iiko: досылка оплаты — ${paidSync.error}`.slice(
                      0,
                      255,
                    ),
                  },
                },
              },
          include: orderInclude,
        });
        revalidatePath("/admin");
        if (!paidSync.ok) {
          return { success: false, error: paidSync.error };
        }
        return { success: true, data: toOrderPublic(updated) };
      }
      return { success: true, data: toOrderPublic(existing) };
    }

    const resolved = await resolveOrderLinesForIiko(
      existing.items.map((line) => ({
        productId: line.productId,
        name: line.name,
        price: line.price,
        qty: line.qty,
        modifiersJson: line.modifiersJson,
      })),
    );
    if (!resolved.lines.length) {
      return {
        success: false,
        error:
          "Нет позиций iiko (привяжите состав сетов к productId в админке)",
      };
    }

    const defaultModifiersByProduct =
      await loadIikoDefaultModifiersByProductId();
    const iikoResult = await createIikoDeliveryOrderReliable({
      iikoOrderId:
        existing.iikoOrderId && existing.iikoCreationStatus !== "Error"
          ? existing.iikoOrderId
          : undefined,
      orderNumber: existing.number,
      customerName: existing.customerName,
      customerPhone: existing.customerPhone,
      customerEmail: existing.customerEmail,
      fulfillmentMode: existing.fulfillmentMode,
      comment: existing.comment,
      utensils: existing.utensils,
      totalRub: existing.totalRub,
      deliveryFeeRub: existing.deliveryFeeRub,
      paymentStatus: existing.paymentStatus as
        | "pending"
        | "paid"
        | "failed"
        | "refunded",
      paymentMethod: existing.paymentMethod,
      timeMode: existing.timeMode,
      scheduledAt: existing.scheduledAt,
      deliveryAddress: existing.deliveryAddress,
      deliveryApartment: existing.deliveryApartment,
      deliveryEntrance: existing.deliveryEntrance,
      deliveryFloor: existing.deliveryFloor,
      deliveryIntercom: existing.deliveryIntercom,
      deliveryCourierComment: existing.deliveryCourierComment,
      deliveryLat: existing.deliveryLat,
      deliveryLng: existing.deliveryLng,
        items: resolved.lines.map((line) => {
        const stored = iikoModifiersFromStoredJson(line.modifiersJson);
        const defaults = defaultModifiersByProduct.get(line.productId) || [];
        const fallback: IikoCreateModifier[] = defaults.map((mod) => ({
          productId: mod.productId,
          productGroupId: mod.productGroupId,
          amount: mod.amount,
          name: mod.name,
        }));
        const modifiers = stored.length ? stored : fallback;
        return {
          productId: line.productId,
          name: line.name,
          iikoProductId: line.productId,
          price: line.price,
          qty: line.qty,
          ...(modifiers.length ? { modifiers } : {}),
        };
      }),
    });

    const updated = await prisma.order.update({
      where: { id: existing.id },
      data: iikoResult.ok
        ? {
            iikoOrderId: iikoResult.iikoOrderId,
            iikoCorrelationId: iikoResult.correlationId || null,
            iikoCreationStatus: iikoResult.creationStatus,
            iikoSyncError: "",
            statusLogs: {
              create: {
                status: existing.status,
                note: `Повторно отправлено в iiko (${iikoResult.creationStatus}, попыток: ${iikoResult.attempts}${
                  resolved.expandedSetNames.length
                    ? `; сеты → ${resolved.lines.length} поз.`
                    : ""
                })`.slice(0, 255),
              },
            },
          }
        : {
            iikoOrderId: iikoResult.iikoOrderId || existing.iikoOrderId,
            iikoCorrelationId:
              iikoResult.correlationId || existing.iikoCorrelationId,
            iikoCreationStatus: iikoResult.creationStatus || "Error",
            iikoSyncError: iikoResult.error.slice(0, 500),
            statusLogs: {
              create: {
                status: existing.status,
                note: `iiko retry: ${iikoResult.error} (попыток: ${iikoResult.attempts})`.slice(
                  0,
                  255,
                ),
              },
            },
          },
      include: orderInclude,
    });

    revalidatePath("/admin");
    revalidatePath(`/admin/orders/${existing.id}`);
    return { success: true, data: toOrderPublic(updated) };
  } catch {
    return { success: false, error: "Не удалось отправить заказ в iiko" };
  }
};

export const listOrdersAdminAction = async (): Promise<
  ActionResult<OrderPublic[]>
> => {
  try {
    await requireAuth();
    if (isIikoConfigured()) {
      const syncResults = await syncOpenOrdersFromIiko();
      await notifySyncedStatusChanges(syncResults);
    }
    const rows = await prisma.order.findMany({
      include: orderInclude,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return { success: true, data: rows.map(toOrderPublic) };
  } catch {
    return { success: false, error: "Нет доступа" };
  }
};

export const listMyOrdersAction = async (): Promise<
  ActionResult<OrderPublic[]>
> => {
  try {
    const customer = await getCustomer();
    if (!customer) {
      return { success: false, error: "Войдите в аккаунт" };
    }
    if (isIikoConfigured()) {
      const open = await prisma.order.findMany({
        where: {
          customerId: customer.id,
          iikoOrderId: { not: null },
          status: { notIn: ["Closed", "Cancelled"] },
        },
        select: { id: true },
        take: 30,
      });
      if (open.length) {
        const syncResults = await syncOpenOrdersFromIiko({
          localOrderIds: open.map((row) => row.id),
        });
        await notifySyncedStatusChanges(
          syncResults.filter((row) => row.customerId === customer.id),
        );
      }
    }
    const rows = await prisma.order.findMany({
      where: { customerId: customer.id },
      include: orderInclude,
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return { success: true, data: rows.map(toOrderPublic) };
  } catch {
    return { success: false, error: "Не удалось загрузить заказы" };
  }
};

export const getMyOrderAction = async (
  orderId: string,
): Promise<ActionResult<OrderPublic>> => {
  try {
    const customer = await requireCustomer();
    if (!orderId?.trim()) {
      return { success: false, error: "Заказ не найден" };
    }
    if (isIikoConfigured()) {
      const syncResults = await syncOpenOrdersFromIiko({
        localOrderIds: [orderId],
      });
      await notifySyncedStatusChanges(
        syncResults.filter((row) => row.customerId === customer.id),
      );
    }
    const row = await prisma.order.findFirst({
      where: { id: orderId, customerId: customer.id },
      include: orderInclude,
    });
    if (!row) {
      return { success: false, error: "Заказ не найден" };
    }
    return { success: true, data: toOrderPublic(row) };
  } catch {
    return { success: false, error: "Войдите, чтобы увидеть заказ" };
  }
};

/**
 * Create a new Sber payment link for an unpaid online order (same site order).
 * Updates iiko comment to «ожидает повторной оплаты» when applicable.
 */
export const retrySberPaymentAction = async (
  input: unknown,
): Promise<ActionResult<{ paymentUrl: string; order: OrderPublic }>> => {
  try {
    const customer = await requireCustomer();
    const parsed = retrySberPaymentSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: "Заказ не найден" };
    }
    if (!isSberConfigured()) {
      return {
        success: false,
        error: "Онлайн-оплата временно недоступна. Попробуйте позже.",
      };
    }

    const existing = await prisma.order.findFirst({
      where: { id: parsed.data.orderId, customerId: customer.id },
      include: orderInclude,
    });
    if (!existing) {
      return { success: false, error: "Заказ не найден" };
    }
    if (!canRetryOnlinePayment(existing)) {
      return {
        success: false,
        error:
          existing.paymentStatus === "paid"
            ? "Заказ уже оплачен"
            : "Повторная оплата для этого заказа недоступна",
      };
    }

    // Sber requires a unique orderNumber per register — append retry suffix.
    const sberOrderNumber = `${existing.number}-P${Date.now().toString(36)}`.slice(
      0,
      36,
    );
    const registered = await sberRegisterOrder({
      orderNumber: sberOrderNumber,
      amountRub: existing.totalRub,
      description: `Заказ ${existing.number} - ДЕНИСОВ (повтор)`,
      customerEmail: existing.customerEmail || undefined,
      customerPhone: existing.customerPhone,
    });
    if (!registered.ok) {
      return {
        success: false,
        error: `Не удалось создать оплату: ${registered.error}`,
      };
    }

    const updated = await prisma.order.update({
      where: { id: existing.id },
      data: {
        paymentStatus: "pending",
        sberOrderId: registered.orderId,
        sberFormUrl: registered.formUrl.slice(0, 1000),
        statusLogs: {
          create: {
            status: existing.status,
            note: "Новая ссылка на оплату Sber (повтор)",
          },
        },
      },
      include: orderInclude,
    });

    if (updated.iikoOrderId && isIikoConfigured()) {
      const commentSync = await syncIikoOnlinePaymentComment({
        iikoOrderId: updated.iikoOrderId,
        comment: updated.comment,
        utensils: updated.utensils,
        fulfillmentMode: updated.fulfillmentMode,
        paymentStatus: "pending",
        deliveryCourierComment: updated.deliveryCourierComment,
      });
      if (!commentSync.ok) {
        await prisma.order.update({
          where: { id: updated.id },
          data: { iikoSyncError: commentSync.error.slice(0, 500) },
        });
      } else {
        await prisma.order.update({
          where: { id: updated.id },
          data: {
            iikoSyncError: "",
            statusLogs: {
              create: {
                status: updated.status,
                note: "iiko: комментарий — ожидает онлайн-оплаты",
              },
            },
          },
        });
      }
    }

    const fresh = await prisma.order.findUniqueOrThrow({
      where: { id: updated.id },
      include: orderInclude,
    });

    return {
      success: true,
      data: {
        paymentUrl: registered.formUrl,
        order: toOrderPublic(fresh),
      },
    };
  } catch {
    return {
      success: false,
      error: "Не удалось начать оплату. Войдите и попробуйте снова.",
    };
  }
};

export const countNewOrdersAdminAction = async (): Promise<
  ActionResult<{ count: number }>
> => {
  try {
    await requireAuth();
    const count = await prisma.order.count({
      where: { status: "Unconfirmed" },
    });
    return { success: true, data: { count } };
  } catch {
    return { success: false, error: "Нет доступа" };
  }
};

export const getOrderAdminAction = async (
  orderId: string,
): Promise<ActionResult<OrderPublic>> => {
  try {
    await requireAuth();
    if (!orderId?.trim()) {
      return { success: false, error: "Заказ не найден" };
    }
    if (isIikoConfigured()) {
      const syncResults = await syncOpenOrdersFromIiko({
        localOrderIds: [orderId],
      });
      await notifySyncedStatusChanges(syncResults);
    }
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      include: orderInclude,
    });
    if (!row) {
      return { success: false, error: "Заказ не найден" };
    }
    return { success: true, data: toOrderPublic(row) };
  } catch {
    return { success: false, error: "Нет доступа" };
  }
};

/** Statuses are driven by iiko — manual admin changes are disabled. */
export const updateOrderStatusAction = async (
  input: unknown,
): Promise<ActionResult<OrderPublic>> => {
  void input;
  return {
    success: false,
    error: "Статус меняется только в iiko. Обновите заказ — подтянем оттуда.",
  };
};

/**
 * Full card refund via Sber (refund.do / reverse.do).
 * Site admin only — cancelling in iiko does not return money.
 */
export const refundSberOrderAdminAction = async (
  input: unknown,
): Promise<ActionResult<OrderPublic>> => {
  try {
    await requireAuth();
    const parsed = refundSberOrderSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Некорректные данные",
      };
    }

    if (!isSberConfigured()) {
      return { success: false, error: "Sber эквайринг не настроен (.env)" };
    }

    const existing = await prisma.order.findUnique({
      where: { id: parsed.data.orderId },
      include: orderInclude,
    });
    if (!existing) {
      return { success: false, error: "Заказ не найден" };
    }

    if (existing.paymentMethod !== "sber") {
      return {
        success: false,
        error: "Возврат через API только для онлайн-оплаты Sber",
      };
    }
    if (existing.paymentStatus === "refunded") {
      return { success: true, data: toOrderPublic(existing) };
    }
    if (existing.paymentStatus !== "paid") {
      return {
        success: false,
        error: "Возврат доступен только для оплаченного заказа",
      };
    }
    if (!existing.sberOrderId) {
      return { success: false, error: "Нет ID оплаты Sber у заказа" };
    }

    const gateway = await sberRefundOrReverseOrder({
      sberOrderId: existing.sberOrderId,
      amountRub: existing.totalRub,
    });
    if (!gateway.ok) {
      return { success: false, error: gateway.error };
    }

    const methodLabel =
      gateway.method === "reverse"
        ? "отмена (reverse)"
        : gateway.method === "refund"
          ? "возврат (refund)"
          : "уже возвращено в Sber";
    await markSberOrderRefunded(
      existing.id,
      `Возврат на карту из админки: ${methodLabel}`,
    );

    const updated = await prisma.order.findUnique({
      where: { id: existing.id },
      include: orderInclude,
    });
    if (!updated) {
      return { success: false, error: "Заказ не найден после возврата" };
    }

    revalidatePath("/admin");
    revalidatePath("/profile");
    revalidatePath("/profile/orders");
    return { success: true, data: toOrderPublic(updated) };
  } catch {
    return { success: false, error: "Не удалось выполнить возврат" };
  }
};

/** Removes the order from the site DB only — does not cancel it in iiko. */
export const deleteOrderAdminAction = async (
  input: unknown,
): Promise<ActionResult<{ id: string }>> => {
  try {
    await requireAuth();
    const parsed = deleteOrderSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Некорректные данные",
      };
    }

    const existing = await prisma.order.findUnique({
      where: { id: parsed.data.orderId },
      select: {
        id: true,
        paymentMethod: true,
        paymentStatus: true,
      },
    });
    if (!existing) {
      return { success: false, error: "Заказ не найден" };
    }

    if (
      existing.paymentMethod === "sber" &&
      existing.paymentStatus === "paid"
    ) {
      return {
        success: false,
        error:
          "Сначала верните оплату на карту (кнопка в карточке заказа), затем удаляйте",
      };
    }

    await prisma.order.delete({ where: { id: existing.id } });

    revalidatePath("/admin");
    revalidatePath("/profile");
    revalidatePath("/profile/orders");
    return { success: true, data: { id: existing.id } };
  } catch {
    return { success: false, error: "Не удалось удалить заказ" };
  }
};
