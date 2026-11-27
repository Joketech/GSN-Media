---
name: gsn-media
description: Create GSN video, voice, social posts and animations.
platforms: [linux]
---

# GSN Media studio

Use the private GSN v1 API on Contabo for daily content jobs. The client is `/opt/gsn-media/integrations/hermes/gsn.py`; read [README.md](README.md) for commands and [API.md](API.md) for payloads. Do not read or print the access key; the client loads it from the server's protected `.env`.

## Roles

Mira remains the owner's existing Hermes personal assistant and orchestrator. The
owner now wants Lyra, Seline, Spectra, Flux and Relay to be hand-coded studio workers,
not five additional Hermes agents. Read [NATIVE-WORKERS.md](NATIVE-WORKERS.md) and
check `gsn.py agent-status` before assigning studio work. Use `gsn.py assign --json
/path/to/assignment.json --key <stable-key>` and `gsn.py assignment <task-id>` to
delegate and inspect results. Do not launch Hermes sub-agents under these names.
These commands require the reviewed native-worker version to be installed; a missing
endpoint is a setup problem, not successful work. Keep personal conversation history
separate from the studio: submit only the brief needed for the assignment.

Lyra researches sources/ideas; Seline formats facts or uses a configured private model;
Spectra creates editable drafts; Flux's native output is currently animated SVG;
Relay prepares review-only schedule batches. Native Flux is not an MP4 renderer.
Do not mark missing model, research or visual services as ready.

## Procedure

1. Read the user's daily brief: topic, deliverables, selected voice, formats, deadlines, and any GPU budget. Inspect `health`, `voices`, and existing `jobs`.
2. For sourced claims, let Lyra supply evidence; Seline prepares the copy. Mark generated footage as illustrative rather than presenting it as a recording of a real event.
3. Use a stable key such as `2026-11-05-project-scene-01-v1` for the same intended job. Reusing the same key and identical content returns that job. Never create a fresh key merely because a response was lost.
4. Submit once; poll `status` or `wait`. GPU jobs require an available GPU worker and the user's generation authorization/budget. Do not start paid rentals from this skill.
5. If a job is interrupted or submission is unconfirmed, inspect worker history before resubmitting. If a job fails, report the error. A changed prompt/revision gets a new explicit revision key.
6. Download completed outputs into the chosen project directory. Check media plays or HTML/SVG renders. Report result IDs, output paths, source citations, and any limitations to Mira/the user.
7. Leave outputs pending review. Only the owner approves in the dashboard. The studio
can send approved scheduled posts through separately configured destinations; native
workers cannot approve, enable live mode or bypass publishing gates.

## Daily operation

Use the schedule and timezone the user actually chooses; this package does not install
business cron jobs. Mira coordinates assignments and reports completion/attention.
The outbound bridge uses the existing `default` Hermes profile and an explicitly
owner-verified numeric Telegram chat/topic. `hermes send` delivers notifications;
it does not automatically cause Mira to reason about them. Do not poll Telegram,
replace webhooks, create another bot, or use an unqualified Home destination.
GPU offline status does not mean success: report which video jobs are blocked.
Voice samples remain on the server; do not transmit them to other services.

## Verification

Check returned state, not a successful HTTP response alone. A completed video must have a playable MP4; narration a WAV; social/animation jobs an HTML result. A four-second generated clip is one scene, not a full documentary. The original footage editor supports manual browser assembly; automated timeline editing and final-film encoding are not v1 API endpoints.
