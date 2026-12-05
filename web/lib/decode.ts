import {decodeErrorResult,encodeErrorResult,parseAbiItem,type Hex} from "viem";
const abi=[parseAbiItem("error TransferRestricted(uint8 code,uint256 data)")];
export function decodeTransferRestricted(data:Hex){try{const d=decodeErrorResult({abi,data});if(d.errorName!=="TransferRestricted")return null;const [code,value]=d.args as readonly [number,bigint];return {code:Number(code),data:value}}catch{return null}}
export function encodeTransferRestricted(code:number,data:bigint):Hex{return encodeErrorResult({abi,errorName:"TransferRestricted",args:[code,data]})}
