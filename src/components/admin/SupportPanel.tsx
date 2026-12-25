"use client";

import { btnDark, btnLine, inputClass } from "@/components/admin/styles";
import { useCallback, useEffect, useMemo, useState } from "react";
import { listCustomersAction, type AdminCustomerRow } from "@/actions/admin-customers";
import {
  attachSupportThreadAction,
  connectSupportWebhookAction,
  getSupportThreadAction,
  getSupportWebhookStatusAction,
  listSupportThreadsAction,
  replySupportAction,
} from "@/actions/admin-support";
import { SupportConversation } from "@/components/admin/SupportConversation";
import type { SupportMessagePublic, SupportThreadPublic } from "@/lib/support";
import { formatPhoneDisplay } from "@/lib/phone";

const formatTime = (iso: string): string => {
  try {
    return new Date(iso).toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

interface SupportPanelProps {
  busy: boolean;
  setBusy: (value: boolean) => void;
  showToast: (message: string, tone?: "success" | "error") => void;
  initialThreadId: string | null;
  onUnreadChanged: () => void;
}

export const SupportPanel = ({
  busy,
  setBusy,
  showToast,
  initialThreadId,
  onUnreadChanged,
}: SupportPanelProps) => {
  const [threads, setThreads] = useState<SupportThreadPublic[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialThreadId);
  const [messages, setMessages] = useState<SupportMessagePublic[]>([]);
  const [active, setActive] = useState<SupportThreadPublic | null>(null);
  const [query, setQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [attachId, setAttachId] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [expectedUrl, setExpectedUrl] = useState("");

  const loadThreads = useCallback(async () => {
    const result = await listSupportThreadsAction();
    if (!result.success || !result.data) {
      showToast(result.success ? "Ошибка" : result.error, "error");
      return;
    }
    setThreads(result.data);
    setLoading(false);
  }, [showToast]);

  const openThread = useCallback(
    async (threadId: string) => {
      setActiveId(threadId);
      const result = await getSupportThreadAction(threadId);
      if (!result.success || !result.data) {
        showToast(result.success ? "Ошибка" : result.error, "error");
        return;
      }
      setActive(result.data.thread);
      setMessages(result.data.messages);
      setThreads((prev) =>
        prev.map((row) =>
          row.id === threadId ? { ...row, unreadCount: 0 } : row,
        ),
      );
      onUnreadChanged();
    },
    [onUnreadChanged, showToast],
  );

  useEffect(() => {
    void loadThreads();
    void getSupportWebhookStatusAction().then((result) => {
      if (result.success && result.data) {
        setWebhookUrl(result.data.url);
        setExpectedUrl(result.data.expectedUrl);
      }
    });
    void listCustomersAction().then((result) => {
      if (result.success && result.data) setCustomers(result.data.customers);
    });
  }, [loadThreads]);

  useEffect(() => {
    if (initialThreadId) void openThread(initialThreadId);
  }, [initialThreadId, openThread]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadThreads();
      if (activeId) {
        void getSupportThreadAction(activeId).then((result) => {
          if (result.success && result.data) {
            setActive(result.data.thread);
            setMessages(result.data.messages);
          }
        });
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [activeId, loadThreads]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return threads.filter((row) => {
      if (unreadOnly && row.unreadCount < 1) return false;
      if (!q) return true;
      const hay = [
        row.customerName,
        row.customerPhone ?? "",
        row.telegramName,
        row.telegramUsername,
        row.lastPreview,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [query, threads, unreadOnly]);

  const unreadTotal = threads.reduce((sum, row) => sum + row.unreadCount, 0);

  const send = async (body: string): Promise<boolean> => {
    if (!active || sending) return false;
    setSending(true);
    try {
      const result = await replySupportAction({ threadId: active.id, body });
      if (!result.success || !result.data) {
        showToast(result.success ? "Ошибка" : result.error, "error");
        return false;
      }
      setMessages((prev) => [...prev, result.data!.message]);
      await loadThreads();
      if (!result.data.telegramSent) {
        showToast("Ответ сохранён, но Telegram не доставил сообщение", "error");
      }
      return true;
    } finally {
      setSending(false);
    }
  };

  const attach = async () => {
    if (!active || !attachId || busy) return;
    setBusy(true);
    try {
      const result = await attachSupportThreadAction({
        threadId: active.id,
        customerId: attachId,
      });
      if (!result.success || !result.data) {
        showToast(result.success ? "Ошибка" : result.error, "error");
        return;
      }
      setActive(result.data);
      setAttachId("");
      await loadThreads();
      showToast("Переписка привязана к клиенту");
    } finally {
      setBusy(false);
    }
  };

  const connectWebhook = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await connectSupportWebhookAction();
      if (!result.success || !result.data) {
        showToast(result.success ? "Ошибка" : result.error, "error");
        return;
      }
      setWebhookUrl(result.data.url);
      showToast("Webhook Telegram подключён");
    } finally {
      setBusy(false);
    }
  };

  const webhookReady = Boolean(expectedUrl && webhookUrl === expectedUrl);

  return (
    <section className="animate-panel-in rounded-3xl border border-ink/12 bg-white/78 px-[1.35rem] pt-[1.35rem] pb-6 shadow-[0_14px_40px_rgba(33,30,25,0.045)] backdrop-blur-[10px] md:px-[1.85rem] md:pt-7 md:pb-[1.9rem]">
      <div className="mb-[1.1rem] flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="m-0 font-serif text-[clamp(1.55rem,2.4vw,1.95rem)] leading-[1.15] tracking-[0.02em]">
            Поддержка
          </h2>
          <p className="mt-[0.4rem] max-w-[42rem] text-[0.92rem] leading-normal text-ink/48">
            Сообщения клиентов из Telegram. Ответ уходит в тот же чат.
            {unreadTotal > 0 ? ` Непрочитанных: ${unreadTotal}.` : ""}
          </p>
        </div>
        <button
          type="button"
          className={btnLine}
          disabled={busy}
          onClick={() => void loadThreads()}
        >
          Обновить
        </button>
      </div>
      <hr className="mb-5 h-px border-0 bg-[linear-gradient(90deg,transparent,rgba(156,107,74,0.45),transparent)]" />

      {!webhookReady ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-clay/20 bg-clay/8 px-4 py-3">
          <p className="m-0 text-[0.86rem] text-ink/70">
            Чтобы сообщения из Telegram попадали сюда, webhook бота должен
            указывать на сайт.
          </p>
          <button
            type="button"
            className={btnDark}
            disabled={busy}
            onClick={() => void connectWebhook()}
          >
            Подключить приём
          </button>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
        <div className="flex min-h-[28rem] flex-col rounded-[16px] border border-ink/8 bg-paper/55">
          <div className="flex flex-col gap-2 border-b border-ink/8 p-3">
            <label htmlFor="support-search" className="text-[11px] font-[650] tracking-[0.12em] text-ink/48 uppercase">
              Поиск
            </label>
            <input
              id="support-search"
              name="support-search"
              className={inputClass()}
              value={query}
              placeholder="Имя, телефон, Telegram…"
              onChange={(event) => setQuery(event.target.value)}
            />
            <label className="flex cursor-pointer items-center gap-2 text-[0.82rem] text-ink/70">
              <input
                type="checkbox"
                name="unread-only"
                className="size-4 accent-clay"
                checked={unreadOnly}
                onChange={(event) => setUnreadOnly(event.target.checked)}
              />
              Только непрочитанные
            </label>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <p className="px-3 py-4 text-sm text-ink/48">Загрузка…</p>
            ) : visible.length === 0 ? (
              <p className="px-3 py-4 text-sm text-ink/48">
                {threads.length ? "Ничего не найдено." : "Пока нет обращений."}
              </p>
            ) : (
              <ul className="m-0 list-none p-0">
                {visible.map((row) => {
                  const selected = row.id === activeId;
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        className={`flex w-full cursor-pointer flex-col gap-1 border-0 border-b border-ink/6 px-3 py-3 text-left ${
                          selected ? "bg-clay/12" : "bg-transparent hover:bg-clay/6"
                        }`}
                        onClick={() => void openThread(row.id)}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <strong className="truncate text-[0.92rem] font-[650]">
                            {row.customerName}
                          </strong>
                          {row.unreadCount > 0 ? (
                            <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-[#c45c3a] px-1 text-[10px] font-bold text-white">
                              {row.unreadCount > 99 ? "99+" : row.unreadCount}
                            </span>
                          ) : null}
                        </span>
                        <span className="truncate text-[0.78rem] text-ink/50">
                          {row.lastPreview || "Нет сообщений"}
                        </span>
                        <span className="text-[10px] tracking-[0.04em] text-ink/40">
                          {formatTime(row.lastMessageAt)}
                          {row.linked ? "" : " · без аккаунта"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="rounded-[16px] border border-ink/8 bg-white/60 p-3 md:p-4">
          {!active ? (
            <p className="m-auto py-16 text-center text-[0.92rem] text-ink/48">
              Выберите диалог слева.
            </p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="m-0 text-[1.05rem] font-[650]">{active.customerName}</h3>
                  <p className="mt-1 mb-0 text-[0.8rem] text-ink/50">
                    {active.customerPhone
                      ? formatPhoneDisplay(active.customerPhone)
                      : "Телефон не указан"}
                    {active.telegramUsername ? ` · @${active.telegramUsername}` : ""}
                  </p>
                </div>
                {!active.linked ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="support-attach"
                        className="text-[11px] font-[650] tracking-[0.12em] text-ink/48 uppercase"
                      >
                        Привязать к клиенту
                      </label>
                      <select
                        id="support-attach"
                        name="customerId"
                        className={inputClass()}
                        value={attachId}
                        onChange={(event) => setAttachId(event.target.value)}
                      >
                        <option value="">Выберите клиента</option>
                        {customers.map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.name || "Без имени"}
                            {customer.phone ? ` · ${formatPhoneDisplay(customer.phone)}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      className={btnLine}
                      disabled={busy || !attachId}
                      onClick={() => void attach()}
                    >
                      Привязать
                    </button>
                  </div>
                ) : null}
              </div>
              <SupportConversation
                formId={`support-${active.id}`}
                messages={messages}
                canReply={Boolean(active.telegramChatId)}
                sending={sending}
                emptyText="Клиент ещё не писал. Можно отправить первое сообщение."
                onSend={send}
              />
            </>
          )}
        </div>
      </div>
    </section>
  );
};
