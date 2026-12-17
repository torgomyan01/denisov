import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const sets = await p.preorderSet.findMany({ orderBy: { sortOrder: "asc" } });

for (const set of sets) {
  const items = JSON.parse(set.itemsJson || "[]");
  const merged = new Map();
  const missing = [];
  for (const row of items) {
    const id = String(row.productId || "").trim();
    if (!UUID_RE.test(id)) {
      missing.push(`${row.name} (${row.weight})`);
      continue;
    }
    const qty = Math.max(1, Math.round(row.qty || 1));
    merged.set(id, (merged.get(id) || 0) + qty);
  }
  console.log(`\n=== ${set.name} (${set.priceRub}₽) → ${merged.size} iiko lines ===`);
  for (const [id, qty] of merged) {
    console.log(`  ${qty}× ${id}`);
  }
  if (missing.length) console.log("  missing:", missing.join("; "));
}

await p.$disconnect();
