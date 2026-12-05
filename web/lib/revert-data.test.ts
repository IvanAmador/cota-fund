import { describe, expect, it } from "vitest";
import { decodeTransferRestricted } from "./decode";
import { revertData } from "./revert-data";

const RAW =
  "0x555ab55e00000000000000000000000000000000000000000000000000000000000000030000000000000000000000000000000000000000000000000000000000000009";

describe("revertData", () => {
  it("lê o hex em `raw` quando `data` é o erro já decodificado (formato real do viem)", () => {
    const erro = {
      name: "ContractFunctionExecutionError",
      cause: { name: "ContractFunctionRevertedError", data: { errorName: "TransferRestricted", args: [3, 9n] }, raw: RAW },
    };
    const data = revertData(erro);
    expect(data).toBe(RAW);
    expect(decodeTransferRestricted(data!)).toEqual({ code: 3, data: 9n });
  });

  it("desce até o RpcRequestError quando só lá há hex", () => {
    const erro = { cause: { cause: { cause: { data: RAW } } } };
    expect(revertData(erro)).toBe(RAW);
  });

  it("ignora textos que não são hex e devolve undefined sem dados", () => {
    expect(revertData({ data: "execution reverted", cause: { cause: null } })).toBeUndefined();
    expect(revertData(undefined)).toBeUndefined();
    expect(revertData("x")).toBeUndefined();
  });
});
