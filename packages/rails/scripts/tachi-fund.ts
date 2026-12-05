/**
 * Fund CoPay's Tachi key with sats from signet BTC, through a Taurus vault. Resumable stages:
 *
 *   node --env-file=../.secrets/keys.env --import tsx packages/rails/scripts/tachi-fund.ts <stage>
 *
 *   address   print the funder's signet address (send signet BTC here; m/84'/1'/0'/0/0)
 *   vault     derive the vault and record it in the state file
 *   l1        deposit the whole funder balance into the vault on signet (wait for 1 conf after)
 *   deposit   onboard the vault amount to the Tachi ledger (TxDeposit, signed once and cached)
 *   register  register the vault on the ledger (TxVaultOpen)
 *   transfer  move all of the funder's ledger sats to COPAY's Tachi key
 *   status    show unspent VTXOs of the funder and COPAY
 *
 * Needs TACHI_FUNDER_MNEMONIC (BIP-39; the vault SDK only funds from an m/84' p2wpkh wallet, so a raw
 * key can't deposit) and COPAY_PRIVATE_KEY. State (non-secret, but needed for exits and to never
 * re-sign a deposit) is kept in ../.secrets/tachi-vault.json.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1.js";
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import { BitcoinCoreRpcClient, WalletAggregator } from "@tachibtc/taurus-wallet-aggregator";
import * as V from "@tachibtc/taurus-vault-core";
import { TACHI_SIGNET_RPC } from "../src/tachiTransport.ts";

const DAEMON = TACHI_SIGNET_RPC;
const BROADCAST = { url: `${DAEMON}/tachi_txBroadcastSync` };
const ESPLORA = "https://mempool.space/signet/api";
const L1_FEE_SATS = 1_000n;
const STATE = join(dirname(fileURLToPath(import.meta.url)), "../../../../.secrets/tachi-vault.json");

const mnemonic = process.env.TACHI_FUNDER_MNEMONIC;
const copayKey = process.env.COPAY_PRIVATE_KEY;
if (!mnemonic || !copayKey) throw new Error("TACHI_FUNDER_MNEMONIC and COPAY_PRIVATE_KEY must be set (use --env-file)");
const copayXOnly = Buffer.from(schnorr.getPublicKey(Buffer.from(copayKey.replace(/^0x/, ""), "hex")));

type State = Record<string, any>;
const state: State = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
const save = () =>
  writeFileSync(STATE, JSON.stringify(state, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n", { mode: 0o600 });

// The hosted node is shared and runs one scantxoutset at a time: wait for our turn.
const rawRpc = new BitcoinCoreRpcClient({ url: DAEMON });
const rpc: typeof rawRpc = Object.assign(Object.create(rawRpc), {
  async call<T>(method: string, params?: readonly unknown[]): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await rawRpc.call<T>(method, params);
      } catch (e) {
        if (!/Scan already in progress/.test(String((e as Error)?.message)) || i >= 30) throw e;
        await new Promise((r) => setTimeout(r, 10_000));
      }
    }
  },
});
const wallet = WalletAggregator.fromMnemonic(mnemonic, { network: "signet", rpc }).addAccount({ addressType: "p2wpkh" });

// Vault user key: the wallet's first receive key, which createVault picks by default (checked below).
const priv = HDKey.fromMasterSeed(mnemonicToSeedSync(mnemonic)).derive("m/84'/1'/0'/0/0").privateKey!;
const signer = V.normalizeTaprootSigner({
  publicKey: Buffer.from(secp256k1.getPublicKey(priv, true)),
  sign: (h: Uint8Array) => Buffer.from(secp256k1.sign(h, priv, { prehash: false })),
  signSchnorr: (h: Uint8Array) => Buffer.from(schnorr.sign(h, priv)),
});
const userXOnly = Buffer.from(signer.publicKey).subarray(1);

const vault = await V.createVault({ network: "signet", userWallet: wallet, validators: { endpoint: `${DAEMON}/tachi_validators` } });
V.verifyVaultP2tr(vault.p2tr);
if (!Buffer.from(vault.userKey.xOnly).equals(userXOnly)) throw new Error("vault user key is not m/84'/1'/0'/0/0");
if (state.vaultAddress && state.vaultAddress !== vault.p2tr.address) throw new Error("vault address differs from saved state");

const nonce = () => V.getAccountNonce(userXOnly, { baseUrl: DAEMON });
const minFee = async () => BigInt((await V.getFeeEstimate({ baseUrl: DAEMON })).minFeeSats); // fee 0 is rejected
type RestVtxo = { id: string; amount: number; spent: boolean; locked: boolean };
const vtxosOf = async (xonly: Buffer): Promise<RestVtxo[]> =>
  ((await (await fetch(`${DAEMON}/tachi_addressVtxos?address=${xonly.toString("hex")}`)).json()) as { vtxos: RestVtxo[] }).vtxos;
const commit = (hash: string) => V.waitForTachiTxCommit(hash, { baseUrl: DAEMON, overallTimeoutMs: 120_000 });

switch (process.argv[2]) {
  case "address":
    console.log(wallet.receiveAddress);
    break;

  case "vault":
    Object.assign(state, { vaultAddress: vault.p2tr.address, userXOnly: userXOnly.toString("hex") });
    save();
    console.log({ vaultAddress: vault.p2tr.address, userXOnly: userXOnly.toString("hex") });
    break;

  case "l1": {
    if (state.l1) throw new Error(`L1 deposit already sent: ${state.l1.txid}`);
    // The SDK's one-deposit-per-vault guard also scans the busy node; check the vault is unused via esplora.
    const seen = (await (await fetch(`${ESPLORA}/address/${vault.p2tr.address}`)).json()) as any;
    if (seen.chain_stats.tx_count || seen.mempool_stats.tx_count) throw new Error("vault address already used");
    await wallet.sync();
    const total = wallet.utxos.reduce((s, u) => s + u.valueSats, 0n);
    const r = await V.depositToVault({
      vault, userWallet: wallet, rpc, amountSats: total - L1_FEE_SATS, feeRateSatVb: 2, skipSync: true, allowRedeposit: true,
    });
    state.l1 = { txid: r.txid, amountSats: r.amountSats, feeSats: r.feeSats, rawTxHex: r.rawTxHex };
    save();
    console.log({ txid: r.txid, amountSats: r.amountSats, feeSats: r.feeSats });
    break;
  }

  case "deposit": {
    if (!state.l1) throw new Error("run l1 first");
    // Deposits are not idempotent: sign once, cache the bytes, only ever rebroadcast those bytes.
    if (!state.deposit) {
      const feeSats = await minFee();
      const amountSats = BigInt(state.l1.amountSats) - feeSats;
      const signed = await V.signTachiTx(V.buildTachiTxDeposit({ userXOnly, amountSats, feeSats, nonce: await nonce() }), signer);
      state.deposit = {
        hex: Buffer.from(V.encodeTachiTx(signed)).toString("hex"),
        vtxoId: V.vtxoIdFromDeposit(signed, 0).toString("hex"),
        amountSats,
        feeSats,
      };
      save();
    }
    const signed = V.decodeTachiTx(Buffer.from(state.deposit.hex, "hex"));
    if (!state.deposit.broadcast) {
      state.deposit.broadcast = (await V.broadcastTachiTx(signed, BROADCAST)).tendermintTxHash;
      save();
    }
    await commit(state.deposit.broadcast);
    state.deposit.committed = true;
    save();
    console.log({ deposit: state.deposit.broadcast, vtxoId: state.deposit.vtxoId });
    break;
  }

  case "register": {
    if (!state.deposit?.committed) throw new Error("run deposit first");
    if (state.register) throw new Error(`already registered: ${state.register.vaultIdHex}`);
    const amt = BigInt(state.deposit.amountSats);
    const fee = await minFee();
    const r = await V.registerVault({
      vault,
      outpoint: { fundingTxid: Buffer.from(state.l1.txid, "hex").reverse(), fundingVout: 0 },
      userSigner: signer,
      inputs: [{ vtxoId: Buffer.from(state.deposit.vtxoId, "hex"), valueSats: amt }],
      outputs: [{ owner: userXOnly, amount: amt - fee }],
      feeSats: fee,
      broadcast: BROADCAST,
      account: { baseUrl: DAEMON },
      confirm: { baseUrl: DAEMON, overallTimeoutMs: 120_000 },
    });
    state.register = { vaultIdHex: r.vaultIdHex, tx: r.broadcast.tendermintTxHash };
    save();
    console.log(state.register);
    break;
  }

  case "transfer": {
    const free = (await vtxosOf(userXOnly)).filter((v) => !v.spent && !v.locked);
    const total = free.reduce((s, v) => s + BigInt(v.amount), 0n);
    const fee = await minFee();
    if (total <= fee) throw new Error(`nothing to transfer (${total} sats)`);
    const tx = V.buildTachiTxLedgerTransfer({
      senderXOnly: userXOnly,
      inputs: free.map((v) => ({ vtxoId: Buffer.from(v.id, "hex"), valueSats: BigInt(v.amount) })),
      to: copayXOnly,
      amountSats: total - fee,
      feeSats: fee,
      nonce: await nonce(),
    });
    const b = await V.broadcastTachiTx(await V.signTachiTx(tx, signer), BROADCAST);
    await commit(b.tendermintTxHash);
    (state.transfers ??= []).push({ tx: b.tendermintTxHash, amountSats: total - fee });
    save();
    console.log({ transfer: b.tendermintTxHash, amountSats: total - fee });
    break;
  }

  case "status":
    for (const [who, k] of [["funder", userXOnly], ["copay", copayXOnly]] as const) {
      const live = (await vtxosOf(k)).filter((v) => !v.spent);
      console.log(who, k.toString("hex"), live.reduce((s, v) => s + v.amount, 0), "sats in", live.length, "vtxos");
    }
    break;

  default:
    throw new Error("stage: address | vault | l1 | deposit | register | transfer | status");
}
