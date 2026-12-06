# rtl-subtitle-fixer

Fix Hebrew, Arabic, Persian and Urdu subtitle files whose **full stops, question marks and dialogue dashes show on the wrong side**, or whose letters turned into gibberish.

**Use it online, nothing to install:** <https://tarjoom.com/rtl-subtitle-fixer/> (runs in your browser; files are not uploaded).

## Why it happens

Right-to-left text is fine, but punctuation has no direction of its own. A player that lays out each line left to right (many TVs, media servers such as Plex and Emby in some setups, and video editors) puts a full stop at the wrong end of a Hebrew or Arabic sentence. To work around it, many subtitle files were saved with the punctuation at the *start* of each line, which then looks wrong everywhere else.

## What it does

- **Moves punctuation back** to the end of each right-to-left line when the file is written the old way. It checks the whole file first, so a normal file is not touched (`--punct auto`).
- **Adds invisible right-to-left marks** (U+200F) at both ends of each right-to-left line, so players that assume left to right keep the punctuation on the correct side. Or removes them for editing apps that show them (`--marks remove`).
- **Repairs old encodings:** Windows-1255 (Hebrew) and Windows-1256 (Arabic) are detected and saved as UTF-8.
- **Optional:** shift every timing (`--shift -1.5`) and convert between SRT, WebVTT and plain text (`--to vtt`).
- English lines, timings, styling tags (`<i>`, `{\an8}`) and WebVTT cue settings stay as they are. No dependencies.

## Command line

```sh
npx github:tarjoomapp/rtl-subtitle-fixer movie.he.srt   # writes movie.he-fixed.srt
npx github:tarjoomapp/rtl-subtitle-fixer --to vtt --shift 2 *.srt
npx github:tarjoomapp/rtl-subtitle-fixer --marks remove -o - episode.ar.vtt > clean.vtt
```

Run `rtl-subtitle-fixer --help` for all options.

## As a library

```js
const fixer = require('rtl-subtitle-fixer');
const { text } = fixer.decodeBytes(new Uint8Array(fs.readFileSync('in.srt')));
const result = fixer.run(text, { punct: 'auto', marks: 'add', to: 'srt', shiftMs: 0 });
fs.writeFileSync('out.srt', '﻿' + result.output);
console.log(result.reversed, result.changed, result.rtlLines);
```

In the browser, include `src/rtl-subtitle-fixer.js`; the same functions are on `window.TJMRtlFix`.

## Tests

```sh
npm test
```

## About

Made by [Tarjoom](https://tarjoom.com): transcription, captions, translation into 11 languages, AI Shorts and a free voice-following teleprompter, paid per minute with no subscription. MIT licensed; issues and pull requests are welcome.
