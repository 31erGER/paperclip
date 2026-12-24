import { describe, expect, it } from "vitest";
import { DEFAULT_AGENT_AVATAR_SHAPE, agentAvatarShape } from "./agent-avatar-shape";

describe("agentAvatarShape", () => {
  it("defaults undefined and null to square with no clipping", () => {
    expect(DEFAULT_AGENT_AVATAR_SHAPE).toBe("square");
    expect(agentAvatarShape(undefined)).toEqual({ className: "", style: undefined });
    expect(agentAvatarShape(null)).toEqual({ className: "", style: undefined });
    expect(agentAvatarShape("square")).toEqual({ className: "", style: undefined });
  });
  it("rounds circle and rounded shapes with overflow hidden", () => {
    expect(agentAvatarShape("circle")).toEqual({ className: "overflow-hidden rounded-full", style: undefined });
    // Percentage radius: a fixed px radius would look circular at small sizes.
    expect(agentAvatarShape("rounded")).toEqual({ className: "overflow-hidden", style: { borderRadius: "25%" } });
  });
  it("clips hexagon and diamond with polygons", () => {
    expect(agentAvatarShape("hexagon").style?.clipPath).toBe("polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)");
    expect(agentAvatarShape("diamond").style?.clipPath).toBe("polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)");
  });
});