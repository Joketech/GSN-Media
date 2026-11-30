# Subscription bridge (in-house testing)

Lets the dashboard's built-in agents run on the owner's **own ChatGPT and Claude subscriptions** while the studio is in-house only. It runs the official command-line tools:

| Model name in the dashboard | Tool | How it is kept safe |
|---|---|---|
| `claude/sonnet`, `claude/opus`, … | Claude Code (`claude -p`) | Every tool switched off (`--tools ""`, no MCP, safe mode): it can only write text |
| `codex/gpt-6.1-sol`, … | Codex (`codex exec`) | Read-only sandbox, empty working folder, runs as the `gsnai` user, which cannot read `/root`, `/home` or the studio's `.env` |

```
dashboard (Docker) ──▶ http://host.docker.internal:8750/v1 ──▶ bridge (gsnai user) ──▶ claude -p / codex exec ──▶ your plan
agents' web research still uses SearXNG + Firecrawl through the dashboard (plain-text tool use)
```

**Use it only for the owner.** Personal plans are for your own use. When other people use the studio, switch to a paid API key: change `.env` only, no code changes.

## Costs
- No per-use charge: each run counts toward your plan's usage limits (they reset over time). The dashboard says this instead of showing a price.
- When a plan's limit is reached, the request fails with "usage limit is reached" and can be retried later or on the other model.

## Settings
`/etc/gsn-ai-bridge.env` (root-only):

| Variable | Example | Meaning |
|---|---|---|
| `BRIDGE_KEY` | 64 random hex characters | The dashboard's AI key for the bridge |
| `BRIDGE_HOSTS` | `127.0.0.1,172.17.0.1` | Listen on the server itself and on Docker's internal address (not reachable from the internet) |
| `BRIDGE_PORT` | `8750` | |
| `BRIDGE_MODELS` | `claude/sonnet,claude/opus,codex/gpt-6.1-sol` | What the bridge offers |
| `CLAUDE_CODE_OAUTH_TOKEN` | from `claude setup-token` | Claude sign-in for scripts |
| `BRIDGE_TIMEOUT_SECONDS` | `180` | Longest one answer may take |
| `BRIDGE_CONCURRENCY` | `1` | Answers at once per tool |

Dashboard `.env` (`/opt/gsn-media/.env`):

```
AGENT_AI_URL=http://host.docker.internal:8750/v1
AGENT_AI_KEY=<same as BRIDGE_KEY>
AGENT_AI_MODELS=claude/sonnet:0:0,codex/gpt-6.1-sol:0:0
AGENT_AI_BILLING=subscription
AGENT_AI_TOOL_MODE=text
```

Going public later: replace those five lines with the paid API settings in `docs/AGENT-ENGINE.md` and stop the bridge (`systemctl disable --now gsn-ai-bridge`).

## Checks
- `curl -s http://127.0.0.1:8750/health` shows `{"ok":true,...}`
- `journalctl -u gsn-ai-bridge -f` shows `answered` lines with model and seconds (never the prompt or answer)
- Tests: `node --test tests/subscription-bridge.test.mjs`
