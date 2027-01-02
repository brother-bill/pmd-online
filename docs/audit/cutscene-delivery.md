# Story cutscenes: live in the browser, or as video?

Measured 2026-12-30 on the first long cutscene, the 115 second book prologue
(the draft in the story studio, version "room"). The draft is not optimized.

## Recommendation

**Draw cutscenes live. Do not make a video, not even as the fallback. A device
that cannot draw them gets still pictures with the same words and the same
song.** That is option C, with stills instead of video.

- **Video is 5 to 10 times the download.** The live prologue is about 5 MB
  once its files are packed. The same 115 seconds as a clean video that every
  phone plays (H.264, with sound) is 28 MB at 720p and 50 to 56 MB at 1080p.
  The art is the reason: many small hard-edged things move at once, which
  video compresses badly. The smallest one that nearly looks clean, AV1 at
  720p, is still 14 MB, and iPhones older than the 15 Pro cannot play it.
- **Video is worst where it would be needed.** A slow phone on a slow
  connection would need up to 3.8 Mbit/s through the storm, even at 720p. Live
  needs about 1 Mbit/s for the first ten seconds and less after that.
- **Live stays ours to change.** One changed line is one row in a language
  pack. In a video it is a new render, three encodes and three uploads if the
  words are in the picture.
- **The draft is too heavy for a phone as it stands**, and that can be fixed
  without touching the art. It asks the graphics card for 244 MB, not the
  60 MB its pictures add up to. The plan below comes to about 103 MB.

**What is not proven:** nothing here ran on a real phone or a real graphics
card. The recommendation on bytes, words and editing does not depend on that.
The claim that a weak phone can hold 30 frames a second does, and
[section 3](#what-only-a-real-phone-can-tell-and-how-to-try-it) has the steps
to check it.

| | Live, packed (recommended) | Video 1080p30, H.264 | Video 720p30, H.264 | Stills (fallback) |
|---|---|---|---|---|
| Download in total | **5.1 MB** | 50 MB | 28 MB | 3.2 MB |
| Before the first second | 0.5 MB | 0.5 MB | 0.3 MB | 0.2 MB |
| Connection it needs (average, busiest 3 s) | 0.4, 1 Mbit/s | 3.5, 6.6 Mbit/s | 1.9, 3.8 Mbit/s | 0.2, 0.3 Mbit/s |
| Graphics memory | 103 MB planned (244 MB today) | small, not measured | small, not measured | 4 MB a picture |
| Sharpness | exact pixels at any screen size | clean, slightly soft in motion | soft on anything over 720p | sharp, not moving |
| Three languages | words from the language packs | 3 files, or words drawn on top | same | words from the packs |
| Change one line later | edit one row | render, encode, upload again | same | edit one row |

Totals include the song and page sounds (about 2 MB). "Before the first second" for
a video is its first 3 seconds of picture and sound.

### The budget every later cutscene keeps

| What | Limit | The prologue, planned | The draft today |
|---|---|---|---|
| Download before it starts | 0.7 MB | 0.5 MB | everything, 19 MB |
| Download in total | 6 MB for two minutes, 3 MB for each minute more | 5.1 MB | 19 MB |
| Each later scene | loaded before the page before it ends | yes | no order at all |
| Graphics memory, phone | 120 MB | 103 MB | 244 MB |
| Graphics memory, desktop | 200 MB | about 150 MB | 244 MB |
| Pixels drawn per frame, phone | 20 million | 18.6 million | 42 million |
| Frame time, weak phone | 33 ms for 95 of 100 frames (30 fps) | needs a phone | needs a phone |
| Of that, our own JavaScript, at 6 times CPU throttle | 15 ms | 13 ms | 13 ms |

Memory counts textures, page targets and shadow maps, not the browser's own
screen buffers. The phone limit is set so that a cutscene over a loaded town
stays near what a phone already holds at home in 2D: 184 to 203 MiB
([iPhone audit, section 7](../ios-compat-audit.md)).

**When a device gets the stills:** no WebGL2, a lost graphics context, a
software renderer (the `software` row in `graphics.config.ts`), or a closed
book that already runs slower than 20 frames a second. "Reduce motion" keeps
the live version with the draft's own calm mode, which is still sharp and
still translated.

## 1. Video

One 1080p frame costs 0.7 s to draw on this machine, so the film was sampled:
13 stretches of 3 seconds, evenly spaced, 39 of the 115 seconds. Each stretch
is encoded on its own with one keyframe, as a real file would be, so the parts
add up. The ± is the standard error of that sample.

Settings are the lowest that still looked clean on three moments: the small
speech bubble at 0:28, the storm at 0:46, and the dark pit at 1:41 with its
contrast raised four times to show banding. The storm was checked in every
format, at 1080p and (H.264 and AV1) at 720p.

| Picture only, 115 s | H.264 (CRF 24) | VP9 (CRF 34) | AV1 10-bit (CRF 44) |
|---|---|---|---|
| 1080p, 60 fps | 54 MB ± 7 | 67 MB ± 10 | 30 MB ± 4 |
| 1080p, 30 fps | 48 MB ± 6 | 48 MB ± 7 | 22 MB ± 3 |
| 720p, 60 fps | 29 MB ± 3 | 38 MB ± 6 | 17 MB ± 2 |
| 720p, 30 fps | 26 MB | 27 MB | 12 MB |

Sound adds 1.7 MB (Opus 96 kbit/s) or 1.9 MB (AAC 128 kbit/s).

- **Check of the sample:** at 720p and 30 fps, 30 of the 39 stretches were
  drawn (90 of 115 seconds), so those rows are nearly the whole film. The 13
  sampled ones alone predict 25.4 MB for H.264, the 17 others 26.3 MB: 4 %
  apart. The full film was not drawn in any version.
- **What gives first is the dark scene, not the words.** The speech bubble is
  still sharp at H.264 CRF 28. In the pit, CRF 28 smears the folds of the rock
  and loses the roots. AV1 does the same at CRF 52.
- **The AV1 sizes are kind to video.** At CRF 44 the storm already smears the
  shadows on the ground and thins the rain. A truly clean AV1 is larger.
- **Going softer does not rescue video.** H.264 at CRF 28, which visibly
  damages the pit, still takes 60 % of the size in the town and storm.
- **VP9 may be flattered or hurt by its setting.** At CRF 40 it drops to about
  62 % of the size on the two stretches tried, with slightly lower quality
  than the others. It does not change the answer.

### Who can play it

| | Plays on | Does not play on |
|---|---|---|
| H.264 in MP4 | every browser the game supports, every iPhone | nothing we support |
| VP9 in WebM | Chrome, Edge, Firefox, Android; Safari on iPhone [from iOS 17.4](https://developer.apple.com/documentation/safari-release-notes/safari-17_4-release-notes) | iOS 16.0 to 17.3 |
| AV1 | Chrome, Edge, Firefox, Android ([support table](https://caniuse.com/av1)) | iPhones without an AV1 chip. [Only the iPhone 15 Pro and newer models have one](https://bitmovin.com/blog/apple-av1-support/), and Safari does not fall back to software |

The game supports iOS 16 (`.browserslistrc`), so a video would need H.264 for
everybody, or AV1 plus H.264. The small AV1 file never reaches the older
iPhones that a video fallback would be for. Playback was not tried on any
device here.

## 2. Live: what has to be downloaded

The draft makes 365 requests for 19 MB, of which 318 are sprite files. Packed:

| When | What | Size |
|---|---|---|
| **Before the first second** | table, cover, berry (WebP quality 88), the writing | 0.22 MB |
| | three.js, minified and compressed | 0.19 MB |
| | the scene's own code | 0.04 MB |
| | the first seconds of the song and the first page sound | 0.1 MB |
| **While the book is closed** (9 s) | the country: 17 pictures and its sprites | 0.91 MB |
| **During the country** (44 s) | the Silence: 3 pictures and its sprites | 0.88 MB |
| **During the Silence** (26 s) | the ruin and the dark below | 0.62 MB |
| **During the ruin** | the title and its sprites | 0.29 MB |
| **Streaming all along** | the rest of the song and page sounds | 1.9 MB |
| **Total** | | **5.1 MB** |

- The page turns to the country at 9.2 s. Getting there in time takes about
  1 Mbit/s, song included. If it is late, hold the closed book and the song,
  rather than turning to an empty page.
- **Pictures:** 12.0 MB as PNG, 6.2 MB as lossless WebP. With quality 88 for
  the three painted ones and lossless for the pixel art, the 32 that the
  chosen cover needs are 2.7 MB. Two of the 34 are covers that were not
  chosen (3.2 MB as PNG): leave them out.
- **Sprites:** the prologue plays 503 strips from 217 sheets. Packed into one
  sheet per page they are **0.22 MB in 4 files instead of 2.9 MB in 318**.
- **Song:** 298 KB of the file is an embedded cover picture. Removing it
  changes nothing you can hear.

**What the game already has.** The fonts and three.js, for somebody who has
opened a 3D view. A new player has not, and the prologue is for new players,
so three.js counts. The sprites do not help either: the game stores each
animation as about five small files, so the same cast would be over 1,000
requests. The packed sheets are smaller and simpler.

## 3. Live on weak devices

### Graphics memory

Counted by recording every texture and buffer the page asks WebGL for, at
1920 by 1080. This is exact and does not depend on the graphics card.

| What | Draft | Planned for phones |
|---|---|---|
| Written book pages, 1536 by 2048, one more for each page and never freed | 101 MB | 22 MB: 1024 by 1366, three at a time |
| The two page targets, 2400 by 1602 | 41 MB | 18 MB: 1600 by 1068 |
| Shadow map, 2048 by 2048 (color and depth) | 34 MB | 8 MB: 1024 by 1024 |
| Pictures, title, table and sprites | 69 MB | 55 MB at the worst page turn, earlier pages freed |
| **Peak** | **244 MB** (at the title) | **about 103 MB** (as the country turns to the Silence) |

It starts at 79 MB with the book closed and only ever grows. The planned
column is arithmetic from the measured sizes, not a build.

The draft also keeps 114 MB of 2D canvases in ordinary memory, 529 of them.
Loading packed sheets as pictures removes most of that.

The browser's own screen buffers come on top: about 80 MB at 1080p with the
draft's edge smoothing, by calculation. On phones, turn that smoothing off.

### Frame time

- **The storm is the heavy part.** From the storm to the sinking, 9 to 11 full
  layers are drawn over each other into the 2400 by 1602 target: 42 million
  pixels a frame, 2.5 billion a second at 60 fps. The other pages draw 1.3 to
  6.4 layers.
- With the smaller target and 30 fps that is 0.56 billion a second, **4.5 times
  less**, on the same art.
- **Our own JavaScript is not the problem.** The middle frame of eight takes
  1 to 2 ms on this machine, up to 9 ms at 4 times CPU throttle and up to
  13 ms at 6 times (the storm, 116 draw calls). Single frames reached 22 ms.
- Milliseconds from this machine's software renderer say nothing about a phone
  and are left out on purpose.
- **Battery was not measured** and cannot be without a phone. Halving the
  frames and more than halving the pixels is the lever for it.

### What only a real phone can tell, and how to try it

Still unknown: frame time, heat and battery on a weak phone; whether iPhone
Safari keeps the page alive at 244 MB; whether the picture stays in step with
the song. The draft is the harder test, so if it passes, the planned version
will.

Best phones for this: the oldest iPhone you can borrow, and an Android phone
around 150 dollars.

**Open the draft on the phone** (these steps were not tried from here):

- *Android:* connect it by USB with USB debugging on. In Chrome on the PC open
  `chrome://inspect`, choose Port forwarding, add `4340` to `localhost:4340`,
  and tick Enable. On the phone open `http://localhost:4340`.
- *iPhone:* it needs an address on your Wi-Fi. In PowerShell as administrator:
  `netsh interface portproxy add v4tov4 listenport=4341 connectport=4340 connectaddress=127.0.0.1`,
  and allow port 4341 for private networks in Windows Firewall. Open
  `http://<the PC's Wi-Fi address>:4341`. While this is on, anybody on your
  Wi-Fi can open and change the draft. Afterward run
  `netsh interface portproxy delete v4tov4 listenport=4341` and remove the
  firewall rule.

**Do not touch the script fields on the phone.** The draft saves every change
to the same `lines.json` you work in.

**Measure:**

1. Charge above 50 %, turn Low Power Mode off, close other apps, set
   brightness to half.
2. Save the line below as a bookmark (make any bookmark, then replace its
   address with it). Open the draft, turn the phone on its side, then tap the
   bookmark. A small table appears.
3. Reload once if you already pressed Play, tap the bookmark again, press
   Play and let all 115 seconds run without touching anything.
4. Take a screenshot of the table. Each row shows the middle frame time, the
   slow one (5 of 100 frames are slower), and the number of frames.
5. Write down: did the page reload by itself, did the words drift from the
   song, was the phone warm?
6. Battery: note the percentage, play it ten times (about 20 minutes), note
   it again. Then leave the game's title screen on for the same 20 minutes
   and compare.

**Reading it:** a slow number of 33 ms or less in every row is a pass. If only
`storm` fails, the smaller page target is the fix. If `book` fails too, that
phone gets the stills. If the page reloads by itself, it is memory.

```text
javascript:(()=>{const d=[],n=document.createElement('pre');n.style='position:fixed;top:0;left:0;z-index:9;margin:0;padding:6px;background:#000;color:#fff;font:14px monospace';document.body.append(n);let p=0;const s=document.querySelector('#seek');requestAnimationFrame(function f(t){if(p&&t-p<1000)d.push([+s.value,t-p]);p=t;requestAnimationFrame(f)});setInterval(()=>{n.textContent=[['book',.1,9.2],['town',9.2,36],['storm',36,53.7],['silence',53.7,80.1],['ruin',80.1,94.2],['dark',94.2,105.5],['title',105.5,114.9]].map(([w,a,b])=>{const g=d.filter(q=>q[0]>=a&&q[0]<b).map(q=>q[1]).sort((x,y)=>x-y),at=k=>g.length?g[Math.floor(k*(g.length-1))].toFixed(0):'-';return w.padEnd(8)+at(.5)+' / '+at(.95)+' ms, '+g.length+' frames'}).join('\n')},1000)})()
```

The line was tested in Chromium here, not on a phone.

## 4. Bandwidth and cost

| First views | Live | Video 720p30 H.264 | Video 1080p30 H.264 |
|---|---|---|---|
| 1,000 | 5 GB | 28 GB | 50 GB |
| 10,000 | 51 GB | 280 GB | 500 GB |
| What it costs us | nothing | nothing | nothing |

- **Money does not decide this.** Our files are on Cloudflare R2, which
  [charges nothing for traffic](https://developers.cloudflare.com/r2/pricing/).
  Reads cost 0.36 dollars per million after 10 million free ones a month, and
  only when the edge has no copy. Live has about 40 files, so 10,000 first
  views are at most 400,000 reads. Storage is a fraction of a cent.
- **It decides for the player**, who pays for those bytes in time and mobile
  data.
- **Caching works for both.** `video/title-intro-…mp4` answered with
  `max-age=31536000, immutable` and came from the edge on the second request.
  Cutscene files need the same: names that change with their content, and a
  row for them in the immutable list ([asset CDN](../asset-cdn.md), "Caching").
- **Streaming in pieces is not needed for live.** The files are small and
  arrive page by page. The song plays while it loads.
- **For a video, a plain file is enough technically.** Our CDN already answers
  range requests (`206`, checked), which
  [iPhones require](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/CreatingVideoforSafarioniPhone/CreatingVideoforSafarioniPhone.html).
  At this size it would still stop to load on connections slower than the first table asks for. Only
  HLS with several qualities avoids that, and outside Safari it usually takes
  a new library.

## 5. What each way costs beyond bytes

| | Live | Video |
|---|---|---|
| **English, Spanish, Japanese** | the words are already real text over the picture; they come from the packs | burned in: three files. Drawn on top: one file, but the speech bubbles need their positions exported for every moment |
| **Reduce motion** | the draft has a calm mode: no shaking, no flashes, slower drift | a second video, or stills |
| **Larger words on small screens** | follows the player's text size | burned in: fixed. At 390 px wide the draft's words are 13 px, under our 14 px minimum |
| **Screen readers** | each line is announced as it appears (to build: the caption needs a live region) | the same work, plus a text track |
| **Upright phones** | the picture can sit on top with large words under it, or be framed closer | a strip 219 px high on a 390 px wide phone |
| **Skipping** | instant; nothing more is loaded | instant; the browser drops the rest |
| **Changing a line or a time** | edit a row | render again. On this machine a full 1080p60 film takes over an hour to draw |
| **Story Studio** | the same player runs players' own stories | a video cannot be edited there at all |
| **Offline** | about 5 MB can be kept with the game | 28 to 56 MB is too much to keep for a scene seen once |
| **What it costs us** | must be tested on weak phones; a graphics bug can break it | looks the same everywhere |

The last row is video's one real advantage. The stills cover it.

**The song needs a decision before release, whichever way is chosen.** The
draft's file is tagged "Intro Story, Paper Mario: The Thousand-Year Door". It
is not in the game's music catalog. Live, it can be swapped by changing one
file and the times. In a video it is baked in.

## 6. Quick wins for live, by what they save

| Do this | Saves | Checked |
|---|---|---|
| Pack sprites, one sheet for each page | 2.7 MB and 314 requests | built and measured |
| WebP, without the two unused covers | 9.3 MB | built and measured |
| Free each page's textures after it turns; smaller written pages | 79 MB of memory | sizes measured |
| Page target 1600 by 1068 on phones | 23 MB, and 56 % of the pixels | looks the same at phone size (side by side) |
| Redraw the shadow only while the book moves (`StaticShadows` exists) | 26 % of draw time here, on the software renderer | nine moments, identical to the pixel |
| 30 fps on phones (`GraphicsFrameCap` exists) | half the work | the art itself already steps at 12 a second |
| Shadow map 1024 on phones | 25 MB | size only |
| Remove the picture inside the song file | 0.3 MB | measured |

- **Keep page targets a whole multiple of the art** (800, 1600 or 2400 wide).
  1200 looked worse than 800, because 1.5 screen pixels per art pixel is uneven.
- **Skip KTX2 for this art.** On four of the big pictures, the good variant
  (UASTC) takes a quarter of the memory but is 1.4 to 2.2 times the download of
  lossless WebP. The small variant (ETC1S) smears the pixels. The pictures are
  not where the memory goes.
- **If picture memory ever matters,** four of the seven big sheets checked have
  fewer than 256 colors, so one byte per pixel with a color table would take a
  quarter of the memory and lose nothing.

## How to repeat this

The scripts and videos stayed in the job's scratch folder
(`.fleet-cache/job-12603-cutscene`); nothing but this file is committed.

1. **Copy the draft, never open the live page from a script.** The page saves
   by itself (`PUT lines.json`), on some versions just from being opened. The
   folder was not readable from the job, so its files were fetched from the
   running server with plain `GET`s, and the copy was served by a server that
   refuses everything else. The draft's folder was not written to.
2. **Stop the page's own loop in the copy.** It redraws all the time, and with
   a software renderer a frame then takes 15 s instead of 0.7 s.
3. **Capture:** Playwright's Chromium with `--use-angle=swiftshader`. Hide the
   side panel, size `#view` to the frame, wait for `window.ready` and for all
   sprites, then for each frame `window.at(t)` and `Page.captureScreenshot`
   (PNG), piped into `ffmpeg -c:v libx264rgb -qp 0`, 3 seconds to a file.
4. **Encode** (ffmpeg 5.1, BT.709, one keyframe per 3 seconds):
   - `libx264 -preset slow -tune animation -crf 24`
   - `libvpx-vp9 -b:v 0 -crf 34 -cpu-used 4 -row-mt 1`
   - `libsvtav1 -preset 6 -crf 44`, 10-bit
5. **Compare** by frame number, not by time stamp. MKV rounds times to 1 ms,
   and pairing by time made good files look bad. Lowest brightness SSIM of any
   stretch: 0.960.
6. **Memory:** wrap `texStorage2D`, `texImage2D`, `generateMipmap`, the two
   `renderbufferStorage` calls and the delete calls before the page loads, and
   add up the bytes.

## Open items

Proposals only; none is filed.

- none (proposal, needs the owner) Try the draft on an old iPhone and a cheap Android phone with the steps in section 3.
- none (proposal, needs the owner) Decide on the prologue's song: the draft uses a track from Paper Mario.
- none (proposal) Cutscene player: play a scene from data, load page by page, hold on a page that is late, skip, free what is done, words from the language packs with a live region.
- none (proposal) Cutscene pack script: one sprite sheet and timing file per page, WebP per picture, names that change with the content, and a check that fails over the budget.
- none (proposal) Stills fallback: one picture per beat with the same words and song, and the rule for who gets it.
- none (proposal) Phone settings: page target 1600 by 1068, shadow 1024, no edge smoothing, 30 fps, chosen from the game's video settings.
- none (proposal) Upright phones: words under the picture at 14 px or more, and where the camera looks.
- none (proposal) Memory test: the counting from section 3 as a test in `e2e/perf`, so a later cutscene cannot pass the budget unnoticed.
