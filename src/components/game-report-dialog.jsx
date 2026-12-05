import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import useI18n from "@/hooks/use-i18n";
import { translateQuality } from "@/lib/i18n";

const QUALITY_ORDER = [
  "Brilliant",
  "Best",
  "Excellent",
  "Good",
  "Inaccuracy",
  "Mistake",
  "Blunder",
];

// ── Eval Graph ────────────────────────────────────────────────────────────────
/**
 *
 */
const EvalGraph = ({ evalHistory, onJumpToMove, t }) => {
  if (!evalHistory || evalHistory.length < 2) return null;

  const W = 600;
  const H = 100;
  const PAD = 4;
  const inner_h = H - PAD * 2;
  const inner_w = W - PAD * 2;

  const n = evalHistory.length;
  const pts = evalHistory.map((e, index) => {
    const x = PAD + (index / (n - 1)) * inner_w;
    const y = PAD + ((10 - e.score) / 20) * inner_h; // 10 = top, -10 = bottom
    return { x, y, ...e };
  });

  const polyline = pts.map((p) => `${p.x},${p.y}`).join(" ");

  // White fill: polygon from line to top
  const whiteFill = [
    `${pts[0].x},${PAD + inner_h / 2}`,
    ...pts.map((p) => `${p.x},${p.y}`),
    `${pts[pts.length - 1].x},${PAD + inner_h / 2}`,
  ].join(" ");

  // Black fill: polygon from line to bottom
  const blackFill = [
    `${pts[0].x},${PAD + inner_h / 2}`,
    ...pts.map((p) => `${p.x},${p.y}`),
    `${pts[pts.length - 1].x},${PAD + inner_h / 2}`,
  ].join(" ");

  const midY = PAD + inner_h / 2;

  return (
    <div className="w-full">
      <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-1">
        {t("report.evalGraph")}
      </p>
      <div className="relative rounded overflow-hidden bg-zinc-200/80 dark:bg-black/30 border border-border">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          style={{ height: 90 }}
          preserveAspectRatio="none"
        >
          {/* Background */}
          <rect x={0} y={0} width={W} height={H} fill="transparent" />

          {/* White-advantage region (above midline) */}
          <clipPath id="whiteClip">
            <rect x={0} y={0} width={W} height={midY} />
          </clipPath>
          <polygon
            points={whiteFill}
            className="fill-white/85 dark:fill-white/15"
            clipPath="url(#whiteClip)"
          />

          {/* Black-advantage region (below midline) */}
          <clipPath id="blackClip">
            <rect x={0} y={midY} width={W} height={H - midY} />
          </clipPath>
          <polygon
            points={blackFill}
            className="fill-zinc-900/30 dark:fill-black/35"
            clipPath="url(#blackClip)"
          />

          {/* Midline */}
          <line
            x1={PAD}
            y1={midY}
            x2={W - PAD}
            y2={midY}
            className="stroke-zinc-500/45 dark:stroke-white/25"
            strokeWidth={1}
          />

          {/* Eval line */}
          <polyline
            points={polyline}
            fill="none"
            stroke="#22c55e"
            strokeWidth={1.8}
            strokeLinejoin="round"
          />

          {/* Clickable hover areas */}
          {pts.map((p, index) => (
            <circle
              key={index}
              cx={p.x}
              cy={p.y}
              r={6}
              fill="transparent"
              className="cursor-pointer"
              onClick={() => onJumpToMove && onJumpToMove(index - 1)}
            >
              <title>
                {p.label}
                {p.score !== null
                  ? ` (${p.score > 0 ? "+" : ""}${p.score?.toFixed(1)})`
                  : ""}
              </title>
            </circle>
          ))}
        </svg>
        <div className="absolute bottom-0 left-0 right-0 flex justify-between px-1 pb-0.5">
          <span className="text-[9px] text-zinc-700 dark:text-white/50">{t("common.white")}</span>
          <span className="text-[9px] text-zinc-700 dark:text-white/50">{t("common.black")}</span>
        </div>
      </div>
      <p className="text-[9px] text-muted-foreground mt-1 text-center">
        {t("report.clickPoint")}
      </p>
    </div>
  );
};

// ── Accuracy Ring ─────────────────────────────────────────────────────────────
/**
 *
 */
const AccuracyRing = ({ accuracy, label, estimatedElo = null, acpl = null, t }) => {
  const r = 30;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - accuracy / 100);
  const color =
    accuracy >= 80
      ? "#10b981"
      : accuracy >= 60
        ? "#22c55e"
        : accuracy >= 45
          ? "#eab308"
          : "#ef4444";

  return (
    <div className="flex flex-col items-center gap-1">
      <svg width="80" height="80" viewBox="0 0 80 80">
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          stroke="currentColor"
          className="text-border"
          strokeWidth="6"
        />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform="rotate(-90 40 40)"
          style={{ transition: "stroke-dashoffset 0.8s ease" }}
        />
        <text
          x="40"
          y="44"
          textAnchor="middle"
          fontSize="16"
          fontWeight="700"
          className="fill-foreground"
        >
          {accuracy}%
        </text>
      </svg>
      <span className="text-xs font-semibold text-muted-foreground">
        {label}
      </span>
      {Number.isFinite(estimatedElo) && (
        <span
          className="inline-flex items-center rounded-full border border-cyan-600/35 bg-cyan-500/10 px-2 py-0.5 text-xs font-bold tabular-nums text-cyan-800 dark:border-cyan-500/35 dark:bg-cyan-500/15 dark:text-cyan-300"
          title={t?.("report.estimatedEloHint")}
        >
          ~{estimatedElo} ELO
        </span>
      )}
      {Number.isFinite(acpl) && (
        <span
          className="text-[10px] text-muted-foreground tabular-nums cursor-help underline decoration-dotted decoration-muted-foreground/50 underline-offset-2"
          title={t?.("report.acplHint")}
        >
          {t?.("report.acplLabel", { pawns: (acpl / 100).toFixed(2) })}
        </span>
      )}
    </div>
  );
};

// ── Quality breakdown bar ─────────────────────────────────────────────────────
/**
 *
 */
const QualityRow = ({ label, count, emoji, color, total }) => {
  if (!count) return null;
  const pct = total > 0 ? (count / total) * 100 : 0;
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-4 text-center">{emoji}</span>
      <span className="w-16 text-muted-foreground truncate">{label}</span>
      <div className="flex-1 h-1.5 bg-muted dark:bg-white/5 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <span className="w-4 text-right font-mono text-foreground">{count}</span>
    </div>
  );
};

// ── Main Dialog ───────────────────────────────────────────────────────────────
/**
 *
 */
export default function GameReportDialog({
  open,
  onOpenChange,
  report,
  moveHistory = [],
  onJumpToMove,
  onReviewBlunders,
  onOpenCoachDashboard,
}) {
  const { lang, t } = useI18n();
  if (!report) return null;

  const {
    white,
    black,
    evalHistory,
    criticalMoveIdx,
    moveSummary,
    blunders = [],
    playerBlunders,
  } = report;
  const reviewableBlunders =
    Array.isArray(playerBlunders) && playerBlunders.length > 0
      ? playerBlunders
      : blunders;

  const whiteTotalMoves = moveHistory.filter(
    (_, index) => index % 2 === 0,
  ).length;
  const blackTotalMoves = moveHistory.filter(
    (_, index) => index % 2 !== 0,
  ).length;
  const criticalMove =
    criticalMoveIdx >= 0 ? moveSummary[criticalMoveIdx] : null;

  const QUALITY_META = {
    Brilliant: { emoji: "💎", bar: "#1baca6" },
    Best: { emoji: "⭐", bar: "#81b64c" },
    Excellent: { emoji: "✨", bar: "#10b981" },
    Good: { emoji: "👍", bar: "#22c55e" },
    Inaccuracy: { emoji: "⚠️", bar: "#eab308" },
    Mistake: { emoji: "❌", bar: "#f97316" },
    Blunder: { emoji: "💥", bar: "#ef4444" },
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold flex items-center gap-2">
            {t("report.title")}
            <span className="text-xs font-normal text-muted-foreground ml-auto">
              {t("report.movesAnalyzed", { n: moveHistory.length })}
            </span>
          </DialogTitle>
        </DialogHeader>

        {/* Accuracy rings + Estimated ELO */}
        <div className="flex justify-around py-2">
          <AccuracyRing
            accuracy={white.accuracy}
            estimatedElo={white.estimatedElo}
            acpl={white.acpl}
            label={t("common.white")}
            t={t}
          />
          <div className="flex flex-col items-center justify-center gap-1">
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
              {t("report.accuracy")}
            </span>
            <div className="w-px h-12 bg-border" />
            <span className="text-[10px] uppercase tracking-widest text-cyan-700 dark:text-cyan-400/80 font-semibold">
              {t("report.gameRating")}
            </span>
          </div>
          <AccuracyRing
            accuracy={black.accuracy}
            estimatedElo={black.estimatedElo}
            acpl={black.acpl}
            label={t("common.black")}
            t={t}
          />
        </div>

        {/* Quality breakdown */}
        <div className="grid grid-cols-2 gap-4 border border-border rounded-lg p-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
              {t("report.whiteMoves")}
            </p>
            <div className="space-y-1.5">
              {QUALITY_ORDER.map((q) => (
                <QualityRow
                  key={q}
                  label={translateQuality(q, lang)}
                  count={white.counts[q]}
                  emoji={QUALITY_META[q].emoji}
                  color={QUALITY_META[q].bar}
                  total={whiteTotalMoves}
                />
              ))}
            </div>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
              {t("report.blackMoves")}
            </p>
            <div className="space-y-1.5">
              {QUALITY_ORDER.map((q) => (
                <QualityRow
                  key={q}
                  label={translateQuality(q, lang)}
                  count={black.counts[q]}
                  emoji={QUALITY_META[q].emoji}
                  color={QUALITY_META[q].bar}
                  total={blackTotalMoves}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Evaluation graph */}
        <EvalGraph
          evalHistory={evalHistory}
          t={t}
          onJumpToMove={(index) => {
            onJumpToMove && onJumpToMove(index);
            onOpenChange(false);
          }}
        />

        {/* Critical moment */}
        {criticalMove && (
          <div className="border border-orange-500/30 rounded-lg p-3 bg-orange-500/5">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-orange-700 dark:text-orange-400 mb-1">
              {t("report.criticalMoment")}
            </p>
            <p className="text-sm text-foreground">
              <span className="font-bold text-orange-700 dark:text-orange-400">
                {t("report.moveLabel", { num: criticalMove.moveNum })}
                {criticalMove.side === "w" ? "." : "..."} {criticalMove.san}
              </span>{" "}
              — {criticalMove.qualityEmoji}{" "}
              {translateQuality(criticalMove.quality, lang)}
              {criticalMove.cpLost && (
                <span className="text-muted-foreground ml-1">
                  (−{criticalMove.cpLost} cp)
                </span>
              )}
            </p>
            {criticalMove.bestSan && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {t("report.betterWas")}{" "}
                <span className="text-emerald-700 dark:text-green-400 font-semibold">
                  {criticalMove.bestSan}
                </span>
              </p>
            )}
            <button
              onClick={() => {
                onJumpToMove && onJumpToMove(criticalMoveIdx - 1);
                onOpenChange(false);
              }}
              className="mt-1 text-[10px] text-primary underline underline-offset-2"
            >
              {t("report.jumpPosition")}
            </button>
          </div>
        )}

        {/* Footer buttons */}
        <div className="flex flex-wrap justify-between items-center pt-1 gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onJumpToMove && moveSummary?.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onJumpToMove(0);
                  onOpenChange(false);
                }}
              >
                {t("report.stepReview")}
              </Button>
            )}
            {reviewableBlunders.length > 0 ? (
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onReviewBlunders && onReviewBlunders(reviewableBlunders);
                }}
              >
                {t("report.reviewErrors", { n: reviewableBlunders.length })}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("report.cleanGame")}
              </p>
            )}
            {typeof onOpenCoachDashboard === "function" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onOpenCoachDashboard();
                }}
              >
                {t("report.openCoach")}
              </Button>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
