import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const PUBLIC = join(nodeProcess?.cwd() ?? '', 'public');

/** Images, fonts and audio; every other file in public/ is read as text. */
const BINARY = /\.(?:png|jpe?g|gif|webp|ico|ttf|otf|woff2?|mp3|ogg|wav)$/i;

/**
 * A filesystem path from somebody's machine, at the start of a string or a
 * token: a POSIX system or home root, `~/`, a drive letter or a file: URL.
 * Root-relative URLs (`/asset-attribution/…`) and https: URLs do not match.
 */
const ABSOLUTE_PATH =
    /(?:^|["'\s(=,[])(?:\/(?:home|Users|root|mnt|tmp|var|opt|srv|workspace|private|usr|etc)\/|~\/|[A-Za-z]:[\\/]|file:\/)/m;

/**
 * Everything in public/ is served as-is by the live site and is in the public
 * repository. The CDN provenance stamp once carried the operator's checkout
 * path (`/home/<user>/…`) into public/asset-attribution/versions.lock.json;
 * its generator now writes paths relative to that checkout
 * (scripts/assets/repo-relative.ts), and this keeps any file from doing it again.
 */
describe('public/', () => {
    it('serves no absolute filesystem path', () => {
        const files = readdirSync(PUBLIC, { recursive: true, withFileTypes: true })
            .filter(entry => entry.isFile() && !BINARY.test(entry.name))
            .map(entry => join(entry.parentPath, entry.name));
        expect(files.length).toBeGreaterThan(0);
        const leaks = files.flatMap(file => {
            const match = ABSOLUTE_PATH.exec(readFileSync(file, 'utf8'));
            return match ? [`${file.slice(PUBLIC.length + 1)}: ${match[0].trim()}`] : [];
        });
        expect(leaks).toEqual([]);
    });

    it('recognises the leak it guards against', () => {
        for (const text of ['"root": "/home/someone/pokemon-assets"', '"p": "C:\\\\Users\\\\x"', 'file:///x', '"~/x"']) {
            expect(ABSOLUTE_PATH.test(text), text).toBe(true);
        }
        for (const text of ['"href": "/asset-attribution/audio.json"', 'https://assets.tahatime.com/home/x', '"git@github.com:a/b.git"']) {
            expect(ABSOLUTE_PATH.test(text), text).toBe(false);
        }
    });
});
