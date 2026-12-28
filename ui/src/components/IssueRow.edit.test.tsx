// @vitest-environment jsdom
// SOF-249: every task row carries an explicit, always-visible Edit action
// next to the archive control. Clicking it opens the edit surface instead
// of navigating to the task.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Issue } from "@paperclipai/shared";
import { IssueRow } from "./IssueRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/context/CompanyContext", () => ({
  useCompany: () => ({
    selectedCompanyId: "company-1",
    selectedCompany: { id: "company-1", issuePrefix: "TST" },
    companies: [{ id: "company-1", issuePrefix: "TST" }],
  }),
}));

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: "issue-1",
    companyId: "company-1",
    identifier: "TST-1",
    title: "Investigate render cost",
    status: "backlog",
    priority: "medium",
    assigneeAgentId: null,
    assigneeUserId: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
    ...overrides,
  } as Issue;
}

describe("IssueRow explicit Edit action (SOF-249)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let client: QueryClient;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
  });

  const renderRow = async (props: Record<string, unknown> = {}) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <IssueRow issue={makeIssue()} presentation="task" appearance="refreshed" stableLayout {...props} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  };

  it("renders an explicit Edit button next to the archive control", async () => {
    const onEdit = vi.fn();
    await renderRow({
      onEdit,
      archiveAction: { archived: false, onClick: vi.fn() },
    });
    const edit = container.querySelector<HTMLButtonElement>('button[aria-label="Edit TST-1"]');
    expect(edit).not.toBeNull();
    expect(edit!.textContent).toContain("Edit");
    // Always visible, not hover-only like the archive control.
    expect(edit!.classList.contains("opacity-0")).toBe(false);
    const archive = container.querySelector('[data-task-archive=""]');
    expect(archive).not.toBeNull();
    // Edit sits immediately before the archive control in DOM order.
    expect(edit!.compareDocumentPosition(archive!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("calls onEdit on click without navigating", async () => {
    const onEdit = vi.fn();
    await renderRow({ onEdit });
    const edit = container.querySelector<HTMLButtonElement>('button[aria-label="Edit TST-1"]')!;
    await act(async () => { edit.click(); });
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("renders the Edit action in the legacy row presentation too", async () => {
    const onEdit = vi.fn();
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <IssueRow issue={makeIssue()} onEdit={onEdit} onArchive={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    const edit = container.querySelector<HTMLButtonElement>('button[aria-label="Edit TST-1"]');
    expect(edit).not.toBeNull();
    await act(async () => { edit!.click(); });
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("renders no Edit button when onEdit is not provided", async () => {
    await renderRow();
    expect(container.querySelector('button[aria-label="Edit TST-1"]')).toBeNull();
  });
});