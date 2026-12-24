// fork 31erGER: mini global Run Queue peek for the sidebar — all companies'
// slots (1 permanent + parallel, from the effective concurrency limit) plus a
// compressed queued list with a parallelizable toggle and a jump link per row.
// Replaces the single-company "Active now" box; data comes from the same
// buildRunQueueView the /queue page uses, just without scope.
import { useMemo, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Cpu, Hourglass, Zap } from "lucide-react";
import {
  effectiveMaxConcurrentAgentRuns,
  type Agent,
  type Company,
  type Issue,
} from "@paperclipai/shared";
import { agentChatsApi } from "@/api/agentChats";
import { agentsApi } from "@/api/agents";
import { heartbeatsApi, type LiveRunForIssue } from "@/api/heartbeats";
import { instanceSettingsApi } from "@/api/instanceSettings";
import { issuesApi } from "@/api/issues";
import { AgentStatusDot } from "@/components/AgentStatusIndicator";
import { useCompany } from "@/context/CompanyContext";
import { useToastActions } from "@/context/ToastContext";
import { useDeploymentProfile } from "@/hooks/useDeploymentProfile";
import { queryKeys } from "@/lib/queryKeys";
import {
  buildRunQueueView,
  type QueueRunItem,
  type VisualQueueSlot,
} from "@/lib/run-queue-view";
import { Link } from "@/lib/router";
import { cn } from "@/lib/utils";

const MAX_VISIBLE_QUEUED = 5;
const MAX_REFERENCED_ISSUES = 30;

function SlotChip({ slot }: { slot: VisualQueueSlot }) {
  const item = slot.item;
  const isParallel = slot.kind === "parallel";

  if (!item) {
    return (
      <div
        data-testid={`queue-peek-slot-${slot.key}`}
        data-slot-state="available"
        className="flex items-center gap-1.5 rounded-md border border-dashed border-border/70 px-2 py-1 text-xs text-muted-foreground"
      >
        {isParallel ? (
          <Zap className="size-3 shrink-0" aria-hidden="true" />
        ) : (
          <Cpu className="size-3 shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 truncate">{slot.label}</span>
        <span className="shrink-0 text-(length:--text-micro)">Available</span>
      </div>
    );
  }

  return (
    <Link
      to={item.href}
      data-testid={`queue-peek-slot-${slot.key}`}
      data-slot-state="occupied"
      title={`Jump to ${item.agentName} (${item.location})`}
      className="flex min-w-0 items-center gap-1.5 rounded-md border border-border/70 bg-background/60 px-2 py-1 text-xs text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <AgentStatusDot status="running" size="xs" />
      <span className="min-w-0 flex-1 truncate font-medium">{item.agentName}</span>
      <span className="shrink-0 text-(length:--text-micro) text-muted-foreground">
        {item.companyPrefix}
      </span>
      <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

function QueuedRow({
  item,
  toggling,
  onToggleParallelizable,
}: {
  item: QueueRunItem;
  toggling: boolean;
  onToggleParallelizable: (item: QueueRunItem) => void;
}) {
  const headline = item.issueIdentifier ?? item.issueTitle ?? "Run";
  return (
    <div
      data-testid={`queue-peek-item-${item.id}`}
      className="flex min-w-0 flex-col gap-1 rounded-md px-1.5 py-1.5 text-xs text-foreground"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 tabular-nums text-(length:--text-micro) text-muted-foreground">
          #{item.queuePosition ?? "–"}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{item.agentName}</span>
          <span className="text-muted-foreground"> · {headline}</span>
        </span>
        <span className="shrink-0 text-(length:--text-micro) text-muted-foreground">
          {item.companyPrefix}
        </span>
      </div>
      <div
        data-testid={`queue-peek-item-actions-${item.id}`}
        className="flex min-w-0 items-center gap-1.5"
      >
      {item.issueId ? (
        <button
          type="button"
          data-testid={`queue-peek-parallelizable-${item.id}`}
          aria-pressed={item.parallelizable}
          aria-label={
            item.parallelizable
              ? `Remove parallelizable from ${headline}`
              : `Mark ${headline} parallelizable`
          }
          disabled={toggling}
          onClick={() => onToggleParallelizable(item)}
          className={cn(
            "min-w-0 flex-1 truncate rounded-md border px-1.5 py-0.5 text-(length:--text-micro) font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            item.parallelizable
              ? "border-border bg-muted text-foreground"
              : "border-border/70 text-muted-foreground hover:text-foreground",
          )}
        >
          {toggling ? "…" : item.parallelizable ? "Parallelizable ✓" : "Parallelize"}
        </button>
      ) : null}
      <Link
        to={item.href}
        data-testid={`queue-peek-jump-${item.id}`}
        aria-label={`Jump to ${item.agentName} (${item.location})`}
        className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border px-1.5 py-0.5 text-(length:--text-micro) font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span>Jump</span>
        <ArrowUpRight className="size-3" aria-hidden="true" />
      </Link>
      </div>
    </div>
  );
}

export function SidebarQueuePeek() {
  const { companies } = useCompany();
  const { profile } = useDeploymentProfile();
  const { pushToast } = useToastActions();
  const queryClient = useQueryClient();
  const [togglingParallelizableId, setTogglingParallelizableId] = useState<string | null>(null);

  const activeCompanies = useMemo(
    () => companies.filter((company) => company.status !== "archived"),
    [companies],
  );

  const generalSettings = useQuery({
    queryKey: queryKeys.instance.generalSettings,
    queryFn: () => instanceSettingsApi.getGeneral(),
    staleTime: 30_000,
  });

  const effectiveLimit = useMemo(
    () =>
      effectiveMaxConcurrentAgentRuns(
        generalSettings.data?.maxConcurrentAgentRuns ?? null,
        profile,
      ),
    [generalSettings.data?.maxConcurrentAgentRuns, profile],
  );

  const liveRunQueries = useQueries({
    queries: activeCompanies.map((company) => ({
      queryKey: queryKeys.liveRuns(company.id),
      queryFn: () => heartbeatsApi.liveRunsForCompany(company.id, { limit: 50 }),
      // fork 31erGER: 2s poll — backstop on top of the event-sourced live-runs cache.
      refetchInterval: 2_000,
    })),
  });

  const agentQueries = useQueries({
    queries: activeCompanies.map((company) => ({
      queryKey: queryKeys.agents.list(company.id),
      queryFn: () => agentsApi.list(company.id),
      staleTime: 30_000,
    })),
  });

  const chatQueries = useQueries({
    queries: activeCompanies.map((company) => ({
      queryKey: ["run-queue-chats", company.id] as const,
      queryFn: () => agentChatsApi.list(company.id).catch(() => [] as Issue[]),
      staleTime: 30_000,
    })),
  });

  const runsByCompanyId = useMemo(() => {
    const map = new Map<string, readonly LiveRunForIssue[]>();
    activeCompanies.forEach((company, idx) => {
      const data = liveRunQueries[idx]?.data;
      if (data) map.set(company.id, data);
    });
    return map;
  }, [activeCompanies, liveRunQueries]);

  const agentsByCompanyId = useMemo(() => {
    const map = new Map<string, readonly Agent[]>();
    activeCompanies.forEach((company, idx) => {
      const data = agentQueries[idx]?.data;
      if (data) map.set(company.id, data);
    });
    return map;
  }, [activeCompanies, agentQueries]);

  const chatsByCompanyId = useMemo(() => {
    const map = new Map<string, readonly Pick<Issue, "id" | "conversationAgentId">[]>();
    activeCompanies.forEach((company, idx) => {
      const data = chatQueries[idx]?.data;
      if (data) map.set(company.id, data);
    });
    return map;
  }, [activeCompanies, chatQueries]);

  // Issue details only for task runs (not chats) so parallelizable/title resolve.
  const referencedIssueIds = useMemo(() => {
    const chatIssueIds = new Set<string>();
    for (const chats of chatsByCompanyId.values()) {
      for (const chat of chats) chatIssueIds.add(chat.id);
    }
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const runs of runsByCompanyId.values()) {
      for (const run of runs) {
        if (!run.issueId || chatIssueIds.has(run.issueId) || seen.has(run.issueId)) continue;
        seen.add(run.issueId);
        ids.push(run.issueId);
        if (ids.length >= MAX_REFERENCED_ISSUES) return ids;
      }
    }
    return ids;
  }, [runsByCompanyId, chatsByCompanyId]);

  const issueQueries = useQueries({
    queries: referencedIssueIds.map((issueId) => ({
      queryKey: queryKeys.issues.detail(issueId),
      queryFn: () => issuesApi.get(issueId),
      staleTime: 30_000,
    })),
  });

  const issuesById = useMemo(() => {
    const map = new Map<
      string,
      Pick<Issue, "id" | "companyId" | "identifier" | "title" | "assigneeAgentId" | "parallelizable">
    >();
    for (const query of issueQueries) {
      if (query.data) map.set(query.data.id, query.data);
    }
    return map;
  }, [issueQueries]);

  const view = useMemo(
    () =>
      buildRunQueueView({
        companies: activeCompanies as readonly Pick<Company, "id" | "name" | "issuePrefix">[],
        runsByCompanyId,
        agentsByCompanyId,
        chatsByCompanyId,
        issuesById,
        effectiveLimit,
        showHeartbeats: true,
      }),
    [activeCompanies, runsByCompanyId, agentsByCompanyId, chatsByCompanyId, issuesById, effectiveLimit],
  );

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
      await queryClient.invalidateQueries({ queryKey: ["live-runs"] });
      pushToast({
        title: item.parallelizable ? "Task no longer parallelizable" : "Task marked parallelizable",
        body: `${item.agentName} · ${item.issueIdentifier ?? item.issueTitle ?? "task"}`,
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

  const isLoading =
    generalSettings.isPending || liveRunQueries.some((query) => query.isPending);

  if (activeCompanies.length === 0 || isLoading) return null;

  const visibleQueued = view.queued.slice(0, MAX_VISIBLE_QUEUED);
  const hiddenQueuedCount = view.queued.length - visibleQueued.length;

  return (
    <div
      data-testid="sidebar-queue-peek"
      className="mx-2 mt-1 flex flex-col gap-1.5 rounded-lg border border-border/70 bg-muted/25 px-2.5 py-2"
    >
      <div className="flex items-center justify-between gap-2 text-(length:--text-micro) text-muted-foreground">
        <span className="font-medium uppercase tracking-wider">Queue</span>
        <Link
          to="/queue"
          data-testid="queue-peek-view-all"
          className="tabular-nums underline-offset-2 hover:text-foreground hover:underline"
        >
          {view.queued.length > 0 ? `${view.queued.length} queued` : "View queue"}
        </Link>
      </div>

      <div className="flex flex-col gap-1">
        {view.slots.map((slot) => (
          <SlotChip key={slot.key} slot={slot} />
        ))}
      </div>

      <div className="flex flex-col gap-0.5 border-t border-border/60 pt-1.5">
        <div className="flex items-center gap-1.5 px-1 text-(length:--text-micro) text-muted-foreground">
          <Hourglass className="size-3 shrink-0" aria-hidden="true" />
          <span className="font-medium uppercase tracking-wider">Queued</span>
        </div>
        {view.queued.length > 0 ? (
          <>
            {visibleQueued.map((item) => (
              <QueuedRow
                key={item.id}
                item={item}
                toggling={togglingParallelizableId === item.id}
                onToggleParallelizable={(queuedItem) => parallelizableMutation.mutate(queuedItem)}
              />
            ))}
            {hiddenQueuedCount > 0 ? (
              <Link
                to="/queue"
                data-testid="queue-peek-more"
                className="px-1.5 py-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                +{hiddenQueuedCount} more
              </Link>
            ) : null}
          </>
        ) : (
          <div
            data-testid="queue-peek-queued-empty"
            className="px-1 py-1 text-xs text-muted-foreground"
          >
            No queued tasks
          </div>
        )}
      </div>
    </div>
  );
}