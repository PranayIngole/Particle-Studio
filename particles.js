/* Image sampling and deterministic particle animation. Works directly from a local file. */
(() => {
  'use strict';

  const TAU = 2 * Math.PI;
  const LARGE_GRAIN_SCALE = 1.22;
  const POINT_SPACING = 3;
  // Overall particle brightness, shared by every mode and saved between visits.
  // 1 keeps source colors; lower values darken every palette.
  const BRIGHTNESS_KEY = 'pointform-brightness';
  const DEFAULT_BRIGHTNESS = 0.85, MIN_BRIGHTNESS = 0.4;
  const validBrightness = value => Number.isFinite(value) && value >= MIN_BRIGHTNESS && value <= 1;
  let brightness = DEFAULT_BRIGHTNESS;
  try {
    const saved = Number(localStorage.getItem(BRIGHTNESS_KEY));
    if (localStorage.getItem(BRIGHTNESS_KEY) !== null && validBrightness(saved)) brightness = saved;
  } catch { /* Storage can be unavailable; the default still applies. */ }
  const shade = value => Math.round(value * brightness);
  window.PointformBrightness = {
    min: MIN_BRIGHTNESS, valid: validBrightness,
    get: () => brightness,
    set(value) {
      value = Math.round(Math.max(MIN_BRIGHTNESS, Math.min(1, Number(value))) * 100) / 100;
      if (!Number.isFinite(value) || value === brightness) return;
      brightness = value;
      try { localStorage.setItem(BRIGHTNESS_KEY, String(value)); } catch { /* Not persisted. */ }
      document.dispatchEvent(new CustomEvent('pointform:brightness', { detail: value }));
    }
  };
  const ramps = {
    violet: [[32, 28, 73], [120, 104, 195], [225, 205, 250]],
    ice: [[37, 94, 134], [96, 197, 237], [226, 255, 255]],
    amber: [[122, 57, 37], [230, 154, 84], [255, 241, 193]],
    white: [[28, 28, 28], [184, 184, 184], [255, 255, 255]],
  };

  function clamp(value, low = 0, high = 1) {
    return Math.max(low, Math.min(high, value));
  }

  function smooth(value) {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  }

  // Replaying or scrubbing the same image always reconstructs the same constellation.
  function randomSequence(seed) {
    let state = seed >>> 0 || 1;
    return () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 4294967296;
    };
  }

  function paletteColor(ramp, tone, channel) {
    const scaled = clamp(tone) * 2;
    const segment = Math.min(1, Math.floor(scaled));
    return shade(ramp[segment][channel] + (ramp[segment + 1][channel] - ramp[segment][channel]) * (scaled - segment));
  }

  function percentile(histogram, fraction, total) {
    let sum = 0;
    for (let i = 0; i < 256; i++) {
      sum += histogram[i];
      if (sum >= total * fraction) return i;
    }
    return 255;
  }

  function sampleImage(source, budget) {
    const sourceWidth = source.naturalWidth || source.videoWidth || source.width;
    const sourceHeight = source.naturalHeight || source.videoHeight || source.height;
    if (!(sourceWidth > 0 && sourceHeight > 0)) throw new Error('The image has no readable pixels.');
    const aspect = sourceWidth / sourceHeight;
    const sampleCols = Math.max(1, Math.min(1800, Math.round(Math.sqrt(budget * aspect))));
    const sampleRows = Math.max(1, Math.min(1800, Math.round(sampleCols / aspect)));
    const cols = Math.max(1, Math.round(sampleCols / POINT_SPACING));
    const rows = Math.max(1, Math.round(sampleRows / POINT_SPACING));
    const sample = document.createElement('canvas');
    const detailScale = clamp(sourceWidth / sampleCols, 1, 3);
    const width = sample.width = Math.max(1, Math.round(sampleCols * detailScale));
    const height = sample.height = Math.max(1, Math.round(sampleRows * detailScale));
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;

    const luma = new Uint8Array(width * height);
    const histogram = new Uint32Array(256);
    let total = 0;
    for (let i = 0; i < luma.length; i++) {
      const p = i * 4;
      const tone = (54 * pixels[p] + 183 * pixels[p + 1] + 19 * pixels[p + 2]) >> 8;
      luma[i] = tone;
      if (pixels[p + 3] > 6) {
        histogram[tone]++;
        total++;
      }
    }
    if (!total) throw new Error('This image is transparent. Choose an image with visible detail.');

    const low = percentile(histogram, 0.015, total);
    const high = percentile(histogram, 0.985, total);
    const range = Math.max(60, high - low);
    const count = cols * rows;
    const floats = () => new Float32Array(count);
    const bytes = () => new Uint8Array(count);
    const data = {
      count: 0, aspect, cols, rows, sample,
      x: floats(), y: floats(), sx: floats(), sy: floats(), sz: floats(),
      launch: floats(), lift: floats(), stagger: floats(), grain: floats(),
      tone: floats(), red: bytes(), green: bytes(), blue: bytes(),
      finalRed: bytes(), finalGreen: bytes(), finalBlue: bytes(), finalAlpha: bytes(),
    };
    const random = randomSequence((sourceWidth * 65537 + sourceHeight) >>> 0);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        // Stagger alternate rows and limit jitter so bright areas retain gaps.
        const u = (x + (y % 2 ? 0.68 : 0.24) + random() * 0.08) / cols;
        const v = (y + 0.46 + random() * 0.08) / rows;
        const ix = Math.min(width - 1, Math.floor(u * width));
        const iy = Math.min(height - 1, Math.floor(v * height));
        const p = iy * width + ix;
        const alpha = pixels[p * 4 + 3] / 255;
        if (alpha <= 0.025) continue;
        const edgeX = Math.abs(luma[iy * width + Math.max(0, ix - 1)] - luma[iy * width + Math.min(width - 1, ix + 1)]);
        const edgeY = Math.abs(luma[Math.max(0, iy - 1) * width + ix] - luma[Math.min(height - 1, iy + 1) * width + ix]);
        const edge = Math.min(1, (edgeX + edgeY) / 110);
        const luminance = luma[p] / 255;
        const tone = 0.72 * luminance + 0.28 * clamp((luma[p] - low) / range);
        // Give silhouettes and small high-contrast features more samples. Leave
        // most deep shadows empty so black backgrounds melt into the stage.
        const probability = alpha * clamp(0.018 + 1.42 * Math.pow(tone, 0.60) + 0.30 * edge);
        if (random() >= probability) continue;
        const i = data.count++;
        data.x[i] = u - 0.5;
        data.y[i] = v - 0.5;
        data.tone[i] = tone;
        data.red[i] = pixels[p * 4];
        data.green[i] = pixels[p * 4 + 1];
        data.blue[i] = pixels[p * 4 + 2];
        data.finalAlpha[i] = Math.min(255, Math.round((65 + 174 * Math.sqrt(tone) + 18 * edge) * (0.94 + 0.06 * random())));

        const latitude = random() * 2 - 1;
        const angle = TAU * random();
        const shell = 0.42 + 0.58 * Math.pow(random(), 0.23);
        const ring = shell * Math.sqrt(1 - latitude * latitude);
        data.sx[i] = ring * Math.cos(angle);
        data.sy[i] = shell * latitude;
        data.sz[i] = ring * Math.sin(angle);
        data.launch[i] = (random() + random() - 1) * 0.77;
        data.lift[i] = random();
        data.stagger[i] = 0.54 * random() + 0.46 * v;
        data.grain[i] = random();
      }
    }
    if (!data.count) throw new Error('There is too little visible detail to draw. Try a crop around your subject.');
    return data;
  }

  // Align the photo with the final particle positions. Each dot can then
  // carry the fine detail beneath its footprint as it moves under the cursor.
  function makeDetailTexture(data, width, height, imageWidth, imageHeight, palette) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(data.sample, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const packed = new Uint32Array(rgba.buffer);
    canvas.width = canvas.height = 1;
    if (palette === 'original') {
      for (let i = 0; i < packed.length; i++) {
        const p = i * 4;
        packed[i] = (packed[i] & 0xff000000) | shade(rgba[p]) | shade(rgba[p + 1]) << 8 | shade(rgba[p + 2]) << 16;
      }
      return packed;
    }
    const ramp = ramps[palette];
    const lut = Uint32Array.from({ length: 256 }, (_, i) =>
      paletteColor(ramp, i / 255, 0) | paletteColor(ramp, i / 255, 1) << 8 | paletteColor(ramp, i / 255, 2) << 16);
    for (let i = 0; i < packed.length; i++) {
      const p = i * 4;
      const tone = (54 * rgba[p] + 183 * rgba[p + 1] + 19 * rgba[p + 2]) >> 8;
      packed[i] = (packed[i] & 0xff000000) | lut[tone];
    }
    return packed;
  }

  // Cache antialiased point footprints at quarter-pixel offsets. Each frame
  // writes one pixel buffer, regardless of the number of particles or colors.
  function makeStamps(width, radius) {
    const stamps = [];
    for (let n = 0; n < 32; n++) {
      const xOffset = ((n & 3) + 0.5) / 4;
      const yOffset = (((n >> 2) & 3) + 0.5) / 4;
      const size = radius * (n < 16 ? 0.82 : LARGE_GRAIN_SCALE);
      const offsets = [];
      const weights = [];
      const extent = Math.ceil(size + 1);
      for (let dy = -extent; dy <= extent; dy++) {
        for (let dx = -extent; dx <= extent; dx++) {
          const distance = Math.hypot(dx + 0.5 - xOffset, dy + 0.5 - yOffset);
          const coverage = clamp(size + 0.60 - distance);
          if (coverage <= 0.02) continue;
          offsets.push(dy * width + dx);
          weights.push(Math.round(coverage * 255));
        }
      }
      stamps.push({ offsets: Int32Array.from(offsets), weights: Uint8Array.from(weights) });
    }
    return stamps;
  }

  class ParticleRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.brightness = brightness;
      this.ctx = canvas.getContext('2d', { alpha: true });
      if (!this.ctx) throw new Error('Canvas drawing is unavailable in this browser.');
      this.compact = window.matchMedia('(max-width: 700px)').matches;
      this.palette = 'violet';
      this.clarity = 1;
      this.data = null;
      this.lastProgress = -1;
    }

    setImage(source) {
      this.data = sampleImage(source, this.compact ? 90000 : 170000);
      this.offsetX = new Float32Array(this.data.count);
      this.offsetY = new Float32Array(this.data.count);
      this.hasOffsets = false;
      this.stamps = null;
      this.setPalette(this.palette);
      return this.data.count;
    }

    setClarity(amount) {
      this.clarity = clamp(amount);
      this.lastProgress = -1;
    }

    setPalette(name) {
      if (name !== 'original' && !Object.prototype.hasOwnProperty.call(ramps, name)) throw new Error('Unknown particle palette.');
      this.palette = name;
      this.brightness = brightness;
      this.detailPixels = null;
      this.lastProgress = -1;
      const data = this.data;
      if (!data) return;
      const ramp = ramps[name] || ramps.violet;
      this.orbitRamp = Array.from({ length: 256 }, (_, i) => [0, 1, 2].map(ch => paletteColor(ramp, i / 255, ch)));
      for (let i = 0; i < data.count; i++) {
        const tone = clamp(0.90 * data.tone[i] + 0.18 * data.grain[i]);
        if (name === 'original') {
          data.finalRed[i] = shade(data.red[i]);
          data.finalGreen[i] = shade(data.green[i]);
          data.finalBlue[i] = shade(data.blue[i]);
        } else {
          data.finalRed[i] = paletteColor(ramp, tone, 0);
          data.finalGreen[i] = paletteColor(ramp, tone, 1);
          data.finalBlue[i] = paletteColor(ramp, tone, 2);
        }
      }
    }

    render(progress, framing = 'studio', pointer = null, field = null) {
      const data = this.data;
      if (!data) return;
      if (this.brightness !== brightness) this.setPalette(this.palette);
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const scale = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt((this.compact ? 1200000 : 3000000) / (rect.width * rect.height)));
      const width = field ? this.canvas.width : Math.max(1, Math.round(rect.width * scale));
      const height = field ? this.canvas.height : Math.max(1, Math.round(rect.height * scale));
      let imageWidth = Math.min(width, height * data.aspect);
      if (framing === 'studio') imageWidth = Math.min(width * 0.91, height * 0.89 * data.aspect);
      const imageHeight = imageWidth / data.aspect;
      if (this.framing !== framing) {
        this.framing = framing;
        this.stamps = null;
      }
      if (!this.frame || this.frame.width !== width || this.frame.height !== height) {
        this.canvas.width = width;
        this.canvas.height = height;
        this.frame = this.ctx.createImageData(width, height);
        this.buffer = new Uint32Array(this.frame.data.buffer);
        this.stamps = null;
      }
      if (!this.stamps) {
        this.detailPixels = null;
        const pitch = Math.min(imageWidth / data.cols, imageHeight / data.rows);
        const grainRadius = Math.min(2.25 * clamp(pitch / POINT_SPACING * 0.39, 0.41, 1.72),
          pitch * 0.43 / LARGE_GRAIN_SCALE);
        this.stamps = makeStamps(width, grainRadius);
        this.stampMargin = Math.ceil(grainRadius * LARGE_GRAIN_SCALE + 0.6);
        this.lastProgress = -1;
      }
      const t = clamp(Number.isFinite(progress) ? progress : 0);
      const px = pointer ? (pointer.x - rect.left) * width / rect.width : null;
      const py = pointer ? (pointer.y - rect.top) * height / rect.height : null;
      const samePose = t === this.lastProgress || (t >= 0.90 && this.lastProgress >= 0.90);
      if (!field && samePose && px === this.lastPointerX && py === this.lastPointerY && !this.settling) return false;
      this.lastPointerX = px;
      this.lastPointerY = py;
      this.lastProgress = t;
      const now = performance.now();
      const elapsed = clamp(now - (this.lastDrawTime ?? now - 16), 1, 60);
      this.lastDrawTime = now;
      const swirlRadius = clamp(Math.min(rect.width, rect.height) * 0.21, 36, 96) * scale;
      const approach = 1 - Math.exp(-elapsed / 65);
      const release = 1 - Math.exp(-elapsed / 130);
      const interact = pointer !== null || this.hasOffsets || !!field;
      this.settling = false;
      this.hasOffsets = false;
      const buffer = this.buffer;
      buffer.fill(0);
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) * 0.325;
      const rotation = 0.42 + 7.0 * t;
      const cos = Math.cos(rotation);
      const sin = Math.sin(rotation);
      const settled = t >= 0.90;
      const kind = field?.mode;
      const fx = width * (field?.x ?? .5);
      const fy = height * (field?.y ?? .5);
      const detailMix = this.clarity * smooth((t - 0.80) / 0.10) * (kind === 'heart' ? 0.12 : 1);
      if (detailMix && !this.detailPixels) {
        this.detailPixels = makeDetailTexture(data, width, height, imageWidth, imageHeight, this.palette);
      }

      const stride = field ? Math.max(1, Math.round(1 / clamp(field.quality ?? 1, .25, 1))) : 1;
      for (let i = 0; i < data.count; i += stride) {
        const homeX = cx + data.x[i] * imageWidth;
        const homeY = cy + data.y[i] * imageHeight;
        let x = homeX;
        let y = homeY;
        let red = data.finalRed[i];
        let green = data.finalGreen[i];
        let blue = data.finalBlue[i];
        let alpha = data.finalAlpha[i];

        if (!settled) {
          const z = data.sx[i] * sin + data.sz[i] * cos;
          const sphereX = data.sx[i] * cos - data.sz[i] * sin;
          const sphereY = data.sy[i] * 0.98 - z * 0.17;
          const projection = 1 + z * 0.10;
          let ox = cx + sphereX * radius * projection;
          let oy = cy + sphereY * radius * projection;
          let visibility = 1;
          if (t < 0.32) {
            const wake = clamp((t - data.lift[i] * 0.085) / 0.235);
            const rise = smooth(wake);
            const plume = 4 * wake * (1 - wake);
            const baseX = cx + data.launch[i] * radius;
            const baseY = height * (0.92 + data.grain[i] * 0.014);
            ox = baseX + (ox - baseX) * rise + data.sz[i] * plume * radius * 0.33;
            oy = baseY + (oy - baseY) * rise - plume * radius * (0.10 + 0.58 * data.lift[i]);
            visibility = 0.22 + 0.78 * clamp(wake * 4);
          }
          const morph = smooth((t - 0.60 - 0.077 * data.stagger[i]) / 0.223);
          const sweep = 4 * morph * (1 - morph) * radius;
          x = ox + (x - ox) * morph + (z * 0.42 + 0.08) * sweep;
          y = oy + (y - oy) * morph - (0.32 + 0.31 * data.grain[i]) * sweep;
          const lighting = clamp(0.48 + 0.24 * z - 0.18 * sphereY - 0.15 * sphereX + 0.23 * (data.grain[i] - 0.5));
          const rgb = this.orbitRamp[Math.round(lighting * 255)];
          red = (rgb[0] + (red - rgb[0]) * morph) | 0;
          green = (rgb[1] + (green - rgb[1]) * morph) | 0;
          blue = (rgb[2] + (blue - rgb[2]) * morph) | 0;
          const orbitAlpha = (48 + 153 * lighting) * visibility;
          alpha = orbitAlpha + (alpha - orbitAlpha) * morph;
        }

        if (interact) {
          let targetX = 0;
          let targetY = 0;
          if (kind === 'scatter' || kind === 'explode') {
            const spread = kind === 'explode' ? 0.72 : 0.49;
            targetX = cx + data.sx[i] * width * spread - x;
            targetY = cy + data.sy[i] * height * spread - y;
            if (kind === 'explode') {
              targetX += (x - fx) * .26;
              targetY += (y - fy) * .26;
            }
          } else if (kind === 'heart') {
            if (!data.heartX) {
              data.heartX = new Float32Array(data.count);
              data.heartY = new Float32Array(data.count);
              for (let j = 0; j < data.count; j++) {
                const a = data.lift[j] * TAU;
                const shell = .2 + .8 * Math.sqrt(data.grain[j]);
                data.heartX[j] = shell * Math.sin(a) ** 3;
                data.heartY[j] = -shell * (13 * Math.cos(a) - 5 * Math.cos(2*a) - 2 * Math.cos(3*a) - Math.cos(4*a)) / 16;
              }
            }
            targetX = cx + radius * data.heartX[i] - x;
            targetY = cy + radius * data.heartY[i] - y;
            red = 255; green = 115 + (100 * data.grain[i] | 0); blue = 210;
          } else if (kind === 'compress' || kind === 'pinch') {
            const pull = kind === 'compress' ? .70 : .87 - .32 * data.grain[i];
            targetX = (fx - x) * pull;
            targetY = (fy - y) * pull;
          } else if (kind === 'follow') {
            targetX = (fx - cx) * .85;
            targetY = (fy - cy) * .85;
          } else if (pointer) {
            const dx = x - px;
            const dy = y - py;
            const squared = dx * dx + dy * dy;
            if (squared < swirlRadius * swirlRadius) {
              const distance = Math.sqrt(squared);
              const falloff = 1 - distance / swirlRadius;
              const twist = 2.7 * falloff * falloff * (3 - 2 * falloff);
              const cosTwist = Math.cos(twist);
              const sinTwist = Math.sin(twist);
              const ring = distance + swirlRadius * 0.36 * falloff * falloff;
              const ux = distance ? dx / distance : 1;
              const uy = distance ? dy / distance : 0;
              targetX = (ux * cosTwist - uy * sinTwist) * ring - dx;
              targetY = (ux * sinTwist + uy * cosTwist) * ring - dy;
            }
          }
          const twisting = targetX !== 0 || targetY !== 0;
          const ease = field?.instant ? 1 : twisting ? approach : release;
          const dx = targetX - this.offsetX[i];
          const dy = targetY - this.offsetY[i];
          if (Math.abs(dx) + Math.abs(dy) > 0.15) {
            // Bend the approach into an arc and ease directly home on release.
            const bend = twisting && !field ? 0.45 : 0;
            this.offsetX[i] += (dx + bend * dy) * ease;
            this.offsetY[i] += (dy - bend * dx) * ease;
            this.settling = true;
          } else {
            this.offsetX[i] = targetX;
            this.offsetY[i] = targetY;
          }
          if (this.offsetX[i] || this.offsetY[i]) this.hasOffsets = true;
          x += this.offsetX[i];
          y += this.offsetY[i];
        }
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        const margin = this.stampMargin;
        if (ix < margin || iy < margin || ix >= width - margin || iy >= height - margin) continue;
        const stamp = this.stamps[((y - iy) * 4 | 0) * 4 + ((x - ix) * 4 | 0) + (data.grain[i] > 0.77 ? 16 : 0)];
        const origin = iy * width + ix;
        const rgb = red | (green << 8) | (blue << 16);
        const home = Math.floor(homeY) * width + Math.floor(homeX);
        const textured = detailMix > 0 && homeX >= margin && homeX < width - margin &&
          homeY >= margin && homeY < height - margin;
        for (let j = 0; j < stamp.offsets.length; j++) {
          const at = origin + stamp.offsets[j];
          let coverage = (alpha * stamp.weights[j]) >> 8;
          let color = rgb;
          if (textured) {
            const pixel = this.detailPixels[home + stamp.offsets[j]];
            if (detailMix === 1) {
              color = pixel & 0xffffff;
              coverage = Math.round(coverage * (pixel >>> 24) / 255);
            } else {
              const r = red + ((pixel & 255) - red) * detailMix;
              const g = green + (((pixel >>> 8) & 255) - green) * detailMix;
              const b = blue + (((pixel >>> 16) & 255) - blue) * detailMix;
              color = (r | 0) | (g << 8) | (b << 16);
              coverage = Math.round(coverage * (1 + ((pixel >>> 24) / 255 - 1) * detailMix));
            }
          }
          const old = buffer[at];
          const oldAlpha = old >>> 24;
          // Composite opacity for coincident points while preserving the dominant highlight.
          const combined = coverage + oldAlpha - ((coverage * oldAlpha) >> 8);
          buffer[at] = (Math.min(255, combined) << 24) | (coverage >= oldAlpha ? color : old & 0xffffff);
        }
      }
      this.ctx.putImageData(this.frame, 0, 0);
      return this.settling;
    }

    clearOffsets() {
      if (!this.hasOffsets) return;
      this.offsetX.fill(0);
      this.offsetY.fill(0);
      this.hasOffsets = this.settling = false;
      this.lastProgress = -1;
    }

    dispose() {
      this.data = this.frame = this.buffer = this.stamps = this.detailPixels = null;
      this.offsetX = this.offsetY = null;
    }
  }

  ParticleRenderer.sampleImage = sampleImage;
  window.ParticleRenderer = ParticleRenderer;
})();
