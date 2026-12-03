import { getCoachLanguage, getTtsSettings } from "@/lib/settings";

// ── Chess notation → spoken Russian/English text ──────────────────────────────

const RU_PIECES = {
  K: "король",
  Q: "ферзь",
  R: "ладья",
  B: "слон",
  N: "конь",
  Кр: "король",
  Ф: "ферзь",
  Л: "ладья",
  С: "слон",
  К: "конь",
};

const RU_PROMOTION = {
  Q: "ферзя",
  R: "ладью",
  B: "слона",
  N: "коня",
  Ф: "ферзя",
  Л: "ладью",
  С: "слона",
  К: "коня",
};

const RU_FILES = {
  a: "а",
  b: "бэ",
  c: "цэ",
  d: "дэ",
  e: "е",
  f: "эф",
  g: "жэ",
  h: "аш",
};

const EN_PIECES = {
  K: "King",
  Q: "Queen",
  R: "Rook",
  B: "Bishop",
  N: "Knight",
};

const EN_PROMOTION = {
  Q: "Queen",
  R: "Rook",
  B: "Bishop",
  N: "Knight",
};

const speakSquareRu = (sq) => {
  if (!sq || sq.length !== 2) return sq;
  const file = RU_FILES[sq[0]] || sq[0];
  return `${file} ${sq[1]}`;
};

const expandSanTokenRu = (token) => {
  if (/^(O-O-O|0-0-0)([+#!?]*)$/.test(token)) {
    const suffix = token.match(/[+#]+/)?.[0] || "";
    const end = suffix.includes("#")
      ? ", мат"
      : suffix.includes("+")
        ? ", шах"
        : "";
    return `длинная рокировка${end}`;
  }
  if (/^(O-O|0-0)([+#!?]*)$/.test(token)) {
    const suffix = token.match(/[+#]+/)?.[0] || "";
    const end = suffix.includes("#")
      ? ", мат"
      : suffix.includes("+")
        ? ", шах"
        : "";
    return `короткая рокировка${end}`;
  }

  // Piece move: e.g. Nf3, Bxe5+, Rfd1, Nbd2, Кf3, Фxh7#
  const pieceMatch = token.match(
    /^(Кр|[KQRBNФЛСК])([a-h]?[1-8]?)(x?)([a-h][1-8])(=([QRBNФЛСК]))?([+#])?[!?]*$/,
  );
  if (pieceMatch) {
    const [, piece, disambig, capture, target, , promo, check] = pieceMatch;
    const parts = [RU_PIECES[piece] || piece];
    if (disambig) {
      parts.push([...disambig].map((ch) => RU_FILES[ch] || ch).join(" "));
    }
    if (capture) parts.push("бьёт");
    parts.push(speakSquareRu(target));
    if (promo) parts.push(`с превращением в ${RU_PROMOTION[promo] || promo}`);
    if (check === "#") parts.push("мат");
    else if (check === "+") parts.push("шах");
    return parts.join(" ");
  }

  // Pawn capture or push: e.g. exd5, e4, e8=Q+, d5#
  const pawnMatch = token.match(
    /^([a-h])?(x?)([a-h][1-8])(=([QRBNФЛСК]))?([+#])?[!?]*$/,
  );
  if (pawnMatch) {
    const [, fromFile, capture, target, , promo, check] = pawnMatch;
    // Only expand bare pawn move if it has capture/promo/check OR is a valid square
    if (!fromFile && !capture && !promo && !check) {
      return speakSquareRu(target);
    }
    const parts = [];
    if (fromFile && capture) {
      parts.push(RU_FILES[fromFile] || fromFile, "бьёт");
    } else if (capture) {
      parts.push("бьёт");
    }
    parts.push(speakSquareRu(target));
    if (promo) parts.push(`с превращением в ${RU_PROMOTION[promo] || promo}`);
    if (check === "#") parts.push("мат");
    else if (check === "+") parts.push("шах");
    return parts.join(" ");
  }

  return token;
};

const expandSanTokenEn = (token) => {
  if (/^(O-O-O|0-0-0)/.test(token)) return "queenside castling";
  if (/^(O-O|0-0)/.test(token)) return "kingside castling";

  const pieceMatch = token.match(
    /^([KQRBN])([a-h]?[1-8]?)(x?)([a-h][1-8])(=([QRBN]))?([+#])?[!?]*$/,
  );
  if (pieceMatch) {
    const [, piece, disambig, capture, target, , promo, check] = pieceMatch;
    const parts = [EN_PIECES[piece] || piece];
    if (disambig) parts.push(disambig);
    parts.push(capture ? "takes" : "to", target);
    if (promo) parts.push(`promotes to ${EN_PROMOTION[promo] || promo}`);
    if (check === "#") parts.push("checkmate");
    else if (check === "+") parts.push("check");
    return parts.join(" ");
  }

  const pawnMatch = token.match(
    /^([a-h])(x)([a-h][1-8])(=([QRBN]))?([+#])?[!?]*$/,
  );
  if (pawnMatch) {
    const [, fromFile, , target, , promo, check] = pawnMatch;
    const parts = [fromFile, "takes", target];
    if (promo) parts.push(`promotes to ${EN_PROMOTION[promo] || promo}`);
    if (check === "#") parts.push("checkmate");
    else if (check === "+") parts.push("check");
    return parts.join(" ");
  }

  return token;
};

/**
 * Clean markdown & expand chess SAN notation into natural speech text.
 */
export const normalizeChessTextForSpeech = (rawText, lang = "ru") => {
  if (!rawText || typeof rawText !== "string") return "";

  let text = rawText
    // Remove FEN lines / strings completely
    .replace(/\*\*FEN:\*\*[^\n]*/gi, "")
    .replace(
      /\b[rnbqkpRNBQKP1-8]{1,8}(?:\/[rnbqkpRNBQKP1-8]{1,8}){7}\s+[wb]\s+[KQkq-]+\s+[a-h36-]+\s+\d+\s+\d+\b/g,
      "",
    )
    // Remove markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Strip markdown formatting
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/^\s*[-•→]\s+/gm, "")
    // Strip emojis & decorative symbols
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    // Replace move numbers like "1." or "12..." cleanly
    .replace(
      /\b(\d+)\.\.\./g,
      lang === "ru" ? "ход $1 чёрных, " : "move $1 black, ",
    )
    .replace(/\b(\d+)\.(?=[A-Za-zА-Яа-я])/g, "$1. ");

  const expander = lang === "ru" ? expandSanTokenRu : expandSanTokenEn;

  // Expand castling first
  text = text.replace(/\b(O-O-O|0-0-0|O-O|0-0)([+#!?]*)/g, (match) =>
    expander(match),
  );

  // Expand SAN piece moves & pawn captures & squares
  text = text.replace(
    /(^|[\s(,;:"'«—–-])((?:Кр|[KQRBNФЛСК])[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBNФЛСК])?[+#]?[!?]*|[a-h]x[a-h][1-8](?:=[QRBNФЛСК])?[+#]?[!?]*|[a-h][1-8](?:=[QRBNФЛСК])[+#]?[!?]*|\b[a-h][1-8][+#]?)(?=$|[\s).,;:!?"'»—–-])/g,
    (full, prefix, token) => `${prefix}${expander(token)}`,
  );

  // Clean evaluation markers like [+0.85] -> оценка плюс 0.85
  if (lang === "ru") {
    text = text
      .replace(/\[([+-]\d+(?:\.\d+)?)\]/g, (_, value) =>
        value.startsWith("+")
          ? `оценка плюс ${value.slice(1)}`
          : `оценка минус ${value.slice(1)}`,
      )
      .replace(/\bM(\d+)\b/g, "мат в $1");
  }

  return text
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, ". ")
    .replace(/\s{2,}/g, " ")
    .replace(/\.\s*\./g, ".")
    .trim();
};

// ── Global Playback Manager ───────────────────────────────────────────────────

let currentAudio = null;
let currentObjectUrl = null;
let currentAbortController = null;
let currentSpeakingId = null;
const listeners = new Set();

const notifyListeners = () => {
  const snapshot = {
    isSpeaking: currentSpeakingId !== null,
    speakingId: currentSpeakingId,
  };
  for (const listener of listeners) {
    listener(snapshot);
  }
};

export const subscribeTtsState = (listener) => {
  listeners.add(listener);
  listener({
    isSpeaking: currentSpeakingId !== null,
    speakingId: currentSpeakingId,
  });
  return () => listeners.delete(listener);
};

export const stopSpeaking = () => {
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = "";
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (currentObjectUrl) {
    URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  currentSpeakingId = null;
  notifyListeners();
};

const speakWithBrowser = (spokenText, { lang, rate, id }) =>
  new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      currentSpeakingId = null;
      notifyListeners();
      resolve(false);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(spokenText);
      const targetLang = lang === "ru" ? "ru-RU" : "en-US";
      utterance.lang = targetLang;
      utterance.rate = rate;

      const voices = window.speechSynthesis.getVoices();
      const matchingVoice =
        voices.find((v) => v.lang?.toLowerCase().startsWith(lang)) || null;
      if (matchingVoice) utterance.voice = matchingVoice;

      utterance.onend = () => {
        if (currentSpeakingId === id) {
          currentSpeakingId = null;
          notifyListeners();
        }
        resolve(true);
      };
      utterance.onerror = () => {
        if (currentSpeakingId === id) {
          currentSpeakingId = null;
          notifyListeners();
        }
        resolve(false);
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      currentSpeakingId = null;
      notifyListeners();
      resolve(false);
    }
  });

/**
 * Speak text using configured TTS engine (Edge Neural TTS via /api/tts with automatic
 * fallback to browser SpeechSynthesis).
 *
 * By default a new call always (re)starts speech, even with the same `id` —
 * this is what auto-speak needs. Pass `toggle: true` for speaker buttons, where
 * clicking the message that is currently speaking should stop it instead.
 */
export const speakText = async (
  rawText,
  { id = "global", overrideSettings = null, toggle = false } = {},
) => {
  const settings = overrideSettings
    ? { ...getTtsSettings(), ...overrideSettings }
    : getTtsSettings();

  if (!settings.enabled && !overrideSettings) return false;

  // The voice decides how text is normalized (a Russian voice must read
  // Russian notation even if the coach language is English); fall back to
  // the coach language only for voices without a known locale.
  const lang = settings.voice?.startsWith("en-")
    ? "en"
    : settings.voice?.startsWith("ru-")
      ? "ru"
      : getCoachLanguage() || "ru";
  const spokenText = normalizeChessTextForSpeech(rawText, lang);
  if (!spokenText) return false;

  // Toggle off if user clicked the same message that is currently speaking
  if (toggle && currentSpeakingId === id) {
    stopSpeaking();
    return false;
  }

  stopSpeaking();
  currentSpeakingId = id;
  notifyListeners();

  if (settings.engine === "browser") {
    return speakWithBrowser(spokenText, { lang, rate: settings.rate, id });
  }

  const abortController = new AbortController();
  currentAbortController = abortController;

  try {
    const response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: spokenText,
        voice: settings.voice || "ru-RU-DmitryNeural",
        rate: settings.rate || 1.05,
      }),
      signal: abortController.signal,
    });

    if (!response.ok) {
      throw new Error(`Edge TTS HTTP ${response.status}`);
    }

    const blob = await response.blob();
    if (abortController.signal.aborted || currentSpeakingId !== id) {
      return false;
    }

    const url = URL.createObjectURL(blob);
    currentObjectUrl = url;
    const audio = new window.Audio(url);
    currentAudio = audio;

    return await new Promise((resolve) => {
      audio.onended = () => {
        if (currentSpeakingId === id) {
          stopSpeaking();
        }
        resolve(true);
      };
      audio.onerror = () => {
        if (currentSpeakingId === id) {
          stopSpeaking();
        }
        resolve(false);
      };
      audio.play().catch(async () => {
        // Fallback to browser TTS if autoplay or audio decode fails
        if (currentSpeakingId === id) {
          const ok = await speakWithBrowser(spokenText, {
            lang,
            rate: settings.rate,
            id,
          });
          resolve(ok);
        } else {
          resolve(false);
        }
      });
    });
  } catch (error) {
    if (error?.name === "AbortError" || currentSpeakingId !== id) {
      return false;
    }
    // Graceful fallback to browser speech synthesis when Edge TTS is unreachable
    return speakWithBrowser(spokenText, { lang, rate: settings.rate, id });
  }
};
