import { describe, expect, it } from "vitest";

import {
  t,
  translateCategory,
  translateDifficulty,
  translateQuality,
  translateSide,
  translateTheme,
} from "./i18n";

describe("i18n helpers", () => {
  it("translates UI strings in Russian and English with interpolation", () => {
    expect(t("control.newGame", {}, "ru")).toBe("Новая игра");
    expect(t("control.newGame", {}, "en")).toBe("New Game");
    expect(t("card.cpLost", { cp: 240 }, "ru")).toBe("−240 сп от лучшего хода");
    expect(t("card.cpLost", { cp: 240 }, "en")).toBe("−240 cp vs engine best");
  });

  it("translates chess domains cleanly into Russian", () => {
    expect(translateQuality("Blunder", "ru")).toBe("Зевок");
    expect(translateCategory("semi-open", "ru")).toBe("Полуоткрытые");
    expect(translateDifficulty("hard", "ru")).toBe("Сложный");
    expect(translateSide("black", "ru")).toBe("Чёрные");
    expect(translateTheme("fork", "ru")).toBe("Вилка");
  });
});
