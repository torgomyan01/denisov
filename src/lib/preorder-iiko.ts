import { prisma } from "@/lib/prisma";
import {
  expandPreorderSetToIikoLines,
  parsePreorderSetItems,
  type PreorderSetItemRow,
} from "@/lib/preorder";
import { isIikoProductId } from "@/lib/iiko/create-delivery";

export type OrderLineForIiko = {
  productId: string;
  name: string;
  price: string;
  qty: number;
  modifiersJson?: string;
};

export type ResolvedIikoLine = {
  productId: string;
  name: string;
  price: string;
  qty: number;
  modifiersJson: string;
};

/**
 * Turn site order lines into iiko product lines.
 * Curated PreorderSet cuids expand into their linked iiko composition.
 */
export const resolveOrderLinesForIiko = async (
  orderItems: OrderLineForIiko[],
): Promise<{
  lines: ResolvedIikoLine[];
  expandedSetNames: string[];
  missingBySet: Array<{ setName: string; missing: string[] }>;
}> => {
  const setIds = [
    ...new Set(
      orderItems
        .map((line) => line.productId)
        .filter((id) => id && !isIikoProductId(id)),
    ),
  ];

  const setRows =
    setIds.length > 0
      ? await prisma.preorderSet.findMany({ where: { id: { in: setIds } } })
      : [];
  const setById = new Map(setRows.map((row) => [row.id, row] as const));

  const linkedProductIds = new Set<string>();
  for (const row of setRows) {
    for (const item of parsePreorderSetItems(row.itemsJson)) {
      if (item.productId && isIikoProductId(item.productId)) {
        linkedProductIds.add(item.productId);
      }
    }
  }

  const priceByProductId = new Map<string, string>();
  if (linkedProductIds.size > 0) {
    const overrides = await prisma.iikoMenuOverride.findMany({
      where: { iikoProductId: { in: [...linkedProductIds] } },
      select: {
        iikoProductId: true,
        landingPrice: true,
        price: true,
      },
    });
    for (const ov of overrides) {
      const price = (ov.landingPrice || ov.price || "").trim();
      if (price) priceByProductId.set(ov.iikoProductId, price);
    }
  }

  const merged = new Map<string, ResolvedIikoLine>();
  const expandedSetNames: string[] = [];
  const missingBySet: Array<{ setName: string; missing: string[] }> = [];

  const lineKey = (line: ResolvedIikoLine): string =>
    `${line.productId}::${line.modifiersJson || "[]"}`;

  const addLine = (line: ResolvedIikoLine) => {
    const key = lineKey(line);
    const prev = merged.get(key);
    if (prev) {
      prev.qty += line.qty;
      return;
    }
    merged.set(key, { ...line });
  };

  for (const line of orderItems) {
    const qty = Math.max(1, Math.min(99, Math.round(line.qty) || 1));

    if (isIikoProductId(line.productId)) {
      addLine({
        productId: line.productId,
        name: line.name,
        price: line.price,
        qty,
        modifiersJson: line.modifiersJson || "[]",
      });
      continue;
    }

    const setRow = setById.get(line.productId);
    if (!setRow) {
      missingBySet.push({
        setName: line.name,
        missing: ["сет не найден в базе"],
      });
      continue;
    }

    const items: PreorderSetItemRow[] = parsePreorderSetItems(setRow.itemsJson);
    const { lines, missing } = expandPreorderSetToIikoLines(
      items,
      qty,
      priceByProductId,
    );
    const setLabel = `Сет «${setRow.name}»`;
    expandedSetNames.push(setLabel);
    if (missing.length) {
      missingBySet.push({ setName: setLabel, missing });
    }
    for (const expanded of lines) {
      addLine({
        productId: expanded.productId,
        name: `${expanded.name} · ${setLabel}`.slice(0, 255),
        price: expanded.price || line.price,
        qty: expanded.qty,
        modifiersJson: "[]",
      });
    }
  }

  return {
    lines: [...merged.values()],
    expandedSetNames,
    missingBySet,
  };
};
