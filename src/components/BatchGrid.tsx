import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { PhotoItem } from '../types';
import { evaluateCircleFit } from '../lib/imageProcessor';
import { CircularCanvas } from './CircularCanvas';

interface BatchGridProps {
  photos: PhotoItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onExpandSingle: (id: string) => void;
  onDownloadSingle: (photo: PhotoItem) => void;
  onRemove: (id: string) => void;
}

export const BatchGrid: React.FC<BatchGridProps> = ({
  photos,
  selectedId,
  onSelect,
  onExpandSingle,
  onDownloadSingle,
  onRemove,
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
      {photos.map((photo) => {
        const isSelected = photo.id === selectedId;
        const isProcessing = photo.status === 'processing';
        const fit = evaluateCircleFit(
          photo.width,
          photo.height,
          photo.fitMode,
          photo.zoom,
          photo.offsetX,
          photo.offsetY,
        );
        const needsExpansion = fit.hasGaps && !photo.expandedUrl;

        return (
          <div
            key={photo.id}
            onClick={() => onSelect(photo.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelect(photo.id);
              }
            }}
            className={`group bg-white rounded-xl border transition-all duration-150 overflow-hidden flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
              isSelected
                ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/15'
                : 'border-[#E4E7EC] hover:border-[#CBD2DC]'
            }`}
          >
            {/* Circular Preview Canvas */}
            <div className="relative p-5 flex items-center justify-center bg-[#FAFBFD] border-b border-[#F1F3F6]">
              <div className="relative p-2.5 rounded-full checkerboard-canvas-sm border border-[#E4E7EC]">
                <CircularCanvas
                  photo={{ ...photo, showOriginalCompare: false }}
                  size={152}
                  showGapGuides={needsExpansion}
                />
                {isProcessing && (
                  <div className="absolute inset-2.5 rounded-full bg-[#111827]/60 backdrop-blur-[2px] flex flex-col items-center justify-center text-white">
                    <Loader2 className="w-5 h-5 animate-spin mb-1" />
                    <span className="text-[11px] font-medium">Expandindo</span>
                  </div>
                )}
              </div>

              {/* Remove button (top-right, clean affordance) */}
              <button
                type="button"
                aria-label={`Remover ${photo.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(photo.id);
                }}
                className="absolute top-3 right-3 p-1.5 rounded-lg text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {/* Card Footer: Unboxed Clean Metadata + Direct Action */}
            <div className="p-4 flex flex-col gap-3">
              <div className="min-w-0">
                <p
                  className="text-sm font-medium text-[#111827] truncate"
                  title={photo.name}
                >
                  {photo.name}
                </p>
                <div className="flex items-center gap-1.5 text-xs mt-1">
                  <span className="font-mono tabular-nums text-[#64748B]">
                    {photo.width}×{photo.height}
                  </span>
                  <span className="text-[#CBD2DC]" aria-hidden="true">
                    ·
                  </span>
                  {photo.status === 'error' ? (
                    <span className="inline-flex items-center gap-1 text-[#B91C1C] font-medium">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      Erro ao expandir
                    </span>
                  ) : isProcessing ? (
                    <span className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium">
                      Processando...
                    </span>
                  ) : photo.expandedUrl ? (
                    <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {photo.expandedMethod === 'gemini' ? 'Expandida (IA)' : 'Expandida (Local)'}
                    </span>
                  ) : needsExpansion ? (
                    <span className="text-[#B45309] font-medium">
                      Precisa expandir ({100 - fit.coveragePct}%)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Encaixe perfeito
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {needsExpansion ? (
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(photo.id);
                      onExpandSingle(photo.id);
                    }}
                    className="flex-1 py-2 px-3 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Expandir
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownloadSingle(photo);
                    }}
                    className="flex-1 py-2 px-3 text-xs font-medium text-[#111827] bg-[#F6F7F9] hover:bg-[#ECEFF4] border border-[#E4E7EC] rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Baixar círculo
                  </button>
                )}

                {needsExpansion && (
                  <button
                    type="button"
                    aria-label={`Baixar ${photo.name}`}
                    disabled={isProcessing}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDownloadSingle(photo);
                    }}
                    className="p-2 text-[#475569] hover:text-[#111827] bg-[#F6F7F9] hover:bg-[#ECEFF4] border border-[#E4E7EC] rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
