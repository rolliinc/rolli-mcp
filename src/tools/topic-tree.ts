import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { apiGet } from "../api.js";
import {
  errorToText,
  serializeCapped,
  LARGE_RESULT_META,
  SEARCH_PLATFORMS,
} from "./_shared.js";

/**
 * The API answers every platform's tree in `data` (each entry names its
 * `platform`) whatever platform is asked for, so the tool keeps only the one
 * asked for, in the same shape: `data` with that entry, and its fields at
 * the top level. A search that has no tree for the platform (left out, see
 * its coverage, or no tree built) gets a message naming the ones it has.
 */
export function selectTopicTree(data: unknown, platform: string): unknown {
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return data;
  }
  const trees = (data as Record<string, unknown>).data;
  if (!Array.isArray(trees)) return data;
  const isTree = (tree: unknown): tree is Record<string, unknown> =>
    tree !== null && typeof tree === "object" && !Array.isArray(tree);
  const match = trees.find(
    (tree) => isTree(tree) && tree.platform === platform,
  );
  if (isTree(match)) return { data: [match], ...match };
  const available = trees
    .filter(isTree)
    .map((tree) => tree.platform)
    .filter((name): name is string => typeof name === "string");
  return {
    data: [],
    platform,
    message: `This search has no topic tree for ${platform}. ${
      available.length > 0
        ? `Platforms with a topic tree: ${available.join(", ")}.`
        : "It has no topic tree for any platform."
    } A platform the search left out (see its coverage) has none.`,
  };
}

export function register(server: McpServer) {
  server.registerTool(
    "get_topic_tree",
    {
      description:
        "Get the conversation topic tree for a keyword search. Shows how topics and subtopics are distributed across the search results. Each searched platform has its own tree in data; a platform the search left out (see the search's coverage) has none.",
      inputSchema: {
        search_id: z.number().int().positive().describe("Keyword search ID"),
        platform: z
          .enum(SEARCH_PLATFORMS)
          .optional()
          .describe(
            "Return only this platform's topic tree (default: every platform's tree in data)",
          ),
      },
      _meta: LARGE_RESULT_META,
    },
    async (params) => {
      try {
        const query = new URLSearchParams();
        if (params.platform) query.set("platform", params.platform);
        const qs = query.toString() ? `?${query}` : "";
        const data = await apiGet(
          `/iq/keyword_search/${params.search_id}/topic_tree${qs}`,
        );
        const result = params.platform
          ? selectTopicTree(data, params.platform)
          : data;
        return {
          content: [{ type: "text", text: serializeCapped(result) }],
        };
      } catch (e) {
        return {
          content: [{ type: "text", text: errorToText(e) }],
          isError: true,
        };
      }
    },
  );
}
