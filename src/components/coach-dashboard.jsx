import {
  Trophy,
  Target,
  TrendingUp,
  Download,
  Upload,
  Trash2,
  Play,
  Flame,
  ShieldAlert,
  History,
  X,
  ChevronLeft,
  CheckCircle2,
  AlertCircle,
  BookOpen,
} from "lucide-react";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import useI18n from "@/hooks/use-i18n";
import {
  computeGameSummary,
  computeWeaknessProfile,
} from "@/lib/coach-analytics";
import {
  downloadCoachBackup,
  exportCoachBackup,
  importCoachBackup,
  parseBackupJsonText,
} from "@/lib/coach-backup";
import {
  deleteGameStat,
  listBlunders,
  listGameStats,
} from "@/lib/db";
import { isDueForReview, sortBlundersForReview } from "@/lib/srs";

export const COACH_DATA_UPDATED_EVENT = "chess-coach-data-updated";

export const notifyCoachDataUpdated = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new window.CustomEvent(COACH_DATA_UPDATED_EVENT));
  }
};

// ── ELO Trend Sparkline SVG ───────────────────────────────────────────────────
const EloTrendChart = ({ history = [], t }) => {
  if (!history || history.length < 2) return null;
  const W = 420;
  const H = 96;
  const PAD_X = 12;
  const PAD_Y = 14;

  const elos = history.map((h) => h.estimatedElo);
  const minElo = Math.max(200, Math.min(...elos) - 100);
  const maxElo = Math.min(2900, Math.max(...elos) + 100);
  const span = Math.max(100, maxElo - minElo);

  const pts = history.map((h, i) => {
    const x =
      PAD_X +
      (i / Math.max(1, history.length - 1)) * (W - PAD_X * 2);
    const y =
      PAD_Y + ((maxElo - h.estimatedElo) / span) * (H - PAD_Y * 2);
    return { x, y, ...h };
  });

  const polyline = pts.map((p) => `${p.x},${p.y}`).join(" ");
  const area = [
    `${pts[0].x},${H - PAD_Y}`,
    ...pts.map((p) => `${p.x},${p.y}`),
    `${pts[pts.length - 1].x},${H - PAD_Y}`,
  ].join(" ");

  return (
    <div className="rounded-xl border border-border bg-secondary/20 p-3">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <TrendingUp className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
          {t("coach.eloTrend")}
        </span>
        <span className="text-[11px] font-mono text-muted-foreground">
          {Math.min(...elos)} – {Math.max(...elos)} ELO
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-22 overflow-visible"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="eloAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <polygon points={area} fill="url(#eloAreaGrad)" />
        <polyline
          points={polyline}
          fill="none"
          stroke="#06b6d4"
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {pts.map((p) => (
          <circle
            key={p.id}
            cx={p.x}
            cy={p.y}
            r="3.2"
            fill={
              p.result === "win"
                ? "#22c55e"
                : p.result === "loss"
                  ? "#ef4444"
                  : "#06b6d4"
            }
          >
            <title>
              ~{p.estimatedElo} ELO
              {Number.isFinite(p.accuracy) ? ` (${p.accuracy}%)` : ""}
            </title>
          </circle>
        ))}
      </svg>
    </div>
  );
};

// ── Phase Accuracy Row ────────────────────────────────────────────────────────
const PhaseBar = ({ label, value }) => {
  const pct = Number.isFinite(value) ? value : 0;
  const color =
    !Number.isFinite(value)
      ? "bg-muted-foreground/20"
      : value >= 80
        ? "bg-emerald-500"
        : value >= 60
          ? "bg-yellow-500"
          : "bg-red-500";
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-semibold tabular-nums">
          {Number.isFinite(value) ? `${value}%` : "—"}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

// ── Main CoachDashboard ───────────────────────────────────────────────────────
const CoachDashboard = ({
  mode = "modal", // "modal" | "embedded"
  open = true,
  onClose = null,
  onBack = null,
  onStartBlunderDrill = null, // (blundersList, title) => void
  onLoadPgnGame = null, // (pgn, stat) => void
}) => {
  const { lang, t } = useI18n();
  const [gameStats, setGameStats] = useState([]);
  const [blunders, setBlunders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [resultFilter, setResultFilter] = useState("all"); // all | win | draw | loss
  const [activeTab, setActiveTab] = useState("overview"); // overview | history | backup
  const [importMode, setImportMode] = useState("merge"); // merge | replace
  const [backupStatus, setBackupStatus] = useState(null); // { type: "ok"|"err", text }
  const fileInputRef = useRef(null);

  const loadData = useCallback(async () => {
    try {
      const [stats, vault] = await Promise.all([
        listGameStats(),
        listBlunders(),
      ]);
      setGameStats(stats || []);
      setBlunders(vault || []);
    } catch (error) {
      console.error("Failed to load coach dashboard data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === "modal" && !open) return;
    loadData();
    const handler = () => loadData();
    window.addEventListener(COACH_DATA_UPDATED_EVENT, handler);
    return () => window.removeEventListener(COACH_DATA_UPDATED_EVENT, handler);
  }, [mode, open, loadData]);

  const summary = useMemo(() => computeGameSummary(gameStats), [gameStats]);
  const weaknesses = useMemo(
    () => computeWeaknessProfile(blunders),
    [blunders],
  );

  const filteredGames = useMemo(() => {
    if (resultFilter === "all") return gameStats;
    return gameStats.filter((g) => g.result === resultFilter);
  }, [gameStats, resultFilter]);

  if (mode === "modal" && !open) return null;

  const handleDrillDue = () => {
    const now = Date.now();
    const due = sortBlundersForReview(
      blunders.filter((b) => isDueForReview(b, now)),
      now,
    );
    const list = due.length > 0 ? due : sortBlundersForReview(blunders, now);
    if (list.length === 0) return;
    onStartBlunderDrill?.(
      list.slice(0, 15),
      due.length > 0 ? t("coach.drillDueTitle") : t("coach.drillAllTitle"),
    );
  };

  const handleDrillTheme = (theme) => {
    const subset = sortBlundersForReview(
      blunders.filter((b) => (b.primaryTheme || "positional_collapse") === theme),
    );
    if (subset.length === 0) return;
    onStartBlunderDrill?.(subset.slice(0, 15), t(`coach.theme.${theme}`));
  };

  const handleDeleteStat = async (id) => {
    await deleteGameStat(id);
    notifyCoachDataUpdated();
    loadData();
  };

  const handleExport = async () => {
    try {
      const backup = await exportCoachBackup();
      const filename = downloadCoachBackup(backup);
      const msg = t("coach.exportSuccess", {
        file: filename,
        games: backup.data.gameStats.length,
        blunders: backup.data.blunders.length,
      });
      setBackupStatus({ type: "ok", text: msg });
      toast.success(msg);
    } catch (error) {
      const msg = error instanceof Error ? error.message : t("coach.exportError");
      setBackupStatus({ type: "err", text: msg });
      toast.error(msg);
    }
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJsonText(text);
      if (!parsed.ok) {
        setBackupStatus({ type: "err", text: parsed.error });
        toast.error(parsed.error);
        return;
      }
      const res = await importCoachBackup(parsed.backup, { mode: importMode });
      if (!res.ok) {
        setBackupStatus({ type: "err", text: res.error });
        toast.error(res.error);
        return;
      }
      const msg = t("coach.importSuccess", {
        games: res.counts.gameStats,
        saved: res.counts.games,
        blunders: res.counts.blunders,
      });
      setBackupStatus({ type: "ok", text: msg });
      toast.success(msg);
      notifyCoachDataUpdated();
      await loadData();
    } catch (error) {
      const msg = error instanceof Error ? error.message : t("coach.importError");
      setBackupStatus({ type: "err", text: msg });
      toast.error(msg);
    }
  };

  const formatDate = (ts) => {
    if (!ts) return "—";
    try {
      return new Intl.DateTimeFormat(lang === "ru" ? "ru-RU" : "en-US", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(ts));
    } catch {
      return "";
    }
  };

  const isEmbedded = mode === "embedded";

  const content = (
    <div
      className={
        isEmbedded
          ? "flex flex-col h-full min-h-0 bg-card"
          : "bg-card border border-border rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {isEmbedded && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-secondary"
              aria-label={t("common.prev")}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <Trophy className="w-4 h-4 text-primary shrink-0" />
          <h2 className="text-sm sm:text-base font-bold truncate">
            {t("coach.title")}
          </h2>
        </div>

        {!isEmbedded && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="text-muted-foreground hover:text-foreground p-1.5 rounded-md hover:bg-secondary"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex items-center border-b border-border px-3 shrink-0 gap-1">
        {[
          { id: "overview", label: t("coach.tabOverview"), icon: TrendingUp },
          {
            id: "history",
            label: `${t("coach.tabHistory")} (${gameStats.length})`,
            icon: History,
          },
          { id: "backup", label: t("coach.tabBackup"), icon: Download },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {loading ? (
          <div className="text-center py-10 text-xs text-muted-foreground">
            {t("coach.loading")}
          </div>
        ) : activeTab === "overview" ? (
          <>
            {/* Top KPI Grid */}
            <div
              className={`grid gap-3 ${
                isEmbedded ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-3"
              }`}
            >
              {/* W/L/D Card */}
              <div className="rounded-xl border border-border bg-secondary/20 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                    {t("coach.record")}
                  </span>
                  {summary.currentStreak.count >= 2 && (
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        summary.currentStreak.type === "win"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400"
                          : "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400"
                      }`}
                    >
                      <Flame className="w-3 h-3" />
                      {summary.currentStreak.count}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {summary.wins}
                  </span>
                  <span className="text-xs text-muted-foreground">/</span>
                  <span className="text-xl font-extrabold tabular-nums text-muted-foreground">
                    {summary.draws}
                  </span>
                  <span className="text-xs text-muted-foreground">/</span>
                  <span className="text-xl font-extrabold tabular-nums text-red-600 dark:text-red-400">
                    {summary.losses}
                  </span>
                  <span className="ml-auto text-xs font-semibold tabular-nums text-foreground">
                    {summary.winRate}%
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/60">
                  <span>
                    ♔ {summary.asWhite.wins}–{summary.asWhite.draws}–
                    {summary.asWhite.losses}
                  </span>
                  <span>
                    ♚ {summary.asBlack.wins}–{summary.asBlack.draws}–
                    {summary.asBlack.losses}
                  </span>
                </div>
              </div>

              {/* Performance / ELO Card */}
              <div className="rounded-xl border border-border bg-secondary/20 p-3.5 space-y-2">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                  {t("coach.ratingAndAccuracy")}
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold tabular-nums text-cyan-700 dark:text-cyan-400">
                    {summary.latestElo ? `~${summary.latestElo}` : "—"}
                  </span>
                  <span className="text-xs text-muted-foreground">ELO</span>
                  {Number.isFinite(summary.eloDelta) && summary.eloDelta !== 0 && (
                    <span
                      className={`ml-auto text-xs font-bold tabular-nums ${
                        summary.eloDelta > 0
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {summary.eloDelta > 0
                        ? `+${summary.eloDelta}`
                        : summary.eloDelta}
                    </span>
                  )}
                </div>
                <div className="flex justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/60">
                  <span>
                    {t("coach.avgAccuracy")}:{" "}
                    <strong className="text-foreground">
                      {summary.avgAccuracy !== null ? `${summary.avgAccuracy}%` : "—"}
                    </strong>
                  </span>
                  <span>
                    {t("coach.bestStreak")}:{" "}
                    <strong className="text-foreground">
                      {summary.bestWinStreak}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Blunder Vault / Daily Workout Card */}
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 flex flex-col justify-between gap-2">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase tracking-wider text-primary font-semibold flex items-center gap-1">
                      <Target className="w-3.5 h-3.5" />
                      {t("coach.blunderVault")}
                    </span>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {weaknesses.masteredCount}/{weaknesses.total}{" "}
                      {t("coach.masteredShort")}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {weaknesses.dueCount > 0
                      ? t("coach.dueSummary", { n: weaknesses.dueCount })
                      : weaknesses.total > 0
                        ? t("coach.allCaughtUp")
                        : t("coach.noBlundersYet")}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={weaknesses.total === 0}
                  onClick={handleDrillDue}
                  className="w-full text-xs gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  {weaknesses.dueCount > 0
                    ? t("coach.trainDueBtn", { n: weaknesses.dueCount })
                    : t("coach.trainAllBtn", { n: weaknesses.total })}
                </Button>
              </div>
            </div>

            {/* ELO Trend Sparkline */}
            <EloTrendChart history={summary.eloHistory} t={t} />

            {/* Phase Accuracy + Weakness Radar */}
            <div
              className={`grid gap-3 ${
                isEmbedded ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
              }`}
            >
              {/* Phase Accuracy */}
              <div className="rounded-xl border border-border bg-secondary/20 p-3.5 space-y-2.5">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-primary" />
                  {t("coach.phaseAccuracy")}
                </span>
                <PhaseBar
                  label={t("coach.phaseOpening")}
                  value={summary.phaseAccuracy.opening}
                />
                <PhaseBar
                  label={t("coach.phaseMiddlegame")}
                  value={summary.phaseAccuracy.middlegame}
                />
                <PhaseBar
                  label={t("coach.phaseEndgame")}
                  value={summary.phaseAccuracy.endgame}
                />
              </div>

              {/* Weakness Radar */}
              <div className="rounded-xl border border-border bg-secondary/20 p-3.5 space-y-2.5">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  {t("coach.weaknesses")}
                </span>
                {weaknesses.byTheme.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-3">
                    {t("coach.weaknessesEmpty")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {weaknesses.byTheme.slice(0, 6).map((item) => (
                      <div key={item.theme} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium">
                            {t(`coach.theme.${item.theme}`)}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] font-mono text-muted-foreground">
                              {item.count} ({item.pct}%)
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDrillTheme(item.theme)}
                              className="text-[10px] font-semibold text-primary hover:underline"
                            >
                              {t("coach.drillThemeBtn")}
                            </button>
                          </div>
                        </div>
                        <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                          <div
                            className="h-full rounded-full bg-amber-500/80"
                            style={{ width: `${Math.max(8, item.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : activeTab === "history" ? (
          <div className="space-y-3">
            {/* Filter pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: "all", label: `${t("coach.filterAll")} (${gameStats.length})` },
                { id: "win", label: `${t("coach.filterWins")} (${summary.wins})` },
                { id: "draw", label: `${t("coach.filterDraws")} (${summary.draws})` },
                { id: "loss", label: `${t("coach.filterLosses")} (${summary.losses})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setResultFilter(f.id)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                    resultFilter === f.id
                      ? "bg-primary/15 border-primary text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredGames.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                {t("coach.historyEmpty")}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredGames.map((g) => {
                  const resBadge =
                    g.result === "win"
                      ? "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30"
                      : g.result === "loss"
                        ? "bg-red-100 text-red-700 border-red-300 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30"
                        : g.result === "draw"
                          ? "bg-secondary text-muted-foreground border-border"
                          : "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30";
                  const resLabel =
                    g.result === "win"
                      ? t("coach.resultWin")
                      : g.result === "loss"
                        ? t("coach.resultLoss")
                        : g.result === "draw"
                          ? t("coach.resultDraw")
                          : t("coach.resultAnalyzed");
                  return (
                    <div
                      key={g.id}
                      className="rounded-xl border border-border bg-secondary/15 p-3 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${resBadge}`}
                          >
                            {resLabel}
                          </span>
                          <span className="text-xs font-semibold">
                            {g.playerColor === "b" || g.playerColor === "black"
                              ? "♚"
                              : "♔"}{" "}
                            {g.openingName ||
                              (g.eco ? `ECO ${g.eco}` : t("coach.casualGame"))}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            · {formatDate(g.timestamp)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-muted-foreground flex-wrap">
                          {Number.isFinite(g.accuracy) && (
                            <span>
                              {t("report.accuracy")}:{" "}
                              <strong className="text-foreground">
                                {g.accuracy}%
                              </strong>
                            </span>
                          )}
                          {Number.isFinite(g.estimatedElo) && (
                            <span className="text-cyan-700 dark:text-cyan-400 font-semibold">
                              ~{g.estimatedElo} ELO
                            </span>
                          )}
                          {Number.isFinite(g.movesCount) && (
                            <span>
                              {t("coach.movesShort", { n: g.movesCount })}
                            </span>
                          )}
                          {Number.isFinite(g.blundersCount) &&
                            g.blundersCount > 0 && (
                              <span className="text-red-600 dark:text-red-400">
                                {t("coach.blundersShort", {
                                  n: g.blundersCount,
                                })}
                              </span>
                            )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {g.pgn && typeof onLoadPgnGame === "function" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => {
                              onLoadPgnGame(g.pgn, g);
                              if (!isEmbedded) onClose?.();
                            }}
                          >
                            {t("coach.openGame")}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-red-400"
                          aria-label={t("coach.deleteGame")}
                          onClick={() => handleDeleteStat(g.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Backup & Transfer tab */
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-primary" />
                  {t("coach.exportTitle")}
                </h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {t("coach.exportDesc")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                <span className="px-2 py-0.5 rounded bg-secondary">
                  {t("coach.tabHistory")}: {gameStats.length}
                </span>
                <span className="px-2 py-0.5 rounded bg-secondary">
                  {t("coach.blunderVault")}: {blunders.length}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleExport}
                className="gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                {t("coach.exportBtn")}
              </Button>
            </div>

            <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  {t("coach.importTitle")}
                </h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {t("coach.importDesc")}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setImportMode("merge")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    importMode === "merge"
                      ? "bg-primary/15 border-primary text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("coach.importModeMerge")}
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode("replace")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    importMode === "replace"
                      ? "bg-red-100 border-red-400 text-red-800 dark:bg-red-500/15 dark:border-red-500/60 dark:text-red-300"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("coach.importModeReplace")}
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                className="gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                {t("coach.importBtn")}
              </Button>
            </div>

            {backupStatus && (
              <div
                className={`rounded-xl border p-3 text-xs flex items-center gap-2 ${
                  backupStatus.type === "ok"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : "border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
                }`}
              >
                {backupStatus.type === "ok" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{backupStatus.text}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (isEmbedded) return content;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/80 backdrop-blur-sm p-3 sm:p-5 animate-in fade-in duration-200">
      {content}
    </div>
  );
};

export default CoachDashboard;
