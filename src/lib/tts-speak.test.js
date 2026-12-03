// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { speakText, stopSpeaking } from "./tts";

const createStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};

describe("speakText toggle semantics", () => {
  let speak;
  let cancel;

  beforeEach(() => {
    vi.stubGlobal("localStorage", createStorage());
    localStorage.setItem("chess-coach-language", "en");
    localStorage.setItem(
      "chess-tts-settings",
      JSON.stringify({
        enabled: true,
        autoSpeak: true,
        engine: "browser",
        voice: "en-US-AndrewNeural",
        rate: 1,
      }),
    );
    speak = vi.fn();
    cancel = vi.fn();
    window.speechSynthesis = { speak, cancel, getVoices: () => [] };
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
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
    localStorage.setItem(
      "chess-tts-settings",
      JSON.stringify({
        enabled: true,
        autoSpeak: true,
        engine: "browser",
        voice: "ru-RU-DmitryNeural",
        rate: 1,
      }),
    );
    speakText("Nf3", { id: "ru-voice" });

    expect(speak.mock.calls[0][0].text).toContain("конь");
  });

  it("toggle: true stops the message that is currently speaking", async () => {
    speakText("Explanation.", { id: "msg-1", toggle: true });
    await expect(
      speakText("Explanation.", { id: "msg-1", toggle: true }),
    ).resolves.toBe(false);

    expect(speak).toHaveBeenCalledTimes(1);
  });
});
