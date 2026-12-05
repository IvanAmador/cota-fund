import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ActivityLog } from "./ActivityLog";
import type { ActivityItem } from "./activity";

const item: ActivityItem = { id: "1", label: "Consultando carteira", state: "done", details: [] };

it("mostra uma única linha estática para uma etapa concluída", () => {
  const html = renderToStaticMarkup(<ActivityLog items={[item]} active={false} />);
  expect(html.match(/Consultando carteira/g)).toHaveLength(1);
  expect(html).not.toContain("<button");
  expect(html).not.toContain("<ol");
  expect(html).not.toContain('class="inline-flex');
});

it("permite expandir várias etapas ou uma etapa com detalhe ou erro", () => {
  for (const items of [[item, { ...item, id: "2" }], [{ ...item, details: ["Detalhe"] }], [{ ...item, state: "error" as const }]]) {
    expect(renderToStaticMarkup(<ActivityLog items={items} active={false} />)).toContain('aria-expanded="false"');
  }
});
