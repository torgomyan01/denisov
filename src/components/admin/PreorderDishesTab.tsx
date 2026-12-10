"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Plus,
  Save,
  Search,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import {
  getSbudetsaMenuCatalogAction,
  removeSbudetsaDishAction,
  saveSbudetsaDishAction,
  type SbudetsaCatalogItem,
} from "@/actions/preorder";
import { btnDark, btnLine, inputClass } from "@/components/admin/styles";

const SECTIONS = ["Салаты", "Закуски", "Горячее и выпечка"] as const;
type SectionName = (typeof SECTIONS)[number];

interface PreorderDishesTabProps {
  onToast: (msg: string, isError?: boolean) => void;
  onCountChange?: (count: number) => void;
}

interface DishDraft {
  iikoProductId: string;
  name: string;
  image: string;
  landingCategory: SectionName;
  guestsLabel: string;
  weight: string;
  price: string;
  landingSortOrder: number;
  showInMenu: boolean;
  isPreorder: boolean;
}

const normalizeSection = (raw: string): SectionName => {
  const s = raw.toLowerCase();
  if (s.includes("салат")) return "Салаты";
  if (s.includes("горяч") || s.includes("выпеч")) return "Горячее и выпечка";
  return "Закуски";
};

export const PreorderDishesTab = ({
  onToast,
  onCountChange,
}: PreorderDishesTabProps) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tagged, setTagged] = useState<SbudetsaCatalogItem[]>([]);
  const [allItems, setAllItems] = useState<SbudetsaCatalogItem[]>([]);
  const [filterSection, setFilterSection] = useState<"all" | SectionName>("all");
  const [listSearch, setListSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<DishDraft | null>(null);
  const [formError, setFormError] = useState("");

  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const onCountRef = useRef(onCountChange);
  onCountRef.current = onCountChange;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSbudetsaMenuCatalogAction();
      if (res.success && res.data) {
        setTagged(res.data.tagged);
        setAllItems(res.data.allItems);
        onCountRef.current?.(res.data.tagged.length);
      } else if (!res.success) {
        onToastRef.current(res.error, true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModalOpen(false);
        setFormError("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  const openAddForSection = (section: SectionName) => {
    setSearch("");
    setFormError("");
    setDraft({
      iikoProductId: "",
      name: "",
      image: "",
      landingCategory: section,
      guestsLabel: "на 4 гостей",
      weight: "",
      price: "",
      landingSortOrder: tagged.length,
      showInMenu: true,
      isPreorder: true,
    });
    setModalOpen(true);
  };

  const openEdit = (item: SbudetsaCatalogItem) => {
    setSearch("");
    setFormError("");
    setDraft({
      iikoProductId: item.id,
      name: item.name,
      image: item.image,
      landingCategory: normalizeSection(item.landingCategory),
      guestsLabel: item.guestsLabel,
      weight: item.weight,
      price: item.price,
      landingSortOrder: item.landingSortOrder,
      showInMenu: item.showInMenu,
      isPreorder: item.isPreorder,
    });
    setModalOpen(true);
  };

  const pickItem = (item: SbudetsaCatalogItem) => {
    setFormError("");
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            iikoProductId: item.id,
            name: item.name,
            image: item.image,
            weight: item.weight || prev.weight,
            price: item.price || prev.price,
            guestsLabel: item.guestsLabel || prev.guestsLabel,
            showInMenu: item.showInMenu,
          }
        : prev,
    );
  };

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allItems.slice(0, 35);
    return allItems
      .filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          it.categoryName.toLowerCase().includes(q),
      )
      .slice(0, 35);
  }, [allItems, search]);

  const visibleSections = useMemo(
    () =>
      filterSection === "all" ? [...SECTIONS] : ([filterSection] as SectionName[]),
    [filterSection],
  );

  const handleSave = async () => {
    setFormError("");
    if (!draft || !draft.iikoProductId) {
      setFormError("Выберите блюдо из списка каталога iiko.");
      return;
    }
    setSaving(true);
    const res = await saveSbudetsaDishAction({
      iikoProductId: draft.iikoProductId,
      landingCategory: draft.landingCategory,
      guestsLabel: draft.guestsLabel,
      weight: draft.weight,
      price: draft.price,
      landingSortOrder: draft.landingSortOrder,
      showInMenu: draft.showInMenu,
      isPreorder: draft.isPreorder,
    });
    setSaving(false);
    if (!res.success) {
      setFormError(res.error);
      onToast(res.error, true);
      return;
    }
    if (res.data) {
      setTagged(res.data);
      onCountRef.current?.(res.data.length);
    }
    setModalOpen(false);
    setDraft(null);
    onToast("Блюдо сохранено на /sbudetsa");
  };

  const handleRemove = async (id: string) => {
    setSaving(true);
    const res = await removeSbudetsaDishAction(id);
    setSaving(false);
    if (!res.success) {
      onToast(res.error, true);
      return;
    }
    if (res.data) {
      setTagged(res.data);
      onCountRef.current?.(res.data.length);
    }
    onToast("Блюдо убрано с /sbudetsa");
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-14 animate-pulse rounded-2xl bg-sand/50" />
        <div className="h-44 animate-pulse rounded-2xl bg-sand/40" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* FILTER & SEARCH BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-white/80 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", ...SECTIONS] as const).map((sec) => {
            const active = filterSection === sec;
            const count =
              sec === "all"
                ? tagged.length
                : tagged.filter((it) => normalizeSection(it.landingCategory) === sec)
                    .length;
            return (
              <button
                key={sec}
                type="button"
                onClick={() => setFilterSection(sec)}
                className={`rounded-full px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.12em] transition ${
                  active
                    ? "bg-ink text-paper"
                    : "bg-paper text-ink/70 hover:bg-sand/70 hover:text-ink"
                }`}
              >
                {sec === "all" ? "Все разделы" : sec}{" "}
                <span className="opacity-65">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink/40" />
            <input
              type="text"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder="Фильтр по названию…"
              className={`${inputClass({ compact: true })} w-48 pl-8`}
            />
          </div>
          <button
            type="button"
            onClick={() =>
              openAddForSection(
                filterSection === "all" ? "Салаты" : filterSection,
              )
            }
            className={btnDark}
          >
            <Plus className="h-4 w-4" />
            Добавить блюдо
          </button>
        </div>
      </div>

      {/* SECTION LISTS */}
      {visibleSections.map((section) => {
        const q = listSearch.trim().toLowerCase();
        const items = tagged.filter(
          (it) =>
            normalizeSection(it.landingCategory) === section &&
            (!q || it.name.toLowerCase().includes(q)),
        );

        return (
          <section
            key={section}
            className="space-y-3.5 rounded-2xl border border-ink/10 bg-white/85 p-5 shadow-[0_8px_24px_rgba(33,30,25,0.03)]"
          >
            <div className="flex items-center justify-between border-b border-ink/8 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-xl bg-clay/12 text-clay">
                  <UtensilsCrossed className="h-4 w-4" />
                </span>
                <h4 className="font-serif text-xl text-ink">
                  {section}{" "}
                  <span className="text-sm text-ink/45">({items.length})</span>
                </h4>
              </div>
              <button
                type="button"
                onClick={() => openAddForSection(section)}
                className={btnLine}
              >
                <Plus className="h-3.5 w-3.5" />
                В «{section}»
              </button>
            </div>

            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-ink/12 bg-paper/50 px-4 py-6 text-center text-xs text-ink/55">
                В этом разделе пока нет блюд. Нажмите «+ В „{section}“», чтобы
                выбрать из каталога iiko.
              </p>
            ) : (
              <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                {items.map((item) => (
                  <article
                    key={item.id}
                    className="flex flex-col justify-between rounded-2xl border border-ink/10 bg-white p-3.5 transition hover:border-clay/35 hover:shadow-sm"
                  >
                    <div className="flex gap-3">
                      {item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.image}
                          alt={item.name}
                          className="h-16 w-20 shrink-0 rounded-xl object-cover"
                        />
                      ) : (
                        <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-xl bg-sand text-[10px] uppercase tracking-wider text-ink/40">
                          нет фото
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-serif text-base text-ink">
                          {item.name}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-ink/65">
                          {item.weight && (
                            <span className="rounded-md bg-paper px-1.5 py-0.5">
                              {item.weight}
                            </span>
                          )}
                          {item.guestsLabel && (
                            <span className="rounded-md bg-paper px-1.5 py-0.5">
                              {item.guestsLabel}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 font-serif text-base text-ink">
                          {item.price ? `${item.price} ₽` : "Цена из iiko"}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-ink/8 pt-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          item.showInMenu
                            ? "bg-olive/12 text-olive"
                            : "bg-clay/12 text-clay-deep"
                        }`}
                      >
                        {item.showInMenu ? "И в /menu" : "Только /sbudetsa"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className={btnLine}
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleRemove(item.id)}
                          className="grid size-8 place-items-center rounded-lg border border-ink/10 text-ink/45 transition hover:border-danger/35 hover:bg-danger/10 hover:text-danger"
                          title="Убрать с /sbudetsa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        );
      })}

      {/* PRO DISH MODAL */}
      {modalOpen && draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs animate-mp-modal"
          onClick={() => {
            setModalOpen(false);
            setFormError("");
          }}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-ink/12 bg-white shadow-2xl animate-cart-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-ink/10 bg-paper/60 px-6 py-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-clay">
                  Блюдо витрины · /sbudetsa
                </p>
                <h4 className="font-serif text-xl text-ink">
                  {draft.name ? draft.name : "Выбор блюда из каталога iiko"}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setFormError("");
                }}
                aria-label="Закрыть"
                className="grid size-9 place-items-center rounded-full border border-ink/10 bg-white text-ink/60 transition hover:border-ink/30 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/6 px-3.5 py-2.5 text-xs text-danger animate-auth-shake">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {!draft.iikoProductId && (
                <div className="space-y-2 rounded-2xl border border-clay/25 bg-paper/45 p-3.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink/40" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Начните вводить название блюда…"
                      className={`${inputClass()} pl-9`}
                      autoFocus
                    />
                  </div>
                  <div className="max-h-52 space-y-1 overflow-y-auto">
                    {filteredCatalog.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => pickItem(item)}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition hover:bg-white hover:shadow-xs"
                      >
                        <span className="truncate font-medium text-ink">
                          {item.name}
                          <span className="ml-2 font-normal text-ink/45">
                            {item.categoryName}
                          </span>
                        </span>
                        <span className="shrink-0 font-medium text-ink/70">
                          {item.price ? `${item.price} ₽` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Раздел на /sbudetsa
                  </span>
                  <select
                    value={draft.landingCategory}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        landingCategory: e.target.value as SectionName,
                      })
                    }
                    className={inputClass()}
                  >
                    {SECTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Подпись гостей
                  </span>
                  <input
                    type="text"
                    value={draft.guestsLabel}
                    onChange={(e) =>
                      setDraft({ ...draft, guestsLabel: e.target.value })
                    }
                    placeholder="на 4 гостей"
                    className={inputClass()}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Вес / количество
                  </span>
                  <input
                    type="text"
                    value={draft.weight}
                    onChange={(e) =>
                      setDraft({ ...draft, weight: e.target.value })
                    }
                    placeholder="500 г / 6 шт"
                    className={inputClass()}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Цена (₽, пусто = из iiko)
                  </span>
                  <input
                    type="text"
                    value={draft.price}
                    onChange={(e) =>
                      setDraft({ ...draft, price: e.target.value })
                    }
                    placeholder="1150"
                    className={inputClass()}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Порядок сортировки
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={draft.landingSortOrder}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        landingSortOrder: Math.max(
                          0,
                          Number(e.target.value) || 0,
                        ),
                      })
                    }
                    className={inputClass()}
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-sm text-ink">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.isPreorder}
                    onChange={(e) =>
                      setDraft({ ...draft, isPreorder: e.target.checked })
                    }
                    className="h-4 w-4 accent-clay"
                  />
                  Предзаказ (отдельная корзина)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.showInMenu}
                    onChange={(e) =>
                      setDraft({ ...draft, showInMenu: e.target.checked })
                    }
                    className="h-4 w-4 accent-clay"
                  />
                  Показывать также в основном /menu
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-ink/10 bg-paper/50 px-6 py-4">
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setFormError("");
                }}
                className={btnLine}
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={saving || !draft.iikoProductId}
                onClick={() => void handleSave()}
                className={btnDark}
              >
                <Save className="h-4 w-4" />
                {saving ? "Сохранение…" : "Сохранить блюдо"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
