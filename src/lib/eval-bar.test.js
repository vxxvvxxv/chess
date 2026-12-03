import { describe, expect, it } from "vitest";

import { getEvalBarState } from "./eval-bar";

describe("getEvalBarState", () => {
  it("is centred with a dash when the eval is unknown", () => {
    expect(getEvalBarState(null)).toEqual({
      whitePercent: 50,
      label: "—",
      leader: null,
    });
    expect(getEvalBarState({ cp: null, mate: null }).label).toBe("—");
  });

  it("shows a white advantage on White's edge", () => {
    expect(getEvalBarState({ cp: 80, mate: null })).toEqual({
      whitePercent: 57.2,
      label: "+0.8",
      leader: "w",
    });
  });

  it("shows a black advantage on Black's edge", () => {
    expect(getEvalBarState({ cp: -130, mate: null })).toEqual({
      whitePercent: 38.3,
      label: "-1.3",
      leader: "b",
    });
  });

  it("clamps big advantages but keeps a sliver of the losing side", () => {
    expect(getEvalBarState({ cp: 2500, mate: null }).whitePercent).toBe(95);
    expect(getEvalBarState({ cp: -2500, mate: null }).whitePercent).toBe(5);
    expect(getEvalBarState({ cp: 2500, mate: null }).label).toBe("+25.0");
  });

  it("fills the bar for a forced mate", () => {
    expect(getEvalBarState({ cp: null, mate: 3 })).toEqual({
      whitePercent: 100,
      label: "M3",
      leader: "w",
    });
    expect(getEvalBarState({ cp: null, mate: -2 })).toEqual({
      whitePercent: 0,
      label: "M2",
      leader: "b",
    });
  });

  it("accepts a plain number of pawns (legacy format)", () => {
    expect(getEvalBarState(0).label).toBe("0.0");
    expect(getEvalBarState(-0.04).label).toBe("0.0");
    expect(getEvalBarState(1.25).leader).toBe("w");
  });
});
