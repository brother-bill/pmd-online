/**
 * The film's soundtrack: the cut's song, spliced, at one loudness.
 *
 * `song.segments` are [from, to] stretches of the track, in seconds, played
 * end to end; each join is a short equal-power crossfade, and the joins sit
 * on the downbeat of matching bars (the trailer drops one 8-bar repeat of
 * the Exploration Team theme — 32 beats at 130 bpm, 14.77 s — found by
 * self-similarity, so the music on either side of the join is the same
 * phrase). Loudness is ONE flat gain measured in a first pass, never a
 * dynamic normaliser: a compressor would flatten the hits the cut is timed
 * to.
 */

import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, SOUND_DIR, ffmpegBin, run } from './lib.mjs';

export async function buildSong(cutName, cut, { from = 0, to = cut.duration } = {}) {
    const song = cut.song;
    const src = join(SOUND_DIR, song.file);
    if (!existsSync(src)) throw new Error(`song not found: ${src} (local-assets/sound is the soundtrack mirror)`);
    const dir = join(OUT_DIR, 'audio');
    mkdirSync(dir, { recursive: true });

    const segs = song.segments ?? [[0, cut.duration]];
    const xf = song.crossfade ?? 0.04;
    const parts = segs.map(([a, b], i) => `[0:a]atrim=${a}:${b + (i < segs.length - 1 ? xf : 0)},asetpts=PTS-STARTPTS[s${i}]`);
    let chain = '[s0]';
    for (let i = 1; i < segs.length; i++) {
        parts.push(`${chain}[s${i}]acrossfade=d=${xf}:c1=qsin:c2=qsin[j${i}]`);
        chain = `[j${i}]`;
    }
    const D = cut.duration;
    const fadeOut = song.fadeOut ?? 0.5;
    parts.push(
        `${chain}apad,atrim=0:${D},afade=t=out:st=${(D - fadeOut).toFixed(3)}:d=${fadeOut},aformat=sample_rates=48000:channel_layouts=stereo[raw]`,
    );

    const raw = join(dir, `${cutName}-raw.wav`);
    await run(ffmpegBin(), ['-v', 'error', '-y', '-i', src, '-filter_complex', parts.join(';'), '-map', '[raw]', raw]);

    // Pass 1: measure. Pass 2: one flat gain to the target.
    const report = await run(
        ffmpegBin(),
        ['-hide_banner', '-nostats', '-i', raw, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'],
        { capture: true },
    );
    const measured = JSON.parse(report.slice(report.lastIndexOf('{'), report.lastIndexOf('}') + 1));
    const gain = (song.loudness ?? -16) - Number(measured.input_i);
    // Never push the true peak past -1 dBTP to win loudness.
    const headroom = -1 - Number(measured.input_tp);
    const applied = Math.min(gain, headroom);
    const out = join(dir, `${cutName}.wav`);
    await run(ffmpegBin(), [
        '-v', 'error', '-y', '-i', raw,
        '-af', `volume=${applied.toFixed(2)}dB,atrim=${from}:${to},asetpts=PTS-STARTPTS`,
        out,
    ]);
    console.log(
        `song: ${song.file} ${segs.map(s => s.join('–')).join(' + ')} → ${D}s, ` +
            `${Number(measured.input_i).toFixed(1)} LUFS ${applied >= 0 ? '+' : ''}${applied.toFixed(1)} dB`,
    );
    return out;
}
