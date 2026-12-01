# GitHub, Docker, and VPS deployment

## Architecture

`Node dashboard/API (built-in agents) → private CPU workers (voice, background removal)`

One CPU server runs the dashboard, the built-in agents, background removal and optional voice generation. Model weights and output/job records use named Docker volumes. The agents' AI and research tools are set up in [docs/AGENT-ENGINE.md](docs/AGENT-ENGINE.md).

## Local smoke test

```sh
docker compose config --quiet
docker compose up -d --build app
docker compose --profile voice up -d --build
```

Open `http://localhost:4188`, then **AI creation → Refresh workers**. An offline worker is reported as unavailable; no generation is simulated. Voice jobs need a clean 3–30 second sample, its exact transcript, and the new text to speak. CPU synthesis may be slow.

## Server deployment

Run `bash deploy/setup-v1.sh` before starting the app. It creates the `GSN_AGENT_TOKEN` access key without displaying it and preserves existing settings. The loopback/SSH-tunnel setup needs no public proxy. The steps below also cover optional future HTTPS hosting.

1. Install Docker Engine/Compose on the Linux host and clone this repository.
2. Run `bash deploy/preflight.sh` to inspect Docker, RAM, disk, and GPU availability.
3. Copy `.env.example` to `.env`, set the real domain, and configure DNS.
4. Generate the owner password hash with `docker run --rm -it caddy:2-alpine caddy hash-password`. Keep the hash single-quoted in `.env`; do not commit credentials.
5. Start the owner studio:

```sh
docker compose --profile voice --profile public up -d --build
```

The app port stays bound to loopback. Only Caddy publishes 80/443. The worker ports are internal. A real domain and correct Basic Auth configuration are required for public deployment.

## Contabo VPS quick path (SSH tunnel, no domain)

On a CPU-only Contabo VPS with Docker installed:

```sh
git clone https://github.com/Joketech/GSN-Media.git && cd GSN-Media
bash deploy/preflight.sh
bash deploy/setup-v1.sh
docker compose --profile voice up -d --build app voice
```

Then, from your own computer, open a tunnel and browse to `http://localhost:4188`:

```sh
ssh -L 4188:127.0.0.1:4188 YOUR_USER@YOUR_SERVER_IP
```

The app only listens on the server's loopback address and rejects any request whose `Host` header is not `localhost`, `127.0.0.1` or `SITE_DOMAIN`. Opening `http://YOUR_SERVER_IP:4188` directly therefore returns **403 Invalid local host** by design. To serve it publicly, set `SITE_DOMAIN`, point DNS at the server and use the `public` profile as described above. The `gpu` profile cannot run on a CPU-only VPS.

## Voice model

| Task | Model | License / source |
|---|---|---|
| Voice-reference narration | Qwen3-TTS 0.6B Base | [Apache 2.0 model card](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base) |

The GPU visual worker (text-to-video and image models) was removed in December 2026 because the server has no GPU. AI video will return as a separate service with its price shown before each run.

## GitHub Container Registry

Manually run **Build GSN containers** in GitHub Actions. It builds/pushes the app, voice and cutout images to the repository's lowercase GHCR namespace. Private packages require a registry login on the server; keep tokens out of files and logs.

With `.env` configured, use:

```sh
bash deploy/update.sh
```

`compose.vps.yaml` uses `IMAGE_PREFIX` and `IMAGE_TAG`; prefer an immutable commit tag to `latest`. The workflow does not invent SSH credentials or deploy to an unspecified account.

## Verification gate

The source/Compose checks are not a completed deployment. Before use, build containers, confirm worker health, submit narration using the owner's sample, import those results into the editor, and verify the exported audiovisual film. These model-inference checks have not yet been completed in this project.

The worker queue is bounded and serial; active inference cancellation, automatic retries, multi-user authorization, server-side project/media migration, and server-side final-film MP4 encoding are not implemented. A worker restart marks unfinished jobs interrupted. The existing editor exports WebM in the browser.

References: [Qwen3-TTS usage](https://github.com/QwenLM/Qwen3-TTS).

## Background removal, accounts and Postiz

- **Cutout worker.** `cutout` runs with the default stack (no profile) and needs about 2 GB of RAM. Its three models are baked into the image, so it needs no internet at run time. The Containers workflow builds and pushes it as `cutout`, and `deploy/update.sh` pulls it.
- **Postiz.** Deploy Postiz separately from its official docs. Then either set `POSTIZ_API_URL` and `POSTIZ_API_KEY` in `.env` (single owner) or, after turning on accounts, enter each workspace's Postiz address and key on the Team page. Keys are stored in the app data volume, never in Git.
- **Accounts.** Off until the owner opens Team and clicks "Turn on accounts". Do this immediately after the first deploy: the first person to do it becomes the administrator. Back up the `app-data` volume; it holds accounts, designs and the schedule.
- **Going live.** Posting stays in dry-run until a manager switches live mode and each platform on in Schedule → Setup. Send a test draft first.
