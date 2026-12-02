import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const { mockApiGet, mockApiPost } = vi.hoisted(() => ({
  mockApiGet: vi.fn(),
  mockApiPost: vi.fn(),
}));

vi.mock("../api.js", () => ({
  apiGet: mockApiGet,
  apiPost: mockApiPost,
}));

import { register } from "./keyword-search.js";

type ToolResult = {
  content: { type: string; text: string }[];
  isError?: boolean;
};
type ToolHandler = (params: Record<string, unknown>) => Promise<ToolResult>;

function captureTools(): Record<string, ToolHandler> {
  const tools: Record<string, ToolHandler> = {};
  const mockServer = {
    tool: (...args: unknown[]) => {
      tools[args[0] as string] = args[args.length - 1] as ToolHandler;
    },
    registerTool: (...args: unknown[]) => {
      tools[args[0] as string] = args[args.length - 1] as ToolHandler;
    },
  };
  register(mockServer as unknown as McpServer);
  return tools;
}

describe("list_keyword_searches", () => {
  let tools: Record<string, ToolHandler>;

  beforeEach(() => {
    vi.clearAllMocks();
    tools = captureTools();
  });

  it("returns list with no filters", async () => {
    mockApiGet.mockResolvedValue([{ id: 1 }]);
    const result = await tools.list_keyword_searches({});
    expect(mockApiGet).toHaveBeenCalledWith("/iq/keyword_search");
    expect(JSON.parse(result.content[0].text)).toEqual([{ id: 1 }]);
  });

  it("passes show and page as query params", async () => {
    mockApiGet.mockResolvedValue([]);
    await tools.list_keyword_searches({ show: "finished", page: 2 });
    expect(mockApiGet).toHaveBeenCalledWith(
      "/iq/keyword_search?show=finished&page=2",
    );
  });

  it("returns error on API failure", async () => {
    mockApiGet.mockRejectedValue(new Error("API error 500"));
    const result = await tools.list_keyword_searches({});
    expect(result.isError).toBe(true);
  });
});

describe("keyword_search", () => {
  let tools: Record<string, ToolHandler>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    tools = captureTools();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("submits and returns results when finished on first poll", async () => {
    mockApiPost.mockResolvedValue({ id: 100 });
    mockApiGet.mockResolvedValue({ id: 100, status: "finished", results: {} });

    const promise = tools.keyword_search({
      query: "test",
      platforms: ["twitter"],
    });
    await vi.advanceTimersByTimeAsync(5000);
    const result = await promise;

    expect(mockApiPost).toHaveBeenCalledWith("/iq/keyword_search", {
      query: "test",
      platforms: ["twitter"],
    });
    expect(mockApiGet).toHaveBeenCalledWith("/iq/keyword_search/100");
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text).status).toBe("finished");
  });

  it("polls multiple times until finished", async () => {
    mockApiPost.mockResolvedValue({ id: 101 });
    mockApiGet
      .mockResolvedValueOnce({ id: 101, status: "started" })
      .mockResolvedValueOnce({ id: 101, status: "started" })
      .mockResolvedValueOnce({ id: 101, status: "finished", results: {} });

    const promise = tools.keyword_search({ query: "test" });
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(5000);
    }
    const result = await promise;

    expect(mockApiGet).toHaveBeenCalledTimes(3);
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text).status).toBe("finished");
  });

  it("returns results when search fails", async () => {
    mockApiPost.mockResolvedValue({ id: 102 });
    mockApiGet.mockResolvedValue({ id: 102, status: "failed" });

    const promise = tools.keyword_search({ query: "test" });
    await vi.advanceTimersByTimeAsync(5000);
    const result = await promise;

    expect(JSON.parse(result.content[0].text).status).toBe("failed");
    expect(result.isError).toBeUndefined();
  });

  it("passes all optional params to API", async () => {
    mockApiPost.mockResolvedValue({ id: 103 });
    mockApiGet.mockResolvedValue({ id: 103, status: "finished", results: {} });

    const promise = tools.keyword_search({
      query: "test",
      platforms: ["reddit"],
      start_date: "2026-01-01",
      end_date: "2026-02-01",
      max_post: 50,
      enable_ai: false,
    });
    await vi.advanceTimersByTimeAsync(5000);
    await promise;

    expect(mockApiPost).toHaveBeenCalledWith("/iq/keyword_search", {
      query: "test",
      platforms: ["reddit"],
      start_date: "2026-01-01",
      end_date: "2026-02-01",
      max_post: 50,
      enable_ai: false,
    });
  });

  it("sends Unix timestamps as numbers, the sentiment target and the sort order", async () => {
    mockApiPost.mockResolvedValue({ message: "queued" });

    await tools.keyword_search({
      query: "data centers",
      platforms: ["twitter"],
      start_date: 1794747600,
      end_date: 1794751200,
      max_post: 1000,
      sentiment_target: "data centers",
      sort_by: "engagement",
    });

    expect(mockApiPost).toHaveBeenCalledWith("/iq/keyword_search", {
      query: "data centers",
      platforms: ["twitter"],
      start_date: 1794747600,
      end_date: 1794751200,
      max_post: 1000,
      sentiment_target: "data centers",
      sort_by: "engagement",
    });
  });

  it("resolves without timer advancement when terminal on first poll", async () => {
    mockApiPost.mockResolvedValue({ id: 105 });
    mockApiGet.mockResolvedValue({ id: 105, status: "finished", results: {} });

    const result = await tools.keyword_search({ query: "test" });

    expect(mockApiGet).toHaveBeenCalledTimes(1);
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text).status).toBe("finished");
  });

  it("returns results_pending when finished but results never materialize", async () => {
    mockApiPost.mockResolvedValue({ id: 106 });
    mockApiGet.mockResolvedValue({
      id: 106,
      status: "finished",
      results: null,
    });

    const promise = tools.keyword_search({ query: "test" });
    // Settle window is 45s; polls run every 5s.
    for (let i = 0; i < 11; i++) {
      await vi.advanceTimersByTimeAsync(5000);
    }
    const result = await promise;

    expect(result.isError).toBeUndefined();
    const payload = JSON.parse(result.content[0].text);
    expect(payload.id).toBe(106);
    expect(payload.status).toBe("results_pending");
    expect(payload.message).toContain("get_keyword_search");
  });

  it("keeps polling through finished-without-results until results arrive", async () => {
    mockApiPost.mockResolvedValue({ id: 107 });
    mockApiGet
      .mockResolvedValueOnce({ id: 107, status: "finished" })
      .mockResolvedValueOnce({
        id: 107,
        status: "finished",
        results: { total: 3 },
      });

    const promise = tools.keyword_search({ query: "test" });
    await vi.advanceTimersByTimeAsync(5000);
    const result = await promise;

    expect(mockApiGet).toHaveBeenCalledTimes(2);
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text).results).toEqual({ total: 3 });
  });

  it("times out after 10 minutes", async () => {
    mockApiPost.mockResolvedValue({ id: 104 });
    mockApiGet.mockResolvedValue({ id: 104, status: "started" });

    const promise = tools.keyword_search({ query: "test" });
    for (let i = 0; i < 125; i++) {
      await vi.advanceTimersByTimeAsync(5000);
    }
    const result = await promise;

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("timed out");
    expect(result.content[0].text).toContain("104");
  });

  it("handles POST API error", async () => {
    mockApiPost.mockRejectedValue(new Error("API error 500"));
    const result = await tools.keyword_search({ query: "test" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("API error 500");
  });

  it("returns raw response if no ID in POST result", async () => {
    mockApiPost.mockResolvedValue({ message: "unexpected" });
    const result = await tools.keyword_search({ query: "test" });
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({
      message: "unexpected",
    });
  });
});

describe("get_keyword_search", () => {
  let tools: Record<string, ToolHandler>;

  beforeEach(() => {
    vi.clearAllMocks();
    tools = captureTools();
  });

  it("keeps the JSON alone and adds the coverage line after it when a platform was left out", async () => {
    mockApiGet.mockResolvedValue({
      id: 4,
      status: "finished",
      results: {},
      coverage: { tiktok: { status: "excluded", reason: "not_connected" } },
      notices: ["TikTok was not searched: not connected."],
    });

    const result = await tools.get_keyword_search({ id: 4 });
    expect(result.content).toHaveLength(2);
    expect(JSON.parse(result.content[0].text).id).toBe(4);
    expect(result.content[1].text).toMatch(
      /^Coverage: TikTok was not searched: not connected\./,
    );
  });

  it("returns search results by ID", async () => {
    const mockData = { id: 1, status: "finished", results: {} };
    mockApiGet.mockResolvedValue(mockData);

    const result = await tools.get_keyword_search({ id: 1 });
    expect(mockApiGet).toHaveBeenCalledWith("/iq/keyword_search/1");
    expect(JSON.parse(result.content[0].text)).toEqual(mockData);
  });

  it("annotates a finished response with null results as results_pending", async () => {
    mockApiGet.mockResolvedValue({
      keyword_search: { id: 2, status: "finished", results: null },
    });

    const result = await tools.get_keyword_search({ id: 2 });
    expect(result.isError).toBeUndefined();
    const payload = JSON.parse(result.content[0].text);
    expect(payload.results_pending).toBe(true);
    expect(payload.results_pending_note).toContain("get_keyword_search");
    expect(payload.keyword_search).toEqual({
      id: 2,
      status: "finished",
      results: null,
    });
  });

  it("passes a complete finished response through unchanged", async () => {
    const mockData = {
      keyword_search: { id: 3, status: "finished", results: { total: 5 } },
    };
    mockApiGet.mockResolvedValue(mockData);

    const result = await tools.get_keyword_search({ id: 3 });
    const payload = JSON.parse(result.content[0].text);
    expect(payload).toEqual(mockData);
    expect(payload.results_pending).toBeUndefined();
  });

  it("does not annotate a non-finished response", async () => {
    mockApiGet.mockResolvedValue({ id: 4, status: "started" });

    const result = await tools.get_keyword_search({ id: 4 });
    expect(JSON.parse(result.content[0].text)).toEqual({
      id: 4,
      status: "started",
    });
  });

  it("returns error on API failure", async () => {
    mockApiGet.mockRejectedValue(new Error("Not found"));
    const result = await tools.get_keyword_search({ id: 999 });
    expect(result.isError).toBe(true);
  });
});

describe("keyword_search on connected platforms", () => {
  let tools: Record<string, ToolHandler>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    tools = captureTools();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends linkedin and tiktok and adds the coverage line after the JSON", async () => {
    mockApiPost.mockResolvedValue({ id: 12 });
    mockApiGet.mockResolvedValue({
      id: 12,
      status: "finished",
      results: {},
      platforms: ["twitter"],
      coverage: {
        twitter: { status: "searched" },
        linkedin: { status: "excluded", reason: "not_connected" },
        tiktok: { status: "excluded", reason: "disabled_by_admin" },
      },
      notices: [
        "LinkedIn was not searched: not connected. The account owner can connect it in the Rolli API panel.",
        "TikTok was not searched: Rolli Connect is switched off.",
      ],
    });

    const result = await tools.keyword_search({
      query: "test",
      platforms: ["twitter", "linkedin", "tiktok"],
    });

    expect(mockApiPost).toHaveBeenCalledWith("/iq/keyword_search", {
      query: "test",
      platforms: ["twitter", "linkedin", "tiktok"],
    });
    expect(result.content).toHaveLength(2);
    const json = JSON.parse(result.content[0].text);
    expect(json.coverage.tiktok.reason).toBe("disabled_by_admin");
    expect(result.content[1].text).toBe(
      "Coverage: LinkedIn was not searched: not connected. The account owner can connect it in the Rolli API panel. TikTok was not searched: Rolli Connect is switched off. (see coverage in the JSON above for each platform's status and reason)",
    );
  });

  it("adds no coverage line when every platform was searched", async () => {
    mockApiPost.mockResolvedValue({ id: 13 });
    mockApiGet.mockResolvedValue({
      id: 13,
      status: "finished",
      results: {},
      coverage: { twitter: { status: "searched" } },
      notices: [],
    });

    const result = await tools.keyword_search({ query: "test" });
    expect(result.content).toHaveLength(1);
    expect(result.content[0].text.startsWith("{")).toBe(true);
  });

  it("explains a search none of whose platforms could run with its coverage", async () => {
    mockApiPost.mockRejectedValue(
      Object.assign(new Error('API error 422: {"error":...'), {
        status: 422,
        body: {
          error: "No requested platform could be searched.",
          coverage: { linkedin: { status: "excluded", reason: "disabled_by_admin" } },
          notices: ["LinkedIn was not searched: Rolli Connect is switched off."],
        },
      }),
    );

    const result = await tools.keyword_search({ query: "test", platforms: ["linkedin"] });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(
      "API error 422: No requested platform could be searched.\nLinkedIn was not searched: Rolli Connect is switched off.",
    );
    expect(result.content[0].text).toContain('"linkedin"');
    expect(mockApiGet).not.toHaveBeenCalled();
  });
});
