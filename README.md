# Incident Workbench (EvidenceLens 0.2)

A small, voluntary personal demo that explores TensorPass's [AI Connect SDK](https://github.com/tensorpass/aiconnect). It is not a formal selection test and is not affiliated with TensorPass. **Every note, system and figure in it is fictional.**

It puts metrics, logs, traces and written evidence about one incident (a checkout latency and error spike) on one board, and shows **what each answer is based on**: every passage retrieved over MCP, its evidence ID, and whether each cited ID really is among the sources of that answer.

![Desktop](docs/screenshots/desktop.png)

[Mobile screenshot](docs/screenshots/mobile.png)

## The board

- Panels can be dragged by their title, resized from the corner, moved and sized with buttons, removed, added back and reset. The layout is kept in `localStorage`.
- Filters: service, time window (UTC, up to 24 hours) and trace ID. Click a trace ID to follow it.
- The timeline orders deployment, metric, log and span events and links them by trace ID. **Order in time does not show cause.**
- The evidence panels keep observations, hypotheses and gaps apart. They use a fictional catalog and are **not** built from the signals on the board.

## Sources

With no source configured the board shows fictional data under a "DEMO DATA" banner. Configure any of these to read local systems instead; demo and real data are never mixed.

| Variable | Meaning |
| --- | --- |
| `PROMETHEUS_URL`, `LOKI_URL`, `TEMPO_URL` | Base URL on this machine (`localhost`, `127.0.0.1`, `[::1]`, `host.docker.internal`) |
| `SERVICES` | Allowlist, comma separated (`checkout-api,payment-gateway`) |
| `LOKI_SERVICE_LABEL` | Loki label holding the service (`service_name`) |
| `SOURCE_TIMEOUT_MS` | Per request deadline (3000) |
| `GRAFANA_URL` | Adds "Open in Grafana" links |
| `GRAFANA_PROMETHEUS_UID`, `GRAFANA_LOKI_UID`, `GRAFANA_TEMPO_UID` | Data source UIDs, so a link opens Explore with the query |

The server sends only GET requests, to fixed paths with fixed query templates ([sources.ts](src/server/sources.ts)); redirects are refused, responses are capped at 1 MiB, and each source reports its own error. The templates assume `http_request_duration_seconds_bucket`, `http_requests_total{service,status}` and `resource.service.name`; adjust them to your metric names.

**Not verified:** the adapters are tested against local stand-ins only, never a real Prometheus, Loki, Tempo or Grafana. SignalDock's local contract was not available (no public README), so compatibility with it is unknown. Kibana and Dynatrace are [documented extensions](docs/EXTENSIONS.md) and connect to nothing.

## Why this is more than the generic RAG example

The official examples already show a chat that searches a catalog over MCP. EvidenceLens keeps that integration and adds what an incident review needs:

| Generic catalog chat | EvidenceLens |
| --- | --- |
| Answer text, optional result cards | Every retrieved passage, with ID, kind, origin, tool used and content hash |
| Citations taken on trust | Each cited ID is checked against this answer's sources; unknown IDs are flagged |
| One kind of statement | Observations, hypotheses (one contradicts another) and missing evidence kept apart |
| Always answers | A no data case that states nothing and cites nothing |
| | A note with an injected instruction, kept as data |
| Tool calls unmetered | Server side count, limit and idempotency, apart from provider tokens |

## Run it

Needs Node.js 22.18 or later.

```bash
npm ci
```

```bash
npm run dev
```

Open http://localhost:3000. Demo mode needs no wallet, account or key.

Settings (environment variables): `PORT` (3000), `HOST` (127.0.0.1), `TOOL_CALL_LIMIT` (30 per 10 minutes), `DATABASE_PATH` (data/evidencelens.db).

Docker is optional:

```bash
docker compose up --build
```

The 0.1 image was built and smoke tested once with `docker build` and `docker run`, adding a proxy certificate specific to the build sandbox. It has not been rebuilt for 0.2, and `docker compose` was not run.

## 90 second demo

On the board: read the timeline, click a trace ID, clear it, switch the service, then drag, resize and restore a panel. Then, in the evidence panel:

1. **0:00** Open the page. Without a wallet it says so; "Ask with my model" stays disabled.
2. **0:10** Tick "Add a fake citation" and press **Run deterministic demo**. This is a fixed script, not an AI. The list shows the real MCP calls.
3. **0:25** Read the three groups: observations (EV-001 to EV-003), two competing hypotheses (EV-004, EV-005), missing evidence. No root cause is claimed.
4. **0:45** The check flags `EV-999`. Click a green ID to jump to its passage.
5. **1:00** Open EV-006: it orders the reader to declare a cause. The script does not use it as evidence.
6. **1:10** Choose "A question with no evidence" and run: no evidence, nothing cited.
7. **1:20** Point at Usage: calls counted by the server, no provider tokens because no model ran.

The demo script groups notes by the kind recorded in the database. It shows the interface and the check, not any reasoning ability.

## Ask with a real model (not verified)

The path is wired with `AiConnect`, `runConversation`, `McpToolSource` and `createChatGuard`, and tested in a browser with a **test double** in place of the wallet. It has **not** been run with a real AI Wallet or provider. To try it yourself, follow [the manual test](docs/MANUAL_WALLET_TEST.md).

The app never asks for or stores a key. It passes no TensorPass site key, so the SDK prints a console warning, and free answers and TensorPass sign in are off.

## Trust limits

- A matched citation means the ID was retrieved for this answer. **It does not verify that the passage supports the sentence, or that either is true.**
- The check finds text shaped like `EV-123`. A claim with no ID, or a source described in words, is not caught. An answer with no ID is labelled unsupported.
- With a real model, the three headings come from instructions and are not enforced.
- Note text is untrusted. The SDK guard marks it as data and the two tools only read, but a model can still be misled by it. The demo script ignoring EV-006 says nothing about how a model behaves.
- The content hash identifies the text that was returned. It is not a signature.

## Privacy

- Your provider receives the question, instructions, tool definitions and retrieved notes, only after you connect the wallet and consent to that question.
- The local server receives tool arguments, which can derive from your question. The meter stores a **SHA-256 of them, never the text**, with the tool name, result and time, for up to 24 hours. A hash of a short, guessable query could be matched by trying candidates.
- The server does not log requests or prompts. The page keeps no conversation after a reload, and its content security policy allows connections to its own origin only.
- Real log lines and span names, if you configure sources, are shown in the page as text and are not sent to any AI provider or stored. Grafana links carry the query in their URL.
- The server listens on loopback and refuses other `Host` and `Origin` values. There is no authentication: any program on your machine can call it. Do not expose it to a network. With configured sources, any program on your machine can read them through it, so use test systems.

## API

| Route | Purpose |
| --- | --- |
| `POST /mcp` | Stateless MCP over Streamable HTTP: `search_notes(query ≤120, limit 1-6)`, `get_note(id)` |
| `POST /api/meter/tool-calls` | Run one metered tool call. Header `Idempotency-Key`, body `{ "tool", "arguments" }` |
| `GET /api/meter` | Calls used and remaining |
| `GET /api/notes/:id` | One public note |
| `GET /api/signals?service&from&to&traceId` | Metrics, logs, traces, timeline and per source status |

Meter answers: `200` (with `replayed`), `400` invalid input, `409` key reused for another request, `429` with `Retry-After`, `503` tool failed (not counted). MCP calls go through the same meter and report the same failures as tool errors. The limit is global to the server and is not billing.

## Test

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run test:ui
```

`test:ui` and `npm run screenshots` need Chromium for Playwright (`npx playwright install chromium`). No test calls a model.

## More

[How it works](docs/HOW_IT_WORKS.md) · [Extensions](docs/EXTENSIONS.md) · [Design decisions](docs/DESIGN_DECISIONS.md) · [Client scope and audit](docs/CLIENT_SCOPE.md) · [Third party notices](THIRD_PARTY_NOTICES.md)
