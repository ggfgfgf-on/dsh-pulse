import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync, existsSync} from "node:fs";
import {join, resolve} from "node:path";
import {tmpdir, release} from "node:os";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const [mode, dest] = process.argv.slice(2);
assert.ok((mode === "sample" && !dest) || (["run", "verify"].includes(mode) && dest),
          "node bench.mjs sample | run <new-directory> | verify <directory>");
const sha = b => createHash("sha256").update(b).digest("hex");
const lines = s => s.trim().split(/\r?\n/).map(line => JSON.parse(line));
const native = "../../dsh-pulse/native/Window.cs";
const seed = 91231, count = 30;
const kinds = ["delay", "reorder", "replace", "duplicate", "reuse"];

// Different seeds per pair, same synthetic state and timer for the two arms.
function plan(n) {
  let x = seed;
  const draw = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x >>> 0; };
  const pairs = [];
  for (let i = 0; i < n; i++) for (const kind of kinds) {
    const value = draw();
    pairs.push({kind, seed:value, slot:value & 1, delay:45 + (value >>> 2) % 61});
  }
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = draw() % (i + 1);
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  return pairs.flatMap((p,i) => ((p.seed & 2) ? ["key", "business"] : ["business", "key"])
    .map((arm,j) => ({trial:2*i+j, ...p, arm})));
}

function collect(dir, trials, scratch) {
  const fx = join(process.env.WINDIR || "C:/Windows", "Microsoft.NET/Framework64/v4.0.30319");
  const exe = join(scratch, "ReadOnlyLab.exe");
  const refs = ["System.Drawing", "System.Xaml", "System.Web.Extensions", "WPF/PresentationCore",
                "WPF/PresentationFramework", "WPF/WindowsBase", "WPF/UIAutomationClient", "WPF/UIAutomationTypes"];
  const args = ["/nologo", "/codepage:65001", "/target:exe", "/out:"+exe,
    ...refs.map(name => "/r:" + join(fx, name + ".dll")), resolve(native), resolve("ReadOnlyLab.cs")];
  const build = spawnSync(join(fx,"csc.exe"), args, {encoding:"utf8", timeout:30000});
  if (build.status !== 0) throw build.error || Error(build.stdout + build.stderr);
  const input = trials.map(t => [t.trial, t.kind, t.slot, t.delay, t.arm, t.seed].join(" ")).join("\n") + "\n";
  const p = spawnSync(exe, ["collect"], {cwd:dir, input, encoding:"utf8", timeout:20000 + 650*trials.length});
  if (p.status !== 0) throw p.error || Error(p.stderr + p.stdout);
  return {exe:sha(readFileSync(exe)), ...JSON.parse(p.stdout)};
}

const scratch = mode === "verify" ? null : mkdtempSync(join(tmpdir(), "pulse-uia-"));
const dir = mode === "sample" ? scratch : resolve(dest);
const read = file => readFileSync(join(dir,file), "utf8");
const write = (name, value) => writeFileSync(join(dir,name), JSON.stringify(value,null,2) + "\n", {flag:"wx"});
const raw = ["fixture.jsonl", "observations.jsonl"];
const trials = plan(mode === "sample" ? 1 : count);
const hashes = files => Object.fromEntries(files.map(f => [f,sha(readFileSync(f))]));
const sourceHashes = () => hashes(["ReadOnlyLab.cs", native, "bench.mjs", "score.mjs"]);
const rawHashes = () => Object.fromEntries(raw.map(f => [f,sha(read(f))]));

async function main() {
  const {score} = await import("./score.mjs");
  if (mode === "sample") {
    collect(dir, trials, scratch);
    const s = score(trials, ...raw.map(file => lines(read(file))));
    console.log(JSON.stringify(s));
    if (s.candidateFailed) process.exitCode = 1;
    return;
  }
  const config = {seed, count, sources:sourceHashes()};
  if (mode === "run") {
    mkdirSync(dir); // refuse reuse of any prior run
    const perf = collect(dir, trials, scratch);
    assert.deepEqual(sourceHashes(), config.sources, "sources changed during collection");
    write("manifest.json", {config, node:process.version, windows:release(), perf, raw:rawHashes()});
  }
  const manifest = JSON.parse(read("manifest.json"));
  assert.deepEqual(manifest.config, config, "source or protocol mismatch");
  assert.deepEqual(manifest.raw, rawHashes(), "event log changed");
  const summary = score(trials, ...raw.map(file => lines(read(file))));
  if (mode === "verify") assert.deepEqual(JSON.parse(read("summary.json")), summary);
  else write("summary.json", summary);
  console.log(JSON.stringify({...summary, failures:summary.failures.length}));
  if (summary.candidateFailed) process.exitCode = 1;
}

try { await main(); } finally {
  if (scratch) {
    for (const name of ["ReadOnlyLab.exe", ...raw]) {
      const file = join(scratch,name);
      if (existsSync(file)) unlinkSync(file);
    }
    rmdirSync(scratch);
  }
}
