import { z } from "zod";
import { persistedCartSchema } from "@/lib/customer-cart-schema";

/** Checkout payment mode: Sber online or pay on receipt. */
export const checkoutPaymentMethodSchema = z.enum(["card", "on_receipt"]);
export type CheckoutPaymentMethod = z.infer<typeof checkoutPaymentMethodSchema>;

export const placeOrderPaymentSchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal("card"),
  }),
  z.object({
    method: z.literal("on_receipt"),
  }),
]);

const optionalDoorField = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v ?? "");

/** Door / courier details — filled at checkout for delivery. */
export const deliveryDetailsSchema = z.object({
  apartment: z
    .string()
    .trim()
    .min(1, "Укажите квартиру или офис")
    .max(10, "Квартира или офис — не больше 10 символов"),
  entrance: optionalDoorField(10),
  floor: optionalDoorField(10),
  intercom: optionalDoorField(10),
  courierComment: optionalDoorField(500),
});

export const preorderCheckoutSchema = z.object({
  slotId: z.string().trim().min(1, "Выберите дату и интервал выдачи").max(64),
  servingMode: z.enum(["cafe_packaging", "own_dishes"]),
  utmSource: z.string().trim().max(120).optional().default(""),
  utmMedium: z.string().trim().max(120).optional().default(""),
  utmCampaign: z.string().trim().max(120).optional().default(""),
});

export const placeOrderSchema = z
  .object({
    cart: persistedCartSchema,
    customerName: z.string().trim().min(1, "Укажите имя").max(255),
    customerPhone: z.string().trim().min(5).max(32),
    payment: placeOrderPaymentSchema,
    deliveryDetails: deliveryDetailsSchema.optional(),
    preorder: preorderCheckoutSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.cart.fulfillmentMode !== "delivery") return;
    if (!data.deliveryDetails) {
      ctx.addIssue({
        code: "custom",
        message: "Укажите детали адреса доставки",
        path: ["deliveryDetails"],
      });
    }
  });

export const updateOrderStatusSchema = z.object({
  orderId: z.string().min(1),
  status: z.enum([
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
  ]),
  note: z.string().trim().max(255).optional(),
});

export const deleteOrderSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
});

export const refundSberOrderSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
});

export const retrySberPaymentSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
});
