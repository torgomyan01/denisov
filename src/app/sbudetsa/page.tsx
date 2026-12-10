import type { Metadata } from "next";
import { getPreorderSets, getPreorderSettings } from "@/actions/preorder";
import { SbudetsaClient } from "@/components/sbudetsa/SbudetsaClient";
import { getCustomer } from "@/lib/customer-auth";
import { DEFAULT_SBUDETSA_SETS, hasLandingTag } from "@/lib/preorder";
import { getSite } from "@/lib/site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Всё сбудется — Новогодний стол из кафе «Денисов»",
  description:
    "Новогодний предзаказ из кафе «Денисов» в Санкт-Петербурге. Готовые сеты и любимые праздничные блюда в вашей посуде или в упаковке кафе. Выдача 30 и 31 декабря.",
  openGraph: {
    title: "Всё сбудется — Новогодний стол из кафе «Денисов»",
    description:
      "Ваш стол. Наша забота. Готовые сеты и новогодние блюда к 30 и 31 декабря.",
    locale: "ru_RU",
    type: "website",
  },
};

export default async function SbudetsaPage() {
  const [site, customer, dbSets, settings] = await Promise.all([
    getSite(),
    getCustomer(),
    getPreorderSets(),
    getPreorderSettings(),
  ]);

  const activeDbSets = dbSets.filter(
    (s) => s.isActive && hasLandingTag(s.landings, "sbudetsa"),
  );
  const sets = activeDbSets.length > 0 ? activeDbSets : DEFAULT_SBUDETSA_SETS;

  const taggedMenuItems = site.menu.categories.flatMap((cat) =>
    cat.items.filter((item) => hasLandingTag(item.landings, "sbudetsa")),
  );

  return (
    <SbudetsaClient
      site={site}
      customer={customer}
      sets={sets}
      taggedMenuItems={taggedMenuItems}
      settings={settings}
    />
  );
}
