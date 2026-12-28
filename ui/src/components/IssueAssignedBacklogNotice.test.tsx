// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Agent } from "@paperclipai/shared";
import { IssueAssignedBacklogNotice, PARKED_BACKLOG_COPY } from "./IssueAssignedBacklogNotice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGENT = {
  id: "agent-1",
  name: "Chief of Staff",
} as Agent;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
});

function render(ui: React.ReactElement) {
  act(() => {
    root.render(ui);
  });
}

describe("IssueAssignedBacklogNotice (shared parked indicator)", () => {
  it("parked variant shows the shared copy on a backlog task with no assignee (AC-7)", () => {
    render(
      <IssueAssignedBacklogNotice
        issueStatus="backlog"
        assigneeAgent={null}
        assigneeUserId={null}
        variant="parked"
      />,
    );
    const notice = container.querySelector('[data-testid="issue-assigned-backlog-notice"]');
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain(
      "Parked in Backlog — edits save here and nobody is woken. Only changing the status starts work.",
    );
    expect(PARKED_BACKLOG_COPY).toContain("Parked in Backlog");
    expect(notice!.textContent).not.toContain("Comments still notify");
  });

  it("parked variant hides on non-backlog statuses", () => {
    render(
      <IssueAssignedBacklogNotice
        issueStatus="todo"
        assigneeAgent={null}
        variant="parked"
      />,
    );
    expect(container.querySelector('[data-testid="issue-assigned-backlog-notice"]')).toBeNull();
  });

  it("thread variant keeps the comments exception and renames Resume (AC-7)", () => {
    const onResume = vi.fn();
    render(
      <IssueAssignedBacklogNotice
        issueStatus="backlog"
        assigneeAgent={AGENT}
        onResume={onResume}
      />,
    );
    const notice = container.querySelector('[data-testid="issue-assigned-backlog-notice"]');
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain("Comments still notify the assignee");
    const button = container.querySelector<HTMLButtonElement>('[data-testid="issue-assigned-backlog-resume"]');
    expect(button).not.toBeNull();
    expect(button!.textContent).toBe("Resume — move to To do");
    expect(button!.textContent).not.toContain("Resume now");
    act(() => {
      button!.click();
    });
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it("thread variant still requires an assignee", () => {
    render(
      <IssueAssignedBacklogNotice
        issueStatus="backlog"
        assigneeAgent={null}
        assigneeUserId={null}
      />,
    );
    expect(container.querySelector('[data-testid="issue-assigned-backlog-notice"]')).toBeNull();
  });
});