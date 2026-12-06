// Tests for src/rtl-subtitle-fixer.js. Run: npm test
'use strict';
const path = require('path');
const F = require(path.join(__dirname, '..', 'src', 'rtl-subtitle-fixer.js'));
const R = F.RLM;
let pass = 0, fail = 0;
function ok(name, cond, info) {
	if (cond) { pass++; } else { fail++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info)); }
}
const strip = (s) => s.replace(/‏/g, '');

// 1. Normal (logical) Hebrew SRT: no punctuation moved, RLM added on RTL lines only.
const normal = '1\n00:00:01,000 --> 00:00:02,500\nשלום, מה שלומך?\n\n2\n00:00:03,000 --> 00:00:04,000\nHello there.\n\n3\n00:00:05,000 --> 00:00:06,000\n- כן.\n- לא!\n';
let r = F.run(normal, {});
ok('normal_not_reversed', r.reversed === false, r.detected);
ok('normal_rlm_added', r.output.includes(R + 'שלום, מה שלומך?' + R));
ok('normal_english_untouched', r.output.includes('\r\nHello there.\r\n') && !r.output.includes(R + 'Hello'));
ok('normal_dialogue', r.output.includes(R + '- כן.' + R) && r.output.includes(R + '- לא!' + R));
ok('normal_counts', r.cues === 3 && r.rtlLines === 3 && r.changed === 3, r);
ok('normal_srt_crlf_numbered', /^1\r\n00:00:01,000 --> 00:00:02,500\r\n/.test(r.output));

// 2. Reversed file (punctuation at the start, made for old players).
const rev = '1\n00:00:01,000 --> 00:00:02,000\n?שלום, מה שלומך\n\n2\n00:00:02,000 --> 00:00:03,000\n.אני צריך לחשוב\n\n3\n00:00:03,000 --> 00:00:04,000\n?אתה בא -\n\n4\n00:00:04,000 --> 00:00:05,000\n...ואז\n';
r = F.run(rev, {});
ok('reversed_detected', r.reversed === true, r.detected);
ok('reversed_q', r.output.includes(R + 'שלום, מה שלומך?' + R), r.output);
ok('reversed_dot', r.output.includes(R + 'אני צריך לחשוב.' + R));
ok('reversed_dash', r.output.includes(R + '- אתה בא?' + R), r.output);
ok('reversed_ellipsis', r.output.includes(R + 'ואז...' + R));
// keep = no move
r = F.run(rev, { punct: 'keep' });
ok('keep_leaves_punct', r.output.includes(R + '?שלום, מה שלומך' + R));

// 3. Tags kept outside the marks.
r = F.run('1\n00:00:01,000 --> 00:00:02,000\n{\\an8}<i>.שלום</i>\n\n2\n00:00:02,000 --> 00:00:03,000\n<i>?מה</i>\n', {});
ok('tags', r.output.includes('{\\an8}<i>' + R + 'שלום.' + R + '</i>') && r.output.includes('<i>' + R + 'מה?' + R + '</i>'), r.output);

// 4. Idempotent: running twice gives the same file, and does not double the marks.
const once = F.run(normal, {}).output;
const twice = F.run(once, {}).output;
ok('idempotent', once === twice);
ok('no_double_marks', !once.includes(R + R));
// remove marks
r = F.run(once, { marks: 'remove' });
ok('remove_marks', !r.output.includes(R) && r.output.includes('שלום, מה שלומך?'));

// 5. Arabic.
r = F.run('1\n00:00:01,000 --> 00:00:02,000\n؟ماذا تريد\n\n2\n00:00:02,000 --> 00:00:03,000\n.مرحبا\n', {});
ok('arabic_reversed', r.reversed && r.output.includes(R + 'ماذا تريد؟' + R) && r.output.includes(R + 'مرحبا.' + R), r.output);

// 6. Mixed line, mostly English with one Hebrew word: not treated as RTL.
ok('mostly_english_not_rtl', F.isRtl('We said shalom (שלום) to everyone.') === false);
ok('hebrew_with_english_word_rtl', F.isRtl('דיברנו על AI ב-12 פרקים.') === true);

// 7. VTT in, SRT out and back; settings and header.
const vtt = 'WEBVTT\n\nNOTE made by hand\n\nc1\n00:01.500 --> 00:03.000 align:center\nשלום.\n\n00:00:04.000 --> 00:00:05.000\nWorld\n';
r = F.run(vtt, { to: 'srt' });
ok('vtt_to_srt', r.format === 'vtt' && r.outFormat === 'srt' && r.output.startsWith('1\r\n00:00:01,500 --> 00:00:03,000\r\n') && !r.output.includes('NOTE') && !r.output.includes('align:'), r.output);
r = F.run(vtt, {});
ok('vtt_same_keeps_header_settings_id', r.output.startsWith('WEBVTT\n\nNOTE made by hand\n\nc1\n00:00:01.500 --> 00:00:03.000 align:center\n'), r.output);
r = F.run(normal, { to: 'vtt' });
ok('srt_to_vtt', r.output.startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n'), r.output);
r = F.run(normal, { to: 'txt', marks: 'keep' });
ok('srt_to_txt', r.output === 'שלום, מה שלומך?\nHello there.\n- כן. - לא!\n', r.output);

// 8. Shift.
r = F.run(normal, { shiftMs: -1500 });
ok('shift_clamped', r.output.includes('00:00:00,000 --> 00:00:01,000') && r.output.includes('00:00:01,500 --> 00:00:02,500'), r.output);
r = F.run(normal, { shiftMs: 3600000 + 250 });
ok('shift_hour', r.output.includes('01:00:01,250 --> 01:00:02,750'));

// 9. Encodings.
const he1255 = Buffer.from([0xF9, 0xEC, 0xE5, 0xED, 0x2E]); // שלום.
let d = F.decodeBytes(new Uint8Array(he1255));
ok('cp1255', d.encoding === 'Windows-1255' && d.text === 'שלום.', d);
const ar1256 = Buffer.from([0xE3, 0xD1, 0xCD, 0xC8, 0xC7, 0x2E]); // مرحبا.
d = F.decodeBytes(new Uint8Array(ar1256));
ok('cp1256', d.encoding === 'Windows-1256' && d.text === 'مرحبا.', d);
d = F.decodeBytes(new Uint8Array(Buffer.from('﻿שלום', 'utf8')));
ok('utf8_bom', d.encoding === 'UTF-8' && d.text === 'שלום');
const u16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('שלום', 'utf16le')]);
d = F.decodeBytes(new Uint8Array(u16));
ok('utf16le', d.encoding === 'UTF-16' && d.text === 'שלום');
d = F.decodeBytes(new Uint8Array(Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nשלום\n', 'utf8')));
ok('utf8_plain', d.encoding === 'UTF-8');

// 10. Plain text (no timings): lines fixed one by one, output TXT.
r = F.run('.שלום\n?מה\nכן', { to: 'srt' });
ok('plain_text', r.format === 'txt' && r.outFormat === 'txt' && r.output === R + 'שלום.' + R + '\n' + R + 'מה?' + R + '\n' + R + 'כן' + R + '\n', r.output);

// 11. SRT with a blank line inside a cue, CRLF input, hour-less timings.
r = F.run('1\r\n00:01,000 --> 00:02,000\r\nשורה א\r\n\r\nשורה ב\r\n\r\n2\r\n00:03,000 --> 00:04,000\r\nג\r\n', { marks: 'keep' });
ok('srt_blank_in_cue', r.cues === 2 && r.output.includes('00:00:01,000 --> 00:00:02,000\r\nשורה א\r\nשורה ב\r\n'), r.output);

// 12. Strip helper sanity.
ok('strip_helper', strip(R + 'x' + R) === 'x');

console.log(JSON.stringify({ ok: fail === 0, passed: pass, total: pass + fail }));
process.exit(fail ? 1 : 0);
