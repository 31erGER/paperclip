import { useEffect, useState } from "react";
import { ISSUE_PRIORITIES, type Agent, type Issue, type IssuePriority } from "@paperclipai/shared";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { IssueAssignedBacklogNotice } from "./IssueAssignedBacklogNotice";

export interface EditIssueDialogProps {
  issue: Issue;
  /** Agents offered in the assignee picker. */
  agents?: Pick<Agent, "id" | "name">[];
  projects?: { id: string; name: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Single-field update only (e.g. `{ title }` or `{ priority }`). The
   * dialog never sends `status`, so editing a Backlog task keeps it parked
   * and wakes nobody (SOF-247).
   */
  onUpdate: (id: string, data: Record<string, unknown>) => void;
}

const PRIORITY_LABELS: Record<IssuePriority, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

function seedFromIssue(issue: Issue) {
  return {
    title: issue.title,
    description: issue.description ?? "",
    assigneeAgentId: issue.assigneeAgentId ?? "",
    priority: issue.priority ?? "medium",
    projectId: issue.projectId ?? "",
  };
}

/**
 * Explicit Edit surface shared by the Tasks list rows and the task detail
 * top-right options. Every changed field is saved as its own single-field
 * update — no status is ever bundled, so a Backlog edit stays parked.
 */
export function EditIssueDialog({
  issue,
  agents = [],
  projects = [],
  open,
  onOpenChange,
  onUpdate,
}: EditIssueDialogProps) {
  const [draft, setDraft] = useState(() => seedFromIssue(issue));

  // Re-seed whenever the dialog opens for (possibly) another task.
  useEffect(() => {
    if (open) setDraft(seedFromIssue(issue));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, issue.id]);

  const handleSave = () => {
    const initial = seedFromIssue(issue);
    const title = draft.title.trim();
    if (title && title !== initial.title) onUpdate(issue.id, { title });
    if (draft.description !== initial.description) onUpdate(issue.id, { description: draft.description });
    if (draft.assigneeAgentId !== initial.assigneeAgentId) {
      onUpdate(issue.id, {
        assigneeAgentId: draft.assigneeAgentId || null,
        assigneeUserId: null,
      });
    }
    if (draft.priority !== initial.priority) onUpdate(issue.id, { priority: draft.priority });
    if (draft.projectId !== initial.projectId) {
      onUpdate(issue.id, { projectId: draft.projectId || null });
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit task</DialogTitle>
          <DialogDescription>
            {issue.identifier ? `${issue.identifier} — ` : ""}change the fields below. Status is not
            edited here, so saving never starts work on its own.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <IssueAssignedBacklogNotice issueStatus={issue.status} assigneeAgent={null} variant="parked" />

          <div className="space-y-1.5">
            <Label htmlFor="edit-issue-title">Title</Label>
            <Input
              id="edit-issue-title"
              aria-label="Title"
              value={draft.title}
              onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-issue-description">Description</Label>
            <Textarea
              id="edit-issue-description"
              aria-label="Description"
              rows={5}
              value={draft.description}
              onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-issue-assignee">Assignee</Label>
            <NativeSelect
              id="edit-issue-assignee"
              aria-label="Assignee"
              value={draft.assigneeAgentId}
              onChange={(event) => setDraft((current) => ({ ...current, assigneeAgentId: event.target.value }))}
            >
              <option value="">Unassigned</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-issue-priority">Priority</Label>
            <NativeSelect
              id="edit-issue-priority"
              aria-label="Priority"
              value={draft.priority}
              onChange={(event) =>
                setDraft((current) => ({ ...current, priority: event.target.value as IssuePriority }))
              }
            >
              {ISSUE_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {PRIORITY_LABELS[priority]}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-issue-project">Project</Label>
            <NativeSelect
              id="edit-issue-project"
              aria-label="Project"
              value={draft.projectId}
              onChange={(event) => setDraft((current) => ({ ...current, projectId: event.target.value }))}
            >
              <option value="">No project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={handleSave}>
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}