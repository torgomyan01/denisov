"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Plus,
  Trash2,
  Sparkles,
  Save,
  Layers,
  CalendarClock,
  Upload,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { PreorderDishesTab } from "@/components/admin/PreorderDishesTab";
import {
  deletePreorderSetAction,
  getPreorderSets,
  getPreorderSettings,
  getSbudetsaMenuCatalogAction,
  savePreorderSetAction,
  savePreorderSettingsAction,
  uploadPreorderSetImageAction,
  type SbudetsaCatalogItem,
} from "@/actions/preorder";
import { compressProductImageForUpload } from "@/lib/compress-image-client";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-limits";
import {
  createDefaultPreorderSettings,
  type PreorderSetData,
  type PreorderSetItemRow,
  type PreorderSettingsData,
  type PreorderSlot,
  type PreorderSlotMode,
} from "@/lib/preorder";
import { btnDark, btnLine, btnDangerText, inputClass } from "@/components/admin/styles";

interface PreorderPanelProps {
  onToast: (msg: string, isError?: boolean) => void;
}

const emptySetDraft = (): Omit<PreorderSetData, "id"> & { id?: string } => ({
  name: "",
  guestsLabel: "На 4–6 гостей",
  image: "",
  items: [{ name: "Оливье", weight: "500 г" }],
  priceRub: 0,
  compareAtRub: null,
  landings: "sbudetsa",
  showInMenu: false,
  isActive: true,
  inStock: true,
  sortOrder: 0,
});

const toDatetimeLocal = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const PreorderPanel = ({ onToast }: PreorderPanelProps) => {
  const [subtab, setSubtab] = useState<"settings" | "dishes" | "sets">(
    "settings",
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState<PreorderSettingsData>(
    createDefaultPreorderSettings(),
  );
  const [sets, setSets] = useState<PreorderSetData[]>([]);
  const [catalogItems, setCatalogItems] = useState<SbudetsaCatalogItem[]>([]);
  const [setPickerOpen, setSetPickerOpen] = useState(false);
  const [setPickerSearch, setSetPickerSearch] = useState("");
  const [editingSet, setEditingSet] = useState<
    (Omit<PreorderSetData, "id"> & { id?: string }) | null
  >(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleUploadSetImage = async (file: File) => {
    if (!editingSet) return;
    setUploadingImage(true);
    try {
      const processed = await compressProductImageForUpload(file);
      if (processed.size > MAX_UPLOAD_BYTES) {
        onToast(
          `Файл больше ${MAX_UPLOAD_LABEL}. Выберите другое фото.`,
          true,
        );
        return;
      }
      const fd = new FormData();
      fd.append("file", processed);
      const res = await uploadPreorderSetImageAction(fd);
      if (!res.success || !res.data) {
        onToast(res.success ? "Ошибка загрузки" : res.error, true);
        return;
      }
      setEditingSet((prev) => (prev ? { ...prev, image: res.data!.url } : prev));
      onToast("Фото загружено");
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, list, catRes] = await Promise.all([
        getPreorderSettings(),
        getPreorderSets(),
        getSbudetsaMenuCatalogAction(),
      ]);
      setSettings(s);
      setSets(list);
      if (catRes.success && catRes.data) {
        setCatalogItems(catRes.data.allItems);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveSettings = async () => {
    setSaving(true);
    const res = await savePreorderSettingsAction(settings);
    setSaving(false);
    if (!res.success) {
      onToast(res.error, true);
      return;
    }
    if (res.data) setSettings(res.data);
    onToast("Настройки предзаказа сохранены");
  };

  const addSlot = () => {
    const next: PreorderSlot = {
      id: `slot-${Date.now()}`,
      date: "2026-12-31",
      dateLabel: "31 декабря",
      timeFrom: "12:00",
      timeTo: "16:00",
      limit: 25,
      mode: "both",
    };
    setSettings((prev) => ({ ...prev, slots: [...prev.slots, next] }));
  };

  const updateSlot = (idx: number, patch: Partial<PreorderSlot>) => {
    setSettings((prev) => ({
      ...prev,
      slots: prev.slots.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const removeSlot = (idx: number) => {
    setSettings((prev) => ({
      ...prev,
      slots: prev.slots.filter((_, i) => i !== idx),
    }));
  };

  const handleSaveSet = async () => {
    if (!editingSet) return;
    setSaving(true);
    const res = await savePreorderSetAction(editingSet);
    setSaving(false);
    if (!res.success) {
      onToast(res.error, true);
      return;
    }
    if (res.data) setSets(res.data);
    setEditingSet(null);
    onToast("Сет сохранён");
  };

  const handleDeleteSet = async (id: string) => {
    setSaving(true);
    const res = await deletePreorderSetAction(id);
    setSaving(false);
    if (!res.success) {
      onToast(res.error, true);
      return;
    }
    if (res.data) setSets(res.data);
    onToast("Сет удалён");
  };

  const updateSetItem = (idx: number, patch: Partial<PreorderSetItemRow>) => {
    if (!editingSet) return;
    setEditingSet({
      ...editingSet,
      items: editingSet.items.map((row, i) =>
        i === idx ? { ...row, ...patch } : row,
      ),
    });
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-ink/10 bg-white/60 p-8 text-sm text-ink/60">
        Загрузка настроек предзаказа…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-ink/15 bg-white/70 p-1">
          <button
            type="button"
            onClick={() => setSubtab("settings")}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs uppercase tracking-wider transition ${
              subtab === "settings"
                ? "bg-ink text-paper"
                : "text-ink/70 hover:text-ink"
            }`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Настройки и слоты
          </button>
          <button
            type="button"
            onClick={() => setSubtab("dishes")}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs uppercase tracking-wider transition ${
              subtab === "dishes"
                ? "bg-ink text-paper"
                : "text-ink/70 hover:text-ink"
            }`}
          >
            <UtensilsCrossed className="h-3.5 w-3.5" />
            Блюда (/sbudetsa)
          </button>
          <button
            type="button"
            onClick={() => setSubtab("sets")}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs uppercase tracking-wider transition ${
              subtab === "sets"
                ? "bg-ink text-paper"
                : "text-ink/70 hover:text-ink"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Готовые сеты ({sets.length})
          </button>
        </div>

        <a
          href="/sbudetsa"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs uppercase tracking-wider text-clay hover:underline"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Открыть /sbudetsa
        </a>
      </div>

      {subtab === "dishes" ? (
        <PreorderDishesTab onToast={onToast} />
      ) : subtab === "settings" ? (
        <div className="space-y-6 rounded-2xl border border-ink/10 bg-white/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-ink/10 pb-4">
            <div>
              <h3 className="font-serif text-xl text-ink">
                Новогодний предзаказ (/sbudetsa)
              </h3>
              <p className="text-xs text-ink/60">
                Управление приёмом заказов, датами выдачи, слотами и предоплатой
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="h-4 w-4 accent-clay"
              />
              Приём предзаказов открыт
            </label>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Приём заказов до (МСК)
              </span>
              <input
                type="datetime-local"
                value={toDatetimeLocal(settings.acceptUntil)}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    acceptUntil: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : null,
                  }))
                }
                className={inputClass()}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Приём посуды до (текст)
              </span>
              <input
                type="text"
                value={settings.dishDropoffUntil}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    dishDropoffUntil: e.target.value,
                  }))
                }
                placeholder="27 декабря"
                className={inputClass()}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Даты выдачи (текст)
              </span>
              <input
                type="text"
                value={settings.pickupDatesLabel}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    pickupDatesLabel: e.target.value,
                  }))
                }
                placeholder="30 и 31 декабря"
                className={inputClass()}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Доставка предзаказа (₽)
              </span>
              <input
                type="number"
                min={0}
                value={settings.deliveryFeeRub}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    deliveryFeeRub: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className={inputClass()}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Бесплатная доставка от (₽, 0 = выкл)
              </span>
              <input
                type="number"
                min={0}
                value={settings.freeDeliveryFromRub}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    freeDeliveryFromRub: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className={inputClass()}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Предоплата онлайн (%)
              </span>
              <input
                type="number"
                min={1}
                max={100}
                value={settings.prepaymentPercent}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    prepaymentPercent: Math.min(
                      100,
                      Math.max(1, Number(e.target.value) || 100),
                    ),
                  }))
                }
                className={inputClass()}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Таймаут оплаты (мин)
              </span>
              <input
                type="number"
                min={5}
                max={1440}
                value={settings.paymentTimeoutMinutes}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    paymentTimeoutMinutes: Math.max(
                      5,
                      Number(e.target.value) || 30,
                    ),
                  }))
                }
                className={inputClass()}
              />
            </label>

            <label className="block space-y-1 md:col-span-2">
              <span className="text-xs uppercase tracking-wider text-ink/60">
                Баннер в корзине предзаказа
              </span>
              <input
                type="text"
                value={settings.cartBannerText}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    cartBannerText: e.target.value,
                  }))
                }
                className={inputClass()}
              />
            </label>
          </div>

          <div className="space-y-3 border-t border-ink/10 pt-5">
            <div className="flex items-center justify-between">
              <h4 className="font-serif text-lg text-ink">
                Слоты выдачи и доставки
              </h4>
              <button type="button" onClick={addSlot} className={btnLine}>
                <Plus className="h-3.5 w-3.5" />
                Добавить слот
              </button>
            </div>

            <div className="space-y-2.5">
              {settings.slots.map((slot, idx) => (
                <div
                  key={slot.id}
                  className="grid grid-cols-2 gap-2 rounded-xl border border-ink/10 bg-paper/60 p-3 md:grid-cols-7"
                >
                  <input
                    type="date"
                    value={slot.date}
                    onChange={(e) => updateSlot(idx, { date: e.target.value })}
                    className={inputClass()}
                  />
                  <input
                    type="text"
                    value={slot.dateLabel}
                    onChange={(e) =>
                      updateSlot(idx, { dateLabel: e.target.value })
                    }
                    placeholder="30 декабря"
                    className={inputClass()}
                  />
                  <input
                    type="text"
                    value={slot.timeFrom}
                    onChange={(e) =>
                      updateSlot(idx, { timeFrom: e.target.value })
                    }
                    placeholder="12:00"
                    className={inputClass()}
                  />
                  <input
                    type="text"
                    value={slot.timeTo}
                    onChange={(e) =>
                      updateSlot(idx, { timeTo: e.target.value })
                    }
                    placeholder="16:00"
                    className={inputClass()}
                  />
                  <input
                    type="number"
                    min={0}
                    value={slot.limit}
                    onChange={(e) =>
                      updateSlot(idx, {
                        limit: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    placeholder="Лимит"
                    title="Лимит заказов (0 = без лимита)"
                    className={inputClass()}
                  />
                  <select
                    value={slot.mode}
                    onChange={(e) =>
                      updateSlot(idx, {
                        mode: e.target.value as PreorderSlotMode,
                      })
                    }
                    className={inputClass()}
                  >
                    <option value="both">Оба способа</option>
                    <option value="pickup">Только самовывоз</option>
                    <option value="delivery">Только доставка</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removeSlot(idx)}
                    className="inline-flex items-center justify-center rounded-lg border border-ink/10 text-danger hover:bg-danger/10"
                    title="Удалить слот"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              disabled={saving}
              className={btnDark}
            >
              <Save className="h-4 w-4" />
              {saving ? "Сохранение…" : "Сохранить настройки"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-ink/70">
              Готовые новогодние сеты для лендинга <code>/sbudetsa</code>.
            </p>
            <button
              type="button"
              onClick={() => setEditingSet(emptySetDraft())}
              className={btnDark}
            >
              <Plus className="h-4 w-4" />
              Новый сет
            </button>
          </div>

          {editingSet && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
              onClick={() => setEditingSet(null)}
            >
              <div
                className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-clay/30 bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-ink/10 px-6 py-4">
                  <h4 className="font-serif text-xl text-ink">
                    {editingSet.id ? "Редактирование сета" : "Новый сет"}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setEditingSet(null)}
                    aria-label="Закрыть"
                    className="grid size-8 place-items-center rounded-full text-ink/55 transition hover:bg-ink/5 hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-4 overflow-y-auto p-6">

              <div className="grid gap-4 md:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider text-ink/60">
                    Название
                  </span>
                  <input
                    type="text"
                    value={editingSet.name}
                    onChange={(e) =>
                      setEditingSet({ ...editingSet, name: e.target.value })
                    }
                    placeholder="Семейный"
                    className={inputClass()}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider text-ink/60">
                    Подпись гостей
                  </span>
                  <input
                    type="text"
                    value={editingSet.guestsLabel}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        guestsLabel: e.target.value,
                      })
                    }
                    placeholder="На 4–6 гостей"
                    className={inputClass()}
                  />
                </label>

                <div className="space-y-1.5">
                  <span className="block text-xs uppercase tracking-wider text-ink/60">
                    Фото сета
                  </span>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadSetImage(f);
                    }}
                  />
                  {editingSet.image ? (
                    <div className="flex items-center gap-3 rounded-xl border border-ink/10 bg-paper/60 p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={editingSet.image}
                        alt={editingSet.name || "Фото сета"}
                        className="h-14 w-18 shrink-0 rounded-lg object-cover"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={uploadingImage}
                          onClick={() => fileInputRef.current?.click()}
                          className={btnLine}
                        >
                          <Upload className="h-3.5 w-3.5" />
                          {uploadingImage ? "Загрузка…" : "Заменить"}
                        </button>
                        <button
                          type="button"
                          disabled={uploadingImage}
                          onClick={() =>
                            setEditingSet({ ...editingSet, image: "" })
                          }
                          className={btnDangerText}
                        >
                          Удалить
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-ink/20 bg-paper/50 px-3 py-3 text-xs font-medium text-ink/75 transition hover:border-clay hover:text-ink disabled:opacity-50"
                    >
                      <Upload className="h-4 w-4 text-clay" />
                      {uploadingImage ? "Загрузка…" : "Загрузить фото"}
                    </button>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider text-ink/60">
                    Цена (₽)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={editingSet.priceRub}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        priceRub: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={inputClass()}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider text-ink/60">
                    Старая цена (₽, опц.)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={editingSet.compareAtRub ?? ""}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        compareAtRub: e.target.value
                          ? Math.max(0, Number(e.target.value) || 0)
                          : null,
                      })
                    }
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
                    value={editingSet.sortOrder}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        sortOrder: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={inputClass()}
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs uppercase tracking-wider text-ink/60">
                    Состав сета
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSetPickerSearch("");
                        setSetPickerOpen((v) => !v);
                      }}
                      className={btnLine}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Из меню
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingSet({
                          ...editingSet,
                          items: [...editingSet.items, { name: "", weight: "" }],
                        })
                      }
                      className={btnLine}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Вручную
                    </button>
                  </div>
                </div>

                {setPickerOpen && (
                  <div className="space-y-2 rounded-xl border border-clay/25 bg-paper/60 p-3">
                    <input
                      type="text"
                      value={setPickerSearch}
                      onChange={(e) => setSetPickerSearch(e.target.value)}
                      placeholder="Поиск блюда из каталога…"
                      className={inputClass()}
                    />
                    <div className="max-h-44 space-y-1 overflow-y-auto">
                      {catalogItems
                        .filter((it) => {
                          const q = setPickerSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            it.name.toLowerCase().includes(q) ||
                            it.categoryName.toLowerCase().includes(q)
                          );
                        })
                        .slice(0, 25)
                        .map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => {
                              setEditingSet({
                                ...editingSet,
                                items: [
                                  ...editingSet.items,
                                  { name: it.name, weight: it.weight || "" },
                                ],
                              });
                              setSetPickerOpen(false);
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-white"
                          >
                            <span className="truncate font-medium text-ink">
                              {it.name}
                              <span className="ml-2 font-normal text-ink/50">
                                {it.categoryName}
                              </span>
                            </span>
                            <span className="shrink-0 text-ink/60">
                              {it.weight || ""}
                            </span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
                {editingSet.items.map((row, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) =>
                        updateSetItem(idx, { name: e.target.value })
                      }
                      placeholder="Оливье"
                      className={inputClass()}
                    />
                    <input
                      type="text"
                      value={row.weight}
                      onChange={(e) =>
                        updateSetItem(idx, { weight: e.target.value })
                      }
                      placeholder="500 г"
                      className={`${inputClass()} max-w-[140px]`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditingSet({
                          ...editingSet,
                          items: editingSet.items.filter((_, i) => i !== idx),
                        })
                      }
                      className="rounded-lg border border-ink/10 px-2.5 text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-sm text-ink">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingSet.isActive}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        isActive: e.target.checked,
                      })
                    }
                    className="accent-clay"
                  />
                  Активен
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingSet.inStock}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        inStock: e.target.checked,
                      })
                    }
                    className="accent-clay"
                  />
                  В наличии
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingSet.showInMenu}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        showInMenu: e.target.checked,
                      })
                    }
                    className="accent-clay"
                  />
                  Показывать в основном меню
                </label>
              </div>

                </div>
                <div className="flex justify-end gap-2 border-t border-ink/10 bg-paper/40 px-6 py-4">
                  <button
                    type="button"
                    onClick={() => setEditingSet(null)}
                    className={btnLine}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveSet()}
                    disabled={saving}
                    className={btnDark}
                  >
                    Сохранить сет
                  </button>
                </div>
              </div>
            </div>
          )}

          {sets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-ink/15 bg-white/50 p-8 text-center text-sm text-ink/60">
              Сеты ещё не созданы — на <code>/sbudetsa</code> отображаются
              демо-сеты по умолчанию. Нажмите «Новый сет», чтобы добавить свои.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              {sets.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col justify-between rounded-2xl border border-ink/10 bg-white/80 p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-clay">
                          {s.guestsLabel || "Сет"}
                        </p>
                        <h4 className="font-serif text-lg text-ink">{s.name}</h4>
                      </div>
                      <span className="text-sm font-medium text-ink">
                        {s.priceRub.toLocaleString("ru-RU")} ₽
                      </span>
                    </div>
                    <ul className="mt-2 space-y-0.5 text-xs text-ink/65">
                      {s.items.map((it, i) => (
                        <li key={i}>
                          {it.name}
                          {it.weight ? ` · ${it.weight}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-ink/10 pt-3">
                    <span className="text-[11px] text-ink/50">
                      {s.isActive ? (s.inStock ? "Активен" : "Стоп-лист") : "Скрыт"}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingSet({ ...s })}
                        className={btnLine}
                      >
                        Изменить
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSet(s.id)}
                        className={btnDangerText}
                      >
                        Удалить
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
