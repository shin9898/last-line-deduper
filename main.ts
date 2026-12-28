// SPDX-License-Identifier: MIT
// Last-Line Deduper: keep the last copy of every distinct line, in the order
// of those last places. Lines are compared byte for byte.
//
// Method: read the whole file into one Buffer, walk its bytes once from the
// end to the start, hash each line while walking, and look it up in an
// open-addressing table of (hash, start, length). A line not yet seen is the
// line's last occurrence, so it is kept. Kept lines are found in reverse
// output order, so each one is moved (memmove) to just before the previously
// kept line at the end of the same buffer: the output is the buffer's tail and
// no second buffer is allocated. The table points at the moved copy, which
// stays put because later moves only write below it.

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

// w is where the output (the buffer's tail) begins; it only moves down.
let w = n;

// Walk backwards. `end` is the index of the LF that ends the current line.
let end = n - 1;
let h = 0x811c9dc5 | 0;
// i runs down to -1, where the start of the file acts as the LF before the
// first line; the bounds check sits only on the LF path, not per byte.
for (let i = n - 2; i >= -1; i--) {
  if (i >= 0) {
    const b = buf[i];
    if (b !== 10) {
      h = Math.imul(h ^ b, 0x01000193);
      continue;
    }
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
      // Move the line and its LF to [w - len - 1, w). w >= end + 1, so the
      // move never overwrites bytes not yet walked.
      const dst = w - len - 1;
      if (dst !== start) buf.copyWithin(dst, start, end + 1);
      w = dst;
      tPos[slot] = dst + 1;
      tHash[slot] = x;
      tLen[slot] = len;
      break;
    }
    if (tHash[slot] === x && tLen[slot] === len) {
      // Equal only when every byte is equal. Short lines (most of them) are
      // compared inline; a native call costs more than the loop there.
      const q = p - 1;
      let same = true;
      if (len < 48) {
        for (let k = 0; k < len; k++) {
          if (buf[q + k] !== buf[start + k]) {
            same = false;
            break;
          }
        }
      } else {
        same = buf.compare(buf, q, q + len, start, end) === 0;
      }
      if (same) break;
    }
    slot = (slot + 1) & mask;
  }
  end = i;
  h = 0x811c9dc5 | 0;
}

writeFileSync(outDir + "/" + id + ".out", buf.subarray(w));
