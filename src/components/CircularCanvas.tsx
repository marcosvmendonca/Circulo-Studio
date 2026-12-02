import React, { useEffect, useRef, useState } from 'react';
import { PhotoItem } from '../types';
import { loadImage, renderCircularToContext } from '../lib/imageProcessor';

interface CircularCanvasProps {
  photo: PhotoItem;
  size: number;
  showGapGuides?: boolean;
  interactivePan?: boolean;
  onPanChange?: (offsetX: number, offsetY: number) => void;
  className?: string;
}

export const CircularCanvas: React.FC<CircularCanvasProps> = ({
  photo,
  size,
  showGapGuides = false,
  interactivePan = false,
  onPanChange,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      try {
        const originalImg = await loadImage(photo.originalUrl);
        const expandedImg = photo.expandedUrl ? await loadImage(photo.expandedUrl) : null;
        if (cancelled) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pixelSize = Math.round(size * dpr);
        if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
          canvas.width = pixelSize;
          canvas.height = pixelSize;
        }

        renderCircularToContext(ctx, pixelSize, photo, originalImg, expandedImg, {
          showGapGuides,
        });
      } catch {
        // Ignore transient image decode error if photo was removed
      }
    }

    draw();
    return () => {
      cancelled = true;
    };
  }, [
    photo.originalUrl,
    photo.expandedUrl,
    photo.fitMode,
    photo.zoom,
    photo.offsetX,
    photo.offsetY,
    photo.borderWidth,
    photo.borderColor,
    photo.backdropColor,
    photo.showOriginalCompare,
    size,
    showGapGuides,
  ]);

  const canDrag = interactivePan && (!photo.expandedUrl || photo.showOriginalCompare);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDrag || !onPanChange) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startOffsetX: photo.offsetX,
      startOffsetY: photo.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging || !dragStartRef.current || !onPanChange) return;
    const dx = (e.clientX - dragStartRef.current.clientX) / size;
    const dy = (e.clientY - dragStartRef.current.clientY) / size;
    const clampedX = Math.max(-0.45, Math.min(0.45, dragStartRef.current.startOffsetX + dx));
    const clampedY = Math.max(-0.45, Math.min(0.45, dragStartRef.current.startOffsetY + dy));
    onPanChange(clampedX, clampedY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    dragStartRef.current = null;
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`block rounded-full select-none ${
        canDrag ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : ''
      } ${className}`}
      aria-label={`Prévia circular de ${photo.name}`}
    />
  );
};
