import { Chess } from "chess.js";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import useI18n from "@/hooks/use-i18n";

const STARTING_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export default function PositionSetupDialog({
  open,
  onOpenChange,
  onLoadPosition,
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState("fen");
  const [fenInput, setFenInput] = useState("");
  const [pgnInput, setPgnInput] = useState("");
  const [error, setError] = useState("");

  const presetPositions = [
    { label: t("pos.presetStart"), fen: STARTING_FEN },
    { label: t("pos.presetKRK"), fen: "4k3/8/8/8/8/8/8/4K2R w K - 0 1" },
    { label: t("pos.presetKQK"), fen: "4k3/8/8/8/8/8/8/4KQ2 w - - 0 1" },
    {
      label: t("pos.presetScholar"),
      fen: "r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
    },
    { label: t("pos.presetKPK"), fen: "4k3/4P3/4K3/8/8/8/8/8 w - - 0 1" },
  ];

  const resetState = () => {
    setFenInput("");
    setPgnInput("");
    setError("");
    setTab("fen");
  };

  const handleClose = () => {
    resetState();
    onOpenChange(false);
  };

  const handleLoadFen = () => {
    const fen = fenInput.trim() || STARTING_FEN;
    try {
      const g = new Chess(fen);
      onLoadPosition({ type: "fen", fen: g.fen() });
      handleClose();
    } catch {
      setError(t("pos.invalidFen"));
    }
  };

  const handleLoadPgn = () => {
    const pgn = pgnInput.trim();
    if (!pgn) {
      setError(t("pos.emptyPgn"));
      return;
    }
    try {
      const g = new Chess();
      g.loadPgn(pgn);
      onLoadPosition({ type: "pgn", pgn: g.pgn(), game: g });
      handleClose();
    } catch {
      setError(t("pos.invalidPgn"));
    }
  };

  const handlePreset = (fen) => {
    try {
      const g = new Chess(fen);
      onLoadPosition({ type: "fen", fen: g.fen() });
      handleClose();
    } catch {
      setError(t("pos.invalidFen"));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) handleClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("pos.title")}</DialogTitle>
        </DialogHeader>

        <div className="flex gap-1 p-1 bg-secondary rounded-md mb-3">
          {["fen", "pgn"].map((tabName) => (
            <button
              key={tabName}
              onClick={() => {
                setTab(tabName);
                setError("");
              }}
              className={`flex-1 py-1.5 rounded text-xs font-semibold transition-colors ${
                tab === tabName
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tabName.toUpperCase()}
            </button>
          ))}
        </div>

        {tab === "fen" && (
          <div className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">
                {t("pos.fenLabel")}
              </label>
              <Input
                value={fenInput}
                onChange={(e) => {
                  setFenInput(e.target.value);
                  setError("");
                }}
                placeholder={STARTING_FEN}
                className="font-mono text-xs"
                onKeyDown={(e) => e.key === "Enter" && handleLoadFen()}
              />
              <p className="text-[10px] text-muted-foreground mt-1">
                {t("pos.fenHint")}
              </p>
            </div>

            <div>
              <p className="text-xs text-muted-foreground mb-1.5">
                {t("pos.presets")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {presetPositions.map((p) => (
                  <button
                    key={p.label}
                    onClick={() => handlePreset(p.fen)}
                    className="px-2 py-1 rounded text-[11px] bg-secondary hover:bg-secondary/70 text-foreground transition-colors border border-border"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "pgn" && (
          <div className="space-y-2">
            <label className="text-xs text-muted-foreground mb-1 block">
              {t("pos.pgnLabel")}
            </label>
            <textarea
              value={pgnInput}
              onChange={(e) => {
                setPgnInput(e.target.value);
                setError("");
              }}
              placeholder="1. e4 e5 2. Nf3 Nc6 ..."
              rows={6}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono text-foreground placeholder:text-muted-foreground resize-none focus:outline-none focus:ring-1 focus:ring-ring"
            />
            <p className="text-[10px] text-muted-foreground">
              {t("pos.pgnHint")}
            </p>
          </div>
        )}

        {error && (
          <p className="text-xs text-red-400 bg-red-400/10 border border-red-400/20 rounded px-2 py-1">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 mt-4">
          <Button variant="ghost" size="sm" onClick={handleClose}>
            {t("common.cancel")}
          </Button>
          <Button
            size="sm"
            onClick={tab === "fen" ? handleLoadFen : handleLoadPgn}
          >
            {t("pos.loadTab", { tab: tab.toUpperCase() })}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
