import { Router } from "express";
import type { Db } from "@paperclipai/db";
import { setAgentAvatarSchema } from "@paperclipai/shared";
import { z } from "zod";
import type { StorageService } from "../storage/types.js";
import { forbidden } from "../errors.js";
import { assertCompanyAccess, getActorInfo } from "./authz.js";
import { accessService } from "../services/access.js";
import { setAgentProfileAvatar } from "../services/agent-profile-avatar.js";
import {
  listAgentProfilePictures,
  readAgentProfilePicture,
  resolveAgentProfilePictureDir,
} from "../services/agent-profile-picture-library.js";

export function agentProfileAvatarRoutes(db: Db, storage: StorageService) {
  const router = Router();
  router.put("/companies/:companyId/agents/:agentId/avatar", async (req, res) => {
    const companyId = z.uuid().parse(req.params.companyId);
    const agentId = z.uuid().parse(req.params.agentId);
    assertCompanyAccess(req, companyId);
    if (req.actor.type === "agent") {
      if (req.actor.keyScope?.kind === "task_bridge" || req.actor.keyScope?.kind === "skill_test") {
        throw forbidden("Task-scoped credentials cannot update agent profiles");
      }
      if (req.actor.agentId !== agentId) throw forbidden("Agents can update only their own avatar");
    } else if (req.actor.type !== "board" || req.actor.memberships?.find(m => m.companyId === companyId)?.membershipRole === "viewer") {
      throw forbidden("Operator or agent access required");
    }
    if (req.actor.type === "board") {
      const decision = await accessService(db).decide({
        actor: req.actor, action: "agent_config:update",
        resource: { type: "agent", companyId, agentId },
      });
      if (!decision.allowed) throw forbidden(decision.explanation);
    }
    const actor = getActorInfo(req);
    res.json(await setAgentProfileAvatar(db, storage, companyId, agentId, setAgentAvatarSchema.parse(req.body), actor));
  });

  // Read-only browsing of the operator-configured profile picture folder.
  // Board actors with a non-viewer membership only: agent actors and viewers
  // must not enumerate the server filesystem.
  function assertProfilePictureBrowser(req: Parameters<typeof assertCompanyAccess>[0], companyId: string) {
    assertCompanyAccess(req, companyId);
    if (req.actor.type !== "board"
      || req.actor.memberships?.find(m => m.companyId === companyId)?.membershipRole === "viewer") {
      throw forbidden("Operator access required");
    }
  }

  router.get("/companies/:companyId/agent-profile-pictures", async (req, res) => {
    const companyId = z.uuid().parse(req.params.companyId);
    assertProfilePictureBrowser(req, companyId);
    res.json(await listAgentProfilePictures(await resolveAgentProfilePictureDir(db)));
  });

  router.get("/companies/:companyId/agent-profile-pictures/:name/content", async (req, res) => {
    const companyId = z.uuid().parse(req.params.companyId);
    assertProfilePictureBrowser(req, companyId);
    const { body, contentType } = await readAgentProfilePicture(
      await resolveAgentProfilePictureDir(db), req.params.name);
    res.type(contentType).set("Cache-Control", "private, no-store").send(body);
  });
  return router;
}
