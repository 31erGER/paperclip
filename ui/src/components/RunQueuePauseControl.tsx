// fork 31erGER: 3-state Run Queue Pause / Play split button with mode selector.
// Shows clearly when Paperclip is working normally, waiting for pause to kick in,
// or currently paused, and lets the operator choose between pausing right after
// the current tool call (preferred) or letting the current task finish first.
import { ChevronDown, Loader2, Pause, Play } from "lucide-react";
import type {
  RunQueueExecutionState,
  RunQueuePauseMode,
  RunQueuePauseStatus,
} from "@paperclipai/shared";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export const PAUSE_MODE_OPTIONS: ReadonlyArray<{
  value: RunQueuePauseMode;
  label: string;
  badge?: string;
  description: string;
}> = [
  {
    value: "after_tool_call",
    label: "Wait after current tool call",
    badge: "Preferred",
    description:
      "Finishes the current tool call, then holds the agent before the next step. Queued runs and new messages wait.",
  },
  {
    value: "after_task",
    label: "Finish current task, hold next",
    description:
      "Lets active tasks complete normally; holds queued runs and next messages until you press Play.",
  },
];

function stateSummaryText(state: RunQueueExecutionState, mode: RunQueuePauseMode): string {
  if (state === "paused") {
    return "Execution is paused until you press Play.";
  }
  if (state === "pausing") {
    return mode === "after_tool_call"
      ? "Waiting for the current tool call to finish…"
      : "Waiting for the current task to finish…";
  }
  return "Paperclip is working normally.";
}

export function RunQueuePauseControl({
  status,
  disabled,
  onTogglePause,
  onSelectMode,
}: {
  status: RunQueuePauseStatus;
  disabled: boolean;
  onTogglePause: (nextPaused: boolean) => void;
  onSelectMode: (mode: RunQueuePauseMode) => void;
}) {
  const { state, mode } = status;
  const isPausing = state === "pausing";
  const isPaused = state === "paused";
  const nextPaused = state === "running";

  const stateButtonClasses = isPaused
    ? "border-(--status-agent-paused) bg-(--status-agent-paused)/15 text-foreground hover:bg-(--status-agent-paused)/25"
    : isPausing
      ? "border-(--status-agent-paused)/60 bg-(--status-agent-paused)/10 text-(--status-agent-paused) hover:bg-(--status-agent-paused)/15"
      : "";

  const ariaLabel = isPaused
    ? "Execution is paused. Press Play to resume."
    : isPausing
      ? "Waiting for pause to kick in. Click to resume normal execution."
      : "Paperclip is working normally. Click to pause execution.";

  return (
    <div
      className="inline-flex items-center"
      data-testid="queue-pause-control"
      data-pause-state={state}
      data-pause-mode={mode}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => onTogglePause(nextPaused)}
        aria-label={ariaLabel}
        title={stateSummaryText(state, mode)}
        data-testid="queue-pause-toggle"
        data-pause-state={state}
        className={cn("rounded-r-none gap-1.5", stateButtonClasses)}
      >
        {isPaused ? (
          <>
            <span
              className="size-2 shrink-0 rounded-full bg-(--status-agent-paused)"
              aria-hidden="true"
            />
            <Play className="size-3.5 shrink-0 fill-current" aria-hidden="true" />
            <span>Paused · Play</span>
          </>
        ) : isPausing ? (
          <>
            <Loader2
              className="size-3.5 shrink-0 motion-safe:animate-spin text-(--status-agent-paused)"
              aria-hidden="true"
            />
            <span>Pausing…</span>
          </>
        ) : (
          <>
            <span
              className="size-2 shrink-0 rounded-full bg-(--status-agent-running)"
              aria-hidden="true"
            />
            <Pause className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Working · Pause</span>
          </>
        )}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            aria-label="Choose pause behavior"
            title="Choose pause behavior"
            data-testid="queue-pause-mode-trigger"
            className={cn("rounded-l-none border-l-0 px-2", stateButtonClasses)}
          >
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <div className="px-2 py-1.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  state === "running"
                    ? "bg-(--status-agent-running)"
                    : "bg-(--status-agent-paused)",
                )}
                aria-hidden="true"
              />
              <span>
                {state === "running"
                  ? "Working normally"
                  : state === "pausing"
                    ? "Waiting for pause to kick in"
                    : "Execution paused"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {stateSummaryText(state, mode)}
            </p>
          </div>

          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            Pause behavior
          </DropdownMenuLabel>

          <DropdownMenuRadioGroup
            value={mode}
            onValueChange={(value) => {
              if (value === "after_tool_call" || value === "after_task") {
                onSelectMode(value);
              }
            }}
          >
            {PAUSE_MODE_OPTIONS.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                data-testid={`queue-pause-mode-${option.value}`}
                className="items-start py-2"
              >
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <span>{option.label}</span>
                    {option.badge ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-(length:--text-micro) font-normal text-muted-foreground">
                        {option.badge}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-xs leading-snug text-muted-foreground">
                    {option.description}
                  </span>
                </div>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
