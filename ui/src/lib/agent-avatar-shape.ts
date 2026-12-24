import type { CSSProperties } from "react";
import type { AgentAvatarShape } from "@paperclipai/shared";

export const DEFAULT_AGENT_AVATAR_SHAPE: AgentAvatarShape = "square";

/** Display form of an avatar: pure CSS on the wrapper, never baked into the image. */
export function agentAvatarShape(
  shape: AgentAvatarShape | null | undefined,
): { className: string; style: CSSProperties | undefined } {
  switch (shape ?? DEFAULT_AGENT_AVATAR_SHAPE) {
    case "circle":
      return { className: "overflow-hidden rounded-full", style: undefined };
    case "rounded":
      // Percentage radius scales with the avatar size: a fixed px radius
      // (e.g. rounded-2xl = 16px) exceeds half the width of small avatars
      // and collapses into a circle, duplicating the "circle" shape.
      return { className: "overflow-hidden", style: { borderRadius: "25%" } };
    case "hexagon":
      return { className: "", style: { clipPath: "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)" } };
    case "diamond":
      return { className: "", style: { clipPath: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)" } };
    case "square":
    default:
      return { className: "", style: undefined };
  }
}