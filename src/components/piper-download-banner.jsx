import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Gamepad2,
  Loader2,
  RotateCw,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import useI18n from "@/hooks/use-i18n";
import {
  cancelPiperDownload,
  dismissPiperDownloadBanner,
  ensurePiperVoiceReady,
  formatBytes,
  formatEta,
  getPiperDownloadState,
  subscribePiperDownload,
} from "@/lib/piper-wasm";

/**
 * Non-blocking floating progress notification for Browser Piper WASM downloads.
 * Clearly shows downloaded / remaining bytes, each WASM/model file status, and
 * reassures the player that they can keep playing while assets load in background.
 */
const PiperDownloadBanner = () => {
  const { lang, t } = useI18n();
  const [state, setState] = useState(getPiperDownloadState);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => subscribePiperDownload(setState), []);

  const isVisible =
    !state.dismissed &&
    (state.phase === "downloading" ||
      state.phase === "initializing" ||
      state.phase === "ready" ||
      state.phase === "error");

  if (!isVisible) return null;

  const isBusy =
    state.phase === "downloading" || state.phase === "initializing";
  const isReady = state.phase === "ready";
  const isError = state.phase === "error";

  const loadedLabel = formatBytes(state.loadedBytes, lang);
  const totalLabel = formatBytes(state.totalBytes, lang);
  const remainingLabel = formatBytes(state.remainingBytes, lang);
  const speedLabel =
    state.speedBytesPerSec > 0
      ? `${formatBytes(state.speedBytesPerSec, lang)}/${lang === "ru" ? "с" : "s"}`
      : "";
  const etaLabel = formatEta(state.etaSeconds, lang);

  if (collapsed && isBusy) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="piper-download-banner"
        className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-border bg-card/95 backdrop-blur-md px-3.5 py-2 shadow-xl text-xs text-card-foreground"
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
        <span className="font-semibold">Piper WASM · {state.percent}%</span>
        {state.remainingBytes > 0 && (
          <span className="text-muted-foreground tabular-nums hidden sm:inline">
            ({t("tts.wasmRemainingShort", { left: remainingLabel })})
          </span>
        )}
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
          <Gamepad2 className="h-3 w-3" />
          {t("tts.wasmCanPlayBadge")}
        </span>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label={t("tts.wasmExpand")}
          className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="piper-download-banner"
      className="fixed bottom-4 right-4 z-40 w-[360px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card/95 backdrop-blur-md shadow-2xl p-3.5 text-card-foreground space-y-2.5 animate-in fade-in slide-in-from-bottom-2 duration-200"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isBusy && (
            <Download className="h-4 w-4 text-primary shrink-0 animate-pulse" />
          )}
          {isReady && (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          {isError && (
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          <span className="text-xs font-semibold truncate">
            {isReady
              ? t("tts.wasmReadyTitle")
              : isError
                ? t("tts.wasmErrorTitle")
                : state.phase === "initializing"
                  ? t("tts.wasmInitTitle")
                  : t("tts.wasmDownloadTitle")}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isBusy && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Gamepad2 className="h-3 w-3" />
              {t("tts.wasmCanPlayBadge")}
            </span>
          )}
          {isBusy && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title={t("tts.wasmCollapse")}
              aria-label={t("tts.wasmCollapse")}
              className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              isBusy ? cancelPiperDownload() : dismissPiperDownloadBanner()
            }
            title={isBusy ? t("tts.wasmCancel") : t("common.close")}
            aria-label={isBusy ? t("tts.wasmCancel") : t("common.close")}
            className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Reassurance / status copy */}
      {isBusy && (
        <p className="text-[11px] leading-snug text-muted-foreground">
          {state.phase === "initializing"
            ? t("tts.wasmInitDesc")
            : t("tts.wasmCanPlayDesc")}
        </p>
      )}
      {isReady && (
        <p className="text-[11px] leading-snug text-emerald-700 dark:text-emerald-300">
          {t("tts.wasmReadyDesc")}
        </p>
      )}
      {isError && (
        <div className="space-y-2">
          <p className="text-[11px] leading-snug text-muted-foreground">
            {t("tts.wasmErrorDesc", { reason: state.error || "network error" })}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (state.voiceId) {
                  ensurePiperVoiceReady(state.voiceId).catch(() => {});
                }
              }}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer"
            >
              <RotateCw className="h-3 w-3" />
              {t("tts.wasmRetry")}
            </button>
          </div>
        </div>
      )}

      {/* Progress bar & byte breakdown */}
      {isBusy && (
        <div className="space-y-1.5">
          <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-150"
              style={{
                width: `${state.phase === "initializing" ? 100 : Math.max(2, state.percent)}%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="font-medium text-foreground">
              {t("tts.wasmDownloadedOf", {
                loaded: loadedLabel,
                total: totalLabel,
                pct: state.percent,
              })}
            </span>
            <span className="text-muted-foreground">
              {state.remainingBytes > 0
                ? t("tts.wasmRemaining", { left: remainingLabel })
                : t("tts.wasmFinalizing")}
            </span>
          </div>

          {(speedLabel || etaLabel) && state.phase === "downloading" && (
            <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
              <span>{speedLabel}</span>
              <span>{etaLabel ? t("tts.wasmEta", { eta: etaLabel }) : ""}</span>
            </div>
          )}

          {/* Per-file checklist (WASM + data + ONNX voice model) */}
          {state.files.length > 0 && (
            <div className="pt-1.5 border-t border-border/70 space-y-1">
              {state.files.map((file, idx) => {
                const isFileDone =
                  file.status === "done" || file.status === "cached";
                const isFileActive = file.status === "downloading";
                return (
                  <div
                    key={file.id}
                    className={`flex items-center justify-between gap-2 text-[10px] ${
                      isFileActive
                        ? "text-foreground font-semibold"
                        : isFileDone
                          ? "text-muted-foreground"
                          : "text-muted-foreground/70"
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      {isFileDone ? (
                        <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : isFileActive ? (
                        <Loader2 className="h-3 w-3 animate-spin text-primary shrink-0" />
                      ) : (
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-muted-foreground/40 mx-[3px] shrink-0" />
                      )}
                      <span className="truncate">
                        {idx + 1}/{state.files.length} · {t(file.labelKey)}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {isFileDone
                        ? file.status === "cached"
                          ? t("tts.wasmCachedShort")
                          : formatBytes(file.totalBytes, lang)
                        : isFileActive
                          ? `${formatBytes(file.loadedBytes, lang)} / ${formatBytes(file.totalBytes, lang)}`
                          : `~${formatBytes(file.totalBytes, lang)}`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PiperDownloadBanner;
