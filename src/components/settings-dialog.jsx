import {
  Key,
  Volume2,
  Square,
  Languages,
  Sparkles,
  Download,
  Trash2,
  CheckCircle2,
  Loader2,
  Cpu,
  Bot,
  RotateCcw,
  Info,
} from "lucide-react";
import { useState, useEffect } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import useI18n from "@/hooks/use-i18n";
import { CLAUDE_MODELS } from "@/lib/claude-ai";
import { GEMINI_MODELS } from "@/lib/google-ai";
import { setLanguage as applyGlobalLanguage } from "@/lib/i18n";
import {
  clearPiperWasmCache,
  ensurePiperVoiceReady,
  getPiperDownloadState,
  listCachedPiperVoices,
  subscribePiperDownload,
} from "@/lib/piper-wasm";
import {
  alignTtsVoicesToLanguage,
  DEFAULT_STOCKFISH_SETTINGS,
  EDGE_VOICES,
  getApiKey,
  getAutoExplainBlunders,
  getClaudeModel,
  getCoachLanguage,
  getElo,
  getGoogleModel,
  getHardwareCores,
  getMaxStockfishThreads,
  getModel,
  getProvider,
  getStockfishSettings,
  getStoredClaudeApiKey,
  getStoredGoogleApiKey,
  getStoredLichessToken,
  getTtsSettings,
  getTtsVoiceLang,
  isStockfishMultiThreadSupported,
  PIPER_VOICES,
  saveLichessToken,
  saveStockfishSettings,
  saveTtsSettings,
  STOCKFISH_HASH_OPTIONS,
  STOCKFISH_PRESETS,
} from "@/lib/settings";
import {
  fetchTtsEngineStatus,
  isLocalApiHost,
  speakText,
  stopSpeaking,
} from "@/lib/tts";

const OPENAI_MODELS = [
  { id: "gpt-4o-mini", label: "GPT-4o Mini" },
  { id: "gpt-4o", label: "GPT-4o" },
  { id: "gpt-4-turbo", label: "GPT-4 Turbo" },
];

const matchesPreset = (sf, preset) =>
  sf.analysisDepth === preset.analysisDepth &&
  sf.gameReviewDepth === preset.gameReviewDepth &&
  sf.multiPV === preset.multiPV &&
  sf.hashMb === preset.hashMb;

const SettingsDialog = ({ open, onOpenChange }) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState("coach"); // "coach" | "stockfish" | "tts"

  const [provider, setProvider] = useState("google");
  const [googleApiKey, setGoogleApiKey] = useState("");
  const [googleModel, setGoogleModel] = useState("gemini-2.5-flash");
  const [claudeApiKey, setClaudeApiKey] = useState("");
  const [claudeModel, setClaudeModel] = useState("claude-sonnet-4-6");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [openaiModel, setOpenaiModel] = useState("gpt-4o-mini");
  const [lichessToken, setLichessToken] = useState("");
  const [elo, setElo] = useState("1000");
  const [language, setLanguage] = useState("ru");
  const [autoExplainBlunders, setAutoExplainBlunders] = useState(true);

  const [sfSettings, setSfSettings] = useState(DEFAULT_STOCKFISH_SETTINGS);

  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [ttsAutoSpeak, setTtsAutoSpeak] = useState(true);
  const [ttsEngine, setTtsEngine] = useState("piper");
  const [ttsVoice, setTtsVoice] = useState("ru-RU-DmitryNeural");
  const [ttsPiperVoice, setTtsPiperVoice] = useState("ru_RU-denis-medium");
  const [engineStatus, setEngineStatus] = useState(null);
  const [cachedWasmVoices, setCachedWasmVoices] = useState([]);
  const [wasmDownload, setWasmDownload] = useState(getPiperDownloadState);
  const [ttsRate, setTtsRate] = useState(0.95);
  const [testingVoice, setTestingVoice] = useState(false);

  const hardwareCores = getHardwareCores();
  const maxThreads = getMaxStockfishThreads();
  const multiThreadSupported = isStockfishMultiThreadSupported();

  useEffect(() => subscribePiperDownload(setWasmDownload), []);

  useEffect(() => {
    if (!open) return;
    setProvider(getProvider());
    setGoogleApiKey(getStoredGoogleApiKey());
    setGoogleModel(getGoogleModel());
    setClaudeApiKey(getStoredClaudeApiKey());
    setClaudeModel(getClaudeModel());
    setOpenaiApiKey(getApiKey());
    setOpenaiModel(getModel());
    setLichessToken(getStoredLichessToken());
    setElo(String(getElo()));
    setLanguage(getCoachLanguage());
    setAutoExplainBlunders(getAutoExplainBlunders());
    setSfSettings(getStockfishSettings());

    const tts = getTtsSettings();
    setTtsEnabled(tts.enabled);
    setTtsAutoSpeak(tts.autoSpeak);
    setTtsEngine(tts.engine);
    setTtsVoice(tts.voice);
    setTtsPiperVoice(tts.piperVoice);
    setTtsRate(tts.rate);

    let cancelled = false;
    fetchTtsEngineStatus().then((status) => {
      if (!cancelled) setEngineStatus(status);
    });
    listCachedPiperVoices().then((voices) => {
      if (!cancelled) setCachedWasmVoices(voices);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || wasmDownload.phase !== "ready") return;
    listCachedPiperVoices().then(setCachedWasmVoices).catch(() => {});
  }, [open, wasmDownload.phase]);

  const handleSave = () => {
    const parsedElo = Math.max(
      100,
      Math.min(3000, Number.parseInt(elo, 10) || 1000),
    );
    localStorage.setItem("chess-ai-provider", provider);
    localStorage.setItem("chess-google-api-key", googleApiKey.trim());
    localStorage.setItem("chess-google-model", googleModel);
    localStorage.setItem("chess-claude-api-key", claudeApiKey.trim());
    localStorage.setItem("chess-claude-model", claudeModel);
    localStorage.setItem("chess-coach-api-key", openaiApiKey.trim());
    localStorage.setItem("chess-coach-model", openaiModel);
    saveLichessToken(lichessToken);
    localStorage.setItem("chess-coach-elo", String(parsedElo));
    applyGlobalLanguage(language);
    localStorage.setItem(
      "chess-auto-explain-blunders",
      String(autoExplainBlunders),
    );
    saveStockfishSettings(sfSettings);
    saveTtsSettings({
      enabled: ttsEnabled,
      autoSpeak: ttsAutoSpeak,
      engine: ttsEngine,
      voice: ttsVoice,
      piperVoice: ttsPiperVoice,
      rate: ttsRate,
    });
    onOpenChange(false);
  };

  const handleTestVoice = async () => {
    if (testingVoice) {
      stopSpeaking();
      setTestingVoice(false);
      return;
    }
    setTestingVoice(true);
    const sampleLang = getTtsVoiceLang({
      engine: ttsEngine,
      voice: ttsVoice,
      piperVoice: ttsPiperVoice,
    });
    const sample =
      sampleLang === "en"
        ? "Hello! After Nf3 and O-O, White controls the center with a strong initiative."
        : "Привет! После хода Nf3 и O-O белые контролируют центр и избегают зевка на e5.";
    await speakText(sample, {
      id: "settings-voice-test",
      overrideSettings: {
        enabled: true,
        engine: ttsEngine,
        voice: ttsVoice,
        piperVoice: ttsPiperVoice,
        rate: ttsRate,
      },
    });
    setTestingVoice(false);
  };

  const depthTierLabel = (depth) => {
    if (depth <= 12) return t("settings.sfTierFast");
    if (depth <= 16) return t("settings.sfTierBalanced");
    return t("settings.sfTierDeep");
  };

  const tabs = [
    { id: "coach", label: t("settings.tabCoach"), icon: Bot },
    { id: "stockfish", label: t("settings.tabStockfish"), icon: Cpu },
    { id: "tts", label: t("settings.tabTts"), icon: Volume2 },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] flex flex-col sm:max-w-lg p-0 overflow-hidden gap-0">
        <DialogHeader className="px-6 pt-5 pb-3 border-b border-border/60 shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Key className="h-4 w-4 text-primary" />
            {t("settings.title")}
          </DialogTitle>
          <DialogDescription>{t("settings.desc")}</DialogDescription>

          {/* Settings tabs */}
          <div
            role="tablist"
            aria-label={t("settings.title")}
            className="grid grid-cols-3 gap-1 mt-3 p-1 rounded-lg bg-secondary/70 border border-border/60"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`settings-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    selected
                      ? "bg-card text-foreground shadow-sm border border-border/70 font-semibold"
                      : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${selected ? "text-primary" : ""}`}
                  />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </DialogHeader>

        {/* Tab content body (scrollable) */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* ── TAB 1: AI Coach & Integrations ─────────────────────────────── */}
          {activeTab === "coach" && (
            <div role="tabpanel" className="space-y-4">
              {/* Language & ELO */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium flex items-center gap-1.5">
                    <Languages className="h-3.5 w-3.5 text-primary" />
                    {t("settings.language")}
                  </label>
                  <select
                    value={language}
                    onChange={(e) => {
                      const nextLang = e.target.value;
                      setLanguage(nextLang);
                      const aligned = alignTtsVoicesToLanguage(
                        { voice: ttsVoice, piperVoice: ttsPiperVoice },
                        nextLang,
                      );
                      setTtsVoice(aligned.voice);
                      setTtsPiperVoice(aligned.piperVoice);
                    }}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="ru">Русский</option>
                    <option value="en">English</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium">
                    {t("settings.elo")}
                  </label>
                  <Input
                    type="number"
                    placeholder="1000"
                    min={100}
                    max={3000}
                    value={elo}
                    onChange={(e) => setElo(e.target.value)}
                  />
                </div>
              </div>

              {/* AI Provider */}
              <div className="space-y-2">
                <label className="text-xs font-medium">
                  {t("settings.provider")}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "google", label: "Gemini" },
                    { id: "claude", label: "Claude" },
                    { id: "openai", label: "OpenAI" },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setProvider(item.id)}
                      className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        provider === item.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-transparent hover:bg-accent"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Google Gemini fields */}
              {provider === "google" && (
                <div className="space-y-3 rounded-lg border border-border/60 p-3 bg-muted/20">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {t("settings.geminiKey")}
                    </label>
                    <Input
                      type="password"
                      placeholder="AIza..."
                      value={googleApiKey}
                      onChange={(e) => setGoogleApiKey(e.target.value)}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {t("settings.geminiHint")}{" "}
                      <span className="font-mono">aistudio.google.com</span>
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {t("settings.geminiModel")}
                    </label>
                    <select
                      value={googleModel}
                      onChange={(e) => setGoogleModel(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {GEMINI_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} — {m.description}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Anthropic Claude fields */}
              {provider === "claude" && (
                <div className="space-y-3 rounded-lg border border-border/60 p-3 bg-muted/20">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {t("settings.claudeKey")}
                    </label>
                    <Input
                      type="password"
                      placeholder="sk-ant-..."
                      value={claudeApiKey}
                      onChange={(e) => setClaudeApiKey(e.target.value)}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      {t("settings.claudeHint")}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {t("settings.claudeModel")}
                    </label>
                    <select
                      value={claudeModel}
                      onChange={(e) => setClaudeModel(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {CLAUDE_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} — {m.description}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* OpenAI fields */}
              {provider === "openai" && (
                <div className="space-y-3 rounded-lg border border-border/60 p-3 bg-muted/20">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {t("settings.openaiKey")}
                    </label>
                    <Input
                      type="password"
                      placeholder="sk-..."
                      value={openaiApiKey}
                      onChange={(e) => setOpenaiApiKey(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">
                      {t("settings.openaiModel")}
                    </label>
                    <select
                      value={openaiModel}
                      onChange={(e) => setOpenaiModel(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {OPENAI_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Auto-explain blunders toggle */}
              <label className="flex items-start gap-2.5 rounded-lg border border-border/60 p-3 bg-muted/20 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoExplainBlunders}
                  onChange={(e) => setAutoExplainBlunders(e.target.checked)}
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <span className="text-xs font-medium flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                    {t("settings.autoExplain")}
                  </span>
                  <p className="text-[11px] text-muted-foreground">
                    {t("settings.autoExplainDesc")}
                  </p>
                </div>
              </label>

              {/* Lichess Opening Explorer Token */}
              <div className="space-y-1.5 border border-border/60 rounded-lg p-3 bg-muted/20">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold">
                    {t("settings.lichessToken")}
                  </label>
                  <a
                    href="https://lichess.org/account/oauth/token"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-primary hover:underline"
                  >
                    {t("explorer.getTokenLink")}
                  </a>
                </div>
                <Input
                  type="password"
                  value={lichessToken}
                  onChange={(e) => setLichessToken(e.target.value)}
                  placeholder={t("explorer.tokenPlaceholder")}
                  className="h-8 text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("settings.lichessTokenHint")}
                </p>
              </div>
            </div>
          )}

          {/* ── TAB 2: Stockfish 19 Engine Settings ────────────────────────── */}
          {activeTab === "stockfish" && (
            <div role="tabpanel" className="space-y-4">
              {/* Quick Presets */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">
                    {t("settings.sfPresets")}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSfSettings({ ...DEFAULT_STOCKFISH_SETTINGS })
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t("settings.sfReset")}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      id: "fast",
                      label: t("settings.sfPresetFast"),
                      hint: "D12 · 2 PV",
                      preset: STOCKFISH_PRESETS.fast,
                    },
                    {
                      id: "balanced",
                      label: t("settings.sfPresetBalanced"),
                      hint: "D15 · 3 PV",
                      preset: STOCKFISH_PRESETS.balanced,
                    },
                    {
                      id: "deep",
                      label: t("settings.sfPresetDeep"),
                      hint: "D20 · 4 PV",
                      preset: STOCKFISH_PRESETS.deep,
                    },
                  ].map((item) => {
                    const active = matchesPreset(sfSettings, item.preset);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`sf-preset-${item.id}`}
                        onClick={() => setSfSettings({ ...item.preset })}
                        className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          active
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-muted/20 hover:bg-secondary/70 text-foreground"
                        }`}
                      >
                        <div className="text-xs font-semibold truncate">
                          {item.label}
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground">
                          {item.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Position Analysis Depth */}
              <div className="rounded-lg border border-border/60 p-3 bg-muted/20 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="sf-analysis-depth"
                    className="text-xs font-semibold"
                  >
                    {t("settings.sfAnalysisDepth")}
                  </label>
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-primary tabular-nums">
                    {sfSettings.analysisDepth}
                    <span className="text-[10px] font-sans font-medium px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                      {depthTierLabel(sfSettings.analysisDepth)}
                    </span>
                  </span>
                </div>
                <input
                  id="sf-analysis-depth"
                  type="range"
                  min={10}
                  max={24}
                  step={1}
                  value={sfSettings.analysisDepth}
                  onChange={(e) =>
                    setSfSettings((prev) => ({
                      ...prev,
                      analysisDepth: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-primary cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                  <span>10</span>
                  <span>15</span>
                  <span>20</span>
                  <span>24</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("settings.sfAnalysisDepthHint")}
                </p>
              </div>

              {/* Post-game Review Depth */}
              <div className="rounded-lg border border-border/60 p-3 bg-muted/20 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="sf-review-depth"
                    className="text-xs font-semibold"
                  >
                    {t("settings.sfReviewDepth")}
                  </label>
                  <span className="text-xs font-mono font-semibold text-primary tabular-nums">
                    {sfSettings.gameReviewDepth}
                  </span>
                </div>
                <input
                  id="sf-review-depth"
                  type="range"
                  min={8}
                  max={18}
                  step={1}
                  value={sfSettings.gameReviewDepth}
                  onChange={(e) =>
                    setSfSettings((prev) => ({
                      ...prev,
                      gameReviewDepth: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-primary cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                  <span>8</span>
                  <span>10</span>
                  <span>14</span>
                  <span>18</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("settings.sfReviewDepthHint")}
                </p>
              </div>

              {/* MultiPV (number of lines) */}
              <div className="rounded-lg border border-border/60 p-3 bg-muted/20 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">
                    {t("settings.sfMultiPv")}
                  </span>
                  <span className="text-xs font-mono font-semibold text-primary tabular-nums">
                    {sfSettings.multiPV}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() =>
                        setSfSettings((prev) => ({ ...prev, multiPV: n }))
                      }
                      className={`h-8 rounded-md border text-xs font-mono font-semibold transition-colors cursor-pointer ${
                        sfSettings.multiPV === n
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background hover:bg-secondary"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("settings.sfMultiPvHint")}
                </p>
              </div>

              {/* Hash memory (MB) */}
              <div className="rounded-lg border border-border/60 p-3 bg-muted/20 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">
                    {t("settings.sfHash")}
                  </span>
                  <span className="text-xs font-mono font-semibold text-primary tabular-nums">
                    {sfSettings.hashMb} {t("settings.sfMb")}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {STOCKFISH_HASH_OPTIONS.map((mb) => (
                    <button
                      key={mb}
                      type="button"
                      onClick={() =>
                        setSfSettings((prev) => ({ ...prev, hashMb: mb }))
                      }
                      className={`h-8 rounded-md border text-xs font-mono font-semibold transition-colors cursor-pointer ${
                        sfSettings.hashMb === mb
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background hover:bg-secondary"
                      }`}
                    >
                      {mb}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("settings.sfHashHint")}
                </p>
              </div>

              {/* CPU Threads / Cores (honest single-threaded WASM status) */}
              <div className="rounded-lg border border-border/60 p-3 bg-muted/20 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="sf-threads"
                    className="text-xs font-semibold"
                  >
                    {t("settings.sfThreads")}
                  </label>
                  <span className="text-xs font-mono font-semibold text-primary tabular-nums">
                    {sfSettings.threads} / {maxThreads}
                    <span className="text-[10px] font-sans font-normal text-muted-foreground ml-1.5">
                      ({t("settings.sfHardwareCores", { cores: hardwareCores })}
                      )
                    </span>
                  </span>
                </div>
                <input
                  id="sf-threads"
                  type="range"
                  min={1}
                  max={Math.max(1, maxThreads)}
                  step={1}
                  disabled={!multiThreadSupported}
                  value={sfSettings.threads}
                  onChange={(e) =>
                    setSfSettings((prev) => ({
                      ...prev,
                      threads: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-primary disabled:opacity-50"
                />
                {!multiThreadSupported && (
                  <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground leading-snug">
                    <Info className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                    <span>{t("settings.sfThreadsSingleHint")}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ── TAB 3: TTS Voiceover Settings ──────────────────────────────── */}
          {activeTab === "tts" && (
            <div role="tabpanel" className="space-y-4">
              <div className="space-y-3 rounded-lg border border-border/60 p-3 bg-muted/20">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <Volume2 className="h-3.5 w-3.5 text-primary" />
                    {t("settings.ttsTitle")}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px] gap-1"
                    onClick={handleTestVoice}
                  >
                    {testingVoice ? (
                      <>
                        <Square className="h-3 w-3" />
                        {t("common.stop")}
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3 w-3" />
                        {t("settings.testVoice")}
                      </>
                    )}
                  </Button>
                </div>

                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ttsEnabled}
                      onChange={(e) => setTtsEnabled(e.target.checked)}
                    />
                    {t("settings.ttsEnable")}
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ttsAutoSpeak}
                      disabled={!ttsEnabled}
                      onChange={(e) => setTtsAutoSpeak(e.target.checked)}
                    />
                    {t("settings.ttsAuto")}
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">
                      {t("settings.ttsEngine")}
                    </label>
                    <select
                      value={ttsEngine}
                      disabled={!ttsEnabled}
                      onChange={(e) => setTtsEngine(e.target.value)}
                      className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="piper">
                        {t("settings.ttsEnginePiper")}
                      </option>
                      <option value="piper-wasm">
                        {t("settings.ttsEnginePiperWasm")}
                      </option>
                      <option value="edge">
                        {t("settings.ttsEngineEdge")}
                      </option>
                      <option value="browser">
                        {t("settings.ttsEngineBrowser")}
                      </option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">
                      {t("settings.ttsVoice")}
                    </label>
                    {ttsEngine === "piper" || ttsEngine === "piper-wasm" ? (
                      <select
                        value={ttsPiperVoice}
                        disabled={!ttsEnabled}
                        onChange={(e) => setTtsPiperVoice(e.target.value)}
                        className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {PIPER_VOICES.map((v) => {
                          const usesBrowserWasm =
                            ttsEngine === "piper-wasm" || !isLocalApiHost();
                          const isCached = usesBrowserWasm
                            ? cachedWasmVoices.includes(v.id)
                            : engineStatus?.piper?.voices?.includes(v.id);
                          const suffix = usesBrowserWasm
                            ? isCached
                              ? " ✓"
                              : ""
                            : engineStatus?.piper && !isCached
                              ? " — не скачан"
                              : "";
                          return (
                            <option key={v.id} value={v.id}>
                              {v.label}
                              {suffix}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <select
                        value={ttsVoice}
                        disabled={!ttsEnabled || ttsEngine !== "edge"}
                        onChange={(e) => setTtsVoice(e.target.value)}
                        className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {EDGE_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {ttsEnabled &&
                  (ttsEngine === "piper-wasm" ||
                    (ttsEngine === "piper" && !isLocalApiHost())) && (
                    <div className="rounded-md border border-border/70 bg-background/60 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                          {cachedWasmVoices.includes(ttsPiperVoice) ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                                {t("settings.ttsWasmCached")}
                              </span>
                            </>
                          ) : (
                            <span>{t("settings.ttsWasmNotCached")}</span>
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!cachedWasmVoices.includes(ttsPiperVoice) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-[11px] gap-1.5"
                            disabled={
                              wasmDownload.phase === "downloading" ||
                              wasmDownload.phase === "initializing"
                            }
                            onClick={() => {
                              ensurePiperVoiceReady(ttsPiperVoice).catch(
                                () => {},
                              );
                            }}
                          >
                            {wasmDownload.phase === "downloading" ||
                            wasmDownload.phase === "initializing" ? (
                              <>
                                <Loader2 className="h-3 w-3 animate-spin" />
                                {t("settings.ttsWasmDownloading", {
                                  pct: wasmDownload.percent,
                                })}
                              </>
                            ) : (
                              <>
                                <Download className="h-3 w-3" />
                                {t("settings.ttsWasmDownloadBtn")}
                              </>
                            )}
                          </Button>
                        )}
                        {cachedWasmVoices.length > 0 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[11px] gap-1 text-muted-foreground hover:text-destructive"
                            onClick={async () => {
                              await clearPiperWasmCache();
                              setCachedWasmVoices([]);
                            }}
                          >
                            <Trash2 className="h-3 w-3" />
                            {t("settings.ttsWasmClearCache")}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                {ttsEnabled &&
                  ttsEngine === "piper" &&
                  isLocalApiHost() &&
                  engineStatus?.piper &&
                  !engineStatus.piper.voices?.includes(ttsPiperVoice) && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      {t("settings.ttsPiperMissing")}
                    </p>
                  )}
                {ttsEnabled && ttsEngine !== "browser" && (
                  <p className="text-[11px] text-muted-foreground">
                    {t("settings.ttsFallbackHint")}
                  </p>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{t("settings.ttsRate")}</span>
                    <span className="font-mono">{ttsRate.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.4}
                    step={0.05}
                    value={ttsRate}
                    disabled={!ttsEnabled}
                    onChange={(e) => setTtsRate(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="flex justify-end gap-2 px-6 py-3.5 border-t border-border/60 bg-card shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button onClick={handleSave}>{t("common.save")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SettingsDialog;
