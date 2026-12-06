/*
 * rtl-subtitle-fixer — fix right-to-left (Hebrew, Arabic, Persian, Urdu) subtitle files.
 * https://github.com/tarjoomapp/rtl-subtitle-fixer · MIT License · online version: https://tarjoom.com/rtl-subtitle-fixer/
 *
 * - Reads .srt / .vtt / .txt bytes: UTF-8, UTF-16 (BOM), or legacy Windows-1255 / Windows-1256.
 * - Moves punctuation stored at the start of right-to-left lines (made for old players) back to the end,
 *   only when the file as a whole is written that way (or when forced).
 * - Adds invisible right-to-left marks (U+200F) at both ends of each right-to-left line, or removes direction marks.
 * - Optional: shift all timings; write SRT, WebVTT or plain text.
 * No dependencies. Works in the browser (window.TJMRtlFix, plus a small UI when #tjm-rtlfix exists) and in Node (require).
 */
(function (root) {
	'use strict';

	var RTL = /[֐-׿יִ-ﭏ؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/g;
	var LTR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/g;
	var MARKS = /[‎‏‪-‮⁦-⁩؜]/g;
	var RLM = '‏';
	var LEAD_P = /^([.,!?:;…؟،؛]+)\s*/;
	var END_P = /[.,!?:;…؟،؛]$/;
	var TRAIL_DASH = /\s*-$/;

	function count(re, s) { var m = s.match(re); return m ? m.length : 0; }

	/* ---------------- Encoding ---------------- */

	function decode(bytes, enc) {
		return new TextDecoder(enc).decode(bytes);
	}

	/** bytes (Uint8Array) -> { text, encoding } */
	function decodeBytes(bytes) {
		if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
			return { text: decode(bytes.subarray(3), 'utf-8'), encoding: 'UTF-8' };
		}
		if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
			return { text: decode(bytes.subarray(2), 'utf-16le'), encoding: 'UTF-16' };
		}
		if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
			return { text: decode(bytes.subarray(2), 'utf-16be'), encoding: 'UTF-16' };
		}
		try {
			return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' };
		} catch (e) { /* not UTF-8: a legacy code page */ }
		var he = decode(bytes, 'windows-1255');
		var ar = decode(bytes, 'windows-1256');
		var sHe = count(/[א-ת]/g, he) - 3 * count(/[ְ-ׇ�]/g, he);
		var sAr = count(/[ء-ي]/g, ar) - 3 * count(/[À-ÿ]/g, ar);
		return sAr > sHe ? { text: ar, encoding: 'Windows-1256' } : { text: he, encoding: 'Windows-1255' };
	}

	/* ---------------- Parse ---------------- */

	var TIME = /^\s*((?:\d+:)?\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[,.]\d{1,3})(.*)$/;

	function toMs(t) {
		var m = /^(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/.exec(t.trim());
		if (!m) { return 0; }
		var ms = m[4]; while (ms.length < 3) { ms += '0'; }
		return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +ms;
	}

	function fromMs(ms, sep) {
		ms = Math.max(0, Math.round(ms));
		var h = Math.floor(ms / 3600000), mi = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, f = ms % 1000;
		function p(n, w) { n = String(n); while (n.length < w) { n = '0' + n; } return n; }
		return p(h, 2) + ':' + p(mi, 2) + ':' + p(s, 2) + sep + p(f, 3);
	}

	/** text -> { format: 'srt'|'vtt'|'txt', header: [blocks], cues: [{ id, start, end, settings, lines }] } */
	function parse(text) {
		text = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
		var vtt = /^WEBVTT/.test(text);
		var blocks = text.split(/\n[ \t]*\n+/);
		var out = { format: vtt ? 'vtt' : 'srt', header: [], cues: [] };
		blocks.forEach(function (b) {
			if (!b.trim()) { return; }
			var lines = b.split('\n');
			var t = -1;
			for (var i = 0; i < lines.length && i < 3; i++) { if (TIME.test(lines[i])) { t = i; break; } }
			if (t < 0) {
				if (vtt && !out.cues.length) { out.header.push(b.replace(/\s+$/, '')); }
				else if (!vtt && out.cues.length) { // a blank line inside an SRT cue
					var last = out.cues[out.cues.length - 1];
					last.lines = last.lines.concat(lines.filter(function (l) { return l.trim() !== ''; }));
				}
				return;
			}
			var m = TIME.exec(lines[t]);
			out.cues.push({ id: lines.slice(0, t).join(' ').trim(), start: toMs(m[1]), end: toMs(m[2]), settings: (m[3] || '').trim(), lines: lines.slice(t + 1).filter(function (l, i, a) { return l.trim() !== '' || a.slice(i).some(function (x) { return x.trim() !== ''; }); }) });
		});
		if (!out.cues.length) {
			out.format = 'txt';
			out.cues = text.split('\n').map(function (l) { return { id: '', start: 0, end: 0, settings: '', lines: [l] }; });
		}
		return out;
	}

	/* ---------------- Fix ---------------- */

	/** Splits a line into leading tags, text, trailing tags ({\an8}, <i>, <font ...>). */
	function split(line) {
		var pre = /^(?:\s*(?:\{[^}]*\}|<[^>]+>))*/.exec(line)[0];
		var rest = line.slice(pre.length);
		var suf = /(?:<\/?[^>]+>\s*)*$/.exec(rest)[0];
		return { pre: pre, body: rest.slice(0, rest.length - suf.length), suf: suf };
	}

	function isRtl(s) {
		var r = count(RTL, s);
		return r > 0 && r >= count(LTR, s);
	}

	/** Is the file written with punctuation at the start of right-to-left lines (made for old players)? */
	function detectReversed(cues) {
		var lead = 0, end = 0;
		cues.forEach(function (c) {
			c.lines.forEach(function (l) {
				var b = split(l).body.replace(MARKS, '').trim();
				if (!b || !isRtl(b)) { return; }
				if (END_P.test(b)) { end++; }
				else if (LEAD_P.test(b) && !/^\.\.\./.test(b)) { lead++; }
			});
		});
		return { reversed: lead > end, lead: lead, end: end };
	}

	/** One line. opts: { reversed: bool, marks: 'add'|'remove'|'keep' } -> new line */
	function fixLine(line, opts) {
		var p = split(line);
		var body = p.body;
		var had = body;
		if (opts.marks !== 'keep') { body = body.replace(MARKS, ''); }
		var core = body.trim();
		if (!core || !isRtl(core)) {
			return opts.marks === 'remove' ? p.pre + body + p.suf : line;
		}
		if (opts.reversed) {
			var dash = TRAIL_DASH.test(core) && !/^-/.test(core);
			if (dash) { core = core.replace(TRAIL_DASH, ''); }
			var m = LEAD_P.exec(core);
			if (m && !END_P.test(core.slice(m[0].length))) { core = core.slice(m[0].length) + m[1]; }
			if (dash) { core = '- ' + core; }
		}
		if (opts.marks === 'add') { core = RLM + core + RLM; }
		var lead = /^\s*/.exec(body)[0];
		var out = p.pre + lead + core + p.suf;
		return out === p.pre + had + p.suf ? line : out;
	}

	/** Shifts every cue by ms (negative = earlier); never below zero. */
	function shift(doc, ms) {
		if (!ms || doc.format === 'txt') { return; }
		doc.cues.forEach(function (c) { c.start = Math.max(0, c.start + ms); c.end = Math.max(0, c.end + ms); });
	}

	/* ---------------- Write ---------------- */

	function serialize(doc, format) {
		var cues = doc.cues;
		if (format === 'txt' || doc.format === 'txt') {
			return cues.map(function (c) { return c.lines.join(' ').replace(/<[^>]+>|\{[^}]*\}/g, '').trim(); }).filter(function (l, i) { return doc.format === 'txt' || l !== ''; }).join('\n') + '\n';
		}
		if (format === 'vtt') {
			var head = doc.format === 'vtt' && doc.header.length ? doc.header : ['WEBVTT'];
			return head.join('\n\n') + '\n\n' + cues.map(function (c) {
				return (doc.format === 'vtt' && c.id ? c.id + '\n' : '') + fromMs(c.start, '.') + ' --> ' + fromMs(c.end, '.') + (doc.format === 'vtt' && c.settings ? ' ' + c.settings : '') + '\n' + c.lines.join('\n');
			}).join('\n\n') + '\n';
		}
		return cues.map(function (c, i) {
			return (i + 1) + '\r\n' + fromMs(c.start, ',') + ' --> ' + fromMs(c.end, ',') + '\r\n' + c.lines.join('\r\n');
		}).join('\r\n\r\n') + '\r\n';
	}

	/**
	 * The whole job on one text.
	 * opts: { punct: 'auto'|'move'|'keep', marks: 'add'|'remove'|'keep', shiftMs: number, to: 'same'|'srt'|'vtt'|'txt' }
	 * -> { output, format, outFormat, reversed, changed, rtlLines, cues, samples: [[before, after]] }
	 */
	function run(text, opts) {
		opts = opts || {};
		var doc = parse(text);
		var det = detectReversed(doc.cues);
		var reversed = opts.punct === 'move' ? true : (opts.punct === 'keep' ? false : det.reversed);
		var lopts = { reversed: reversed, marks: opts.marks || 'add' };
		var changed = 0, rtl = 0, samples = [];
		doc.cues.forEach(function (c) {
			c.lines = c.lines.map(function (l) {
				if (isRtl(split(l).body.replace(MARKS, ''))) { rtl++; }
				var n = fixLine(l, lopts);
				if (n !== l) {
					changed++;
					if (samples.length < 3) { samples.push([l, n]); }
				}
				return n;
			});
		});
		shift(doc, +opts.shiftMs || 0);
		var to = !opts.to || opts.to === 'same' ? doc.format : opts.to;
		if (doc.format === 'txt') { to = 'txt'; }
		return { output: serialize(doc, to), format: doc.format, outFormat: to, reversed: reversed, detected: det, changed: changed, rtlLines: rtl, cues: doc.format === 'txt' ? 0 : doc.cues.length, samples: samples };
	}

	var api = { decodeBytes: decodeBytes, parse: parse, detectReversed: detectReversed, fixLine: fixLine, isRtl: isRtl, shift: shift, serialize: serialize, run: run, toMs: toMs, fromMs: fromMs, RLM: RLM };
	if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
	root.TJMRtlFix = api;

	/* ---------------- UI ---------------- */

	if (typeof document === 'undefined') { return; }

	function ui() {
		var box = document.getElementById('tjm-rtlfix');
		if (!box) { return; }
		var t = {};
		try { t = JSON.parse(box.getAttribute('data-t') || '{}'); } catch (e) { t = {}; }
		var q = function (s) { return box.querySelector(s); };
		var fileIn = q('[data-rf=file]'), paste = q('[data-rf=paste]'), out = q('[data-rf=out]'), drop = q('[data-rf=drop]');
		var urls = [];

		function opts() {
			var sec = parseFloat(String(q('[data-rf=shift]').value || '0').replace(',', '.')) || 0;
			return { punct: q('[data-rf=punct]').value, marks: q('[data-rf=marks]').value, to: q('[data-rf=to]').value, shiftMs: Math.round(sec * 1000), bom: q('[data-rf=bom]').checked };
		}

		function el(tag, cls, text) { var e = document.createElement(tag); if (cls) { e.className = cls; } if (text != null) { e.textContent = text; } return e; }

		function fill(s, v) { return String(s || '').replace('%s', v); }

		function show(name, enc, r, o) {
			var ext = r.outFormat === 'vtt' ? '.vtt' : (r.outFormat === 'txt' ? '.txt' : '.srt');
			var base = (name || 'subtitles').replace(/\.(srt|vtt|txt)$/i, '');
			var fname = base + '-fixed' + ext;
			var blob = new Blob([(o.bom && r.outFormat !== 'vtt' ? '﻿' : '') + r.output], { type: 'text/plain;charset=utf-8' });
			var url = URL.createObjectURL(blob); urls.push(url);
			var card = el('div', 'tjm-rf-card');
			card.appendChild(el('p', 'tjm-rf-name', name || t.pasted));
			var facts = el('ul', 'tjm-rf-facts');
			facts.appendChild(el('li', '', fill(t.found_format, r.format.toUpperCase()) + ' · ' + fill(t.found_encoding, enc)));
			facts.appendChild(el('li', '', r.cues ? fill(t.found_cues, r.cues) + ' · ' + fill(t.found_rtl, r.rtlLines) : fill(t.found_rtl, r.rtlLines)));
			facts.appendChild(el('li', '', r.reversed ? t.found_reversed : t.found_normal));
			facts.appendChild(el('li', '', fill(t.found_changed, r.changed)));
			card.appendChild(facts);
			var a = el('a', 'tjm-btn tjm-btn-signal tjm-rf-dl');
			var dp = String(t.download || '%s').split('%s');
			a.appendChild(document.createTextNode(dp[0] || ''));
			var nm = document.createElement('bdi'); nm.dir = 'ltr'; nm.textContent = fname; a.appendChild(nm); // the file name keeps its order inside Hebrew
			a.appendChild(document.createTextNode(dp[1] || ''));
			a.href = url; a.download = fname;
			a.setAttribute('data-tjm-event', 'tool_rtl_download');
			a.setAttribute('data-tjm-detail', r.outFormat);
			card.appendChild(a);
			if (r.samples.length) {
				var tb = el('table', 'tjm-rf-preview');
				var hr = el('tr'); hr.appendChild(el('th', '', '')); hr.appendChild(el('th', '', t.col_ltr)); hr.appendChild(el('th', '', t.col_rtl)); tb.appendChild(hr);
				r.samples.forEach(function (s) {
					[[t.before, s[0]], [t.after, s[1]]].forEach(function (row) {
						var tr = el('tr');
						tr.appendChild(el('th', '', row[0]));
						var plain = row[1].replace(/<[^>]+>|\{[^}]*\}/g, '');
						var l = el('td', '', plain); l.dir = 'ltr'; l.style.textAlign = 'left';
						var rr = el('td', '', plain); rr.dir = 'rtl'; rr.style.textAlign = 'right';
						tr.appendChild(l); tr.appendChild(rr); tb.appendChild(tr);
					});
				});
				var wrap = el('div', 'tjm-rf-prevwrap');
				wrap.appendChild(el('p', 'tjm-rf-prevhead', t.preview));
				wrap.appendChild(tb);
				card.appendChild(wrap);
			}
			out.appendChild(card);
		}

		function reset() {
			urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = [];
			out.textContent = '';
		}

		function after() {
			var n = q('[data-rf=next]');
			if (n) { n.hidden = false; }
			out.focus && out.focus();
		}

		function doFiles(files) {
			reset();
			var o = opts();
			var list = Array.prototype.slice.call(files || [], 0, 20);
			if (!list.length) { return; }
			var left = list.length;
			list.forEach(function (f) {
				if (f.size > 5 * 1024 * 1024) { out.appendChild(el('p', 'tjm-rf-err', fill(t.too_big, f.name))); if (!--left) { after(); } return; }
				var rd = new FileReader();
				rd.onload = function () {
					try {
						var d = decodeBytes(new Uint8Array(rd.result));
						show(f.name, d.encoding, run(d.text, o), o);
					} catch (e) {
						out.appendChild(el('p', 'tjm-rf-err', fill(t.error, f.name)));
					}
					if (!--left) { after(); }
				};
				rd.readAsArrayBuffer(f);
			});
		}

		fileIn.addEventListener('change', function () { doFiles(fileIn.files); });
		q('[data-rf=go]').addEventListener('click', function () {
			if (paste && paste.value.trim()) { reset(); var o = opts(); show('', 'UTF-8', run(paste.value, o), o); after(); }
			else if (fileIn.files && fileIn.files.length) { doFiles(fileIn.files); }
			else { fileIn.click(); }
		});
		if (drop) {
			['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); }); });
			['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); }); });
			drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) { doFiles(e.dataTransfer.files); } });
		}
	}

	if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', ui); } else { ui(); }
})(typeof window !== 'undefined' ? window : this);
