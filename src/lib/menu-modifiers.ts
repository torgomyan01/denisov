import type { MenuItem, MenuModifierGroup } from "@/types/site";
import type { CartModifier } from "@/store/cartSlice";

const parseMenuPriceNumber = (price: string): number => {
  const match = String(price ?? "")
    .replace(",", ".")
    .match(/[\d.]+/);
  if (!match) return 0;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : 0;
};

/** Groups the guest can see: required choices and optional extras. */
export const selectableModifierGroups = (
  item: MenuItem,
): MenuModifierGroup[] =>
  (item.modifierGroups || []).filter((group) => group.options.length > 0);

/** True when the guest should open the modifier sheet before the item goes to cart. */
export const menuItemNeedsModifierChoice = (item: MenuItem): boolean =>
  selectableModifierGroups(item).length > 0;

export const requiredModifierGroups = (
  item: MenuItem,
): MenuModifierGroup[] =>
  selectableModifierGroups(item).filter((group) => group.minQuantity >= 1);

export const modifiersExtraRub = (modifiers: CartModifier[]): number =>
  modifiers.reduce(
    (sum, mod) => sum + Math.max(0, mod.price || 0) * Math.max(1, mod.amount || 1),
    0,
  );

/** Cart line unit price: dish base plus selected modifier prices. */
export const cartUnitPriceWithModifiers = (
  basePrice: string,
  modifiers: CartModifier[],
): string => {
  const total = parseMenuPriceNumber(basePrice) + modifiersExtraRub(modifiers);
  return Number.isInteger(total) ? String(total) : String(total);
};

/** Lowest payable price when required modifiers carry the dish price. */
export const menuItemDisplayPrice = (item: MenuItem): string => {
  const base = parseMenuPriceNumber(item.price);
  let extra = 0;
  for (const group of requiredModifierGroups(item)) {
    const prices = group.options
      .map((option) => Math.max(0, option.price || 0))
      .sort((a, b) => a - b);
    const take = Math.max(1, group.minQuantity);
    for (let i = 0; i < take; i += 1) {
      extra += prices[i] ?? prices[0] ?? 0;
    }
  }
  if (extra <= 0) return item.price;
  const total = base + extra;
  return Number.isInteger(total) ? String(total) : String(total);
};

export const buildCartLineKey = (
  productId: string,
  modifiers: CartModifier[],
): string => {
  if (!modifiers.length) return productId;
  const sig = [...modifiers]
    .map((m) => `${m.groupId}:${m.productId}:${m.amount}`)
    .sort()
    .join("|");
  return `${productId}__${sig}`.slice(0, 240);
};

export const modifiersLabel = (modifiers: CartModifier[]): string => {
  if (!modifiers.length) return "";
  return modifiers
    .map((m) => m.name.replace(/^[-–—\s]+/, "").trim() || m.name)
    .filter(Boolean)
    .join(", ");
};

export const areModifierSelectionsComplete = (
  groups: MenuModifierGroup[],
  selectedByGroup: Record<string, string[]>,
): boolean => {
  for (const group of groups) {
    if (group.minQuantity < 1) continue;
    const picked = selectedByGroup[group.id] || [];
    if (picked.length < group.minQuantity) return false;
    if (group.maxQuantity > 0 && picked.length > group.maxQuantity) return false;
  }
  return true;
};

/** Server-side check: required groups, allowed options, and group min/max. */
export const cartModifiersIssue = (
  itemName: string,
  groups: MenuModifierGroup[],
  modifiers: Array<{ groupId: string; productId: string; amount: number }>,
): string | null => {
  const selectable = groups.filter((group) => group.options.length > 0);
  const amounts = new Map<string, number>();

  for (const mod of modifiers) {
    const group = selectable.find((row) => row.id === mod.groupId);
    const option = group?.options.find((row) => row.productId === mod.productId);
    if (!group || !option) {
      return `«${itemName}»: модификатор больше недоступен. Обновите корзину.`;
    }
    const amount = Math.max(1, Math.round(mod.amount) || 1);
    amounts.set(group.id, (amounts.get(group.id) || 0) + amount);
  }

  for (const group of selectable) {
    const qty = amounts.get(group.id) || 0;
    if (qty < group.minQuantity) {
      return `«${itemName}»: выберите «${group.name}».`;
    }
    if (group.maxQuantity > 0 && qty > group.maxQuantity) {
      return `«${itemName}»: слишком много опций в «${group.name}».`;
    }
  }

  return null;
};

export const cartModifiersFromSelection = (
  groups: MenuModifierGroup[],
  selectedByGroup: Record<string, string[]>,
): CartModifier[] => {
  const result: CartModifier[] = [];
  for (const group of groups) {
    const picked = selectedByGroup[group.id] || [];
    for (const productId of picked) {
      const option = group.options.find((o) => o.productId === productId);
      if (!option) continue;
      result.push({
        groupId: group.id,
        groupName: group.name,
        productId: option.productId,
        name: option.name,
        amount: 1,
        price: option.price,
      });
    }
  }
  return result;
};
