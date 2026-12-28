# Scope and audit, for a client

**Delivered:** (0.2) a board over local Prometheus, Loki and Tempo with filters and a correlated timeline; (0.1) a local demo of evidence grounded incident questions over a fictional catalog, with a read only MCP server, a metered tool endpoint, a deterministic demo mode and AI Wallet wiring.

**Not included:** real data, authentication, multiple users, deployment, billing, conversation history, evaluation of model answers.

| Area | State |
| --- | --- |
| Credentials | None requested or stored by the app. An SDK web sign in is never started, and the CSP blocks its hosts |
| Observability access | Read only GETs to configured local addresses, allowlisted services, bounded |
| Data sent to a provider | Only after wallet approval and per question consent |
| Writes from the model | None possible through the offered tools |
| Prompt injection | One test note; inert in the demo script. Not evaluated with a model |
| Abuse limits | Input, body, result and rate limits. No protection against other local programs |
| Verified | Type check, API and MCP tests, browser tests with a wallet test double, Docker image build and smoke test (0.1 only) |
| Not verified | Real AI Wallet and provider, real Prometheus, Loki, Tempo and Grafana, SignalDock compatibility, `docker compose`, TensorPass's website docs (integration follows the GitHub README and the npm package 0.1.29 types) |

**Before any real use:** authentication and per user limits, access control on sources, a data processing review for the providers, an evaluation set with known answers, and TLS behind a reverse proxy.
