"use client";

import { useEffect, useState } from "react";
import { walletData } from "@/lib/contracts/token";
import { usdBalance } from "@/lib/contracts/usd";
import type { FundOption } from "@/lib/funds";

type FundValue = { index: number; symbol: string; balance: bigint; navUsd6: bigint; fresh: boolean };
type Breakdown = { index: number; symbol: string; valueUsd6: bigint | null };

export function sumPatrimonio(tusdUsd6: bigint | null, funds: FundValue[]): { totalUsd6: bigint | null; tusdUsd6: bigint | null; cotasUsd6: bigint; porFundo: Breakdown[]; partial: boolean } {
  const porFundo = funds.map(({ index, symbol, balance, navUsd6, fresh }) => ({ index, symbol, valueUsd6: fresh ? balance * navUsd6 : null }));
  const cotasUsd6 = porFundo.reduce((sum, fund) => sum + (fund.valueUsd6 ?? 0n), 0n);
  const hasFreshFund = porFundo.some((fund) => fund.valueUsd6 !== null);
  return { totalUsd6: tusdUsd6 === null && !hasFreshFund ? null : (tusdUsd6 ?? 0n) + cotasUsd6, tusdUsd6, cotasUsd6, porFundo, partial: tusdUsd6 === null || porFundo.some((fund) => fund.valueUsd6 === null) };
}

type Patrimonio = { status: "loading" | "ready" | "error"; totalUsd6: bigint | null; tusdUsd6: bigint | null; cotasUsd6: bigint | null; partial: boolean; porFundo: Breakdown[] };
const initial: Patrimonio = { status: "loading", totalUsd6: null, tusdUsd6: null, cotasUsd6: null, partial: false, porFundo: [] };

export function usePatrimonio(address: `0x${string}` | undefined, funds: readonly FundOption[]): Patrimonio {
  const [state, setState] = useState<{ key: string; value: Patrimonio }>({ key: "", value: initial });
  const fundsKey = JSON.stringify(funds.map(({ index, symbol }) => [index, symbol]));
  const key = `${address ?? ""}:${fundsKey}`;
  useEffect(() => {
    let active = true;
    setState({ key, value: initial });
    if (!address) return () => { active = false; };
    const selected = JSON.parse(fundsKey) as [number, string][];
    void Promise.all([
      usdBalance(address).catch(() => null),
      Promise.all(selected.map(async ([index, symbol]): Promise<FundValue> => {
        try {
          const data = await walletData(index, address);
          return { index, symbol, balance: data.balance, navUsd6: data.nav.usd6, fresh: data.nav.fresh };
        } catch {
          return { index, symbol, balance: 0n, navUsd6: 0n, fresh: false };
        }
      })),
    ]).then(([tusd, values]) => {
      if (!active) return;
      const result = sumPatrimonio(tusd, values);
      setState({ key, value: { ...result, status: result.totalUsd6 === null ? "error" : "ready" } });
    });
    return () => { active = false; };
  }, [address, fundsKey, key]);
  return state.key === key ? state.value : initial;
}
