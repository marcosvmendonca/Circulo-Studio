import {
  DrawRect,
  ExpansionEngine,
  FitAnalysis,
  FitMode,
  GapSide,
  OutputFormat,
  OutputResolution,
  PhotoItem,
} from '../types';

export interface SamplePhotoSpec {
  id: string;
  name: string;
  url: string;
  label: string;
}

export const SAMPLE_PHOTOS: SamplePhotoSpec[] = [
  {
    id: 'sample-ceramics',
    name: 'xicaras-ceramica-16x9.jpg',
    url: '/src/assets/images/sample_wide_ceramics_1796210558637.jpg',
    label: 'Produto largo (16:9)',
  },
  {
    id: 'sample-barista',
    name: 'barista-cafe-16x9.jpg',
    url: '/src/assets/images/sample_wide_portrait_1796210557582.jpg',
    label: 'Retrato horizontal (16:9)',
  },
  {
    id: 'sample-dog',
    name: 'golden-escada-3x4.jpg',
    url: '/src/assets/images/sample_tall_dog_1796210558084.jpg',
    label: 'Retrato vertical (3:4)',
  },
  {
    id: 'sample-headshot',
    name: 'retrato-estudio-1x1.jpg',
    url: '/src/assets/images/sample_square_headshot_1796210558686.jpg',
    label: 'Quadrada (1:1)',
  },
];

const imageCache = new Map<string, HTMLImageElement>();

export function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem.'));
    img.src = src;
  });
}

/**
 * Computes where the source photograph sits inside a square canvas of size S x S.
 * - 'cover' fills the whole square at zoom=1 (crops overhanging sides).
 * - 'expand' fits the entire source photograph inside the square at zoom=1 (leaving gaps to expand).
 */
export function computeDrawRect(
  imgW: number,
  imgH: number,
  canvasSize: number,
  fitMode: FitMode,
  zoom: number,
  offsetX: number,
  offsetY: number,
): DrawRect {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const baseScale =
    fitMode === 'cover'
      ? Math.max(canvasSize / safeW, canvasSize / safeH)
      : Math.min(canvasSize / safeW, canvasSize / safeH);

  const scale = baseScale * zoom;
  const dw = safeW * scale;
  const dh = safeH * scale;
  const dx = (canvasSize - dw) / 2 + offsetX * canvasSize;
  const dy = (canvasSize - dh) / 2 + offsetY * canvasSize;

  return { dx, dy, dw, dh };
}

/**
 * Evaluates whether the photo fully covers the inscribed circle of diameter S,
 * which sides have exposed gaps, and the approximate circular area covered.
 */
export function evaluateCircleFit(
  imgW: number,
  imgH: number,
  fitMode: FitMode,
  zoom: number,
  offsetX: number,
  offsetY: number,
): FitAnalysis {
  const S = 1000;
  const rect = computeDrawRect(imgW, imgH, S, fitMode, zoom, offsetX, offsetY);
  const eps = 2; // 0.2% tolerance

  const gapSides: GapSide[] = [];
  if (rect.dy > eps) gapSides.push('top');
  if (rect.dy + rect.dh < S - eps) gapSides.push('bottom');
  if (rect.dx > eps) gapSides.push('left');
  if (rect.dx + rect.dw < S - eps) gapSides.push('right');

  // Sample grid inside inscribed circle for exact coverage percentage
  const steps = 40;
  const r = S / 2;
  const cx = r;
  const cy = r;
  let totalInCircle = 0;
  let coveredInCircle = 0;

  for (let iy = 0; iy < steps; iy++) {
    const py = ((iy + 0.5) / steps) * S;
    for (let ix = 0; ix < steps; ix++) {
      const px = ((ix + 0.5) / steps) * S;
      const distSq = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      if (distSq <= r * r) {
        totalInCircle++;
        if (
          px >= rect.dx - eps &&
          px <= rect.dx + rect.dw + eps &&
          py >= rect.dy - eps &&
          py <= rect.dy + rect.dh + eps
        ) {
          coveredInCircle++;
        }
      }
    }
  }

  const coveragePct =
    totalInCircle > 0 ? Math.round((coveredInCircle / totalInCircle) * 100) : 100;
  const aspect = imgW / Math.max(1, imgH);
  const isNonSquare = aspect < 0.88 || aspect > 1.14;
  const hasGaps = gapSides.length > 0 && coveragePct < 99;

  return {
    hasGaps,
    gapSides,
    coveragePct,
    isNonSquare,
    rect,
  };
}

/**
 * Samples the average ambient color along the edges of the photograph.
 */
export function sampleEdgeColor(img: HTMLImageElement): string {
  const canvas = document.createElement('canvas');
  const size = 48;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '#E5E7EB';

  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (x < 3 || x >= size - 3 || y < 3 || y >= size - 3) {
        const idx = (y * size + x) * 4;
        rSum += data[idx];
        gSum += data[idx + 1];
        bSum += data[idx + 2];
        count++;
      }
    }
  }

  if (count === 0) return '#E5E7EB';
  const r = Math.round(rSum / count);
  const g = Math.round(gSum / count);
  const b = Math.round(bSum / count);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Creates a small JPEG base64 thumbnail for fast framing diagnosis with gemini-4-hydrogen.
 */
export function createAnalysisThumbnailBase64(img: HTMLImageElement, maxDim = 640): string {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return dataUrl.split(',')[1] ?? '';
}

/**
 * Builds the 1024x1024 chroma-key magenta (#FF00FF) padded image payload for Gemini outpainting.
 */
export function prepareOutpaintPayload(
  photo: PhotoItem,
  img: HTMLImageElement,
): { base64: string; mimeType: string; rect: DrawRect; size: number } {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto canvas indisponível.');
  }

  // High-contrast chroma-key mask color so the model unambiguously outpaints empty zones
  ctx.fillStyle = '#FF00FF';
  ctx.fillRect(0, 0, size, size);

  const rect = computeDrawRect(
    img.naturalWidth,
    img.naturalHeight,
    size,
    photo.fitMode,
    photo.zoom,
    photo.offsetX,
    photo.offsetY,
  );

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, rect.dx, rect.dy, rect.dw, rect.dh);

  const dataUrl = canvas.toDataURL('image/png');
  return {
    base64: dataUrl.split(',')[1] ?? '',
    mimeType: 'image/png',
    rect,
    size,
  };
}

/**
 * Smoothly feathers ONLY the edges of the foreground photo that face an expanded gap,
 * using `destination-out` so the interior of the photo stays 100% opaque and sharp.
 */
function applySmoothEdgeFeather(
  ctx: CanvasRenderingContext2D,
  rect: DrawRect,
  gapSides: GapSide[],
  maxFeather: number,
): void {
  if (gapSides.length === 0 || maxFeather <= 0) return;

  const featherY = Math.min(maxFeather, Math.max(4, Math.floor(rect.dh * 0.14)));
  const featherX = Math.min(maxFeather, Math.max(4, Math.floor(rect.dw * 0.14)));

  const addSmoothEraseStops = (grad: CanvasGradient, reverse = false) => {
    const stops: [number, number][] = [
      [0.0, 1.0],
      [0.25, 0.82],
      [0.5, 0.46],
      [0.75, 0.14],
      [1.0, 0.0],
    ];
    for (const [pos, alpha] of stops) {
      const t = reverse ? 1 - pos : pos;
      grad.addColorStop(t, `rgba(0,0,0,${alpha})`);
    }
  };

  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';

  if (gapSides.includes('top')) {
    const y0 = Math.floor(rect.dy);
    const g = ctx.createLinearGradient(0, y0, 0, y0 + featherY);
    addSmoothEraseStops(g, false);
    ctx.fillStyle = g;
    ctx.fillRect(rect.dx - 2, y0 - 2, rect.dw + 4, featherY + 2);
  }

  if (gapSides.includes('bottom')) {
    const y1 = Math.ceil(rect.dy + rect.dh);
    const g = ctx.createLinearGradient(0, y1 - featherY, 0, y1);
    addSmoothEraseStops(g, true);
    ctx.fillStyle = g;
    ctx.fillRect(rect.dx - 2, y1 - featherY, rect.dw + 4, featherY + 2);
  }

  if (gapSides.includes('left')) {
    const x0 = Math.floor(rect.dx);
    const g = ctx.createLinearGradient(x0, 0, x0 + featherX, 0);
    addSmoothEraseStops(g, false);
    ctx.fillStyle = g;
    ctx.fillRect(x0 - 2, rect.dy - 2, featherX + 2, rect.dh + 4);
  }

  if (gapSides.includes('right')) {
    const x1 = Math.ceil(rect.dx + rect.dw);
    const g = ctx.createLinearGradient(x1 - featherX, 0, x1, 0);
    addSmoothEraseStops(g, true);
    ctx.fillStyle = g;
    ctx.fillRect(x1 - featherX, rect.dy - 2, featherX + 2, rect.dh + 4);
  }

  ctx.restore();
}

/**
 * Composites the crisp original photograph onto the AI-expanded canvas with soft edge feathering
 * along gap-facing borders so original faces, text, and fine details stay 100% sharp.
 */
export async function compositeOriginalOntoExpanded(
  expandedDataUrl: string,
  originalImg: HTMLImageElement,
  rect: DrawRect,
  gapSides: GapSide[],
  size = 1024,
): Promise<string> {
  const expandedImg = await loadImage(expandedDataUrl);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return expandedDataUrl;

  // Base: AI-expanded 1:1 square
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(expandedImg, 0, 0, size, size);

  // Foreground: crisp original image feathered only on edges bordering expanded regions
  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = size;
  fgCanvas.height = size;
  const fgCtx = fgCanvas.getContext('2d');
  if (!fgCtx) return canvas.toDataURL('image/png');

  fgCtx.imageSmoothingEnabled = true;
  fgCtx.imageSmoothingQuality = 'high';
  fgCtx.drawImage(originalImg, rect.dx, rect.dy, rect.dw, rect.dh);

  applySmoothEdgeFeather(fgCtx, rect, gapSides, 14);
  ctx.drawImage(fgCanvas, 0, 0);

  return canvas.toDataURL('image/png');
}

/**
 * Generates an instant client-side expansion:
 * - 'local-blur': seamless edge-extruded continuation with padded Gaussian blur + feathered original photo
 * - 'local-backdrop': clean studio color fill + crisp original photo with subtle edge blend
 */
export function generateLocalExpansion(
  photo: PhotoItem,
  img: HTMLImageElement,
  mode: Extract<ExpansionEngine, 'local-blur' | 'local-backdrop'>,
): string {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return photo.originalUrl;

  const rect = computeDrawRect(
    img.naturalWidth,
    img.naturalHeight,
    size,
    photo.fitMode,
    photo.zoom,
    photo.offsetX,
    photo.offsetY,
  );
  const fit = evaluateCircleFit(
    img.naturalWidth,
    img.naturalHeight,
    photo.fitMode,
    photo.zoom,
    photo.offsetX,
    photo.offsetY,
  );

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (mode === 'local-backdrop') {
    // Clean, exact studio backdrop color (no dark vignette muddying white/light choices)
    ctx.fillStyle = photo.backdropColor || photo.autoBackdropColor;
    ctx.fillRect(0, 0, size, size);
  } else {
    // Padded edge-extruded canvas prevents dark/transparent blur bleed at outer borders
    // and extends exact edge lighting & colors naturally without duplicating subjects upside-down.
    const pad = 48;
    const extSize = size + pad * 2;
    const extCanvas = document.createElement('canvas');
    extCanvas.width = extSize;
    extCanvas.height = extSize;
    const extCtx = extCanvas.getContext('2d');

    if (extCtx) {
      extCtx.imageSmoothingEnabled = true;
      extCtx.imageSmoothingQuality = 'high';
      extCtx.fillStyle = photo.autoBackdropColor;
      extCtx.fillRect(0, 0, extSize, extSize);

      const ex = rect.dx + pad;
      const ey = rect.dy + pad;
      const ew = rect.dw;
      const eh = rect.dh;

      // 1. Place the original photo inside the padded working canvas
      extCtx.drawImage(img, ex, ey, ew, eh);

      // 2. Stretch thin top/bottom source strips vertically into top & bottom gaps
      const srcStripH = Math.max(4, Math.min(48, Math.round(img.naturalHeight * 0.045)));
      if (ey > 0) {
        extCtx.drawImage(
          img,
          0,
          0,
          img.naturalWidth,
          srcStripH,
          ex,
          0,
          ew,
          ey + 4,
        );
      }
      const bottomY = ey + eh;
      if (bottomY < extSize) {
        extCtx.drawImage(
          img,
          0,
          img.naturalHeight - srcStripH,
          img.naturalWidth,
          srcStripH,
          ex,
          bottomY - 4,
          ew,
          extSize - bottomY + 4,
        );
      }

      // 3. Stretch thin vertical edge columns of extCanvas horizontally into left/right gaps (and corners!)
      const colStripW = Math.max(4, Math.min(36, Math.round(ew * 0.045)));
      if (ex > 0) {
        extCtx.drawImage(
          extCanvas,
          ex,
          0,
          colStripW,
          extSize,
          0,
          0,
          ex + 4,
          extSize,
        );
      }
      const rightX = ex + ew;
      if (rightX < extSize) {
        extCtx.drawImage(
          extCanvas,
          rightX - colStripW,
          0,
          colStripW,
          extSize,
          rightX - 4,
          0,
          extSize - rightX + 4,
          extSize,
        );
      }

      // 4. Draw softly blurred edge-extruded backdrop onto final 1024x1024 canvas
      ctx.save();
      ctx.filter = 'blur(22px)';
      ctx.drawImage(extCanvas, -pad, -pad, extSize, extSize);
      ctx.restore();
    } else {
      ctx.fillStyle = photo.autoBackdropColor;
      ctx.fillRect(0, 0, size, size);
    }
  }

  // Layer 2: Composite the crisp original photo on top with smooth gap-edge feathering
  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = size;
  fgCanvas.height = size;
  const fgCtx = fgCanvas.getContext('2d');
  if (fgCtx) {
    fgCtx.imageSmoothingEnabled = true;
    fgCtx.imageSmoothingQuality = 'high';
    fgCtx.drawImage(img, rect.dx, rect.dy, rect.dw, rect.dh);

    const featherPx = mode === 'local-backdrop' ? 10 : 26;
    applySmoothEdgeFeather(fgCtx, rect, fit.gapSides, featherPx);

    ctx.drawImage(fgCanvas, 0, 0);
  }

  return canvas.toDataURL('image/png');
}

/**
 * Renders the circular preview or final export onto a target canvas context.
 */
export function renderCircularToContext(
  ctx: CanvasRenderingContext2D,
  size: number,
  photo: PhotoItem,
  originalImg: HTMLImageElement,
  expandedImg: HTMLImageElement | null,
  options?: { showGapGuides?: boolean },
): void {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2;

  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const useExpanded = Boolean(expandedImg && !photo.showOriginalCompare);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (useExpanded && expandedImg) {
    ctx.drawImage(expandedImg, 0, 0, size, size);
  } else {
    const rect = computeDrawRect(
      originalImg.naturalWidth,
      originalImg.naturalHeight,
      size,
      photo.fitMode,
      photo.zoom,
      photo.offsetX,
      photo.offsetY,
    );

    // Subtle gap indicator pattern inside the circle when unexpanded gaps exist
    if (options?.showGapGuides) {
      ctx.fillStyle = 'rgba(29, 78, 216, 0.06)';
      ctx.fillRect(0, 0, size, size);

      // Diagonal hatching for uncovered regions to visualize expansion area clearly
      ctx.save();
      ctx.strokeStyle = 'rgba(29, 78, 216, 0.22)';
      ctx.lineWidth = Math.max(1, size * 0.004);
      const step = Math.max(10, size * 0.055);
      for (let i = -size; i < size * 2; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + size, size);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.drawImage(originalImg, rect.dx, rect.dy, rect.dw, rect.dh);

    if (options?.showGapGuides) {
      const fit = evaluateCircleFit(
        originalImg.naturalWidth,
        originalImg.naturalHeight,
        photo.fitMode,
        photo.zoom,
        photo.offsetX,
        photo.offsetY,
      );
      if (fit.hasGaps) {
        ctx.save();
        ctx.strokeStyle = 'rgba(29, 78, 216, 0.65)';
        ctx.lineWidth = Math.max(1.5, size * 0.005);
        ctx.setLineDash([Math.max(4, size * 0.02), Math.max(3, size * 0.015)]);
        ctx.strokeRect(rect.dx, rect.dy, rect.dw, rect.dh);
        ctx.restore();
      }
    }
  }

  // Optional circular ring border cleanly clipped inside circumference
  if (photo.borderWidth > 0) {
    const scaledBorder = (photo.borderWidth / 1024) * size;
    ctx.strokeStyle = photo.borderColor;
    ctx.lineWidth = scaledBorder * 2; // Inner half stays inside clipped circle
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Exports a single photo as a crisp transparent circular PNG or WebP Blob.
 */
export async function exportCircularBlob(
  photo: PhotoItem,
  resolution: OutputResolution,
  format: OutputFormat,
): Promise<Blob> {
  const originalImg = await loadImage(photo.originalUrl);
  const expandedImg = photo.expandedUrl ? await loadImage(photo.expandedUrl) : null;

  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = resolution;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Falha ao criar canvas de exportação.');
  }

  // Always export expanded version when available (ignoring temporary before/after preview toggle)
  const exportPhoto: PhotoItem = { ...photo, showOriginalCompare: false };
  renderCircularToContext(ctx, resolution, exportPhoto, originalImg, expandedImg, {
    showGapGuides: false,
  });

  const mime = format === 'webp' ? 'image/webp' : 'image/png';
  const quality = format === 'webp' ? 0.94 : undefined;

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Falha ao gerar arquivo da imagem.'));
          return;
        }
        resolve(blob);
      },
      mime,
      quality,
    );
  });
}

export function buildOutputFilename(originalName: string, format: OutputFormat): string {
  const base = originalName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9-_]+/g, '-');
  return `${base || 'foto'}-circulo.${format}`;
}
