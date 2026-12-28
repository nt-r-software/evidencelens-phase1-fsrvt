# Possible extensions (not implemented, nothing connects)

A source is an entry in `ADAPTERS` (`src/server/sources.ts`): a configured base URL and a `read` function returning metrics, log lines or spans for the validated filters.

| System | What an adapter would need |
| --- | --- |
| Kibana / Elasticsearch | A read only role and a fixed search on one index pattern. The Elasticsearch search API accepts POST, so the GET only rule needs an explicit decision |
| Dynatrace | A token with read scopes for metrics, logs and traces, kept on the server. That adds authentication and a non local host, both outside the current scope |

Either one needs a review of credentials, data classification and cost before any code.
