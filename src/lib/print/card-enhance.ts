/**
 * Make a phone photo of an ID card print like a scan.
 *
 * Three gentle steps, in this order:
 *  1. Levels — stretch each colour channel so its darkest 0.5% becomes black
 *     and its brightest 0.5% white. A photo taken under a yellow tube light
 *     comes out neutral, and a dim one comes out bright.
 *  2. A small contrast lift around mid-grey, so printed text reads crisply.
 *  3. A light unsharp mask, which recovers the edge a phone camera softens.
 *
 * Deliberately mild: nothing on the card may change its meaning. No filter
 * here can add, remove or move a mark — they only make existing ones clearer.
 *
 * Pure functions on RGBA arrays, so they are tested without a browser.
 */

export type RGBA = { data: Uint8ClampedArray; width: number; height: number };

/** Low and high cut points for one channel, from its histogram. */
export function channelBounds(data: Uint8ClampedArray, channel: number, clip = 0.005): [number, number] {
  const histogram = new Uint32Array(256);
  const pixels = data.length / 4;
  for (let i = channel; i < data.length; i += 4) histogram[data[i]] += 1;
  const cut = Math.max(1, Math.floor(pixels * clip));
  let low = 0;
  for (let seen = 0; low < 255; low += 1) {
    seen += histogram[low];
    if (seen > cut) break;
  }
  let high = 255;
  for (let seen = 0; high > 0; high -= 1) {
    seen += histogram[high];
    if (seen > cut) break;
  }
  // A flat channel (a blank card, a single colour) is left alone rather than
  // stretched into noise.
  if (high - low < 24) return [0, 255];
  return [low, high];
}

/**
 * Levels + white balance + contrast, in place.
 *
 * Levels are taken from brightness, and the same curve is applied to all
 * three channels, so colours keep their hue — stretching each channel on its
 * own turned an orange header red and a green strip black. White balance is
 * a separate, capped correction: the brightest part of the card (its white
 * background) is nudged back to neutral, never by more than 25%.
 */
export function levelsAndContrast(image: RGBA, contrast = 0.05): void {
  const { data } = image;
  const luma = new Uint8ClampedArray(data.length / 4);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
    luma[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const asRgba = new Uint8ClampedArray(luma.length * 4);
  for (let j = 0; j < luma.length; j += 1) asRgba[j * 4] = luma[j];
  const [rawLow, rawHigh] = channelBounds(asRgba, 0);
  // Capped, so a dim photo is lifted without crushing coloured strips: the
  // black point never rises above 35 and the white point never drops below 200.
  const low = Math.min(rawLow, 35);
  const high = Math.max(rawHigh, 200);

  // White balance from the brightest 5% of pixels.
  const threshold = low + (high - low) * 0.85;
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let i = 0, j = 0; i < data.length; i += 4, j += 1) {
    if (luma[j] >= threshold) {
      sr += data[i];
      sg += data[i + 1];
      sb += data[i + 2];
      n += 1;
    }
  }
  const gains = [1, 1, 1];
  if (n > 0) {
    const avg = (sr + sg + sb) / (3 * n);
    [sr, sg, sb].forEach((sum, c) => {
      gains[c] = Math.min(1.25, Math.max(0.8, avg / Math.max(1, sum / n)));
    });
  }

  const curve = new Float32Array(256);
  for (let v = 0; v < 256; v += 1) {
    const stretched = ((v - low) / Math.max(1, high - low)) * 255;
    curve[v] = (stretched - 128) * (1 + contrast) + 128;
  }
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      const balanced = Math.min(255, Math.max(0, Math.round(data[i + c] * gains[c])));
      data[i + c] = curve[balanced];
    }
  }
}

/** 3×3 unsharp mask: original + amount × (original − blur). Returns a new image. */
export function sharpen(image: RGBA, amount = 0.6): RGBA {
  const { data, width, height } = image;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        out[at] = data[at];
        out[at + 1] = data[at + 1];
        out[at + 2] = data[at + 2];
        out[at + 3] = data[at + 3];
        continue;
      }
      for (let c = 0; c < 3; c += 1) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) sum += data[((y + dy) * width + (x + dx)) * 4 + c];
        }
        const blur = sum / 9;
        out[at + c] = data[at + c] + amount * (data[at + c] - blur);
      }
      out[at + 3] = data[at + 3];
    }
  }
  return { data: out, width, height };
}

export function enhanceCardPixels(image: RGBA): RGBA {
  const copy: RGBA = { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height };
  levelsAndContrast(copy);
  return sharpen(copy, 0.45);
}

/** The browser end: enhance a canvas into a new canvas. */
export function enhanceCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const context = source.getContext("2d", { willReadFrequently: true });
  if (!context) return source;
  const { data } = context.getImageData(0, 0, source.width, source.height);
  const result = enhanceCardPixels({ data, width: source.width, height: source.height });
  const out = document.createElement("canvas");
  out.width = source.width;
  out.height = source.height;
  const oc = out.getContext("2d");
  if (!oc) return source;
  const imageData = oc.createImageData(source.width, source.height);
  imageData.data.set(result.data);
  oc.putImageData(imageData, 0, 0);
  return out;
}
