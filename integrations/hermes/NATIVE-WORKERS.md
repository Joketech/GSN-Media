# Existing Mira and native GSN workers

This branch is a local review implementation. It has not been installed on Contabo.
Do not start or replace production services until the owner approves deployment.

Mira remains the owner's existing Hermes `default` profile. There is no replacement
bot, new Telegram webhook, `getUpdates` poller, or copy of personal conversation history.
The five workers run in the GSN Node process. Their queue lives under `GSN_DATA_DIR/agents`.

## Worker operations

- Lyra: search SearXNG, read pages through Firecrawl, return actual excerpts and source links.
  When a private model is configured, produce draft ideas linked to those sources.
  This is not an independent fact-verification service. Set `GSN_NATIVE_IDEAS=1` to
  route new Ideas-tab requests to the native Lyra queue as well. Native requests
  cannot be claimed or answered by the legacy Hermes idea runner. Old requests are
  not silently migrated. Deep mode runs five searches and requires at least three
  readable pages; candidate-review mode drafts eight titles before selection/rewrite.
- Seline: format supplied facts into caption/slide copy. `input.generate: true` requests
  a private-model writing draft. No invented research or automatic approval.
- Spectra: create an editable draft from a current Magic stick template.
- Flux: create a six-second animated SVG. This is not the unavailable MP4 visual worker.
- Relay: create a schedule batch in review state. Existing owner-only publishing gates
  and channel/media validation still apply. Missing media remains visible as a problem.

There are no paid API calls in these adapters. Private-model/search hosting still uses
the owner's server resources. Model configuration accepts private-network HTTP addresses
only, not an arbitrary commercial endpoint. More expensive providers need a separate
cost-aware adapter and owner approval.

## Operator configuration (protected environment, not committed files)

`GSN_LOCAL_MODEL_URL` is an OpenAI-compatible private model base such as
`http://ollama:11434/v1`. `GSN_LOCAL_MODEL` is the installed model name.
For Ollama, set `GSN_LOCAL_MODEL_PROTOCOL=ollama`: this uses its documented native
chat API with a bounded CPU context/output, rather than uncontrolled default context.
Short writing uses a 1024-token context, 128 output-token cap, and a required caption
schema. Slides are formatted deterministically from that caption. Idea work uses
a larger, bounded context; all model calls share one in-process model queue.
Private inference is asynchronous and may take minutes on the current CPU-only host.
See https://docs.ollama.com/api/chat for the underlying native API contract.
`GSN_SEARXNG_URL` and `GSN_FIRECRAWL_URL` must be reachable from the GSN process;
optional `GSN_FIRECRAWL_KEY` remains in the environment. Docker container IPs are not
stable service names. Port/network mappings must be checked during deployment.

The owner's report on 27 November 2026 identified `qwen2.5:3b`, SearXNG at host
loopback port 8888, and Firecrawl at host loopback port 3002. Discovery is not an
end-to-end execution test. The visual worker reported unavailable.

## Mira assignment API

All endpoints are under `/api/v1`, with normal workspace authentication. A workspace
agent Bearer key can submit tasks; it cannot grant publication approval.

`POST /agents/tasks`, header `Idempotency-Key: <unique assignment key>`:

```json
{"agent":"Seline","title":"Campaign draft","input":{"headline":"Plan your next campaign","facts":"Use only these supplied facts.","cta":"Review the draft in the studio."}}
```

`GET /agents/tasks` lists the latest 100 tasks in the authenticated workspace.
`GET /agents/tasks/{id}` returns status and output. States are queued, running,
completed, needs_attention, failed, interrupted and cancelled. A restarted running
task becomes interrupted; it is never silently re-executed. Only the owner can cancel
queued tasks through `POST /agents/tasks/{id}/cancel`.

The bundled credential-loading client supports:

```sh
python3 /opt/gsn-media/integrations/hermes/gsn.py agent-status
python3 /opt/gsn-media/integrations/hermes/gsn.py assign --json /path/to/assignment.json --key studio-task-001
python3 /opt/gsn-media/integrations/hermes/gsn.py assignment TASK_UUID
```

These are instructions for the already running Mira to use after installation, not
an automatic registration in her personal profile. The owner or Mira must add this
contract to her existing approved skill/tool context. No Hermes HTTP API is required.

## Outbound alerts through existing Hermes CLI

Prefer `node integrations/hermes/mira-bridge.mjs`. The default transport calls:

```sh
hermes -p default send --to 'telegram:VERIFIED_NUMERIC_CHAT_ID:VERIFIED_NUMERIC_TOPIC_ID' --file /private/notification.txt --json
```

The target must be verified with the owner. Never guess a destination from a display
name, and do not use an unqualified Home alias. CLI arguments are passed as an array,
without a shell. The bridge reads a real `success` plus `message_id` receipt. It does
not need the Telegram bot token. A direct-bot adapter is optional only when explicitly
configured, verifies the existing bot ID, and never polls messages.

Protected environment names:

- `GSN_URL`: local or HTTPS studio base.
- `GSN_AGENT_TOKEN`: existing workspace-scoped agent key.
- `GSN_PUBLIC_URL`: owner-accessible dashboard URL; a VPS loopback URL will not work on a phone.
- `GSN_MIRA_PROFILE`: `default` for the existing Mira.
- `GSN_MIRA_TARGET`: explicitly verified numeric `telegram:chat:topic` destination.
- `GSN_MIRA_RECEIPT_DIR`: private writable directory for delivery receipts.
- `GSN_HERMES_COMMAND`: optional absolute Hermes executable path.

Run `--once` for an owner-authorized delivery test; normal mode checks every three
seconds. Completion and attention events are persisted. The bridge claims each alert
before sending and saves its receipt before acknowledging GSN. If the send outcome
is unknown, the event remains `sending` and is not automatically sent again. Inspect
Telegram before manual reconciliation. Pending/uncertain alerts must not be called
delivered. A bridge heartbeat alone does not prove that Mira has read or reasoned
about an assignment; it proves that the notification adapter has checked in.

For a limited acceptance test, `GSN_MIRA_TASK_IDS` can contain comma-separated task
UUIDs. Only those assignments can send alerts. Older pending alerts remain pending;
the review never marks them delivered or discards them. Omit this restriction for
normal operation after the owner approves installation.

## Acceptance

Automated tests cover real local task artifacts, queue restart behavior, idempotency,
workspace isolation, publishing restrictions, source extraction adapters, and receipt
recovery. Mock Telegram transport tests do not count as a live Telegram delivery.
The live acceptance needs a completed real assignment, the verified existing chat/topic,
a real Hermes delivery receipt, and owner confirmation of the alert. Do not claim that
the existing Mira is connected until her actual assignment path has been exercised.

The local review verified automatic completion and attention-needed alerts with real
Telegram receipts 198 and 199, after the earlier manual transport check. The Node
bridge claimed the two selected events, invoked the existing Hermes CLI through a
temporary Python transport over the owner's SSH connection, saved the receipts and
acknowledged both events. No production service or package was installed. The test
transport uses a separate, temporary local API credential held only in memory.
Older test alerts were deliberately excluded and remain pending. This does not mean
that Mira has loaded the new assignment contract or that production alerts are enabled.

The corrected short-caption request passed four live private-model runs (about
15–51 seconds). This confirms the exercised short-brief path, not unrestricted
long-form writing reliability. Private-model drafts still require factual/editorial
review. The CPU-only host can take several minutes for an Ideas request.

The subsequent dashboard audit exercised a real source-backed Lyra run: three draft
ideas linked to pages actually read. Native Ollama requests now constrain citation
indices with a schema; malformed or unsupported citations still fail visibly. The
Ideas page opens its own requests, carries the selected idea's copy into a draft,
and shows native research as source research requiring human review. Native wait
information uses completed runs when available, rather than the old short baseline.

The audit also corrected physical PDF paper sizes and editor navigation between
sizes in a pack. PNG, JPG, PDF, HTML and a vertical H.264 MP4 were downloaded in the
browser. Browser MP4 is a slide export; it does not turn the native Flux SVG worker
into an MP4 rendering service. Social publishing remains disconnected in this review.
