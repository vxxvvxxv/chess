import { useCallback, useEffect, useState } from "react";

import {
  ENGINE_ARROWS_CHANGED_EVENT,
  getShowEngineArrows,
  saveShowEngineArrows,
} from "@/lib/settings";

/**
 * Persisted "show engine arrows" toggle, kept in sync across every component
 * that uses it (board in App, toggle button in the chat panel).
 */
const useEngineArrows = () => {
  const [showEngineArrows, setShowEngineArrows] = useState(getShowEngineArrows);

  useEffect(() => {
    const onChanged = (event) => {
      setShowEngineArrows(
        typeof event.detail === "boolean" ? event.detail : getShowEngineArrows(),
      );
    };
    window.addEventListener(ENGINE_ARROWS_CHANGED_EVENT, onChanged);
    return () =>
      window.removeEventListener(ENGINE_ARROWS_CHANGED_EVENT, onChanged);
  }, []);

  const toggleEngineArrows = useCallback(() => {
    setShowEngineArrows(saveShowEngineArrows(!getShowEngineArrows()));
  }, []);

  return { showEngineArrows, toggleEngineArrows };
};

export default useEngineArrows;
