import { X, Save, FolderOpen, Trash2, Clock, ChevronRight } from "lucide-react";
import { useState, useEffect, useCallback } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import useI18n from "@/hooks/use-i18n";
import { loadAutoSave } from "@/lib/db";
import useGameStore from "@/store/use-game-store";

const formatDate = (ts, lang) =>
  new Date(ts).toLocaleString(lang === "ru" ? "ru-RU" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const GameRow = ({ game, onLoad, onDelete, isAutoSave = false, t, lang }) => (
  <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-secondary/40 hover:bg-secondary/70 border border-border/50 transition-colors group">
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-sm font-medium text-foreground truncate">
          {game.name}
        </span>
        {isAutoSave && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-semibold shrink-0">
            {t("saved.autoBadge")}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
        <Clock className="h-3 w-3 shrink-0" />
        <span>{formatDate(game.timestamp, lang)}</span>
        <span>·</span>
        <span>
          {game.moveHistory?.length ?? 0} {t("common.moves")}
        </span>
        {game.opponent && (
          <>
            <span>·</span>
            <span className="capitalize">{game.opponent}</span>
          </>
        )}
      </div>
    </div>

    <div className="flex items-center gap-1 shrink-0">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onLoad(game)}
        className="h-7 px-2 text-xs gap-1 text-primary hover:text-primary"
      >
        <ChevronRight className="h-3.5 w-3.5" />
        {t("common.load")}
      </Button>
      {!isAutoSave && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onDelete(game.id)}
          className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  </div>
);

export default function SavedGamesDialog({
  open,
  onClose,
  onLoadGame,
  currentGameSnapshot,
}) {
  const { t, lang } = useI18n();
  const { savedGames, fetchSavedGames, saveCurrentGame, deleteSavedGame } =
    useGameStore();

  const [saveName, setSaveName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [autoSaveEntry, setAutoSaveEntry] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetchSavedGames();
    loadAutoSave()
      .then(setAutoSaveEntry)
      .catch(() => {});
  }, [open, fetchSavedGames]);

  const handleSave = useCallback(async () => {
    if (!currentGameSnapshot?.moveHistory?.length) return;
    setIsSaving(true);
    try {
      const opponent = currentGameSnapshot.opponent || "engine";
      const moves = currentGameSnapshot.moveHistory?.length ?? 0;
      const name =
        saveName.trim() ||
        `vs ${opponent.charAt(0).toUpperCase() + opponent.slice(1)} · ${moves} ${t("common.moves")}`;
      await saveCurrentGame({ ...currentGameSnapshot, name });
      setSaveName("");
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2000);
    } finally {
      setIsSaving(false);
    }
  }, [currentGameSnapshot, saveName, saveCurrentGame, t]);

  const handleLoad = useCallback(
    (game) => {
      onLoadGame(game);
      onClose();
    },
    [onLoadGame, onClose],
  );

  const handleDelete = useCallback(
    async (id) => {
      await deleteSavedGame(id);
    },
    [deleteSavedGame],
  );

  if (!open) return null;

  const moveCount = currentGameSnapshot?.moveHistory?.length ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-md bg-card border border-border rounded-xl shadow-2xl flex flex-col max-h-[80vh]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-primary" />
            <span className="font-semibold text-sm">{t("saved.title")}</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
              {t("saved.saveCurrent")}
            </h3>
            <div className="flex gap-2">
              <Input
                placeholder={
                  moveCount > 0
                    ? t("saved.placeholder", { n: moveCount })
                    : t("saved.playFirst")
                }
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSave()}
                disabled={moveCount === 0}
                className="text-sm h-8"
              />
              <Button
                size="sm"
                onClick={handleSave}
                disabled={moveCount === 0 || isSaving}
                className="shrink-0 h-8 px-3 gap-1.5"
              >
                <Save className="h-3.5 w-3.5" />
                {saveSuccess
                  ? t("common.saved")
                  : isSaving
                    ? t("common.saving")
                    : t("common.save")}
              </Button>
            </div>
            {moveCount === 0 && (
              <p className="text-xs text-muted-foreground mt-1.5">
                {t("saved.noMovesHint")}
              </p>
            )}
          </section>

          {autoSaveEntry && (
            <section>
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                {t("saved.autoSaved")}
              </h3>
              <GameRow
                game={autoSaveEntry}
                onLoad={handleLoad}
                onDelete={() => {}}
                isAutoSave
                t={t}
                lang={lang}
              />
            </section>
          )}

          <section>
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
              {t("saved.title")}{" "}
              {savedGames.length > 0 && (
                <span className="text-primary font-bold">
                  {savedGames.length}
                </span>
              )}
            </h3>

            {savedGames.length === 0 ? (
              <div className="text-center py-8 text-sm text-muted-foreground">
                <FolderOpen className="h-8 w-8 mx-auto mb-2 opacity-30" />
                {t("saved.emptyTitle")}
                <br />
                {t("saved.emptySub")}
              </div>
            ) : (
              <div className="space-y-1.5">
                {savedGames.map((game) => (
                  <GameRow
                    key={game.id}
                    game={game}
                    onLoad={handleLoad}
                    onDelete={handleDelete}
                    t={t}
                    lang={lang}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
