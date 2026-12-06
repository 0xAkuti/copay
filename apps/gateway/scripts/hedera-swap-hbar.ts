/**
 * Swap an account's HBAR for USDC on SaucerSwap V1 (Hedera mainnet), through the JSON-RPC relay with its ECDSA key.
 * The account must already hold (be associated with) USDC; a first USDC receipt needs ~1M gas instead.
 *
 *   node --env-file=../.secrets/keys.env --import tsx apps/gateway/scripts/hedera-swap-hbar.ts MAINNET_AGENT 15
 */
import { createPublicClient, createWalletClient, defineChain, http, parseAbi, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const [who, hbarStr] = process.argv.slice(2);
if (!who || !hbarStr) throw new Error("usage: <NAME> <hbar>");
const ROUTER = "0x00000000000000000000000000000000002e7a5d"; // SaucerSwap V1 router 0.0.3045981
const WHBAR = "0x0000000000000000000000000000000000163b5a"; // 0.0.1456986
const USDC = "0x000000000000000000000000000000000006f89a"; // 0.0.456858
const hedera = defineChain({ id: 295, name: "Hedera", nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 }, rpcUrls: { default: { http: ["https://mainnet.hashio.io/api"] } } });
const abi = parseAbi([
  "function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)",
  "function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)",
]);
const account = privateKeyToAccount(process.env[`${who}_PRIVATE_KEY`] as Hex);
const pub = createPublicClient({ chain: hedera, transport: http() });
const wallet = createWalletClient({ account, chain: hedera, transport: http() });

const tinybars = BigInt(Math.round(Number(hbarStr) * 1e8)); // the router sees msg.value in tinybars
const path = [WHBAR, USDC] as const;
const [, out] = await pub.readContract({ address: ROUTER, abi, functionName: "getAmountsOut", args: [tinybars, [...path]] });
const min = (out! * 98n) / 100n;
console.log(`${hbarStr} HBAR → ~${Number(out) / 1e6} USDC (min ${Number(min) / 1e6})`);
const hash = await wallet.writeContract({
  address: ROUTER,
  abi,
  functionName: "swapExactETHForTokens",
  args: [min, [...path], account.address, BigInt(Math.floor(Date.now() / 1000) + 600)],
  value: parseEther(hbarStr), // the relay takes value in 18 decimals
  gas: 400_000n,
});
const r = await pub.waitForTransactionReceipt({ hash });
console.log(`${r.status}  https://hashscan.io/mainnet/transaction/${hash}`);
