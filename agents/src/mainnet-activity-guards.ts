import { mkdir, open, realpath, type FileHandle } from "node:fs/promises";
import { dirname, isAbsolute, relative } from "node:path";

export const GATEWAY = "https://copay-mainnet.akuti.xyz";
export const NETWORK = "hedera:mainnet";
export const ASSET = "0.0.456858";
export const PER_CALL = 20_000n;
export const MAX_CALLS = 4;
export const MAX_RUN = 80_000n;
export const PER_CALL_USD = "0.02";

export class ActivityError extends Error {}
export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ActivityError(message);
}
export function object(value: unknown): Record<string, unknown> {
  ensure(value !== null && typeof value === "object" && !Array.isArray(value), "Invalid response object.");
  return value as Record<string, unknown>;
}
export function usdMicros(value: unknown): bigint {
  ensure(typeof value === "string" && /^\d+(?:\.\d{1,6})?$/.test(value), "Invalid USD amount.");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}
export function mainnetRail(description: unknown) {
  const rails = object(description).rails;
  ensure(Array.isArray(rails) && rails.length === 1, "Expected only the Hedera mainnet rail.");
  const rail = object(rails[0]);
  ensure(rail.id === "hedera" && rail.network === NETWORK && rail.asset === ASSET && rail.token === "USDC", "Gateway is not Hedera mainnet USDC.");
  ensure(typeof rail.payTo === "string" && /^0\.0\.\d+$/.test(rail.payTo), "Invalid mainnet recipient account.");
  return { id: "hedera" as const, payTo: rail.payTo };
}
export function confirmSettlement(payment: unknown, submitted: boolean) {
  if (!submitted && payment === undefined) return;
  const settled = object(payment);
  ensure(settled.success === true && settled.network === NETWORK && typeof settled.transaction === "string" && settled.transaction.length > 0, "Payment settlement was not confirmed on Hedera mainnet; stop and reconcile.");
}

/** Exclusive creation survives crashes. Existing journals are never resumed or removed here. */
export class RunJournal {
  private constructor(private file: FileHandle) {}
  static async create(path: string, repo: string) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const parent = await realpath(dirname(path));
    const fromRepo = relative(await realpath(repo), parent);
    ensure(fromRepo !== "" && (fromRepo === ".." || fromRepo.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || isAbsolute(fromRepo)), "Journal must be outside the repository.");
    let file: FileHandle;
    try { file = await open(path, "wx", 0o600); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new ActivityError("Execution journal already exists. Do not rerun: reconcile its receipts and wallet history first.");
      throw error;
    }
    const journal = new RunJournal(file);
    try {
      await journal.record({ event: "created", gateway: GATEWAY, maxPaidCalls: MAX_CALLS, maxPerCallUsd: PER_CALL_USD, maxRunUsd: "0.08" });
      const directory = await open(parent, "r");
      try { await directory.sync(); } finally { await directory.close(); }
      return journal;
    } catch (error) { await file.close(); throw error; }
  }
  async record(entry: Record<string, unknown>) {
    await this.file.appendFile(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
    await this.file.sync();
  }
  async close() { await this.file.close(); }
}

export type Step = { id: string; url: string; expected: "BUY_NOW" | "HIT" | "OWNED"; maxAge: number; buyer: string; purchaseId?: string };
type RecordEvent = (entry: Record<string, unknown>) => Promise<void>;

/** One unsigned request and at most one signed payment per explicitly journaled step. */
export class ActivityTransport {
  private active?: Step & { requests: number; payments: number; offeredAmounts: string[]; paymentAtomic: bigint };
  private paidCalls = 0;
  private seen = new Set<string>();
  constructor(private payTo: string, private record: RecordEvent, private send: typeof fetch = fetch, private maxPaidCalls = MAX_CALLS) {
    ensure(Number.isInteger(maxPaidCalls) && maxPaidCalls > 0 && maxPaidCalls <= MAX_CALLS, "Invalid paid-call budget.");
  }

  async begin(step: Step) {
    ensure(!this.active && !this.seen.has(step.id), "Step already submitted or still active.");
    ensure(new URL(step.url).origin === GATEWAY && new URL(step.url).pathname.startsWith("/v1/r/"), "Unexpected resource URL.");
    if (step.expected !== "OWNED") {
      ensure(this.paidCalls < this.maxPaidCalls && BigInt(this.paidCalls + 1) * PER_CALL <= MAX_RUN, "Run budget exhausted.");
      this.paidCalls++;
    }
    this.seen.add(step.id);
    await this.record({ event: "intent", ...step, maxPriceUsd: step.expected === "OWNED" ? "0" : PER_CALL_USD, reservedUsd: String(this.paidCalls * 0.02) });
    this.active = { ...step, requests: 0, payments: 0, offeredAmounts: [], paymentAtomic: 0n };
  }
  end() { this.active = undefined; }
  get paymentSubmitted() { return (this.active?.payments ?? 0) > 0; }
  get paymentAtomic() { return this.active?.paymentAtomic ?? 0n; }

  readonly fetch: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    ensure(url.origin === GATEWAY && !url.username && !url.password && req.method === "GET", "Only GET requests to the mainnet gateway are allowed.");
    ensure(!req.headers.has("copay-pledge"), "Pool approvals and pledges are disabled.");
    const signed = req.headers.has("payment-signature") || req.headers.has("x-payment");
    const resource = url.pathname.startsWith("/v1/r/");
    if (resource) {
      const step = this.active;
      ensure(step && step.url === req.url, "Resource fetch has no matching journaled intent.");
      ensure(req.headers.get("copay-rail") === "hedera" && req.headers.get("copay-max-wait") === "0" && req.headers.get("copay-max-age") === String(step.maxAge), "Unexpected request bounds.");
      ensure(req.headers.get("copay-max-price") === (step.expected === "OWNED" ? "0" : PER_CALL_USD), "Request price cap missing or changed.");
      if (signed) {
        ensure(step.expected !== "OWNED" && step.requests === 1 && step.payments === 0, "Payment retries and paid OWNED checks are disabled.");
        let payload: Record<string, unknown>;
        try { payload = object(JSON.parse(Buffer.from(req.headers.get("payment-signature") ?? req.headers.get("x-payment")!, "base64").toString("utf8"))); }
        catch { throw new ActivityError("Cannot verify signed payment metadata."); }
        const accepted = object(payload.accepted);
        ensure(accepted.scheme === "exact" && accepted.network === NETWORK && accepted.asset === ASSET && accepted.payTo === this.payTo &&
          typeof accepted.amount === "string" && step.offeredAmounts.includes(accepted.amount), "Signed payment does not match the checked offer.");
        step.paymentAtomic = BigInt(accepted.amount);
        step.payments++;
      } else ensure(step.requests === 0, "Request retries are disabled.");
      step.requests++;
      await this.record({ event: "submitting", step: step.id, payment: signed, ...(signed ? { paymentAtomic: step.paymentAtomic.toString() } : {}) });
    } else {
      ensure(!signed && (url.pathname === "/" || url.pathname === "/v1/catalog" || url.pathname === "/v1/stats" || /^\/v1\/(quote|account)\/[^/]+$/.test(url.pathname)), "Endpoint not permitted by this runner.");
    }
    const response = await this.send(req, { redirect: "error", signal: AbortSignal.timeout(45_000) });
    if (resource && response.status === 402) {
      ensure(!signed, "Payment was not confirmed; stop and reconcile, without retrying.");
      const header = response.headers.get("payment-required");
      const offer = object(header ? JSON.parse(Buffer.from(header, "base64").toString("utf8")) : await response.clone().json());
      const accepts = offer.accepts;
      ensure(Array.isArray(accepts) && accepts.length > 0, "No payment offer received.");
      for (const item of accepts) {
        const a = object(item);
        ensure(a.scheme === "exact" && a.network === NETWORK && a.asset === ASSET && a.payTo === this.payTo, "Payment offer changed network, token, scheme, or recipient.");
        ensure(typeof a.amount === "string" && /^\d+$/.test(a.amount) && BigInt(a.amount) <= PER_CALL, "Payment exceeds the per-call cap.");
      }
      const decisions = object(object(object(offer.extensions).copay).decisions);
      const decision = object(decisions.hedera);
      ensure(decision.decision === this.active?.expected, "Decision changed; refusing an unexpected purchase.");
      if (this.active?.purchaseId) {
        ensure(object(decision.purchase).id === this.active.purchaseId, "Shared purchase changed; refusing payment for a different response.");
      }
      this.active!.offeredAmounts = accepts.map(item => object(item).amount as string);
    }
    return response;
  };
}
