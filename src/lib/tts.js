import { toast } from "sonner";

import { stripBoardMarkers } from "@/lib/board-annotations";
import { tablesForSpeech } from "@/lib/markdown-tables";
import { t } from "@/lib/i18n";
import {
  DEFAULT_TTS_SETTINGS,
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

  // Tables: no pipes read aloud (rows → "a — b", separators dropped).
  let text = stripBoardMarkers(tablesForSpeech(rawText))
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
    // Horizontal rules ("---") would be read as punctuation noise.
    .replace(/^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, "")
    .replace(/^\s*[-•→]\s+/gm, "")
    // Drop outline numbers ("1. Почему ход плохой", "2) План") so they are not
    // read aloud as "один", but keep move numbers like "1. e4" / "1. Nf3".
    .replace(/^[ \t]*\d{1,2}\)[ \t]+/gm, "")
    .replace(
      /^[ \t]*\d{1,2}\.[ \t]+(?!(?:Кр|[KQRBNФЛСК])?[a-h]?[1-8]?x?[a-h][1-8]|O-O|0-0)/gm,
      "",
    )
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

  return (
    text
      // Leftover markdown markers (e.g. a "**" cut off by segmentation).
      .replace(/[*`#]+/g, "")
      .replace(/\n{2,}/g, ". ")
      .replace(/\n/g, ". ")
      .replace(/\s{2,}/g, " ")
      .replace(/\.\s*\./g, ".")
      .trim()
  );
};

// ── Speech segments with cues (board sync) ────────────────────────────────────

// Silence after a segment (seconds, at rate 1): a sentence, a line (list
// item, heading) and a paragraph (blank line) get growing pauses.
export const SPEECH_PAUSES = { sentence: 0.35, line: 0.55, paragraph: 0.9 };

/**
 * Split text into spoken segments — sentences, line by line — with the pause
 * that follows each one, and attach cues to them. A cue
 * `{ offset, run, delay? }` (offset = index in `rawText`) gets the fraction of
 * its segment's spoken text that precedes it, so playback can call `run`
 * (`delay` seconds later) roughly when the voice reaches that point.
 * @returns {{ text: string, pause: number, cues: { fraction: number, delay: number, run: Function }[] }[]}
 */
export const buildSpeechSegments = (rawText, cues = [], lang = "ru") => {
  if (!rawText || typeof rawText !== "string") return [];
  const pieces = [];
  for (const line of rawText.matchAll(/[^\n]+/g)) {
    const lineText = line[0];
    const lineEnd = line.index + lineText.length;
    const newlines = /^\n*/.exec(rawText.slice(lineEnd))[0].length;
    const linePause =
      lineEnd >= rawText.trimEnd().length
        ? 0
        : newlines >= 2
          ? SPEECH_PAUSES.paragraph
          : SPEECH_PAUSES.line;
    let cursor = 0;
    for (const end of lineText.matchAll(/[.!?…]+(?=\s+\S)/g)) {
      // "1. e4", "2.35": a dot after a digit does not end a sentence.
      if (/\d/.test(lineText[end.index - 1] || "")) continue;
      const stop = end.index + end[0].length;
      pieces.push({
        start: line.index + cursor,
        end: line.index + stop,
        pause: SPEECH_PAUSES.sentence,
      });
      cursor = stop;
    }
    pieces.push({ start: line.index + cursor, end: lineEnd, pause: linePause });
  }

  const sortedCues = [...cues]
    .filter((cue) => typeof cue?.run === "function")
    .sort((a, b) => a.offset - b.offset);
  const toCue = (cue, fraction) => ({
    run: cue.run,
    fraction,
    delay: Number(cue.delay) || 0,
  });
  const segments = [];
  let carried = []; // cues of silent pieces → start of the next segment
  for (const piece of pieces) {
    const text = normalizeChessTextForSpeech(
      rawText.slice(piece.start, piece.end),
      lang,
    );
    const inside = sortedCues.filter(
      (cue) => cue.offset >= piece.start && cue.offset < piece.end,
    );
    if (!text) {
      // A silent piece (a marker, a rule) keeps the bigger pause.
      carried.push(...inside);
      const previous = segments.at(-1);
      if (previous) previous.pause = Math.max(previous.pause, piece.pause);
      continue;
    }
    const segmentCues = carried.map((cue) => toCue(cue, 0));
    carried = [];
    for (const cue of inside) {
      const before = normalizeChessTextForSpeech(
        rawText.slice(piece.start, cue.offset),
        lang,
      );
      segmentCues.push(toCue(cue, Math.min(1, before.length / text.length)));
    }
    segments.push({ text, pause: piece.pause, cues: segmentCues });
  }
  if (carried.length > 0 && segments.length > 0) {
    segments.at(-1).cues.push(...carried.map((cue) => toCue(cue, 1)));
  }
  if (segments.length > 0) segments.at(-1).pause = 0;
  return segments;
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

// Every scheduled Web Audio chunk, so "Stop" can silence all of them.
const activeSources = new Set();
const trackSource = (source) => {
  activeSources.add(source);
  source.onended = () => activeSources.delete(source);
};
const stopAllSources = () => {
  for (const source of activeSources) {
    try {
      source.stop();
    } catch {
      // not started yet / already stopped
    }
  }
  activeSources.clear();
};

// Pending "speech reached this move" callbacks (board sync).
const cueTimers = new Set();
const clearCueTimers = () => {
  for (const timer of cueTimers) clearTimeout(timer);
  cueTimers.clear();
};
const scheduleCue = (delaySeconds, run, seq) => {
  const timer = setTimeout(
    () => {
      cueTimers.delete(timer);
      if (!isCurrent(seq)) return;
      try {
        run();
      } catch (error) {
        console.warn("[tts] cue failed", error);
      }
    },
    Math.max(0, delaySeconds * 1000),
  );
  cueTimers.add(timer);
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
  // Silence everything that is still scheduled, even if its playback promise
  // already settled, and drop pending board cues.
  stopAllSources();
  clearCueTimers();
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

// Vite HMR replaces this module with a fresh copy; without this the old copy
// keeps playing and the new "Stop" button cannot reach it.
if (import.meta.hot) {
  import.meta.hot.dispose(() => stopSpeaking());
}

const describeMediaError = (audio) => {
  const code = audio?.error?.code;
  if (code === 2) return "network error";
  if (code === 3) return "decode error";
  if (code === 4) return "the server returned no audio";
  return audio?.error?.message || "audio error";
};

/** POST /api/tts → { ok: true, url, contentType } | { ok: false, status, reason }. */
const requestServerTts = async ({ engine, voice, text, rate, signal }) => {
  let response;
  let payload = null;
  try {
    response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, engine, voice, rate }),
      signal,
    });
    payload = await response.json().catch(() => null);
  } catch (error) {
    if (error?.name === "AbortError") return { ok: false, status: "aborted" };
    return {
      ok: false,
      status: "failed",
      reason: error?.message || "network error",
    };
  }
  if (!response.ok || !payload?.url) {
    return {
      ok: false,
      status: response.status === 503 ? "unavailable" : "failed",
      reason: payload?.error?.message || `HTTP ${response.status}`,
    };
  }
  return { ok: true, url: payload.url, contentType: payload.contentType };
};

const getAudioContextClass = () =>
  typeof window === "undefined"
    ? null
    : window.AudioContext || window.webkitAudioContext || null;

let sharedAudioContext = null;

/** A running AudioContext, or null when the browser blocks audio. */
const getRunningAudioContext = async () => {
  const AudioContextClass = getAudioContextClass();
  if (!AudioContextClass) return null;
  sharedAudioContext ??= new AudioContextClass();
  if (sharedAudioContext.state === "suspended") {
    await sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext.state === "running" ? sharedAudioContext : null;
};

const pcm16ToFloat32 = (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const samples = new Float32Array(bytes.length / 2);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = view.getInt16(index * 2, true) / 32768;
  }
  return samples;
};

/**
 * Stream one PCM16 WAV from `url` into Web Audio, scheduling each chunk right
 * after the previous one from `startAt` on. Resolves with the scheduled
 * { startTime, endTime } (null when the stream had no audio).
 */
const streamPcmInto = async ({
  context,
  url,
  signal,
  startAt,
  onFirstAudio,
}) => {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body)
    throw new Error(`HTTP ${response.status}`);
  const reader = response.body.getReader();
  let header = new Uint8Array(0);
  let sampleRate = 0;
  let carry = null; // odd trailing byte between chunks
  let playHead = startAt;
  let startTime = null;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (signal?.aborted) return null;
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
    if (carry !== null) {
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
    if (bytes.length === 0) continue;

    const samples = pcm16ToFloat32(bytes);
    const buffer = context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    playHead = Math.max(playHead, context.currentTime + 0.03);
    source.start(playHead);
    trackSource(source);
    if (startTime === null) {
      startTime = playHead;
      onFirstAudio?.();
    }
    playHead += buffer.duration;
  }
  return startTime === null ? null : { startTime, endTime: playHead };
};

/**
 * Piper through Web Audio, one segment (a line or sentence) per request.
 * An <audio> element buffered 0.7–1.7 s of a streamed WAV before it started;
 * here the first sentence sounds ~150 ms after the request. Segments let
 * `cues` fire (e.g. show a move on the board) when their text is spoken:
 * cue time = segment start + fraction × segment duration.
 */
const playPiperSegments = ({ segments, voice, rate, seq }) => {
  const controller = new AbortController();
  currentAbortController = controller;

  return new Promise((resolve) => {
    let settled = false;
    let started = false;
    let finishTimer = null;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(finishTimer);
      clearTimeout(startTimer);
      if (cancelCurrentPlayback === cancel) cancelCurrentPlayback = null;
      if (result.status !== "played") stopAllSources();
      resolve(result);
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
      const context = await getRunningAudioContext();
      if (settled) return;
      if (!context) {
        settle({ status: "blocked" });
        return;
      }

      let playHead = 0;
      for (const segment of segments) {
        if (settled) return;
        const request = await requestServerTts({
          engine: "piper",
          voice,
          text: segment.text,
          rate,
          signal: controller.signal,
        });
        if (settled) return;
        if (!request.ok) {
          // Before any sound → let the caller fall back to another engine.
          settle(
            started
              ? { status: "interrupted", reason: request.reason }
              : { status: request.status, reason: request.reason },
          );
          return;
        }
        const scheduled = await streamPcmInto({
          context,
          url: request.url,
          signal: controller.signal,
          startAt: playHead,
          onFirstAudio: () => {
            if (started) return;
            started = true;
            if (isCurrent(seq)) setStatus("speaking");
          },
        });
        if (settled) return;
        if (!scheduled) continue;
        // Pauses between sentences / lines / paragraphs, longer when slower.
        playHead = scheduled.endTime + (segment.pause || 0) / (rate || 1);
        const duration = scheduled.endTime - scheduled.startTime;
        for (const cue of segment.cues || []) {
          scheduleCue(
            scheduled.startTime +
              duration * cue.fraction +
              (cue.delay || 0) / (rate || 1) -
              context.currentTime,
            cue.run,
            seq,
          );
        }
      }
      if (!started) {
        settle({ status: "failed", reason: "empty audio" });
        return;
      }
      // Everything is scheduled: resolve when the last sample has played.
      finishTimer = setTimeout(
        () => settle({ status: "played" }),
        Math.max(0, (playHead - context.currentTime) * 1000) + 50,
      );
    })().catch((error) => {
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
  });
};

/** Edge (MP3) / Piper without Web Audio: stream into an <audio> element. */
const playOnServer = async ({ engine, voice, text, rate, seq }) => {
  const controller = new AbortController();
  currentAbortController = controller;
  const request = await requestServerTts({
    engine,
    voice,
    text,
    rate,
    signal: controller.signal,
  });
  if (!isCurrent(seq)) return { status: "aborted" };
  if (!request.ok) return { status: request.status, reason: request.reason };
  return playWithAudioElement({ url: request.url, seq });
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
 *
 * `cues` ([{ offset, run }], offset = index in `rawText`) are called while
 * Piper speaks the text at that offset — used to show moves on the board as
 * the voice names them. Other engines speak the text without cues.
 */
export const speakText = async (
  rawText,
  { id = "global", overrideSettings = null, toggle = false, cues = [] } = {},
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

  const rate = settings.rate || DEFAULT_TTS_SETTINGS.rate;
  const chain = ENGINE_CHAINS[settings.engine] || ENGINE_CHAINS.piper;
  const finish = () => {
    if (isCurrent(seq)) stopSpeaking();
  };

  for (let index = 0; index < chain.length; index += 1) {
    const engine = chain[index];
    if (!isCurrent(seq)) return false;

    let result;
    if (engine === "browser") {
      result = await speakWithBrowser({ text: spokenText, lang, rate, seq });
    } else if (engine === "piper" && getAudioContextClass()) {
      // Sentence by sentence: pauses between them, and cues (board sync).
      const segments = buildSpeechSegments(rawText, cues, lang);
      result = await playPiperSegments({
        segments,
        voice: pickVoice(PIPER_VOICES, settings.piperVoice, lang),
        rate,
        seq,
      });
    } else {
      result = await playOnServer({
        engine,
        voice:
          engine === "piper"
            ? pickVoice(PIPER_VOICES, settings.piperVoice, lang)
            : pickVoice(EDGE_VOICES, settings.voice, lang),
        text: spokenText,
        rate,
        seq,
      });
    }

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
