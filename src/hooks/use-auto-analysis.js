import { useEffect, useRef, useState } from "react";

import { buildAnalysisArrows } from "@/lib/engine-arrows";
import {
  getStockfishSettings,
  STOCKFISH_SETTINGS_CHANGED_EVENT,
} from "@/lib/settings";
import { getStockfishEngine } from "@/lib/stockfish";

export const AUTO_ANALYSIS_DEPTH = 15;
export const AUTO_ANALYSIS_LINES = 3;
const DEBOUNCE_MS = 250;

/**
 * Continuous engine analysis ("Анализ" mode).
 *
 * While `enabled`, every new position `fen` for which `canAnalyze` is true is
 * analysed (MultiPV 3): the result drives the variants panel and the board
 * arrows. Results for a position that is no longer on the board are dropped,
 * so a quick move never shows stale arrows. Nothing runs while it is the
 * engine opponent's turn — the single Stockfish worker must not be taken away
 * from the opponent's move search.
 * @param {object}   options
 * @param {boolean}  options.enabled       Mode switched on by the user
 * @param {string}   options.fen           Current live position
 * @param {boolean}  options.canAnalyze    Whether this position should be analysed now
 * @param {{ current: { fen: () => string } }} options.gameRef  Live game
 * @param {(arrows: object[]) => void} options.setBestMoveArrows
 * @param {(result: object, fen: string) => void} [options.applyEvalScore]
 * @param {() => { analyze: Function }} [options.getEngine]
 * @returns {{ analysis: { fen: string, result: object }|null, status: "off"|"waiting"|"running"|"ready" }}
 */
const useAutoAnalysis = ({
  enabled,
  fen,
  canAnalyze,
  gameRef,
  setBestMoveArrows,
  applyEvalScore,
  getEngine = getStockfishEngine,
}) => {
  const [analysis, setAnalysis] = useState(null);
  const [sfSettings, setSfSettings] = useState(getStockfishSettings);
  const requestIdReference = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onSettingsChanged = (event) => {
      setSfSettings(event?.detail || getStockfishSettings());
    };
    window.addEventListener(
      STOCKFISH_SETTINGS_CHANGED_EVENT,
      onSettingsChanged,
    );
    return () =>
      window.removeEventListener(
        STOCKFISH_SETTINGS_CHANGED_EVENT,
        onSettingsChanged,
      );
  }, []);

  useEffect(() => {
    requestIdReference.current += 1;
    const requestId = requestIdReference.current;
    if (!enabled || !canAnalyze || !fen) return undefined;

    const isCurrent = () =>
      requestIdReference.current === requestId &&
      (!gameRef?.current || gameRef.current.fen() === fen);

    const depth = sfSettings.analysisDepth || AUTO_ANALYSIS_DEPTH;
    const lines = sfSettings.multiPV || AUTO_ANALYSIS_LINES;

    const timer = setTimeout(async () => {
      try {
        const result = await getEngine().analyze(fen, depth, lines);
        if (!isCurrent()) return;
        setAnalysis({ fen, result });
        applyEvalScore?.(result, fen);
        setBestMoveArrows(buildAnalysisArrows(result, fen));
      } catch {
        // Engine destroyed (New Game) or preempted by a newer request.
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [
    enabled,
    canAnalyze,
    fen,
    gameRef,
    getEngine,
    applyEvalScore,
    setBestMoveArrows,
    sfSettings.analysisEngine,
    sfSettings.analysisDepth,
    sfSettings.multiPV,
    sfSettings.hashMb,
  ]);

  let status = "off";
  if (enabled) {
    if (!canAnalyze) status = "waiting";
    else if (analysis?.fen === fen) status = "ready";
    else status = "running";
  }

  return {
    analysis: enabled && analysis?.fen === fen ? analysis : null,
    status,
  };
};

export default useAutoAnalysis;
