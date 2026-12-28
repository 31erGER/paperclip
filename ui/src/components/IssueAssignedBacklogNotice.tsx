import { uiStyle } from "@/lib/ui-refresh";
import { Flag } from "lucide-react";
import type { Agent } from "@paperclipai/shared";
import { Button } from "@/components/ui/button";

/** Shared parked-indicator copy: single source for header + properties. */
export const PARKED_BACKLOG_COPY =
  "Parked in Backlog — edits save here and nobody is woken. Only changing the status starts work.";

export const PARKED_BACKLOG_RESUME_LABEL = "Resume — move to To do";

interface IssueAssignedBacklogNoticeProps {
  issueStatus: string;
  assigneeAgent: Agent | null;
  assigneeUserId?: string | null;
  onResume?: () => void;
  resuming?: boolean;
  /**
   * "thread": assignee-specific notice shown in the chat thread (requires an
   * assignee, keeps the comments exception and the resume action).
   * "parked": generic parked indicator for the header / properties, shown
   * regardless of whether an assignee is set.
   */
  variant?: "thread" | "parked";
}

export function IssueAssignedBacklogNotice({
  issueStatus,
  assigneeAgent,
  assigneeUserId,
  onResume,
  resuming,
  variant = "thread",
}: IssueAssignedBacklogNoticeProps) {
  if (issueStatus !== "backlog") return null;
  if (variant === "thread" && !assigneeAgent && !assigneeUserId) return null;

  const assigneeLabel = assigneeAgent?.name ?? "the assignee";

  return (
    <div
      data-testid="issue-assigned-backlog-notice"
      data-issue-status={issueStatus}
      className={`rounded-md border ${variant === "thread" ? "mb-3" : ""} ${uiStyle("border-amber-300/70 bg-amber-50/90 px-3 py-2.5 text-sm text-amber-950 shadow-sm dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100", "border-warning/50 bg-warning-surface px-3 py-2.5 text-sm text-warning shadow-sm")}`}
    >
      <div className="flex items-start gap-2">
        <Flag className={uiStyle("mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300", "mt-0.5 h-4 w-4 shrink-0 text-warning")} />
        <div className="min-w-0 flex-1 space-y-1.5">
          {variant === "parked" ? (
            <p className="leading-5">{PARKED_BACKLOG_COPY}</p>
          ) : (
            <>
              <p className="leading-5">
                <span className="font-medium">Parked</span> —{" "}
                <span className="font-medium">{assigneeLabel}</span> will not be asked to work on this until status changes to To do or In progress.
              </p>
              {assigneeAgent ? (
                <p className={uiStyle("text-xs leading-5 text-amber-800 dark:text-amber-200", "text-xs leading-5 text-warning")}>
                  Comments still notify the assignee for questions or triage. Leave this parked only if the work is intentionally on hold.
                </p>
              ) : null}
            </>
          )}
          {onResume ? (
            <div className="pt-0.5">
              <Button
                size="sm"
                variant="outline"
                className={uiStyle("h-7 border-amber-400/70 bg-background/80 text-amber-950 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-background/40 dark:text-amber-100 dark:hover:bg-amber-500/15", "h-7 border-warning/50 bg-background/80 text-warning hover:bg-warning/15 dark:bg-background/40")}
                onClick={onResume}
                disabled={resuming}
                data-testid="issue-assigned-backlog-resume"
              >
                {resuming ? "Resuming…" : PARKED_BACKLOG_RESUME_LABEL}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}