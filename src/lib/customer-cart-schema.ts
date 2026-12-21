import { z } from "zod";

export const MIN_CART_UTENSILS = 1;
export const MAX_CART_UTENSILS = 20;

/** Cutlery count sent with the order. iiko rejects a guest count below 1. */
export const clampCartUtensils = (value: number): number => {
  const rounded = Math.round(value);
  if (!Number.isFinite(rounded)) return MIN_CART_UTENSILS;
  return Math.max(MIN_CART_UTENSILS, Math.min(MAX_CART_UTENSILS, rounded));
};

const cartModifierSchema = z.object({
  groupId: z.string().min(1).max(64),
  groupName: z.string().max(255).default(""),
  productId: z.string().min(1).max(64),
  name: z.string().max(255).default(""),
  amount: z.number().int().min(1).max(99).default(1),
  price: z.number().finite().nonnegative().optional(),
});

const cartLineSchema = z
  .object({
    id: z.string().min(1).max(64),
    lineKey: z.string().max(255).optional(),
    name: z.string().min(1).max(255),
    price: z.string().max(64).default(""),
    image: z.string().max(500).default(""),
    categoryId: z.string().max(64).default(""),
    categoryName: z.string().max(255).default(""),
    qty: z.number().int().min(1).max(99),
    modifiers: z.array(cartModifierSchema).max(20).default([]),
    isPreorder: z.boolean().optional(),
    stockQty: z.number().int().nonnegative().nullable().optional(),
  })
  .transform((line) => {
    const modifiers = line.modifiers ?? [];
    const lineKey =
      (line.lineKey || "").trim() ||
      (modifiers.length
        ? `${line.id}__${modifiers
            .map((m) => `${m.groupId}:${m.productId}:${m.amount}`)
            .sort()
            .join("|")}`
        : line.id);
    return { ...line, modifiers, lineKey: lineKey.slice(0, 255) };
  });

export const persistedCartSchema = z.object({
  items: z.array(cartLineSchema).max(100),
  utensils: z
    .number()
    .int()
    .min(0)
    .max(MAX_CART_UTENSILS)
    .transform((value) => clampCartUtensils(value)),
  comment: z.string().max(500),
  fulfillmentMode: z.enum(["pickup", "delivery"]),
  pickupPointId: z.string().max(64).nullable(),
  deliveryAddress: z.string().max(240),
  deliveryLat: z.number().finite().nullable(),
  deliveryLng: z.number().finite().nullable(),
  timeMode: z.enum(["asap", "scheduled"]),
  scheduledAt: z.string().max(64).nullable(),
  servingMode: z.enum(["cafe_packaging", "own_dishes"]).default("cafe_packaging"),
});

export type PersistedCartInput = z.infer<typeof persistedCartSchema>;
