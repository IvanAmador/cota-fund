import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics, parseAbiItem } from "viem";
import { createdOrderId, pickGuidedFund } from "./roteiro-mercado";

const created = parseAbiItem("event OrderCreated(uint256 indexed id,address indexed fund,address indexed maker,uint8 side,uint256 qty,uint256 price,uint64 expiresAt)");
const who = "0x1111111111111111111111111111111111111111";

describe("roteiro-mercado", () => {
  it("escolhe o primeiro fundo com cota liberada e NAV fresco", () => {
    expect(pickGuidedFund([{ index: 0, released: 0n, navFresh: true }, { index: 1, released: 3n, navFresh: false }, { index: 2, released: 1n, navFresh: true }])).toBe(2);
    expect(pickGuidedFund([{ index: 0, released: 0n, navFresh: true }])).toBeUndefined();
  });

  it("lê o número da oferta no recibo", () => {
    const topics = encodeEventTopics({ abi: [created], eventName: "OrderCreated", args: { id: 12n, fund: who, maker: who } });
    const data = encodeAbiParameters([{ type: "uint8" }, { type: "uint256" }, { type: "uint256" }, { type: "uint64" }], [0, 1n, 5n, 9n]);
    expect(createdOrderId([{ data: "0x", topics: [] }, { data, topics: topics as [`0x${string}`] }])).toBe("12");
  });

  it("sem OrderCreated não inventa número", () => {
    expect(createdOrderId([])).toBeUndefined();
  });
});
