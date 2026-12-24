/** Square (1:1) avatar crop math + export. The server accepts at most 512 KiB
 * of base64-encoded image bytes; exports here are 512×512 and fall back from
 * PNG to JPEG until the payload fits. */

export const AVATAR_CROP_MIN_ZOOM = 1;
export const AVATAR_CROP_MAX_ZOOM = 4;
export const AVATAR_EXPORT_SIZE = 512;
export const AVATAR_EXPORT_MAX_BYTES = 512 * 1024;

export interface AvatarCropState {
  zoom: number;
  /** Pan offsets in viewport pixels; the image is drawn at (offsetX, offsetY). */
  offsetX: number;
  offsetY: number;
}

export interface AvatarSourceRect {
  x: number;
  y: number;
  size: number;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return AVATAR_CROP_MIN_ZOOM;
  return Math.min(AVATAR_CROP_MAX_ZOOM, Math.max(AVATAR_CROP_MIN_ZOOM, zoom));
}

/** Scale at zoom 1: the shorter image side exactly covers the square viewport. */
export function baseScale(naturalWidth: number, naturalHeight: number, viewportSize: number): number {
  return viewportSize / Math.min(naturalWidth, naturalHeight);
}

function displayedSize(naturalWidth: number, naturalHeight: number, viewportSize: number, zoom: number) {
  const scale = baseScale(naturalWidth, naturalHeight, viewportSize) * clampZoom(zoom);
  return { width: naturalWidth * scale, height: naturalHeight * scale, scale };
}

export function centeredCropOffset(naturalWidth: number, naturalHeight: number, viewportSize: number, zoom: number) {
  const { width, height } = displayedSize(naturalWidth, naturalHeight, viewportSize, zoom);
  return { offsetX: (viewportSize - width) / 2, offsetY: (viewportSize - height) / 2 };
}

/** Clamp pan so the scaled image always covers the square viewport. */
export function clampCropOffset(
  crop: AvatarCropState,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
): { offsetX: number; offsetY: number } {
  const { width, height } = displayedSize(naturalWidth, naturalHeight, viewportSize, crop.zoom);
  return {
    offsetX: Math.min(0, Math.max(viewportSize - width, crop.offsetX)),
    offsetY: Math.min(0, Math.max(viewportSize - height, crop.offsetY)),
  };
}

/** Square source rectangle in natural-image pixels for the current crop. */
export function sourceRectForCrop(
  crop: AvatarCropState,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
): AvatarSourceRect {
  const clamped = clampCropOffset(crop, naturalWidth, naturalHeight, viewportSize);
  const { scale } = displayedSize(naturalWidth, naturalHeight, viewportSize, crop.zoom);
  const size = viewportSize / scale;
  return { x: Math.max(0, -clamped.offsetX / scale), y: Math.max(0, -clamped.offsetY / scale), size };
}

export function base64ByteLength(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor(base64.length * 3 / 4) - padding;
}

function canvasToBase64(canvas: HTMLCanvasElement, type: string, quality?: number): string {
  const dataUrl = canvas.toDataURL(type, quality);
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

/** Render the crop to a 512×512 canvas and return raw base64 (no data: prefix). */
export function exportCroppedAvatarBase64(
  image: HTMLImageElement,
  crop: AvatarCropState,
  viewportSize: number,
): string {
  const rect = sourceRectForCrop(crop, image.naturalWidth, image.naturalHeight, viewportSize);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_EXPORT_SIZE;
  canvas.height = AVATAR_EXPORT_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.drawImage(image, rect.x, rect.y, rect.size, rect.size, 0, 0, AVATAR_EXPORT_SIZE, AVATAR_EXPORT_SIZE);
  const png = canvasToBase64(canvas, "image/png");
  if (base64ByteLength(png) <= AVATAR_EXPORT_MAX_BYTES) return png;
  for (const quality of [0.9, 0.75, 0.55, 0.35]) {
    const jpeg = canvasToBase64(canvas, "image/jpeg", quality);
    if (base64ByteLength(jpeg) <= AVATAR_EXPORT_MAX_BYTES) return jpeg;
  }
  return canvasToBase64(canvas, "image/jpeg", 0.25);
}