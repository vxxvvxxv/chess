import { useEffect, useState, useCallback } from "react";

import { getTtsSettings, saveTtsSettings } from "@/lib/settings";
import {
  prewarmTts,
  speakText,
  stopSpeaking,
  subscribeTtsState,
} from "@/lib/tts";

const useTts = () => {
  const [ttsState, setTtsState] = useState({
    isSpeaking: false,
    isLoading: false,
    status: null,
    speakingId: null,
  });
  const [settings, setSettings] = useState(getTtsSettings);

  useEffect(() => {
    const unsubscribe = subscribeTtsState(setTtsState);
    prewarmTts();
    const onSettingsChanged = (event) => {
      setSettings(event.detail || getTtsSettings());
      prewarmTts();
    };
    window.addEventListener("chess-tts-settings-changed", onSettingsChanged);
    return () => {
      unsubscribe();
      window.removeEventListener(
        "chess-tts-settings-changed",
        onSettingsChanged,
      );
    };
  }, []);

  const toggleAutoSpeak = useCallback(() => {
    const current = getTtsSettings();
    const next = saveTtsSettings({
      enabled: true,
      autoSpeak: !current.autoSpeak,
    });
    setSettings(next);
    if (!next.autoSpeak) {
      stopSpeaking();
    }
  }, []);

  // Speaker buttons: clicking the message that is speaking stops it.
  // `cues` ([{ offset, run }]) show moves on the board while they are spoken.
  const speak = useCallback(
    (text, id, cues = []) => speakText(text, { id, toggle: true, cues }),
    [],
  );
  const stop = useCallback(() => stopSpeaking(), []);

  return {
    isSpeaking: ttsState.isSpeaking,
    speakingId: ttsState.speakingId,
    // id of the message whose audio is being prepared (show a spinner)
    loadingId: ttsState.isLoading ? ttsState.speakingId : null,
    ttsStatus: ttsState.status,
    ttsSettings: settings,
    toggleAutoSpeak,
    speak,
    stop,
  };
};

export default useTts;
