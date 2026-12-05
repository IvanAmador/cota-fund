import { describe, expect, it } from "vitest";
import { decodeEventLog, encodeAbiParameters, encodeEventTopics, parseAbiParameters, type Hex } from "viem";
import { subscribedEvent, subscribedToCostEvent } from "./subscription-events";

describe("Subscribed", () => {
  it("decodifica os campos e converte em compra", () => {
    const buyer = "0x1234567890123456789012345678901234567890" as const;
    const topics = encodeEventTopics({ abi: [subscribedEvent], eventName: "Subscribed", args: { buyer } });
    const data = encodeAbiParameters(parseAbiParameters("uint256, uint256, uint8, uint64, uint256, uint256, uint256"), [10n, 20n, 1, 123n, 200n, 50n, 100n]);
    const decoded = decodeEventLog({ abi: [subscribedEvent], data, topics: [topics[0], topics[1] as Hex] });
    expect(decoded.args).toMatchObject({ buyer, qty: 10n, paid: 200n });
    expect(subscribedToCostEvent({ args: decoded.args, blockNumber: 42n, logIndex: 3 })).toEqual({ kind: "buy", qty: 10n, amountUsd6: 200n, block: 42n, logIndex: 3 });
  });
});
