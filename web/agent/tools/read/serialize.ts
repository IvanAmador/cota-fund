import type { JsonSafe } from "./deps";

export function toJson<T>(value: T): JsonSafe<T> {
  if (typeof value === "bigint") return value.toString() as JsonSafe<T>;
  if (Array.isArray(value)) return value.map(toJson) as JsonSafe<T>;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJson(item)])) as JsonSafe<T>;
  }
  return value as JsonSafe<T>;
}
