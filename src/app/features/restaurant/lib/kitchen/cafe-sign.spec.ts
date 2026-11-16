import { BALANCE } from '../../../../shared/config/balance.config';
import { getBlueprint } from '../../config/restaurant/blueprints';
import { cafeNameOf, checkCafeName } from './cafe-sign';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { initKitchen, kitchenHash, stepKitchen } from './kitchen-machine';
import { layoutOf } from './kitchen-layout';
import { parseKitchenSetup, parseKitchenState, parseTickInput } from './kitchen-parse';
import type { KitchenHostInput, TickInput } from './kitchen-protocol';
import type { RestaurantCheckpoint } from './kitchen-run';
import { runIdOf } from './kitchen-run';

/**
 * The café's sign (doc 45 R18): the one rule for a name, and the `sign`
 * host input that hangs it — validated in the reducer, so every chef's
 * machine hangs the same name or refuses the same name.
 */

const MAX = BALANCE.restaurant.run.signMaxChars;
const CHEF = { peer: 'aaa', species: 'Pikachu' };

const SETUP: KitchenSetup = {
    seed: 99,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [CHEF],
    countdownSeconds: 0,
    species: ['Fomantis', 'Wingull'],
    run: { dishes: ['apple_slices', 'oran_stew', 'sitrus_sizzle'], playlist: ['a'] },
};

const host = (h: KitchenHostInput): TickInput => ({ h });

/** A run in day 2's planning, dealt with `sign` (or none). */
function planning(sign?: string): KitchenState {
    const cp: RestaurantCheckpoint = {
        v: 1,
        runId: runIdOf(99),
        day: 2,
        savedAt: 0,
        remix: false,
        blueprintId: 'diner',
        palette: { tileset: 't', variant: 'v' },
        layout: layoutOf(getBlueprint('diner')!),
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        upgrades: [],
        till: 0,
        radio: { playlist: ['a'], at: 0 },
        assists: { patience: 0, speed: 0, burn: 0 },
        rng: 1234,
        ledger: [{ day: 1, takings: 100, served: 5, lost: 0, limit: 4, stars: 1, mods: [] }],
        cooks: [],
    };
    const run = { ...SETUP.run };
    if (sign !== undefined) run.sign = sign;
    return initKitchen({ ...SETUP, run, resume: cp });
}

/** Close the day on screen with nobody cooking — restated as a 1★ day survived (`kitchen-run.spec`'s `endDay`). */
function closeDay(s: KitchenState): KitchenState {
    let t = structuredClone(s);
    t.schedule = [];
    t.clock.end = t.tick + 1;
    t = stepKitchen(t, []);
    t.run!.ledger.at(-1)!.stars = 1;
    t.run!.status = 'on';
    return t;
}

describe('checkCafeName — what a sign may say', () => {
    it('trims, folds inner whitespace, and takes up to the limit in characters', () => {
        expect(checkCafeName('  Marill’s   Diner ')).toEqual({ ok: true, name: 'Marill’s Diner' });
        expect(checkCafeName('x'.repeat(MAX))).toEqual({ ok: true, name: 'x'.repeat(MAX) });
        expect(checkCafeName('x'.repeat(MAX + 1))).toEqual({ ok: false, reason: 'long' });
        // Code points, not UTF-16 units: an emoji is one character, as a player counts.
        expect(checkCafeName('🍰'.repeat(MAX)).ok).toBe(true);
        expect(checkCafeName(`${'x'.repeat(MAX)}   `).ok).toBe(true);
    });

    it('reads empty (or only spaces) as Spinda’s own name, never as a refusal', () => {
        expect(checkCafeName('')).toEqual({ ok: true, name: '' });
        expect(checkCafeName('    ')).toEqual({ ok: true, name: '' });
    });

    it('refuses control characters and bidi overrides', () => {
        expect(checkCafeName('Cafe\u0007')).toEqual({ ok: false, reason: 'control' });
        expect(checkCafeName('Cafe\nBar')).toEqual({ ok: false, reason: 'control' });
        expect(checkCafeName('\u202Eefac')).toEqual({ ok: false, reason: 'control' });
        expect(checkCafeName('a\u2066b')).toEqual({ ok: false, reason: 'control' });
    });

    it('refuses what Team Talk’s word filter would hide — and not the Scunthorpes', () => {
        expect(checkCafeName('Sh1t Cafe')).toEqual({ ok: false, reason: 'filtered' });
        expect(checkCafeName('Cocktail Corner').ok).toBe(true);
    });

    it('cafeNameOf reads a stored name only when it is one a sign would hang as-is', () => {
        expect(cafeNameOf('Marill’s Diner')).toBe('Marill’s Diner');
        expect(cafeNameOf('')).toBeUndefined();
        expect(cafeNameOf(' padded ')).toBeUndefined();
        expect(cafeNameOf('x'.repeat(MAX + 1))).toBeUndefined();
        expect(cafeNameOf(42)).toBeUndefined();
    });
});

describe('the `sign` host input (R18)', () => {
    it('a run dealt with a name carries it; one dealt without adds no key, so it hashes as before', () => {
        expect(initKitchen({ ...SETUP, run: { ...SETUP.run, sign: 'Marill’s Diner' } }).run!.sign).toBe('Marill’s Diner');
        const plain = initKitchen(SETUP);
        expect(plain.run).not.toHaveProperty('sign');
        expect(kitchenHash(initKitchen({ ...SETUP, run: { ...SETUP.run, sign: '' } }))).toBe(kitchenHash(plain));
        // A dealt name the rule refuses is the default, not a failed start.
        expect(initKitchen({ ...SETUP, run: { ...SETUP.run, sign: 'x'.repeat(MAX + 1) } }).run).not.toHaveProperty('sign');
    });

    it('hangs a name in planning, and takes it down again with an empty one', () => {
        const named = stepKitchen(planning(), [host({ kind: 'sign', name: '  Marill’s  Diner ' })]);
        expect(named.run!.sign).toBe('Marill’s Diner');
        const unnamed = stepKitchen(named, [host({ kind: 'sign', name: '' })]);
        expect(unnamed.run).not.toHaveProperty('sign');
    });

    it('refuses what the rule refuses — a no-op on every client alike', () => {
        const s = planning('Marill’s Diner');
        for (const name of ['x'.repeat(MAX + 1), 'bad\u0000name', 'Shit Shack']) {
            const t = stepKitchen(s, [host({ kind: 'sign', name })]);
            expect(t.run!.sign).toBe('Marill’s Diner');
            expect(kitchenHash(t)).toBe(kitchenHash(stepKitchen(s, [])));
        }
    });

    it('is a planning change: ignored during a service', () => {
        const s = initKitchen(SETUP);
        expect(kitchenHash(stepKitchen(s, [host({ kind: 'sign', name: 'Nope' })]))).toBe(kitchenHash(stepKitchen(s, [])));
    });

    it('stays up through the doors opening, the day’s close and the next planning', () => {
        let s = stepKitchen(planning(), [host({ kind: 'sign', name: 'Marill’s Diner' })]);
        s = stepKitchen(s, [host({ kind: 'open', roster: [CHEF] })]);
        expect(s.run!.sign).toBe('Marill’s Diner');
        s = closeDay(s);
        expect(s.phase).toBe('ended');
        s = stepKitchen(s, [host({ kind: 'next' })]);
        expect(s.phase).toBe('planning');
        expect(s.run!.day).toBe(3);
        expect(s.run!.sign).toBe('Marill’s Diner');
    });

    it('a continued run hangs whoever deals it on — the sign is not the checkpoint’s', () => {
        expect(planning('Azurill’s').run!.sign).toBe('Azurill’s');
        expect(planning().run).not.toHaveProperty('sign');
    });
});

describe('the sign on the wire (R18)', () => {
    it('parses the host input — shape only, possibly empty, bounded', () => {
        expect(parseTickInput({ h: { kind: 'sign', name: 'Marill’s Diner' } })).toEqual({
            h: { kind: 'sign', name: 'Marill’s Diner' },
        });
        expect(parseTickInput({ h: { kind: 'sign', name: '' } })).toEqual({ h: { kind: 'sign', name: '' } });
        expect(parseTickInput({ h: { kind: 'sign' } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'sign', name: 7 } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'sign', name: 'x'.repeat(65) } })).toBeNull();
    });

    it('carries the dealer’s name in the start’s run facts', () => {
        const wire = JSON.parse(JSON.stringify({ ...SETUP, run: { ...SETUP.run, sign: 'Marill’s Diner' } }));
        expect(parseKitchenSetup(wire)?.run?.sign).toBe('Marill’s Diner');
        expect(parseKitchenSetup({ ...wire, run: { ...wire.run, sign: ['no'] } })).toBeNull();
    });

    it('a snapshot keeps the sign — and one no reducer could have hung is refused', () => {
        const s = stepKitchen(planning(), [host({ kind: 'sign', name: 'Marill’s Diner' })]);
        const wire = JSON.parse(JSON.stringify(s));
        expect(parseKitchenState(wire)).toEqual(s);
        expect(parseKitchenState({ ...wire, run: { ...wire.run, sign: 'x'.repeat(MAX + 1) } })).toBeNull();
        expect(parseKitchenState({ ...wire, run: { ...wire.run, sign: '' } })).toBeNull();
    });
});
