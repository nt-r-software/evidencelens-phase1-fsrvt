# Design decisions

| Decision | Why | Alternative, and when it would be better |
| --- | --- | --- |
| Core SDK with own interface | Passages and citation status are the product | `AiChatPanel` or web components, for a plain site chat |
| Wallet only | The page never holds a credential | OpenRouter or TensorPass sign in, to reach visitors without the wallet (the credential then lives in the page) |
| No site key | No external account or beacons in a local demo | A key, for free answers and listing on a deployed site |
| Keyword search over SQLite (`node:sqlite`) | Six notes, no native dependency | FTS5 or embeddings, for a real corpus |
| Stateless MCP, two read tools | Small surface, nothing to write or execute | Sessions and tool approval, once a tool changes data |
| One meter for MCP and HTTP | One place to enforce limit and idempotency | Per user quotas in a shared store, once there is authentication |
| IDs checked mechanically | Cheap, deterministic, explainable | Quote or entailment checks, which can test support but add error of their own |
| TypeScript run by Node, esbuild for the page | No server build step | A framework, if the interface grows |

## Metrics and limits

Available: tool calls counted by the server, provider reported tokens per question, citation matches per answer. Not available: cost, latency, answer quality, or retrieval recall. The catalog is too small to measure retrieval, and no model output was evaluated.
