export function validarDatas(raw: string | null, hoje: string): string[] | null {
  if (!raw) return null;
  const datas = raw.split(","); if (datas.length > 31) return null;
  for (const data of datas) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || data < "2026-11-01" || data > hoje) return null;
    const d = new Date(`${data}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== data) return null;
  }
  return [...new Set(datas)];
}
