import { useEffect, useState } from "react";

import {
  createEvalCache,
  reachedDepth,
  scoreToWhiteEval,
} from "@/lib/display-eval";
import { getStockfishEngine } from "@/lib/stockfish";

export const DISPLAY_EVAL_DEPTH = 14;
const DEBOUNCE_MS = 200;
const sharedCache = createEvalCache();

/**
 * Eval to show in the eval bar for the position on the board.
 *
 * - The board shows the real game → the real eval (unchanged behaviour).
 * - The board shows another position (variation preview, own line, history
 *   review) → that position's eval, computed once per FEN and cached, so
 *   stepping back and forth is instant. Until it is known the bar shows "—"
 *   instead of the real game's (misleading) number.
 * - `canAnalyze` false (engine opponent thinking, post-game analysis) → wait:
 *   a new Stockfish request would stop the running search.
 */
const useDisplayEval = ({
  displayFen,
  realFen,
  realEval,
  canAnalyze = true,
  depth = DISPLAY_EVAL_DEPTH,
  getEngine = getStockfishEngine,
  cache = sharedCache,
}) => {
  const [, setVersion] = useState(0);
  const showsOtherPosition = Boolean(displayFen) && displayFen !== realFen;

  useEffect(() => {
    if (!showsOtherPosition || !canAnalyze || cache.has(displayFen)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      getEngine()
        .analyze(displayFen, depth, 1)
        .then((result) => {
          // A preempted (too shallow) search is not the final answer.
          if (!reachedDepth(result, depth)) return null;
          cache.set(displayFen, scoreToWhiteEval(result, displayFen));
          if (!cancelled) setVersion((v) => v + 1);
          return null;
        })
        .catch(() => {});
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showsOtherPosition, displayFen, canAnalyze, depth, getEngine, cache]);

  if (!showsOtherPosition) return realEval;
  return cache.get(displayFen) ?? null;
};

export default useDisplayEval;
