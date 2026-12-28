# Scope and audit, for a client

**Delivered:** local demo of evidence grounded incident questions over a fictional catalog, with a read only MCP server, a metered tool endpoint, a deterministic demo mode and AI Wallet wiring.

**Not included:** real data, authentication, multiple users, deployment, billing, conversation history, evaluation of model answers.

| Area | State |
| --- | --- |
| Credentials | None requested or stored by the app. An SDK web sign in is never started, and the CSP blocks its hosts |
| Data sent to a provider | Only after wallet approval and per question consent |
| Writes from the model | None possible through the offered tools |
| Prompt injection | One test note; inert in the demo script. Not evaluated with a model |
| Abuse limits | Input, body, result and rate limits. No protection against other local programs |
| Verified | Type check, API and MCP tests, browser tests with a wallet test double, Docker image build and smoke test |
| Not verified | Real AI Wallet and provider, `docker compose`, TensorPass's website docs (integration follows the GitHub README and the npm package 0.1.29 types) |

**Before any real use:** authentication and per user limits, access control on sources, a data processing review for the providers, an evaluation set with known answers, and TLS behind a reverse proxy.
