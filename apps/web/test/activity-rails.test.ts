import { describe, expect, it } from "vitest";
import { selectActivityRails } from "../src/lib/activity-rails.ts";

describe("activity rail selection", () => {
  const rails = [{ id: "hedera:testnet" }, { id: "tachi" }, { id: "tachi-signet" }];
  it("selects only Tachi for the testnet shortcut, including refreshed rails", () => {
    expect(selectActivityRails(rails, [], true)).toEqual(rails.slice(1));
    expect(selectActivityRails([...rails, { id: "tachi:new" }], [], true)).toHaveLength(3);
  });
  it("does not substitute Hedera when Tachi data is unavailable", () => {
    expect(selectActivityRails([rails[0], { id: "tachion" }], [], true)).toEqual([]);
    expect(selectActivityRails([], [], true)).toEqual([]);
  });
  it("preserves ordinary rail toggles and falls back after a selected rail disappears", () => {
    expect(selectActivityRails(rails, ["hedera:testnet"], false)).toEqual(rails.slice(1));
    expect(selectActivityRails([rails[0]], ["hedera:testnet"], false)).toEqual([rails[0]]);
  });
});
