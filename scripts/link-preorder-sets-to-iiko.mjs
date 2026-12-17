/**
 * Backfill PreorderSet itemsJson with iiko productId + qty
 * by matching composition names to /sbudetsa dishes.
 */
import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();

const ALIASES = [
  // Specific first (pies / bliny), then generic dishes.
  { re: /щек/i, id: "57fc0bc1-5e6c-4f7a-bbaa-f89015a6e3c5" },
  { re: /пирож.*рыб|рыб.*пирож|форел.*суд|суд.*форел/i, id: "b9124601-5172-41df-af63-82fc4581067a" },
  { re: /лук.*яйц|яйц.*лук/i, id: "fb89fa58-16bd-438d-b9f4-8203abe15597" },
  { re: /капуст/i, id: "89c7d875-190f-4a5c-8797-3b68c56c31e5" },
  { re: /блин/i, id: "5afab9f2-51eb-4098-be87-2f96550e08ed" },
  { re: /малосольн|огурц/i, id: "e2e48c31-b191-44d1-84ba-cd56bae8d18a" },
  { re: /черри|маринованн/i, id: "d8ae6f96-1278-4d75-a722-068c92432157" },
  { re: /форель/i, id: "b4a17a0a-93a8-4fd7-902a-03b8be3675f0" },
  { re: /паштет/i, id: "c06f97a9-1ca6-4ed4-8be6-2ff3716a5278" },
  { re: /холодец/i, id: "58c386a6-ab53-4602-b1a7-c98a24e06126" },
  { re: /оливье/i, id: "da6857a9-db4e-4965-90fa-80e0744f43af" },
  { re: /винегрет/i, id: "b1d5ac11-f1f0-4e82-b7dd-adf1f29d8eb2" },
  { re: /сельдь|шуб/i, id: "53b2a3d9-dd6b-4e62-b570-f4525e88dc53" },
  { re: /цыпл/i, id: "282e95f7-78e4-4c3c-9d9c-3e90856256a2" },
  // «Красная икра форели» jar — not in external menu; leave unmapped.
];

const parseAmount = (raw) => {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(",", ".");
  const piece = s.match(/(\d+(?:\.\d+)?)\s*(шт|пор\.?|порц)/i);
  if (piece) return { kind: "pieces", value: Number(piece[1]) };
  const grams = s.match(/(\d+(?:\.\d+)?)\s*(?:г|гр\.?|g)(?!\p{L})/iu);
  if (grams) return { kind: "grams", value: Number(grams[1]) };
  return { kind: "unknown", value: 0 };
};

const overrides = await p.iikoMenuOverride.findMany({
  where: { landings: { contains: "sbudetsa" } },
});
const portionById = new Map(
  overrides.map((o) => [o.iikoProductId, parseAmount(o.landingWeight)]),
);

const cache = await p.iikoMenuCache.findUnique({ where: { id: "main" } });
const nameById = new Map();
if (cache) {
  const payload = JSON.parse(cache.payloadJson);
  for (const cat of payload.categories || []) {
    for (const item of cat.items || []) {
      if (item.productId) nameById.set(item.productId, item.name);
    }
  }
}
for (const o of overrides) {
  if (o.name?.trim()) nameById.set(o.iikoProductId, o.name.trim());
}

const matchProduct = (name) => {
  const n = String(name || "").trim();
  // Prefer more specific aliases first (pie fillings before generic).
  for (const a of ALIASES) {
    if (a.re.test(n)) return a.id;
  }
  return null;
};

const computeQty = (setWeight, productId) => {
  const setAmt = parseAmount(setWeight);
  if (setAmt.kind === "pieces" && setAmt.value > 0) {
    return Math.max(1, Math.min(99, Math.round(setAmt.value)));
  }
  const portion = portionById.get(productId);
  if (
    setAmt.kind === "grams" &&
    portion?.kind === "grams" &&
    portion.value > 0
  ) {
    return Math.max(1, Math.min(99, Math.round(setAmt.value / portion.value)));
  }
  return 1;
};

const sets = await p.preorderSet.findMany({ orderBy: { sortOrder: "asc" } });

for (const set of sets) {
  let items;
  try {
    items = JSON.parse(set.itemsJson || "[]");
  } catch {
    items = [];
  }
  if (!Array.isArray(items)) items = [];

  const next = items.map((row) => {
    const name = String(row.name || "").trim();
    const weight = String(row.weight || "").trim();
    const existingId = String(row.productId || "").trim();
    const productId = existingId || matchProduct(name);
    if (!productId) {
      console.log(`  UNMAPPED [${set.name}] ${name} (${weight})`);
      return { name, weight };
    }
    const qty = computeQty(weight, productId);
    console.log(
      `  OK [${set.name}] ${name} → ${nameById.get(productId) || productId} ×${qty}`,
    );
    return { name, weight, productId, qty };
  });

  await p.preorderSet.update({
    where: { id: set.id },
    data: { itemsJson: JSON.stringify(next) },
  });
  const linked = next.filter((r) => r.productId).length;
  console.log(`SET ${set.name}: ${linked}/${next.length} linked\n`);
}

await p.$disconnect();
