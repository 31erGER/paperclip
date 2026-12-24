import { describe, expect, it } from "vitest";
import {
  defaultLocalConnectionName,
  findLocalInferencePreset,
  formatLocalEndpointHostPort,
  inferLocalInferencePresetFromUrl,
  isLocalInferencePresetId,
  LOCAL_INFERENCE_PRESETS,
  normalizeLocalEndpointInput,
  readLocalUrlPort,
  updateLocalUrlPort,
} from "./local-inference-presets.js";

describe("local-inference-presets", () => {
  it("defines LM Studio and InfVR (127.0.0.1:8788) as first-class loopback chat presets", () => {
    const lmStudio = findLocalInferencePreset("lmstudio");
    const infvr = findLocalInferencePreset("infvr");

    expect(lmStudio).toMatchObject({
      id: "lmstudio",
      name: "LM Studio",
      defaultBaseUrl: "http://localhost:1234/v1",
      defaultPort: 1234,
      defaultProtocol: "chat",
      defaultAuth: "none",
    });
    expect(infvr).toMatchObject({
      id: "infvr",
      name: "InfVR",
      defaultBaseUrl: "http://127.0.0.1:8788/v1",
      defaultPort: 8788,
      defaultProtocol: "chat",
      defaultAuth: "none",
    });
    expect(LOCAL_INFERENCE_PRESETS.map((p) => p.id)).toEqual([
      "lmstudio",
      "infvr",
      "llamacpp",
      "ollama",
      "custom",
    ]);
  });

  it("validates preset IDs", () => {
    expect(isLocalInferencePresetId("infvr")).toBe(true);
    expect(isLocalInferencePresetId("lmstudio")).toBe(true);
    expect(isLocalInferencePresetId("unknown")).toBe(false);
    expect(isLocalInferencePresetId(null)).toBe(false);
  });

  it("infers presets from loopback URLs by port", () => {
    expect(inferLocalInferencePresetFromUrl("http://localhost:1234/v1").id).toBe("lmstudio");
    expect(inferLocalInferencePresetFromUrl("http://127.0.0.1:8788/v1").id).toBe("infvr");
    expect(inferLocalInferencePresetFromUrl("http://localhost:8080/v1").id).toBe("llamacpp");
    expect(inferLocalInferencePresetFromUrl("http://127.0.0.1:11434/v1").id).toBe("ollama");
    expect(inferLocalInferencePresetFromUrl("http://127.0.0.1:9999/v1").id).toBe("custom");
    expect(inferLocalInferencePresetFromUrl("").id).toBe("custom");
  });

  it("produces clean distinct default connection names", () => {
    expect(defaultLocalConnectionName("lmstudio", "http://localhost:1234/v1")).toBe("LM Studio");
    expect(defaultLocalConnectionName("infvr", "http://127.0.0.1:8788/v1")).toBe("InfVR");
    expect(defaultLocalConnectionName("custom", "http://127.0.0.1:9000/v1")).toBe("Local (127.0.0.1:9000)");
    expect(defaultLocalConnectionName("custom", "")).toBe("Local endpoint");
  });

  it("normalizes loopback shorthand inputs without rewriting remote hosts", () => {
    expect(normalizeLocalEndpointInput("8788")).toBe("http://127.0.0.1:8788/v1");
    expect(normalizeLocalEndpointInput("127.0.0.1:8788/v1/")).toBe("http://127.0.0.1:8788/v1");
    expect(normalizeLocalEndpointInput("localhost:1234/v1")).toBe("http://localhost:1234/v1");
    expect(normalizeLocalEndpointInput("http://localhost:1234/v1/")).toBe("http://localhost:1234/v1");
    expect(normalizeLocalEndpointInput("https://example.com/v1")).toBe("https://example.com/v1");
    expect(normalizeLocalEndpointInput("192.168.1.50:8788/v1")).toBe("192.168.1.50:8788/v1");
  });

  it("reads and updates ports while keeping host and path intact", () => {
    expect(readLocalUrlPort("http://127.0.0.1:8788/v1")).toBe("8788");
    expect(updateLocalUrlPort("http://127.0.0.1:8788/v1", "9090")).toBe("http://127.0.0.1:9090/v1");
    expect(updateLocalUrlPort("http://localhost:1234/v1", "8788")).toBe("http://localhost:8788/v1");
    expect(updateLocalUrlPort("http://127.0.0.1:8788/v1", "99999")).toBe("http://127.0.0.1:8788/v1");
    expect(formatLocalEndpointHostPort("http://127.0.0.1:8788/v1")).toBe("127.0.0.1:8788");
    expect(formatLocalEndpointHostPort("not a url")).toBeNull();
  });
});
