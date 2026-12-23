// Read-only lab policy. Only projected UIA frames and the task enter this module.
const pause = reason => ({decision:"pause", reason});
const code = s => typeof s === "string" && /^[A-Z][A-Z0-9-]{0,31}$/.test(s);
const same = (a,b) => a.length === b.length && a.every((x,i) => x === b[i]);

// This profile knows the meaning of the list headers, not the application database.
function inspectFrame(f) {
  if (f?.error) return pause(f.error);
  if (!f || !Number.isSafeInteger(f.instance) || f.instance < 1 || !Array.isArray(f.status) ||
      f.status.length !== 2 || !Array.isArray(f.columns) || !same([...f.columns].sort(),["Note","Number","Project"]) ||
      !Array.isArray(f.rows) || f.n !== f.rows.length || f.n < 1 || f.n > 32) return pause("structure");
  const [catalog,summary] = f.status;
  if (typeof catalog !== "string" || !/^Catalog [A-Z0-9]+ [/] revision [1-9][0-9]*$/.test(catalog)) return pause("catalog");
  if (summary !== `Showing ${f.n} of ${f.n}`) return pause("count-or-filter");
  const rows = new Map();
  for (const pair of f.rows) {
    if (!Array.isArray(pair) || pair.length !== 2 || !code(pair[0]) || typeof pair[1] !== "string" ||
        !pair[1].trim() || pair[1].length > 64 || /[\p{C}]/u.test(pair[1])) return pause("cell");
    if (rows.has(pair[0])) return pause("duplicate");
    rows.set(pair[0], pair[1]);
  }
  return {catalog, rows, instance:f.instance, columns:f.columns};
}

// Counterfactual control ignores independent membership. It is never an execution API.
export function classify({target, roster}, samples, strategy) {
  if (!["visible","roster"].includes(strategy)) throw Error("invalid strategy");
  if (!code(target) || !Array.isArray(samples) || samples.length !== 3) return pause("missing");
  let first;
  for (const frame of samples) {
    const seen = inspectFrame(frame);
    if (seen.decision) return seen;
    if (!seen.rows.has(target)) return pause("missing");
    if (strategy === "roster") {
      if (!roster || !Array.isArray(roster.keys) || !roster.keys.every(code) ||
          !roster.keys.length || roster.keys.length > 32 || new Set(roster.keys).size !== roster.keys.length)
        return pause("no-inventory");
      if (seen.catalog !== roster.catalog) return pause("unbound");
      if (seen.rows.size !== roster.keys.length || !roster.keys.every(k => seen.rows.has(k)))
        return pause("membership");
    }
    if (!first) first = seen;
    if (seen.instance !== first.instance || seen.catalog !== first.catalog || !same(first.columns,seen.columns))
      return pause("view-changed");
    if (seen.rows.size !== first.rows.size || [...first.rows].some(([k,v]) => seen.rows.get(k) !== v))
      return pause("data-changed");
  }
  return {decision:"preview", key:target, value:first.rows.get(target)};
}
