# Third party notices

Installed from npm at the versions pinned in `package-lock.json`. Each package's license text ships in `node_modules/<package>`.

| Package | License | Used in |
| --- | --- | --- |
| [@tensorpass/aiconnect](https://github.com/tensorpass/aiconnect) | Apache-2.0 | browser bundle, server (idempotency key constant) |
| [@modelcontextprotocol/client](https://github.com/modelcontextprotocol/typescript-sdk), core | Apache-2.0 | browser bundle |
| [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) | MIT | server |
| @opentelemetry/api | Apache-2.0 | browser bundle (dependency of the MCP client) |
| eventsource-parser, eventsource, pkce-challenge, zod, jose | MIT | browser bundle (dependencies) |

AI Connect NOTICE:

> AI Connect
> Copyright 2026 TensorPass
>
> This product includes software developed by TensorPass (https://tensorpass.app).

The names AI Connect, AI Wallet and TensorPass are their owner's and are not licensed by the Apache License. This project is an unaffiliated personal demo.
The server's stateless MCP handling follows the pattern of the SDK's `examples/web-components` (Apache-2.0).
