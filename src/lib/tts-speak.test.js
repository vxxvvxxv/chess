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
      schema: 2,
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
});
