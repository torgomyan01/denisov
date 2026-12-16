"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Gift, Flame, UtensilsCrossed } from "lucide-react";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SiteLegalLinks } from "@/components/site/SiteLegalLinks";
import { canAddProductQty } from "@/lib/cart-stock";
import {
  addToCart,
  clearCart,
  decrementQty,
  incrementQty,
  openCart,
} from "@/store/cartSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  formatAcceptUntilLabel,
  isPreorderOpen,
  type PreorderSetData,
  type PreorderSettingsData,
} from "@/lib/preorder";
import type { CustomerPublic } from "@/lib/customer-auth";
import type { MenuItem, SiteData } from "@/types/site";

export interface SbudetsaDishCard {
  id: string;
  name: string;
  description: string;
  weight: string;
  guestsLabel: string;
  priceRub: number;
  image: string;
  category: "Салаты" | "Закуски" | "Горячее и выпечка";
  badge: string;
  inStock: boolean;
  stockQty: number | null;
}

const DEFAULT_SBUDETSA_DISHES: SbudetsaDishCard[] = [
  {
    id: "ny-olivie",
    name: "Оливье с яйцом всмятку",
    description: "Докторская колбаса, огурец, горошек, домашний майонез",
    weight: "500 г",
    guestsLabel: "на 4 гостей",
    priceRub: 1150,
    image: "",
    category: "Салаты",
    badge: "САЛАТЫ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-shuba",
    name: "Сельдь под шубой",
    description: "Свёкла, картофель, морковь, тёртый желток, укроп",
    weight: "500 г",
    guestsLabel: "на 4 гостей",
    priceRub: 1050,
    image: "",
    category: "Салаты",
    badge: "САЛАТЫ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-vinegret",
    name: "Винегрет с килькой",
    description: "Квашеная капуста, горошек, килька пряного посола",
    weight: "450 г",
    guestsLabel: "на 4 гостей",
    priceRub: 890,
    image: "",
    category: "Салаты",
    badge: "САЛАТЫ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-forel",
    name: "Форель слабой соли",
    description: "Сливочное масло, каперсы, маринованный лук",
    weight: "200 г",
    guestsLabel: "на 4 гостей",
    priceRub: 1490,
    image: "",
    category: "Закуски",
    badge: "ЗАКУСКИ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-pashtet",
    name: "Паштет из куриной печени",
    description: "Брусничный джем, фундук",
    weight: "250 г",
    guestsLabel: "на 4–6 гостей",
    priceRub: 690,
    image: "",
    category: "Закуски",
    badge: "ЗАКУСКИ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-kholodets",
    name: "Холодец",
    description: "Горчица, хрен, малосольные огурцы",
    weight: "600 г",
    guestsLabel: "на 6 гостей",
    priceRub: 990,
    image: "",
    category: "Закуски",
    badge: "ЗАКУСКИ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-bliny",
    name: "Блины с красной икрой",
    description: "Лососёвая икра, сметана",
    weight: "6 шт · 100 г икры",
    guestsLabel: "на 3 гостей",
    priceRub: 2400,
    image: "",
    category: "Закуски",
    badge: "ЗАКУСКИ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-tsyplyonok",
    name: "Новогодний цыплёнок",
    description: "Целиком, с гречкой, грибами и тимьяном",
    weight: "≈ 1 200 г",
    guestsLabel: "на 4 гостей",
    priceRub: 1900,
    image: "",
    category: "Горячее и выпечка",
    badge: "ГОРЯЧЕЕ",
    inStock: true,
    stockQty: null,
  },
  {
    id: "ny-pirozhki",
    name: "Пирожки слоёные",
    description: "С мясом и с капустой и яйцом",
    weight: "6 шт",
    guestsLabel: "на 6 гостей",
    priceRub: 720,
    image: "",
    category: "Горячее и выпечка",
    badge: "ВЫПЕЧКА",
    inStock: true,
    stockQty: null,
  },
];

const MARQUEE_WORDS = [
  "оливье",
  "сельдь под шубой",
  "холодец",
  "мандарины",
  "свечи",
  "блины с икрой",
  "цыплёнок",
  "пирожки",
];

const CATEGORIES: ReadonlyArray<SbudetsaDishCard["category"]> = [
  "Салаты",
  "Закуски",
  "Горячее и выпечка",
];

interface SbudetsaClientProps {
  site: SiteData;
  customer: CustomerPublic | null;
  sets: PreorderSetData[];
  taggedMenuItems: MenuItem[];
  settings: PreorderSettingsData;
}

const mapMenuItemToDish = (item: MenuItem): SbudetsaDishCard => {
  const catRaw = (item.landingCategory || "").toLowerCase();
  let category: SbudetsaDishCard["category"] = "Закуски";
  let badge = "ЗАКУСКИ";
  if (catRaw.includes("салат")) {
    category = "Салаты";
    badge = "САЛАТЫ";
  } else if (catRaw.includes("горяч") || catRaw.includes("выпеч")) {
    category = "Горячее и выпечка";
    badge = catRaw.includes("выпеч") ? "ВЫПЕЧКА" : "ГОРЯЧЕЕ";
  }
  const displayPrice = item.landingPrice?.trim() || item.price;
  const displayWeight = item.landingWeight?.trim() || item.weight;
  const priceNum = Number(String(displayPrice).replace(/[^\d.]/g, "")) || 0;
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    weight: displayWeight,
    guestsLabel: item.guestsLabel,
    priceRub: Math.round(priceNum),
    image: item.image,
    category,
    badge,
    inStock: item.inStock,
    stockQty: item.stockQty ?? null,
  };
};

const GARLAND_BULBS: ReadonlyArray<{
  x: number;
  y: number;
  r: number;
  delay: string;
  duration: string;
  warm: boolean;
}> = [
  { x: 75, y: 26, r: 1, delay: "0s", duration: "3.6s", warm: true },
  { x: 165, y: 42, r: 1.15, delay: "0.7s", duration: "4.2s", warm: false },
  { x: 260, y: 36, r: 0.95, delay: "1.4s", duration: "3.4s", warm: true },
  { x: 360, y: 18, r: 1.05, delay: "0.3s", duration: "4.5s", warm: false },
  { x: 465, y: 38, r: 1.15, delay: "1.9s", duration: "3.8s", warm: true },
  { x: 570, y: 46, r: 1, delay: "0.9s", duration: "4.1s", warm: false },
  { x: 675, y: 24, r: 1.1, delay: "2.2s", duration: "3.5s", warm: true },
  { x: 780, y: 36, r: 1.15, delay: "0.5s", duration: "4.4s", warm: false },
  { x: 890, y: 44, r: 0.95, delay: "1.6s", duration: "3.7s", warm: true },
  { x: 995, y: 22, r: 1.05, delay: "2.5s", duration: "4.0s", warm: false },
  { x: 1100, y: 40, r: 1.15, delay: "0.8s", duration: "3.6s", warm: true },
  { x: 1210, y: 44, r: 1, delay: "1.8s", duration: "4.3s", warm: false },
  { x: 1320, y: 26, r: 1.1, delay: "0.4s", duration: "3.9s", warm: true },
  { x: 1395, y: 16, r: 0.9, delay: "1.2s", duration: "4.1s", warm: false },
];

const GarlandSvg = () => (
  <div
    className="pointer-events-none relative -mt-1 w-full overflow-x-clip overflow-y-visible select-none bg-gradient-to-b from-[#F2C891]/16 via-[#F2C891]/5 to-transparent"
    aria-hidden="true"
  >
    <div className="mx-auto max-w-[1600px]">
      <svg
        viewBox="0 0 1440 112"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="block h-auto max-h-[108px] w-full overflow-visible"
        preserveAspectRatio="xMidYMin meet"
      >
      <defs>
        <radialGradient id="garlandGlowWarm" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFDF4" stopOpacity="1" />
          <stop offset="28%" stopColor="#F8D89B" stopOpacity="0.85" />
          <stop offset="60%" stopColor="#E0892F" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#E0892F" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="garlandGlowGold" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
          <stop offset="30%" stopColor="#F2C891" stopOpacity="0.8" />
          <stop offset="65%" stopColor="#D69A54" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#D69A54" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Secondary faint back wire for depth */}
      <path
        d="M-10 4 Q 240 46, 480 12 T 960 16 T 1450 8"
        stroke="#211E19"
        strokeOpacity="0.09"
        strokeWidth="1"
        fill="none"
      />

      {/* Main draped wire passing through bulb sockets */}
      <path
        d="M-10 6 Q 180 62, 360 18 Q 520 68, 675 24 Q 835 66, 995 22 Q 1160 66, 1320 26 Q 1385 18, 1450 6"
        stroke="#211E19"
        strokeOpacity="0.22"
        strokeWidth="1.25"
        fill="none"
      />

      {/* Tiny warm sparkle stars between bulbs */}
      {[120, 415, 730, 1050, 1270].map((sx, i) => (
        <g
          key={sx}
          style={{
            transformOrigin: `${sx}px ${22 + (i % 2) * 14}px`,
            animation: `garlandTwinkle ${3.2 + i * 0.4}s ease-in-out ${i * 0.6}s infinite`,
          }}
        >
          <path
            d={`M${sx} ${18 + (i % 2) * 14} l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2 z`}
            fill="#E0892F"
            fillOpacity="0.55"
          />
        </g>
      ))}

      {/* Hanging vintage warm bulbs */}
      {GARLAND_BULBS.map((b) => {
        const glowRadius = 24 * b.r;
        return (
          <g
            key={b.x}
            style={{
              transformOrigin: `${b.x}px ${b.y}px`,
              animation: `garlandSway ${Number.parseFloat(b.duration) + 1.4}s ease-in-out ${b.delay} infinite`,
            }}
          >
            {/* Tiny cord drop + brass socket */}
            <line
              x1={b.x}
              y1={b.y}
              x2={b.x}
              y2={b.y + 6}
              stroke="#211E19"
              strokeOpacity="0.28"
              strokeWidth="1"
            />
            <rect
              x={b.x - 2.2}
              y={b.y + 5}
              width="4.4"
              height="3.4"
              rx="1"
              fill="#6F4A34"
              fillOpacity="0.85"
            />

            {/* Animated warm halo + glass bulb */}
            <g
              style={{
                transformOrigin: `${b.x}px ${b.y + 13}px`,
                animation: `garlandTwinkle ${b.duration} ease-in-out ${b.delay} infinite`,
              }}
            >
              <circle
                cx={b.x}
                cy={b.y + 13}
                r={glowRadius}
                fill={b.warm ? "url(#garlandGlowWarm)" : "url(#garlandGlowGold)"}
              />
              <ellipse
                cx={b.x}
                cy={b.y + 13}
                rx={3.4 * b.r}
                ry={4.6 * b.r}
                fill={b.warm ? "#F8D89B" : "#FFF3D6"}
                stroke="#E0892F"
                strokeOpacity="0.4"
                strokeWidth="0.7"
              />
              <ellipse
                cx={b.x}
                cy={b.y + 12.2}
                rx={1.5 * b.r}
                ry={2.1 * b.r}
                fill="#FFFFFF"
                fillOpacity="0.95"
              />
            </g>
          </g>
        );
      })}
    </svg>
    </div>
  </div>
);

export const SbudetsaClient = ({
  site,
  customer,
  sets,
  taggedMenuItems,
  settings,
}: SbudetsaClientProps) => {
  const dispatch = useAppDispatch();
  const cartItems = useAppSelector((s) => s.cart.items);
  const [mixedCartPending, setMixedCartPending] = useState<{
    id: string;
    name: string;
    priceRub: number;
    image: string;
    categoryName: string;
  } | null>(null);

  const preorderOpen = isPreorderOpen(settings);
  const acceptUntilLabel = formatAcceptUntilLabel(
    settings.acceptUntil,
    settings.dishDropoffUntil || "27 декабря",
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const utmSource = params.get("utm_source") || "";
    const utmMedium = params.get("utm_medium") || "";
    const utmCampaign = params.get("utm_campaign") || "";
    if (utmSource || utmMedium || utmCampaign) {
      try {
        window.sessionStorage.setItem(
          "denisov_utm",
          JSON.stringify({ utmSource, utmMedium, utmCampaign }),
        );
      } catch {
        /* ignore */
      }
    }
  }, []);

  const dishes = useMemo(() => {
    if (taggedMenuItems.length > 0) {
      return [...taggedMenuItems]
        .sort((a, b) => a.landingSortOrder - b.landingSortOrder)
        .map(mapMenuItemToDish);
    }
    return DEFAULT_SBUDETSA_DISHES;
  }, [taggedMenuItems]);

  const qtyById = useMemo(() => {
    const map = new Map<string, { lineKey: string; qty: number }>();
    for (const item of cartItems) {
      map.set(item.id, { lineKey: item.lineKey, qty: item.qty });
    }
    return map;
  }, [cartItems]);

  const hasRegularInCart = useMemo(
    () => cartItems.some((item) => !item.isPreorder),
    [cartItems],
  );

  const commitAddPreorder = (payload: {
    id: string;
    name: string;
    priceRub: number;
    image: string;
    categoryName: string;
    stockQty?: number | null;
  }) => {
    dispatch(
      addToCart({
        id: payload.id,
        lineKey: payload.id,
        name: payload.name,
        price: String(payload.priceRub),
        image: payload.image,
        categoryId: "sbudetsa",
        categoryName: payload.categoryName,
        modifiers: [],
        isPreorder: true,
        stockQty: payload.stockQty ?? null,
      }),
    );
  };

  const handleAddPreorder = (payload: {
    id: string;
    name: string;
    priceRub: number;
    image: string;
    categoryName: string;
    stockQty?: number | null;
  }) => {
    if (!preorderOpen) return;
    if (hasRegularInCart) {
      setMixedCartPending(payload);
      return;
    }
    commitAddPreorder(payload);
  };

  const confirmReplaceCart = () => {
    if (!mixedCartPending) return;
    dispatch(clearCart());
    commitAddPreorder(mixedCartPending);
    setMixedCartPending(null);
    dispatch(openCart());
  };

  const heroImage =
    settings.heroImage || site.hero.featuredImage || "/sbudetsa/hero-table.jpg";

  return (
    <div className="min-h-screen bg-paper text-ink">
      <SiteHeader site={site} customer={customer} />

      <GarlandSvg />

      {/* HERO */}
      <section className="mx-auto max-w-6xl px-5 pt-4 pb-16 md:px-10 md:pt-8 md:pb-24">
        <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
          <div className="space-y-6">
            <p className="text-[11px] uppercase tracking-[0.26em] text-clay">
              КАФЕ · НОВЫЙ ГОД
            </p>
            <h1 className="font-serif text-5xl leading-[1.04] tracking-tight text-ink sm:text-6xl lg:text-[68px]">
              Всё сбудется
            </h1>
            <p className="font-serif text-xl italic leading-snug text-ink/80 sm:text-2xl lg:text-[1.65rem]">
              Новогодний стол из кафе «Денисов».
            </p>
            <p className="font-serif text-2xl leading-snug tracking-tight text-ink sm:text-[1.85rem] lg:text-[2rem]">
              Ваш стол — наша забота
            </p>
            <p className="max-w-lg text-base leading-relaxed text-ink/75 sm:text-lg sm:leading-[1.55]">
              Привезите нам свои любимые салатницы и праздничные блюда, а мы
              наполним их новогодними угощениями. Вам останется только поставить
              всё на стол, зажечь свечи и собрать близких. И пусть всё сбудется.
            </p>

            {!preorderOpen && (
              <div className="rounded-2xl border border-clay/30 bg-sand/70 px-4 py-3 text-sm text-ink">
                Приём новогодних предзаказов завершён. Увидимся в кафе!
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#sbudetsa-menu"
                className="inline-flex items-center justify-center rounded-full bg-ink px-7 py-3 text-[11px] uppercase tracking-[0.22em] text-paper transition hover:bg-ink/85"
              >
                Выбрать блюда
              </a>
              <a
                href="#sbudetsa-sets"
                className="inline-flex items-center justify-center rounded-full border border-ink/25 bg-transparent px-7 py-3 text-[11px] uppercase tracking-[0.22em] text-ink transition hover:border-ink/60"
              >
                Готовые сеты
              </a>
            </div>

            <p className="pt-2 text-sm font-semibold uppercase tracking-[0.14em] text-ink/70 sm:text-[0.95rem] sm:tracking-[0.16em]">
              Предзаказ до {acceptUntilLabel}. Выдача {settings.pickupDatesLabel}
            </p>
          </div>

          <div className="relative overflow-hidden rounded-2xl bg-sand shadow-[0_24px_60px_rgba(33,30,25,0.12)]">
            <img
              src={heroImage}
              alt="Новогодний стол из кафе Денисов"
              className="aspect-[4/5] w-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* MARQUEE */}
      <div className="overflow-hidden border-y border-ink/10 bg-sand/75 py-3.5">
        <div className="flex w-max animate-sbudetsa-marquee items-center gap-6 whitespace-nowrap">
          {[...MARQUEE_WORDS, ...MARQUEE_WORDS, ...MARQUEE_WORDS].map(
            (word, i) => (
              <span
                key={`${word}-${i}`}
                className="inline-flex items-center gap-6 font-serif text-base italic text-ink/75"
              >
                <span>{word}</span>
                <span className="text-[#E0892F]">✦</span>
              </span>
            ),
          )}
        </div>
      </div>

      {/* THREE STEPS */}
      <section className="mx-auto max-w-6xl px-5 py-16 md:px-10 md:py-24">
        <div className="text-center">
          <p className="text-[10px] uppercase tracking-[0.26em] text-clay">
            КАК ЗАКАЗАТЬ
          </p>
          <h2 className="mt-2 font-serif text-3xl text-ink sm:text-4xl">
            Три шага до праздничного стола
          </h2>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            {
              num: "i.",
              title: "Соберите стол",
              text: "Блюда или готовый сет — в корзину, как обычный заказ на сайте.",
            },
            {
              num: "ii.",
              title: "Выберите дату",
              text: `При оформлении укажите день и время: ${settings.pickupDatesLabel}.`,
            },
            {
              num: "iii.",
              title: "Зажгите свечи",
              text: "Заберите заказ в кафе или дождитесь курьера — всё готово к столу.",
            },
          ].map((step) => (
            <div
              key={step.num}
              className="rounded-2xl border border-ink/8 bg-white/85 p-7 shadow-[0_10px_30px_rgba(33,30,25,0.04)]"
            >
              <p className="font-serif text-2xl italic text-clay">{step.num}</p>
              <h3 className="mt-2 font-serif text-xl text-ink">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/65">
                {step.text}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* DARK SETS BLOCK */}
      <section
        id="sbudetsa-sets"
        className="mx-auto max-w-6xl px-4 pb-16 md:px-8 md:pb-24"
      >
        <div className="rounded-3xl bg-[#211E19] px-5 py-10 text-paper sm:px-9 sm:py-14">
          <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
            <div>
              <p className="text-[10px] uppercase tracking-[0.26em] text-[#F2C891]">
                ГОТОВЫЕ СЕТЫ
              </p>
              <h2 className="mt-2 font-serif text-3xl text-paper sm:text-4xl">
                Стол целиком — одним заказом
              </h2>
            </div>
            <p className="font-serif text-sm italic text-paper/60">
              Выгоднее, чем собирать по блюду.
            </p>
          </div>

          <div className="mt-8 flex snap-x snap-mandatory gap-5 overflow-x-auto pb-2 md:grid md:grid-cols-3 md:overflow-visible">
            {sets.map((set) => {
              const inCart = qtyById.get(set.id);
              return (
                <article
                  key={set.id}
                  className="flex min-w-[290px] snap-start flex-col overflow-hidden rounded-2xl border border-paper/10 bg-[#2A2620] md:min-w-0"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-ink/40">
                    <img
                      src={set.image || heroImage}
                      alt={set.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.22em] text-[#F2C891]">
                        {set.guestsLabel}
                      </p>
                      <h3 className="mt-1 font-serif text-2xl text-paper">
                        {set.name}
                      </h3>
                      <ul className="mt-3 space-y-1 text-xs text-paper/70">
                        {set.items.map((row, idx) => (
                          <li key={idx}>
                            {row.name}
                            {row.weight ? ` · ${row.weight}` : ""}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-paper/10 pt-4">
                      <div>
                        <span className="font-serif text-xl text-paper">
                          {set.priceRub.toLocaleString("ru-RU")} ₽
                        </span>
                        {set.compareAtRub && set.compareAtRub > set.priceRub && (
                          <span className="ml-2 text-xs text-paper/40 line-through">
                            {set.compareAtRub.toLocaleString("ru-RU")} ₽
                          </span>
                        )}
                      </div>

                      {!set.inStock ? (
                        <span className="text-[11px] uppercase tracking-wider text-paper/45">
                          Разобрали
                        </span>
                      ) : inCart ? (
                        <div className="inline-flex items-center gap-3 rounded-full bg-[#F2C891] px-3 py-1.5 text-ink">
                          <button
                            type="button"
                            onClick={() => dispatch(decrementQty(inCart.lineKey))}
                            aria-label="Уменьшить"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="text-xs font-medium">
                            {inCart.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => dispatch(incrementQty(inCart.lineKey))}
                            aria-label="Увеличить"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!preorderOpen}
                          onClick={() =>
                            handleAddPreorder({
                              id: set.id,
                              name: `Сет «${set.name}»`,
                              priceRub: set.priceRub,
                              image: set.image || heroImage,
                              categoryName: "Готовые сеты",
                            })
                          }
                          className="rounded-full border border-[#F2C891]/60 px-4 py-1.5 text-[10px] uppercase tracking-[0.2em] text-[#F2C891] transition hover:bg-[#F2C891] hover:text-ink disabled:opacity-40"
                        >
                          В корзину
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* MENU SECTION */}
      <section
        id="sbudetsa-menu"
        className="mx-auto max-w-6xl px-5 pb-20 md:px-10 md:pb-28"
      >
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="text-[10px] uppercase tracking-[0.26em] text-clay">
              НОВОГОДНЕЕ МЕНЮ
            </p>
            <h2 className="mt-2 font-serif text-3xl text-ink sm:text-4xl">
              Соберите свой стол
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((cat) => (
              <a
                key={cat}
                href={`#cat-${cat}`}
                className="rounded-full border border-ink/15 bg-white/70 px-4 py-1.5 text-[10px] uppercase tracking-[0.2em] text-ink/75 transition hover:border-ink/40 hover:text-ink"
              >
                {cat}
              </a>
            ))}
          </div>
        </div>

        <div className="mt-10 space-y-12">
          {CATEGORIES.map((category) => {
            const catDishes = dishes.filter((d) => d.category === category);
            if (catDishes.length === 0) return null;
            return (
              <div key={category} id={`cat-${category}`} className="scroll-mt-24">
                <h3 className="mb-5 font-serif text-2xl italic text-ink/85">
                  {category}
                </h3>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {catDishes.map((dish) => {
                    const inCart = qtyById.get(dish.id);
                    return (
                      <article
                        key={dish.id}
                        className="flex flex-col overflow-hidden rounded-2xl border border-ink/8 bg-white shadow-[0_8px_24px_rgba(33,30,25,0.04)]"
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-sand">
                          <img
                            src={dish.image || heroImage}
                            alt={dish.name}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute bottom-2.5 left-2.5 rounded-full bg-paper/90 px-2.5 py-0.5 text-[9px] uppercase tracking-[0.18em] text-ink/80 backdrop-blur-sm">
                            {dish.badge}
                          </span>
                        </div>

                        <div className="flex flex-1 flex-col justify-between p-4">
                          <div>
                            <h4 className="font-serif text-lg leading-snug text-ink">
                              {dish.name}
                            </h4>
                            {dish.description && (
                              <p className="mt-1 text-xs leading-relaxed text-ink/60">
                                {dish.description}
                              </p>
                            )}
                            {(dish.weight || dish.guestsLabel) && (
                              <p className="mt-2.5 text-[11px] text-ink/70">
                                <strong className="font-semibold">
                                  {dish.weight}
                                </strong>
                                {dish.guestsLabel ? ` (${dish.guestsLabel})` : ""}
                              </p>
                            )}
                          </div>

                          <div className="mt-4 flex items-center justify-between pt-2">
                            <span className="font-serif text-lg text-ink">
                              {dish.priceRub.toLocaleString("ru-RU")} ₽
                            </span>

                            {!dish.inStock || dish.stockQty === 0 ? (
                              <span className="text-[10px] uppercase tracking-wider text-ink/40">
                                Закончилось
                              </span>
                            ) : inCart ? (
                              <div className="inline-flex items-center gap-3 rounded-full bg-ink px-3 py-1.5 text-paper">
                                <button
                                  type="button"
                                  onClick={() =>
                                    dispatch(decrementQty(inCart.lineKey))
                                  }
                                  aria-label="Уменьшить"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="text-xs font-medium">
                                  {inCart.qty}
                                </span>
                                <button
                                  type="button"
                                  disabled={
                                    !canAddProductQty(
                                      cartItems,
                                      dish.id,
                                      dish.stockQty,
                                    )
                                  }
                                  onClick={() =>
                                    dispatch(
                                      incrementQty({
                                        id: inCart.lineKey,
                                        stockQty: dish.stockQty,
                                      }),
                                    )
                                  }
                                  aria-label="Увеличить"
                                  className="disabled:opacity-40"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={
                                  !preorderOpen ||
                                  !canAddProductQty(
                                    cartItems,
                                    dish.id,
                                    dish.stockQty,
                                  )
                                }
                                onClick={() =>
                                  handleAddPreorder({
                                    id: dish.id,
                                    name: dish.name,
                                    priceRub: dish.priceRub,
                                    image: dish.image || heroImage,
                                    categoryName: dish.category,
                                    stockQty: dish.stockQty,
                                  })
                                }
                                className="rounded-full border border-ink/20 px-4 py-1.5 text-[10px] uppercase tracking-[0.18em] text-ink transition hover:border-ink hover:bg-ink hover:text-paper disabled:opacity-40"
                              >
                                В корзину
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}

                  {category === "Салаты" && (
                    <a
                      href="#sbudetsa-sets"
                      className="group relative flex min-h-[260px] flex-col justify-end overflow-hidden rounded-2xl bg-[#211E19] p-6 text-paper"
                    >
                      <img
                        src={heroImage}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover opacity-45 transition duration-500 group-hover:scale-105"
                      />
                      <div className="relative z-10">
                        <p className="text-[10px] uppercase tracking-[0.22em] text-[#F2C891]">
                          ГОТОВЫЕ СЕТЫ
                        </p>
                        <p className="mt-2 font-serif text-2xl leading-snug text-paper">
                          Салаты, закуски и горячее — в одном сете
                        </p>
                      </div>
                    </a>
                  )}

                  {category === "Горячее и выпечка" && (
                    <a
                      href="#own-dishes"
                      className="group relative flex min-h-[260px] flex-col justify-end overflow-hidden rounded-2xl bg-[#211E19] p-6 text-paper sm:col-span-2"
                    >
                      <img
                        src={heroImage}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover opacity-40 transition duration-500 group-hover:scale-105"
                      />
                      <div className="relative z-10 max-w-md">
                        <p className="font-serif text-2xl italic leading-snug text-paper sm:text-3xl">
                          Привезите свою салатницу — выложим всё в неё
                        </p>
                        <span className="mt-3 inline-block text-[10px] uppercase tracking-[0.22em] text-[#F2C891]">
                          КАК ЭТО РАБОТАЕТ →
                        </span>
                      </div>
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* OWN DISHES / CARE SECTION */}
      <section
        id="own-dishes"
        className="mx-auto max-w-6xl scroll-mt-24 px-5 pb-20 md:px-10 md:pb-28"
      >
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
          <div className="overflow-hidden rounded-2xl bg-sand shadow-[0_20px_50px_rgba(33,30,25,0.08)]">
            <img
              src={heroImage}
              alt="Подача в вашей любимой посуде"
              className="aspect-[4/4.5] w-full object-cover"
            />
          </div>

          <div className="space-y-6">
            <div>
              <p className="text-[10px] uppercase tracking-[0.26em] text-clay">
                ВАШ СТОЛ. НАША ЗАБОТА
              </p>
              <h2 className="mt-2 font-serif text-3xl text-ink sm:text-4xl">
                Всё приготовили за вас
              </h2>
              <p className="mt-3 font-serif text-lg italic text-ink/75">
                Пусть последние часы уходящего года будут посвящены близким, а
                не хлопотам на кухне.
              </p>
            </div>

            <div className="divide-y divide-ink/10 border-y border-ink/10">
              <div className="flex gap-4 py-5">
                <UtensilsCrossed className="mt-0.5 h-5 w-5 shrink-0 text-clay" />
                <div>
                  <h3 className="font-serif text-lg text-ink">
                    В вашей любимой посуде
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink/65">
                    Привезите нам свои салатницы, блюда и праздничный фарфор до{" "}
                    {settings.dishDropoffUntil}. Мы приготовим и выложим всё
                    прямо в вашу посуду — останется только поставить на стол.
                  </p>
                </div>
              </div>

              <div className="flex gap-4 py-5">
                <Gift className="mt-0.5 h-5 w-5 shrink-0 text-clay" />
                <div>
                  <h3 className="font-serif text-lg text-ink">
                    Бережно упакуем
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink/65">
                    Если вам удобнее забрать заказ в нашей упаковке, мы
                    аккуратно упакуем каждое блюдо отдельно и приложим
                    рекомендации по хранению.
                  </p>
                </div>
              </div>

              <div className="flex gap-4 py-5">
                <Flame className="mt-0.5 h-5 w-5 shrink-0 text-clay" />
                <div>
                  <h3 className="font-serif text-lg text-ink">
                    Всё готово к празднику
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink/65">
                    Салаты и закуски готовы к подаче, а горячее останется только
                    разогреть. Простую инструкцию приложим к заказу.
                  </p>
                </div>
              </div>
            </div>

            <p className="font-serif text-lg italic text-ink/80">
              Зажигайте свечи, собирайте близких за столом — и пусть всё
              сбудется.
            </p>
          </div>
        </div>
      </section>

      {/* PICKUP & DELIVERY SECTION */}
      <section className="mx-auto max-w-6xl px-5 pb-20 md:px-10 md:pb-28">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
          <div>
            <p className="text-[10px] uppercase tracking-[0.26em] text-clay">
              САМОВЫВОЗ И ДОСТАВКА
            </p>
            <h2 className="mt-2 font-serif text-3xl text-ink sm:text-4xl">
              Ждём вас {settings.pickupDatesLabel}
            </h2>

            <dl className="mt-8 divide-y divide-ink/10 border-y border-ink/10 text-sm">
              <div className="grid grid-cols-[110px_1fr] gap-4 py-4">
                <dt className="text-[10px] uppercase tracking-[0.22em] text-ink/50">
                  Адрес
                </dt>
                <dd className="text-ink">
                  {site.contacts.address || "Санкт-Петербург, Московский пр., 71/3"}
                </dd>
              </div>
              <div className="grid grid-cols-[110px_1fr] gap-4 py-4">
                <dt className="text-[10px] uppercase tracking-[0.22em] text-ink/50">
                  Посуда
                </dt>
                <dd className="text-ink">
                  Принимаем до {settings.dishDropoffUntil}, подпишите её —
                  вернём с угощениями
                </dd>
              </div>
              <div className="grid grid-cols-[110px_1fr] gap-4 py-4">
                <dt className="text-[10px] uppercase tracking-[0.22em] text-ink/50">
                  Кафе
                </dt>
                <dd className="text-ink">
                  {site.contacts.hours || "ежедневно, 8:00–22:00"}
                </dd>
              </div>
              <div className="grid grid-cols-[110px_1fr] gap-4 py-4">
                <dt className="text-[10px] uppercase tracking-[0.22em] text-ink/50">
                  Телефон
                </dt>
                <dd className="text-ink">
                  <a
                    href={`tel:${(site.contacts.phone || "+79819439888").replace(/[^\d+]/g, "")}`}
                    className="hover:text-clay"
                  >
                    {site.contacts.phone || "+7 981 943-98-88"}
                  </a>
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-3xl bg-[#3D5A73]/15 p-5 sm:p-7">
            <div className="overflow-hidden rounded-2xl bg-sand shadow-md">
              <img
                src={site.contacts.image || heroImage}
                alt="Интерьер кафе Денисов"
                className="aspect-[4/3.6] w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-ink/10 bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-[11px] uppercase tracking-[0.2em] text-ink/55 md:px-10">
          <div className="flex flex-wrap items-center gap-6">
            {site.hero.telegramUrl && (
              <a
                href={site.hero.telegramUrl}
                target="_blank"
                rel="noreferrer"
                className="hover:text-ink"
              >
                Telegram
              </a>
            )}
            <a href="/menu" className="hover:text-ink">
              Меню
            </a>
            <SiteLegalLinks />
          </div>
          <span>
            {site.footer.copyright || "© 2026 · МОСКОВСКИЙ ПР., 71/3"}
          </span>
        </div>
      </footer>

      {/* MIXED CART CONFIRMATION MODAL */}
      {mixedCartPending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-paper p-6 shadow-xl">
            <h3 className="font-serif text-2xl text-ink">
              Очистить текущую корзину?
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-ink/70">
              Новогодний предзаказ оформляется отдельно от обычной доставки.
              Очистить корзину и добавить «{mixedCartPending.name}»?
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setMixedCartPending(null)}
                className="rounded-full border border-ink/20 px-5 py-2 text-xs uppercase tracking-wider text-ink"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={confirmReplaceCart}
                className="rounded-full bg-ink px-5 py-2 text-xs uppercase tracking-wider text-paper"
              >
                Очистить и добавить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
