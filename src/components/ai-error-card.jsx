import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
} from "lucide-react";
import { useState } from "react";

import useI18n from "@/hooks/use-i18n";

const AiErrorCard = ({ error, compact = false }) => {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!error) return null;

  const isQuota = error.kind === "quota" || error.kind === "rate_limit";
  const borderCls = isQuota
    ? "border-amber-400/70 bg-amber-50 dark:border-amber-500/45 dark:bg-amber-950/35"
    : "border-red-400/70 bg-red-50 dark:border-red-500/45 dark:bg-red-950/35";
  const iconCls = isQuota
    ? "text-amber-600 dark:text-amber-400"
    : "text-red-600 dark:text-red-400";
  const titleCls = isQuota
    ? "text-amber-900 dark:text-amber-200"
    : "text-red-900 dark:text-red-200";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(error.rawDetails || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      role="alert"
      className={`rounded-xl border ${borderCls} ${compact ? "p-2.5 text-xs" : "p-3 text-sm"} space-y-2 w-full`}
    >
      {/* Header: icon + friendly title + badges */}
      <div className="flex items-start gap-2">
        <AlertTriangle className={`h-4 w-4 shrink-0 mt-0.5 ${iconCls}`} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`font-semibold leading-snug ${compact ? "text-xs" : "text-xs"} ${titleCls}`}>
              {error.title}
            </span>
            {error.code && (
              <span className="rounded border border-border bg-muted/70 dark:border-white/15 dark:bg-black/25 px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground">
                HTTP {error.code}
              </span>
            )}
            {error.model && (
              <span className="rounded border border-border bg-muted/70 dark:border-white/15 dark:bg-black/25 px-1.5 py-0.2 font-mono text-[10px] text-foreground/85">
                {error.model}
              </span>
            )}
          </div>

          {error.summary && (
            <p className="text-xs text-foreground/90 leading-relaxed">
              {error.summary}
            </p>
          )}

          {error.retryAfter && (
            <div className="inline-flex items-center gap-1 rounded-md border border-amber-400/60 bg-amber-100/80 dark:border-amber-500/30 dark:bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-900 dark:text-amber-200">
              <Clock className="h-3 w-3 shrink-0" />
              <span>
                {t("aiError.retryIn", { time: error.retryAfter })}
              </span>
            </div>
          )}

          {error.hint && (
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {error.hint}
            </p>
          )}
        </div>
      </div>

      {/* Helpful links (rate limits / docs) */}
      {Array.isArray(error.links) && error.links.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 pl-6">
          {error.links.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-cyan-700 hover:text-cyan-900 dark:text-cyan-300 dark:hover:text-cyan-200 underline underline-offset-2"
            >
              <ExternalLink className="h-3 w-3 shrink-0" />
              <span>{link.label}</span>
            </a>
          ))}
        </div>
      )}

      {/* Collapsible raw technical details */}
      {error.rawDetails && (
        <div className="pt-1.5 border-t border-border dark:border-white/10">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setDetailsOpen((open) => !open)}
              aria-expanded={detailsOpen}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              {detailsOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              <span>
                {detailsOpen
                  ? t("aiError.hideDetails")
                  : t("aiError.showDetails")}
              </span>
            </button>

            {detailsOpen && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-700 dark:text-emerald-300">
                      {t("aiError.copied")}
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>{t("aiError.copy")}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {detailsOpen && (
            <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-border bg-muted/80 dark:border-white/10 dark:bg-black/40 p-2.5 font-mono text-[10px] leading-relaxed text-foreground/85 whitespace-pre-wrap break-all">
              {error.rawDetails}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};

export default AiErrorCard;
