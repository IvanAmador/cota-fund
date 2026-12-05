import {describe,it,expect} from "vitest";import {decodeTransferRestricted,encodeTransferRestricted} from "./decode";
describe("TransferRestricted",()=>{it("decodifica seletor, código e dado",()=>{expect(decodeTransferRestricted(encodeTransferRestricted(4,161n))).toEqual({code:4,data:161n})});it("ignora outro erro",()=>{expect(decodeTransferRestricted("0x12345678")).toBeNull()})});
