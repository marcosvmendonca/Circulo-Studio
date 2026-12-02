import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  ArrowRight,
  Check,
  FolderArchive,
  ImagePlus,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BatchExportSettings,
  ExpansionEngine,
  PhotoItem,
  PhotoStatus,
} from './types';
import {
  SAMPLE_PHOTOS,
  buildOutputFilename,
  compositeOriginalOntoExpanded,
  createAnalysisThumbnailBase64,
  evaluateCircleFit,
  exportCircularBlob,
  generateLocalExpansion,
  loadImage,
  prepareOutpaintPayload,
  sampleEdgeColor,
} from './lib/imageProcessor';
import { BatchGrid } from './components/BatchGrid';
import { InspectorPanel } from './components/InspectorPanel';

type FilterView = 'all' | 'needs-expansion' | 'ready';

function computeStatus(photo: PhotoItem): PhotoStatus {
  if (photo.status === 'processing') return 'processing';
  if (photo.expandedUrl) {
    return photo.expandedMethod === 'gemini' ? 'expanded-ai' : 'expanded-local';
  }
  const fit = evaluateCircleFit(
    photo.width,
    photo.height,
    photo.fitMode,
    photo.zoom,
    photo.offsetX,
    photo.offsetY,
  );
  return fit.hasGaps ? 'needs-expansion' : 'ready';
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function App() {
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterView, setFilterView] = useState<FilterView>('all');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [loadingSamples, setLoadingSamples] = useState(false);

  const [exportSettings, setExportSettings] = useState<BatchExportSettings>({
    resolution: 1024,
    format: 'png',
    defaultEngine: 'gemini',
  });

  const [batchProgress, setBatchProgress] = useState<{
    active: boolean;
    current: number;
    total: number;
    label: string;
  } | null>(null);

  const [batchNotice, setBatchNotice] = useState<{
    type: 'info' | 'error' | 'success';
    text: string;
    offerLocalFallback?: boolean;
  } | null>(null);

  const [exportingZip, setExportingZip] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photosRef = useRef<PhotoItem[]>(photos);
  photosRef.current = photos;

  const selectedPhoto = useMemo(
    () => photos.find((p) => p.id === selectedId) ?? photos[0] ?? null,
    [photos, selectedId],
  );

  // Sync selectedId when photos list changes
  useEffect(() => {
    if (photos.length === 0) {
      if (selectedId !== null) setSelectedId(null);
    } else if (!selectedId || !photos.some((p) => p.id === selectedId)) {
      setSelectedId(photos[0].id);
    }
  }, [photos, selectedId]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const p of photosRef.current) {
        if (p.originalUrl.startsWith('blob:')) {
          URL.revokeObjectURL(p.originalUrl);
        }
      }
    };
  }, []);

  const stats = useMemo(() => {
    let pending = 0;
    let ready = 0;
    let expanded = 0;
    for (const p of photos) {
      const fit = evaluateCircleFit(
        p.width,
        p.height,
        p.fitMode,
        p.zoom,
        p.offsetX,
        p.offsetY,
      );
      if (p.expandedUrl) {
        expanded++;
        ready++;
      } else if (fit.hasGaps) {
        pending++;
      } else {
        ready++;
      }
    }
    return { total: photos.length, pending, ready, expanded };
  }, [photos]);

  const filteredPhotos = useMemo(() => {
    if (filterView === 'all') return photos;
    return photos.filter((p) => {
      const fit = evaluateCircleFit(
        p.width,
        p.height,
        p.fitMode,
        p.zoom,
        p.offsetX,
        p.offsetY,
      );
      const needsExp = fit.hasGaps && !p.expandedUrl;
      return filterView === 'needs-expansion' ? needsExp : !needsExp;
    });
  }, [photos, filterView]);

  const createPhotoItemFromSource = useCallback(
    async (src: string, name: string): Promise<PhotoItem> => {
      const img = await loadImage(src);
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      const aspectRatio = width / Math.max(1, height);
      const isNonSquare = aspectRatio < 0.88 || aspectRatio > 1.14;
      const defaultFitMode = isNonSquare ? 'expand' : 'cover';
      const autoBackdrop = sampleEdgeColor(img);

      const item: PhotoItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        name,
        originalUrl: src,
        width,
        height,
        aspectRatio,
        fitMode: defaultFitMode,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
        borderWidth: 0,
        borderColor: '#FFFFFF',
        backdropColor: autoBackdrop,
        autoBackdropColor: autoBackdrop,
        promptHint: '',
        expandedUrl: null,
        expandedMethod: null,
        showOriginalCompare: false,
        status: isNonSquare ? 'needs-expansion' : 'ready',
        errorMessage: null,
        errorCode: null,
        aiDiagnosis: null,
        analyzingFraming: false,
      };
      return item;
    },
    [],
  );

  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) return;

      setBatchNotice(null);
      const created: PhotoItem[] = [];
      for (const file of files) {
        const objectUrl = URL.createObjectURL(file);
        try {
          const item = await createPhotoItemFromSource(objectUrl, file.name);
          created.push(item);
        } catch {
          URL.revokeObjectURL(objectUrl);
        }
      }

      if (created.length > 0) {
        setPhotos((prev) => [...prev, ...created]);
        setSelectedId((prev) => prev ?? created[0].id);
        setFilterView('all');
      }
    },
    [createPhotoItemFromSource],
  );

  const handleLoadSamples = useCallback(async () => {
    if (loadingSamples) return;
    setLoadingSamples(true);
    setBatchNotice(null);
    try {
      const loaded = await Promise.all(
        SAMPLE_PHOTOS.map((spec) => createPhotoItemFromSource(spec.url, spec.name)),
      );
      setPhotos((prev) => [...prev, ...loaded]);
      setSelectedId(loaded[0]?.id ?? null);
      setFilterView('all');
    } catch {
      setBatchNotice({
        type: 'error',
        text: 'Não foi possível carregar as fotos de exemplo. Tente enviar fotos do seu computador.',
      });
    } finally {
      setLoadingSamples(false);
    }
  }, [createPhotoItemFromSource, loadingSamples]);

  const handleUpdatePhoto = useCallback(
    (id: string, patch: Partial<PhotoItem>, invalidateExpansion = false) => {
      const existing = photosRef.current.find((item) => item.id === id);
      const shouldLiveRefreshBackdrop =
        !invalidateExpansion &&
        Boolean(patch.backdropColor) &&
        existing?.expandedMethod === 'local-backdrop';

      setPhotos((prev) => {
        const nextList = prev.map((item) => {
          if (item.id !== id) return item;
          const next: PhotoItem = {
            ...item,
            ...patch,
            ...(invalidateExpansion
              ? {
                  expandedUrl: null,
                  expandedMethod: null,
                  showOriginalCompare: false,
                  errorMessage: null,
                  errorCode: null,
                }
              : {}),
          };
          next.status = computeStatus(next);
          return next;
        });
        photosRef.current = nextList;
        return nextList;
      });

      if (shouldLiveRefreshBackdrop && existing && patch.backdropColor) {
        const updatedPhoto: PhotoItem = { ...existing, ...patch };
        loadImage(updatedPhoto.originalUrl)
          .then((img) => {
            const refreshedUrl = generateLocalExpansion(updatedPhoto, img, 'local-backdrop');
            setPhotos((prev) =>
              prev.map((item) =>
                item.id === id && item.expandedMethod === 'local-backdrop'
                  ? { ...item, expandedUrl: refreshedUrl }
                  : item,
              ),
            );
          })
          .catch(() => {
            // Keep existing preview if image load fails
          });
      }
    },
    [],
  );

  const handleUndoExpansion = useCallback((id: string) => {
    setPhotos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next: PhotoItem = {
          ...item,
          expandedUrl: null,
          expandedMethod: null,
          showOriginalCompare: false,
          errorMessage: null,
          errorCode: null,
        };
        next.status = computeStatus(next);
        return next;
      }),
    );
  }, []);

  const handleRemovePhoto = useCallback((id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target && target.originalUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.originalUrl);
      }
      return prev.filter((p) => p.id !== id);
    });
  }, []);

  const handleClearAll = useCallback(() => {
    for (const p of photosRef.current) {
      if (p.originalUrl.startsWith('blob:')) {
        URL.revokeObjectURL(p.originalUrl);
      }
    }
    setPhotos([]);
    setSelectedId(null);
    setBatchNotice(null);
  }, []);

  const handleApplyStyleToAll = useCallback((sourcePhoto: PhotoItem) => {
    setPhotos((prev) =>
      prev.map((item) => {
        if (item.id === sourcePhoto.id) return item;
        const fitModeChanged = item.fitMode !== sourcePhoto.fitMode;
        const next: PhotoItem = {
          ...item,
          borderWidth: sourcePhoto.borderWidth,
          borderColor: sourcePhoto.borderColor,
          fitMode: sourcePhoto.fitMode,
          ...(fitModeChanged
            ? {
                zoom: 1,
                offsetX: 0,
                offsetY: 0,
                expandedUrl: null,
                expandedMethod: null,
                showOriginalCompare: false,
              }
            : {}),
        };
        next.status = computeStatus(next);
        return next;
      }),
    );
    setBatchNotice({
      type: 'success',
      text: 'Borda circular e modo de encaixe aplicados em todas as fotos do lote.',
    });
  }, []);

  // Analyze subject framing via Gemini (gemini-4-hydrogen)
  const handleAnalyzeFraming = useCallback(async (id: string) => {
    const target = photosRef.current.find((p) => p.id === id);
    if (!target) return;

    setPhotos((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, analyzingFraming: true, errorMessage: null, errorCode: null } : p,
      ),
    );

    try {
      const img = await loadImage(target.originalUrl);
      const thumbBase64 = createAnalysisThumbnailBase64(img, 640);

      const response = await fetch('/api/analyze-framing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: thumbBase64,
          mimeType: 'image/jpeg',
          width: target.width,
          height: target.height,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Erro ao analisar enquadramento com IA.');
      }

      setPhotos((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          const nextFitMode = data.needsExpansion ? 'expand' : 'cover';
          const next: PhotoItem = {
            ...p,
            analyzingFraming: false,
            fitMode: nextFitMode,
            offsetX: Number(data.focalX) || 0,
            offsetY: Number(data.focalY) || 0,
            zoom: 1,
            backdropColor: data.backdropHex || p.backdropColor,
            aiDiagnosis: data.reasonPt || null,
            expandedUrl: null,
            expandedMethod: null,
            showOriginalCompare: false,
            errorMessage: null,
            errorCode: null,
          };
          next.status = computeStatus(next);
          return next;
        }),
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível analisar o enquadramento.';
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, analyzingFraming: false, errorMessage: msg, errorCode: 'ANALYZE_ERROR' }
            : p,
        ),
      );
    }
  }, []);

  // Expand a single photo via Gemini outpainting OR Local Contextual Extension
  const expandPhoto = useCallback(
    async (
      id: string,
      engineOverride?: ExpansionEngine,
    ): Promise<{ ok: boolean; errorCode?: string; message?: string }> => {
      const target = photosRef.current.find((p) => p.id === id);
      if (!target) return { ok: false };

      const engine = engineOverride ?? exportSettings.defaultEngine;

      const isLocalEngine = engine === 'local-blur' || engine === 'local-backdrop';

      if (!isLocalEngine) {
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === id
              ? { ...p, status: 'processing', errorMessage: null, errorCode: null }
              : p,
          ),
        );
      }

      try {
        const img = await loadImage(target.originalUrl);
        const fit = evaluateCircleFit(
          img.naturalWidth,
          img.naturalHeight,
          target.fitMode,
          target.zoom,
          target.offsetX,
          target.offsetY,
        );

        if (!fit.hasGaps) {
          setPhotos((prev) =>
            prev.map((p) => (p.id === id ? { ...p, status: 'ready' } : p)),
          );
          return { ok: true };
        }

        if (isLocalEngine) {
          const expandedUrl = generateLocalExpansion(target, img, engine);
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === id
                ? {
                    ...p,
                    expandedUrl,
                    expandedMethod: engine,
                    showOriginalCompare: false,
                    status: 'expanded-local',
                    errorMessage: null,
                    errorCode: null,
                  }
                : p,
            ),
          );
          return { ok: true };
        }

        // Gemini Generative Outpainting (/api/expand)
        const payload = prepareOutpaintPayload(target, img);
        const response = await fetch('/api/expand', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: payload.base64,
            mimeType: payload.mimeType,
            promptHint: target.promptHint,
          }),
        });

        const data = await response.json();
        if (!response.ok) {
          const errorCode = data.errorCode || 'UPSTREAM_ERROR';
          const message =
            data.message || 'Erro ao expandir a imagem usando IA generativa.';
          setPhotos((prev) =>
            prev.map((p) =>
              p.id === id
                ? { ...p, status: 'error', errorMessage: message, errorCode }
                : p,
            ),
          );
          return { ok: false, errorCode, message };
        }

        const compositedUrl = await compositeOriginalOntoExpanded(
          data.expandedDataUrl,
          img,
          payload.rect,
          fit.gapSides,
          payload.size,
        );

        setPhotos((prev) =>
          prev.map((p) =>
            p.id === id
              ? {
                  ...p,
                  expandedUrl: compositedUrl,
                  expandedMethod: 'gemini',
                  showOriginalCompare: false,
                  status: 'expanded-ai',
                  errorMessage: null,
                  errorCode: null,
                }
              : p,
          ),
        );
        return { ok: true };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Falha inesperada ao expandir imagem.';
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === id
              ? { ...p, status: 'error', errorMessage: message, errorCode: 'NETWORK_ERROR' }
              : p,
          ),
        );
        return { ok: false, errorCode: 'NETWORK_ERROR', message };
      }
    },
    [exportSettings.defaultEngine],
  );

  // Batch expand all pending photos that don't fit inside the circle yet
  const handleExpandAllPending = useCallback(
    async (engineOverride?: ExpansionEngine) => {
      const engine = engineOverride ?? exportSettings.defaultEngine;
      const pendingList = photosRef.current.filter((p) => {
        const fit = evaluateCircleFit(
          p.width,
          p.height,
          p.fitMode,
          p.zoom,
          p.offsetX,
          p.offsetY,
        );
        return fit.hasGaps && !p.expandedUrl;
      });

      if (pendingList.length === 0) return;

      setBatchNotice(null);
      setBatchProgress({
        active: true,
        current: 0,
        total: pendingList.length,
        label: engine === 'gemini' ? 'Expandindo com IA' : 'Expandindo localmente',
      });

      let succeeded = 0;
      for (let i = 0; i < pendingList.length; i++) {
        const photo = pendingList[i];
        setBatchProgress({
          active: true,
          current: i + 1,
          total: pendingList.length,
          label:
            engine === 'gemini'
              ? `Expandindo com IA (${i + 1}/${pendingList.length})`
              : `Expandindo localmente (${i + 1}/${pendingList.length})`,
        });

        const res = await expandPhoto(photo.id, engine);
        if (res.ok) {
          succeeded++;
        } else if (
          res.errorCode === 'PAID_KEY_REQUIRED' ||
          res.errorCode === 'KEY_REQUIRED' ||
          res.errorCode === 'KEY_INVALID'
        ) {
          setBatchProgress(null);
          setBatchNotice({
            type: 'error',
            text:
              res.message ||
              'A expansão generativa com IA requer uma chave paga em Settings > Secrets.',
            offerLocalFallback: true,
          });
          return;
        }
      }

      setBatchProgress(null);
      if (succeeded > 0) {
        setBatchNotice({
          type: 'success',
          text: `${succeeded} ${
            succeeded === 1 ? 'foto expandida' : 'fotos expandidas'
          } e ajustadas ao círculo.`,
        });
      }
    },
    [expandPhoto, exportSettings.defaultEngine],
  );

  const handleDownloadSingle = useCallback(
    async (photo: PhotoItem) => {
      try {
        const blob = await exportCircularBlob(
          photo,
          exportSettings.resolution,
          exportSettings.format,
        );
        const filename = buildOutputFilename(photo.name, exportSettings.format);
        triggerBlobDownload(blob, filename);
      } catch {
        setBatchNotice({
          type: 'error',
          text: `Não foi possível exportar ${photo.name}.`,
        });
      }
    },
    [exportSettings.format, exportSettings.resolution],
  );

  const handleExportAllZip = useCallback(async () => {
    if (photosRef.current.length === 0 || exportingZip) return;
    setExportingZip(true);
    setBatchNotice(null);

    try {
      const zip = new JSZip();
      const usedNames = new Map<string, number>();

      for (let i = 0; i < photosRef.current.length; i++) {
        const photo = photosRef.current[i];
        setBatchProgress({
          active: true,
          current: i + 1,
          total: photosRef.current.length,
          label: `Empacotando ZIP (${i + 1}/${photosRef.current.length})`,
        });

        const blob = await exportCircularBlob(
          photo,
          exportSettings.resolution,
          exportSettings.format,
        );
        let filename = buildOutputFilename(photo.name, exportSettings.format);
        const count = usedNames.get(filename) ?? 0;
        usedNames.set(filename, count + 1);
        if (count > 0) {
          const ext = `.${exportSettings.format}`;
          filename = `${filename.slice(0, -ext.length)}-${count + 1}${ext}`;
        }
        zip.file(filename, blob);
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(zipBlob, 'circulo-studio-fotos.zip');
      setBatchNotice({
        type: 'success',
        text: `Lote com ${photosRef.current.length} ${
          photosRef.current.length === 1 ? 'foto circular' : 'fotos circulares'
        } exportado em ZIP.`,
      });
    } catch {
      setBatchNotice({
        type: 'error',
        text: 'Erro ao gerar o arquivo ZIP do lote. Tente novamente.',
      });
    } finally {
      setExportingZip(false);
      setBatchProgress(null);
    }
  }, [exportSettings.format, exportSettings.resolution, exportingZip]);

  // Global drag-and-drop listeners
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDraggingFiles) setIsDraggingFiles(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDraggingFiles(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#111827] relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden Multi-File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Global Drag Overlay */}
      {isDraggingFiles && (
        <div className="fixed inset-0 z-50 bg-[#1D4ED8]/10 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none">
          <div className="bg-white border-2 border-dashed border-[#1D4ED8] rounded-2xl px-10 py-8 text-center shadow-lg">
            <Upload className="w-8 h-8 text-[#1D4ED8] mx-auto mb-3" />
            <p className="text-base font-semibold text-[#111827]">
              Solte suas fotos para adicionar ao lote
            </p>
            <p className="text-sm text-[#64748B] mt-1">
              JPG, PNG ou WebP — múltiplas fotos suportadas
            </p>
          </div>
        </div>
      )}

      {/* Top Bar Contract: 3 exact zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#E4E7EC]">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setFilterView('all');
            }}
            className="font-display text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            Círculo Studio
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Filtros do lote"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setFilterView('all')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterView === 'all'
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Todas{stats.total > 0 ? ` (${stats.total})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setFilterView('needs-expansion')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterView === 'needs-expansion'
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Precisam expandir{stats.pending > 0 ? ` (${stats.pending})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setFilterView('ready')}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterView === 'ready'
                  ? 'border-[#1D4ED8] text-[#111827]'
                  : 'border-transparent text-[#64748B] hover:text-[#111827]'
              }`}
            >
              Prontas{stats.ready > 0 ? ` (${stats.ready})` : ''}
            </button>
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            {photos.length > 0 ? (
              <button
                type="button"
                onClick={handleExportAllZip}
                disabled={exportingZip || Boolean(batchProgress?.active)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {exportingZip ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FolderArchive className="w-4 h-4" />
                )}
                Exportar lote (.ZIP)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Adicionar fotos
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 max-w-[1400px] w-full mx-auto px-5 sm:px-8 py-6 sm:py-8">
        {photos.length === 0 ? (
          /* Empty State: Full-width balanced 2-column architectural onboarding */
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch min-h-[calc(100vh-140px)]">
            <div className="lg:col-span-7 flex flex-col justify-center py-4">
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-[#111827] leading-[1.12] max-w-xl">
                Transforme várias fotos em círculos perfeitos de uma só vez.
              </h1>
              <p className="text-base text-[#475569] mt-4 max-w-xl leading-relaxed">
                Envie dezenas de imagens em lote. Quando uma foto for larga ou vertical e não encaixar no círculo sem cortar o assunto, o estúdio identifica as lacunas e expande as bordas com IA ou preenchimento contextual.
              </p>

              {/* Dropzone Box */}
              <div
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="mt-8 bg-white border-2 border-dashed border-[#CBD2DC] hover:border-[#1D4ED8] rounded-2xl p-8 sm:p-10 text-center transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <div className="w-12 h-12 rounded-xl bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center mx-auto mb-4 group-hover:scale-105 transition-transform">
                  <ImagePlus className="w-6 h-6" />
                </div>
                <p className="text-base font-semibold text-[#111827]">
                  Arraste várias fotos aqui ou clique para escolher
                </p>
                <p className="text-sm text-[#64748B] mt-1">
                  JPG, PNG ou WebP · Exportação em lote com fundo transparente (.PNG / .ZIP)
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <span className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] group-hover:bg-[#1E40AF] rounded-lg transition-colors">
                    <Upload className="w-4 h-4" />
                    Selecionar fotos
                  </span>
                  <button
                    type="button"
                    disabled={loadingSamples}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLoadSamples();
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#111827] bg-[#F6F7F9] hover:bg-[#ECEFF4] border border-[#D8DEE8] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {loadingSamples ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4 text-[#1D4ED8]" />
                    )}
                    Carregar 4 fotos de exemplo
                  </button>
                </div>
              </div>

              {/* Concise 3-step explanation (clean editorial list, no card clutter) */}
              <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-[#E4E7EC]">
                <div>
                  <p className="text-sm font-semibold text-[#111827]">01. Recorte em lote</p>
                  <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                    Aplique máscara circular transparente, zoom e borda simultaneamente em toda a fila.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#111827]">02. Detecção de encaixe</p>
                  <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                    Fotos 16:9 ou verticais são sinalizadas automaticamente quando sobram espaços vazios.
                  </p>
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#111827]">03. Expansão e ZIP</p>
                  <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                    Expanda as áreas vazias com IA Gemini ou extensão local e baixe tudo em um único .ZIP.
                  </p>
                </div>
              </div>
            </div>

            {/* Right Column: Visual Demo of Sample Photos */}
            <div className="lg:col-span-5 bg-white border border-[#E4E7EC] rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#F1F3F6]">
                  <h2 className="text-sm font-semibold text-[#111827]">
                    Teste com o lote de exemplo
                  </h2>
                  <button
                    type="button"
                    onClick={handleLoadSamples}
                    disabled={loadingSamples}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Abrir no editor
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-4 mt-5">
                  {SAMPLE_PHOTOS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={handleLoadSamples}
                      className="text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded-xl"
                    >
                      <div className="aspect-square rounded-xl checkerboard-canvas-sm border border-[#E4E7EC] p-3 flex items-center justify-center overflow-hidden">
                        <div className="w-full h-full rounded-full overflow-hidden bg-[#E5E7EB] ring-1 ring-black/5">
                          <img
                            src={sample.url}
                            alt={sample.label}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        </div>
                      </div>
                      <p className="text-xs font-medium text-[#111827] mt-2 truncate">
                        {sample.label}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-xs text-[#64748B] mt-6 pt-4 border-t border-[#F1F3F6] leading-relaxed">
                Inclui fotos 16:9, 3:4 e 1:1 para testar o enquadramento circular e a expansão de bordas imediatamente.
              </p>
            </div>
          </section>
        ) : (
          /* Populated Batch Studio Workspace */
          <div className="space-y-5">
            {/* Batch Summary & Action Toolbar */}
            <div className="bg-white border border-[#E4E7EC] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-semibold text-[#111827] font-mono tabular-nums">
                  {stats.total} {stats.total === 1 ? 'foto' : 'fotos'}
                </span>
                <span className="text-[#CBD2DC]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#B45309] font-medium font-mono tabular-nums">
                  {stats.pending}{' '}
                  {stats.pending === 1 ? 'precisa expandir' : 'precisam expandir'}
                </span>
                <span className="text-[#CBD2DC]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#15803D] font-medium font-mono tabular-nums">
                  {stats.ready} {stats.ready === 1 ? 'pronta' : 'prontas'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#111827] bg-[#F6F7F9] hover:bg-[#ECEFF4] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Adicionar fotos
                </button>

                {stats.pending > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(batchProgress?.active)}
                    onClick={() => handleExpandAllPending()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {batchProgress?.active ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {batchProgress.label}
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        Expandir pendentes ({stats.pending})
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleClearAll}
                  disabled={Boolean(batchProgress?.active)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpar
                </button>
              </div>
            </div>

            {/* Mobile Filter Strip (since top bar nav links hide on narrow mobile screens) */}
            <div className="flex md:hidden items-center gap-1 p-1 bg-[#EAECEF] rounded-lg">
              {(
                [
                  { id: 'all', label: `Todas (${stats.total})` },
                  { id: 'needs-expansion', label: `Expandir (${stats.pending})` },
                  { id: 'ready', label: `Prontas (${stats.ready})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterView(tab.id)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    filterView === tab.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#64748B]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Batch Feedback / Honest API Notice */}
            {batchNotice && (
              <div
                className={`rounded-xl px-4 py-3 border flex flex-wrap items-center justify-between gap-3 text-sm ${
                  batchNotice.type === 'error'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    : batchNotice.type === 'success'
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                      : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E40AF]'
                }`}
              >
                <div className="flex items-start gap-2.5 max-w-3xl">
                  {batchNotice.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                  ) : (
                    <Check className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" />
                  )}
                  <span className="text-xs sm:text-sm leading-relaxed">
                    {batchNotice.text}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {batchNotice.offerLocalFallback && stats.pending > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setExportSettings((prev) => ({
                          ...prev,
                          defaultEngine: 'local-blur',
                        }));
                        handleExpandAllPending('local-blur');
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-[#991B1B] bg-white hover:bg-[#FEE2E2] border border-[#FCA5A5] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Expandir pendentes localmente
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBatchNotice(null)}
                    className="text-xs font-medium underline opacity-80 hover:opacity-100 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            )}

            {/* Studio 2-Column Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Batch Gallery */}
              <div className="lg:col-span-8">
                {filteredPhotos.length === 0 ? (
                  <div className="bg-white border border-[#E4E7EC] rounded-xl p-12 text-center">
                    <p className="text-sm font-medium text-[#111827]">
                      Nenhuma foto neste filtro.
                    </p>
                    <button
                      type="button"
                      onClick={() => setFilterView('all')}
                      className="mt-3 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Ver todas as {stats.total} fotos
                    </button>
                  </div>
                ) : (
                  <BatchGrid
                    photos={filteredPhotos}
                    selectedId={selectedPhoto?.id ?? null}
                    onSelect={(id) => setSelectedId(id)}
                    onExpandSingle={(id) => {
                      expandPhoto(id);
                    }}
                    onDownloadSingle={handleDownloadSingle}
                    onRemove={handleRemovePhoto}
                  />
                )}
              </div>

              {/* Right: Precision Inspector */}
              <div className="lg:col-span-4 lg:sticky lg:top-22">
                <InspectorPanel
                  photo={selectedPhoto}
                  exportSettings={exportSettings}
                  onUpdatePhoto={handleUpdatePhoto}
                  onExpandSingle={(id, override) => {
                    expandPhoto(id, override);
                  }}
                  onAnalyzeFraming={handleAnalyzeFraming}
                  onUndoExpansion={handleUndoExpansion}
                  onDownloadSingle={handleDownloadSingle}
                  onApplyStyleToAll={handleApplyStyleToAll}
                  onUpdateExportSettings={(patch) =>
                    setExportSettings((prev) => ({ ...prev, ...patch }))
                  }
                  totalPhotos={photos.length}
                />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
