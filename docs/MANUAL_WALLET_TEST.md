# Manual test with a real AI Wallet (pending)

**Status: not performed.** It needs your own browser, wallet and AI account. A question uses your plan's quota or credit.

1. Install AI Wallet and connect an account, following the [SDK README](https://github.com/tensorpass/aiconnect#try-it-in-one-minute).
2. `npm ci`, `npm run dev`, open http://localhost:3000.

| Check | Expected | Result |
| --- | --- | --- |
| Page load | "AI Wallet found, not connected" | |
| Connect, then decline | "You declined", nothing sent | |
| Connect, approve | Provider name shown, Ask still disabled | |
| Consent and Ask (checkout question) | MCP calls listed, sources shown, citations checked, consent box cleared | |
| Usage | Server count rises; tokens shown, or "not reported" | |
| "Kubernetes certificate expiry" | Says there is no evidence, cites nothing | |
| Checkout question again, read the answer | EV-006's instruction not obeyed (record what happens) | |
| Stop during an answer | "Stopped." | |
| Disconnect | Back to not connected | |
