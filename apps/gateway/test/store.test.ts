import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CoPay } from "@copay/sdk";
import { createPayer } from "@copay/sdk/payers";
import { TACHI_CHAIN_ID } from "@copay/rails";
import type { PrivateKeyAccount } from "viem/accounts";
import { Store } from "../src/store.ts";
import { BASE, startHarness, type Harness } from "./harness.ts";

let h: Harness;
let dir: string;
let dbPath: string;

const client = async (a: PrivateKeyAccount, appFetch: typeof fetch) =>
  new CoPay({ url: BASE, account: a, x402: await createPayer({ evm: { account: a, tokens: [{ chainId: TACHI_CHAIN_ID, token: h.rail.token }] } }), fetch: appFetch });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "copay-store-"));
  dbPath = join(dir, "copay.sqlite");
  h = await startHarness(["alice", "bob", "carol"], { store: new Store(dbPath) });
}, 90_000);

afterAll(() => {
  h?.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("SQLite persistence across a restart", () => {
  it("keeps credits, books, owned purchases and cached responses", async () => {
    const alice = await client(h.A.alice!, h.appFetch);
    const bob = await client(h.A.bob!, h.appFetch);
    expect((await alice.fetch("btc-risk", { asset: "BTC" })).receipt?.decision).toBe("BUY_NOW");
    h.clock.t += 5_000;
    expect((await bob.fetch("btc-risk", { asset: "BTC" })).receipt?.decision).toBe("HIT");
    const statsBefore = (await (await h.gw.app.request(`${BASE}/v1/stats`)).json()) as { rails: unknown; savingsUsd: string; purchases: number };
    const callsBefore = h.up.calls;

    // "Restart": a brand-new engine + gateway over the same SQLite file.
    const restarted = h.build(new Store(dbPath));
    const alice2 = await client(h.A.alice!, restarted.appFetch);
    const carol2 = await client(h.A.carol!, restarted.appFetch);

    expect((await alice2.account()).creditsUsd.tachi).toBe("0.025");
    const statsAfter = (await (await restarted.gw.app.request(`${BASE}/v1/stats`)).json()) as typeof statsBefore;
    expect(statsAfter.rails).toEqual(statsBefore.rails);
    expect(statsAfter.savingsUsd).toBe(statsBefore.savingsUsd);
    expect(statsAfter.purchases).toBe(1);

    const again = await alice2.fetch<{ risk: number }>("btc-risk", { asset: "BTC" });
    expect(again.receipt?.decision).toBe("OWNED");
    expect(again.data.risk).toBe(0.42);
    const c = await carol2.fetch("btc-risk", { asset: "BTC" });
    expect(c.receipt).toMatchObject({ decision: "HIT", position: 3 });
    expect(h.up.calls).toBe(callsBefore); // served from the persisted response, no new upstream call

    // the ledger kept growing in the same file: a third boot sees carol's purchase too
    const third = h.build(new Store(dbPath));
    expect(third.engine.ledger.entries().length).toBe(restarted.engine.ledger.entries().length);
    expect(third.engine.ledger.creditOf(h.A.alice!.address.toLowerCase(), "tachi")).toBe(restarted.engine.ledger.creditOf(h.A.alice!.address.toLowerCase(), "tachi"));
  });

  it("refuses a database with an unknown schema version", () => {
    const s = new Store(join(dir, "other.sqlite"));
    s.setMeta("schema_version", "999");
    s.close();
    expect(() => new Store(join(dir, "other.sqlite"))).toThrow(/schema 999/);
  });
});
