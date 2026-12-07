# AGENTS.fork.md — working on the local harness fork

Short guide for a coding agent (for example Pi with a local model) that
changes this fork from a terminal session. Read this instead of the long docs
listed in `AGENTS.md` unless the task really needs them.

## What this fork adds

Paperclip runs on one Linux host without containers. A project is a folder on
that host. Agents run as host processes. Operators pick a deployment profile
with `PAPERCLIP_DEPLOYMENT_PROFILE` = `standard | local | local_only`.

| Feature | Files (start here) |
| --- | --- |
| Profile definition, run-limit math | `packages/shared/src/deployment-profile.ts` |
| Server profile + settings overlay | `server/src/lib/deployment-profile.ts`, `server/src/services/instance-settings.ts` (search `deploymentProfile`) |
| Legacy runner only | `server/src/lib/agent-runner-platform.ts`, `server/src/services/agent-runner-selection.ts` (search `isLocalProfileActive`) |
| Instance-wide run queue, pause/play & express steering slot | `server/src/services/heartbeat/instance-run-slots.ts`, `server/src/services/heartbeat/run-queue-pause.ts`; hooked into the claim transaction by `heartbeat/run-slot-admission.ts` and routes `GET/PATCH /instance/run-queue/pause` in `server/src/routes/instance-settings.ts`; priority cross-agent promotion in `heartbeat/queue.ts` (search `startNextQueuedRunsAfterRunSettled`, `runQueuePriorityTier`) |
| Live local Pi RPC steering, pause gate & manager steering | `packages/adapters/pi-local/src/server/live-steering.ts`, `pause-extension.ts`, `execute.ts` (`--mode rpc`), `server/src/services/local-steering.ts`, hooked in `queued-comment-steering.ts`, `queued-comment-board-postgres.ts`, `routes/issues.ts`, `ui/src/components/task-chat/TaskChatQueuedMessages.tsx` |
| Queue setting UI, Pause/Play control & visual Run Queue tab | `ui/src/components/AgentRunQueueSetting.tsx`, `ui/src/components/RunQueuePauseControl.tsx`, `ui/src/lib/run-queue-view.ts`, `ui/src/pages/RunQueue.tsx` (`/queue`, wired in `App.tsx`, `company-routes.ts`, `Sidebar.tsx`, `Sidebar.production.tsx`, `CoordinatorSidebar.tsx`) |
| Persisted panel view modes (Tasks list/kanban, Agents list/organigram, Run Queue heartbeats) | `ui/src/lib/panel-view-preferences.ts`, wired in `ui/src/pages/CoordinatorTasks.tsx`, `ui/src/hooks/useTaskListCollection.ts`, `ui/src/components/IssuesList.tsx`, `ui/src/pages/Agents.tsx`, `ui/src/pages/Agents.production.tsx`, `ui/src/pages/RunQueue.tsx` |
| Hide price metrics | `ui/src/hooks/useDeploymentProfile.ts`, `ui/src/components/CostMetricsGate.tsx` (search `showCostMetrics`) |
| Local first-agent onboarding (Pi/Hermes + LM Studio) | `ui/src/components/OnboardingWizard.tsx` (search `LOCAL_MODEL_ONBOARDING_TYPES`, `isLocalSource`), `ui/src/components/onboarding/OnboardingLocalSetup.tsx` |
| Local model list (no typed model IDs) | `server/src/services/local-model-discovery.ts`, route `POST /companies/:companyId/ai-connections/local-models` in `server/src/routes/ai-connections.ts`, `ui/src/components/ai-connections/LocalModelPicker.tsx` |
| Agent API tokens (instance secrets without `paperclipai onboard`) | `scripts/local/ensure-instance-secrets.ts`, called by `paperclip-local.sh` (`ensure_instance_secrets`) |
| Hired agents inherit the local model connection | `server/src/services/local-connection-inheritance.ts`, hook `inheritHiringAgentLocalConnection` in `server/src/routes/agents.ts` |
| Operator's Pi extensions/settings & reasoning_effort forwarding in Paperclip runs | `packages/adapters/pi-local/src/server/host-agent-config.ts`, `runtime-config.ts` (`linkHostConfig`, `DEFAULT_PI_THINKING_LEVEL_MAP`, `resolvePiThinkingLevel`), `execute.ts`, `ui/src/components/issue-properties/helpers.ts` |
| Project folder | `ui/src/components/NewProjectDialog.tsx`, `server/src/lib/local-project-folder.ts`, `server/src/routes/projects.ts` (search `checkLocalProjectFolder`) |
| Chat agent status indicators & active-run jump | `ui/src/components/AgentStatusIndicator.tsx`, `ui/src/components/AgentActiveRunJump.tsx`, wired into `AgentConversationSidebar.tsx`, `AgentConversationsSidebar.tsx`, `AgentChat.tsx`, `AgentChats.tsx`, `Sidebar.tsx`, `Sidebar.production.tsx`, `CoordinatorSidebar.tsx`, `Agents.tsx`, `Agents.production.tsx` |
| Single-agent chat turn redesign (log dropdown, expandable thinking, uncompressed actions) | `ui/src/components/task-chat/SingleAgentTurnView.tsx`, hooked in `TaskChatThread.tsx`, `TaskChatRunnerActivityGroup.tsx`, `TaskChatThinking.tsx`; Pi transcript role filtering in `packages/adapters/pi-local/src/ui/parse-stdout.ts` |
| Company Vault (Obsidian `.md` + `.canvas`) | `packages/shared/src/vault.ts`, `packages/shared/src/home-paths.ts` (`resolveCompanyVaultDir`), `server/src/services/vault.ts`, `server/src/routes/vault.ts`, `packages/adapter-utils/src/server-utils.ts` (`buildCompanyVaultGuidance`, `PAPERCLIP_VAULT_DIR`/`PAPERCLIP_VAULT_API`), `skills/paperclip/SKILL.md`, `ui/src/pages/Vault.tsx`, `ui/src/components/vault/*` |
| Start / stop / reset without containers | `paperclip-local.sh` (repository root), `scripts/local/paperclip-local.service`, `README-LOCAL.md` |
| Upstream updates | `scripts/local/update-from-upstream.sh` (check / merge); migration check base in `packages/db/scripts/migration-compatibility.ts` |
| Operator guide | `doc/local/README.md` |
| German guides (usage, upstream merge) | `doc/local/ANLEITUNG-LOCAL-HARNESS.md`, `doc/local/ANLEITUNG-UPSTREAM-MERGE.md` |

## Rules

1. Keep fork changes small and in the files above. Prefer a new small module
   plus a one-line hook over editing large upstream files. `heartbeat/queue.ts`
   and `heartbeat.ts` have thousands of lines: search, do not read them whole.
2. Do not edit generated files, lockfiles, or `doc/plans/` history.
3. Never weaken company scoping, approvals, or budget hard stops.
4. Mark fork-specific code with a short comment containing `fork 31erGER`.
5. UI: use existing tokens and components only (no hex colors, no raw px).

## Commands

```sh
./paperclip-local.sh dev      # run with file watching on :3100
./paperclip-local.sh status   # health + active profile
pnpm local:check                          # fork tests + shared typecheck (~20 s)
npx vitest run <path/to/file.test.ts>     # one test file
cd server && npx tsc --noEmit -p .        # server typecheck (slow, ~2 min)
cd ui && npx tsc --noEmit -p .            # ui typecheck (storybook catalog errors are known)
```

Do not run `pnpm build` or `pnpm test:run` for small changes: the full build
needs Rust and a C compiler for packages the local harness does not use.

## Finishing a change

1. Add or update a focused `*.test.ts` next to the changed module.
2. Run `pnpm local:check` and the test files you touched.
3. If behavior changed, update `doc/local/README.md`.
4. Summarize what changed and what you did not verify.
