import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Avatar, BlankAvatar } from "./avatar";

describe("BlankAvatar", () => {
  it("crops the 24-unit silhouette so a 32px box is a 32px circle", () => {
    const markup = renderToStaticMarkup(createElement(BlankAvatar, { size: 32 }));
    expect(markup).toContain('width="32"');
    expect(markup).toContain('height="32"');
    expect(markup).toContain('viewBox="2.25 2.25 19.5 19.5"');
    expect(markup).toContain('data-testid="comment-guest-avatar"');
    // The path circle runs from 2.25 to 21.75 (9.75 radius around 12).
    expect(21.75 - 2.25).toBe(19.5);
  });

  it("keeps the 16px reply silhouette on the same cropped circle", () => {
    const markup = renderToStaticMarkup(createElement(BlankAvatar, { size: 16 }));
    expect(markup).toContain('width="16"');
    expect(markup).toContain('height="16"');
    expect(markup).toContain('viewBox="2.25 2.25 19.5 19.5"');
  });
});

describe("Avatar", () => {
  it("draws a 32px circle for the signed-in composer initial", () => {
    const markup = renderToStaticMarkup(createElement(Avatar, { name: "Demo Trader", color: "#2A333D", size: 32 }));
    expect(markup).toContain("width:32px");
    expect(markup).toContain("height:32px");
    expect(markup).toContain(">D<");
  });
});
