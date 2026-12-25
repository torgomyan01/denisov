"use client";

import {
  btnDark,
  btnLine,
  btnSmDanger,
  btnSmGhost,
  fieldClass,
  inputClass,
} from "@/components/admin/styles";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  createPickupPointAction,
  deletePickupPointAction,
  listPickupPointsAdminAction,
  updatePickupPointAction,
} from "@/actions/pickup-points";
import { ConfirmModal, Field } from "@/components/admin/ui";
import { MapPickerLoading } from "@/components/maps/MapPickerLoading";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { DEFAULT_MAP_CENTER } from "@/lib/pickup-points";
import { formatPhoneDisplay, maskRuPhone } from "@/lib/phone";
import type { PickupPointAdmin } from "@/lib/pickup-points";

const MapPicker = dynamic(
  () =>
    import("@/components/admin/MapPicker").then((m) => m.MapPicker),
  {
    ssr: false,
    loading: () => (
      <MapPickerLoading>Загрузка карты…</MapPickerLoading>
    ),
  },
);

type FormState = {
  name: string;
  phone: string;
  address: string;
  lat: number | null;
  lng: number | null;
  isActive: boolean;
};

const emptyForm = (): FormState => ({
  name: "",
  phone: "",
  address: "",
  lat: DEFAULT_MAP_CENTER.lat,
  lng: DEFAULT_MAP_CENTER.lng,
  isActive: true,
});

const fromRow = (row: PickupPointAdmin): FormState => ({
  name: row.name,
  phone: maskRuPhone(row.phone),
  address: row.address,
  lat: row.lat,
  lng: row.lng,
  isActive: row.isActive,
});

interface PickupPointsPanelProps {
  busy: boolean;
  setBusy: (v: boolean) => void;
  showToast: (msg: string, tone?: "success" | "error") => void;
}

export const PickupPointsPanel = ({
  busy,
  setBusy,
  showToast,
}: PickupPointsPanelProps) => {
  const [points, setPoints] = useState<PickupPointAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [mounted, setMounted] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<PickupPointAdmin | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [pendingDelete, setPendingDelete] = useState<PickupPointAdmin | null>(
    null,
  );
  const [pendingHide, setPendingHide] = useState<PickupPointAdmin | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await listPickupPointsAdminAction();
    setLoading(false);
    if (!result.success || !result.data) {
      showToast(result.success ? "Ошибка" : result.error, "error");
      return;
    }
    setPoints(result.data);
  }, [showToast]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return points;
    return points.filter((p) => {
      const hay = [p.name, p.address, p.phone, p.id].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [points, query]);

  const openCreate = () => {
    setCreating(true);
    setEditing(null);
    setForm(emptyForm());
  };

  const openEdit = (row: PickupPointAdmin) => {
    setEditing(row);
    setCreating(false);
    setForm(fromRow(row));
  };

  const closeModal = () => {
    setCreating(false);
    setEditing(null);
    setForm(emptyForm());
  };

  const patchForm = (partial: Partial<FormState>) => {
    setForm((prev) => ({ ...prev, ...partial }));
  };

  const onSave = async () => {
    if (busy) return;
    if (form.lat == null || form.lng == null) {
      showToast("Отметьте точку на карте", "error");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        phone: form.phone,
        address: form.address,
        lat: form.lat,
        lng: form.lng,
        isActive: form.isActive,
      };
      const result = editing
        ? await updatePickupPointAction({ id: editing.id, ...payload })
        : await createPickupPointAction(payload);

      if (!result.success || !result.data) {
        showToast(result.success ? "Ошибка" : result.error, "error");
        return;
      }

      setPoints((prev) => {
        if (editing) {
          return prev.map((p) => (p.id === result.data!.id ? result.data! : p));
        }
        return [...prev, result.data!].sort(
          (a, b) => a.sortOrder - b.sortOrder,
        );
      });
      closeModal();
      showToast(editing ? "Точка сохранена" : "Точка создана");
    } finally {
      setBusy(false);
    }
  };

  const setPointActive = async (row: PickupPointAdmin, isActive: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await updatePickupPointAction({
        id: row.id,
        name: row.name,
        phone: row.phone,
        address: row.address,
        lat: row.lat,
        lng: row.lng,
        isActive,
        sortOrder: row.sortOrder,
      });
      if (!result.success || !result.data) {
        showToast(result.success ? "Ошибка" : result.error, "error");
        return;
      }
      setPoints((prev) =>
        prev.map((point) => (point.id === result.data!.id ? result.data! : point)),
      );
      setPendingHide(null);
      showToast(isActive ? "Точка снова видна гостям" : "Точка скрыта, гости её не увидят");
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async () => {
    if (!pendingDelete || busy) return;
    setBusy(true);
    try {
      const result = await deletePickupPointAction(pendingDelete.id);
      if (!result.success) {
        showToast(result.error, "error");
        return;
      }
      setPoints((prev) => prev.filter((p) => p.id !== pendingDelete.id));
      if (editing?.id === pendingDelete.id) closeModal();
      setPendingDelete(null);
      showToast("Точка удалена");
    } finally {
      setBusy(false);
    }
  };

  const modalOpen = creating || Boolean(editing);
  const activeCount = points.filter((point) => point.isActive).length;

  return (
    <section className="min-w-0 animate-panel-in rounded-3xl border border-ink/12 bg-white/78 px-[1.35rem] pt-[1.35rem] pb-6 shadow-[0_14px_40px_rgba(33,30,25,0.045)] backdrop-blur-[10px] md:px-[1.85rem] md:pt-7 md:pb-[1.9rem]">
      <div className="mb-[1.1rem] flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="m-0 font-serif text-[clamp(1.55rem,2.4vw,1.95rem)] leading-[1.15] tracking-[0.02em]">Точки самовывоза</h2>
          <p className="mt-[0.4rem] max-w-[42rem] text-[0.92rem] leading-normal text-ink/48">
            Кафе / пункты выдачи. Гости выбирают их в корзине при самовывозе. Чтобы убрать точку, нажмите «Скрыть».
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnDark}
            disabled={busy || loading}
            onClick={openCreate}
          >
            Новая точка
          </button>
          <button
            type="button"
            className={btnLine}
            disabled={busy || loading}
            onClick={() => void load()}
          >
            Обновить
          </button>
        </div>
      </div>
      <hr className="mb-5 h-px border-0 bg-[linear-gradient(90deg,transparent,rgba(156,107,74,0.45),transparent)]" />

      <div className="grid gap-4 mt-5">
        <Field
          label="Поиск"
          value={query}
          placeholder="Название, адрес, телефон…"
          onChange={setQuery}
        />
      </div>

      <div className="mt-5 min-w-0">
        {loading ? (
          <p className="text-sm text-ink/48">Загрузка…</p>
        ) : !filtered.length ? (
          <p className="text-sm text-ink/48">
            {points.length
              ? "Ничего не найдено."
              : "Пока нет точек. Создайте первую — например, текущее кафе."}
          </p>
        ) : (
          <ul className="m-0 grid list-none gap-3 p-0">
            {filtered.map((row) => (
              <li
                key={row.id}
                className="min-w-0 rounded-[14px] border border-ink/8 bg-white/45 px-4 py-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          row.isActive
                            ? "inline-flex items-center rounded-full bg-[#5a7a60]/14 px-[0.55rem] py-[0.2rem] text-[10px] font-bold uppercase tracking-[0.08em] text-[#3d4a3a]"
                            : "inline-flex items-center rounded-full bg-clay/16 px-[0.55rem] py-[0.2rem] text-[10px] font-bold uppercase tracking-[0.08em] text-[#5c3d28]"
                        }
                      >
                        {row.isActive ? "Активна" : "Скрыта"}
                      </span>
                      <p className="m-0 text-[0.98rem] font-[650] leading-snug text-ink">
                        {row.name}
                      </p>
                    </div>
                    <p className="mt-2 mb-0 break-words text-[0.9rem] leading-normal text-ink/70">
                      {row.address}
                    </p>
                    <p className="mt-1 mb-0 text-[0.86rem] text-ink/55">
                      {row.phone ? formatPhoneDisplay(row.phone) : "—"}
                      <span className="text-ink/35"> · </span>
                      <span className="tabular-nums">
                        {row.lat.toFixed(5)}, {row.lng.toFixed(5)}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-[0.4rem] sm:justify-end">
                    <button
                      type="button"
                      className={btnSmGhost}
                      disabled={busy}
                      onClick={() => {
                        if (row.isActive) {
                          setPendingHide(row);
                          return;
                        }
                        void setPointActive(row, true);
                      }}
                    >
                      {row.isActive ? "Скрыть" : "Показать"}
                    </button>
                    <button
                      type="button"
                      className={btnSmGhost}
                      disabled={busy}
                      onClick={() => openEdit(row)}
                    >
                      Изменить
                    </button>
                    <button
                      type="button"
                      className={btnSmDanger}
                      disabled={busy}
                      onClick={() => setPendingDelete(row)}
                    >
                      Удалить
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {mounted && modalOpen
        ? createPortal(
            <div
              className="fixed inset-0 z-[80] grid place-items-center bg-[#16120e]/45 p-3 backdrop-blur-[4px] sm:p-5"
              role="presentation"
              onClick={() => {
                if (!busy) closeModal();
              }}
            >
              <div
                className="flex max-h-[min(92dvh,52rem)] w-[min(100%,42rem)] flex-col overflow-hidden rounded-[18px] border border-ink/8 bg-paper shadow-[0_24px_60px_rgba(22,18,14,0.22)] [&_h3]:m-0 [&_h3]:text-[1.15rem] [&_h3]:font-[650] [&_h3]:tracking-[-0.02em]"
                role="dialog"
                aria-modal="true"
                aria-labelledby="pickup-edit-title"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="min-h-0 flex-1 overflow-auto px-[1.4rem] pt-[1.35rem] pb-4">
                <h3 id="pickup-edit-title">
                  {editing ? "Редактировать точку" : "Новая точка самовывоза"}
                </h3>
                <p className="mt-[0.35rem] break-all text-[0.78rem] text-ink/48">
                  Название, телефон, адрес и метка на карте.
                </p>

                <div className="grid gap-4 mt-4">
                  <Field
                    label="Название"
                    value={form.name}
                    placeholder="Денисов на Московском"
                    onChange={(v) => patchForm({ name: v })}
                  />
                  <label className={fieldClass}>
                    <span >Телефон</span>
                    <PhoneInput
                      className={inputClass()}
                      value={form.phone}
                      onChange={(v) => patchForm({ phone: v })}
                    />
                  </label>
                  <Field
                    label="Адрес"
                    value={form.address}
                    placeholder="Санкт-Петербург, Московский пр., 71/3"
                    onChange={(v) => patchForm({ address: v })}
                  />
                  <label className="mt-[0.35rem] flex min-h-11 cursor-pointer items-center gap-[0.55rem] text-[0.92rem] text-ink [&_input]:size-[1.15rem] [&_input]:accent-clay">
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) =>
                        patchForm({ isActive: e.target.checked })
                      }
                    />
                    <span>Показывать гостям в корзине</span>
                  </label>
                </div>

                <div className="grid gap-4 grid-cols-2 max-[640px]:grid-cols-1 mt-4">
                  <Field
                    label="Широта (lat)"
                    value={form.lat == null ? "" : String(form.lat)}
                    placeholder="59.89135"
                    onChange={(v) => {
                      const n = Number(v.replace(",", "."));
                      patchForm({
                        lat: v.trim() === "" || Number.isNaN(n) ? null : n,
                      });
                    }}
                  />
                  <Field
                    label="Долгота (lng)"
                    value={form.lng == null ? "" : String(form.lng)}
                    placeholder="30.31985"
                    onChange={(v) => {
                      const n = Number(v.replace(",", "."));
                      patchForm({
                        lng: v.trim() === "" || Number.isNaN(n) ? null : n,
                      });
                    }}
                  />
                </div>

                <div className="mt-4">
                  <MapPicker
                    lat={form.lat}
                    lng={form.lng}
                    compact
                    heightClassName="h-[min(32dvh,220px)]"
                    onChange={({ lat, lng }) => patchForm({ lat, lng })}
                  />
                </div>
                </div>

                <div className="flex shrink-0 flex-wrap justify-end gap-[0.65rem] border-t border-ink/8 px-[1.4rem] py-[0.85rem]">
                  <button
                    type="button"
                    className={btnLine}
                    disabled={busy}
                    onClick={() => {
                      if (!busy) closeModal();
                    }}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className={btnDark}
                    disabled={busy}
                    onClick={() => void onSave()}
                  >
                    {editing ? "Сохранить" : "Создать"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      <ConfirmModal
        open={Boolean(pendingHide)}
        title="Скрыть точку?"
        message={
          pendingHide
            ? activeCount <= 1
              ? `«${pendingHide.name}» — единственная активная точка. После скрытия гости не смогут выбрать самовывоз.`
              : `«${pendingHide.name}» пропадёт из корзины. Гости не увидят эту точку.`
            : ""
        }
        confirmLabel={busy ? "Скрытие…" : "Скрыть"}
        onCancel={() => {
          if (!busy) setPendingHide(null);
        }}
        onConfirm={() => {
          if (pendingHide) void setPointActive(pendingHide, false);
        }}
      />

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Удалить точку?"
        message={
          pendingDelete
            ? `«${pendingDelete.name}» больше не будет доступна для самовывоза.`
            : ""
        }
        confirmLabel={busy ? "Удаление…" : "Удалить"}
        onCancel={() => {
          if (!busy) setPendingDelete(null);
        }}
        onConfirm={() => void onDelete()}
      />
    </section>
  );
};
