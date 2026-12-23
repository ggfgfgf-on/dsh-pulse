import {file,hash} from "./inputs.mjs"
import {readFile} from "node:fs/promises"
import assert from "node:assert/strict"
import {gunzipSync} from "node:zlib"

// Preserve the exact acquisition manifest and archive the facts behind the
// writer-only correction. Guard code, samples and comparison parameters remain fixed.
const original=JSON.parse(gunzipSync(await readFile(file("guard01.json.gz"))))
const src=await readFile(file("guard.mjs"),"utf8")
const previous=src.replace("import {gunzipSync,gzipSync}","import {gunzipSync}")
assert.equal(hash(previous),original.locked["guard.mjs"])
console.log("Only gzip writer import changed. Acquisition source verified.")
