// Requer Anvil na porta 8545 com Deploy + Seed já executados.
// Rode com: D9_ANVIL_INTEGRATION=1 npx vitest run integration/f4.int.test.ts
import { revertData } from "@/lib/revert-data";
import { describe, expect, it } from "vitest";
import { decodeErrorResult, http, parseAbi, parseAbiItem } from "viem";
import { createWalletClient } from "viem";
import { chain } from "@/lib/chain";
import { PERSONAS, personaAccount, personaAddress } from "@/lib/personas";
import { FundTokenAbi } from "@/lib/generated/abis";
import { fundAddress, MARKET, publicClient } from "@/lib/contracts/clients";
import { readMarket } from "@/lib/contracts/market";
import { decodeTransferRestricted } from "@/lib/decode";

const allowanceError = parseAbi(["error ERC20InsufficientAllowance(address spender,uint256 allowance,uint256 needed)"]);
const enabled = process.env.D9_ANVIL_INTEGRATION === "1";

describe.skipIf(!enabled)("F4 integrado com Anvil semeado", () => {
  it("lê TransferBlocked e Settled da linha do tempo do CBC", async () => {
    const fund = fundAddress(0);
    const client = publicClient();
    const [blocked, settled] = await Promise.all([
      client.getLogs({ address: fund, event: parseAbiItem("event TransferBlocked(address indexed from,address indexed to,uint256 qty,uint8 code,uint256 data)"), fromBlock: 0n }),
      client.getLogs({ address: MARKET, event: parseAbiItem("event Settled(uint256 indexed id,address indexed fund,address buyer,address seller,uint256 qty,uint256 price,uint256 buyerPays,uint256 sellerReceives,uint256 treasuryAmount,uint8 source,uint64 navTs)"), args: { fund }, fromBlock: 0n }),
    ]);
    expect(blocked.length).toBeGreaterThan(0);
    expect(settled.length).toBeGreaterThan(0);
    expect((await readMarket(0, personaAddress("A"))).orders.length).toBeGreaterThan(0);
    expect(PERSONAS.map((persona) => persona.completo)).toContain("Helena Duarte");
  });

  it("decodifica as recusas dos ataques transfer e transferFrom", async () => {
    const persona = personaAccount("A");
    const wallet = createWalletClient({ account: persona, chain, transport: http() });
    const token = fundAddress(0);
    let transferData: `0x${string}` | undefined;
    try { await wallet.writeContract({ address: token, abi: FundTokenAbi, functionName: "transfer", args: [personaAddress("D"), 1n] }); }
    catch (error) { transferData = findData(error); }
    expect(transferData && decodeTransferRestricted(transferData)?.code).toBe(3);

    let allowanceData: `0x${string}` | undefined;
    try { await wallet.writeContract({ address: token, abi: FundTokenAbi, functionName: "transferFrom", args: [personaAddress("B"), personaAddress("D"), 1n] }); }
    catch (error) { allowanceData = findData(error); }
    expect(allowanceData).toBeTruthy();
    expect(decodeErrorResult({ abi: allowanceError, data: allowanceData! }).errorName).toBe("ERC20InsufficientAllowance");
  });
});

const findData = revertData;
