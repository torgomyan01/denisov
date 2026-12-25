export const register = async (): Promise<void> => {
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { startTelegramInboundPoll } = await import("@/lib/telegram-poll");
  startTelegramInboundPoll();
};
