// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  findScrollParent,
  nearestScrollTop,
  revealOnNarrowScreen,
  scrollContainerToEnd,
} from "./scroll";

describe("nearestScrollTop", () => {
  const base = { scrollTop: 100, containerTop: 0, containerHeight: 200 };

  it("keeps the position when the element is already visible", () => {
    expect(
      nearestScrollTop({ ...base, elementTop: 50, elementHeight: 20 }),
    ).toBe(100);
  });

  it("scrolls up to an element above the visible area", () => {
    expect(
      nearestScrollTop({ ...base, elementTop: -30, elementHeight: 20 }),
    ).toBe(70);
  });

  it("scrolls down just enough for an element below the visible area", () => {
    expect(
      nearestScrollTop({ ...base, elementTop: 190, elementHeight: 30 }),
    ).toBe(120);
  });

  it("aligns an element taller than the container to its top", () => {
    expect(
      nearestScrollTop({ ...base, elementTop: 50, elementHeight: 400 }),
    ).toBe(150);
  });
});

describe("findScrollParent / scrollContainerToEnd", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("finds the nearest overflow container, not the page", () => {
    document.body.innerHTML = `
      <div id="outer" style="overflow-y: auto">
        <div id="plain"><span id="end"></span></div>
      </div>`;
    const end = document.querySelector("#end");
    expect(findScrollParent(end)).toBe(document.querySelector("#outer"));
  });

  it("returns null when only the page scrolls", () => {
    document.body.innerHTML = `<div><span id="end"></span></div>`;
    expect(findScrollParent(document.querySelector("#end"))).toBeNull();
  });

  it("scrolls only the container to its end", () => {
    document.body.innerHTML = `
      <div id="box" style="overflow-y: scroll"><span id="end"></span></div>`;
    const box = document.querySelector("#box");
    box.scrollTo = vi.fn();
    const pageScroll = vi
      .spyOn(window, "scrollTo")
      .mockImplementation(() => {});
    scrollContainerToEnd(document.querySelector("#end"));
    expect(box.scrollTo).toHaveBeenCalledWith({
      top: box.scrollHeight,
      behavior: "smooth",
    });
    expect(pageScroll).not.toHaveBeenCalled();
    pageScroll.mockRestore();
  });
});

describe("revealOnNarrowScreen", () => {
  const setup = ({ narrow, top, bottom }) => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: narrow });
    const element = document.createElement("div");
    element.getBoundingClientRect = () => ({ top, bottom });
    element.scrollIntoView = vi.fn();
    return element;
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scrolls a board that is above the viewport back into view", () => {
    const element = setup({ narrow: true, top: -300, bottom: 100 });
    revealOnNarrowScreen(element);
    expect(element.scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
  });

  it("leaves a fully visible board alone", () => {
    const element = setup({ narrow: true, top: 10, bottom: 400 });
    revealOnNarrowScreen(element);
    expect(element.scrollIntoView).not.toHaveBeenCalled();
  });

  it("does nothing on wide (column) layouts", () => {
    const element = setup({ narrow: false, top: -300, bottom: 100 });
    revealOnNarrowScreen(element);
    expect(element.scrollIntoView).not.toHaveBeenCalled();
  });
});
