import useI18n from "@/hooks/use-i18n";
import { getEvalBarState } from "@/lib/eval-bar";

/**
 * Vertical evaluation bar placed against the left edge of the board
 * (lichess / chess.com style). White fills from the bottom when the board
 * is seen from White's side; flipped together with the board otherwise.
 * The number sits at the edge of the side that is better.
 */
// Pawn advantage guide ticks (±1..±4 pawns along the ±5 pawn scale).
const PAWN_TICKS = [-4, -3, -2, -1, 1, 2, 3, 4];

const EvalBar = ({ score, orientation = "white", height, width = 38 }) => {
  const { t } = useI18n();
  const { whitePercent, label, leader } = getEvalBarState(score);
  const whiteAtBottom = orientation !== "black";
  // Label at the leader's edge; unknown eval → White's edge (neutral look).
  const labelAtBottom =
    (leader ?? "w") === "w" ? whiteAtBottom : !whiteAtBottom;
  const labelOnWhite = (leader ?? "w") === "w";
  const narrow = width < 28;
  const isLongLabel = label.length >= 5;

  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-sm border border-stone-400/70 dark:border-border bg-[#403d39] shadow-sm dark:shadow-lg"
      style={{ width, height }}
      role="meter"
      aria-label={t("sidebar.evaluation")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={whitePercent}
      aria-valuetext={label}
      title={`${t("sidebar.evaluation")}: ${label}`}
    >
      <div
        className={`absolute inset-x-0 bg-[#f1f1ef] transition-[height] duration-700 ease-out ${
          whiteAtBottom ? "bottom-0" : "top-0"
        }`}
        style={{ height: `${whitePercent}%` }}
      />
      {/* Pawn guide ticks (±1, ±2, ±3, ±4) */}
      {PAWN_TICKS.map((pawns) => {
        // Matches getEvalBarState: whitePercent = 50 + (pawns / 5) * 45
        const whitePos = 50 + (pawns / 5) * 45;
        const topPct = whiteAtBottom ? 100 - whitePos : whitePos;
        const isOverWhite = whiteAtBottom
          ? 100 - topPct < whitePercent
          : topPct < whitePercent;
        return (
          <div
            key={pawns}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -translate-y-1/2 flex items-center"
            style={{ top: `${topPct}%` }}
          >
            <div
              className={`h-px flex-1 ${
                isOverWhite ? "bg-[#403d39]/22" : "bg-[#f1f1ef]/20"
              }`}
            />
            {!narrow && (
              <span
                className={`px-0.5 text-[8px] font-mono leading-none select-none ${
                  isOverWhite ? "text-[#403d39]/45" : "text-[#f1f1ef]/40"
                }`}
              >
                {Math.abs(pawns)}
              </span>
            )}
          </div>
        );
      })}
      {/* Centre line (0.0) */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-neutral-500/70" />
      <span
        className={`absolute inset-x-0 text-center font-extrabold tabular-nums leading-none select-none ${
          narrow
            ? "text-[9px] tracking-tighter"
            : isLongLabel
              ? "text-[10px] tracking-tighter"
              : "text-[12px] tracking-tight"
        } ${labelAtBottom ? "bottom-1.5" : "top-1.5"} ${
          labelOnWhite ? "text-[#403d39]" : "text-[#f1f1ef]"
        }`}
      >
        {narrow ? label.replace(/^[+-]/, "") : label}
      </span>
    </div>
  );
};

export default EvalBar;
