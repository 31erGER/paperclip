// fork 31erGER: full Run Queue panel — active inference slots, all queued messages
// (with Steer / Send now / Discard + metadata), newest-first waiting runs, and
// a muted clickable log of recently completed runs below a divider.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowUpRight,
  Ban,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  History,
  Hourglass,
  ListOrdered,
  Loader2,
  MessageCircle,
  MessageSquareText,
  Pause,
  Play,
  RefreshCw,
  Send,
  Settings,
  Square,
  Trash2,
  Zap,
} from "lucide-react";
import {
  ISSUE_SUMMARIES_MAX_IDS,
  effectiveMaxConcurrentAgentRuns,
  type Agent,
  type HeartbeatRun,
  type Issue,
  type IssueComment,
  type IssueQueuedCommentQueue,
  type IssueSummary,
  type RunQueuePauseMode,
  type RunQueuePauseStatus,
  type UpdateRunQueuePause,
} from "@paperclipai/shared";
import { agentChatsApi } from "@/api/agentChats";
import { agentsApi } from "@/api/agents";
import { heartbeatsApi, type LiveRunForIssue } from "@/api/heartbeats";
import { instanceSettingsApi } from "@/api/instanceSettings";
import { issuesApi } from "@/api/issues";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentStatusDot } from "@/components/AgentStatusIndicator";
import { RunQueuePauseControl } from "@/components/RunQueuePauseControl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useCompany } from "@/context/CompanyContext";
import { useToastActions } from "@/context/ToastContext";
import { useDeploymentProfile } from "@/hooks/useDeploymentProfile";
import {
  loadRunQueueShowHeartbeats,
  saveRunQueueShowHeartbeats,
} from "@/lib/panel-view-preferences";
import { queryKeys } from "@/lib/queryKeys";
import {
  buildDoneRunItems,
  buildQueuedMessageItems,
  buildRunQueueView,
  formatBytesCompact,
  formatQueueDuration,
  resolveRunIssueId,
  type DoneQueueRunItem,
  type DoneQueueRunStatus,
  type QueuedMessageItem,
  type QueueRunItem,
  type VisualQueueSlot,
} from "@/lib/run-queue-view";
import { Link } from "@/lib/router";
import { cn, formatDateTime, formatDurationMs, relativeTime } from "@/lib/utils";

type QueueScope = "all" | "company";

const DONE_RUNS_FETCH_LIMIT = 40;
const DONE_RUNS_DISPLAY_LIMIT = 25;

function shortId(id: string | null | undefined): string {
  if (!id) return "—";
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

function formatIsoTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function isSameCalendarDay(date: Date, now: Date): boolean {
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function formatDoneTimestamp(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  if (isSameCalendarDay(d, now)) {
    return d.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function locationBadgeText(item: QueueRunItem): string {
  if (item.location === "chat") return "Direct chat";
  if (item.issueIdentifier) return item.issueIdentifier;
  if (item.location === "task") return "Task";
  return "Background run";
}

function itemHeadline(
  item: Pick<QueueRunItem, "location" | "agentName" | "issueIdentifier" | "issueTitle" | "invocationSource">,
): string {
  if (item.location === "chat") return `Chat with ${item.agentName}`;
  if (item.issueIdentifier && item.issueTitle) {
    return `${item.issueIdentifier} · ${item.issueTitle}`;
  }
  if (item.issueTitle) return item.issueTitle;
  if (item.issueIdentifier) return item.issueIdentifier;
  if (item.location === "task") return "Assigned task";
  return `Heartbeat (${item.invocationSource})`;
}

function doneStatusLabel(status: DoneQueueRunStatus): string {
  switch (status) {
    case "succeeded":
      return "Done";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "timed_out":
      return "Timed out";
    case "interrupted":
      return "Interrupted";
  }
}

function doneLocationBadgeText(item: DoneQueueRunItem): string {
  if (item.location === "chat") return "Direct chat";
  if (item.issueIdentifier) return item.issueIdentifier;
  if (item.location === "task") return "Task";
  return "Heartbeat";
}

function doneSummaryNote(item: DoneQueueRunItem): string | null {
  const candidates = [item.error, item.nextAction, item.livenessReason];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return null;
}

function MetadataGrid({
  rows,
  testId,
}: {
  rows: ReadonlyArray<{ label: string; value: string; mono?: boolean; title?: string }>;
  testId?: string;
}) {
  return (
    <dl
      data-testid={testId}
      className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-xs sm:grid-cols-3"
    >
      {rows.map((row) => (
        <div key={row.label} className="min-w-0">
          <dt className="text-(length:--text-micro) text-muted-foreground">{row.label}</dt>
          <dd
            title={row.title ?? row.value}
            className={cn(
              "truncate text-foreground",
              row.mono && "font-mono text-(length:--text-micro)",
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function buildRunMetadataRows(item: QueueRunItem) {
  const exec = item.execution;
  const rows: Array<{ label: string; value: string; mono?: boolean; title?: string }> = [
    { label: "Run ID", value: shortId(item.id), mono: true, title: item.id },
    { label: "Status", value: item.status },
    { label: "Priority", value: `Tier ${item.priorityTier} · ${item.priorityMeta.shortLabel}` },
    {
      label: "Trigger",
      value: item.triggerDetail ? `${item.invocationSource} (${item.triggerDetail})` : item.invocationSource,
    },
    {
      label: "Adapter",
      value: item.runtimeMode ? `${item.adapterType} · ${item.runtimeMode}` : item.adapterType,
      mono: true,
    },
    { label: "Company", value: `${item.companyName} (${item.companyPrefix})` },
    { label: "Queued at", value: formatIsoTimestamp(item.createdAt), title: item.createdAt },
    {
      label: "Started at",
      value: formatIsoTimestamp(item.startedAt),
      title: item.startedAt ?? undefined,
    },
    {
      label: "Last event",
      value: formatIsoTimestamp(item.lastEventAt),
      title: item.lastEventAt ?? undefined,
    },
  ];
  if (item.wakeupRequestId) {
    rows.push({ label: "Wakeup ID", value: shortId(item.wakeupRequestId), mono: true, title: item.wakeupRequestId });
  }
  if (item.issueId) {
    rows.push({
      label: item.location === "chat" ? "Chat Thread ID" : "Task ID",
      value: item.issueIdentifier ?? shortId(item.issueId),
      mono: true,
      title: item.issueId,
    });
  }
  if (item.contextWakeCommentId || item.contextCommentId) {
    const cid = item.contextWakeCommentId ?? item.contextCommentId!;
    rows.push({ label: "Trigger Comment", value: shortId(cid), mono: true, title: cid });
  }
  if (item.livenessState) {
    rows.push({
      label: "Liveness",
      value: item.livenessReason ? `${item.livenessState} (${item.livenessReason})` : item.livenessState,
    });
  }
  if (item.continuationAttempt > 0) {
    rows.push({ label: "Continuation", value: `Attempt #${item.continuationAttempt}` });
  }
  if (item.logBytes != null && item.logBytes > 0) {
    rows.push({ label: "Log size", value: formatBytesCompact(item.logBytes) });
  }
  if (exec?.label || exec?.cause) {
    rows.push({
      label: "Execution wait",
      value: exec.label ?? exec.cause ?? "—",
    });
  }
  return rows;
}

function buildMessageMetadataRows(msg: QueuedMessageItem) {
  const rows: Array<{ label: string; value: string; mono?: boolean; title?: string }> = [
    { label: "Comment ID", value: shortId(msg.commentId), mono: true, title: msg.commentId },
    { label: "Queue ID", value: shortId(msg.queueId), mono: true, title: msg.queueId },
    { label: "Queue state", value: msg.queueState ?? "queued" },
    { label: "Author", value: msg.authorLabel },
    { label: "Position in thread", value: `#${msg.position}` },
    { label: "Protocol", value: msg.protocol, mono: true },
    { label: "Steering", value: msg.steeringDisposition.replace(/_/g, " ") },
    { label: "Queued at", value: formatIsoTimestamp(msg.createdAt), title: msg.createdAt },
    { label: "Company", value: `${msg.companyName} (${msg.companyPrefix})` },
  ];
  if (msg.targetRunId) {
    rows.push({
      label: "Target Run ID",
      value: shortId(msg.targetRunId),
      mono: true,
      title: msg.targetRunId,
    });
  }
  if (msg.executionWait) {
    rows.push({
      label: "Wait condition",
      value: `${msg.executionWait.reason}: ${msg.executionWait.message}`,
    });
  }
  return rows;
}

function SlotCard({
  slot,
  showCompanyBadge,
  nowMs,
  expanded,
  onToggleExpand,
  cancellingId,
  onCancel,
  isPausedAtGate,
  togglingParallelizableId,
  onToggleParallelizable,
}: {
  slot: VisualQueueSlot;
  showCompanyBadge: boolean;
  nowMs: number;
  expanded: boolean;
  onToggleExpand: () => void;
  cancellingId: string | null;
  onCancel: (item: QueueRunItem) => void;
  isPausedAtGate: boolean;
  togglingParallelizableId: string | null;
  onToggleParallelizable: (item: QueueRunItem) => void;
}) {
  const isParallel = slot.kind === "parallel";
  const item = slot.item;

  if (!item) {
    const isHiddenHeartbeat = Boolean(slot.hiddenHeartbeat);
    return (
      <div
        data-testid={`queue-slot-${slot.key}`}
        data-slot-state={isHiddenHeartbeat ? "hidden-heartbeat" : "available"}
        className={cn(
          "flex min-h-32 flex-col justify-between rounded-xl border border-dashed p-4 transition-colors",
          isParallel ? "border-border bg-muted/15" : "border-border/80 bg-muted/10",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {isParallel ? (
              <Zap className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <Cpu className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span>{slot.label}</span>
          </span>
          <Badge variant="outline" className="text-(length:--text-micro) text-muted-foreground">
            {isHiddenHeartbeat ? "Busy" : "Available"}
          </Badge>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          {isHiddenHeartbeat
            ? "Occupied by a hidden heartbeat."
            : isParallel
              ? "Waiting for a parallelizable task or direct message."
              : "Ready for the next queued task."}
        </p>
      </div>
    );
  }

  const activityLine = isPausedAtGate
    ? "Paused after tool call — waiting for Play"
    : item.currentToolName
      ? `Running ${item.currentToolName}${item.currentStatusMessage ? ` · ${item.currentStatusMessage}` : ""}`
      : item.currentStatusMessage?.trim() || "Generating response…";
  const elapsed = formatQueueDuration(item.startedAt ?? item.createdAt, nowMs);
  const isCancelling = cancellingId === item.id;
  const isTogglingParallelizable = togglingParallelizableId === item.id;
  // fork 31erGER: the pill itself unmarks a running task — no separate control.
  const isParallelizableTask = item.location === "task" && Boolean(item.issueId) && item.parallelizable;

  return (
    <div
      data-testid={`queue-slot-${slot.key}`}
      data-slot-state={isPausedAtGate ? "paused" : "occupied"}
      className={cn(
        "flex min-h-32 flex-col justify-between gap-3 rounded-xl border bg-card p-4 shadow-xs",
        isPausedAtGate ? "border-(--status-agent-paused)/60" : "border-border",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <AgentStatusDot status={isPausedAtGate ? "paused" : "running"} size="sm" />
          <span
            className={cn(
              "inline-flex items-center gap-1 text-xs font-medium",
              isPausedAtGate ? "text-(--status-agent-paused)" : "text-(--status-agent-running)",
            )}
          >
            {isParallel ? <Zap className="size-3 shrink-0" aria-hidden="true" /> : null}
            <span>{slot.label}</span>
          </span>
          {isPausedAtGate ? (
            <Badge
              variant="outline"
              data-testid={`queue-slot-paused-badge-${item.id}`}
              className="border-(--status-agent-paused)/60 text-(length:--text-micro) text-(--status-agent-paused)"
            >
              Paused after tool call
            </Badge>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {showCompanyBadge ? (
            <Badge variant="secondary" className="gap-1 text-(length:--text-micro)">
              <Building2 className="size-3" aria-hidden="true" />
              <span>{item.companyPrefix}</span>
            </Badge>
          ) : null}
          <span className="inline-flex items-center gap-1 text-(length:--text-micro) tabular-nums text-muted-foreground">
            <Clock className="size-3" aria-hidden="true" />
            {elapsed}
          </span>
        </div>
      </div>

      <div className="flex min-w-0 items-center gap-2.5">
        {item.agent ? (
          <AgentAvatar agent={item.agent} size={32} className="shrink-0" />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-foreground">
              {item.agentName}
            </span>
            {isParallelizableTask ? (
              <Badge asChild variant="secondary" className="shrink-0 cursor-pointer text-(length:--text-micro) hover:bg-secondary/80 disabled:opacity-50">
                <button
                  type="button"
                  onClick={() => onToggleParallelizable(item)}
                  disabled={isTogglingParallelizable}
                  aria-pressed
                  aria-label={`Remove parallelizable from task for ${item.agentName}`}
                  data-testid={`queue-slot-parallelizable-toggle-${item.id}`}
                >
                  {isTogglingParallelizable ? "Updating…" : "Parallelizable"}
                </button>
              </Badge>
            ) : null}
            <Badge variant="outline" className="shrink-0 text-(length:--text-micro)">
              {item.location === "chat" ? (
                <span className="inline-flex items-center gap-1">
                  <MessageCircle className="size-2.5" aria-hidden="true" />
                  Chat
                </span>
              ) : (
                locationBadgeText(item)
              )}
            </Badge>
          </div>
          <p className="truncate text-xs text-muted-foreground" title={itemHeadline(item)}>
            {itemHeadline(item)}
          </p>
        </div>
      </div>

      {item.triggerMessageBody ? (
        <p className="line-clamp-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 text-xs text-muted-foreground">
          {item.triggerMessageBody}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          data-testid={`queue-slot-meta-toggle-${item.id}`}
          className="inline-flex min-w-0 items-center gap-1 text-left text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          {expanded ? (
            <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate" title={activityLine}>
            {activityLine}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isCancelling}
            onClick={() => onCancel(item)}
            aria-label={`Cancel active run for ${item.agentName}`}
            className="text-muted-foreground hover:text-destructive"
          >
            <Square className="size-3" aria-hidden="true" />
            <span>{isCancelling ? "Stopping…" : "Stop"}</span>
          </Button>
          <Button asChild size="xs" variant="outline">
            <Link
              to={item.href}
              data-testid={`queue-jump-${item.id}`}
              className="inline-flex items-center gap-1"
            >
              <span>Jump</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      {expanded ? (
        <MetadataGrid
          rows={buildRunMetadataRows(item)}
          testId={`queue-slot-meta-${item.id}`}
        />
      ) : null}
    </div>
  );
}

function QueuedMessageCard({
  msg,
  showCompanyBadge,
  nowMs,
  expanded,
  onToggleExpand,
  busyKey,
  onSteer,
  onSendNow,
  onDiscard,
}: {
  msg: QueuedMessageItem;
  showCompanyBadge: boolean;
  nowMs: number;
  expanded: boolean;
  onToggleExpand: () => void;
  busyKey: string | null;
  onSteer: (msg: QueuedMessageItem) => void;
  onSendNow: (msg: QueuedMessageItem) => void;
  onDiscard: (msg: QueuedMessageItem) => void;
}) {
  const waited = formatQueueDuration(msg.createdAt, nowMs);
  const canSteerNow = msg.steeringDisposition === "available" && Boolean(msg.targetRunId);
  const isBusy = busyKey !== null && busyKey.startsWith(`${msg.commentId}:`);

  return (
    <div
      data-testid={`queued-message-${msg.commentId}`}
      className="flex flex-col gap-2.5 rounded-xl border border-border bg-card px-4 py-3 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {msg.agent ? (
            <AgentAvatar agent={msg.agent} size={24} className="shrink-0" />
          ) : (
            <MessageSquareText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-foreground">
              {msg.targetLabel}
            </span>
            <Badge variant="secondary" className="text-(length:--text-micro)">
              {msg.queueState === "deferred" ? "Deferred" : "Queued"} #{msg.position}
            </Badge>
            {canSteerNow ? (
              <Badge variant="outline" className="text-(length:--text-micro) text-(--status-agent-running)">
                Live steer ready
              </Badge>
            ) : null}
            {showCompanyBadge ? (
              <Badge variant="outline" className="gap-1 text-(length:--text-micro)">
                <Building2 className="size-3" aria-hidden="true" />
                <span>{msg.companyPrefix}</span>
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
            <Hourglass className="size-3" aria-hidden="true" />
            <span>{waited}</span>
          </span>
          {canSteerNow ? (
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={isBusy}
              onClick={() => onSteer(msg)}
              data-testid={`queued-message-steer-${msg.commentId}`}
            >
              <Zap className="size-3" aria-hidden="true" />
              <span>{busyKey === `${msg.commentId}:steer` ? "Steering…" : "Steer"}</span>
            </Button>
          ) : null}
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isBusy}
            onClick={() => onSendNow(msg)}
            data-testid={`queued-message-send-${msg.commentId}`}
          >
            <Send className="size-3" aria-hidden="true" />
            <span>{busyKey === `${msg.commentId}:send` ? "Promoting…" : "Send now"}</span>
          </Button>
          {msg.canDiscard ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={isBusy}
              onClick={() => onDiscard(msg)}
              aria-label={`Discard queued message ${msg.commentId}`}
              data-testid={`queued-message-discard-${msg.commentId}`}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3" aria-hidden="true" />
            </Button>
          ) : null}
          <Button asChild size="xs" variant="outline">
            <Link
              to={msg.href}
              data-testid={`queued-message-open-${msg.commentId}`}
              className="inline-flex items-center gap-1"
            >
              <span>Open</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      {/* Message content */}
      <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-sm whitespace-pre-wrap break-words text-foreground">
        {msg.interactionSummary ? (
          <span className="text-xs text-muted-foreground">{msg.interactionSummary}</span>
        ) : (
          msg.body
        )}
      </div>

      {/* Compact metadata bar + expand toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>From: <span className="text-foreground">{msg.authorLabel}</span></span>
          <span>Queued: <span className="tabular-nums text-foreground">{formatIsoTimestamp(msg.createdAt)}</span></span>
          {msg.executionWait ? (
            <span>Wait: <span className="text-foreground">{msg.executionWait.message}</span></span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          data-testid={`queued-message-meta-toggle-${msg.commentId}`}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          {expanded ? (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden="true" />
          )}
          <span>Metadata</span>
        </button>
      </div>

      {expanded ? (
        <MetadataGrid
          rows={buildMessageMetadataRows(msg)}
          testId={`queued-message-meta-${msg.commentId}`}
        />
      ) : null}
    </div>
  );
}

function QueuedRow({
  item,
  showCompanyBadge,
  nowMs,
  expanded,
  onToggleExpand,
  cancellingId,
  onCancel,
  togglingParallelizableId,
  onToggleParallelizable,
}: {
  item: QueueRunItem;
  showCompanyBadge: boolean;
  nowMs: number;
  expanded: boolean;
  onToggleExpand: () => void;
  cancellingId: string | null;
  onCancel: (item: QueueRunItem) => void;
  togglingParallelizableId: string | null;
  onToggleParallelizable: (item: QueueRunItem) => void;
}) {
  const isNext = item.queuePosition === 1;
  const waited = formatQueueDuration(item.createdAt, nowMs);
  const isCancelling = cancellingId === item.id;
  const isTogglingParallelizable = togglingParallelizableId === item.id;
  const isTaskRun = Boolean(item.issueId);

  return (
    <div
      data-testid={`queue-item-${item.id}`}
      data-queue-position={item.queuePosition ?? undefined}
      className={cn(
        "flex flex-col gap-2.5 rounded-xl border px-4 py-3 transition-colors",
        isNext
          ? "border-border bg-card shadow-xs"
          : "border-border/70 bg-muted/15 hover:bg-muted/30",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-semibold tabular-nums",
              isNext
                ? "border-border bg-accent text-accent-foreground"
                : "border-border/60 bg-background text-muted-foreground",
            )}
            aria-label={`Queue position ${item.queuePosition}`}
          >
            #{item.queuePosition}
          </div>

          {item.agent ? (
            <AgentAvatar agent={item.agent} size={32} className="shrink-0" />
          ) : null}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-medium text-foreground">
                {item.agentName}
              </span>
              {isNext ? (
                <Badge variant="default" className="text-(length:--text-micro)">
                  Next up
                </Badge>
              ) : null}
              <Badge
                variant={item.priorityTier === 1 ? "secondary" : "outline"}
                className="text-(length:--text-micro)"
              >
                {item.priorityMeta.label}
              </Badge>
              {isTaskRun && item.parallelizable ? (
                <Badge variant="secondary" className="text-(length:--text-micro)">
                  Parallelizable
                </Badge>
              ) : null}
              {showCompanyBadge ? (
                <Badge variant="secondary" className="gap-1 text-(length:--text-micro)">
                  <Building2 className="size-3" aria-hidden="true" />
                  <span>{item.companyPrefix}</span>
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground" title={itemHeadline(item)}>
              {itemHeadline(item)}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
            <Hourglass className="size-3" aria-hidden="true" />
            <span>Waiting {waited}</span>
          </span>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            data-testid={`queue-item-meta-toggle-${item.id}`}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            {expanded ? (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="size-3.5" aria-hidden="true" />
            )}
            <span>Metadata</span>
          </button>
          {isTaskRun ? (
            <Button
              type="button"
              variant={item.parallelizable ? "secondary" : "outline"}
              size="xs"
              disabled={isTogglingParallelizable}
              onClick={() => onToggleParallelizable(item)}
              aria-label={
                item.parallelizable
                  ? `Remove parallelizable from task for ${item.agentName}`
                  : `Mark task parallelizable for ${item.agentName}`
              }
              data-testid={`queue-item-parallelizable-toggle-${item.id}`}
            >
              <span>
                {isTogglingParallelizable
                  ? "Updating…"
                  : item.parallelizable
                    ? "Parallelizable ✓"
                    : "Make parallelizable"}
              </span>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={isCancelling}
            onClick={() => onCancel(item)}
            aria-label={`Cancel queued run for ${item.agentName}`}
            className="text-muted-foreground hover:text-destructive"
          >
            <span>{isCancelling ? "Cancelling…" : "Cancel"}</span>
          </Button>
          <Button asChild size="xs" variant="outline">
            <Link
              to={item.href}
              data-testid={`queue-open-${item.id}`}
              className="inline-flex items-center gap-1"
            >
              <span>Open</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      {item.triggerMessageBody ? (
        <div className="rounded-lg border border-border/60 bg-background/60 px-3 py-2 text-xs whitespace-pre-wrap break-words text-foreground">
          {item.triggerMessageBody}
        </div>
      ) : null}

      {expanded ? (
        <MetadataGrid
          rows={buildRunMetadataRows(item)}
          testId={`queue-item-meta-${item.id}`}
        />
      ) : null}
    </div>
  );
}

// fork 31erGER: greyed-out clickable completed run row below the waiting-queue divider.
function DoneQueueRow({
  item,
  showCompanyBadge,
}: {
  item: DoneQueueRunItem;
  showCompanyBadge: boolean;
}) {
  const headline = itemHeadline(item);
  const note = doneSummaryNote(item);
  const completedAt = item.finishedAt ?? item.startedAt ?? item.createdAt;
  const completedDate = completedAt ? new Date(completedAt) : null;
  const showRelativeHint =
    completedDate !== null &&
    !Number.isNaN(completedDate.getTime()) &&
    isSameCalendarDay(completedDate, new Date());
  const isErrorOutcome = item.status === "failed" || item.status === "timed_out";
  const isStoppedOutcome = item.status === "cancelled" || item.status === "interrupted";

  return (
    <Link
      to={item.href}
      data-testid={`queue-done-item-${item.id}`}
      data-run-status={item.status}
      className="group flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/50 bg-muted/20 px-4 py-2.5 text-muted-foreground opacity-75 transition-all hover:border-border hover:bg-muted/40 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/50 bg-background/60",
            isErrorOutcome ? "text-destructive/80" : "text-muted-foreground",
          )}
          aria-hidden="true"
        >
          {isErrorOutcome ? (
            <AlertCircle className="size-3.5" />
          ) : isStoppedOutcome ? (
            <Ban className="size-3.5" />
          ) : (
            <CheckCircle2 className="size-3.5" />
          )}
        </div>

        {item.agent ? (
          <AgentAvatar agent={item.agent} size={24} className="shrink-0 opacity-80" />
        ) : null}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium text-muted-foreground group-hover:text-foreground">
              {item.agentName}
            </span>
            <Badge
              variant="outline"
              className={cn(
                "text-(length:--text-micro)",
                isErrorOutcome
                  ? "border-destructive/40 text-destructive/80"
                  : "text-muted-foreground",
              )}
            >
              {doneStatusLabel(item.status)}
            </Badge>
            <Badge variant="outline" className="text-(length:--text-micro) text-muted-foreground">
              {item.location === "chat" ? (
                <span className="inline-flex items-center gap-1">
                  <MessageCircle className="size-2.5" aria-hidden="true" />
                  Chat
                </span>
              ) : (
                doneLocationBadgeText(item)
              )}
            </Badge>
            {showCompanyBadge ? (
              <Badge variant="secondary" className="gap-1 text-(length:--text-micro) text-muted-foreground">
                <Building2 className="size-3" aria-hidden="true" />
                <span>{item.companyPrefix}</span>
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground" title={headline}>
            {headline}
          </p>
          {note ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground/80" title={note}>
              {note}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5 text-xs text-muted-foreground">
        {item.durationMs !== null ? (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="size-3" aria-hidden="true" />
            <span>{formatDurationMs(item.durationMs)}</span>
          </span>
        ) : null}
        {completedAt ? (
          <time
            dateTime={completedAt}
            title={formatDateTime(completedAt, { includeSeconds: true })}
            data-testid={`queue-done-timestamp-${item.id}`}
            className="inline-flex items-center gap-1.5 font-mono tabular-nums"
          >
            <span>{formatDoneTimestamp(completedAt)}</span>
            {showRelativeHint ? (
              <span className="font-sans text-muted-foreground/80">
                ({relativeTime(completedAt)})
              </span>
            ) : null}
          </time>
        ) : null}
        <ArrowUpRight
          className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}

export function RunQueue() {
  const { setBreadcrumbs } = useBreadcrumbs();
  const { companies, selectedCompanyId, selectedCompany } = useCompany();
  const { profile } = useDeploymentProfile();
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();

  const [scope, setScope] = useState<QueueScope>("all");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [togglingParallelizableId, setTogglingParallelizableId] = useState<string | null>(null);
  const [messageBusyKey, setMessageBusyKey] = useState<string | null>(null);
  const [expandedMetaIds, setExpandedMetaIds] = useState<Set<string>>(() => new Set());
  const [expandAllMeta, setExpandAllMeta] = useState(false);
  // fork 31erGER: persisted toggle to show or hide heartbeat runs in the Run Queue panel.
  const [showHeartbeats, setShowHeartbeats] = useState<boolean>(() =>
    loadRunQueueShowHeartbeats(true),
  );

  const handleToggleShowHeartbeats = (nextShow: boolean) => {
    setShowHeartbeats(nextShow);
    saveRunQueueShowHeartbeats(nextShow);
  };

  useEffect(() => {
    setBreadcrumbs([{ label: "Queue" }]);
  }, [setBreadcrumbs]);

  const toggleMetaExpanded = (id: string) => {
    setExpandedMetaIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const isMetaExpanded = (id: string) => expandAllMeta || expandedMetaIds.has(id);

  const activeCompanies = useMemo(
    () => companies.filter((company) => company.status !== "archived"),
    [companies],
  );
  const queriedCompanies = useMemo(() => {
    if (scope === "company" && selectedCompany) return [selectedCompany];
    if (activeCompanies.length > 0) return activeCompanies;
    return selectedCompany ? [selectedCompany] : [];
  }, [scope, selectedCompany, activeCompanies]);

  const generalSettings = useQuery({
    queryKey: queryKeys.instance.generalSettings,
    queryFn: () => instanceSettingsApi.getGeneral(),
    staleTime: 30_000,
  });

  // fork 31erGER: live Run Queue pause status across all companies.
  const pauseStatusQuery = useQuery({
    queryKey: queryKeys.instance.runQueuePause,
    queryFn: () => instanceSettingsApi.getRunQueuePause(),
    refetchInterval: (query) => (query.state.data?.state === "pausing" ? 1_500 : 5_000),
  });

  const pauseStatus: RunQueuePauseStatus = useMemo(
    () =>
      pauseStatusQuery.data ?? {
        state: "running",
        paused: false,
        mode: "after_tool_call",
        requestedAt: null,
        activeRunCount: 0,
        pausedRunIds: [],
        waitingRunCount: 0,
      },
    [pauseStatusQuery.data],
  );

  const pausedRunIdSet = useMemo(
    () => new Set(pauseStatus.pausedRunIds),
    [pauseStatus.pausedRunIds],
  );

  const effectiveLimit = useMemo(
    () =>
      effectiveMaxConcurrentAgentRuns(
        generalSettings.data?.maxConcurrentAgentRuns ?? null,
        profile,
      ),
    [generalSettings.data?.maxConcurrentAgentRuns, profile],
  );

  const liveRunQueries = useQueries({
    queries: queriedCompanies.map((company) => ({
      queryKey: [...queryKeys.liveRuns(company.id), "run-queue-page"] as const,
      queryFn: () => heartbeatsApi.liveRunsForCompany(company.id, { limit: 50 }),
      // fork 31erGER: 2s poll so slots/queue track runs closely.
      refetchInterval: 2_000,
    })),
  });

  const agentQueries = useQueries({
    queries: queriedCompanies.map((company) => ({
      queryKey: queryKeys.agents.list(company.id),
      queryFn: () => agentsApi.list(company.id),
      staleTime: 30_000,
    })),
  });

  const chatQueries = useQueries({
    queries: queriedCompanies.map((company) => ({
      queryKey: ["run-queue-chats", company.id] as const,
      queryFn: () => agentChatsApi.list(company.id).catch(() => [] as Issue[]),
      staleTime: 30_000,
    })),
  });

  // fork 31erGER: lightweight summary fetch of recently finished runs (no 5s polling;
  // refreshed automatically when a live run settles or on manual Refresh).
  const recentRunQueries = useQueries({
    queries: queriedCompanies.map((company) => ({
      queryKey: ["run-queue-recent-runs", company.id] as const,
      queryFn: () =>
        heartbeatsApi
          .list(company.id, undefined, DONE_RUNS_FETCH_LIMIT, { summary: true })
          .catch(() => [] as HeartbeatRun[]),
      staleTime: 60_000,
    })),
  });

  const runsByCompanyId = useMemo(() => {
    const map = new Map<string, readonly LiveRunForIssue[]>();
    queriedCompanies.forEach((company, idx) => {
      const data = liveRunQueries[idx]?.data;
      if (data) map.set(company.id, data);
    });
    return map;
  }, [queriedCompanies, liveRunQueries]);

  const agentsByCompanyId = useMemo(() => {
    const map = new Map<string, readonly Agent[]>();
    queriedCompanies.forEach((company, idx) => {
      const data = agentQueries[idx]?.data;
      if (data) map.set(company.id, data);
    });
    return map;
  }, [queriedCompanies, agentQueries]);

  const chatsByCompanyId = useMemo(() => {
    const map = new Map<string, readonly Issue[]>();
    queriedCompanies.forEach((company, idx) => {
      const data = chatQueries[idx]?.data;
      if (data) map.set(company.id, data);
    });
    return map;
  }, [queriedCompanies, chatQueries]);

  const recentRunsByCompanyId = useMemo(() => {
    const map = new Map<string, readonly HeartbeatRun[]>();
    queriedCompanies.forEach((company, idx) => {
      const data = recentRunQueries[idx]?.data;
      if (data) map.set(company.id, data);
    });
    return map;
  }, [queriedCompanies, recentRunQueries]);

  const activeRunIds = useMemo(() => {
    const set = new Set<string>();
    for (const runs of runsByCompanyId.values()) {
      for (const run of runs) {
        if (run.status === "running" || run.status === "queued") {
          set.add(run.id);
        }
      }
    }
    return set;
  }, [runsByCompanyId]);

  // Refresh the completed-runs log when a previously live/queued run leaves the live set.
  const prevActiveRunCompanyRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const currentById = new Map<string, string>();
    for (const [companyId, runs] of runsByCompanyId.entries()) {
      for (const run of runs) {
        if (run.status === "running" || run.status === "queued") {
          currentById.set(run.id, companyId);
        }
      }
    }
    const settledCompanies = new Set<string>();
    for (const [prevRunId, companyId] of prevActiveRunCompanyRef.current.entries()) {
      if (!currentById.has(prevRunId)) {
        settledCompanies.add(companyId);
      }
    }
    prevActiveRunCompanyRef.current = currentById;
    for (const companyId of settledCompanies) {
      void queryClient.invalidateQueries({
        queryKey: ["run-queue-recent-runs", companyId],
      });
    }
  }, [runsByCompanyId, queryClient]);

  const chatIssueIds = useMemo(() => {
    const set = new Set<string>();
    for (const chats of chatsByCompanyId.values()) {
      for (const chat of chats) set.add(chat.id);
    }
    return set;
  }, [chatsByCompanyId]);

  const { referencedIssueIds, companyIdByIssueId, commentIssueIds, queuedCommentTargetIssueIds } = useMemo(() => {
    const taskIds = new Set<string>();
    const companyMap = new Map<string, string>();
    const commentIds = new Set<string>();
    const queuedMsgTargetIds = new Set<string>();

    for (const [companyId, chats] of chatsByCompanyId.entries()) {
      for (const chat of chats) {
        companyMap.set(chat.id, companyId);
        queuedMsgTargetIds.add(chat.id);
      }
    }

    for (const [companyId, runs] of runsByCompanyId.entries()) {
      for (const run of runs) {
        if (!run.issueId || (run.status !== "running" && run.status !== "queued")) continue;
        companyMap.set(run.issueId, companyId);
        queuedMsgTargetIds.add(run.issueId);
        if (!chatIssueIds.has(run.issueId)) {
          taskIds.add(run.issueId);
        }
        if (run.contextWakeCommentId || run.contextCommentId) {
          commentIds.add(run.issueId);
        }
      }
    }

    return {
      referencedIssueIds: [...taskIds].slice(0, 30),
      companyIdByIssueId: companyMap,
      commentIssueIds: [...commentIds].slice(0, 20),
      queuedCommentTargetIssueIds: [...queuedMsgTargetIds].slice(0, 40),
    };
  }, [runsByCompanyId, chatsByCompanyId, chatIssueIds]);

  const issueQueries = useQueries({
    queries: referencedIssueIds.map((issueId) => ({
      queryKey: queryKeys.issues.detail(issueId),
      queryFn: () => issuesApi.get(issueId),
      staleTime: 30_000,
    })),
  });

  const queuedCommentQueries = useQueries({
    queries: queuedCommentTargetIssueIds.map((issueId) => ({
      queryKey: ["run-queue-queued-comments", issueId] as const,
      queryFn: () => issuesApi.getQueuedComments(issueId).catch(() => null),
      // fork 31erGER: 2s poll so queued messages appear promptly.
      refetchInterval: 2_000,
    })),
  });

  const triggerCommentQueries = useQueries({
    queries: commentIssueIds.map((issueId) => ({
      queryKey: ["run-queue-trigger-comments", issueId] as const,
      queryFn: () =>
        issuesApi.listComments(issueId, { order: "desc", limit: 10 }).catch(() => [] as IssueComment[]),
      staleTime: 15_000,
    })),
  });

  const issuesById = useMemo(() => {
    const map = new Map<string, Pick<Issue, "id" | "companyId" | "identifier" | "title" | "assigneeAgentId" | "parallelizable">>();
    for (const query of issueQueries) {
      if (query.data) map.set(query.data.id, query.data);
    }
    return map;
  }, [issueQueries]);

  // Batch-resolve task titles for completed runs via /issues/summaries (1 request per company).
  const doneIssueSummaryTargets = useMemo(() => {
    const targets: Array<{ companyId: string; ids: string[]; key: string }> = [];
    for (const company of queriedCompanies) {
      const runs = recentRunsByCompanyId.get(company.id) ?? [];
      const ids = new Set<string>();
      for (const run of runs) {
        if (run.status === "running" || run.status === "queued" || run.redacted) continue;
        const issueId = resolveRunIssueId(run);
        if (!issueId || chatIssueIds.has(issueId) || issuesById.has(issueId)) continue;
        ids.add(issueId);
        if (ids.size >= ISSUE_SUMMARIES_MAX_IDS) break;
      }
      const sorted = [...ids].sort();
      if (sorted.length > 0) {
        targets.push({ companyId: company.id, ids: sorted, key: sorted.join(",") });
      }
    }
    return targets;
  }, [queriedCompanies, recentRunsByCompanyId, chatIssueIds, issuesById]);

  const doneIssueSummaryQueries = useQueries({
    queries: doneIssueSummaryTargets.map((target) => ({
      queryKey: ["run-queue-done-issue-summaries", target.companyId, target.key] as const,
      queryFn: () =>
        issuesApi.summaries(target.companyId, target.ids).catch(() => [] as IssueSummary[]),
      staleTime: 60_000,
    })),
  });

  const allIssuesById = useMemo(() => {
    const map = new Map<
      string,
      Pick<IssueSummary, "id" | "identifier" | "title"> & { status?: Issue["status"] | null }
    >();
    for (const query of doneIssueSummaryQueries) {
      for (const summary of query.data ?? []) {
        map.set(summary.id, summary);
      }
    }
    for (const [id, issue] of issuesById.entries()) {
      map.set(id, issue);
    }
    return map;
  }, [doneIssueSummaryQueries, issuesById]);

  const commentsById = useMemo(() => {
    const map = new Map<string, Pick<IssueComment, "id" | "body" | "createdAt">>();
    for (const query of triggerCommentQueries) {
      for (const comment of query.data ?? []) {
        map.set(comment.id, comment);
      }
    }
    return map;
  }, [triggerCommentQueries]);

  const queuedCommentsByIssueId = useMemo(() => {
    const map = new Map<string, IssueQueuedCommentQueue>();
    queuedCommentTargetIssueIds.forEach((issueId, idx) => {
      const data = queuedCommentQueries[idx]?.data;
      if (data) map.set(issueId, data);
    });
    return map;
  }, [queuedCommentTargetIssueIds, queuedCommentQueries]);

  const view = useMemo(
    () =>
      buildRunQueueView({
        companies: queriedCompanies,
        runsByCompanyId,
        agentsByCompanyId,
        chatsByCompanyId,
        issuesById,
        commentsById,
        effectiveLimit,
        scopeCompanyId: scope === "company" ? selectedCompanyId : null,
        showHeartbeats,
      }),
    [
      queriedCompanies,
      runsByCompanyId,
      agentsByCompanyId,
      chatsByCompanyId,
      issuesById,
      commentsById,
      effectiveLimit,
      scope,
      selectedCompanyId,
      showHeartbeats,
    ],
  );

  const queuedMessages = useMemo(
    () =>
      buildQueuedMessageItems({
        companies: queriedCompanies,
        agentsByCompanyId,
        chatsByCompanyId,
        issuesById,
        queuedCommentsByIssueId,
        companyIdByIssueId,
      }),
    [
      queriedCompanies,
      agentsByCompanyId,
      chatsByCompanyId,
      issuesById,
      queuedCommentsByIssueId,
      companyIdByIssueId,
    ],
  );

  const doneView = useMemo(
    () =>
      buildDoneRunItems({
        companies: queriedCompanies,
        recentRunsByCompanyId,
        agentsByCompanyId,
        chatsByCompanyId,
        issuesById: allIssuesById,
        excludeRunIds: activeRunIds,
        scopeCompanyId: scope === "company" ? selectedCompanyId : null,
        showHeartbeats,
        limit: DONE_RUNS_DISPLAY_LIMIT,
      }),
    [
      queriedCompanies,
      recentRunsByCompanyId,
      agentsByCompanyId,
      chatsByCompanyId,
      allIssuesById,
      activeRunIds,
      scope,
      selectedCompanyId,
      showHeartbeats,
    ],
  );

  const hasLiveItems =
    view.running.length > 0 || view.queued.length > 0 || queuedMessages.length > 0;
  useEffect(() => {
    if (!hasLiveItems) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(interval);
  }, [hasLiveItems]);

  const invalidateQueueData = async (companyId: string, issueId?: string | null) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.liveRuns(companyId) }),
      queryClient.invalidateQueries({ queryKey: ["run-queue-recent-runs", companyId] }),
      ...(issueId
        ? [
            queryClient.invalidateQueries({ queryKey: ["run-queue-queued-comments", issueId] }),
            queryClient.invalidateQueries({ queryKey: queryKeys.issues.queuedComments(issueId) }),
          ]
        : []),
    ]);
  };

  const cancelMutation = useMutation({
    mutationFn: (item: QueueRunItem) => heartbeatsApi.cancel(item.id),
    onMutate: (item) => {
      setCancellingId(item.id);
    },
    onSuccess: async (_data, item) => {
      await invalidateQueueData(item.companyId, item.issueId);
      pushToast({
        title: item.status === "running" ? "Run stopped" : "Queued run cancelled",
        body: `${item.agentName} · ${itemHeadline(item)}`,
        tone: "success",
      });
    },
    onError: (error, item) => {
      pushToast({
        title: "Could not cancel run",
        body: error instanceof Error ? error.message : item.agentName,
        tone: "error",
      });
    },
    onSettled: () => {
      setCancellingId(null);
    },
  });

  // fork 31erGER: elevate a queued task to parallelizable (or back) so its run may
  // claim a slot alongside others up to the instance limit; unmarked tasks run alone.
  const parallelizableMutation = useMutation({
    mutationFn: (item: QueueRunItem) => {
      if (!item.issueId) throw new Error("Queued run has no task.");
      return issuesApi.update(item.issueId, { parallelizable: !item.parallelizable });
    },
    onMutate: (item) => {
      setTogglingParallelizableId(item.id);
    },
    onSuccess: async (_data, item) => {
      if (item.issueId) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.issues.detail(item.issueId) });
      }
      pushToast({
        title: item.parallelizable ? "Task no longer parallelizable" : "Task marked parallelizable",
        body: `${item.agentName} · ${itemHeadline(item)}`,
        tone: "success",
      });
    },
    onError: (error, item) => {
      pushToast({
        title: "Could not update parallelizable",
        body: error instanceof Error ? error.message : item.agentName,
        tone: "error",
      });
    },
    onSettled: () => {
      setTogglingParallelizableId(null);
    },
  });

  const steerMessageMutation = useMutation({
    mutationFn: (msg: QueuedMessageItem) => {
      if (!msg.targetRunId) throw new Error("No active run to steer.");
      return issuesApi.steerQueuedComment(msg.issueId, msg.commentId, {
        queueId: msg.queueId,
        targetRunId: msg.targetRunId,
        revision: msg.revision,
      });
    },
    onMutate: (msg) => setMessageBusyKey(`${msg.commentId}:steer`),
    onSuccess: async (_data, msg) => {
      await invalidateQueueData(msg.companyId, msg.issueId);
      pushToast({
        title: "Steering message delivered",
        body: msg.targetLabel,
        tone: "success",
      });
    },
    onError: (error, msg) => {
      pushToast({
        title: "Could not steer message",
        body: error instanceof Error ? error.message : msg.targetLabel,
        tone: "error",
      });
    },
    onSettled: () => setMessageBusyKey(null),
  });

  const sendNowMessageMutation = useMutation({
    mutationFn: (msg: QueuedMessageItem) =>
      issuesApi.interruptQueuedComments(msg.issueId, {
        queueId: msg.queueId,
        targetRunId: msg.targetRunId,
        revision: msg.revision,
      }),
    onMutate: (msg) => setMessageBusyKey(`${msg.commentId}:send`),
    onSuccess: async (_data, msg) => {
      await invalidateQueueData(msg.companyId, msg.issueId);
      pushToast({
        title: "Message promoted",
        body: msg.targetLabel,
        tone: "success",
      });
    },
    onError: (error, msg) => {
      pushToast({
        title: "Could not promote message",
        body: error instanceof Error ? error.message : msg.targetLabel,
        tone: "error",
      });
    },
    onSettled: () => setMessageBusyKey(null),
  });

  const discardMessageMutation = useMutation({
    mutationFn: (msg: QueuedMessageItem) =>
      issuesApi.discardQueuedComment(msg.issueId, msg.commentId, {
        queueId: msg.queueId,
        revision: msg.revision,
      }),
    onMutate: (msg) => setMessageBusyKey(`${msg.commentId}:discard`),
    onSuccess: async (_data, msg) => {
      await invalidateQueueData(msg.companyId, msg.issueId);
      pushToast({
        title: "Queued message discarded",
        body: msg.targetLabel,
        tone: "success",
      });
    },
    onError: (error, msg) => {
      pushToast({
        title: "Could not discard message",
        body: error instanceof Error ? error.message : msg.targetLabel,
        tone: "error",
      });
    },
    onSettled: () => setMessageBusyKey(null),
  });

  const pauseMutation = useMutation({
    mutationFn: (patch: UpdateRunQueuePause) => instanceSettingsApi.updateRunQueuePause(patch),
    onSuccess: async (nextStatus, patch) => {
      queryClient.setQueryData(queryKeys.instance.runQueuePause, nextStatus);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.instance.generalSettings }),
        ...queriedCompanies.map((company) =>
          queryClient.invalidateQueries({ queryKey: queryKeys.liveRuns(company.id) }),
        ),
      ]);
      if (patch.paused === true) {
        pushToast({
          title:
            nextStatus.state === "paused"
              ? "Execution paused"
              : nextStatus.mode === "after_tool_call"
                ? "Pausing after current tool call…"
                : "Pausing after current task…",
          body:
            nextStatus.state === "paused"
              ? "Queued runs and new messages are held until you press Play."
              : "Waiting for active work to reach the pause point.",
          tone: "info",
        });
      } else if (patch.paused === false) {
        pushToast({
          title: "Execution resumed",
          body: "Paperclip is working normally again.",
          tone: "success",
        });
      } else if (patch.mode) {
        pushToast({
          title: "Pause behavior updated",
          body:
            patch.mode === "after_tool_call"
              ? "Agents will pause right after the current tool call."
              : "Active tasks will finish and the next message will be held.",
          tone: "info",
        });
      }
    },
    onError: (error) => {
      pushToast({
        title: "Could not update pause state",
        body: error instanceof Error ? error.message : "Request failed",
        tone: "error",
      });
    },
  });

  const handleTogglePause = (nextPaused: boolean) => {
    pauseMutation.mutate({ paused: nextPaused });
  };

  const handleSelectPauseMode = (nextMode: RunQueuePauseMode) => {
    if (nextMode === pauseStatus.mode) return;
    pauseMutation.mutate({ mode: nextMode });
  };

  const isRefreshing =
    liveRunQueries.some((query) => query.isFetching) ||
    queuedCommentQueries.some((query) => query.isFetching) ||
    recentRunQueries.some((query) => query.isFetching);
  const isInitialLoading =
    queriedCompanies.length > 0 &&
    liveRunQueries.every((query) => query.isPending);

  const handleRefresh = () => {
    for (const query of liveRunQueries) void query.refetch();
    for (const query of recentRunQueries) void query.refetch();
    for (const query of queuedCommentQueries) void query.refetch();
    for (const query of triggerCommentQueries) void query.refetch();
    void generalSettings.refetch();
    void pauseStatusQuery.refetch();
  };

  const showCompanyBadges = scope === "all" && activeCompanies.length > 1;
  const capacityLabel =
    effectiveLimit === null
      ? "Unlimited parallel runs"
      : effectiveLimit === 1
        ? "1 permanent slot"
        : `1 permanent slot + ${effectiveLimit - 1} parallel ${effectiveLimit - 1 === 1 ? "slot" : "slots"}`;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2.5">
            <ListOrdered className="size-5 text-muted-foreground" aria-hidden="true" />
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Run Queue
            </h1>
            <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
              {capacityLabel}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Live view of active inference slots, pending messages, and queued runs with full metadata
            {activeCompanies.length > 1 ? " across all companies." : "."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeCompanies.length > 1 && selectedCompany ? (
            <div
              role="group"
              aria-label="Queue company scope"
              className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5"
            >
              <button
                type="button"
                onClick={() => setScope("all")}
                aria-pressed={scope === "all"}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  scope === "all"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                All companies ({activeCompanies.length})
              </button>
              <button
                type="button"
                onClick={() => setScope("company")}
                aria-pressed={scope === "company"}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  scope === "company"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {selectedCompany.name}
              </button>
            </div>
          ) : null}

          {/* fork 31erGER: toggle visibility of standalone/scheduled heartbeat runs */}
          <label
            htmlFor="queue-show-heartbeats-toggle"
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
          >
            <Activity className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>Heartbeats</span>
            {view.totalHeartbeatCount > 0 ? (
              <Badge
                variant="secondary"
                data-testid="queue-heartbeats-count"
                className="px-1.5 text-(length:--text-micro) tabular-nums"
              >
                {view.totalHeartbeatCount}
              </Badge>
            ) : null}
            <ToggleSwitch
              id="queue-show-heartbeats-toggle"
              checked={showHeartbeats}
              onCheckedChange={handleToggleShowHeartbeats}
              aria-label="Show heartbeats"
              data-testid="queue-toggle-heartbeats"
            />
          </label>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setExpandAllMeta((prev) => !prev)}
            data-testid="queue-toggle-all-metadata"
          >
            {expandAllMeta ? "Hide all metadata" : "Show all metadata"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw className={cn("size-3.5", isRefreshing && "motion-safe:animate-spin")} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
          <RunQueuePauseControl
            status={pauseStatus}
            disabled={pauseMutation.isPending}
            onTogglePause={handleTogglePause}
            onSelectMode={handleSelectPauseMode}
          />
          <Button asChild variant="outline" size="sm">
            <Link to="/company/settings">
              <Settings className="size-3.5" aria-hidden="true" />
              <span>Queue settings</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* fork 31erGER: pause status banner when pausing or paused */}
      {pauseStatus.state !== "running" ? (
        <div
          role="status"
          data-testid="queue-pause-banner"
          data-pause-state={pauseStatus.state}
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            pauseStatus.state === "paused"
              ? "border-(--status-agent-paused) bg-(--status-agent-paused)/15 text-foreground"
              : "border-(--status-agent-paused)/60 bg-(--status-agent-paused)/10 text-foreground",
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            {pauseStatus.state === "pausing" ? (
              <Loader2
                className="size-4 shrink-0 motion-safe:animate-spin text-(--status-agent-paused)"
                aria-hidden="true"
              />
            ) : (
              <Pause
                className="size-4 shrink-0 text-(--status-agent-paused)"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0">
              <div className="font-medium">
                {pauseStatus.state === "pausing"
                  ? "Waiting for pause to kick in…"
                  : "Execution is paused"}
              </div>
              <p className="text-xs text-muted-foreground">
                {pauseStatus.state === "pausing"
                  ? pauseStatus.mode === "after_tool_call"
                    ? `Waiting for ${pauseStatus.waitingRunCount} active ${pauseStatus.waitingRunCount === 1 ? "run" : "runs"} to finish the current tool call. No new tasks or messages will start.`
                    : `Waiting for ${pauseStatus.waitingRunCount} active ${pauseStatus.waitingRunCount === 1 ? "task" : "tasks"} to finish. Queued runs and next messages are held.`
                  : pauseStatus.pausedRunIds.length > 0
                    ? `${pauseStatus.pausedRunIds.length} active ${pauseStatus.pausedRunIds.length === 1 ? "agent is" : "agents are"} waiting after a tool call. Queued runs and new messages are held until you press Play.`
                    : "All queued runs and new messages are held across companies until you press Play."}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pauseMutation.isPending}
            onClick={() => handleTogglePause(false)}
            data-testid="queue-pause-banner-resume"
            className="gap-1.5 border-(--status-agent-paused)/60"
          >
            <Play className="size-3.5 fill-current" aria-hidden="true" />
            <span>{pauseStatus.state === "pausing" ? "Cancel pause" : "Play"}</span>
          </Button>
        </div>
      ) : null}

      {/* Summary metrics bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="text-xs text-muted-foreground">Running now</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="queue-running-count"
              className="text-2xl font-semibold tabular-nums text-foreground"
            >
              {view.running.length}
            </span>
            <span className="text-xs text-muted-foreground">
              {view.effectiveLimit !== null ? `of ${view.effectiveLimit} max` : "active"}
            </span>
          </div>
          {view.hiddenRunningHeartbeatCount > 0 ? (
            <div
              data-testid="queue-running-hidden-heartbeats"
              className="mt-0.5 text-xs text-muted-foreground"
            >
              +{view.hiddenRunningHeartbeatCount}{" "}
              {view.hiddenRunningHeartbeatCount === 1 ? "heartbeat" : "heartbeats"} hidden
            </div>
          ) : null}
        </div>
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="text-xs text-muted-foreground">Queued messages</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="queue-messages-count"
              className="text-2xl font-semibold tabular-nums text-foreground"
            >
              {queuedMessages.length}
            </span>
            <span className="text-xs text-muted-foreground">
              {queuedMessages.length === 1 ? "message" : "messages"}
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="text-xs text-muted-foreground">Queued runs</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="queue-waiting-count"
              className="text-2xl font-semibold tabular-nums text-foreground"
            >
              {view.queued.length}
            </span>
            <span className="text-xs text-muted-foreground">
              {view.queued.length === 1 ? "run waiting" : "runs waiting"}
            </span>
          </div>
          {view.hiddenQueuedHeartbeatCount > 0 ? (
            <div
              data-testid="queue-waiting-hidden-heartbeats"
              className="mt-0.5 text-xs text-muted-foreground"
            >
              +{view.hiddenQueuedHeartbeatCount}{" "}
              {view.hiddenQueuedHeartbeatCount === 1 ? "heartbeat" : "heartbeats"} hidden
            </div>
          ) : null}
        </div>
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="text-xs text-muted-foreground">Dispatch order</div>
          <div className="mt-1 text-sm font-medium text-foreground">
            Coordinator → Board → Tasks
          </div>
          <div className="text-xs text-muted-foreground">FIFO within each tier</div>
        </div>
      </div>

      {/* Visual Inference Slots */}
      <section aria-label="Inference slots" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Active Inference Slots
          </h2>
          {view.effectiveLimit !== null || view.hiddenRunningHeartbeatCount > 0 ? (
            <span className="text-xs text-muted-foreground">
              {[
                view.effectiveLimit !== null
                  ? view.effectiveLimit === 1
                    ? "Permanent slot: 1 · Parallel slots: 0"
                    : `Permanent slot: 1 · Parallel slots: ${view.effectiveLimit - 1}`
                  : null,
                view.hiddenRunningHeartbeatCount > 0
                  ? `${view.hiddenRunningHeartbeatCount} ${view.hiddenRunningHeartbeatCount === 1 ? "heartbeat" : "heartbeats"} hidden`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : null}
        </div>

        {isInitialLoading ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="h-32 rounded-xl border border-border bg-muted/20 motion-safe:animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div
            data-testid="queue-slots-grid"
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            {view.slots.map((slot) => (
              <SlotCard
                key={slot.key}
                slot={slot}
                showCompanyBadge={showCompanyBadges}
                nowMs={nowMs}
                expanded={slot.item ? isMetaExpanded(`run:${slot.item.id}`) : false}
                onToggleExpand={() => slot.item && toggleMetaExpanded(`run:${slot.item.id}`)}
                cancellingId={cancellingId}
                onCancel={(item) => cancelMutation.mutate(item)}
                isPausedAtGate={Boolean(slot.item && pausedRunIdSet.has(slot.item.id))}
                togglingParallelizableId={togglingParallelizableId}
                onToggleParallelizable={(target) => parallelizableMutation.mutate(target)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Queued Messages Section */}
      <section aria-label="Queued messages" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Queued Messages ({queuedMessages.length})
          </h2>
          <span className="text-xs text-muted-foreground">
            Pending chat & task messages waiting for steering or delivery
          </span>
        </div>

        {queuedMessages.length === 0 ? (
          <div
            data-testid="queue-messages-empty"
            className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-muted/10 px-4 py-4 text-xs text-muted-foreground"
          >
            <MessageSquareText className="size-4 shrink-0" aria-hidden="true" />
            <span>No pending chat or task messages are waiting in steering queues right now.</span>
          </div>
        ) : (
          <div data-testid="queue-messages-list" className="flex flex-col gap-2.5">
            {queuedMessages.map((msg) => (
              <QueuedMessageCard
                key={msg.commentId}
                msg={msg}
                showCompanyBadge={showCompanyBadges}
                nowMs={nowMs}
                expanded={isMetaExpanded(`msg:${msg.commentId}`)}
                onToggleExpand={() => toggleMetaExpanded(`msg:${msg.commentId}`)}
                busyKey={messageBusyKey}
                onSteer={(target) => steerMessageMutation.mutate(target)}
                onSendNow={(target) => sendNowMessageMutation.mutate(target)}
                onDiscard={(target) => discardMessageMutation.mutate(target)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Pipeline connector */}
      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <div className="h-px flex-1 bg-border" />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/30 px-3 py-1 font-medium">
          <ArrowDown className="size-3.5" />
          <span>
            {pauseStatus.state !== "running"
              ? pauseStatus.state === "pausing"
                ? "Pausing queue · new runs held"
                : "Execution paused · press Play to resume queued runs"
              : view.queued.length > 0
                ? `${view.queued.length} queued ${view.queued.length === 1 ? "run" : "runs"}${view.hiddenQueuedHeartbeatCount > 0 ? ` (+${view.hiddenQueuedHeartbeatCount} ${view.hiddenQueuedHeartbeatCount === 1 ? "heartbeat" : "heartbeats"} hidden)` : ""} · next free slot picks #1`
                : view.hiddenQueuedHeartbeatCount > 0
                  ? `${view.hiddenQueuedHeartbeatCount} queued ${view.hiddenQueuedHeartbeatCount === 1 ? "heartbeat" : "heartbeats"} hidden`
                  : "Run queue clear"}
          </span>
        </span>
        <div className="h-px flex-1 bg-border" />
      </div>

      {/* Ordered Waiting Run Queue & Completed Run Log */}
      <section aria-label="Waiting queue" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            data-testid="queue-waiting-heading"
            className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
          >
            Waiting Run Queue ({view.queued.length}
            {!showHeartbeats ? " · filtered" : ""})
          </h2>
          {view.queued.length > 0 || view.hiddenQueuedHeartbeatCount > 0 ? (
            <span className="text-xs text-muted-foreground">
              {[
                view.queued.length > 0 ? "Latest first · #1 runs next" : null,
                view.hiddenQueuedHeartbeatCount > 0
                  ? `${view.hiddenQueuedHeartbeatCount} ${view.hiddenQueuedHeartbeatCount === 1 ? "heartbeat" : "heartbeats"} hidden`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          ) : null}
        </div>

        {view.queued.length === 0 ? (
          <div
            data-testid="queue-empty-state"
            className={cn(
              "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/10 px-6 text-center",
              doneView.items.length > 0 ? "py-6" : "py-10",
            )}
          >
            <CheckCircle2 className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">
              {view.hiddenQueuedHeartbeatCount > 0
                ? "No non-heartbeat runs waiting in queue"
                : "No runs waiting in queue"}
            </p>
            <p className="max-w-md text-xs text-muted-foreground">
              {view.hiddenQueuedHeartbeatCount > 0
                ? `${view.hiddenQueuedHeartbeatCount} queued ${view.hiddenQueuedHeartbeatCount === 1 ? "heartbeat is" : "heartbeats are"} currently hidden.`
                : view.running.length > 0 || view.hiddenRunningHeartbeatCount > 0
                  ? "Active inference slots are currently executing. Any new tasks will line up here in priority order."
                  : "All inference slots are free. New chats and tasks will start immediately."}
            </p>
            {view.hiddenQueuedHeartbeatCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleToggleShowHeartbeats(true)}
                data-testid="queue-empty-show-heartbeats"
                className="mt-1"
              >
                Show heartbeats
              </Button>
            ) : null}
          </div>
        ) : (
          <div data-testid="queue-waiting-list" className="flex flex-col gap-2">
            {view.queued.map((item) => (
              <QueuedRow
                key={item.id}
                item={item}
                showCompanyBadge={showCompanyBadges}
                nowMs={nowMs}
                expanded={isMetaExpanded(`run:${item.id}`)}
                onToggleExpand={() => toggleMetaExpanded(`run:${item.id}`)}
                cancellingId={cancellingId}
                onCancel={(target) => cancelMutation.mutate(target)}
                togglingParallelizableId={togglingParallelizableId}
                onToggleParallelizable={(target) => parallelizableMutation.mutate(target)}
              />
            ))}
          </div>
        )}

        {/* fork 31erGER: dividing line splitting waiting todos above from completed runs below */}
        <div
          role="separator"
          aria-label="Completed runs"
          data-testid="queue-done-divider"
          className="my-2 flex items-center gap-3 text-xs text-muted-foreground"
        >
          <div className="h-px flex-1 bg-border" />
          <span
            data-testid="queue-done-heading"
            className="inline-flex items-center gap-1.5 font-medium uppercase tracking-wide text-muted-foreground"
          >
            <History className="size-3.5" aria-hidden="true" />
            <span>
              Done ({doneView.items.length}
              {!showHeartbeats ? " · filtered" : ""})
            </span>
          </span>
          <div className="h-px flex-1 bg-border" />
        </div>

        {doneView.items.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Most recently finished first · click any item to inspect</span>
              {doneView.hiddenDoneHeartbeatCount > 0 ? (
                <span data-testid="queue-done-hidden-heartbeats">
                  {doneView.hiddenDoneHeartbeatCount}{" "}
                  {doneView.hiddenDoneHeartbeatCount === 1 ? "heartbeat" : "heartbeats"} hidden
                </span>
              ) : null}
            </div>
            <div data-testid="queue-done-list" className="flex flex-col gap-2">
              {doneView.items.map((item) => (
                <DoneQueueRow
                  key={item.id}
                  item={item}
                  showCompanyBadge={showCompanyBadges}
                />
              ))}
            </div>
          </>
        ) : doneView.hiddenDoneHeartbeatCount > 0 ? (
          <div
            data-testid="queue-done-empty"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border/60 bg-muted/10 px-4 py-3 text-xs text-muted-foreground"
          >
            <span>
              {doneView.hiddenDoneHeartbeatCount} completed{" "}
              {doneView.hiddenDoneHeartbeatCount === 1 ? "heartbeat is" : "heartbeats are"} currently hidden.
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => handleToggleShowHeartbeats(true)}
              data-testid="queue-done-show-heartbeats"
            >
              Show heartbeats
            </Button>
          </div>
        ) : (
          <div
            data-testid="queue-done-empty"
            className="rounded-xl border border-dashed border-border/60 bg-muted/10 px-4 py-3 text-center text-xs text-muted-foreground"
          >
            No recently finished runs yet.
          </div>
        )}
      </section>
    </div>
  );
}
