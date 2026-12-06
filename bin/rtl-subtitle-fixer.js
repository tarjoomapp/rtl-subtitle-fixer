#!/usr/bin/env node
// rtl-subtitle-fixer CLI. Usage: rtl-subtitle-fixer [options] <file...>
'use strict';
const fs = require('fs');
const path = require('path');
const F = require('../src/rtl-subtitle-fixer.js');

const help = `Usage: rtl-subtitle-fixer [options] <file...>

Fixes Hebrew, Arabic, Persian and Urdu subtitle files (.srt, .vtt, .txt) whose punctuation
shows on the wrong side. Writes <name>-fixed.<ext> next to each file (or to stdout with -).

Options:
  --punct auto|move|keep     punctuation stored at the line start (default: auto)
  --marks add|remove|keep    invisible right-to-left marks (default: add)
  --to same|srt|vtt|txt      output format (default: same)
  --shift <seconds>          shift all timings, e.g. -1.5
  --no-bom                   UTF-8 without BOM (SRT/TXT get a BOM by default)
  -o, --out <file>           output file (one input only; "-" = stdout)
  -h, --help

Online version (runs in the browser): https://tarjoom.com/rtl-subtitle-fixer/`;

const args = process.argv.slice(2);
const opts = { punct: 'auto', marks: 'add', to: 'same', shiftMs: 0 };
let bom = true, out = null;
const files = [];
for (let i = 0; i < args.length; i++) {
	const a = args[i];
	if (a === '-h' || a === '--help') { console.log(help); process.exit(0); }
	else if (a === '--punct') { opts.punct = args[++i]; }
	else if (a === '--marks') { opts.marks = args[++i]; }
	else if (a === '--to') { opts.to = args[++i]; }
	else if (a === '--shift') { opts.shiftMs = Math.round(parseFloat(args[++i]) * 1000) || 0; }
	else if (a === '--no-bom') { bom = false; }
	else if (a === '-o' || a === '--out') { out = args[++i]; }
	else { files.push(a); }
}
if (!files.length) { console.error(help); process.exit(2); }
if (out && files.length > 1) { console.error('--out takes one input file.'); process.exit(2); }

let failed = 0;
for (const f of files) {
	try {
		const d = F.decodeBytes(new Uint8Array(fs.readFileSync(f)));
		const r = F.run(d.text, opts);
		const ext = r.outFormat === 'vtt' ? '.vtt' : r.outFormat === 'txt' ? '.txt' : '.srt';
		const text = (bom && r.outFormat !== 'vtt' ? '﻿' : '') + r.output;
		const dest = out || path.join(path.dirname(f), path.basename(f).replace(/\.(srt|vtt|txt)$/i, '') + '-fixed' + ext);
		if (dest === '-') { process.stdout.write(text); } else { fs.writeFileSync(dest, text, 'utf8'); }
		console.error(`${f}: ${r.format.toUpperCase()}, ${d.encoding}, ${r.rtlLines} right-to-left lines, ${r.changed} changed${r.reversed ? ', punctuation moved back' : ''} -> ${dest}`);
	} catch (e) {
		failed++;
		console.error(`${f}: ${e.message}`);
	}
}
process.exit(failed ? 1 : 0);
