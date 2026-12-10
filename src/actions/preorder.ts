"use server";

import { randomBytes } from "crypto";
import { extname } from "path";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth";
import { optimizeImageUpload } from "@/lib/image";
import {
  formatUploadLimitError,
  MAX_UPLOAD_BYTES,
} from "@/lib/upload-limits";
import { saveUploadBytes } from "@/lib/uploads";
import {
  createDefaultPreorderSettings,
  parsePreorderSetItems,
  parsePreorderSlots,
  type PreorderSetData,
  type PreorderSettingsData,
  type PreorderSlotAvailability,
} from "@/lib/preorder";
import { prisma } from "@/lib/prisma";
import type { ActionResult } from "@/types/site";
import { z } from "zod";

const revalidatePreorderPaths = () => {
  revalidatePath("/sbudetsa");
  revalidatePath("/menu");
  revalidatePath("/admin");
};

const slotSchema = z.object({
  id: z.string().trim().min(1).max(64),
  date: z.string().trim().max(32).default(""),
  dateLabel: z.string().trim().min(1).max(64),
  timeFrom: z.string().trim().min(1).max(16),
  timeTo: z.string().trim().min(1).max(16),
  limit: z.number().int().min(0).max(9999).default(0),
  mode: z.enum(["both", "pickup", "delivery"]).default("both"),
});

const preorderSettingsSchema = z.object({
  enabled: z.boolean(),
  acceptUntil: z.string().trim().nullable().optional(),
  dishDropoffUntil: z.string().trim().min(1).max(120),
  pickupDatesLabel: z.string().trim().min(1).max(120),
  slots: z.array(slotSchema).min(1).max(60),
  deliveryFeeRub: z.number().int().min(0).max(100000),
  freeDeliveryFromRub: z.number().int().min(0).max(1000000),
  prepaymentPercent: z.number().int().min(1).max(100),
  paymentTimeoutMinutes: z.number().int().min(5).max(1440),
  cartBannerText: z.string().trim().max(500),
});

const setItemRowSchema = z.object({
  name: z.string().trim().min(1).max(160),
  weight: z.string().trim().max(64).default(""),
});

const preorderSetSchema = z.object({
  id: z.string().trim().optional(),
  name: z.string().trim().min(1, "Укажите название сета").max(255),
  guestsLabel: z.string().trim().max(100).default(""),
  image: z.string().trim().max(500).default(""),
  items: z.array(setItemRowSchema).max(40).default([]),
  priceRub: z.number().int().min(0).max(1000000),
  compareAtRub: z.number().int().min(0).max(1000000).nullable().optional(),
  landings: z.string().trim().max(255).default("sbudetsa"),
  showInMenu: z.boolean().default(false),
  isActive: z.boolean().default(true),
  inStock: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});

const mapSetRow = (row: {
  id: string;
  name: string;
  guestsLabel: string;
  image: string;
  itemsJson: string;
  priceRub: number;
  compareAtRub: number | null;
  landings: string;
  showInMenu: boolean;
  isActive: boolean;
  inStock: boolean;
  sortOrder: number;
}): PreorderSetData => ({
  id: row.id,
  name: row.name,
  guestsLabel: row.guestsLabel,
  image: row.image,
  items: parsePreorderSetItems(row.itemsJson),
  priceRub: row.priceRub,
  compareAtRub: row.compareAtRub,
  landings: row.landings,
  showInMenu: row.showInMenu,
  isActive: row.isActive,
  inStock: row.inStock,
  sortOrder: row.sortOrder,
});

export const getPreorderSettings = async (): Promise<PreorderSettingsData> => {
  try {
    const row = await prisma.preorderSettings.findUnique({
      where: { id: "main" },
    });
    if (!row) return createDefaultPreorderSettings();
    return {
      enabled: row.enabled,
      acceptUntil: row.acceptUntil ? row.acceptUntil.toISOString() : null,
      dishDropoffUntil: row.dishDropoffUntil,
      pickupDatesLabel: row.pickupDatesLabel,
      slots: parsePreorderSlots(row.slotsJson),
      deliveryFeeRub: row.deliveryFeeRub,
      freeDeliveryFromRub: row.freeDeliveryFromRub,
      prepaymentPercent: row.prepaymentPercent,
      paymentTimeoutMinutes: row.paymentTimeoutMinutes,
      cartBannerText: row.cartBannerText,
    };
  } catch {
    return createDefaultPreorderSettings();
  }
};

export const getPreorderSets = async (): Promise<PreorderSetData[]> => {
  try {
    const rows = await prisma.preorderSet.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(mapSetRow);
  } catch {
    return [];
  }
};

export const getPreorderSlotAvailability = async (): Promise<{
  settings: PreorderSettingsData;
  slots: PreorderSlotAvailability[];
}> => {
  const settings = await getPreorderSettings();
  let counts = new Map<string, number>();

  try {
    const grouped = await prisma.order.groupBy({
      by: ["preorderSlotId"],
      where: {
        isPreorder: true,
        preorderSlotId: { not: null },
        status: { not: "Cancelled" },
      },
      _count: { _all: true },
    });
    counts = new Map(
      grouped
        .filter((g): g is typeof g & { preorderSlotId: string } => Boolean(g.preorderSlotId))
        .map((g) => [g.preorderSlotId, g._count._all]),
    );
  } catch {
    counts = new Map();
  }

  const slots: PreorderSlotAvailability[] = settings.slots.map((slot) => {
    const booked = counts.get(slot.id) ?? 0;
    const remaining = slot.limit > 0 ? Math.max(0, slot.limit - booked) : null;
    const available = slot.limit === 0 || booked < slot.limit;
    return { ...slot, booked, remaining, available };
  });

  return { settings, slots };
};

export const getPreorderCheckoutDataAction = async (): Promise<
  ActionResult<{
    settings: PreorderSettingsData;
    slots: PreorderSlotAvailability[];
  }>
> => {
  try {
    const data = await getPreorderSlotAvailability();
    return { success: true, data };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Не удалось загрузить слоты предзаказа",
    };
  }
};

export const savePreorderSettingsAction = async (
  input: unknown,
): Promise<ActionResult<PreorderSettingsData>> => {
  try {
    await requireAuth();
    const parsed = preorderSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Некорректные настройки",
      };
    }

    const d = parsed.data;
    const acceptUntilDate =
      d.acceptUntil && d.acceptUntil.length > 0 ? new Date(d.acceptUntil) : null;
    if (acceptUntilDate && Number.isNaN(acceptUntilDate.getTime())) {
      return { success: false, error: "Некорректная дата окончания предзаказа" };
    }

    await prisma.preorderSettings.upsert({
      where: { id: "main" },
      create: {
        id: "main",
        enabled: d.enabled,
        acceptUntil: acceptUntilDate,
        dishDropoffUntil: d.dishDropoffUntil,
        pickupDatesLabel: d.pickupDatesLabel,
        slotsJson: JSON.stringify(d.slots),
        deliveryFeeRub: d.deliveryFeeRub,
        freeDeliveryFromRub: d.freeDeliveryFromRub,
        prepaymentPercent: d.prepaymentPercent,
        paymentTimeoutMinutes: d.paymentTimeoutMinutes,
        cartBannerText: d.cartBannerText,
      },
      update: {
        enabled: d.enabled,
        acceptUntil: acceptUntilDate,
        dishDropoffUntil: d.dishDropoffUntil,
        pickupDatesLabel: d.pickupDatesLabel,
        slotsJson: JSON.stringify(d.slots),
        deliveryFeeRub: d.deliveryFeeRub,
        freeDeliveryFromRub: d.freeDeliveryFromRub,
        prepaymentPercent: d.prepaymentPercent,
        paymentTimeoutMinutes: d.paymentTimeoutMinutes,
        cartBannerText: d.cartBannerText,
      },
    });

    revalidatePreorderPaths();
    const fresh = await getPreorderSettings();
    return { success: true, data: fresh };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Не удалось сохранить настройки",
    };
  }
};

export const savePreorderSetAction = async (
  input: unknown,
): Promise<ActionResult<PreorderSetData[]>> => {
  try {
    await requireAuth();
    const parsed = preorderSetSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Некорректные данные сета",
      };
    }

    const d = parsed.data;
    const payload = {
      name: d.name,
      guestsLabel: d.guestsLabel,
      image: d.image,
      itemsJson: JSON.stringify(d.items),
      priceRub: d.priceRub,
      compareAtRub: d.compareAtRub ?? null,
      landings: d.landings,
      showInMenu: d.showInMenu,
      isActive: d.isActive,
      inStock: d.inStock,
      sortOrder: d.sortOrder,
    };

    if (d.id) {
      await prisma.preorderSet.update({
        where: { id: d.id },
        data: payload,
      });
    } else {
      await prisma.preorderSet.create({ data: payload });
    }

    revalidatePreorderPaths();
    const sets = await getPreorderSets();
    return { success: true, data: sets };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Не удалось сохранить сет",
    };
  }
};

export const deletePreorderSetAction = async (
  id: string,
): Promise<ActionResult<PreorderSetData[]>> => {
  try {
    await requireAuth();
    const clean = z.string().trim().min(1).safeParse(id);
    if (!clean.success) {
      return { success: false, error: "Некорректный ID сета" };
    }
    await prisma.preorderSet.delete({ where: { id: clean.data } });
    revalidatePreorderPaths();
    const sets = await getPreorderSets();
    return { success: true, data: sets };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Не удалось удалить сет",
    };
  }
};

const SET_IMAGE_EXT = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".heic",
  ".heif",
]);

export const uploadPreorderSetImageAction = async (
  formData: FormData,
): Promise<ActionResult<{ url: string }>> => {
  try {
    await requireAuth();
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { success: false, error: "Выберите изображение" };
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return { success: false, error: formatUploadLimitError() };
    }
    const ext = extname(file.name).toLowerCase() || ".jpg";
    if (!SET_IMAGE_EXT.has(ext)) {
      return {
        success: false,
        error: "Поддерживаются JPG, PNG, WebP, GIF или HEIC",
      };
    }

    const raw = Buffer.from(await file.arrayBuffer());
    const optimized = await optimizeImageUpload(raw, ext, "product");
    const filename = `set-${Date.now()}-${randomBytes(4).toString("hex")}${optimized.ext}`;
    const saved = await saveUploadBytes(filename, optimized.buffer);

    return { success: true, data: { url: saved.publicPath } };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Не удалось загрузить фото",
    };
  }
};
