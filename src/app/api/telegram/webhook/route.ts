import { NextRequest, NextResponse } from "next/server";
import { handleTelegramInboundUpdate } from "@/lib/telegram-inbound";
import { telegramWebhookSecret } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const ok = () => NextResponse.json({ ok: true });

export const POST = async (request: NextRequest) => {
  const secret = telegramWebhookSecret();
  const header = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!secret || header !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let update: unknown = {};
  try {
    update = await request.json();
  } catch {
    return ok();
  }

  await handleTelegramInboundUpdate(update);
  return ok();
};
