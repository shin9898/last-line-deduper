// SPDX-License-Identifier: MIT
// Last-Line Deduper: keep the last copy of every distinct line, in the order
// of those last places. Lines are compared byte for byte.
//
// Method: read the whole file into one Buffer, walk its bytes once from the
// end to the start, hash each line while walking, and look it up in an
// open-addressing table of (hash, start, length). A line not yet seen is the
// line's last occurrence, so it is kept. Kept lines are found in reverse
// output order; they are recorded and then copied into the output buffer.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

let name = "";
for (const f of readdirSync(inDir)) {
  if (f.endsWith(".in")) {
    name = f;
    break;
  }
}
const id = name.slice(0, -3);
const buf = readFileSync(inDir + "/" + name);
const n = buf.length;

// Every line is at least one byte plus its LF, so there are at most n/2 lines.
let maxLines = n >>> 1;
if (maxLines > 2000000) maxLines = 2000000;
let cap = 16;
while (cap < maxLines * 2) cap <<= 1;
const mask = cap - 1;
const tHash = new Int32Array(cap);
const tPos = new Int32Array(cap); // start + 1; 0 means empty
const tLen = new Int32Array(cap);

const keptStart = new Int32Array(maxLines + 1);
const keptLen = new Int32Array(maxLines + 1);
let kept = 0;
let outBytes = 0;

// Walk backwards. `end` is the index of the LF that ends the current line.
let end = n - 1;
let h = 0x811c9dc5 | 0;
for (let i = n - 2; i >= -1; i--) {
  const b = i >= 0 ? buf[i] : 10;
  if (b !== 10) {
    h = Math.imul(h ^ b, 0x01000193);
    continue;
  }
  // Line is buf[i+1 .. end-1].
  const start = i + 1;
  const len = end - start;
  let x = h ^ len;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  let slot = x & mask;
  for (;;) {
    const p = tPos[slot];
    if (p === 0) {
      tPos[slot] = start + 1;
      tHash[slot] = x;
      tLen[slot] = len;
      keptStart[kept] = start;
      keptLen[kept] = len;
      kept++;
      outBytes += len + 1;
      break;
    }
    if (
      tHash[slot] === x &&
      tLen[slot] === len &&
      buf.compare(buf, p - 1, p - 1 + len, start, end) === 0
    ) {
      break;
    }
    slot = (slot + 1) & mask;
  }
  end = i;
  h = 0x811c9dc5 | 0;
}

const out = Buffer.allocUnsafe(outBytes);
let w = 0;
for (let k = kept - 1; k >= 0; k--) {
  const s = keptStart[k];
  const l = keptLen[k];
  buf.copy(out, w, s, s + l + 1);
  w += l + 1;
}
writeFileSync(outDir + "/" + id + ".out", out);
