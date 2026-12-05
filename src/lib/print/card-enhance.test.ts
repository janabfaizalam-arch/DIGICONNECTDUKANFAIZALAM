import { describe, expect, it } from "vitest";

import { channelBounds, enhanceCardPixels, levelsAndContrast, sharpen } from "@/lib/print/card-enhance";
import { landscapeCorners, type Quad } from "@/lib/print/card-scan";

function image(width: number, height: number, fill: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = fill(x, y);
      const at = (y * width + x) * 4;
      data.set([r, g, b, 255], at);
    }
  return { data, width, height };
}

describe("making a dim, yellowish photo print like a scan", () => {
  it("lifts a dim photo — brighter whites, deeper blacks — without crushing it", () => {
    const dim = image(40, 40, (x) => [60 + x * 2, 60 + x * 2, 60 + x * 2]);
    levelsAndContrast(dim);
    const reds = Array.from(dim.data.filter((_, i) => i % 4 === 0));
    expect(Math.min(...reds)).toBeLessThan(60);
    expect(Math.min(...reds)).toBeGreaterThan(15);
    expect(Math.max(...reds)).toBeGreaterThan(138 + 15);
  });

  it("keeps an orange header orange (regression: per-channel stretch turned it red)", () => {
    const card = image(40, 40, (x, y) => (y < 8 ? [200, 110, 40] : x < 4 ? [30, 30, 30] : [215, 210, 190]));
    levelsAndContrast(card);
    const at = (5 * 40 + 20) * 4;
    const [r, g, b] = [card.data[at], card.data[at + 1], card.data[at + 2]];
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(g / r).toBeGreaterThan(0.4);
  });

  it("neutralises a yellow cast on the white background, gently", () => {
    const yellow = image(20, 20, (x) => (x < 3 ? [20, 20, 20] : [230, 220, 170]));
    levelsAndContrast(yellow);
    const at = (10 * 20 + 10) * 4;
    expect(Math.abs(yellow.data[at] - yellow.data[at + 2])).toBeLessThan(40);
  });

  it("leaves a flat, single-colour card alone instead of amplifying noise", () => {
    expect(channelBounds(image(10, 10, () => [200, 200, 200]).data, 0)).toEqual([0, 255]);
  });

  it("sharpens an edge without moving it", () => {
    const edge = image(10, 3, (x) => (x < 5 ? [80, 80, 80] : [180, 180, 180]));
    const out = sharpen(edge, 1);
    const px = (x: number) => out.data[(1 * 10 + x) * 4];
    expect(px(4)).toBeLessThan(80); // darker side gets darker at the edge
    expect(px(5)).toBeGreaterThan(180); // lighter side gets lighter
    expect(px(1)).toBe(80); // flat area untouched
  });

  it("never changes the image size or alpha", () => {
    const out = enhanceCardPixels(image(8, 6, (x, y) => [x * 20, y * 30, 100]));
    expect(out.width).toBe(8);
    expect(out.height).toBe(6);
    expect(out.data[3]).toBe(255);
  });
});

describe("laying any photo of a card flat and landscape", () => {
  const landscape: Quad = [{ x: 0, y: 0 }, { x: 860, y: 0 }, { x: 860, y: 540 }, { x: 0, y: 540 }];
  const portrait: Quad = [{ x: 0, y: 0 }, { x: 540, y: 0 }, { x: 540, y: 860 }, { x: 0, y: 860 }];

  it("keeps a landscape card's corners in order", () => {
    expect(landscapeCorners(landscape, 1400, 883).from).toEqual(landscape);
  });

  it("turns a card held upright into a landscape card", () => {
    const { from } = landscapeCorners(portrait, 1400, 883);
    // The photo's bottom-left becomes the card's top-left.
    expect(from[0]).toEqual(portrait[3]);
    expect(from[1]).toEqual(portrait[0]);
  });
});

describe("the perspective map", () => {
  it("accepts a real, off-centre card (regression: rejected as degenerate)", async () => {
    const { homography } = await import("@/lib/print/card-scan");
    const rect: Quad = [{ x: 0, y: 0 }, { x: 1400, y: 0 }, { x: 1400, y: 883 }, { x: 0, y: 883 }];
    const photo: Quad = [{ x: 1120, y: 340 }, { x: 2230, y: 470 }, { x: 2150, y: 1180 }, { x: 1010, y: 1010 }];
    expect(homography(rect, photo)).not.toBeNull();
  });

  it("still refuses three corners in a line", async () => {
    const { homography } = await import("@/lib/print/card-scan");
    const rect: Quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }];
    const flat: Quad = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 10, y: 40 }];
    expect(homography(rect, flat)).toBeNull();
  });
});
