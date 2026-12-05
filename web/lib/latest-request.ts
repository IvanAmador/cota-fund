export function createLatest(): () => () => boolean {
  let latest = 0;
  return () => { const id = ++latest; return () => id === latest; };
}

export function currentValue<V>(read: { data?: { key: string; value: V }; error: unknown }, key: string): V | undefined {
  return !read.error && read.data?.key === key ? read.data.value : undefined;
}
