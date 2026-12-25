"use client";

import { MessageCircle, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ToggleEvent,
} from "react";
import {
  getCustomerSupportAction,
  markCustomerSupportReadAction,
  sendCustomerSupportAction,
} from "@/actions/customer-support";
import type { SupportMessagePublic } from "@/lib/support";
import { useAppSelector } from "@/store/hooks";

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

export const SupportWidget = () => {
  const pathname = usePathname() || "/";
  const cartOpen = useAppSelector((state) => state.cart.isOpen);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [unread, setUnread] = useState(0);
  const [messages, setMessages] = useState<SupportMessagePublic[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async (markRead: boolean) => {
    const result = await getCustomerSupportAction();
    if (!result.success || !result.data) return;
    setLoggedIn(result.data.loggedIn);
    setMessages(result.data.messages);
    setUnread(result.data.unread);
    if (markRead && result.data.loggedIn && result.data.unread > 0) {
      await markCustomerSupportReadAction();
      setUnread(0);
    }
  }, []);

  useEffect(() => {
    if (pathname.startsWith("/admin")) return;
    void refresh(false);
    const timer = window.setInterval(() => {
      void refresh(open);
    }, open ? 4000 : 15000);
    return () => window.clearInterval(timer);
  }, [open, pathname, refresh]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, open]);

  const onToggle = (event: ToggleEvent<HTMLDialogElement>) => {
    const next = event.newState === "open";
    setOpen(next);
    if (next) {
      void refresh(true);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending || !loggedIn) return;
    setSending(true);
    setError("");
    const result = await sendCustomerSupportAction({ body });
    setSending(false);
    if (!result.success || !result.data) {
      setError(result.success ? "Не удалось отправить" : result.error);
      return;
    }
    setDraft("");
    setMessages(result.data.messages);
    setUnread(0);
  };

  if (pathname.startsWith("/admin") || cartOpen) return null;

  return (
    <>
      <button
        type="button"
        className="fixed right-4 bottom-[5.15rem] z-55 inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-full border border-ink/10 bg-paper px-4 text-[12px] font-[650] tracking-[0.08em] text-ink uppercase shadow-[0_12px_28px_rgba(33,30,25,0.16)] transition-[translate,background-color] duration-200 hover:-translate-y-0.5 hover:bg-white"
        aria-expanded={open}
        aria-controls="support-chat"
        popoverTarget="support-chat"
      >
        <MessageCircle size={18} strokeWidth={1.8} aria-hidden="true" />
        Поддержка
        {unread > 0 ? (
          <span className="grid min-w-5 place-items-center rounded-full bg-[#c45c3a] px-1.5 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      <dialog
        id="support-chat"
        popover="manual"
        aria-labelledby="support-chat-title"
        className="fixed inset-auto right-4 bottom-[8.6rem] z-[56] m-0 h-[min(32rem,calc(100dvh-10rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-[22px] border border-ink/10 bg-paper p-0 text-ink shadow-[0_22px_50px_rgba(33,30,25,0.22)] open:flex"
        onToggle={onToggle}
      >
        <div className="flex items-start justify-between gap-3 border-b border-ink/8 px-4 py-3">
          <div>
            <p className="m-0 text-[10px] font-[650] tracking-[0.16em] text-clay uppercase">
              Техническая поддержка
            </p>
            <h2 id="support-chat-title" className="mt-1 mb-0 font-serif text-[1.35rem] leading-none">
              Напишите нам
            </h2>
          </div>
          <button
            type="button"
            className="grid size-10 cursor-pointer place-items-center rounded-full border border-ink/10 bg-white text-ink"
            aria-label="Закрыть поддержку"
            popoverTarget="support-chat"
            popoverTargetAction="hide"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div
          ref={listRef}
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 py-3"
          role="log"
          aria-live="polite"
        >
          {!loggedIn ? (
            <p className="m-auto max-w-[16rem] text-center text-[0.92rem] leading-normal text-ink/60">
              Войдите в аккаунт, чтобы написать в техническую поддержку и увидеть ответ.
            </p>
          ) : messages.length === 0 ? (
            <p className="m-auto max-w-[16rem] text-center text-[0.92rem] leading-normal text-ink/60">
              Опишите вопрос. Ответ появится здесь, а сотрудники смогут ответить и из Telegram.
            </p>
          ) : (
            messages.map((message) => {
              const fromAdmin = message.source === "admin";
              return (
                <div
                  key={message.id}
                  className={`max-w-[85%] rounded-[16px] px-3 py-2 ${
                    fromAdmin
                      ? "self-start border border-olive/20 bg-olive/10"
                      : "self-end bg-ink text-paper"
                  }`}
                >
                  <p className="m-0 whitespace-pre-wrap text-[0.9rem] leading-[1.4]">
                    {message.body}
                  </p>
                  <time
                    className="mt-1 block text-[10px] opacity-60"
                    dateTime={message.createdAt}
                  >
                    {formatTime(message.createdAt)}
                  </time>
                </div>
              );
            })
          )}
        </div>

        {loggedIn ? (
          <form className="border-t border-ink/8 p-3" onSubmit={(event) => void submit(event)}>
            <label className="sr-only" htmlFor="support-chat-input">
              Сообщение в поддержку
            </label>
            <textarea
              ref={inputRef}
              id="support-chat-input"
              className="min-h-[4.5rem] w-full resize-none rounded-[14px] border border-ink/10 bg-white px-3 py-2 text-[0.92rem] text-ink outline-none focus:border-clay"
              value={draft}
              maxLength={4000}
              placeholder="Ваше сообщение"
              onChange={(event) => setDraft(event.target.value)}
            />
            {error ? (
              <p className="mt-2 mb-0 text-[0.82rem] text-danger" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              className="mt-2 inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full bg-ink text-[12px] font-[650] tracking-[0.1em] text-paper uppercase disabled:opacity-55"
              disabled={sending || !draft.trim()}
            >
              {sending ? "Отправка…" : "Отправить"}
            </button>
          </form>
        ) : (
          <div className="border-t border-ink/8 p-3">
            <Link
              href={`/auth?next=${encodeURIComponent(pathname)}`}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-ink text-[12px] font-[650] tracking-[0.1em] text-paper uppercase"
            >
              Войти
            </Link>
          </div>
        )}
      </dialog>
    </>
  );
};
