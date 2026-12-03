/**
 * Geometry and label of the vertical eval bar next to the board.
 *
 * Score: null | number (pawns, legacy) | { cp: number|null, mate: number|null }
 * from White's perspective. The bar is clamped to ±5 pawns (mate = full).
 *
 * @returns {{ whitePercent: number, label: string, leader: "w"|"b"|null }}
 *   whitePercent — share of the bar filled by White (0–100);
 *   label — "+0.8", "-1.3", "M3", "—";
 *   leader — side whose edge carries the label (null when unknown).
 */
export const getEvalBarState = (score) => {
  let pawns = null;
  let mate = null;

  if (score !== null && typeof score === "object") {
    if (score.mate !== null && score.mate !== undefined) {
      mate = score.mate;
    } else if (score.cp !== null && score.cp !== undefined) {
      pawns = score.cp / 100;
    }
  } else if (typeof score === "number" && Number.isFinite(score)) {
    pawns = score;
  }

  if (mate !== null) {
    // mate 0 = the side to move is already mated; the sign is unknown here,
    // so keep the bar where it is (centre) and only show the label.
    const leader = mate > 0 ? "w" : mate < 0 ? "b" : null;
    return {
      whitePercent: leader === "w" ? 100 : leader === "b" ? 0 : 50,
      label: `M${Math.abs(mate)}`,
      leader,
    };
  }

  if (pawns === null) return { whitePercent: 50, label: "—", leader: null };

  const clamped = Math.max(-5, Math.min(5, pawns));
  // ±5 pawns → 5% / 95%: the losing side never fully disappears.
  const whitePercent = Math.round((50 + (clamped / 5) * 45) * 10) / 10;
  const rounded = Math.round(pawns * 10) / 10;
  const label =
    rounded > 0
      ? `+${rounded.toFixed(1)}`
      : rounded < 0
        ? rounded.toFixed(1)
        : "0.0";
  return { whitePercent, label, leader: pawns < 0 ? "b" : "w" };
};
