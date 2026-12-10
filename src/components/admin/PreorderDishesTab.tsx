"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, Trash2, UtensilsCrossed, X } from "lucide-react";
import {
  getSbudetsaMenuCatalogAction,
  removeSbudetsaDishAction,
  saveSbudetsaDishAction,
  type SbudetsaCatalogItem,
} from "@/actions/preorder";
import {
  btnDangerText,
  btnDark,
  btnLine,
  inputClass,
} from "@/components/admin/styles";

const SECTIONS = ["Салаты", "Закуски", "Горячее и выпечка"] as const;
type SectionName = (typeof SECTIONS)[number];

interface PreorderDishesTabProps {
  onToast: (msg: string, isError?: boolean) => void;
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

export const PreorderDishesTab = ({ onToast }: PreorderDishesTabProps) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tagged, setTagged] = useState<SbudetsaCatalogItem[]>([]);
  const [allItems, setAllItems] = useState<SbudetsaCatalogItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<DishDraft | null>(null);

  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSbudetsaMenuCatalogAction();
      if (res.success && res.data) {
        setTagged(res.data.tagged);
        setAllItems(res.data.allItems);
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

  const openAddForSection = (section: SectionName) => {
    setSearch("");
    setDraft({
      iikoProductId: "",
      name: "",
      image: "",
      landingCategory: section,
      guestsLabel: "на 4 гостей",
      weight: "",
      price: "",
      landingSortOrder: tagged.length,
      showInMenu: false,
      isPreorder: true,
    });
    setModalOpen(true);
  };

  const openEdit = (item: SbudetsaCatalogItem) => {
    setSearch("");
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
    if (!q) return allItems.slice(0, 30);
    return allItems
      .filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          it.categoryName.toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [allItems, search]);

  const handleSave = async () => {
    if (!draft || !draft.iikoProductId) {
      onToast("Выберите блюдо из каталога", true);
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
      onToast(res.error, true);
      return;
    }
    if (res.data) setTagged(res.data);
    setModalOpen(false);
    setDraft(null);
    onToast("Блюдо добавлено на /sbudetsa");
  };

  const handleRemove = async (id: string) => {
    setSaving(true);
    const res = await removeSbudetsaDishAction(id);
    setSaving(false);
    if (!res.success) {
      onToast(res.error, true);
      return;
    }
    if (res.data) setTagged(res.data);
    onToast("Блюдо убрано с /sbudetsa");
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-ink/10 bg-white/60 p-8 text-sm text-ink/60">
        Загрузка блюд каталога…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink/70">
          Добавляйте блюда из каталога iiko прямо по разделам страницы{" "}
          <code>/sbudetsa</code> — с весом, подписью гостей и ценой.
        </p>
        <button
          type="button"
          onClick={() => openAddForSection("Салаты")}
          className={btnDark}
        >
          <Plus className="h-4 w-4" />
          Добавить блюдо
        </button>
      </div>

      {SECTIONS.map((section) => {
        const items = tagged.filter(
          (it) => normalizeSection(it.landingCategory) === section,
        );
        return (
          <div
            key={section}
            className="space-y-3 rounded-2xl border border-ink/10 bg-white/75 p-5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UtensilsCrossed className="h-4 w-4 text-clay" />
                <h4 className="font-serif text-lg text-ink">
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
              <p className="rounded-xl border border-dashed border-ink/12 bg-paper/40 px-4 py-5 text-center text-xs text-ink/55">
                В этом разделе пока нет выбранных блюд. Нажмите «В «{section}»»
                чтобы добавить.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between rounded-xl border border-ink/10 bg-white p-3.5"
                  >
                    <div className="flex gap-3">
                      {item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.image}
                          alt={item.name}
                          className="h-14 w-16 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-16 shrink-0 items-center justify-center rounded-lg bg-sand text-[10px] text-ink/45">
                          нет фото
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-serif text-base text-ink">
                          {item.name}
                        </p>
                        <p className="text-xs text-ink/60">
                          {item.weight || "—"}
                          {item.guestsLabel ? ` · ${item.guestsLabel}` : ""}
                        </p>
                        <p className="mt-1 text-xs font-medium text-ink">
                          {item.price ? `${item.price} ₽` : "Цена из iiko"}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-ink/8 pt-2.5">
                      <span className="text-[11px] text-ink/50">
                        {item.showInMenu ? "И в /menu" : "Только /sbudetsa"}
                      </span>
                      <div className="flex gap-2">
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
                          className={btnDangerText}
                          title="Убрать с /sbudetsa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {modalOpen && draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-clay/30 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-ink/10 px-6 py-4">
              <h4 className="font-serif text-xl text-ink">
                {draft.name ? `Блюдо: ${draft.name}` : "Выбор блюда для /sbudetsa"}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Закрыть"
                className="grid size-8 place-items-center rounded-full text-ink/55 transition hover:bg-ink/5 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-6">
              {!draft.iikoProductId && (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink/40" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Поиск блюда из каталога iiko…"
                      className={`${inputClass()} pl-9`}
                    />
                  </div>
                  <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-ink/10 bg-paper/40 p-2">
                    {filteredCatalog.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => pickItem(item)}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition hover:bg-white"
                      >
                        <span className="truncate font-medium text-ink">
                          {item.name}
                          <span className="ml-2 font-normal text-ink/50">
                            {item.categoryName}
                          </span>
                        </span>
                        <span className="shrink-0 text-ink/65">
                          {item.price ? `${item.price} ₽` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider text-ink/60">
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
                  <span className="text-xs uppercase tracking-wider text-ink/60">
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
                  <span className="text-xs uppercase tracking-wider text-ink/60">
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
                  <span className="text-xs uppercase tracking-wider text-ink/60">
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
                  <span className="text-xs uppercase tracking-wider text-ink/60">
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
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.isPreorder}
                    onChange={(e) =>
                      setDraft({ ...draft, isPreorder: e.target.checked })
                    }
                    className="accent-clay"
                  />
                  Предзаказ (отдельная корзина)
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.showInMenu}
                    onChange={(e) =>
                      setDraft({ ...draft, showInMenu: e.target.checked })
                    }
                    className="accent-clay"
                  />
                  Показывать также в основном /menu
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-ink/10 bg-paper/40 px-6 py-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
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
                {saving ? "Сохранение…" : "Сохранить блюдо"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
