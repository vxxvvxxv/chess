import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useState } from "react";

import useI18n from "@/hooks/use-i18n";
import useOpeningExplorer from "@/hooks/use-opening-explorer";
import { EXPLORER_SOURCES, formatCompactCount } from "@/lib/opening-explorer";
import { getStoredLichessToken, saveLichessToken } from "@/lib/settings";

const formatGameResult = (winner) => {
  if (winner === "white") return "1-0";
  if (winner === "black") return "0-1";
  return "½-½";
};

/**
 * Collapsible Lichess Opening Explorer widget (0 AI tokens).
 * Follows the currently displayed board FEN (live game, review, OR variation preview)
 * and lets the user click any master move to walk deeper into theory on the board.
 */
const OpeningExplorerPanel = ({ displayFen, onPlayMove }) => {
  const { t } = useI18n();
  const [tokenDraft, setTokenDraft] = useState(() => getStoredLichessToken());
  const {
    isOpen,
    toggleOpen,
    source,
    setSource,
    status,
    data,
    errorCode,
    retry,
  } = useOpeningExplorer(displayFen);

  const openingLabel = data?.opening?.name
    ? data.opening.eco
      ? `${data.opening.eco} · ${data.opening.name}`
      : data.opening.name
    : null;

  return (
    <div className="border-b border-border bg-card/80">
      {/* Collapsible header bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={isOpen}
          className="flex flex-1 min-w-0 items-center gap-1.5 text-left text-xs font-medium text-foreground/90 hover:text-foreground transition-colors"
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="truncate">{t("explorer.title")}</span>
          {!isOpen && openingLabel && (
            <span className="ml-1 truncate text-[11px] font-normal text-muted-foreground">
              {openingLabel}
            </span>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {isOpen && status === "loading" && (
            <Loader2 className="h-3 w-3 animate-spin text-emerald-600 dark:text-emerald-400" />
          )}
          {isOpen && (
            <div
              role="group"
              aria-label={t("explorer.sourceLabel")}
              className="inline-flex rounded-md border border-border bg-background/70 p-0.5 text-[10px]"
            >
              <button
                type="button"
                onClick={() => setSource(EXPLORER_SOURCES.MASTERS)}
                aria-pressed={source === EXPLORER_SOURCES.MASTERS}
                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                  source === EXPLORER_SOURCES.MASTERS
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("explorer.masters")}
              </button>
              <button
                type="button"
                onClick={() => setSource(EXPLORER_SOURCES.LICHESS)}
                aria-pressed={source === EXPLORER_SOURCES.LICHESS}
                className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                  source === EXPLORER_SOURCES.LICHESS
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("explorer.lichess")}
              </button>
            </div>
          )}
          {!isOpen && (
            <span className="text-[10px] text-muted-foreground">
              {t("explorer.zeroTokens")}
            </span>
          )}
        </div>
      </div>

      {/* Expanded content */}
      {isOpen && (
        <div className="px-3 pb-2.5 pt-1 space-y-2 max-h-56 overflow-y-auto border-t border-border/50 text-xs">
          {openingLabel && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span
                className="truncate font-medium text-emerald-700 dark:text-emerald-300/90"
                title={openingLabel}
              >
                {openingLabel}
              </span>
              {data?.totalGames > 0 && (
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                  {t("explorer.gamesCount", {
                    n: formatCompactCount(data.totalGames),
                  })}
                </span>
              )}
            </div>
          )}

          {status === "error" && errorCode === "auth_required" && (
            <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-500/35 dark:bg-amber-950/25 dark:text-amber-200">
              <div className="flex items-start gap-1.5 leading-snug">
                <KeyRound className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
                <div>
                  <p>{t("explorer.authRequired")}</p>
                  <a
                    href="https://lichess.org/account/oauth/token"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 mt-1 text-emerald-700 dark:text-emerald-300 underline underline-offset-2 hover:text-emerald-900 dark:hover:text-emerald-200 font-medium"
                  >
                    {t("explorer.getTokenLink")}
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveLichessToken(tokenDraft);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="password"
                  value={tokenDraft}
                  onChange={(e) => setTokenDraft(e.target.value)}
                  placeholder={t("explorer.tokenPlaceholder")}
                  className="flex-1 min-w-0 h-7 rounded border border-input bg-background px-2 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button
                  type="submit"
                  disabled={!tokenDraft.trim()}
                  className="h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[11px] font-semibold transition-colors shrink-0"
                >
                  {t("common.save")}
                </button>
              </form>
            </div>
          )}

          {status === "error" && errorCode !== "auth_required" && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/20 dark:text-amber-200">
              <span>
                {errorCode === "rate_limited"
                  ? t("explorer.rateLimited")
                  : t("explorer.error")}
              </span>
              <button
                type="button"
                onClick={retry}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-200/80 hover:bg-amber-300/80 text-amber-950 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 dark:text-amber-200 transition-colors shrink-0"
              >
                <RefreshCw className="h-3 w-3" />
                {t("common.retry")}
              </button>
            </div>
          )}

          {status === "loading" && !data && (
            <div className="py-2 text-center text-[11px] text-muted-foreground">
              {t("explorer.loading")}
            </div>
          )}

          {status !== "error" && data && data.moves.length === 0 && (
            <div className="rounded-md bg-secondary/40 px-2.5 py-2 text-[11px] text-muted-foreground">
              {t("explorer.outOfBook")}
            </div>
          )}

          {data && data.moves.length > 0 && (
            <div className="space-y-1">
              {data.moves.map((move) => (
                <button
                  key={move.uci || move.san}
                  type="button"
                  onClick={() => onPlayMove?.(move.san)}
                  title={t("explorer.playMoveTitle", { move: move.san })}
                  className="w-full grid grid-cols-[54px_52px_1fr] items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-accent/70 transition-colors group"
                >
                  <span className="font-mono font-semibold text-foreground group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors">
                    {move.san}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums text-right">
                    {formatCompactCount(move.total)}
                  </span>
                  <div
                    className="flex h-4 w-full overflow-hidden rounded-sm border border-border/60 text-[9px] font-semibold tabular-nums"
                    title={t("explorer.winrateTitle", {
                      w: move.whitePct,
                      d: move.drawPct,
                      b: move.blackPct,
                    })}
                  >
                    {move.whitePct > 0 && (
                      <span
                        style={{ width: `${move.whitePct}%` }}
                        className="flex items-center justify-center bg-zinc-200 text-zinc-900 truncate px-0.5"
                      >
                        {move.whitePct >= 18 ? `${move.whitePct}%` : ""}
                      </span>
                    )}
                    {move.drawPct > 0 && (
                      <span
                        style={{ width: `${move.drawPct}%` }}
                        className="flex items-center justify-center bg-zinc-500 text-zinc-50 truncate px-0.5"
                      >
                        {move.drawPct >= 18 ? `${move.drawPct}%` : ""}
                      </span>
                    )}
                    {move.blackPct > 0 && (
                      <span
                        style={{ width: `${move.blackPct}%` }}
                        className="flex items-center justify-center bg-zinc-800 text-zinc-100 truncate px-0.5"
                      >
                        {move.blackPct >= 18 ? `${move.blackPct}%` : ""}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {data && data.topGames.length > 0 && (
            <div className="pt-1 border-t border-border/40 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t("explorer.topGames")}
              </div>
              {data.topGames.map((game) => (
                <a
                  key={game.id}
                  href={game.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-accent/60 hover:text-foreground transition-colors"
                >
                  <span className="truncate">
                    {game.whiteName}
                    {game.whiteRating ? ` (${game.whiteRating})` : ""} —{" "}
                    {game.blackName}
                    {game.blackRating ? ` (${game.blackRating})` : ""}
                    {game.year ? `, ${game.year}` : ""}
                  </span>
                  <span className="inline-flex items-center gap-1 shrink-0 font-mono text-[10px] text-foreground/80">
                    {formatGameResult(game.winner)}
                    <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default OpeningExplorerPanel;
