export type FitMode = 'expand' | 'cover';

export type ExpansionEngine = 'gemini' | 'local-blur' | 'local-backdrop';

export type OutputFormat = 'png' | 'webp';

export type OutputResolution = 512 | 1024 | 2048;

export type PhotoStatus =
  | 'ready'
  | 'needs-expansion'
  | 'processing'
  | 'expanded-ai'
  | 'expanded-local'
  | 'error';

export type GapSide = 'top' | 'bottom' | 'left' | 'right';

export interface DrawRect {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface FitAnalysis {
  hasGaps: boolean;
  gapSides: GapSide[];
  coveragePct: number;
  isNonSquare: boolean;
  rect: DrawRect;
}

export interface PhotoItem {
  id: string;
  name: string;
  originalUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
  fitMode: FitMode;
  zoom: number;
  offsetX: number; // normalized -0.5 to 0.5 of canvas size
  offsetY: number; // normalized -0.5 to 0.5 of canvas size
  borderWidth: number; // 0 to 24 (in 1024px reference space)
  borderColor: string;
  backdropColor: string;
  autoBackdropColor: string;
  promptHint: string;
  expandedUrl: string | null;
  expandedMethod: ExpansionEngine | null;
  showOriginalCompare: boolean;
  status: PhotoStatus;
  errorMessage: string | null;
  errorCode: string | null;
  aiDiagnosis: string | null;
  analyzingFraming: boolean;
}

export interface BatchExportSettings {
  resolution: OutputResolution;
  format: OutputFormat;
  defaultEngine: ExpansionEngine;
}
