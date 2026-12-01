# Built-in agents (agent engine)

The dashboard runs its own AI agents. No outside agent framework is needed. Phase 1 puts the engine in place and moves **Lyra (Ideas tab)** onto it. The other agents move in Phase 2.

```
Ideas tab ─▶ ideas-api.mjs ─▶ agent-ideas.mjs (Lyra) ─▶ agent-engine.mjs (loop, tools, queue)
                                                          ├─ agent-brain.mjs ─▶ studio AI (OpenAI-compatible)
                                                          ├─ web_search ─▶ SearXNG  (self-hosted, free)
                                                          └─ web_read   ─▶ Firecrawl (self-hosted, free)
```

## Files
| File | What it does |
|---|---|
| `agent-brain.mjs` | Connects to any OpenAI-compatible AI service. Holds the price list, works out the cost of every call, applies the monthly allowance per workspace, and blocks private network addresses. |
| `agent-engine.mjs` | The agent loop (think → use tools → answer, with step, time and money limits), the tools, and a fair queue (a few jobs at once, one per workspace). |
| `agent-output.mjs` | Reads an agent's answer: finds the JSON, trims fields, keeps only real links. |
| `agent-ideas.mjs` | Lyra on the Ideas tab: picks up requests, runs deep research and Steroid mode, keeps only sources the agent really saw, and logs model, seconds, tokens and cost. |
| `ideas-api.mjs` | Ideas storage and checks. `claim` and `finish` are shared by the built-in agent and any tool with a studio key. |
| `tests/agent-engine.test.mjs` | Tests with a stand-in AI service, search and page reader. |

## In-house now, public later
- **In-house testing (now):** the agents run on the owner's own ChatGPT and Claude plans through the **subscription bridge** (`integrations/subscription-bridge/`). It has no per-use charge, and each run counts toward the plan's usage limits. Settings: `AGENT_AI_BILLING=subscription`, `AGENT_AI_TOOL_MODE=text`, and models `claude/…` / `codex/…` at price `0:0`.
- **Public launch (later):** a paid API key with real prices (below). It's a settings change only. Personal plans must not serve other people.

## Money rules (fixed in code)
- The studio provides the AI and pays per use (owner's decision). Users do not paste keys unless `AGENT_AI_ALLOW_OWN_KEYS=on`.
- **Every studio model must have a price** in `AGENT_AI_MODELS` (`id:input$:output$` per 1 million tokens). A model without a price is ignored, so nothing runs at an unknown cost.
- The cost of a run is shown on the Ideas tab **before** the button is pressed: an estimate from the price list, replaced by real averages after 3 runs of each kind.
- Each workspace has a monthly allowance (`AGENT_AI_MONTHLY_USD`, default $10). Runs stop before going over it.
- Each run stops at `AGENT_MAX_USD_PER_RUN` (default $0.50) and `AGENT_MAX_SECONDS` (default 420).
- Real cost, tokens and time are written to the activity log and shown on the Agents page.

Prices on 15 Nov 2026 (OpenAI list prices, per 1 million tokens; confirm on OpenAI's pricing page before relying on them):

| Model | Input | Output | Ideas run, plain | With deep research and Steroid mode |
|---|---|---|---|---|
| `gpt-6.1-sol` | $2 | $10 | about $0.02–$0.04 | about $0.12–$0.30 |
| `gpt-6-luna` | $0.10 | $0.50 | about $0.001–$0.002 | about $0.006–$0.015 |

## Settings (`/opt/gsn-media/.env`)
| Variable | Default | Meaning |
|---|---|---|
| `AGENT_AI_PROVIDER` | `openai` | `openai`, `openrouter`, `gemini`, `groq`, `deepseek` |
| `AGENT_AI_URL` | provider's address | Set only for another OpenAI-compatible service |
| `AGENT_AI_KEY` | empty (agents off) | The studio's API key. Never shown in the dashboard. |
| `AGENT_AI_MODELS` | empty | `gpt-6.1-sol:2:10,gpt-6-luna:0.10:0.50` |
| `AGENT_AI_MONTHLY_USD` | `10` | Monthly allowance per workspace |
| `AGENT_MAX_USD_PER_RUN` | `0.5` | Most one run may cost |
| `AGENT_MAX_SECONDS` | `420` | Longest one run may take |
| `AGENT_CONCURRENCY` | `2` | Agent jobs at the same time on the server |
| `AGENT_AI_ALLOW_OWN_KEYS` | `off` | `on` lets workspaces use their own key |
| `AGENT_AI_BILLING` | `api` | `subscription` for the in-house bridge (no per-use charge shown) |
| `AGENT_AI_TOOL_MODE` | `native` | `text` for services without built-in tool calling (the bridge) |
| `AGENT_SEARCH_URL` | empty | `http://host.docker.internal:8888` (SearXNG) |
| `AGENT_READ_URL` | empty | `http://host.docker.internal:3002` (Firecrawl) |

`host.docker.internal` is the server itself, as seen from the app container (`compose.yaml` maps it). SearXNG and Firecrawl must accept connections from the Docker network, not only from 127.0.0.1. Bind them to the Docker bridge address `172.17.0.1`, which is not reachable from the internet.

## API
| Method | Route | Who | Purpose |
|---|---|---|---|
| GET | `/api/v1/ai/brain` | people | Current choice, studio models with prices, this month's spend and allowance, tools on the server. Never the key. |
| PUT | `/api/v1/ai/brain` | managers | `{source:"studio", model}` or `{source:"off"}` (or `own` when allowed) |
| POST | `/api/v1/ai/test` | managers | Sends a one-word test and reports reply, seconds and cost |
| GET | `/api/v1/ideas/options` | all | Now also `agent.builtin`, `agent.brain` and `cost` (per switch, before running) |

## For the developer agent: adding the next built-in agent (Phase 2)
1. Write a module like `agent-ideas.mjs`: a system prompt, the tools it may use, and the JSON it must return.
2. Run it with `runAgent({brain, chat: brain.chat, tools, system, user, toolNames, maxUsd, maxSeconds})`.
3. Call `brain.assertBudget` before and `brain.record` after, and write an activity record with `seconds`, `tokens`, `cost_usd` and `brain`.
4. Queue the work with `queue.add(workspaceId, fn)`. Never run it inline in a request.
5. Add tests with stand-in services in the style of `tests/agent-engine.test.mjs`.
