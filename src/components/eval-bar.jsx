import useI18n from "@/hooks/use-i18n";
import { getEvalBarState } from "@/lib/eval-bar";

/**
 * Vertical evaluation bar placed against the left edge of the board
 * (lichess / chess.com style). White fills from the bottom when the board
 * is seen from White's side; flipped together with the board otherwise.
 * The number sits at the edge of the side that is better.
 */
const EvalBar = ({ score, orientation = "white", height, width = 30 }) => {
  const { t } = useI18n();
  const { whitePercent, label, leader } = getEvalBarState(score);
  const whiteAtBottom = orientation !== "black";
  // Label at the leader's edge; unknown eval → White's edge (neutral look).
  const labelAtBottom =
    (leader ?? "w") === "w" ? whiteAtBottom : !whiteAtBottom;
  const labelOnWhite = (leader ?? "w") === "w";
  const narrow = width < 24;
  const isLongLabel = label.length >= 5;

  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-sm border border-border bg-[#403d39] shadow-lg"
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
      {/* Centre line (0.0) */}
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-neutral-500/60" />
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
