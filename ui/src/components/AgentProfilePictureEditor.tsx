import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AVATAR_CROP_MAX_ZOOM,
  AVATAR_CROP_MIN_ZOOM,
  baseScale,
  clampCropOffset,
  clampZoom,
  centeredCropOffset,
  exportCroppedAvatarBase64,
  type AvatarCropState,
} from "@/lib/agent-avatar-crop";
import { AGENT_AVATAR_SHAPES, type AgentAvatarShape } from "@paperclipai/shared";
import { agentAvatarShape, DEFAULT_AGENT_AVATAR_SHAPE } from "@/lib/agent-avatar-shape";

const VIEWPORT_SIZE = 320;

interface AgentProfilePictureEditorProps {
  open: boolean;
  imageSrc: string;
  title?: string;
  initialShape?: AgentAvatarShape;
  onCancel: () => void;
  onSave: (imageBase64: string, avatarShape: AgentAvatarShape) => void;
}

export function AgentProfilePictureEditor({ open, imageSrc, title = "Crop profile picture", initialShape = DEFAULT_AGENT_AVATAR_SHAPE, onCancel, onSave }: AgentProfilePictureEditorProps) {
  const imageRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; offsetX: number; offsetY: number } | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [crop, setCrop] = useState<AvatarCropState>({ zoom: 1, offsetX: 0, offsetY: 0 });
  const [avatarShape, setAvatarShape] = useState<AgentAvatarShape>(initialShape);
  const lastImageSrcRef = useRef<string | undefined>(undefined);

  // Reset only for a new picture. A changed initialShape prop alone must not
  // unload a picture that is already loaded and cropped.
  useEffect(() => {
    if (!open) return;
    if (lastImageSrcRef.current === imageSrc) return;
    lastImageSrcRef.current = imageSrc;
    setNaturalSize(null);
    setCrop({ zoom: 1, offsetX: 0, offsetY: 0 });
    setAvatarShape(initialShape);
  }, [open, imageSrc, initialShape]);

  const applyZoom = useCallback((nextZoom: number) => {
    if (!naturalSize) return;
    setCrop((current) => {
      const zoom = clampZoom(nextZoom);
      // Keep the point under the viewport center fixed while zooming.
      const center = VIEWPORT_SIZE / 2;
      const ratio = zoom / current.zoom;
      const next = {
        zoom,
        offsetX: center + (current.offsetX + naturalSize.width * baseScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE) * current.zoom / 2 - center) * ratio
          - naturalSize.width * baseScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE) * zoom / 2,
        offsetY: center + (current.offsetY + naturalSize.height * baseScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE) * current.zoom / 2 - center) * ratio
          - naturalSize.height * baseScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE) * zoom / 2,
      };
      return { zoom, ...clampCropOffset(next, naturalSize.width, naturalSize.height, VIEWPORT_SIZE) };
    });
  }, [naturalSize]);

  const panBy = useCallback((dx: number, dy: number) => {
    if (!naturalSize) return;
    setCrop((current) => ({ ...current, ...clampCropOffset(
      { ...current, offsetX: current.offsetX + dx, offsetY: current.offsetY + dy },
      naturalSize.width, naturalSize.height, VIEWPORT_SIZE,
    ) }));
  }, [naturalSize]);

  const handleImageLoad = () => {
    const img = imageRef.current;
    if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
    const size = { width: img.naturalWidth, height: img.naturalHeight };
    // A refired load for the same image must not reset the user's crop.
    if (naturalSize && naturalSize.width === size.width && naturalSize.height === size.height) return;
    setNaturalSize(size);
    setCrop({ zoom: 1, ...centeredCropOffset(size.width, size.height, VIEWPORT_SIZE, 1) });
  };

  const handleSave = () => {
    const img = imageRef.current;
    if (!img || !naturalSize) return;
    onSave(exportCroppedAvatarBase64(img, crop, VIEWPORT_SIZE), avatarShape);
  };

  // One always-visible image: swapping between a hidden and a visible node
  // made the browser reload and briefly drop the picture. While loading,
  // fill the viewport so the frame is already there when the image lands.
  const displayed = naturalSize
    ? {
        width: naturalSize.width * baseScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE) * crop.zoom,
        height: naturalSize.height * baseScale(naturalSize.width, naturalSize.height, VIEWPORT_SIZE) * crop.zoom,
      }
    : { width: VIEWPORT_SIZE, height: VIEWPORT_SIZE };

  const shape = agentAvatarShape(avatarShape);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Drag to focus the face, scroll or use the slider to zoom. The square cutout is what gets saved.
          </p>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4">
          <div
            role="application"
            aria-label="Profile picture crop area. Drag to pan, use arrow keys to nudge."
            tabIndex={0}
            className={`relative size-80 shrink-0 cursor-grab touch-none overflow-hidden bg-muted active:cursor-grabbing ${shape.className}`}
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE, ...shape.style }}
            onPointerDown={(event) => {
              dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, offsetX: crop.offsetX, offsetY: crop.offsetY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const drag = dragRef.current;
              if (!drag || drag.pointerId !== event.pointerId || !naturalSize) return;
              setCrop((current) => ({ ...current, ...clampCropOffset(
                { ...current, offsetX: drag.offsetX + (event.clientX - drag.startX), offsetY: drag.offsetY + (event.clientY - drag.startY) },
                naturalSize.width, naturalSize.height, VIEWPORT_SIZE,
              ) }));
            }}
            onPointerUp={(event) => { if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null; }}
            onPointerCancel={() => { dragRef.current = null; }}
            onWheel={(event) => { event.preventDefault(); applyZoom(crop.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1)); }}
            onKeyDown={(event) => {
              const step = 8;
              if (event.key === "ArrowLeft") { event.preventDefault(); panBy(-step, 0); }
              if (event.key === "ArrowRight") { event.preventDefault(); panBy(step, 0); }
              if (event.key === "ArrowUp") { event.preventDefault(); panBy(0, -step); }
              if (event.key === "ArrowDown") { event.preventDefault(); panBy(0, step); }
            }}
          >
            <img
              ref={imageRef}
              src={imageSrc}
              alt=""
              draggable={false}
              onLoad={handleImageLoad}
              className="pointer-events-none absolute left-0 top-0 max-w-none select-none"
              style={{ width: displayed.width, height: displayed.height, transform: `translate(${crop.offsetX}px, ${crop.offsetY}px)` }}
            />
          </div>
          <div className="flex w-full flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground" id="avatar-shape-label">Form</span>
            <div role="radiogroup" aria-labelledby="avatar-shape-label" className="flex flex-wrap gap-1.5">
              {AGENT_AVATAR_SHAPES.map((candidate) => {
                const preview = agentAvatarShape(candidate);
                const active = candidate === avatarShape;
                return (
                  <button key={candidate} type="button" role="radio" aria-checked={active} aria-label={`Shape: ${candidate}`}
                    onClick={() => setAvatarShape(candidate)}
                    className={active ? "flex flex-col items-center rounded-md border-2 border-foreground p-1" : "flex flex-col items-center rounded-md border border-border p-1 hover:bg-accent/50"}>
                    <span {...(preview.style ? { style: preview.style } : {})} className={`block size-5 bg-muted-foreground/60 ${preview.className}`} />
                    <span className="mt-0.5 block text-center text-[11px] capitalize leading-4">{candidate}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex w-full items-center gap-3">
            <span className="text-xs text-muted-foreground">Zoom</span>
            <input
              type="range"
              aria-label="Zoom"
              min={AVATAR_CROP_MIN_ZOOM}
              max={AVATAR_CROP_MAX_ZOOM}
              step={0.01}
              value={crop.zoom}
              onChange={(event) => applyZoom(Number(event.target.value))}
              className="min-w-0 flex-1"
            />
            <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{crop.zoom.toFixed(1)}×</span>
            <Button type="button" variant="ghost" size="sm" disabled={!naturalSize}
              onClick={() => { if (naturalSize) setCrop({ zoom: 1, ...centeredCropOffset(naturalSize.width, naturalSize.height, VIEWPORT_SIZE, 1) }); }}>
              <RotateCcw className="size-4" /> Reset
            </Button>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          <Button type="button" disabled={!naturalSize} onClick={handleSave}>Save cropped picture</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}