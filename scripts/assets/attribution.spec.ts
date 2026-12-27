import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (name: string) => JSON.parse(readFileSync(`public/asset-attribution/${name}.json`, 'utf8'));

test('every CDN variant retains snapshot-scoped contributor IDs and pinned source paths', () => {
    const inventory = read('spritecollab');
    assert.equal(new Set(inventory.assets.map((row: { path: string }) => row.path)).size, inventory.assets.length);
    for (const row of inventory.assets) {
        assert.match(row.path, /^(sprites|portraits)\/\d{4}\/\d{4}(?:_\d{4})*\/$/);
        assert.equal(row.snapshots.length, inventory.snapshotOrder.length);
        for (const [index, credit] of row.snapshots.entries()) {
            if (credit === null) continue; // An unavailable candidate is never silently borrowed from another snapshot.
            const snapshot = inventory.snapshots[index];
            assert.equal(snapshot.commit, inventory.snapshotOrder[index]);
            assert.match(snapshot.commit, /^[a-f0-9]{40}$/);
            assert.ok(credit.creditsUrl.includes(`/${snapshot.commit}/${credit.sourcePath}/credits.txt`));
            assert.ok(credit.artists.length >= credit.total, credit.creditsUrl);
            for (const id of credit.artists) assert.ok(snapshot.artists[id]?.name, `${row.path}: ${id}`);
        }
    }
    // The CDN default variant is the species root; a shiny is a nested source.
    const base = inventory.assets.find((row: { path: string }) => row.path === 'sprites/0025/0000/');
    assert.equal(base.snapshots[0].sourcePath, 'sprite/0025');
    assert.deepEqual(base.snapshots[0].artists, ['CHUNSOFT']);
    const shiny = inventory.assets.find((row: { path: string }) => row.path === 'sprites/0025/0000_0001/');
    assert.equal(shiny.snapshots[0].sourcePath, 'sprite/0025/0000/0001');
});

test('contributor records keep a display name and nothing else (no contact details)', () => {
    // credit_names.txt also lists each artist's email, handle or profile link.
    // The credits show only the name, so the generator does not copy the rest.
    const inventory = read('spritecollab');
    for (const snapshot of inventory.snapshots) {
        for (const [id, artist] of Object.entries(snapshot.artists as Record<string, object>)) {
            assert.deepEqual(Object.keys(artist), ['name'], `${snapshot.commit}: ${id}`);
        }
    }
    assert.doesNotMatch(readFileSync('public/asset-attribution/spritecollab.json', 'utf8'), /"contact"/);
});

test('audio metadata never turns missing recordings or uncredited roles into named contributors', () => {
    const inventory = read('audio');
    for (const row of inventory.assets) {
        if (row.metadata.status === 'cdn-404') assert.deepEqual(row.contributors, []);
        if (row.metadata.status === 'embedded-tags') assert.match(row.metadata.id3Sha256, /^[a-f0-9]{64}$/);
        for (const credit of row.contributors) {
            // A file with no tags is credited by hand: its note says who made it and how that is known.
            if (row.metadata.status === 'manual') assert.ok(row.metadata.note.includes(credit.credit), row.path);
            else assert.ok(Object.values(row.metadata.tags).includes(credit.credit), row.path);
            assert.ok(!row.missingRoles.includes(credit.role));
        }
        assert.ok(row.missingRoles.includes('ripper'));
    }
});

test('hand-recorded credits name a role only alongside the evidence for it, and never fill the rest in', () => {
    const manual = read('manual').assets as { path: string; contributors: { role: string }[]; missingRoles: string[];
        provenance: string; sourceUrl?: string; metadata?: Record<string, string> }[];
    for (const row of manual) {
        for (const credit of row.contributors) assert.ok(!row.missingRoles.includes(credit.role), row.path);
        // The evidence is the file's own tags, or a source someone can open.
        if (row.contributors.length) assert.ok(row.metadata || /^https:\/\//.test(row.sourceUrl ?? ''), row.path);
    }
    // The square painting's ripper is the one named person; the original map stays the game's.
    const square = manual.find(row => row.path === 'feature/hub-world/5327.png')!;
    assert.deepEqual(square.contributors, [{ role: 'ripper', credit: "Mario's fan" }]);
    // Retired 2026-10-13: the client no longer requests them, so they are no longer credited.
    for (const gone of ['feature/main-menu/002-TopMenuTheme.mp3', 'feature/personality-quiz/dreambackloop.png']) {
        assert.equal(manual.find(row => row.path === gone), undefined, gone);
    }
});

test('the byte check covers exactly the inventory, and each verdict follows from its counts', () => {
    const inventory = read('spritecollab');
    const bytes = read('spritecollab-bytes');
    assert.deepEqual(bytes.snapshotOrder, inventory.snapshotOrder);
    // A re-capture that changes the inventory needs a re-run of verify:spritecollab-bytes.
    assert.deepEqual(bytes.variants.map((v: { path: string }) => v.path),
        inventory.assets.map((row: { path: string }) => row.path));
    for (const v of bytes.variants) {
        assert.equal(v.matches.length, bytes.snapshotOrder.length);
        const full = v.matches.map((n: number) => v.files > 0 && n === v.files);
        const expected = full.every(Boolean) ? 'all-snapshots'
            : full.some(Boolean) ? `snapshot-${full.indexOf(true)}`
            : v.matches.some((n: number) => n > 0) ? 'partial' : 'unmatched';
        assert.equal(v.verdict, expected, v.path);
    }
});
