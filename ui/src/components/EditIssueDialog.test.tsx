// @vitest-environment jsdom
// SOF-249: explicit Edit surface for title / description / assignee /
// priority / project. Saves must be single-field PATCHes only — never a
// status — so editing a Backlog task keeps it parked and wakes nobody
// (SOF-247 no-wake guarantees).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue } from "@paperclipai/shared";
import { EditIssueDialog } from "./EditIssueDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: "issue-1",
    companyId: "company-1",
    identifier: "TST-1",
    title: "Original title",
    description: "Original description",
    status: "backlog",
    priority: "medium",
    assigneeAgentId: "agent-1",
    assigneeUserId: null,
    projectId: "project-1",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
    ...overrides,
  } as Issue;
}

const AGENTS = [
  { id: "agent-1", name: "Chief of Staff" },
  { id: "agent-2", name: "Builder" },
];
const PROJECTS = [
  { id: "project-1", name: "Alpha" },
  { id: "project-2", name: "Beta" },
];

describe("EditIssueDialog (SOF-249)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onUpdate: ReturnType<typeof vi.fn<(id: string, data: Record<string, unknown>) => void>>;
  let onOpenChange: ReturnType<typeof vi.fn<(open: boolean) => void>>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onUpdate = vi.fn();
    onOpenChange = vi.fn();
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
  });

  const render = (issue: Issue, props: Partial<Parameters<typeof EditIssueDialog>[0]> = {}) =>
    act(() => {
      root.render(
        <EditIssueDialog
          issue={issue}
          agents={AGENTS}
          projects={PROJECTS}
          open
          onOpenChange={onOpenChange}
          onUpdate={onUpdate}
          {...props}
        />,
      );
    });

  const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement | null;
  const field = (label: string) =>
    document.querySelector(`[aria-label="${label}"], #edit-issue-${label.toLowerCase().replaceAll(" ", "-")}`) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null;

  const setValue = async (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
    await act(async () => {
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  const clickSave = async () => {
    const save = Array.from(document.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.trim() === "Save changes");
    expect(save).toBeDefined();
    await act(async () => { save!.click(); });
  };

  it("renders title, description, assignee, priority and project fields seeded from the issue", () => {
    render(makeIssue());
    expect(dialog()).not.toBeNull();
    expect(field("Title")?.value).toBe("Original title");
    expect(field("Description")?.value).toBe("Original description");
    expect(field("Assignee")?.value).toBe("agent-1");
    expect(field("Priority")?.value).toBe("medium");
    expect(field("Project")?.value).toBe("project-1");
  });

  it("saves only the changed fields as single-field updates, never a status", async () => {
    render(makeIssue());
    await setValue(field("Title")!, "Renamed title");
    await setValue(field("Priority")!, "high");
    await clickSave();
    expect(onUpdate.mock.calls).toEqual([
      ["issue-1", { title: "Renamed title" }],
      ["issue-1", { priority: "high" }],
    ]);
    expect(onUpdate.mock.calls.every(([, data]) => !("status" in data))).toBe(true);
  });

  it("saves a Backlog edit without touching status and shows the parked indicator", async () => {
    render(makeIssue({ status: "backlog" }));
    expect(dialog()?.textContent).toContain("Parked in Backlog");
    await setValue(field("Description")!, "Edited while parked");
    await clickSave();
    expect(onUpdate.mock.calls).toEqual([["issue-1", { description: "Edited while parked" }]]);
  });

  it("assigns an agent with the assignee pair and never bundles a status", async () => {
    render(makeIssue({ assigneeAgentId: null }));
    await setValue(field("Assignee")!, "agent-2");
    await clickSave();
    expect(onUpdate.mock.calls).toEqual([
      ["issue-1", { assigneeAgentId: "agent-2", assigneeUserId: null }],
    ]);
  });

  it("unassigns with null assignee fields when Unassigned is chosen", async () => {
    render(makeIssue());
    await setValue(field("Assignee")!, "");
    await clickSave();
    expect(onUpdate.mock.calls).toEqual([
      ["issue-1", { assigneeAgentId: null, assigneeUserId: null }],
    ]);
  });

  it("does not call onUpdate when nothing changed", async () => {
    render(makeIssue());
    await clickSave();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("closes via onOpenChange after saving", async () => {
    render(makeIssue());
    await setValue(field("Title")!, "Closed after save");
    await clickSave();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});