/** Hard ceiling when iiko does not report a limited balance. */
export const CART_QTY_HARD_CAP = 99;

/** Effective max units for a product (`null` / missing = unlimited up to hard cap). */
export const effectiveStockMax = (
  stockQty: number | null | undefined,
): number => {
  if (stockQty == null || !Number.isFinite(stockQty)) return CART_QTY_HARD_CAP;
  return Math.max(0, Math.min(CART_QTY_HARD_CAP, Math.floor(stockQty)));
};

/** Sum of cart qty for one menu / iiko product id (all modifier lines). */
export const cartProductQty = (
  items: ReadonlyArray<{ id: string; qty: number }>,
  productId: string,
): number => {
  const id = productId.trim();
  if (!id) return 0;
  return items.reduce((sum, line) => (line.id === id ? sum + line.qty : sum), 0);
};

/** How many more units of this product can be added. */
export const remainingStockRoom = (
  items: ReadonlyArray<{ id: string; qty: number }>,
  productId: string,
  stockQty: number | null | undefined,
): number => {
  const max = effectiveStockMax(stockQty);
  return Math.max(0, max - cartProductQty(items, productId));
};

export const canAddProductQty = (
  items: ReadonlyArray<{ id: string; qty: number }>,
  productId: string,
  stockQty: number | null | undefined,
  addBy = 1,
): boolean => remainingStockRoom(items, productId, stockQty) >= Math.max(1, addBy);

/** Build productId → stockQty from site menu categories. */
export const stockQtyByProductId = (
  categories: ReadonlyArray<{
    items: ReadonlyArray<{ id: string; stockQty?: number | null }>;
  }>,
): Map<string, number | null> => {
  const map = new Map<string, number | null>();
  for (const cat of categories) {
    for (const item of cat.items) {
      const id = item.id?.trim();
      if (!id) continue;
      map.set(id, item.stockQty ?? null);
    }
  }
  return map;
};
