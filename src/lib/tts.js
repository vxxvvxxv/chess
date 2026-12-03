import { toast } from "sonner";

import { t } from "@/lib/i18n";
import {
  EDGE_VOICES,
  getCoachLanguage,
  getTtsSettings,
  getTtsVoiceLang,
  PIPER_VOICES,
} from "@/lib/settings";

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
  // Combining acute keeps the lone letter stressed ("а́ 6"); without it the
  // engines read it as the unstressed conjunction "а".
  a: "а\u0301",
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

const MOVE_START = "\u0001";
const MOVE_END = "\u0002";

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

  // Square ranges like "a1-h8" → "а 1 — аш 8" (a pause instead of a hyphen).
  text = text.replace(
    /\b([a-h][1-8])[-–—]([a-h][1-8])\b/g,
    (_, from, to) => `${from} — ${to}`,
  );

  // Expanded moves are wrapped in sentinels so consecutive moves can be
  // separated by commas afterwards (otherwise TTS reads them as one phrase).
  const expander = (token) =>
    `${MOVE_START}${(lang === "ru" ? expandSanTokenRu : expandSanTokenEn)(token)}${MOVE_END}`;

  // Expand castling first
  text = text.replace(/\b(O-O-O|0-0-0|O-O|0-0)([+#!?]*)/g, (match) =>
    expander(match),
  );

  // Expand SAN piece moves & pawn captures & squares
  text = text.replace(
    /(^|[\s(,;:"'«—–-])((?:Кр|[KQRBNФЛСК])[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBNФЛСК])?[+#]?[!?]*|[a-h]x[a-h][1-8](?:=[QRBNФЛСК])?[+#]?[!?]*|[a-h][1-8](?:=[QRBNФЛСК])[+#]?[!?]*|\b[a-h][1-8][+#]?)(?=$|[\s).,;:!?"'»—–-])/g,
    (full, prefix, token) => `${prefix}${expander(token)}`,
  );

  text = text
    // "Nf3 Nc6" → "конь эф 3, конь цэ 6"; "e5 2. Nf3" → "е 5, 2. конь эф 3"
    .replace(
      new RegExp(`${MOVE_END}(?=[ \\t]+(?:${MOVE_START}|\\d+\\.\\s))`, "g"),
      `${MOVE_END},`,
    )
    .replaceAll(MOVE_START, "")
    .replaceAll(MOVE_END, "");

  // Clean evaluation markers like [+0.85] -> оценка плюс 0,85
  if (lang === "ru") {
    text = text
      .replace(
        /(оценка\s*:?\s*)?\[([+-])(\d+(?:\.\d+)?)\]/gi,
        (_, label, sign, value) =>
          `${label ? label.trimEnd() : "оценка"} ${sign === "+" ? "плюс" : "минус"} ${value}`,
      )
      .replace(/\bM(\d+)\b/g, "мат в $1")
      // Russian decimals use a comma: "2.35" is read as "два и тридцать пять".
      .replace(/(\d)\.(\d)/g, "$1,$2");
  }

  return text
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, ". ")
    .replace(/\s{2,}/g, " ")
    .replace(/\.\s*\./g, ".")
    .trim();
};

// ── Global Playback Manager ───────────────────────────────────────────────────
//
// Engines are tried in order (Piper → Edge → browser speechSynthesis). Server
// engines stream into a plain <audio> element: POST /api/tts returns a stream
// URL and audio starts while the rest is still being synthesized.

const ENGINE_CHAINS = {
  piper: ["piper", "edge", "browser"],
  edge: ["edge", "browser"],
  browser: ["browser"],
};
// No sound within this time → treat the engine as failed and fall back.
const SERVER_START_TIMEOUT_MS = 15_000;
const BROWSER_VOICES_TIMEOUT_MS = 1_500;

let currentAudio = null;
let currentAbortController = null;
let cancelCurrentPlayback = null;
let currentSpeakingId = null;
let currentStatus = null; // null | "loading" | "speaking"
// Bumped on every start/stop: async work from an older request checks it.
let playbackSeq = 0;
const listeners = new Set();

const snapshot = () => ({
  isSpeaking: currentSpeakingId !== null,
  isLoading: currentStatus === "loading",
  status: currentStatus,
  speakingId: currentSpeakingId,
});

const notifyListeners = () => {
  const state = snapshot();
  for (const listener of listeners) {
    listener(state);
  }
};

const setStatus = (status) => {
  currentStatus = status;
  notifyListeners();
};

const isCurrent = (seq) => seq === playbackSeq;

const notify = (kind, key, parameters) => {
  // One toast per message type: a repeated failure replaces the old toast.
  toast[kind](t(key, parameters), { id: `tts-${key}` });
};

export const subscribeTtsState = (listener) => {
  listeners.add(listener);
  listener(snapshot());
  return () => listeners.delete(listener);
};

const releaseAudio = () => {
  if (!currentAudio) return;
  const audio = currentAudio;
  currentAudio = null;
  audio.onplaying = null;
  audio.onended = null;
  audio.onerror = null;
  try {
    audio.pause();
    audio.removeAttribute("src");
    audio.load(); // drops the HTTP stream → the server cancels synthesis
  } catch {
    // ignore
  }
};

export const stopSpeaking = () => {
  playbackSeq += 1;
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
  if (cancelCurrentPlayback) {
    const cancel = cancelCurrentPlayback;
    cancelCurrentPlayback = null;
    cancel();
  }
  releaseAudio();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  currentSpeakingId = null;
  currentStatus = null;
  notifyListeners();
};

const describeMediaError = (audio) => {
  const code = audio?.error?.code;
  if (code === 2) return "network error";
  if (code === 3) return "decode error";
  if (code === 4) return "the server returned no audio";
  return audio?.error?.message || "audio error";
};

/** Stream `text` from /api/tts through an <audio> element. */
const playOnServer = async ({ engine, voice, text, rate, seq }) => {
  const controller = new AbortController();
  currentAbortController = controller;

  let response;
  let payload = null;
  try {
    response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, engine, voice, rate }),
      signal: controller.signal,
    });
    payload = await response.json().catch(() => null);
  } catch (error) {
    if (!isCurrent(seq) || error?.name === "AbortError") {
      return { status: "aborted" };
    }
    return { status: "failed", reason: error?.message || "network error" };
  }
  if (!isCurrent(seq)) return { status: "aborted" };
  if (!response.ok || !payload?.url) {
    return {
      status: response.status === 503 ? "unavailable" : "failed",
      reason: payload?.error?.message || `HTTP ${response.status}`,
    };
  }

  if (payload.contentType === "audio/wav" && getAudioContextClass()) {
    return playPcmStream({ url: payload.url, controller, seq });
  }
  return playWithAudioElement({ url: payload.url, seq });
};

const getAudioContextClass = () =>
  typeof window === "undefined"
    ? null
    : window.AudioContext || window.webkitAudioContext || null;

let sharedAudioContext = null;

/**
 * Piper streams PCM16 WAV. An <audio> element buffers most of such a stream
 * before it starts (0.7–1.7 s), so play the chunks through Web Audio as they
 * arrive instead: the first sentence sounds ~150 ms after the request.
 */
const playPcmStream = async ({ url, controller, seq }) => {
  const AudioContextClass = getAudioContextClass();
  sharedAudioContext ??= new AudioContextClass();
  const context = sharedAudioContext;
  if (context.state === "suspended") {
    await context.resume().catch(() => {});
  }
  if (!isCurrent(seq)) return { status: "aborted" };
  if (context.state !== "running") return { status: "blocked" };

  const sources = [];
  let started = false;
  let finishTimer = null;
  let settled = false;
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  const settle = (result) => {
    if (settled) return;
    settled = true;
    clearTimeout(finishTimer);
    if (cancelCurrentPlayback === cancel) cancelCurrentPlayback = null;
    if (result.status !== "played") {
      for (const source of sources) {
        try {
          source.stop();
        } catch {
          // already stopped
        }
      }
    }
    resolveDone(result);
  };
  const cancel = () => {
    controller.abort();
    settle({ status: "aborted" });
  };
  cancelCurrentPlayback = cancel;

  const startTimer = setTimeout(() => {
    if (!started) {
      controller.abort();
      settle({ status: "failed", reason: "no audio in time" });
    }
  }, SERVER_START_TIMEOUT_MS);

  (async () => {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`);
    }
    const reader = response.body.getReader();
    let header = new Uint8Array(0);
    let sampleRate = 0;
    let carry = null; // odd trailing byte between chunks
    let playHead = 0;

    while (!settled) {
      const { done: streamDone, value } = await reader.read();
      if (streamDone) break;
      let bytes = value;
      if (!sampleRate) {
        const merged = new Uint8Array(header.length + bytes.length);
        merged.set(header);
        merged.set(bytes, header.length);
        if (merged.length < 44) {
          header = merged;
          continue;
        }
        sampleRate = new DataView(merged.buffer).getUint32(24, true);
        bytes = merged.subarray(44);
      }
      if (carry) {
        const merged = new Uint8Array(bytes.length + 1);
        merged[0] = carry;
        merged.set(bytes, 1);
        bytes = merged;
        carry = null;
      }
      if (bytes.length % 2 === 1) {
        carry = bytes[bytes.length - 1];
        bytes = bytes.subarray(0, -1);
      }
      if (bytes.length === 0 || settled) continue;

      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      const samples = new Float32Array(bytes.length / 2);
      for (let index = 0; index < samples.length; index += 1) {
        samples[index] = view.getInt16(index * 2, true) / 32768;
      }
      const buffer = context.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      playHead = Math.max(playHead, context.currentTime + 0.03);
      source.start(playHead);
      playHead += buffer.duration;
      sources.push(source);

      if (!started) {
        started = true;
        clearTimeout(startTimer);
        if (isCurrent(seq)) setStatus("speaking");
      }
    }
    if (settled) return;
    if (!started) {
      settle({ status: "failed", reason: "empty audio" });
      return;
    }
    // Stream finished: wait until the scheduled audio has been played.
    finishTimer = setTimeout(
      () => settle({ status: "played" }),
      Math.max(0, (playHead - context.currentTime) * 1000) + 50,
    );
  })().catch((error) => {
    clearTimeout(startTimer);
    if (settled) return;
    if (!isCurrent(seq) || error?.name === "AbortError") {
      settle({ status: "aborted" });
      return;
    }
    settle({
      status: started ? "interrupted" : "failed",
      reason: error?.message || "stream error",
    });
  });

  return done;
};

const playWithAudioElement = ({ url, seq }) =>
  new Promise((resolve) => {
    const audio = new window.Audio();
    currentAudio = audio;
    let started = false;
    let settled = false;
    let startTimer = null;

    const settle = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(startTimer);
      if (cancelCurrentPlayback === cancel) cancelCurrentPlayback = null;
      if (currentAudio === audio && result.status !== "played") releaseAudio();
      resolve(result);
    };
    const cancel = () => settle({ status: "aborted" });
    cancelCurrentPlayback = cancel;

    startTimer = setTimeout(() => {
      if (!started) settle({ status: "failed", reason: "no audio in time" });
    }, SERVER_START_TIMEOUT_MS);

    audio.onplaying = () => {
      if (!isCurrent(seq)) return;
      started = true;
      setStatus("speaking");
    };
    audio.onended = () => settle({ status: "played" });
    audio.onerror = () =>
      settle({
        status: started ? "interrupted" : "failed",
        reason: describeMediaError(audio),
      });

    audio.src = url;
    audio.play().catch((error) => {
      if (!isCurrent(seq)) {
        settle({ status: "aborted" });
      } else if (error?.name === "NotAllowedError") {
        settle({ status: "blocked" });
      } else if (error?.name !== "AbortError") {
        settle({
          status: started ? "interrupted" : "failed",
          reason: error?.message || "playback error",
        });
      }
      // AbortError: the load was replaced; onerror/onended decide.
    });
  });

const waitForBrowserVoices = (synth) =>
  new Promise((resolve) => {
    let timer = null;
    const finish = () => {
      clearTimeout(timer);
      synth.removeEventListener?.("voiceschanged", finish);
      resolve(synth.getVoices());
    };
    timer = setTimeout(finish, BROWSER_VOICES_TIMEOUT_MS);
    synth.addEventListener?.("voiceschanged", finish);
  });

const findBrowserVoice = (voices, lang) =>
  voices.find((voice) =>
    String(voice.lang || "")
      .toLowerCase()
      .replace("_", "-")
      .startsWith(lang),
  ) || null;

const speakNowWithBrowser = (synth, voices, { text, lang, rate, seq }) => {
  // Without a voice for the language Chrome/Firefox on Linux stay silent
  // (no speech-dispatcher / no Russian voice), so say so instead.
  const voice = findBrowserVoice(voices, lang);
  if (!voice) {
    notify("error", "tts.noBrowserVoice", { lang });
    return Promise.resolve({ status: "failed", reason: "no voice" });
  }

  return new Promise((resolve) => {
    try {
      synth.cancel();
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = voice.lang || (lang === "ru" ? "ru-RU" : "en-US");
      utterance.voice = voice;
      utterance.rate = rate;
      utterance.onstart = () => {
        if (isCurrent(seq)) setStatus("speaking");
      };
      utterance.onend = () => resolve({ status: "played" });
      utterance.onerror = (event) =>
        resolve({
          status: event?.error === "interrupted" ? "aborted" : "failed",
          reason: event?.error,
        });
      synth.speak(utterance);
      if (isCurrent(seq)) setStatus("speaking");
    } catch (error) {
      resolve({ status: "failed", reason: error?.message });
    }
  });
};

const speakWithBrowser = ({ text, lang, rate, seq }) => {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    !window.SpeechSynthesisUtterance
  ) {
    notify("error", "tts.noSpeechSynthesis");
    return Promise.resolve({ status: "failed", reason: "unsupported" });
  }
  const synth = window.speechSynthesis;
  const voices = synth.getVoices();
  // Voices often load asynchronously: wait for `voiceschanged` once.
  if (voices.length > 0) {
    return speakNowWithBrowser(synth, voices, { text, lang, rate, seq });
  }
  return waitForBrowserVoices(synth).then((loaded) =>
    isCurrent(seq)
      ? speakNowWithBrowser(synth, loaded, { text, lang, rate, seq })
      : { status: "aborted" },
  );
};

const pickVoice = (voices, current, lang) =>
  voices.find((voice) => voice.id === current && voice.lang === lang)?.id ||
  voices.find((voice) => voice.lang === lang)?.id ||
  current;

const FALLBACK_MESSAGES = {
  piper: "tts.piperUnavailable",
  edge: "tts.edgeFailed",
};

/**
 * Speak text with the configured engine and fall back along
 * Piper (local) → Edge (online) → browser speechSynthesis, with a toast
 * explaining every fallback.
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
  const lang = getTtsVoiceLang(settings) || getCoachLanguage() || "ru";
  const spokenText = normalizeChessTextForSpeech(rawText, lang);
  if (!spokenText) return false;

  // Toggle off if user clicked the same message that is currently speaking
  if (toggle && currentSpeakingId === id) {
    stopSpeaking();
    return false;
  }

  stopSpeaking();
  const seq = playbackSeq;
  currentSpeakingId = id;
  setStatus("loading");

  const rate = settings.rate || 1.05;
  const chain = ENGINE_CHAINS[settings.engine] || ENGINE_CHAINS.piper;
  const finish = () => {
    if (isCurrent(seq)) stopSpeaking();
  };

  for (let index = 0; index < chain.length; index += 1) {
    const engine = chain[index];
    if (!isCurrent(seq)) return false;

    const result =
      engine === "browser"
        ? await speakWithBrowser({ text: spokenText, lang, rate, seq })
        : await playOnServer({
            engine,
            voice:
              engine === "piper"
                ? pickVoice(PIPER_VOICES, settings.piperVoice, lang)
                : pickVoice(EDGE_VOICES, settings.voice, lang),
            text: spokenText,
            rate,
            seq,
          });

    if (!isCurrent(seq)) return false;
    if (result.status === "played") {
      finish();
      return true;
    }
    if (result.status === "aborted") return false;
    if (result.status === "blocked") {
      notify("warning", "tts.autoplayBlocked");
      finish();
      return false;
    }
    if (result.status === "interrupted") {
      notify("error", "tts.streamFailed", { reason: result.reason });
      finish();
      return false;
    }

    // "unavailable" / "failed" before any sound → next engine
    const next = chain[index + 1];
    if (!next) break;
    if (FALLBACK_MESSAGES[engine]) {
      notify("warning", FALLBACK_MESSAGES[engine], {
        reason: result.reason || "error",
      });
    }
    currentAbortController = null;
    setStatus("loading");
  }

  finish();
  return false;
};

const warmedVoices = new Set();

/** Preload the Piper model in the dev server so the first phrase is instant. */
export const prewarmTts = () => {
  try {
    const settings = getTtsSettings();
    if (!settings.enabled || settings.engine !== "piper") return;
    if (warmedVoices.has(settings.piperVoice)) return;
    warmedVoices.add(settings.piperVoice);
    const query = new URLSearchParams({
      warmup: "piper",
      voice: settings.piperVoice,
    });
    fetch(`/api/tts/engines?${query}`).catch(() => {});
  } catch {
    // best-effort
  }
};

/** Which server engines can run right now (for the settings dialog). */
export const fetchTtsEngineStatus = async () => {
  try {
    const response = await fetch("/api/tts/engines");
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
};
