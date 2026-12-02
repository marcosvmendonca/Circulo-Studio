import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  Maximize2,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Undo2,
} from 'lucide-react';
import {
  BatchExportSettings,
  ExpansionEngine,
  FitMode,
  OutputFormat,
  OutputResolution,
  PhotoItem,
} from '../types';
import { evaluateCircleFit } from '../lib/imageProcessor';
import { CircularCanvas } from './CircularCanvas';

interface InspectorPanelProps {
  photo: PhotoItem | null;
  exportSettings: BatchExportSettings;
  onUpdatePhoto: (id: string, patch: Partial<PhotoItem>, invalidateExpansion?: boolean) => void;
  onExpandSingle: (id: string, engineOverride?: ExpansionEngine) => void;
  onAnalyzeFraming: (id: string) => void;
  onUndoExpansion: (id: string) => void;
  onDownloadSingle: (photo: PhotoItem) => void;
  onApplyStyleToAll: (sourcePhoto: PhotoItem) => void;
  onUpdateExportSettings: (patch: Partial<BatchExportSettings>) => void;
  totalPhotos: number;
}

const BORDER_PRESETS = ['#FFFFFF', '#111827', '#1D4ED8', '#D1D5DB', '#D97706'];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  photo,
  exportSettings,
  onUpdatePhoto,
  onExpandSingle,
  onAnalyzeFraming,
  onUndoExpansion,
  onDownloadSingle,
  onApplyStyleToAll,
  onUpdateExportSettings,
  totalPhotos,
}) => {
  if (!photo) {
    return (
      <aside className="bg-white border border-[#E4E7EC] rounded-xl p-6 flex flex-col justify-center items-center text-center min-h-[420px]">
        <div className="w-16 h-16 rounded-full border border-dashed border-[#CBD2DC] flex items-center justify-center mb-4">
          <Maximize2 className="w-6 h-6 text-[#94A3B8]" />
        </div>
        <h2 className="text-base font-semibold text-[#111827]">Nenhuma foto selecionada</h2>
        <p className="text-sm text-[#64748B] mt-1.5 max-w-[260px] leading-relaxed">
          Adicione suas fotos ao lado ou carregue os exemplos para ajustar o enquadramento circular e expandir bordas.
        </p>
      </aside>
    );
  }

  const fit = evaluateCircleFit(
    photo.width,
    photo.height,
    photo.fitMode,
    photo.zoom,
    photo.offsetX,
    photo.offsetY,
  );
  const gapPct = Math.max(0, 100 - fit.coveragePct);
  const isProcessing = photo.status === 'processing';
  const hasExpanded = Boolean(photo.expandedUrl);

  const handleFitModeChange = (mode: FitMode) => {
    onUpdatePhoto(
      photo.id,
      {
        fitMode: mode,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
      },
      true,
    );
  };

  return (
    <aside className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden flex flex-col">
      {/* Stage Header */}
      <div className="px-5 py-4 border-b border-[#E4E7EC] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#111827] truncate" title={photo.name}>
            {photo.name}
          </h2>
          <p className="text-xs text-[#64748B] font-mono tabular-nums mt-0.5">
            {photo.width}×{photo.height}px
            <span className="mx-1.5 text-[#CBD2DC]">·</span>
            {fit.hasGaps && !hasExpanded ? (
              <span className="text-[#B45309] font-sans font-medium">
                {gapPct}% do círculo vazio
              </span>
            ) : hasExpanded ? (
              <span className="text-[#15803D] font-sans font-medium">
                {photo.expandedMethod === 'gemini' ? 'Expandida com IA' : 'Expandida localmente'}
              </span>
            ) : (
              <span className="text-[#15803D] font-sans font-medium">Encaixe completo</span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onDownloadSingle(photo)}
          disabled={isProcessing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111827] bg-[#F6F7F9] hover:bg-[#ECEFF4] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          Baixar
        </button>
      </div>

      {/* Circular Preview Stage */}
      <div className="p-5 border-b border-[#E4E7EC] bg-[#FAFBFD] flex flex-col items-center">
        <div className="relative p-3 rounded-2xl checkerboard-canvas border border-[#E4E7EC]">
          <CircularCanvas
            photo={photo}
            size={248}
            showGapGuides={true}
            interactivePan={true}
            onPanChange={(ox, oy) =>
              onUpdatePhoto(photo.id, { offsetX: ox, offsetY: oy }, true)
            }
          />
          {isProcessing && (
            <div className="absolute inset-3 rounded-full bg-[#111827]/60 backdrop-blur-[2px] flex flex-col items-center justify-center text-white px-4 text-center">
              <Loader2 className="w-6 h-6 animate-spin mb-2" />
              <span className="text-xs font-medium">Expandindo bordas...</span>
            </div>
          )}
        </div>

        {/* Compare toggle or Drag hint */}
        <div className="mt-3.5 flex items-center justify-between w-full gap-2">
          {hasExpanded ? (
            <div className="flex items-center gap-1 p-1 bg-[#ECEFF4] rounded-lg w-full">
              <button
                type="button"
                onClick={() => onUpdatePhoto(photo.id, { showOriginalCompare: false })}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  !photo.showOriginalCompare
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                Resultado expandido
              </button>
              <button
                type="button"
                onClick={() => onUpdatePhoto(photo.id, { showOriginalCompare: true })}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  photo.showOriginalCompare
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                Original com lacunas
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full text-xs text-[#64748B]">
              <span>Arraste a foto no círculo para reposicionar</span>
              {(photo.offsetX !== 0 || photo.offsetY !== 0 || photo.zoom !== 1) && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePhoto(photo.id, { offsetX: 0, offsetY: 0, zoom: 1 }, true)
                  }
                  className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline font-medium whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Centralizar
                </button>
              )}
            </div>
          )}
        </div>

        {/* Optional AI Diagnosis Note */}
        {photo.aiDiagnosis && (
          <div className="mt-3 w-full px-3 py-2 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] text-xs text-[#1E3A8A] leading-relaxed">
            <span className="font-semibold">Diagnóstico IA:</span> {photo.aiDiagnosis}
          </div>
        )}

        {/* Explicit Error Notice (Honest API feedback + 1-click Local fallback) */}
        {photo.errorMessage && (
          <div className="mt-3 w-full p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] space-y-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <p className="leading-relaxed">{photo.errorMessage}</p>
            </div>
            {(photo.errorCode === 'PAID_KEY_REQUIRED' ||
              photo.errorCode === 'KEY_REQUIRED' ||
              photo.errorCode === 'KEY_INVALID' ||
              photo.errorCode === 'UPSTREAM_ERROR') && (
              <button
                type="button"
                onClick={() => onExpandSingle(photo.id, 'local-blur')}
                className="w-full py-1.5 px-3 text-xs font-medium text-[#991B1B] bg-white hover:bg-[#FEE2E2] border border-[#FCA5A5] rounded-md transition-colors cursor-pointer"
              >
                Usar Extensão Contextual Local nesta foto
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Inspector Controls */}
      <div className="p-5 space-y-5">
        {/* Section 1: Fit Mode & Zoom */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#111827]">Modo de encaixe</span>
            <button
              type="button"
              onClick={() => onAnalyzeFraming(photo.id)}
              disabled={photo.analyzingFraming || isProcessing}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:text-[#1E40AF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              title="Usar Gemini para detectar o assunto e centralizar automaticamente"
            >
              {photo.analyzingFraming ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ScanSearch className="w-3.5 h-3.5" />
              )}
              {photo.analyzingFraming ? 'Analisando...' : 'Auto-enquadrar IA'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F3F6] rounded-lg">
            <button
              type="button"
              onClick={() => handleFitModeChange('expand')}
              className={`py-2 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                photo.fitMode === 'expand'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Encaixar + Expandir
            </button>
            <button
              type="button"
              onClick={() => handleFitModeChange('cover')}
              className={`py-2 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                photo.fitMode === 'cover'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Preencher (Cortar)
            </button>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="zoom-slider" className="text-[#475569] font-medium">
                Zoom
              </label>
              <span className="font-mono tabular-nums text-[#111827]">
                {Math.round(photo.zoom * 100)}%
              </span>
            </div>
            <input
              id="zoom-slider"
              type="range"
              min={0.55}
              max={2.2}
              step={0.02}
              value={photo.zoom}
              onChange={(e) =>
                onUpdatePhoto(photo.id, { zoom: parseFloat(e.target.value) }, true)
              }
              className="w-full studio-slider"
            />
          </div>
        </div>

        {/* Section 2: Expansion Engine & Action */}
        <div className="pt-4 border-t border-[#E4E7EC] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#111827]">
              Expansão de bordas
            </span>
            {hasExpanded && (
              <button
                type="button"
                onClick={() => onUndoExpansion(photo.id)}
                className="inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#111827] cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
                Desfazer
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-[#F1F3F6] rounded-lg">
            {(
              [
                { id: 'gemini', label: 'IA Gemini' },
                { id: 'local-blur', label: 'Local suave' },
                { id: 'local-backdrop', label: 'Fundo cor' },
              ] as const
            ).map((engine) => (
              <button
                key={engine.id}
                type="button"
                onClick={() => {
                  onUpdateExportSettings({ defaultEngine: engine.id });
                  if (
                    hasExpanded &&
                    (engine.id === 'local-blur' || engine.id === 'local-backdrop')
                  ) {
                    onExpandSingle(photo.id, engine.id);
                  }
                }}
                className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  exportSettings.defaultEngine === engine.id
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                {engine.label}
              </button>
            ))}
          </div>

          {exportSettings.defaultEngine === 'gemini' && (
            <div>
              <label htmlFor="prompt-hint" className="block text-xs text-[#475569] mb-1">
                Instrução opcional para a IA
              </label>
              <input
                id="prompt-hint"
                type="text"
                value={photo.promptHint}
                onChange={(e) => onUpdatePhoto(photo.id, { promptHint: e.target.value })}
                placeholder="Ex: continuar mesa de pedra e fundo claro"
                className="w-full px-3 py-2 text-xs bg-[#FAFBFD] border border-[#D8DEE8] rounded-lg text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
            </div>
          )}

          {exportSettings.defaultEngine === 'local-backdrop' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#475569]">Cor de fundo</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePhoto(photo.id, { backdropColor: photo.autoBackdropColor })
                  }
                  className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer mr-1"
                >
                  Auto
                </button>
                {['#FFFFFF', '#F3F4F6', '#111827'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Cor de fundo ${hex}`}
                    onClick={() => onUpdatePhoto(photo.id, { backdropColor: hex })}
                    style={{ backgroundColor: hex }}
                    className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                      photo.backdropColor.toLowerCase() === hex.toLowerCase()
                        ? 'ring-2 ring-offset-1 ring-[#1D4ED8] scale-110 border-[#CBD2DC]'
                        : 'border-[#CBD2DC] hover:scale-105'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Cor personalizada de preenchimento do fundo"
                  value={photo.backdropColor}
                  onChange={(e) =>
                    onUpdatePhoto(photo.id, { backdropColor: e.target.value })
                  }
                  className="w-6 h-6 rounded-md border border-[#D8DEE8] cursor-pointer bg-white p-0.5"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => onExpandSingle(photo.id)}
            disabled={isProcessing || (!fit.hasGaps && !hasExpanded)}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#CBD5E1] disabled:text-[#64748B] rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Expandindo imagem...
              </>
            ) : !fit.hasGaps && !hasExpanded ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                Foto já encaixa no círculo
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                {hasExpanded ? 'Expandir novamente' : 'Expandir bordas agora'}
              </>
            )}
          </button>
        </div>

        {/* Section 3: Circular Ring Border & Output Config */}
        <div className="pt-4 border-t border-[#E4E7EC] space-y-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="border-slider" className="text-[#111827] font-semibold">
                Borda circular
              </label>
              <span className="font-mono tabular-nums text-[#64748B]">
                {photo.borderWidth === 0 ? 'Sem borda' : `${photo.borderWidth}px`}
              </span>
            </div>
            <input
              id="border-slider"
              type="range"
              min={0}
              max={24}
              step={1}
              value={photo.borderWidth}
              onChange={(e) =>
                onUpdatePhoto(photo.id, { borderWidth: parseInt(e.target.value, 10) })
              }
              className="w-full studio-slider"
            />
          </div>

          {photo.borderWidth > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-[#475569]">Cor da borda</span>
              <div className="flex items-center gap-1.5">
                {BORDER_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Cor da borda ${hex}`}
                    onClick={() => onUpdatePhoto(photo.id, { borderColor: hex })}
                    style={{ backgroundColor: hex }}
                    className={`w-5 h-5 rounded-full border cursor-pointer transition-transform ${
                      photo.borderColor.toLowerCase() === hex.toLowerCase()
                        ? 'ring-2 ring-offset-1 ring-[#1D4ED8] scale-110 border-[#CBD2DC]'
                        : 'border-[#CBD2DC] hover:scale-105'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Cor personalizada da borda"
                  value={photo.borderColor}
                  onChange={(e) =>
                    onUpdatePhoto(photo.id, { borderColor: e.target.value })
                  }
                  className="w-6 h-6 rounded-md border border-[#D8DEE8] cursor-pointer bg-white p-0.5"
                />
              </div>
            </div>
          )}

          {/* Output Resolution & Format */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="res-select" className="block text-xs text-[#475569] mb-1">
                Resolução
              </label>
              <select
                id="res-select"
                value={exportSettings.resolution}
                onChange={(e) =>
                  onUpdateExportSettings({
                    resolution: parseInt(e.target.value, 10) as OutputResolution,
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#FAFBFD] border border-[#D8DEE8] rounded-lg text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value={512}>512 × 512 px</option>
                <option value={1024}>1024 × 1024 px</option>
                <option value={2048}>2048 × 2048 px</option>
              </select>
            </div>

            <div>
              <label htmlFor="fmt-select" className="block text-xs text-[#475569] mb-1">
                Formato (fundo transp.)
              </label>
              <select
                id="fmt-select"
                value={exportSettings.format}
                onChange={(e) =>
                  onUpdateExportSettings({ format: e.target.value as OutputFormat })
                }
                className="w-full px-2.5 py-1.5 text-xs bg-[#FAFBFD] border border-[#D8DEE8] rounded-lg text-[#111827] focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="png">PNG Transparente</option>
                <option value="webp">WebP Transparente</option>
              </select>
            </div>
          </div>

          {totalPhotos > 1 && (
            <button
              type="button"
              onClick={() => onApplyStyleToAll(photo)}
              className="w-full py-2 px-3 text-xs font-medium text-[#334155] bg-[#F6F7F9] hover:bg-[#ECEFF4] border border-[#E4E7EC] rounded-lg transition-colors cursor-pointer"
            >
              Aplicar borda e modo em todas as {totalPhotos} fotos
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
