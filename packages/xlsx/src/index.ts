import { archetypeOpsList, archetypeRegistry } from "./archetypes.js";
import { chartOps } from "./chart.js";
import { layoutOps } from "./layout.js";
import { coreOps, registerOps, xlsxOps } from "./ops.js";
import { commentOps, pageOps } from "./page.js";
import { ruleOps } from "./rules.js";
import { structureOps } from "./structure.js";

registerOps(coreOps, layoutOps, structureOps, ruleOps, chartOps, pageOps, commentOps, archetypeOpsList);
archetypeRegistry.get = () => (name) => {
  const def = xlsxOps.get(name);
  if (!def) throw new Error(`archetype uses unknown op ${name}`);
  return def as never;
};

export * from "./addr.js";
export * from "./formula.js";
export * from "./design.js";
export * from "./styles.js";
export * from "./sheet.js";
export * from "./workbook.js";
export * from "./calc.js";
export * from "./cells.js";
export * from "./schema.js";
export * from "./numfmt.js";
export { tablesOf, columnRef, frozenAt, type TableInfo } from "./structure.js";
export { mergedRects, autofitColumns } from "./layout.js";
export { xlsxOps, execute } from "./ops.js";
export { XLSX_LINT_RULES, lintWorkbook } from "./lint.js";
export { inspectWorkbook, type InspectOptions } from "./inspect.js";
export { ARCHETYPE_NAMES, archetypeOps, describeArchetypes } from "./archetypes.js";
export { CT as XLSX_CT } from "./template.js";
