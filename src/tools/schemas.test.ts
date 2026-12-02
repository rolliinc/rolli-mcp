import { describe, it, expect, vi } from "vitest";

// The tools import the API client, which exits without ROLLI_API_TOKEN.
vi.mock("../api.js", () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  agentGet: vi.fn(),
  agentPost: vi.fn(),
  agentPatch: vi.fn(),
  agentDelete: vi.fn(),
}));

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { register as registerKeywordSearch } from "./keyword-search.js";
import { register as registerUserSearch } from "./user-search.js";
import { register as registerTopicTree } from "./topic-tree.js";
import { register as registerPosts } from "./posts.js";
import { register as registerAgentRuns } from "./agent-runs.js";
import { register as registerAgentSchedules } from "./agent-schedules.js";

type Property = {
  description?: string;
  enum?: string[];
  maximum?: number;
  items?: { enum?: string[] };
};

// The schemas as a client sees them on tools/list.
async function listTools() {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  for (const register of [
    registerKeywordSearch,
    registerUserSearch,
    registerTopicTree,
    registerPosts,
    registerAgentRuns,
    registerAgentSchedules,
  ]) {
    register(server);
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  const props = (name: string) => tool(name).inputSchema.properties as Record<string, Property>;
  return { tool, props };
}

describe("tool schemas", () => {
  it("keyword_search offers LinkedIn and TikTok and names the API's default platforms", async () => {
    const { tool, props } = await listTools();
    expect(props("keyword_search").platforms!.items?.enum).toEqual([
      "twitter",
      "reddit",
      "bluesky",
      "youtube",
      "facebook",
      "instagram",
      "threads",
      "linkedin",
      "tiktok",
    ]);
    expect(props("keyword_search").platforms!.description).toContain(
      "twitter, bluesky, reddit, youtube, facebook, instagram, threads",
    );
    expect(tool("keyword_search").description).toContain("connected session");
    expect(tool("keyword_search").description).toContain("coverage");
  });

  it("offers LinkedIn and TikTok wherever a tool takes a platform list", async () => {
    const { props } = await listTools();
    expect(props("get_keyword_search_posts").platform!.enum).toEqual(
      expect.arrayContaining(["all", "linkedin", "tiktok"]),
    );
    expect(props("get_topic_tree").platform!.enum).toEqual(
      expect.arrayContaining(["linkedin", "tiktok"]),
    );
    for (const name of ["start_agent_run", "create_agent_schedule", "update_agent_schedule"]) {
      expect(props(name).platforms!.items?.enum, name).toEqual(
        expect.arrayContaining(["instagram", "linkedin", "tiktok"]),
      );
    }
  });

  it("user_search takes max_post up to 1000", async () => {
    const { props } = await listTools();
    expect(props("user_search").max_post!.maximum).toBe(1000);
  });

  it("agent schedules do not advertise several notification addresses", async () => {
    // The agent takes one address; only Rolli knows which plans may name more.
    const { props } = await listTools();
    for (const name of ["create_agent_schedule", "update_agent_schedule"]) {
      expect(props(name).notify_email!.description, name).not.toMatch(/up to five|comma/);
    }
  });

  it("no schema names the removed weibo platform", async () => {
    const { props } = await listTools();
    for (const name of ["keyword_search", "get_keyword_search_posts", "get_topic_tree", "start_agent_run"]) {
      expect(JSON.stringify(props(name)), name).not.toContain("weibo");
    }
  });
});
