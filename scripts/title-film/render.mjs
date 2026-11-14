#!/usr/bin/env node
/**
 * Render a cut of the title film: frames from the page, music from the
 * soundtrack, one encode. See README.md in this folder.
 *
 *   node scripts/title-film/render.mjs intro            # the 19 s title intro
 *   node scripts/title-film/render.mjs trailer          # the long cut
 *   node scripts/title-film/render.mjs intro --stills 1,4.5,9
 *   node scripts/title-film/render.mjs trailer --sheet  # contact sheet, every 0.5 s
 *   node scripts/title-film/render.mjs trailer --from 20 --to 30 --preview
 *   node scripts/title-film/render.mjs intro --encode-only  # re-encode the last render's segments
 *
 * Every frame is a pure function of its time (page/engine.js), so the film
 * is split into `--workers` contiguous ranges, each rendered by its own
 * browser into its own near-lossless segment, and the segments are joined.
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { extname, join, resolve, normalize } from 'node:path';
import { cpus } from 'node:os';
import { CACHE_DIR, FILM, HERE, OUT_DIR, ffmpegBin, loadChromium, run } from './lib.mjs';
import { buildSong } from './audio.mjs';

const argv = process.argv.slice(2);
/** Flags that take a value — so `--logo town-final` is not read as the cut name. */
const VALUED = new Set(['--from', '--to', '--stills', '--step', '--workers', '--fps', '--blur', '--shutter', '--logo', '--dpr']);
const cutName = argv.find((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1])) ?? 'intro';
const flag = (name, dflt) => {
    const i = argv.indexOf(`--${name}`);
    if (i < 0) return dflt;
    const v = argv[i + 1];
    return v === undefined || v.startsWith('--') ? true : v;
};

const cut = FILM.cuts[cutName];
if (!cut) throw new Error(`no cut "${cutName}" — film.json has ${Object.keys(FILM.cuts).join(', ')}`);

const preview = !!flag('preview', false);
const fps = Number(flag('fps', preview ? 30 : FILM.fps));
const W = FILM.width;
const H = FILM.height;
const workers = Number(flag('workers', Math.max(1, Math.min(8, Math.floor(cpus().length / 3)))));
/**
 * Motion blur: `blur` sub-frames per output frame, spread over `shutter` of
 * the frame interval (0.5 = a 180° shutter, the film look) and averaged —
 * real temporal blur, so fast moves read as motion instead of steps. Off
 * for previews; a cut sets its own (`film.json`), `--blur 1` turns it off.
 */
const blur = Math.max(1, Number(flag('blur', preview ? 1 : cut.blur ?? 1)));
const shutter = Number(flag('shutter', cut.shutter ?? 0.5));

// ---------------------------------------------------------------- server

const MIME = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.css': 'text/css',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.woff2': 'font/woff2',
    '.xml': 'text/xml',
};

function serve() {
    const roots = { '/page/': join(HERE, 'page'), '/cache/': CACHE_DIR, '/film.json': join(HERE, 'film.json') };
    const server = createServer((req, res) => {
        const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let file = null;
        for (const [prefix, dir] of Object.entries(roots)) {
            if (url === prefix) file = dir;
            else if (prefix.endsWith('/') && url.startsWith(prefix)) {
                const p = normalize(join(dir, url.slice(prefix.length)));
                if (p.startsWith(dir)) file = p;
            }
        }
        if (!file || !existsSync(file) || statSync(file).isDirectory()) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {
            'content-type': MIME[extname(file)] ?? 'application/octet-stream',
            'cache-control': 'max-age=3600',
        });
        createReadStream(file).pipe(res);
    });
    return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

// ---------------------------------------------------------------- browser

async function openPage(chromium, port) {
    const browser = await chromium.launch({
        args: ['--disable-dev-shm-usage', '--force-device-scale-factor=1', '--font-render-hinting=none', '--hide-scrollbars'],
    });
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    page.on('pageerror', e => console.error(`[page] ${e.message}`));
    page.on('console', m => {
        if (m.type() === 'error' || m.type() === 'warning') console.error(`[page:${m.type()}] ${m.text()}`);
    });
    await page.goto(`http://127.0.0.1:${port}/page/index.html?cut=${cutName}`);
    await page.waitForFunction(() => window.filmReady === true, null, { timeout: 120_000 });
    return { browser, page };
}

async function shoot(page, t, type = 'png') {
    for (let attempt = 1; ; attempt++) {
        try {
            const t0 = Date.now();
            await page.evaluate(tt => window.film.seek(tt), t);
            const buf = await page.screenshot({
                type,
                ...(type === 'jpeg' ? { quality: 92 } : {}),
                clip: { x: 0, y: 0, width: W, height: H },
                timeout: 120_000,
            });
            const ms = Date.now() - t0;
            if (ms > 4000) console.warn(`  slow frame t=${t.toFixed(3)}: ${ms} ms`);
            return buf;
        } catch (e) {
            if (attempt >= 3) throw e;
            console.warn(`  frame t=${t.toFixed(3)} failed (${e.message.split('\n')[0]}), retrying`);
        }
    }
}

// ---------------------------------------------------------------- modes

async function renderStills(chromium, port, times, dir) {
    mkdirSync(dir, { recursive: true });
    const { browser, page } = await openPage(chromium, port);
    for (const t of times) {
        const buf = await shoot(page, t);
        const file = join(dir, `${cutName}-${t.toFixed(2).padStart(6, '0')}.png`);
        writeFileSync(file, buf);
        console.log(file);
    }
    await browser.close();
}

async function renderRange(chromium, port, i0, i1, segFile, label) {
    const { browser, page } = await openPage(chromium, port);
    const ff = spawn(
        ffmpegBin(),
        [
            '-v', 'error', '-y',
            '-f', 'image2pipe', '-framerate', String(fps * blur), '-c:v', 'png', '-i', '-',
            ...(blur > 1
                ? ['-vf', `tmix=frames=${blur},select='eq(mod(n,${blur}),${blur - 1})',setpts=PTS-STARTPTS`, '-r', String(fps)]
                : []),
            // An intermediate: near-lossless and LIGHT. x264 'medium' with its
            // default lookahead held ~2.2 GB per worker at 4:4:4 1080p, and
            // seven of them sent the box into swap; the final encode below
            // is where the compression effort goes.
            '-c:v', 'libx264', '-preset', preview ? 'ultrafast' : 'veryfast', '-crf', preview ? '23' : '8',
            '-rc-lookahead', '8', '-threads', '3',
            '-pix_fmt', preview ? 'yuv420p' : 'yuv444p',
            ...(preview ? ['-vf', `scale=${W / 2}:${H / 2}:flags=bicubic`] : []),
            segFile,
        ],
        { stdio: ['pipe', 'ignore', 'inherit'] },
    );
    const done = new Promise((ok, fail) => ff.on('close', c => (c === 0 ? ok() : fail(new Error(`ffmpeg ${c}`)))));
    const t0 = Date.now();
    for (let i = i0; i < i1; i++) {
        for (let j = 0; j < blur; j++) {
            const off = blur > 1 ? ((j - (blur - 1) / 2) * shutter) / blur : 0;
            const t = Math.min(cut.duration - 1e-3, Math.max(0, (i + off) / fps));
            const buf = await shoot(page, t);
            if (!ff.stdin.write(buf)) await new Promise(ok => ff.stdin.once('drain', ok));
        }
        if ((i - i0) % 60 === 59) {
            const rate = (i - i0 + 1) / ((Date.now() - t0) / 1000);
            console.log(`  ${label}: ${i - i0 + 1}/${i1 - i0} (${rate.toFixed(1)} f/s)`);
        }
    }
    ff.stdin.end();
    await done;
    await browser.close();
}

async function main() {
    const chromium = await loadChromium();
    const server = await serve();
    const port = server.address().port;
    mkdirSync(OUT_DIR, { recursive: true });

    try {
        if (flag('logo', false)) {
            const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--font-render-hinting=none'] });
            // 2× is the film's own scale; the boot wordmark (feature/ui/,
            // README "The boot wordmark") is rendered at 4× so its 2× asset
            // is a downscale rather than an upscale.
            const dpr = Number(flag('dpr', 2));
            const page = await browser.newPage({ viewport: { width: 1400, height: 760 }, deviceScaleFactor: dpr });
            page.on('pageerror', e => console.error(`[page] ${e.message}`));
            const which = typeof flag('logo') === 'string' ? flag('logo') : '1';
            await page.goto(`http://127.0.0.1:${port}/page/index.html?logo=${which}`);
            await page.waitForFunction(() => window.filmReady === true, null, { timeout: 60_000 });
            const suffix = dpr === 2 ? '' : `@${dpr}x`;
            const file = join(OUT_DIR, which === '1' ? `logo${suffix}.png` : `logo-${which}${suffix}.png`);
            await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: 1400, height: 760 } });
            await browser.close();
            console.log(`${file}  ${(statSync(file).size / 1e3).toFixed(0)} kB`);
            return;
        }
        const stills = flag('stills', null);
        if (stills) {
            await renderStills(chromium, port, String(stills).split(',').map(Number), join(OUT_DIR, 'stills'));
            return;
        }
        if (flag('sheet', false)) {
            const step = Number(flag('step', 0.5));
            const times = [];
            for (let t = Number(flag('from', 0)); t < Number(flag('to', cut.duration)); t += step) times.push(+t.toFixed(3));
            const dir = join(OUT_DIR, 'sheet', cutName);
            rmSync(dir, { recursive: true, force: true });
            await renderStills(chromium, port, times, dir);
            const cols = 6;
            await run(ffmpegBin(), [
                '-v', 'error', '-y', '-pattern_type', 'glob', '-i', join(dir, '*.png'),
                '-vf', `scale=480:-1,tile=${cols}x${Math.ceil(times.length / cols)}:padding=4`,
                '-frames:v', '1', join(OUT_DIR, `sheet-${cutName}.jpg`),
            ]);
            console.log(join(OUT_DIR, `sheet-${cutName}.jpg`));
            return;
        }

        const from = Number(flag('from', 0));
        const to = Math.min(cut.duration, Number(flag('to', cut.duration)));
        const f0 = Math.round(from * fps);
        const f1 = Math.round(to * fps);
        const segDir = join(OUT_DIR, 'segments', cutName);
        const list = join(segDir, 'list.txt');
        // --encode-only: re-encode the last render's near-lossless segments
        // (tuning the encode costs minutes, not a half-hour re-render). The
        // page must not have changed since, or the film is stale.
        if (flag('encode-only', false)) {
            if (!existsSync(list)) throw new Error(`--encode-only: no segments for ${cutName}; render it once first`);
            console.log(`encoding ${cutName} from the existing segments`);
        } else {
            rmSync(segDir, { recursive: true, force: true });
            mkdirSync(segDir, { recursive: true });

            const n = Math.min(workers, f1 - f0);
            const per = Math.ceil((f1 - f0) / n);
            console.log(`rendering ${cutName}: ${f1 - f0} frames @ ${fps} fps${blur > 1 ? ` (motion blur ${blur}× @ ${shutter * 360}°)` : ''}, ${n} workers`);
            const t0 = Date.now();
            const segs = [];
            await Promise.all(
                Array.from({ length: n }, (_, k) => {
                    const a = f0 + k * per;
                    const b = Math.min(f1, a + per);
                    const seg = join(segDir, `seg-${String(k).padStart(2, '0')}.mkv`);
                    segs.push(seg);
                    return renderRange(chromium, port, a, b, seg, `w${k}`);
                }),
            );
            console.log(`frames done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
            segs.sort();
            writeFileSync(list, segs.map(s => `file '${s}'`).join('\n'));
        }

        const song = await buildSong(cutName, cut, { from, to });
        // A partial range never overwrites the real cut.
        const partial = from > 0 || to < cut.duration;
        const base = join(OUT_DIR, preview ? `${cutName}-preview` : partial ? `${cut.output}-range` : cut.output);
        const common = ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', song];

        // `bitrate`: two-pass ABR aimed at a size cap (the owner's 5.0 MB per
        // file), so the whole budget is spent; otherwise CRF.
        const twoPass = Boolean(cut.bitrate) && !preview;
        const x264 = [
            '-c:v', 'libx264', '-profile:v', 'high', '-preset', preview ? 'veryfast' : cut.preset ?? 'slow',
            ...(twoPass ? ['-b:v', cut.bitrate] : ['-crf', String(cut.crf ?? 19)]),
            '-maxrate', cut.maxrate ?? '6M', '-bufsize', cut.bufsize ?? '12M',
            '-pix_fmt', 'yuv420p', '-tune', 'animation', '-g', String(fps * 2),
            ...(cut.x264Params ? ['-x264-params', cut.x264Params] : []),
        ];
        const passlog = join(segDir, 'x264-2pass');
        if (twoPass) await run(ffmpegBin(), [...common, '-map', '0:v', ...x264, '-pass', '1', '-passlogfile', passlog, '-an', '-f', 'null', '-']);
        await run(ffmpegBin(), [
            ...common,
            '-map', '0:v', '-map', '1:a',
            ...x264,
            ...(twoPass ? ['-pass', '2', '-passlogfile', passlog] : []),
            '-c:a', 'aac', '-b:a', cut.audioBitrate ?? '160k', '-movflags', '+faststart', '-shortest',
            `${base}.mp4`,
        ]);
        console.log(`${base}.mp4  ${(statSync(`${base}.mp4`).size / 1e6).toFixed(1)} MB`);
        if (preview) return;

        await run(ffmpegBin(), [
            ...common,
            '-map', '0:v', '-map', '1:a',
            // constant quality (-b:v 0) takes no -maxrate: libvpx refuses rate-control limits without a bitrate
            '-c:v', 'libvpx-vp9', '-b:v', cut.webmBitrate ?? '3M', ...(cut.webmBitrate === '0' ? [] : ['-maxrate', cut.maxrate ?? '6M']), '-crf', String(cut.webmCrf ?? 36), '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2',
            '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', cut.audioBitrate ?? '128k', '-shortest',
            `${base}.webm`,
        ]);
        console.log(`${base}.webm ${(statSync(`${base}.webm`).size / 1e6).toFixed(1)} MB`);

        if (cut.poster !== undefined) {
            await run(ffmpegBin(), ['-v', 'error', '-y', '-ss', String(cut.poster), '-i', `${base}.mp4`, '-frames:v', '1', '-q:v', '3', `${base}.jpg`]);
            console.log(`${base}.jpg`);
        }
    } finally {
        server.close();
    }
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
