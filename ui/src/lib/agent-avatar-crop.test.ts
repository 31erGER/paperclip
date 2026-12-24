import { describe, expect, it } from "vitest";
import {
  AVATAR_CROP_MAX_ZOOM,
  AVATAR_CROP_MIN_ZOOM,
  baseScale,
  clampCropOffset,
  clampZoom,
  centeredCropOffset,
  sourceRectForCrop,
} from "./agent-avatar-crop";

describe("clampZoom", () => {
  it("clamps below and above the allowed range", () => {
    expect(clampZoom(0.5)).toBe(AVATAR_CROP_MIN_ZOOM);
    expect(clampZoom(9)).toBe(AVATAR_CROP_MAX_ZOOM);
    expect(clampZoom(2)).toBe(2);
    expect(clampZoom(Number.NaN)).toBe(AVATAR_CROP_MIN_ZOOM);
  });
});

describe("baseScale", () => {
  it("covers the square viewport from the shorter side", () => {
    expect(baseScale(800, 600, 300)).toBe(0.5);
    expect(baseScale(600, 800, 300)).toBe(0.5);
    expect(baseScale(400, 400, 200)).toBe(0.5);
  });
});

describe("centeredCropOffset", () => {
  it("centers the image in the viewport at zoom 1", () => {
    expect(centeredCropOffset(800, 600, 300, 1)).toEqual({ offsetX: -50, offsetY: 0 });
    expect(centeredCropOffset(600, 800, 300, 1)).toEqual({ offsetX: 0, offsetY: -50 });
  });
});

describe("clampCropOffset", () => {
  it("keeps the image covering the viewport", () => {
    expect(clampCropOffset({ zoom: 1, offsetX: 100, offsetY: 100 }, 800, 600, 300)).toEqual({ offsetX: 0, offsetY: 0 });
    expect(clampCropOffset({ zoom: 1, offsetX: -999, offsetY: -999 }, 800, 600, 300)).toEqual({ offsetX: -100, offsetY: 0 });
    expect(clampCropOffset({ zoom: 2, offsetX: -999, offsetY: -999 }, 800, 600, 300)).toEqual({ offsetX: -500, offsetY: -300 });
  });
});

describe("sourceRectForCrop", () => {
  it("returns a square source rect inside the image", () => {
    const rect = sourceRectForCrop({ zoom: 1, offsetX: -50, offsetY: 0 }, 800, 600, 300);
    expect(rect).toEqual({ x: 100, y: 0, size: 600 });
    expect(rect.x + rect.size).toBeLessThanOrEqual(800);
    expect(rect.y + rect.size).toBeLessThanOrEqual(600);
  });
  it("zooms into the center and stays inside the image", () => {
    const crop = centeredCropOffset(800, 600, 300, 3);
    const rect = sourceRectForCrop({ zoom: 3, ...crop }, 800, 600, 300);
    expect(rect.size).toBe(200);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.size).toBeLessThanOrEqual(800);
    expect(rect.y + rect.size).toBeLessThanOrEqual(600);
  });
  it("clamps out-of-range offsets before computing the rect", () => {
    const rect = sourceRectForCrop({ zoom: 1, offsetX: 999, offsetY: 999 }, 800, 600, 300);
    expect(rect).toEqual({ x: 0, y: 0, size: 600 });
  });
});