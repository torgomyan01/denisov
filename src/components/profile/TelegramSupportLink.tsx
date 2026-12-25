"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { createTelegramSupportLinkAction } from "@/actions/customer-support";
import {
  profileBadge,
  profileBlockTitle,
  profileLead,
} from "@/components/profile/profile-styles";

interface TelegramSupportLinkProps {
  linked: boolean;
}

export const TelegramSupportLink = ({ linked }: TelegramSupportLinkProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");

  const connect = async () => {
    setBusy(true);
    setError("");
    const result = await createTelegramSupportLinkAction();
    setBusy(false);
    if (!result.success || !result.data) {
      setError(result.success ? "Не удалось создать ссылку" : result.error);
      return;
    }
    if (result.data.linked) {
      setUrl("");
      return;
    }
    setUrl(result.data.url);
    window.open(result.data.url, "_blank", "noopener,noreferrer");
  };

  return (
    <section className="rounded-2xl border border-ink/8 bg-white/70 px-[1.05rem] pt-4 pb-[1.1rem]">
      <p className={profileBadge}>Поддержка</p>
      <h3 className={`${profileBlockTitle} mt-2`}>Telegram</h3>
      <p className={`${profileLead} mt-2`}>
        Подключите бота кафе — ответы поддержки придут в ваш чат Telegram.
      </p>
      {linked ? (
        <p className="mt-3 text-[0.9rem] text-olive">Telegram подключён</p>
      ) : (
        <button
          type="button"
          className="mt-4 inline-flex min-h-11 cursor-pointer items-center justify-center gap-[0.45rem] rounded-full border-0 bg-clay px-[1.1rem] font-sans text-[12px] font-[650] tracking-[0.08em] text-paper uppercase transition-colors duration-180 hover:bg-ink disabled:cursor-wait disabled:opacity-55"
          disabled={busy}
          onClick={() => void connect()}
        >
          <Send size={15} strokeWidth={2} aria-hidden="true" />
          {busy ? "Готовим ссылку…" : "Подключить Telegram"}
        </button>
      )}
      {url ? (
        <p className="mt-3 text-[0.88rem] text-ink/55">
          Если Telegram не открылся,{" "}
          <a className="text-clay underline" href={url} target="_blank" rel="noreferrer">
            перейдите по ссылке
          </a>
          .
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 text-[0.88rem] text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
};
