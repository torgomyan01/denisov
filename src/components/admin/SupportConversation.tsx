"use client";

import { btnDark, inputClass } from "@/components/admin/styles";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { SupportMessagePublic } from "@/lib/support";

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

interface SupportConversationProps {
  formId: string;
  messages: SupportMessagePublic[];
  canReply: boolean;
  sending: boolean;
  emptyText: string;
  onSend: (body: string) => Promise<boolean>;
}

export const SupportConversation = ({
  formId,
  messages,
  canReply,
  sending,
  emptyText,
  onSend,
}: SupportConversationProps) => {
  const [draft, setDraft] = useState("");
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<HTMLLIElement>(null);
  const inputId = `${formId}-reply`;

  useEffect(() => {
    const scroller = scrollerRef.current;
    const last = lastRef.current;
    if (!scroller || !last) return;
    if (!CSS.supports("scroll-initial-target", "nearest")) {
      last.scrollIntoView({ block: "end" });
      return;
    }
    scroller.scrollTop = scroller.scrollHeight;
  }, [messages]);

  const submit = async () => {
    const body = draft.trim();
    if (!body || sending || !canReply) return;
    const ok = await onSend(body);
    if (ok) setDraft("");
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.currentTarget.form?.requestSubmit();
  };

  return (
    <div className="flex min-h-[22rem] flex-col">
      <div
        ref={scrollerRef}
        className="flex max-h-[28rem] min-h-[16rem] flex-1 flex-col overflow-y-auto rounded-[16px] border border-ink/8 bg-paper/70 px-3 py-3"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.length === 0 ? (
          <p className="m-auto max-w-[28rem] text-center text-[0.9rem] text-ink/48">
            {emptyText}
          </p>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {messages.map((message, index) => {
              const fromAdmin = message.source === "admin";
              const last = index === messages.length - 1;
              return (
                <li
                  key={message.id}
                  ref={last ? lastRef : undefined}
                  className={`flex ${fromAdmin ? "justify-end" : "justify-start"} ${
                    last ? "[scroll-initial-target:nearest]" : ""
                  }`}
                >
                  <div
                    className={`max-w-[min(100%,28rem)] rounded-[16px] px-3 py-2 ${
                      fromAdmin
                        ? "bg-ink text-paper"
                        : "border border-olive/20 bg-olive/10 text-ink"
                    }`}
                  >
                    <p className="m-0 text-[10px] font-[650] tracking-[0.12em] uppercase opacity-70">
                      {fromAdmin ? "Админ" : message.source === "site" ? "Сайт" : "Telegram"}
                    </p>
                    <p className="mt-1 mb-0 whitespace-pre-wrap text-[0.92rem] leading-[1.4]">
                      {message.body}
                    </p>
                    <time
                      className="mt-1 block text-[10px] tracking-[0.04em] opacity-60"
                      dateTime={message.createdAt}
                    >
                      {formatTime(message.createdAt)}
                    </time>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <form
        className="mt-3 flex flex-col gap-2"
        aria-labelledby={`${formId}-label`}
        onSubmit={onSubmit}
      >
        <label
          id={`${formId}-label`}
          htmlFor={inputId}
          className="text-[11px] font-[650] tracking-[0.12em] text-ink/48 uppercase"
        >
          Ответ клиенту
        </label>
        <textarea
          id={inputId}
          name="reply"
          className={`${inputClass()} min-h-[4.5rem] resize-y`}
          value={draft}
          rows={2}
          maxLength={4000}
          required
          disabled={!canReply || sending}
          placeholder={
            canReply
              ? "Enter — отправить, Shift+Enter — новая строка"
              : "Клиент ещё не писал в поддержку"
          }
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="m-0 text-[0.78rem] text-ink/45">
            Ответ появится у клиента на сайте.
          </p>
          <button
            type="submit"
            className={btnDark}
            disabled={!canReply || sending || !draft.trim()}
          >
            {sending ? "Отправка…" : "Отправить"}
          </button>
        </div>
      </form>
    </div>
  );
};
