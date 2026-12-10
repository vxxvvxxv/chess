import {
  Zap,
  Settings,
  RotateCcw,
  User,
  Bot,
  Cpu,
  ChevronDown,
  FolderOpen,
  Moon,
  Sun,
  Monitor,
  Languages,
  Trophy,
  Palette,
  Check,
} from "lucide-react";
import { useState, useRef, useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import useI18n from "@/hooks/use-i18n";
import {
  DESIGN_THEMES,
  DESIGN_THEME_GROUPS,
  getDesignTheme,
} from "@/lib/design-themes";
import { getEngineMeta } from "@/lib/engine-registry";
import {
  getStockfishSettings,
  STOCKFISH_SETTINGS_CHANGED_EVENT,
} from "@/lib/settings";

export const Dropdown = ({
  label,
  icon: Icon,
  options,
  value,
  onChange,
  disabled = false,
}) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const reference = useRef(null);

  useEffect(() => {
    const handle = (e) => {
      if (reference.current && !reference.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, []);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={reference} className="relative">
      <button
        onClick={() => !disabled && setOpen((o) => !o)}
        disabled={disabled}
        title={disabled ? t("control.cantChangeSide") : undefined}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-secondary border border-border text-xs font-medium transition-colors ${
          disabled
            ? "opacity-50 cursor-not-allowed"
            : "hover:bg-secondary/80 cursor-pointer"
        }`}
      >
        {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground" />}
        <span className="text-foreground hidden sm:inline">{label}:</span>
        <span className="text-primary font-semibold">
          {selected?.label || value}
        </span>
        {!disabled && (
          <ChevronDown
            className={`h-3 w-3 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>

      {open && !disabled && (
        <div className="absolute top-full left-0 mt-1 z-50 bg-card border border-border rounded-md shadow-xl min-w-[165px] py-1 overflow-hidden">
          {options.map((opt) => (
            <button
              key={opt.value}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-secondary transition-colors text-left ${
                opt.value === value
                  ? "text-primary bg-primary/5"
                  : "text-foreground"
              }`}
            >
              {opt.icon && <opt.icon className="h-3.5 w-3.5" />}
              <span>{opt.label}</span>
              {opt.desc && (
                <span className="text-muted-foreground ml-auto">
                  {opt.desc}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const ControlBar = ({
  isLiveMode,
  onToggleLiveMode,
  onNewGame,
  onOpenSettings,
  onOpenSavedGames,
  onOpenCoachDashboard,
  dueBlundersCount = 0,
  opponent,
  onOpponentChange,
  difficulty,
  onDifficultyChange,
  themeMode = "system",
  systemPrefersDark = true,
  onThemeModeChange,
  designTheme = "default",
  onDesignThemeChange,
  isDarkMode,
  onToggleDarkMode,
}) => {
  const { lang, toggleLanguage, t } = useI18n();
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [sfSettings, setSfSettings] = useState(getStockfishSettings);
  const themeMenuRef = useRef(null);
  const activePreset = getDesignTheme(designTheme);

  useEffect(() => {
    const onSfChange = (event) => {
      setSfSettings(event?.detail || getStockfishSettings());
    };
    window.addEventListener(STOCKFISH_SETTINGS_CHANGED_EVENT, onSfChange);
    return () =>
      window.removeEventListener(STOCKFISH_SETTINGS_CHANGED_EVENT, onSfChange);
  }, []);

  useEffect(() => {
    const handleOutside = (e) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target)) {
        setThemeMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setThemeMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const activePlayEngineMeta = getEngineMeta(sfSettings.playEngine);
  const activePlayEngineLabel =
    sfSettings.playEngine === "maia3"
      ? `Maia 3 (${sfSettings.maiaElo})`
      : sfSettings.playEngine === "stockfish-lite"
        ? t("control.oppEngine")
        : t(activePlayEngineMeta.nameKey);

  const opponentOptions = [
    {
      value: "engine",
      label: activePlayEngineLabel,
      icon: Cpu,
      desc:
        sfSettings.playEngine === "maia3"
          ? t("engine.catalog.maia3.tagline")
          : t("control.oppEngineDesc"),
    },
    {
      value: "ai",
      label: t("control.oppAi"),
      icon: Bot,
      desc: t("control.oppAiDesc"),
    },
    {
      value: "manual",
      label: t("control.oppManual"),
      icon: User,
      desc: t("control.oppManualDesc"),
    },
  ];

  const difficultyOptions = [
    { value: "easy", label: t("control.diffEasy"), desc: "~800 ELO" },
    { value: "medium", label: t("control.diffMedium"), desc: "~1200 ELO" },
    { value: "hard", label: t("control.diffHard"), desc: "~1800 ELO" },
  ];

  return (
    <div className="flex items-center justify-between px-2 sm:px-4 py-2 border-b border-border bg-card gap-2 flex-wrap">
      {/* Left — branding */}
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-base font-bold tracking-tight text-primary">
          {t("app.title")}
        </span>
      </div>

      {/* Center — controls (own row on phones, below title + right group) */}
      <div className="order-3 w-full lg:order-none lg:w-auto flex items-center gap-2 flex-wrap">
        <Dropdown
          label={t("control.opponent")}
          icon={opponent === "manual" ? User : opponent === "ai" ? Bot : Cpu}
          options={opponentOptions}
          value={opponent}
          onChange={onOpponentChange}
        />

        {opponent !== "manual" &&
          !(opponent === "engine" && sfSettings.playEngine === "maia3") && (
            <Dropdown
              label={t("control.difficulty")}
              options={difficultyOptions}
              value={difficulty}
              onChange={onDifficultyChange}
            />
          )}

        <div className="hidden sm:block w-px h-4 bg-border mx-1" />

        <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-secondary">
          <Zap
            className={`h-3.5 w-3.5 ${
              isLiveMode ? "text-primary" : "text-muted-foreground"
            }`}
          />
          <span className="text-xs text-muted-foreground">
            {isLiveMode ? t("control.liveMode") : t("control.training")}
          </span>
          <Switch checked={isLiveMode} onCheckedChange={onToggleLiveMode} />
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={onNewGame}
          title={t("control.newGame")}
          aria-label={t("control.newGame")}
        >
          <RotateCcw className="h-4 w-4" />
          <span className="hidden sm:inline">{t("control.newGame")}</span>
        </Button>

        <Button
          variant="ghost"
          size="sm"
          onClick={onOpenSavedGames}
          title={t("control.saveLoad")}
          aria-label={t("control.saveLoad")}
        >
          <FolderOpen className="h-4 w-4" />
          <span className="hidden sm:inline">{t("control.saveLoad")}</span>
        </Button>

        {typeof onOpenCoachDashboard === "function" && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenCoachDashboard}
            title={t("control.coachDashboard")}
            aria-label={t("control.coachDashboard")}
            className="relative gap-1.5"
          >
            <Trophy className="h-4 w-4 text-primary" />
            <span className="hidden sm:inline">{t("control.coachBtn")}</span>
            {dueBlundersCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-amber-500 text-[10px] font-bold text-black tabular-nums">
                {dueBlundersCount > 99 ? "99+" : dueBlundersCount}
              </span>
            )}
          </Button>
        )}
      </div>

      {/* Right — language + dark mode + settings */}
      <div className="order-2 lg:order-none flex items-center gap-1 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={toggleLanguage}
          title={lang === "ru" ? "Switch to English" : "Переключить на русский"}
          className="h-8 px-2 text-xs font-semibold gap-1"
        >
          <Languages className="h-3.5 w-3.5 text-primary" />
          {lang.toUpperCase()}
        </Button>
        <div ref={themeMenuRef} className="relative">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              typeof onThemeModeChange === "function"
                ? setThemeMenuOpen((o) => !o)
                : onToggleDarkMode?.()
            }
            aria-label={t("control.theme")}
            aria-expanded={themeMenuOpen}
            title={
              themeMode === "system"
                ? t("control.themeSystemTitle", {
                    current: systemPrefersDark
                      ? t("control.themeDark").toLowerCase()
                      : t("control.themeLight").toLowerCase(),
                  })
                : themeMode === "light"
                  ? t("control.themeLight")
                  : t("control.themeDark")
            }
            className="h-8 px-2 gap-1 text-xs"
          >
            {themeMode === "system" ? (
              <Monitor className="h-4 w-4" />
            ) : isDarkMode ? (
              <Moon className="h-4 w-4" />
            ) : (
              <Sun className="h-4 w-4" />
            )}
            <span
              className="hidden sm:inline-block h-2.5 w-2.5 rounded-full border border-border shrink-0"
              style={{ backgroundColor: activePreset.swatches[1] }}
              aria-hidden="true"
            />
            <ChevronDown className="h-3 w-3 text-muted-foreground hidden sm:inline" />
          </Button>
          {themeMenuOpen && typeof onThemeModeChange === "function" && (
            <div
              role="dialog"
              aria-label={t("control.theme")}
              className="absolute right-0 top-full mt-1 z-50 w-80 max-w-[calc(100vw-1rem)] max-h-[80vh] overflow-y-auto rounded-lg border border-border bg-popover text-popover-foreground shadow-2xl p-2.5 space-y-2.5"
            >
              {/* Appearance mode segmented bar */}
              <div>
                <div className="flex items-center justify-between px-1 mb-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("theme.modeSection")}
                  </span>
                  {themeMode === "system" && (
                    <span className="text-[10px] text-muted-foreground">
                      {systemPrefersDark
                        ? t("control.themeDarkShort")
                        : t("control.themeLightShort")}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-secondary/70 border border-border/60">
                  {[
                    {
                      value: "system",
                      icon: Monitor,
                      label: t("control.themeSystem"),
                    },
                    {
                      value: "light",
                      icon: Sun,
                      label: t("control.themeLight"),
                    },
                    {
                      value: "dark",
                      icon: Moon,
                      label: t("control.themeDark"),
                    },
                  ].map((opt) => {
                    const active = themeMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onThemeModeChange(opt.value)}
                        className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-foreground hover:bg-background/70"
                        }`}
                      >
                        <opt.icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 10 Visual Design Themes (Default + 9 researched themes) */}
              {typeof onDesignThemeChange === "function" && (
                <div className="pt-2 border-t border-border space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <Palette className="h-3 w-3 text-primary" />
                      {t("theme.styleSection")} ({DESIGN_THEMES.length})
                    </span>
                    <span className="text-[10px] font-medium text-primary truncate max-w-[130px]">
                      {t(activePreset.labelKey)}
                    </span>
                  </div>

                  {DESIGN_THEME_GROUPS.map((group) => {
                    const items = DESIGN_THEMES.filter(
                      (item) => item.group === group.id,
                    );
                    return (
                      <div key={group.id} className="space-y-1">
                        <p className="px-1 text-[10px] font-semibold text-muted-foreground/90">
                          {t(group.labelKey)}
                        </p>
                        <div className="space-y-1">
                          {items.map((preset) => {
                            const selected = activePreset.id === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                data-testid={`design-theme-${preset.id}`}
                                onClick={() => onDesignThemeChange(preset.id)}
                                className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                                  selected
                                    ? "bg-primary/10 border-primary/50 text-foreground"
                                    : "border-transparent hover:bg-secondary/80 text-foreground"
                                }`}
                              >
                                {/* 2x2 mini chessboard preview */}
                                <span
                                  className="grid grid-cols-2 grid-rows-2 w-6 h-6 rounded overflow-hidden border border-border/80 shrink-0 shadow-xs"
                                  aria-hidden="true"
                                >
                                  <span
                                    style={{
                                      backgroundColor: preset.board.lightSquare,
                                    }}
                                  />
                                  <span
                                    style={{
                                      backgroundColor: preset.board.darkSquare,
                                    }}
                                  />
                                  <span
                                    style={{
                                      backgroundColor: preset.board.darkSquare,
                                    }}
                                  />
                                  <span
                                    style={{
                                      backgroundColor: preset.board.lightSquare,
                                    }}
                                  />
                                </span>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-mono px-1 py-0 rounded bg-secondary text-muted-foreground border border-border/60 shrink-0">
                                      {preset.code}
                                    </span>
                                    <span className="text-xs font-semibold truncate">
                                      {t(preset.labelKey)}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-muted-foreground truncate">
                                    {t(preset.descKey)}
                                  </p>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="flex items-center -space-x-1">
                                    {preset.swatches
                                      .slice(0, 3)
                                      .map((color, idx) => (
                                        <span
                                          key={`${preset.id}-${idx}`}
                                          className="h-3 w-3 rounded-full border border-background"
                                          style={{ backgroundColor: color }}
                                        />
                                      ))}
                                  </span>
                                  {selected && (
                                    <Check className="h-3.5 w-3.5 text-primary ml-0.5" />
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenSettings}
          title={t("control.settings")}
        >
          <Settings className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
};

export default ControlBar;
