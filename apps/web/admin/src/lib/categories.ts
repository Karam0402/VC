import type { CategoryNode } from "@erp/api-client";

/** Flattens the category tree into select options ("Cakes › Birthday"). */
export function flattenCategories(nodes: CategoryNode[], prefix = ""): Array<{ id: string; label: string; node: CategoryNode; depth: number }> {
  return nodes.flatMap((n) => {
    const label = prefix ? `${prefix} › ${n.name}` : n.name;
    return [{ id: n.id, label, node: n, depth: prefix ? prefix.split(" › ").length : 0 }, ...flattenCategories(n.children, label)];
  });
}
