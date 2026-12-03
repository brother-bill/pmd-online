/**
 * A pretend CDN for `loadSpriteStill` specs, shaped like the live one
 * (`sprites/0001/manifest.json`, 2026-11-06): a base coat at `0000`, the
 * shiny at manifest key `0000/0001` whose folder is `0000_0001`, an
 * `Idle` sheet of three frames a row over eight rows. Ivysaur (0002) has
 * only a `Walk` sheet, for the fallback.
 */

function atlas(anim: string, w: number, h: number, frames: number): unknown {
    const out: Record<string, { frame: { x: number; y: number; w: number; h: number } }> = {};
    for (let row = 0; row < 8; row++) {
        for (let i = 0; i < frames; i++) {
            const name = `${anim}-Anim_${String(row).padStart(3, '0')}_${String(i).padStart(3, '0')}.png`;
            out[name] = { frame: { x: i * w, y: row * h, w, h } };
        }
    }
    return { frames: out };
}

function sheet(anim: string, w: number, h: number, durations: number[]) {
    return {
        frame_width: w,
        frame_height: h,
        frame_count: durations.length,
        durations,
        files: { Anim: { image: `${anim}-Anim.png`, json: `${anim}-Anim.json` } },
    };
}

function manifest(id: string, name: string, animations: Record<string, unknown>): unknown {
    return {
        id,
        name,
        default_variant: '0000',
        variants: {
            '0000': { animations, metadata: { id: '0000', name: '0000', path: '0000' } },
            '0000/0001': { animations, metadata: { id: '0000/0001', name: 'Shiny', path: '0000_0001' } },
        },
    };
}

export const SPRITE_STILL_CDN: Readonly<Record<string, unknown>> = {
    'sprites/0001/manifest.json': manifest('0001', 'Bulbasaur', { Idle: sheet('Idle', 32, 40, [40, 6, 6]) }),
    'sprites/0001/0000/Idle-Anim.json': atlas('Idle', 32, 40, 3),
    'sprites/0001/0000_0001/Idle-Anim.json': atlas('Idle', 32, 40, 3),
    'sprites/0002/manifest.json': manifest('0002', 'Ivysaur', { Walk: sheet('Walk', 40, 48, [8, 8, 8, 8]) }),
    'sprites/0002/0000/Walk-Anim.json': atlas('Walk', 40, 48, 4),
    'sprites/0002/0000_0001/Walk-Anim.json': atlas('Walk', 40, 48, 4),
};

/** The URL joiner the specs hand the loader: a fixed origin, like `AssetService`. */
export const SPRITE_STILL_ORIGIN = 'https://cdn.test/';

/** `fetchJson` over `SPRITE_STILL_CDN`; anything else is a 404. */
export async function fakeSpriteFetch(url: string): Promise<unknown> {
    const rel = url.startsWith(SPRITE_STILL_ORIGIN) ? url.slice(SPRITE_STILL_ORIGIN.length) : url;
    const body = SPRITE_STILL_CDN[rel];
    if (body === undefined) throw new Error(`404 ${url}`);
    return body;
}

/** A global `fetch` over the same files, for a component that uses the default seam. */
export function fakeSpriteResponse(input: unknown): Promise<Response> {
    const url = String(input);
    // The CDN's origin, or a same-origin base such as the dev build's `/assets-local/`.
    const rel = url.replace(/^https?:\/\/[^/]+\//, '').replace(/^\/[a-z-]+\//, '');
    const body = SPRITE_STILL_CDN[rel];
    return Promise.resolve({
        ok: body !== undefined,
        status: body === undefined ? 404 : 200,
        json: async () => body,
    } as Response);
}
