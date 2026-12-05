"use client";

import { useRead } from "@/lib/hooks/useRead";
import { loadFundCatalog } from "@/lib/fund-catalog-core";

export { loadFundCatalog, invalidateFundCatalog } from "@/lib/fund-catalog-core";

export function useFundCatalog() {
  return useRead(loadFundCatalog, []);
}
