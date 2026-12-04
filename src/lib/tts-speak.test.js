// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toastMock = vi.hoisted(() => ({
  warning: vi.fn(),
  error: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

import { speakText, stopSpeaking, subscribeTtsState } from "./tts";

const createStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};

const saveSettings = (settings) =>
  localStorage.setItem(
    "chess-tts-settings",
    JSON.stringify({
      enabled: true,
      autoSpeak: true,
      rate: 1,
      schema: 3,
      ...settings,
    }),
  );

const BROWSER_VOICES = [
  { lang: "en-US", name: "English" },
  { lang: "ru-RU", name: "Russian" },
];

/** <audio> stand-in: plays, then ends on the next tick (or fails on demand). */
class FakeAudio {
  static instances = [];
  static mode = "ok"; // "ok" | "blocked" | "error"

  constructor() {
    this.src = "";
    FakeAudio.instances.push(this);
  }

  play() {
    if (FakeAudio.mode === "blocked") {
      return Promise.reject(
        Object.assign(new Error("autoplay"), { name: "NotAllowedError" }),
      );
    }
    setTimeout(() => {
      if (FakeAudio.mode === "error") {
        this.error = { code: 2 };
        this.onerror?.();
        return;
      }
      this.onplaying?.();
      setTimeout(() => this.onended?.(), 0);
    }, 0);
    return Promise.resolve();
  }

  pause() {}
  removeAttribute() {}
  load() {}
}

const jsonResponse = (status, payload) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
});

describe("speakText", () => {
  let speak;
  let fetchMock;

  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    localStorage.setItem("chess-coach-language", "en");
    saveSettings({ engine: "browser", voice: "en-US-AndrewNeural" });
    speak = vi.fn();
    window.speechSynthesis = {
      speak,
      cancel: vi.fn(),
      getVoices: () => BROWSER_VOICES,
    };
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
    FakeAudio.instances = [];
    FakeAudio.mode = "ok";
    window.Audio = FakeAudio;
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    toastMock.warning.mockClear();
    toastMock.error.mockClear();
  });

  afterEach(() => {
    stopSpeaking();
    vi.unstubAllGlobals();
  });

  it("migrates the old default rate 1.05 to the slower 0.95 default", async () => {
    const { getTtsSettings } = await import("./settings");
    localStorage.setItem(
      "chess-tts-settings",
      JSON.stringify({ engine: "piper", rate: 1.05, schema: 2 }),
    );
    expect(getTtsSettings().rate).toBe(0.95);
    localStorage.setItem(
      "chess-tts-settings",
      JSON.stringify({ engine: "piper", rate: 1.2, schema: 2 }),
    );
    expect(getTtsSettings().rate).toBe(1.2);
  });

  it("auto-speak with the same id replaces the current speech instead of stopping", () => {
    speakText("First explanation.", { id: "opening-drill-ai" });
    speakText("Second explanation.", { id: "opening-drill-ai" });

    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak.mock.calls[1][0].text).toContain("Second explanation");
  });

  it("normalizes text by the voice locale, not the coach language", () => {
    saveSettings({ engine: "browser", voice: "ru-RU-DmitryNeural" });
    speakText("Nf3", { id: "ru-voice" });

    expect(speak.mock.calls[0][0].text).toContain("конь");
    expect(speak.mock.calls[0][0].voice.lang).toBe("ru-RU");
  });

  it("toggle: true stops the message that is currently speaking", async () => {
    speakText("Explanation.", { id: "msg-1", toggle: true });
    await expect(
      speakText("Explanation.", { id: "msg-1", toggle: true }),
    ).resolves.toBe(false);

    expect(speak).toHaveBeenCalledTimes(1);
  });

  it("streams Piper through <audio> and reports loading → speaking", async () => {
    saveSettings({ engine: "piper", piperVoice: "ru_RU-denis-medium" });
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { url: "/api/tts/stream/abc", engine: "piper" }),
    );
    const states = [];
    const unsubscribe = subscribeTtsState((state) => states.push(state.status));

    await expect(speakText("Nf3", { id: "m1" })).resolves.toBe(true);
    unsubscribe();

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({
      engine: "piper",
      voice: "ru_RU-denis-medium",
      text: "конь эф 3",
    });
    expect(FakeAudio.instances[0].src).toBe("/api/tts/stream/abc");
    expect(states).toEqual(
      expect.arrayContaining(["loading", "speaking", null]),
    );
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it("falls back from a missing Piper model to Edge with a toast", async () => {
    saveSettings({ engine: "piper", piperVoice: "ru_RU-denis-medium" });
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(503, {
          error: { code: "engine_unavailable", message: "model is missing" },
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { url: "/api/tts/stream/e" }));

    await expect(speakText("Nf3", { id: "m1" })).resolves.toBe(true);

    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      engine: "edge",
      voice: "ru-RU-DmitryNeural",
    });
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning.mock.calls[0][0]).toMatch(/model is missing/);
  });

  it("falls back to the browser voice when Piper and Edge both fail", async () => {
    saveSettings({ engine: "piper", piperVoice: "ru_RU-denis-medium" });
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(503, { error: { message: "no model" } }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { url: "/api/tts/stream/e" }));
    FakeAudio.mode = "error"; // Edge stream fails before any sound

    const result = speakText("Nf3", { id: "m1" });
    await vi.waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
    speak.mock.calls[0][0].onend();

    await expect(result).resolves.toBe(true);
    expect(speak.mock.calls[0][0].voice.lang).toBe("ru-RU");
    expect(toastMock.warning).toHaveBeenCalledTimes(2);
  });

  it("says so when the system has no browser voice for the language", async () => {
    saveSettings({ engine: "browser", voice: "ru-RU-DmitryNeural" });
    window.speechSynthesis.getVoices = () => [{ lang: "en-US" }];

    await expect(speakText("Nf3", { id: "m1" })).resolves.toBe(false);

    expect(speak).not.toHaveBeenCalled();
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error.mock.calls[0][0]).toMatch(/speech-dispatcher/);
  });

  it("does not fall back when the browser blocks autoplay", async () => {
    saveSettings({ engine: "piper" });
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { url: "/api/tts/stream/abc" }),
    );
    FakeAudio.mode = "blocked";

    await expect(speakText("Nf3", { id: "m1" })).resolves.toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
  });

  it("stopSpeaking during loading cancels without falling back", async () => {
    saveSettings({ engine: "piper" });
    let resolveFetch;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const result = speakText("Nf3", { id: "m1" });
    stopSpeaking();
    resolveFetch(jsonResponse(200, { url: "/api/tts/stream/abc" }));

    await expect(result).resolves.toBe(false);
    expect(FakeAudio.instances).toHaveLength(0);
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it("runs board cues sentence-by-sentence on Edge TTS", async () => {
    saveSettings({ engine: "edge", voice: "ru-RU-DmitryNeural" });
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { url: "/api/tts/stream/e1" }))
      .mockResolvedValueOnce(jsonResponse(200, { url: "/api/tts/stream/e2" }));

    const text = "Ng5 атакует f7.\nd5 перекрывает диагональ.";
    const fired = [];
    const cues = [
      { offset: text.indexOf("Ng5"), run: () => fired.push("Ng5") },
      { offset: text.indexOf("d5"), run: () => fired.push("d5") },
    ];

    await expect(speakText(text, { id: "edge-cues", cues })).resolves.toBe(
      true,
    );

    expect(fired).toEqual(["Ng5", "d5"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(FakeAudio.instances).toHaveLength(2);
  });

  it("runs board cues sentence-by-sentence on browser speechSynthesis", async () => {
    saveSettings({ engine: "browser", voice: "ru-RU-DmitryNeural" });
    speak.mockImplementation((utterance) => {
      setTimeout(() => utterance.onend?.(), 0);
    });

    const text = "Ng5 атакует f7.\nd5 перекрывает диагональ.";
    const fired = [];
    const cues = [
      { offset: text.indexOf("Ng5"), run: () => fired.push("Ng5") },
      { offset: text.indexOf("d5"), run: () => fired.push("d5") },
    ];

    await expect(speakText(text, { id: "browser-cues", cues })).resolves.toBe(
      true,
    );

    expect(fired).toEqual(["Ng5", "d5"]);
    expect(speak).toHaveBeenCalledTimes(2);
  });
});

describe("Piper through Web Audio with board cues", () => {
  const SAMPLE_RATE = 1000;
  let sources;

  class FakeAudioContext {
    constructor() {
      this.state = "running";
      this.destination = {};
      this.t0 = performance.now();
    }
    get currentTime() {
      return (performance.now() - this.t0) / 1000;
    }
    resume() {
      return Promise.resolve();
    }
    createBuffer(_channels, length, sampleRate) {
      return { duration: length / sampleRate, copyToChannel() {} };
    }
    createBufferSource() {
      const source = { connect() {}, start: vi.fn(), stop: vi.fn() };
      sources.push(source);
      return source;
    }
  }

  // 44-byte WAV header + `samples` silent PCM16 samples.
  const wavBytes = (samples) => {
    const bytes = new Uint8Array(44 + samples * 2);
    new DataView(bytes.buffer).setUint32(24, SAMPLE_RATE, true);
    return bytes;
  };
  const streamResponse = (bytes) => {
    let sent = false;
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            if (sent) return { done: true };
            sent = true;
            return { done: false, value: bytes };
          },
        }),
      },
    };
  };

  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    saveSettings({ engine: "piper", piperVoice: "ru_RU-denis-medium" });
    sources = [];
    window.AudioContext = FakeAudioContext;
    let job = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        if (url === "/api/tts") {
          job += 1;
          return jsonResponse(200, {
            url: `/api/tts/stream/${job}`,
            contentType: "audio/wav",
          });
        }
        return streamResponse(wavBytes(150)); // 0.15 s per segment
      }),
    );
  });

  afterEach(() => {
    stopSpeaking();
    window.AudioContext = undefined;
    vi.unstubAllGlobals();
  });

  it("speaks segment by segment and runs each move cue when its line is reached", async () => {
    const text = "- Qxd5 — ферзь бьёт коня\n- Bf3 — белые спасают";
    const seen = [];
    const cues = ["Qxd5", "Bf3"].map((move) => ({
      offset: text.indexOf(move),
      run: () => seen.push([move, performance.now()]),
    }));
    const started = performance.now();

    await expect(speakText(text, { id: "m1", cues })).resolves.toBe(true);

    expect(seen.map(([move]) => move)).toEqual(["Qxd5", "Bf3"]);
    // Bf3 starts after the first 0.15 s segment.
    expect(seen[1][1] - started).toBeGreaterThanOrEqual(120);
    const bodies = fetch.mock.calls
      .filter(([url]) => url === "/api/tts")
      .map(([, options]) => JSON.parse(options.body).text);
    expect(bodies).toEqual([
      "ферзь бьёт дэ 5 — ферзь бьёт коня",
      "слон эф 3 — белые спасают",
    ]);
  });

  it("stopSpeaking silences scheduled audio and drops pending cues", async () => {
    const text = "- Qxd5 — ферзь бьёт коня\n- Bf3 — белые спасают";
    const run = vi.fn();
    const result = speakText(text, {
      id: "m1",
      cues: [{ offset: text.indexOf("Bf3"), run }],
    });
    await vi.waitFor(() => expect(sources.length).toBe(2));

    stopSpeaking();

    await expect(result).resolves.toBe(false);
    for (const source of sources) expect(source.stop).toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(run).not.toHaveBeenCalled();
  });
});
