/**
 * Lay the captures of `scripts/capture-lantern-wall.cjs` out as the pictures
 * the owner looks at: the first wall on the left and the moon ring on the
 * right at each time of day, the two close up, the walk-up label, and the
 * sway as one animated PNG.
 *
 *   node scripts/lantern-wall/build-previews.cjs <captureDir>
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { PNG } = require('pngjs');

const IN = path.resolve(process.argv[2]);
const OUT = path.resolve(__dirname, '../../docs/reference/lantern-wall/previews');
const GAP = 12;
const read = name => PNG.sync.read(fs.readFileSync(path.join(IN, `${name}.png`)));

function sheet(file, rows) {
    const pics = rows.map(row => row.map(read));
    const width = Math.max(...pics.map(row => row.reduce((sum, p) => sum + p.width + GAP, GAP)));
    const height = pics.reduce((sum, row) => sum + row[0].height + GAP, GAP);
    const out = new PNG({ width, height });
    out.data.fill(255);
    let y = GAP;
    for (const row of pics) {
        let x = GAP;
        for (const p of row) {
            PNG.bitblt(p, out, 0, 0, p.width, p.height, x, y);
            x += p.width + GAP;
        }
        y += row[0].height + GAP;
    }
    fs.writeFileSync(path.join(OUT, `${file}.png`), PNG.sync.write(out, { colorType: 2 }));
    console.log('wrote', `${file}.png`, `${width}x${height}`);
}

const u32 = n => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
};
const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([u32(data.length), body, u32(zlib.crc32(body))]);
};
/** The parts of a PNG's `type` chunks, joined. */
function chunksOf(png, type) {
    const parts = [];
    for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
        if (png.toString('latin1', at + 4, at + 8) === type) parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
    }
    return Buffer.concat(parts);
}

/** Frames of one size as an animated PNG, `ms` a frame, looping. */
function animation(file, names, ms) {
    const pngs = names.map(name => PNG.sync.write(read(name), { colorType: 2 }));
    const { width, height } = read(names[0]);
    let order = 0;
    const out = [pngs[0].subarray(0, 8), chunk('IHDR', chunksOf(pngs[0], 'IHDR')), chunk('acTL', Buffer.concat([u32(names.length), u32(0)]))];
    pngs.forEach((png, i) => {
        const delay = Buffer.from([ms >> 8, ms & 255, 1000 >> 8, 1000 & 255, 0, 0]);
        out.push(chunk('fcTL', Buffer.concat([u32(order++), u32(width), u32(height), u32(0), u32(0), delay])));
        const data = chunksOf(png, 'IDAT');
        out.push(i === 0 ? chunk('IDAT', data) : chunk('fdAT', Buffer.concat([u32(order++), data])));
    });
    out.push(chunk('IEND', Buffer.alloc(0)));
    fs.writeFileSync(path.join(OUT, `${file}.png`), Buffer.concat(out));
    console.log('wrote', `${file}.png`, `${names.length} frames`);
}

fs.mkdirSync(OUT, { recursive: true });
for (const hour of ['day', 'dusk', 'night']) sheet(hour, [[`drawn-${hour}`, `moon-${hour}`]]);
sheet('close', [['drawn-close-day', 'moon-close-day'], ['drawn-close-night', 'moon-close-night']]);
sheet('label', [['moon-label']]);
animation('sway', fs.readdirSync(IN).filter(f => /^moon-sway-\d+\.png$/.test(f)).sort().map(f => f.slice(0, -4)), 260);
