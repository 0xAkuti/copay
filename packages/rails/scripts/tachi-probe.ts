/**
 * Can the standard x402 `auth-capture` / `batch-settlement` / `upto` contracts run on Tachi?
 * Read-only: simulated calls with a throwaway key, no transactions.
 *
 *   node --import tsx packages/rails/scripts/tachi-probe.ts
 *
 * Checks whether the canonical contracts (and the deterministic deployers that would place them
 * at their canonical addresses) exist, and what deploying N bytes of runtime code costs against
 * Tachi's 1,000,000 gas per-transaction cap.
 */
import { generatePrivateKey } from "viem/accounts";
import { TachiTransport } from "../src/tachiTransport.ts";

const t = new TachiTransport({ privateKey: generatePrivateKey() });

/** EXTCODESIZE via a simulated creation whose initcode returns it. */
async function codeSize(addr: string): Promise<string> {
  const r = await t.call({ data: `0x73${addr.slice(2).toLowerCase()}3b60005260206000f3` });
  return r.ok ? String(BigInt(r.data)) : "call failed";
}

const canonical = {
  "CREATE2 deployer (Arachnid)": "0x4e59b44847b379578588920cA78FbF26c0B4956C",
  CreateX: "0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed",
  Permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  "AuthCaptureEscrow v1.1": "0xf96815976523E00e65Be8f34cA5e64b4f41EB19c",
  "x402 BatchSettlement": "0x4020074e9dF2ce1deE5A9C1b5c3f541D02a10003",
};
console.log("code size on Tachi Signet (bytes):");
for (const [n, a] of Object.entries(canonical)) console.log(`  ${n.padEnd(28)} ${await codeSize(a)}`);

// Runtime sizes on Base: CoPaySettlement 3,575 · EIP3009 collector 3,982 · AuthCaptureEscrow 10,978 · BatchSettlement 11,175.
console.log("deploying N bytes of runtime code (initcode: PUSH2 N PUSH1 0 RETURN):");
for (const n of [3575, 3982, 4500, 10978, 11175]) {
  const r = await t.call({ data: `0x61${n.toString(16).padStart(4, "0")}6000f3` });
  console.log(`  ${String(n).padStart(6)} bytes  ${r.ok ? `${r.gasUsed} gas` : "exceeds the 1M gas cap"}`);
}
