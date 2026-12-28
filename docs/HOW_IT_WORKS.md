# How it works

```mermaid
sequenceDiagram
    actor Person
    participant Page
    participant Wallet as AI Wallet
    participant Provider
    participant MCP as Local MCP server
    Person->>Page: Connect
    Page->>Wallet: connect()
    Wallet->>Person: approve this site?
    Person->>Page: question + consent + Ask
    Page->>Wallet: chat(messages, tools)
    Wallet->>Provider: request on the person's account
    Provider-->>Page: tool call (through the wallet)
    Page->>MCP: search_notes / get_note
    MCP-->>Page: passages with IDs
    Page->>Wallet: chat(... tool result)
    Provider-->>Page: answer (through the wallet)
    Page->>Page: check cited IDs against this answer's sources
```

- **Consent:** the wallet approves the site once; the page asks again for every question, and editing the question clears the box.
- **Sources:** the page records what each tool call returned during the run. Sources of earlier runs never count.
- **Bounds:** 5 model steps, 8 tool calls per model answer, a Stop button, 30 tool calls per 10 minutes on the server, 8 KB request bodies.
- **Demo mode:** `search_notes`, then `get_note` for each hit, then grouping by kind. No wallet or model.
- **Metrics:** the server counts tool calls it executed. Token figures are whatever the provider reports through the wallet; they may be absent, and are not sent to the server. Neither is billing.
