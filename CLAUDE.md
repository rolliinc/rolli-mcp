# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

MCP (Model Context Protocol) server for Rolli IQ — exposes social media search and analytics tools (keyword search, user search, topic trees, post retrieval) across X, Reddit, YouTube, Facebook, Instagram, Threads, Bluesky, and more.

## Commands

- **Build:** `npm run build` (runs `tsc`, outputs to `build/`)
- **Lint:** `npm run lint` (runs `eslint src/`)
- **Test:** `npm test` (runs `vitest run`)
- **Publish:** `npm publish --access public` (publishes to npm under the @rolli org)

## Architecture

TypeScript ESM project using `@modelcontextprotocol/sdk` and `zod`.

- `src/index.ts` — Entry point. Creates `McpServer`, registers all tools, connects via `StdioServerTransport`.
- `src/api.ts` — HTTP client wrapping `fetch` for the Rolli APIs. Reads `ROLLI_API_TOKEN` and `ROLLI_USER_ID` from env vars. Exports `apiGet`/`apiPost`/`apiPut`/`apiPatch`/`apiDelete` (base `https://rolli.ai/api`) and `agentGet`/`agentPost`/`agentPatch`/`agentDelete` (base `https://agent.rolli.ai`, overridable via `ROLLI_AGENT_BASE_URL`).
- `src/tools/_shared.ts` — Cross-cutting helpers: `pollUntilDone` (status polling with results-settling — a search reporting `finished` with a null `results` column is NOT terminal; the poll waits up to an extra settle window and the tool returns `status: "results_pending"` instead of ever presenting success with a null payload), `serializeCapped` (deterministic response-size cap, default 140 KB, just under the ~150,000 characters claude.ai and Claude Desktop accept per tool result — trims the largest arrays from the end, keeps analytics/scalar fields, opens the JSON with `truncated: true` + a `truncation` report whose `summary` says what was cut), `describePostsPage` (the "Showing N of M posts" line the posts tools put first), `LARGE_RESULT_META` (`anthropic/maxResultSizeChars` so Claude Code inlines results up to the cap), `preflightCredits` (checks `GET /iq/credits` before agent runs; fails open if the endpoint is unavailable), `mergeUsageAndCredits`, `annotateResultsPending`, `SEARCH_PLATFORMS` and `DEFAULT_KEYWORD_PLATFORMS` (the one platform list every tool takes, LinkedIn and TikTok included, and the API's own default when a keyword search names none), `withCoverageLine` and `searchErrorText` (a "Coverage: …" line from the API's `notices` before a search's JSON, and the full coverage of a 422 "no requested platform could be searched", read from `ApiError.body`), `stripReportHtml`, `errorToText`, and the config setters. **This file must be kept byte-identical to `rolli-remote-mcp/src/tools/_shared.ts`** — the two servers are required to behave exactly the same; verify with `diff` after any change. The file is env-free: `src/index.ts` reads env vars and calls the setters at startup.
- `src/tools/` — Each file exports a `register(server: McpServer)` function that registers one or more MCP tools:
  - `keyword-search.ts` — `list_keyword_searches`, `keyword_search`, `get_keyword_search`
  - `user-search.ts` — `list_user_searches`, `user_search`, `get_user_search`
  - `experts.ts` — `list_expert_searches`, `expert_search`, `get_expert_search`
  - `topic-tree.ts` — `get_topic_tree`
  - `posts.ts` — `get_keyword_search_posts`, `get_user_search_posts`
  - `agent-runs.ts` — `list_agent_runs`, `start_agent_run`, `get_agent_run`, `cancel_agent_run`, `rerun_agent_run`, `update_agent_run`, `delete_agent_run`
  - `agent-schedules.ts` — `list_agent_schedules`, `create_agent_schedule`, `get_agent_schedule`, `update_agent_schedule`, `delete_agent_schedule`, `pause_agent_schedule`, `resume_agent_schedule`, `list_agent_schedule_runs`
  - `integration-setup.ts` — `get_integration_setup`, `update_integration_setup`
  - `usage.ts` — `get_usage`

All tools follow the same pattern: validate params with zod, call the Rolli API via `apiGet`/`apiPost`/`apiPut`/`apiPatch`/`apiDelete` (or the `agent*` equivalents for Rolli Agent endpoints), return JSON as text content. Errors are caught and returned with `isError: true`.

The `keyword_search`, `user_search`, and `expert_search` tools poll the API until the operation finishes (or fails/times out after 10 minutes) before returning results; a search that reports success before its results are written keeps polling through a settle window and returns `status: "results_pending"` rather than success-with-null. `start_agent_run` preflights the IQ credit balance (failing at 0% with `insufficient_credits` when short), polls inline for up to 2 minutes, then falls back to returning the run ID for async retrieval via `get_agent_run` (matching the remote server). `get_usage` merges the `/iq/credits` balance (`credits_remaining`, `credits_limit`, `period_reset_date`) into the usage payload. Large responses are capped (140 KB) with `truncated: true` first in the JSON — the posts tools read a search in pages (`offset`, `limit`, `fields=lean`, `platform`) and open with a "Showing N of M posts" line.

## Environment Variables

- `ROLLI_API_TOKEN` — Required. Rolli API token.
- `ROLLI_USER_ID` — Optional. Rolli user ID. Defaults to `"rolli-mcp"` if not set.
- `ROLLI_POLL_INTERVAL_MS` — Optional. Polling interval in ms for search completion. Defaults to `5000`.
- `ROLLI_MAX_POLL_MS` — Optional. Max polling duration in ms before timeout. Defaults to `600000` (10 minutes).
- `ROLLI_MAX_RESPONSE_BYTES` — Optional. Max serialized tool-response size in bytes. Defaults to `140000`, just under what claude.ai and Claude Desktop accept per tool result (~150,000 characters); raising it past that makes those clients fail the call.
- `ROLLI_RESULTS_SETTLE_MS` — Optional. Extra polling window for a finished search whose results are not yet written. Defaults to `45000`.
