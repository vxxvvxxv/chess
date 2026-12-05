import {
  Crosshair,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import AiErrorCard from "@/components/ai-error-card";
import useI18n from "@/hooks/use-i18n";
import { parseLegacyAiErrorMessage } from "@/lib/ai-errors";
import { computeStepVisuals } from "@/lib/board-attack-visuals";
import { formatMoveWithNumber, prefixForMove } from "@/lib/move-notation";
import { walkthroughPlayer } from "@/lib/walkthrough-player";

const TAG_BADGE_STYLES = {
  best: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40",
  good: "bg-cyan-100 text-cyan-800 border-cyan-300 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40",
  alternative: "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/40",
  sharp: "bg-violet-100 text-violet-800 border-violet-300 dark:bg-violet-500/20 dark:text-violet-300 dark:border-violet-500/40",
  trap: "bg-red-100 text-red-800 border-red-300 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40",
};

const WalkthroughCard = ({
  walkthrough,
  notice = null,
  aiError = null,
  linkKey,
  activeVariation = null,
  onPreviewVariation = null,
}) => {
  const { t, lang } = useI18n();
  const variants = useMemo(
    () => (Array.isArray(walkthrough?.variants) ? walkthrough.variants : []),
    [walkthrough?.variants],
  );
  const [variantIndex, setVariantIndex] = useState(0);
  const [showAttacks, setShowAttacks] = useState(true);
  const [selectedStepIdx, setSelectedStepIdx] = useState(0);
  const [playerState, setPlayerState] = useState(() =>
    walkthroughPlayer.getState(),
  );

  useEffect(() => walkthroughPlayer.subscribe(setPlayerState), []);

  const safeVariantIndex = Math.min(
    variantIndex,
    Math.max(0, variants.length - 1),
  );
  const variant = variants[safeVariantIndex] || null;
  const walkthroughId = variant ? `${linkKey}:${variant.id}` : linkKey;
  const cardKey = variant ? `${linkKey}#${variant.id}` : `${linkKey}#walkthrough`;

  const isThisCard = playerState.walkthroughId === walkthroughId;
  const isPlaying =
    isThisCard &&
    (playerState.status === "playing" || playerState.status === "loading");
  const isPaused = isThisCard && playerState.status === "paused";
  const isLoadingAudio = isThisCard && playerState.status === "loading";

  const hasSummary = Boolean(walkthrough?.summary);

  const numberedMoves = useMemo(() => {
    if (!variant || !walkthrough?.fen) return [];
    const parts = String(walkthrough.fen).trim().split(/\s+/);
    let side = parts[1] === "b" ? "b" : "w";
    let moveNumber = Number(parts[5]) || 1;
    return (variant.moves || []).map((san) => {
      const prefix = prefixForMove(moveNumber, side);
      if (side === "b") moveNumber += 1;
      side = side === "w" ? "b" : "w";
      return { san, prefix };
    });
  }, [variant, walkthrough?.fen]);

  const previewStep = useCallback(
    (step, targetVariant = variant, attacksEnabled = showAttacks) => {
      if (
        !targetVariant ||
        !walkthrough?.fen ||
        typeof onPreviewVariation !== "function"
      ) {
        return;
      }
      const visuals = computeStepVisuals({
        startFen: walkthrough.fen,
        moves: targetVariant.moves,
        ply: step.ply,
        focusSquares: step.focusSquares || [],
        extraArrows: step.extraArrows || [],
        showAttacks: attacksEnabled && step.showAttacks !== false,
        kind: targetVariant.tag === "trap" ? "punishment" : "best",
      });
      onPreviewVariation({
        cardKey: `${linkKey}#${targetVariant.id}`,
        kind: targetVariant.tag === "trap" ? "punishment" : "ai",
        startFen: walkthrough.fen,
        moves: targetVariant.moves,
        step: step.ply,
        overlayStep: step.ply,
        overlayArrows: visuals.overlayArrows,
        overlaySquares: visuals.highlightSquares,
      });
    },
    [linkKey, onPreviewVariation, showAttacks, variant, walkthrough?.fen],
  );

  const buildPlaySteps = useCallback(
    (targetVariant = variant) => {
      if (!targetVariant) return [];
      const list = [];
      if (hasSummary) {
        list.push({
          id: `${linkKey}-summary`,
          text: walkthrough.summary,
          ply: 0,
          focusSquares: targetVariant.steps[0]?.focusSquares || [],
          extraArrows: [],
          showAttacks: true,
          stepIdx: -1,
        });
      }
      targetVariant.steps.forEach((step, index) => {
        list.push({
          id: `${linkKey}-${targetVariant.id}-s${index}`,
          text: step.say,
          ply: step.ply,
          focusSquares: step.focusSquares || [],
          extraArrows: step.extraArrows || [],
          showAttacks: step.showAttacks !== false,
          stepIdx: index,
        });
      });
      return list;
    },
    [hasSummary, linkKey, variant, walkthrough?.summary],
  );

  const startPlayback = useCallback(
    (startIndex = 0, targetVariant = variant, attacksEnabled = showAttacks) => {
      if (!targetVariant) return;
      const playSteps = buildPlaySteps(targetVariant);
      if (playSteps.length === 0) return;
      walkthroughPlayer
        .play(playSteps, {
          walkthroughId: `${linkKey}:${targetVariant.id}`,
          startIndex,
          onStepChange: (_idx, step) => {
            if (step.stepIdx >= 0) setSelectedStepIdx(step.stepIdx);
            previewStep(step, targetVariant, attacksEnabled);
          },
        })
        .catch(() => {});
    },
    [buildPlaySteps, linkKey, previewStep, showAttacks, variant],
  );

  const handlePlayPause = () => {
    if (isPlaying) {
      walkthroughPlayer.pause();
    } else if (isPaused) {
      walkthroughPlayer.resume();
    } else {
      startPlayback(0);
    }
  };

  const handleSelectVariant = (nextIndex) => {
    const nextVariant = variants[nextIndex];
    if (!nextVariant) return;
    setVariantIndex(nextIndex);
    setSelectedStepIdx(0);
    if (isPlaying) {
      startPlayback(hasSummary ? 1 : 0, nextVariant, showAttacks);
    } else if (nextVariant.steps[0]) {
      previewStep(nextVariant.steps[0], nextVariant, showAttacks);
    }
  };

  const handleStepClick = (stepIdx) => {
    if (!variant?.steps[stepIdx]) return;
    setSelectedStepIdx(stepIdx);
    const playIndex = hasSummary ? stepIdx + 1 : stepIdx;
    if (isPlaying) {
      walkthroughPlayer.jumpTo(playIndex);
    } else {
      previewStep(variant.steps[stepIdx]);
    }
  };

  const handleStepDelta = (delta) => {
    if (!variant || variant.steps.length === 0) return;
    const currentStepIdx = isThisCard && playerState.currentIndex >= 0
      ? Math.max(0, playerState.currentIndex - (hasSummary ? 1 : 0))
      : selectedStepIdx;
    const nextIdx = Math.max(
      0,
      Math.min(variant.steps.length - 1, currentStepIdx + delta),
    );
    handleStepClick(nextIdx);
  };

  const handleToggleAttacks = () => {
    const next = !showAttacks;
    setShowAttacks(next);
    const activeStep = variant?.steps[selectedStepIdx];
    if (activeStep) {
      previewStep(activeStep, variant, next);
    }
  };

  if (!walkthrough || variants.length === 0 || !variant) {
    return (
      <div className="rounded-xl border border-border bg-secondary/60 p-3 text-xs text-foreground/85">
        {walkthrough?.summary || t("walkthrough.empty")}
      </div>
    );
  }

  const activeSpokenStepIdx = isThisCard
    ? playerState.currentIndex - (hasSummary ? 1 : 0)
    : -1;

  return (
    <div className="rounded-xl border border-cyan-300 bg-linear-to-b from-cyan-50 to-slate-50 dark:border-cyan-500/40 dark:from-cyan-950/35 dark:to-slate-950/60 p-3 text-sm space-y-2.5 w-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="h-3.5 w-3.5 text-cyan-700 dark:text-cyan-400 shrink-0" />
          <span className="text-xs font-semibold text-cyan-900 dark:text-cyan-200 truncate">
            {t("walkthrough.title")}
          </span>
        </div>
        <button
          type="button"
          onClick={handleToggleAttacks}
          aria-pressed={showAttacks}
          title={t("walkthrough.attacksToggleHint")}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
            showAttacks
              ? "border-red-400 bg-red-100 text-red-800 hover:bg-red-200/80 dark:border-red-500/50 dark:bg-red-500/15 dark:text-red-200 dark:hover:bg-red-500/25"
              : "border-border bg-white/80 dark:border-white/15 dark:bg-white/5 text-muted-foreground hover:text-foreground"
          }`}
        >
          <Crosshair className="h-3 w-3 shrink-0" />
          <span>{t("walkthrough.attacks")}</span>
        </button>
      </div>

      {/* Summary */}
      {walkthrough.summary && (
        <p
          className={`text-xs leading-relaxed rounded-md px-2 py-1 transition-colors ${
            isThisCard && hasSummary && playerState.currentIndex === 0
              ? "bg-cyan-100 text-cyan-950 ring-1 ring-cyan-500/60 dark:bg-cyan-500/15 dark:text-cyan-100 dark:ring-cyan-400/50"
              : "text-foreground/90"
          }`}
        >
          {walkthrough.summary}
        </p>
      )}

      {(() => {
        const resolvedError =
          aiError || parseLegacyAiErrorMessage(notice, lang);
        if (resolvedError) {
          return <AiErrorCard error={resolvedError} compact />;
        }
        if (notice) {
          return (
            <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-300 dark:text-amber-300/90 dark:bg-amber-500/10 dark:border-amber-500/25 rounded-md px-2 py-1">
              {notice}
            </p>
          );
        }
        return null;
      })()}

      {/* Variant switcher tabs */}
      <div className="flex flex-wrap gap-1.5">
        {variants.map((item, index) => {
          const isSelected = index === safeVariantIndex;
          const firstMove = item.moves?.[0]
            ? formatMoveWithNumber(walkthrough.fen, item.moves[0])
            : "";
          const badgeStyle =
            TAG_BADGE_STYLES[item.tag] || TAG_BADGE_STYLES.alternative;
          return (
            <button
              key={item.id || index}
              type="button"
              onClick={() => handleSelectVariant(index)}
              aria-pressed={isSelected}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-all cursor-pointer ${
                isSelected
                  ? "border-cyan-600 bg-cyan-100 text-cyan-950 ring-1 ring-cyan-500/50 dark:border-cyan-400 dark:bg-cyan-500/20 dark:text-cyan-100 dark:ring-cyan-400/50"
                  : "border-border bg-white/80 text-muted-foreground hover:bg-muted hover:text-foreground dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]"
              }`}
            >
              {firstMove && (
                <span className="font-mono font-bold text-foreground">
                  {firstMove}
                </span>
              )}
              <span className="truncate max-w-[110px]">{item.title}</span>
              {item.evalLabel && (
                <span
                  className={`font-mono text-[10px] px-1 py-0.2 rounded border ${badgeStyle}`}
                >
                  {item.evalLabel}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Player controls */}
      <div className="flex items-center gap-1.5 pt-1 border-t border-border dark:border-white/10">
        <button
          type="button"
          onClick={handlePlayPause}
          className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 border border-cyan-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-700 dark:bg-cyan-500/20 dark:border-cyan-400/50 dark:text-cyan-100 dark:hover:bg-cyan-500/30 transition-colors cursor-pointer"
        >
          {isLoadingAudio ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-white dark:text-cyan-300" />
          ) : isPlaying ? (
            <Pause className="h-3.5 w-3.5 text-amber-200 dark:text-amber-300" />
          ) : (
            <Play className="h-3.5 w-3.5 text-white dark:text-cyan-300" />
          )}
          <span>
            {isPlaying
              ? t("walkthrough.pause")
              : isPaused
                ? t("walkthrough.resume")
                : t("walkthrough.play")}
          </span>
        </button>

        {(isPlaying || isPaused) && (
          <button
            type="button"
            onClick={() => walkthroughPlayer.stop()}
            title={t("walkthrough.stop")}
            aria-label={t("walkthrough.stop")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-white/80 text-amber-700 hover:bg-muted dark:border-white/15 dark:bg-white/5 dark:text-amber-300 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Square className="h-3 w-3" />
          </button>
        )}

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleStepDelta(-1)}
            disabled={selectedStepIdx <= 0}
            title={t("preview.prev")}
            aria-label={t("preview.prev")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-white/80 text-muted-foreground hover:text-foreground hover:bg-muted dark:border-white/15 dark:bg-white/5 dark:hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleStepDelta(1)}
            disabled={selectedStepIdx >= variant.steps.length - 1}
            title={t("preview.next")}
            aria-label={t("preview.next")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-white/80 text-muted-foreground hover:text-foreground hover:bg-muted dark:border-white/15 dark:bg-white/5 dark:hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Step-by-step breakdown */}
      <div className="space-y-1.5">
        {variant.steps.map((step, index) => {
          const moveEntry =
            step.ply > 0 ? numberedMoves[step.ply - 1] : null;
          const moveLabel = moveEntry
            ? `${moveEntry.prefix}${moveEntry.san}`
            : t("walkthrough.startPosition");
          const isSpokenNow = isThisCard && activeSpokenStepIdx === index;
          const isBoardShown =
            activeVariation?.cardKey === cardKey &&
            activeVariation?.step === step.ply;

          return (
            <button
              key={`${variant.id}-step-${index}`}
              type="button"
              onClick={() => handleStepClick(index)}
              className={`w-full text-left rounded-lg border px-2.5 py-1.5 transition-all cursor-pointer flex items-start gap-2 ${
                isSpokenNow
                  ? "border-cyan-600 bg-cyan-100 ring-1 ring-cyan-500/60 dark:border-cyan-400 dark:bg-cyan-500/20 dark:ring-cyan-400/60"
                  : isBoardShown
                    ? "border-cyan-500/60 bg-cyan-50 dark:border-cyan-500/50 dark:bg-cyan-500/10"
                    : "border-border bg-white/80 hover:bg-muted/70 dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-white/[0.07] dark:hover:border-white/20"
              }`}
            >
              <span className="shrink-0 mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold bg-cyan-100/90 text-cyan-900 border border-cyan-300 dark:bg-black/30 dark:text-cyan-300 dark:border-cyan-500/30">
                {isSpokenNow && (
                  <Volume2 className="h-3 w-3 text-cyan-700 dark:text-cyan-300 animate-pulse" />
                )}
                {moveLabel}
              </span>
              <span className="text-xs text-foreground/90 leading-relaxed">
                {step.say}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default WalkthroughCard;
