import { useEffect, useState } from "react";

import {
  clearOpeningExplorerCache,
  EXPLORER_SOURCES,
  fetchOpeningExplorer,
  getCachedOpeningExplorer,
} from "@/lib/opening-explorer";
import { LICHESS_TOKEN_CHANGED_EVENT } from "@/lib/settings";

const STORAGE_OPEN_KEY = "chess_explorer_open";
const STORAGE_SOURCE_KEY = "chess_explorer_source";
const DEBOUNCE_MS = 220;

const readStoredBool = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === "true";
  } catch {
    return fallback;
  }
};

const readStoredSource = () => {
  try {
    const raw = localStorage.getItem(STORAGE_SOURCE_KEY);
    if (
      raw === EXPLORER_SOURCES.MASTERS ||
      raw === EXPLORER_SOURCES.LICHESS
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return EXPLORER_SOURCES.MASTERS;
};

/**
 * Fetches Lichess Opening Explorer data for the currently displayed FEN
 * whenever the explorer panel is open. Debounces rapid navigation and cancels
 * in-flight requests so stepping through variations stays snappy.
 */
const useOpeningExplorer = (displayFen) => {
  const [isOpen, setIsOpenState] = useState(() =>
    readStoredBool(STORAGE_OPEN_KEY, false),
  );
  const [source, setSourceState] = useState(readStoredSource);
  const [status, setStatus] = useState("idle"); // idle | loading | ready | error
  const [data, setData] = useState(null);
  const [errorCode, setErrorCode] = useState(null);
  const [retryToken, setRetryToken] = useState(0);

  const setIsOpen = (next) => {
    setIsOpenState((previous) => {
      const value = typeof next === "function" ? next(previous) : Boolean(next);
      try {
        localStorage.setItem(STORAGE_OPEN_KEY, String(value));
      } catch {
        // ignore storage errors
      }
      return value;
    });
  };

  const setSource = (nextSource) => {
    if (
      nextSource !== EXPLORER_SOURCES.MASTERS &&
      nextSource !== EXPLORER_SOURCES.LICHESS
    ) {
      return;
    }
    setSourceState(nextSource);
    try {
      localStorage.setItem(STORAGE_SOURCE_KEY, nextSource);
    } catch {
      // ignore storage errors
    }
  };

  const retry = () => setRetryToken((n) => n + 1);

  useEffect(() => {
    const onTokenChanged = () => {
      clearOpeningExplorerCache();
      setRetryToken((n) => n + 1);
    };
    window.addEventListener(LICHESS_TOKEN_CHANGED_EVENT, onTokenChanged);
    return () =>
      window.removeEventListener(LICHESS_TOKEN_CHANGED_EVENT, onTokenChanged);
  }, []);

  useEffect(() => {
    if (!isOpen || !displayFen) return;

    const cached = getCachedOpeningExplorer(displayFen, source);
    if (cached) {
      setData(cached);
      setStatus("ready");
      setErrorCode(null);
      return;
    }

    const controller = new AbortController();
    setStatus("loading");
    setErrorCode(null);

    const timerId = setTimeout(async () => {
      try {
        const result = await fetchOpeningExplorer(displayFen, {
          source,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setData(result);
        setStatus("ready");
        setErrorCode(null);
      } catch (error) {
        if (controller.signal.aborted || error?.code === "aborted") return;
        setStatus("error");
        setErrorCode(error?.code || "network");
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timerId);
      controller.abort();
    };
  }, [displayFen, isOpen, source, retryToken]);

  return {
    isOpen,
    setIsOpen,
    toggleOpen: () => setIsOpen((v) => !v),
    source,
    setSource,
    status,
    data,
    errorCode,
    retry,
  };
};

export default useOpeningExplorer;
