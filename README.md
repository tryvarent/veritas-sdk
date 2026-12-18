# Veritas SDK

Typed, read-only access to Robinhood Chain transaction evidence. Extracted from the tested Varent browser adapter; independently buildable for Node.js and browser applications. The native multi-chain Python implementation and Hermes/MCP integration remain in [Veritas](https://github.com/tryvarent/veritas).

## Build and run

Requires Node.js 22.18+.

```sh
git clone https://github.com/tryvarent/veritas-sdk.git
cd veritas-sdk
npm ci
npm test
npm run build
npm run verify -- 0x5ecd1bf04295e885f9b18b8dbaf8050dfc7cad6a81f62d5a56d1b4cf6759dfa4
```

```ts
import { verifyTransaction, weiToEth } from "./dist/evidence.js";
const report = await verifyTransaction(hash);
console.log(report.display_report);
if (report.verdict === "provider_agreement" && report.summary.transaction_value_wei !== null) {
  console.log(weiToEth(report.summary.transaction_value_wei));
}
```

The SDK does not require a wallet, paid API key, or model. It is not yet published on npm. Browser access requires HTTPS or localhost and RPC CORS support. The two fixed public RPC providers may rate-limit requests or share infrastructure. Only Robinhood mainnet (4663) is supported by this SDK version.

## Contract

The returned report includes separate provider observations, a deterministic summary, exact decimal wei strings, and a SHA-256 content identifier. The fixture matches the native Python engine's historical report byte-for-byte at the canonical JSON level. The digest is not a signature; receipt agreement does not prove finality, bridge delivery or token delivery. Report errors and missing data are explicit.

A custom RPC transport may be injected for tests. Production uses only the four read-only RPC methods and fixed allowlisted URLs. No writes, signing, or execution are implemented.

See [Varent](https://tryvarent.tech) for the website and [evidence-spec](https://github.com/tryvarent/evidence-spec) for validation and version semantics.
