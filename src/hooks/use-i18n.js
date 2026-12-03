import { useEffect, useState, useCallback } from "react";

import { getLanguage, setLanguage, t as translate } from "@/lib/i18n";

const useI18n = () => {
  const [lang, setLangState] = useState(getLanguage);

  useEffect(() => {
    const onLanguageChanged = (event) => {
      setLangState(event.detail || getLanguage());
    };
    window.addEventListener("chess-language-changed", onLanguageChanged);
    return () => {
      window.removeEventListener("chess-language-changed", onLanguageChanged);
    };
  }, []);

  const changeLanguage = useCallback((nextLang) => {
    const updated = setLanguage(nextLang);
    setLangState(updated);
  }, []);

  const toggleLanguage = useCallback(() => {
    const next = getLanguage() === "ru" ? "en" : "ru";
    const updated = setLanguage(next);
    setLangState(updated);
  }, []);

  const t = useCallback(
    (key, parameters = {}) => translate(key, parameters, lang),
    [lang],
  );

  return {
    lang,
    isRu: lang === "ru",
    setLanguage: changeLanguage,
    toggleLanguage,
    t,
  };
};

export default useI18n;
