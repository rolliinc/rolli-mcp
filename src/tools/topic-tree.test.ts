import { describe, it, expect, vi, beforeEach } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const { mockApiGet } = vi.hoisted(() => ({ mockApiGet: vi.fn() }));

vi.mock("../api.js", () => ({ apiGet: mockApiGet }));

import { register } from "./topic-tree.js";

type ToolResult = {
  content: { type: string; text: string }[];
  isError?: boolean;
};
type ToolHandler = (params: Record<string, unknown>) => Promise<ToolResult>;

function captureTools(): Record<string, ToolHandler> {
  const tools: Record<string, ToolHandler> = {};
  const mockServer = {
    registerTool: (...args: unknown[]) => {
      tools[args[0] as string] = args[args.length - 1] as ToolHandler;
    },
  };
  register(mockServer as unknown as McpServer);
  return tools;
}

const trees = {
  data: [
    { platform: "twitter", topics: ["x topic"] },
    { platform: "linkedin", topics: ["linkedin topic"] },
  ],
  platform: "twitter",
  topics: ["x topic"],
};

describe("get_topic_tree", () => {
  let tools: Record<string, ToolHandler>;

  beforeEach(() => {
    vi.clearAllMocks();
    tools = captureTools();
  });

  it("returns every tree without a platform", async () => {
    mockApiGet.mockResolvedValue(trees);

    const result = await tools.get_topic_tree({ search_id: 5 });
    expect(mockApiGet).toHaveBeenCalledWith("/iq/keyword_search/5/topic_tree");
    expect(JSON.parse(result.content[0].text).data).toHaveLength(2);
  });

  it("keeps only the tree of the platform asked for", async () => {
    mockApiGet.mockResolvedValue(trees);

    const result = await tools.get_topic_tree({ search_id: 5, platform: "linkedin" });
    expect(mockApiGet).toHaveBeenCalledWith("/iq/keyword_search/5/topic_tree?platform=linkedin");
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.platform).toBe("linkedin");
    expect(parsed.topics).toEqual(["linkedin topic"]);
    expect(parsed.data).toEqual([{ platform: "linkedin", topics: ["linkedin topic"] }]);
  });

  it("says which platforms have a tree when the one asked for has none", async () => {
    mockApiGet.mockResolvedValue(trees);

    const result = await tools.get_topic_tree({ search_id: 5, platform: "tiktok" });
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.data).toEqual([]);
    expect(parsed.message).toContain("no topic tree for tiktok");
    expect(parsed.message).toContain("Platforms with a topic tree: twitter, linkedin.");
  });

  it("passes a response without data through", async () => {
    mockApiGet.mockResolvedValue({ error: "Topic tree data not available." });

    const result = await tools.get_topic_tree({ search_id: 5, platform: "twitter" });
    expect(JSON.parse(result.content[0].text)).toEqual({ error: "Topic tree data not available." });
  });

  it("returns error on failure", async () => {
    mockApiGet.mockRejectedValue(new Error("API error 404: not found"));

    const result = await tools.get_topic_tree({ search_id: 1 });
    expect(result.isError).toBe(true);
  });
});
