import { mkdtemp, rm, writeFile, mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MAX_AGENT_PROFILE_PICTURE_SOURCE_BYTES,
  listAgentProfilePictures,
  readAgentProfilePicture,
  resolveAgentProfilePictureDirFromSetting,
} from "../services/agent-profile-picture-library.js";

describe("resolveAgentProfilePictureDirFromSetting", () => {
  it("prefers the instance setting over the env var", () => {
    expect(resolveAgentProfilePictureDirFromSetting("  /data/pfps  ", { PAPERCLIP_AGENT_PFP_DIR: "/env/pfps" })).toBe("/data/pfps");
  });
  it("falls back to the env var when the setting is empty or null", () => {
    expect(resolveAgentProfilePictureDirFromSetting(null, { PAPERCLIP_AGENT_PFP_DIR: "/env/pfps" })).toBe("/env/pfps");
    expect(resolveAgentProfilePictureDirFromSetting("   ", { PAPERCLIP_AGENT_PFP_DIR: " /env/pfps " })).toBe("/env/pfps");
  });
  it("returns null when neither is set", () => {
    expect(resolveAgentProfilePictureDirFromSetting(undefined, {})).toBeNull();
    expect(resolveAgentProfilePictureDirFromSetting(null, { PAPERCLIP_AGENT_PFP_DIR: "" })).toBeNull();
  });
});

describe("agent profile picture library", () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "pfp-library-")); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it("reports unconfigured when no directory is set", async () => {
    await expect(listAgentProfilePictures(null)).resolves.toEqual({ configured: false, dirExists: false, files: [] });
  });

  it("reports a missing directory without throwing", async () => {
    await expect(listAgentProfilePictures(join(dir, "nope"))).resolves.toEqual({ configured: true, dirExists: false, files: [] });
  });

  it("lists only image files, non-recursively, sorted, skipping hidden and non-images", async () => {
    await writeFile(join(dir, "b.PNG"), "png");
    await writeFile(join(dir, "a.jpg"), "jpg");
    await writeFile(join(dir, "c.webp"), "webp");
    await writeFile(join(dir, "notes.txt"), "no");
    await writeFile(join(dir, ".hidden.png"), "no");
    await mkdir(join(dir, "sub"));
    await writeFile(join(dir, "sub", "nested.png"), "no");
    const result = await listAgentProfilePictures(dir);
    expect(result.configured).toBe(true);
    expect(result.dirExists).toBe(true);
    expect(result.files.map((f) => f.name)).toEqual(["a.jpg", "b.PNG", "c.webp"]);
    expect(result.files[0]).toMatchObject({ name: "a.jpg", sizeBytes: 3 });
  });

  it("caps the listing at 200 files", async () => {
    for (let i = 0; i < 205; i++) await writeFile(join(dir, `p${String(i).padStart(3, "0")}.png`), "x");
    const result = await listAgentProfilePictures(dir);
    expect(result.files).toHaveLength(200);
  });

  it("reads a file inside the directory with its content type", async () => {
    await writeFile(join(dir, "face.jpeg"), "jpeg-bytes");
    const { body, contentType } = await readAgentProfilePicture(dir, "face.jpeg");
    expect(body.toString()).toBe("jpeg-bytes");
    expect(contentType).toBe("image/jpeg");
  });

  it.each(["../secret.png", "sub/face.png", "/etc/passwd", "a\\b.png", "", "..", "face.png/extra"])("rejects traversal name %j", async (name) => {
    await expect(readAgentProfilePicture(dir, name)).rejects.toThrow();
  });

  it("rejects non-image extensions and missing files", async () => {
    await writeFile(join(dir, "doc.txt"), "no");
    await expect(readAgentProfilePicture(dir, "doc.txt")).rejects.toThrow();
    await expect(readAgentProfilePicture(dir, "missing.png")).rejects.toThrow();
  });

  it("rejects a symlink escaping the directory", async () => {
    const outside = await mkdtemp(join(tmpdir(), "pfp-outside-"));
    try {
      await writeFile(join(outside, "secret.png"), "secret");
      await symlink(join(outside, "secret.png"), join(dir, "link.png"));
      await expect(readAgentProfilePicture(dir, "link.png")).rejects.toThrow();
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("rejects files larger than the source cap", async () => {
    const big = Buffer.alloc(MAX_AGENT_PROFILE_PICTURE_SOURCE_BYTES + 1, 1);
    await writeFile(join(dir, "huge.png"), big);
    await expect(readAgentProfilePicture(dir, "huge.png")).rejects.toThrow();
  });
});