"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCircle2,
  Copy,
  ExternalLink,
  Layers,
  Package,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";
import {
  deletePreorderSetAction,
  getPreorderSets,
  getPreorderSettings,
  getSbudetsaMenuCatalogAction,
  savePreorderSetAction,
  savePreorderSettingsAction,
  uploadPreorderHeroImageAction,
  uploadPreorderSetImageAction,
  type SbudetsaCatalogItem,
} from "@/actions/preorder";
import { PreorderDishesTab } from "@/components/admin/PreorderDishesTab";
import {
  createDefaultPreorderSettings,
  formatAcceptUntilLabel,
  isPreorderOpen,
  type PreorderSetData,
  type PreorderSetItemRow,
  type PreorderSettingsData,
  type PreorderSlot,
  type PreorderSlotMode,
} from "@/lib/preorder";
import { compressProductImageForUpload } from "@/lib/compress-image-client";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "@/lib/upload-limits";
import {
  btnDangerText,
  btnDark,
  btnLine,
  inputClass,
} from "@/components/admin/styles";

interface PreorderPanelProps {
  onToast: (msg: string, isError?: boolean) => void;
}

type SetDraft = Omit<PreorderSetData, "id"> & { id?: string };

const emptySetDraft = (sortOrder = 0): SetDraft => ({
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
  sortOrder,
});

const toDatetimeLocal = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const SLOT_MODE_BADGE: Record<PreorderSlotMode, { label: string; cls: string }> = {
  both: {
    label: "Оба способа",
    cls: "bg-olive/12 text-olive border-olive/20",
  },
  pickup: {
    label: "Самовывоз",
    cls: "bg-clay/12 text-clay-deep border-clay/25",
  },
  delivery: {
    label: "Доставка",
    cls: "bg-ink/8 text-ink/80 border-ink/15",
  },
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
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");
  const [settingsError, setSettingsError] = useState<string>("");

  const [sets, setSets] = useState<PreorderSetData[]>([]);
  const [catalogItems, setCatalogItems] = useState<SbudetsaCatalogItem[]>([]);
  const [taggedCount, setTaggedCount] = useState(0);

  const [editingSet, setEditingSet] = useState<SetDraft | null>(null);
  const [setError, setSetError] = useState<string>("");
  const [setPickerOpen, setSetPickerOpen] = useState(false);
  const [setPickerSearch, setSetPickerSearch] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingHeroImage, setUploadingHeroImage] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const heroFileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, list, catRes] = await Promise.all([
        getPreorderSettings(),
        getPreorderSets(),
        getSbudetsaMenuCatalogAction(),
      ]);
      setSettings(s);
      setSavedSnapshot(JSON.stringify(s));
      setSets(list);
      if (catRes.success && catRes.data) {
        setCatalogItems(catRes.data.allItems);
        setTaggedCount(catRes.data.tagged.length);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!editingSet && !confirmDeleteId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEditingSet(null);
        setConfirmDeleteId(null);
        setSetError("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingSet, confirmDeleteId]);

  const isDirty = useMemo(
    () => savedSnapshot !== "" && JSON.stringify(settings) !== savedSnapshot,
    [settings, savedSnapshot],
  );

  const openNow = isPreorderOpen(settings);
  const acceptLabel = formatAcceptUntilLabel(
    settings.acceptUntil,
    settings.dishDropoffUntil || "27 декабря",
  );
  const totalSlotCapacity = useMemo(
    () => settings.slots.reduce((sum, s) => sum + (s.limit || 0), 0),
    [settings.slots],
  );
  const activeSetsCount = useMemo(
    () => sets.filter((s) => s.isActive && s.inStock).length,
    [sets],
  );

  const handleSaveSettings = async () => {
    setSettingsError("");
    if (!settings.dishDropoffUntil.trim()) {
      setSettingsError("Укажите текст срока приёма посуды (например «27 декабря»).");
      return;
    }
    if (!settings.pickupDatesLabel.trim()) {
      setSettingsError("Укажите текст дат выдачи (например «30 и 31 декабря»).");
      return;
    }
    if (settings.slots.length === 0) {
      setSettingsError("Добавьте хотя бы один слот выдачи или доставки.");
      return;
    }
    const invalidSlot = settings.slots.find(
      (s) => !s.dateLabel.trim() || !s.timeFrom.trim() || !s.timeTo.trim(),
    );
    if (invalidSlot) {
      setSettingsError("Заполните дату и время («с» и «до») у всех слотов.");
      return;
    }

    setSaving(true);
    const res = await savePreorderSettingsAction(settings);
    setSaving(false);
    if (!res.success) {
      setSettingsError(res.error);
      onToast(res.error, true);
      return;
    }
    if (res.data) {
      setSettings(res.data);
      setSavedSnapshot(JSON.stringify(res.data));
    }
    onToast("Настройки предзаказа сохранены");
  };

  const handleResetSettings = () => {
    if (!savedSnapshot) return;
    try {
      setSettings(JSON.parse(savedSnapshot) as PreorderSettingsData);
      setSettingsError("");
    } catch {
      /* ignore */
    }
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

  const handleUploadHeroImage = async (file: File) => {
    setUploadingHeroImage(true);
    setSettingsError("");
    try {
      const processed = await compressProductImageForUpload(file);
      if (processed.size > MAX_UPLOAD_BYTES) {
        const msg = `Файл больше ${MAX_UPLOAD_LABEL}. Выберите другое фото.`;
        setSettingsError(msg);
        onToast(msg, true);
        return;
      }
      const fd = new FormData();
      fd.append("file", processed);
      const res = await uploadPreorderHeroImageAction(fd);
      if (!res.success || !res.data) {
        const msg = res.success ? "Ошибка загрузки" : res.error;
        setSettingsError(msg);
        onToast(msg, true);
        return;
      }
      setSettings((prev) => ({ ...prev, heroImage: res.data!.url }));
      onToast("Главное фото загружено — нажмите «Сохранить настройки»");
    } finally {
      setUploadingHeroImage(false);
      if (heroFileInputRef.current) heroFileInputRef.current.value = "";
    }
  };

  const handleUploadSetImage = async (file: File) => {
    if (!editingSet) return;
    setUploadingImage(true);
    setSetError("");
    try {
      const processed = await compressProductImageForUpload(file);
      if (processed.size > MAX_UPLOAD_BYTES) {
        const msg = `Файл больше ${MAX_UPLOAD_LABEL}. Выберите другое фото.`;
        setSetError(msg);
        onToast(msg, true);
        return;
      }
      const fd = new FormData();
      fd.append("file", processed);
      const res = await uploadPreorderSetImageAction(fd);
      if (!res.success || !res.data) {
        const msg = res.success ? "Ошибка загрузки" : res.error;
        setSetError(msg);
        onToast(msg, true);
        return;
      }
      setEditingSet((prev) =>
        prev ? { ...prev, image: res.data!.url } : prev,
      );
      onToast("Фото загружено");
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSaveSet = async () => {
    if (!editingSet) return;
    setSetError("");
    if (!editingSet.name.trim()) {
      setSetError("Введите название сета (например «Семейный»).");
      return;
    }
    if (editingSet.priceRub <= 0) {
      setSetError("Укажите цену сета больше 0 ₽.");
      return;
    }
    const cleanItems = editingSet.items.filter((r) => r.name.trim().length > 0);
    setSaving(true);
    const res = await savePreorderSetAction({
      ...editingSet,
      name: editingSet.name.trim(),
      items: cleanItems,
    });
    setSaving(false);
    if (!res.success) {
      setSetError(res.error);
      onToast(res.error, true);
      return;
    }
    if (res.data) setSets(res.data);
    setEditingSet(null);
    setSetPickerOpen(false);
    onToast("Сет сохранён");
  };

  const handleConfirmDeleteSet = async () => {
    if (!confirmDeleteId) return;
    setSaving(true);
    const res = await deletePreorderSetAction(confirmDeleteId);
    setSaving(false);
    if (!res.success) {
      onToast(res.error, true);
      return;
    }
    if (res.data) setSets(res.data);
    setConfirmDeleteId(null);
    onToast("Сет удалён");
  };

  const duplicateSet = (s: PreorderSetData) => {
    const copy: SetDraft = {
      name: `${s.name} (копия)`,
      guestsLabel: s.guestsLabel,
      image: s.image,
      items: s.items.map((r) => ({ ...r })),
      priceRub: s.priceRub,
      compareAtRub: s.compareAtRub,
      landings: s.landings,
      showInMenu: s.showInMenu,
      isActive: false,
      inStock: s.inStock,
      sortOrder: sets.length,
    };
    setSetError("");
    setSetPickerOpen(false);
    setEditingSet(copy);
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

  const moveSetItem = (idx: number, dir: -1 | 1) => {
    if (!editingSet) return;
    const target = idx + dir;
    if (target < 0 || target >= editingSet.items.length) return;
    const next = [...editingSet.items];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setEditingSet({ ...editingSet, items: next });
  };

  const discountPercent = useMemo(() => {
    if (
      !editingSet ||
      !editingSet.compareAtRub ||
      editingSet.compareAtRub <= editingSet.priceRub ||
      editingSet.priceRub <= 0
    ) {
      return null;
    }
    return Math.round(
      ((editingSet.compareAtRub - editingSet.priceRub) /
        editingSet.compareAtRub) *
        100,
    );
  }, [editingSet]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-2xl bg-sand/60" />
        <div className="grid gap-4 md:grid-cols-3">
          <div className="h-24 animate-pulse rounded-2xl bg-sand/50" />
          <div className="h-24 animate-pulse rounded-2xl bg-sand/50" />
          <div className="h-24 animate-pulse rounded-2xl bg-sand/50" />
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-sand/40" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-panel-in">
      {/* HERO STATUS & KPI STRIP */}
      <div className="relative overflow-hidden rounded-3xl border border-ink/10 bg-gradient-to-br from-[#211E19] via-[#28241E] to-[#342B22] p-6 text-paper shadow-[0_20px_50px_rgba(33,30,25,0.14)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${
                  openNow
                    ? "bg-olive-soft/25 text-[#CFE8D3]"
                    : "bg-paper/10 text-paper/60"
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    openNow
                      ? "bg-[#8BD197] animate-pulse"
                      : "bg-paper/40"
                  }`}
                />
                {openNow ? "Приём открыт" : "Приём закрыт"}
              </span>
              <span className="text-[11px] uppercase tracking-[0.2em] text-[#F2C891]">
                /sbudetsa
              </span>
            </div>
            <h3 className="font-serif text-2xl text-paper sm:text-3xl">
              Новогодний предзаказ «Всё сбудется»
            </h3>
            <p className="text-xs text-paper/65">
              Приём до {acceptLabel} · выдача {settings.pickupDatesLabel} ·
              посуда до {settings.dishDropoffUntil}
            </p>
          </div>

          <a
            href="/sbudetsa"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-[#F2C891]/40 bg-[#F2C891]/10 px-4 py-2 text-[11px] font-medium uppercase tracking-[0.18em] text-[#F2C891] transition hover:bg-[#F2C891] hover:text-ink"
          >
            Открыть витрину
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-paper/10 bg-paper/5 px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-paper/50">
              Слоты выдачи
            </p>
            <p className="mt-1 font-serif text-xl text-paper">
              {settings.slots.length} интерв.
            </p>
            <p className="text-[11px] text-paper/55">
              {totalSlotCapacity > 0
                ? `суммарный лимит ${totalSlotCapacity} зак.`
                : "без ограничения"}
            </p>
          </div>

          <div className="rounded-2xl border border-paper/10 bg-paper/5 px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-paper/50">
              Блюда на витрине
            </p>
            <p className="mt-1 font-serif text-xl text-paper">
              {taggedCount} поз.
            </p>
            <p className="text-[11px] text-paper/55">
              {taggedCount > 0 ? "из каталога iiko" : "показываются демо"}
            </p>
          </div>

          <div className="rounded-2xl border border-paper/10 bg-paper/5 px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-paper/50">
              Готовые сеты
            </p>
            <p className="mt-1 font-serif text-xl text-paper">
              {activeSetsCount} / {sets.length}
            </p>
            <p className="text-[11px] text-paper/55">
              {sets.length > 0 ? "активных в продаже" : "показываются демо"}
            </p>
          </div>

          <div className="rounded-2xl border border-paper/10 bg-paper/5 px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-paper/50">
              Оплата и доставка
            </p>
            <p className="mt-1 font-serif text-xl text-paper">
              {settings.prepaymentPercent}% онлайн
            </p>
            <p className="text-[11px] text-paper/55">
              доставка {settings.deliveryFeeRub} ₽
              {settings.freeDeliveryFromRub > 0
                ? ` · от ${settings.freeDeliveryFromRub} ₽ бесплатно`
                : ""}
            </p>
          </div>
        </div>
      </div>

      {/* SEGMENTED NAVIGATION */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-2xl border border-ink/10 bg-white/80 p-1 shadow-xs">
          {(
            [
              {
                id: "settings",
                label: "Настройки и слоты",
                icon: CalendarClock,
                badge: settings.slots.length,
              },
              {
                id: "dishes",
                label: "Блюда (/sbudetsa)",
                icon: UtensilsCrossed,
                badge: taggedCount,
              },
              {
                id: "sets",
                label: "Готовые сеты",
                icon: Layers,
                badge: sets.length,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subtab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubtab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium uppercase tracking-[0.14em] transition-all duration-200 ${
                  active
                    ? "bg-ink text-paper shadow-sm"
                    : "text-ink/65 hover:bg-sand/50 hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                    active
                      ? "bg-paper/18 text-paper"
                      : "bg-ink/8 text-ink/60"
                  }`}
                >
                  {tab.badge}
                </span>
              </button>
            );
          })}
        </div>

        {subtab === "settings" && isDirty && (
          <div className="inline-flex items-center gap-2 rounded-full border border-[#E0892F]/35 bg-[#FBF8F1] px-3.5 py-1.5 text-xs text-[#9A5312]">
            <span className="size-1.5 rounded-full bg-[#E0892F] animate-pulse" />
            Есть несохранённые изменения
          </div>
        )}
      </div>

      {/* TAB CONTENT */}
      {subtab === "dishes" ? (
        <div key="dishes" className="animate-panel-in">
          <PreorderDishesTab
            onToast={onToast}
            onCountChange={setTaggedCount}
          />
        </div>
      ) : subtab === "settings" ? (
        <div key="settings" className="space-y-6 animate-panel-in">
          {settingsError && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-danger/30 bg-danger/6 px-4 py-3 text-sm text-danger animate-auth-shake">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{settingsError}</span>
            </div>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            {/* CARD 1: SCHEDULE & DATES */}
            <section className="space-y-4 rounded-2xl border border-ink/10 bg-white/85 p-6 shadow-[0_10px_28px_rgba(33,30,25,0.03)]">
              <div className="flex items-center justify-between border-b border-ink/8 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-xl bg-clay/12 text-clay">
                    <CalendarClock className="h-4 w-4" />
                  </span>
                  <div>
                    <h4 className="font-serif text-lg text-ink">
                      Приём и сроки
                    </h4>
                    <p className="text-[11px] text-ink/55">
                      Даты автоматически подставляются на /sbudetsa
                    </p>
                  </div>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-ink/12 bg-paper px-3 py-1.5 text-xs font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        enabled: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-clay"
                  />
                  Открыт
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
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
                  <span className="block text-[11px] text-ink/45">
                    После этого времени кнопки заказа на витрине автоматически
                    отключатся
                  </span>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Приём посуды до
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
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Даты выдачи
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
              </div>
            </section>

            {/* CARD 2: PAYMENT & DELIVERY */}
            <section className="space-y-4 rounded-2xl border border-ink/10 bg-white/85 p-6 shadow-[0_10px_28px_rgba(33,30,25,0.03)]">
              <div className="flex items-center gap-2.5 border-b border-ink/8 pb-3.5">
                <span className="grid size-8 place-items-center rounded-xl bg-clay/12 text-clay">
                  <Wallet className="h-4 w-4" />
                </span>
                <div>
                  <h4 className="font-serif text-lg text-ink">
                    Оплата и доставка
                  </h4>
                  <p className="text-[11px] text-ink/55">
                    Условия предоплаты через Sber и баннер в корзине
                  </p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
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
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Бесплатно от (₽, 0 = выкл)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={settings.freeDeliveryFromRub}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        freeDeliveryFromRub: Math.max(
                          0,
                          Number(e.target.value) || 0,
                        ),
                      }))
                    }
                    className={inputClass()}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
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
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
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

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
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
            </section>
          </div>

          {/* CARD 2.5: HERO IMAGE */}
          <section className="space-y-4 rounded-2xl border border-ink/10 bg-white/85 p-6 shadow-[0_10px_28px_rgba(33,30,25,0.03)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-3.5">
              <div>
                <h4 className="font-serif text-xl text-ink">
                  Главное фото лендинга (/sbudetsa)
                </h4>
                <p className="text-xs text-ink/55">
                  Независимо от главной страницы сайта. Рекомендуемый формат —
                  вертикальное фото 4:5.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={heroFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadHeroImage(f);
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingHeroImage}
                  onClick={() => heroFileInputRef.current?.click()}
                  className={btnLine}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingHeroImage
                    ? "Загрузка…"
                    : settings.heroImage
                      ? "Заменить фото"
                      : "Загрузить фото"}
                </button>
                {settings.heroImage && (
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({ ...prev, heroImage: "" }))
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-danger/25 bg-white px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-danger transition hover:border-danger hover:bg-danger/5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Удалить
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              <div className="h-36 w-28 shrink-0 overflow-hidden rounded-xl border border-ink/10 bg-sand/40">
                {settings.heroImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={settings.heroImage}
                    alt="Главное фото /sbudetsa"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center px-2 text-center text-[10px] uppercase tracking-[0.12em] text-ink/45">
                    Не задано
                  </div>
                )}
              </div>
              <div className="space-y-1 text-xs text-ink/65">
                <p>
                  {settings.heroImage
                    ? "Загружено своё фото для новогодней страницы."
                    : "Пока не загружено — на /sbudetsa временно показывается фото с главной страницы."}
                </p>
                <p className="text-[11px] text-ink/45">
                  После загрузки или удаления нажмите «Сохранить настройки» внизу
                  страницы.
                </p>
              </div>
            </div>
          </section>

          {/* CARD 3: TIME SLOTS */}
          <section className="space-y-4 rounded-2xl border border-ink/10 bg-white/85 p-6 shadow-[0_10px_28px_rgba(33,30,25,0.03)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 pb-3.5">
              <div>
                <h4 className="font-serif text-xl text-ink">
                  Слоты выдачи и доставки
                </h4>
                <p className="text-xs text-ink/55">
                  Гость выбирает только доступные интервалы под свой способ
                  получения
                </p>
              </div>
              <button type="button" onClick={addSlot} className={btnLine}>
                <Plus className="h-3.5 w-3.5" />
                Добавить слот
              </button>
            </div>

            <div className="hidden grid-cols-[1.1fr_1.1fr_0.75fr_0.75fr_0.7fr_1.1fr_40px] gap-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/45 md:grid">
              <span>Дата</span>
              <span>Подпись даты</span>
              <span>С</span>
              <span>До</span>
              <span>Лимит</span>
              <span>Режим</span>
              <span />
            </div>

            <div className="space-y-2.5">
              {settings.slots.map((slot, idx) => {
                const badge = SLOT_MODE_BADGE[slot.mode];
                return (
                  <div
                    key={slot.id}
                    className="grid grid-cols-2 items-center gap-2 rounded-xl border border-ink/10 bg-paper/55 p-3 transition hover:border-clay/35 md:grid-cols-[1.1fr_1.1fr_0.75fr_0.75fr_0.7fr_1.1fr_40px]"
                  >
                    <input
                      type="date"
                      value={slot.date}
                      onChange={(e) =>
                        updateSlot(idx, { date: e.target.value })
                      }
                      className={inputClass({ compact: true })}
                    />
                    <input
                      type="text"
                      value={slot.dateLabel}
                      onChange={(e) =>
                        updateSlot(idx, { dateLabel: e.target.value })
                      }
                      placeholder="30 декабря"
                      className={inputClass({ compact: true })}
                    />
                    <input
                      type="text"
                      value={slot.timeFrom}
                      onChange={(e) =>
                        updateSlot(idx, { timeFrom: e.target.value })
                      }
                      placeholder="12:00"
                      className={inputClass({ compact: true })}
                    />
                    <input
                      type="text"
                      value={slot.timeTo}
                      onChange={(e) =>
                        updateSlot(idx, { timeTo: e.target.value })
                      }
                      placeholder="16:00"
                      className={inputClass({ compact: true })}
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
                      title="Лимит заказов (0 = без лимита)"
                      className={inputClass({ compact: true })}
                    />
                    <div className="flex flex-col gap-1">
                      <select
                        value={slot.mode}
                        onChange={(e) =>
                          updateSlot(idx, {
                            mode: e.target.value as PreorderSlotMode,
                          })
                        }
                        className={inputClass({ compact: true })}
                      >
                        <option value="both">Оба способа</option>
                        <option value="pickup">Только самовывоз</option>
                        <option value="delivery">Только доставка</option>
                      </select>
                      <span
                        className={`inline-block self-start rounded-full border px-2 py-0.5 text-[9px] uppercase tracking-wider md:hidden ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSlot(idx)}
                      className="grid size-9 place-items-center rounded-lg border border-ink/10 text-ink/45 transition hover:border-danger/30 hover:bg-danger/10 hover:text-danger"
                      title="Удалить слот"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* STICKY ACTION FOOTER */}
          <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/12 bg-white/95 px-5 py-3.5 shadow-[0_14px_34px_rgba(33,30,25,0.1)] backdrop-blur-md">
            <div className="flex items-center gap-2 text-xs text-ink/65">
              {isDirty ? (
                <>
                  <span className="size-2 rounded-full bg-[#E0892F]" />
                  Изменения ещё не сохранены
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-olive-soft" />
                  Все настройки синхронизированы
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isDirty && (
                <button
                  type="button"
                  onClick={handleResetSettings}
                  className={btnLine}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Сбросить
                </button>
              )}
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
        </div>
      ) : (
        /* SETS SUBTAB */
        <div key="sets" className="space-y-5 animate-panel-in">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-white/80 px-5 py-4">
            <div>
              <h4 className="font-serif text-lg text-ink">
                Готовые новогодние сеты
              </h4>
              <p className="text-xs text-ink/60">
                Отображаются в тёмном блоке «Стол целиком — одним заказом» на{" "}
                <code>/sbudetsa</code>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSetError("");
                setSetPickerOpen(false);
                setEditingSet(emptySetDraft(sets.length));
              }}
              className={btnDark}
            >
              <Plus className="h-4 w-4" />
              Новый сет
            </button>
          </div>

          {sets.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-ink/15 bg-white/60 px-6 py-14 text-center">
              <span className="grid size-12 place-items-center rounded-2xl bg-sand text-clay">
                <Package className="h-6 w-6" />
              </span>
              <h4 className="mt-4 font-serif text-xl text-ink">
                Пока нет созданных сетов
              </h4>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink/60">
                Сейчас на <code>/sbudetsa</code> отображаются демо-сеты по
                умолчанию. Создайте первый сет — и витрина сразу переключится на
                ваши позиции.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSetError("");
                  setEditingSet(emptySetDraft(0));
                }}
                className={`${btnDark} mt-5`}
              >
                <Plus className="h-4 w-4" />
                Создать первый сет
              </button>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {sets.map((s) => {
                const disc =
                  s.compareAtRub && s.compareAtRub > s.priceRub && s.priceRub > 0
                    ? Math.round(
                        ((s.compareAtRub - s.priceRub) / s.compareAtRub) * 100,
                      )
                    : null;
                return (
                  <article
                    key={s.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-[0_8px_24px_rgba(33,30,25,0.04)] transition hover:border-clay/35 hover:shadow-[0_14px_34px_rgba(33,30,25,0.08)]"
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-sand">
                      {s.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={s.image}
                          alt={s.name}
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-xs uppercase tracking-widest text-ink/35">
                          Без фото
                        </div>
                      )}
                      <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider backdrop-blur-sm ${
                            !s.isActive
                              ? "bg-ink/75 text-paper/80"
                              : s.inStock
                                ? "bg-olive-soft/90 text-white"
                                : "bg-danger/90 text-white"
                          }`}
                        >
                          {!s.isActive
                            ? "Скрыт"
                            : s.inStock
                              ? "Активен"
                              : "Стоп-лист"}
                        </span>
                        {disc && (
                          <span className="rounded-full bg-[#E0892F] px-2 py-0.5 text-[10px] font-semibold text-white">
                            −{disc}%
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-clay">
                              {s.guestsLabel || "Готовый сет"}
                            </p>
                            <h4 className="mt-0.5 font-serif text-xl text-ink">
                              {s.name}
                            </h4>
                          </div>
                          <div className="text-right">
                            <p className="font-serif text-xl text-ink">
                              {s.priceRub.toLocaleString("ru-RU")} ₽
                            </p>
                            {s.compareAtRub && s.compareAtRub > s.priceRub && (
                              <p className="text-[11px] text-ink/40 line-through">
                                {s.compareAtRub.toLocaleString("ru-RU")} ₽
                              </p>
                            )}
                          </div>
                        </div>

                        <ul className="mt-3 space-y-1 border-t border-ink/8 pt-3 text-xs text-ink/70">
                          {s.items.slice(0, 6).map((it, i) => (
                            <li
                              key={i}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="truncate">{it.name}</span>
                              {it.weight && (
                                <span className="shrink-0 text-ink/45">
                                  {it.weight}
                                </span>
                              )}
                            </li>
                          ))}
                          {s.items.length > 6 && (
                            <li className="text-[11px] text-clay">
                              + ещё {s.items.length - 6} поз.
                            </li>
                          )}
                        </ul>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-ink/8 pt-3.5">
                        <span className="text-[11px] text-ink/45">
                          Порядок: {s.sortOrder}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => duplicateSet(s)}
                            className="grid size-8 place-items-center rounded-lg border border-ink/10 text-ink/55 transition hover:border-clay/40 hover:text-ink"
                            title="Дублировать сет"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSetError("");
                              setSetPickerOpen(false);
                              setEditingSet({ ...s });
                            }}
                            className={btnLine}
                          >
                            Изменить
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(s.id)}
                            className="grid size-8 place-items-center rounded-lg border border-ink/10 text-ink/45 transition hover:border-danger/35 hover:bg-danger/8 hover:text-danger"
                            title="Удалить сет"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PRO SET CREATE/EDIT MODAL */}
      {editingSet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs animate-mp-modal"
          onClick={() => {
            setEditingSet(null);
            setSetError("");
          }}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-ink/12 bg-white shadow-2xl animate-cart-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-ink/10 bg-paper/60 px-6 py-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-clay">
                  Готовый сет · /sbudetsa
                </p>
                <h4 className="font-serif text-2xl text-ink">
                  {editingSet.id ? `Редактирование: ${editingSet.name}` : "Новый новогодний сет"}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingSet(null);
                  setSetError("");
                }}
                aria-label="Закрыть"
                className="grid size-9 place-items-center rounded-full border border-ink/10 bg-white text-ink/60 transition hover:border-ink/30 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto p-6">
              {setError && (
                <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/6 px-3.5 py-2.5 text-xs text-danger animate-auth-shake">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{setError}</span>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Название *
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
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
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
                  <span className="block text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Фото сета (4:3)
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
                    <div className="flex items-center gap-2.5 rounded-xl border border-ink/10 bg-paper/60 p-1.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={editingSet.image}
                        alt={editingSet.name || "Фото сета"}
                        className="h-12 w-16 shrink-0 rounded-lg object-cover"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={uploadingImage}
                          onClick={() => fileInputRef.current?.click()}
                          className={btnLine}
                        >
                          <Upload className="h-3 w-3" />
                          {uploadingImage ? "…" : "Заменить"}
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
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-ink/20 bg-paper/50 px-3 py-2.5 text-xs font-medium text-ink/75 transition hover:border-clay hover:text-ink disabled:opacity-50"
                    >
                      <Upload className="h-4 w-4 text-clay" />
                      {uploadingImage ? "Загрузка…" : "Загрузить фото"}
                    </button>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    Цена (₽) *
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
                  <span className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.14em] text-ink/60">
                    <span>Старая цена (₽)</span>
                    {discountPercent && (
                      <span className="rounded-full bg-[#E0892F]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#9A5312]">
                        выгода {discountPercent}%
                      </span>
                    )}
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
                    placeholder="опционально"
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

              {/* SET ITEMS */}
              <div className="space-y-2.5 rounded-2xl border border-ink/10 bg-paper/45 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink/70">
                      Состав сета ({editingSet.items.length})
                      {editingSet.items.some((r) => r.productId)
                        ? ` · iiko ${editingSet.items.filter((r) => r.productId).length}/${editingSet.items.length}`
                        : ""}
                    </span>
                    <p className="mt-1 mb-0 text-[0.75rem] leading-[1.35] text-ink/48">
                      При заказе сет раскрывается в позиции iiko (колонка «кол-во»
                      — сколько порций каждого блюда в одном сете).
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSetPickerSearch("");
                        setSetPickerOpen((v) => !v);
                      }}
                      className={btnLine}
                    >
                      <Search className="h-3.5 w-3.5" />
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
                  <div className="space-y-2 rounded-xl border border-clay/30 bg-white p-3 shadow-xs animate-fade-in">
                    <input
                      type="text"
                      value={setPickerSearch}
                      onChange={(e) => setSetPickerSearch(e.target.value)}
                      placeholder="Поиск блюда из каталога iiko…"
                      className={inputClass({ compact: true })}
                      autoFocus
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
                                  {
                                    name: it.name,
                                    weight: it.weight || "",
                                    productId: it.id,
                                    qty: 1,
                                  },
                                ],
                              });
                              setSetPickerOpen(false);
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-sand/60"
                          >
                            <span className="truncate font-medium text-ink">
                              {it.name}
                              <span className="ml-2 font-normal text-ink/45">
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

                <div className="space-y-2">
                  {editingSet.items.map((row, idx) => (
                    <div key={idx} className="flex flex-col gap-1">
                      <div className="flex items-center gap-1.5">
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveSetItem(idx, -1)}
                            className="rounded p-0.5 text-ink/40 hover:bg-ink/8 hover:text-ink disabled:opacity-25"
                            title="Вверх"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === editingSet.items.length - 1}
                            onClick={() => moveSetItem(idx, 1)}
                            className="rounded p-0.5 text-ink/40 hover:bg-ink/8 hover:text-ink disabled:opacity-25"
                            title="Вниз"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) =>
                            updateSetItem(idx, { name: e.target.value })
                          }
                          placeholder="Оливье"
                          className={inputClass({ compact: true })}
                        />
                        <input
                          type="text"
                          value={row.weight}
                          onChange={(e) =>
                            updateSetItem(idx, { weight: e.target.value })
                          }
                          placeholder="500 г"
                          className={`${inputClass({ compact: true })} max-w-[110px]`}
                        />
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={row.qty ?? 1}
                          onChange={(e) =>
                            updateSetItem(idx, {
                              qty: Math.max(
                                1,
                                Math.min(99, Number(e.target.value) || 1),
                              ),
                            })
                          }
                          title="Кол-во порций iiko в одном сете"
                          className={`${inputClass({ compact: true })} max-w-[72px]`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditingSet({
                              ...editingSet,
                              items: editingSet.items.filter((_, i) => i !== idx),
                            })
                          }
                          className="grid size-9 shrink-0 place-items-center rounded-lg border border-ink/10 text-ink/45 transition hover:border-danger/35 hover:bg-danger/10 hover:text-danger"
                          title="Убрать позицию"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p
                        className={`m-0 pl-7 text-[10px] ${
                          row.productId
                            ? "text-[#3d4a3a]"
                            : "text-danger/80"
                        }`}
                      >
                        {row.productId
                          ? `iiko: ${row.productId.slice(0, 8)}… ×${row.qty ?? 1}`
                          : "Нет iiko UUID — добавьте «Из меню», иначе позиция не уйдёт на кухню"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-sm text-ink">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingSet.isActive}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        isActive: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-clay"
                  />
                  Активен на витрине
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingSet.inStock}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        inStock: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-clay"
                  />
                  В наличии
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingSet.showInMenu}
                    onChange={(e) =>
                      setEditingSet({
                        ...editingSet,
                        showInMenu: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-clay"
                  />
                  Показывать в основном /menu
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-ink/10 bg-paper/50 px-6 py-4">
              <button
                type="button"
                onClick={() => {
                  setEditingSet(null);
                  setSetError("");
                }}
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
                <Save className="h-4 w-4" />
                {saving ? "Сохранение…" : "Сохранить сет"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs animate-mp-modal"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-ink/10 bg-white p-6 shadow-2xl animate-cart-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="font-serif text-xl text-ink">Удалить этот сет?</h4>
            <p className="mt-2 text-sm text-ink/65">
              Сет исчезнет с витрины <code>/sbudetsa</code>. Это действие нельзя
              отменить (если хотите просто скрыть — лучше снять галочку
              «Активен»).
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className={btnLine}
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDeleteSet()}
                className="inline-flex items-center gap-1.5 rounded-full bg-danger px-5 py-2 text-xs font-medium uppercase tracking-wider text-white transition hover:bg-danger/90 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {saving ? "Удаление…" : "Удалить"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
