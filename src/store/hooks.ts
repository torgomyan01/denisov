"use client";

import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import type { AppDispatch, AppStore, RootState } from "@/store";

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
export const useAppStore = useStore.withTypes<AppStore>();

/**
 * False on SSR + first client paint, true after mount.
 * Use so cart qty / FAB labels match server HTML and avoid hydration mismatches.
 */
export const useClientReady = (): boolean => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);
  return ready;
};

/** Ticks so cafe-hour windows refresh without a full reload. */
export const useCafeNow = (intervalMs = 30_000): Date => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const bump = () => setNowMs(Date.now());
    const timer = window.setInterval(bump, intervalMs);
    document.addEventListener("visibilitychange", bump);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", bump);
    };
  }, [intervalMs]);
  return useMemo(() => new Date(nowMs), [nowMs]);
};
