import {
    EMOTE_PARTICLE_FRAMES,
    EMOTE_PARTICLE_SHEETS,
    EMOTE_REGISTRY,
    EMOTE_SOURCE_BELTS,
    EMOTE_SOURCE_SPECIES,
    KNOWN_ANIMATIONS,
    KNOWN_PORTRAIT_EMOTIONS,
    PORTRAIT_FALLBACK_EMOTION,
    UNIVERSAL_ANIMATIONS,
    beltEmoteIds,
    emoteChoreography,
    emoteIdForPrize,
    emoteLoops,
    emoteNameKey,
    emotePrice,
    emotePrizeId,
    fishingEmotes,
    getEmoteDef,
    isEmoteId,
    ledgerEmoteIds,
    resolveEmoteAnimation,
    shopEmotes,
    starterEmoteIds,
    storyEmoteBeats,
    storyEmoteIds,
} from './emote-registry';
import { BALANCE } from '../balance.config';

/**
 * Doc 23 §11's registry invariants. The one that matters most is the
 * DEGRADE rule: the catalogue deliberately contains animations only 3 of 55
 * species have, and what makes those shippable rather than blank is that
 * every chain ends somewhere every sprite in the dump can reach.
 */
describe('EMOTE_REGISTRY (doc 23 §11)', () => {
    it('has unique, <kind>.<slug>-shaped ids', () => {
        const ids = EMOTE_REGISTRY.map(def => def.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const def of EMOTE_REGISTRY) {
            expect(def.id, def.id).toMatch(/^(anim|portrait|emoji)\.[a-z0-9-]+$/);
            expect(def.id.split('.')[0], def.id).toBe(def.kind);
        }
    });

    it('names every row with its story.emote key and a fallback glyph', () => {
        for (const def of EMOTE_REGISTRY) {
            expect(def.nameKey, def.id).toBe(emoteNameKey(def.id));
            // Every row, not just emoji ones: the log line and the wheel
            // slot render this where there is no sprite or particle layer.
            expect(def.glyph.length, def.id).toBeGreaterThan(0);
        }
    });

    it('resolves an id only when the registry holds it', () => {
        expect(isEmoteId('emoji.happy')).toBe(true);
        expect(isEmoteId('emoji.nope')).toBe(false);
        expect(isEmoteId(42)).toBe(false);
        expect(isEmoteId(undefined)).toBe(false);
        expect(getEmoteDef('anim.pose')?.kind).toBe('anim');
        expect(getEmoteDef('anim.nope')).toBeUndefined();
    });

    // ─── the degrade rule (doc 23 §11.1) ───

    describe('anim rows', () => {
        const animRows = EMOTE_REGISTRY.filter(def => def.kind === 'anim');

        it('are all present', () => {
            expect(animRows.length).toBeGreaterThan(0);
        });

        it('end every degrade chain in an animation EVERY sprite has', () => {
            for (const def of animRows) {
                const chain = def.anim!.degradeTo;
                expect(chain.length, def.id).toBeGreaterThan(0);
                expect(UNIVERSAL_ANIMATIONS, def.id).toContain(chain[chain.length - 1]);
            }
        });

        it('names only animations the dump actually has (typo guard)', () => {
            for (const def of animRows) {
                for (const name of [def.anim!.animation, ...def.anim!.degradeTo]) {
                    expect(KNOWN_ANIMATIONS, `${def.id} → ${name}`).toContain(name);
                }
            }
        });

        it('never repeats a name inside one chain', () => {
            for (const def of animRows) {
                const chain = [def.anim!.animation, ...def.anim!.degradeTo];
                expect(new Set(chain).size, def.id).toBe(chain.length);
            }
        });

        it('loops what the body keeps doing, and plays a gesture once (owner 2026-12-06)', () => {
            // The owner's rule: an emote that animates the body (a nap, a
            // dance, a spin) keeps going until the player moves or acts; a
            // one-off gesture stays one-shot. This is the whole table, so a
            // new row has to take a side here.
            const choice = Object.fromEntries(animRows.map(def => [def.id, emoteLoops(def) ? 'loop' : 'once']));
            expect(choice).toEqual({
                'anim.pose': 'once',
                'anim.nap': 'loop',
                'anim.bounce': 'loop',
                'anim.spin': 'loop',
                'anim.nod': 'once',
                'anim.sigh': 'once',
                'anim.sit': 'loop',
                'anim.flinch': 'once',
                'anim.stumble': 'once',
                'anim.stargaze': 'loop',
                'anim.snack': 'loop',
                // Faint is a fall: on repeat it collapses again and again.
                'anim.playdead': 'once',
                'anim.showoff': 'once',
                'anim.shake': 'once',
                'anim.dance': 'loop',
                // One play of the choreography, as the cutscenes play it.
                'anim.little-dance': 'once',
            });
            // A bubble is never a body animation.
            for (const def of EMOTE_REGISTRY.filter(row => row.kind !== 'anim')) expect(emoteLoops(def), def.id).toBe(false);
        });

        it('degrades to the first name the sprite holds', () => {
            const dance = getEmoteDef('anim.dance')!;
            // A Bellossom really dances...
            expect(resolveEmoteAnimation(dance, name => name === 'Dance')).toBe('Dance');
            // ...a Geodude really spins, and neither renders nothing.
            expect(
                resolveEmoteAnimation(dance, name => UNIVERSAL_ANIMATIONS.includes(name)),
            ).toBe('Rotate');
        });

        it('returns null only when the sprite has nothing at all', () => {
            const dance = getEmoteDef('anim.dance')!;
            expect(resolveEmoteAnimation(dance, () => false)).toBeNull();
            // ...which the universal floor makes unreachable for a real sprite:
            for (const def of animRows) {
                const resolved = resolveEmoteAnimation(def, name =>
                    UNIVERSAL_ANIMATIONS.includes(name),
                );
                expect(resolved, def.id).not.toBeNull();
            }
        });

        it('resolves nothing for a row the body has no part in', () => {
            expect(resolveEmoteAnimation(getEmoteDef('emoji.happy')!, () => true)).toBeNull();
        });

        it('moves for every glyph with no sheet of its own, on any body', () => {
            for (const def of EMOTE_REGISTRY.filter(d => d.kind === 'emoji' && !d.sheet)) {
                const moves = resolveEmoteAnimation(def, name => UNIVERSAL_ANIMATIONS.includes(name));
                expect(moves, def.id).not.toBeNull();
                expect(moves, def.id).not.toBe('Idle');
                for (const name of [def.anim!.animation, ...def.anim!.degradeTo]) expect(KNOWN_ANIMATIONS, def.id).toContain(name);
            }
        });
    });

    describe('portrait rows', () => {
        it('name one of the sixteen near-universal emotions', () => {
            for (const def of EMOTE_REGISTRY.filter(d => d.kind === 'portrait')) {
                expect(KNOWN_PORTRAIT_EMOTIONS, def.id).toContain(def.portrait!.emotion);
            }
        });

        it('keeps the fallback emotion in the known set', () => {
            expect(KNOWN_PORTRAIT_EMOTIONS).toContain(PORTRAIT_FALLBACK_EMOTION);
        });
    });

    describe('emoji rows', () => {
        it('name only sheets the CDN manifest carries', () => {
            for (const def of EMOTE_REGISTRY.filter(d => d.kind === 'emoji' && d.sheet)) {
                expect(EMOTE_PARTICLE_SHEETS, def.id).toContain(def.sheet);
            }
        });

        it('carries frame geometry for exactly the nine sheets (the shop preview reads it)', () => {
            expect(Object.keys(EMOTE_PARTICLE_FRAMES).sort()).toEqual([...EMOTE_PARTICLE_SHEETS].sort());
            for (const [sheet, frames] of Object.entries(EMOTE_PARTICLE_FRAMES)) {
                expect(frames.frames, sheet).toBeGreaterThan(0);
                expect(frames.frameW, sheet).toBeGreaterThan(0);
                expect(frames.frameH, sheet).toBeGreaterThan(0);
            }
        });

        it('uses each of the nine PMD sheets at most once', () => {
            const sheets = EMOTE_REGISTRY.map(def => def.sheet).filter(Boolean);
            expect(new Set(sheets).size).toBe(sheets.length);
        });

        it('carries a glyph beside the sheet, so a particle-less surface still speaks', () => {
            for (const def of EMOTE_REGISTRY.filter(d => d.sheet)) {
                expect(def.glyph, def.id).not.toBe('');
            }
        });
    });

    // ─── sources: existing ladders only, no fifth economy (doc 23 §11.4) ───

    describe('sources', () => {
        it('gives a brand-new save six free emotes, inside the wheel', () => {
            const starters = starterEmoteIds();
            expect(starters).toHaveLength(6);
            expect(starters.length).toBeLessThanOrEqual(BALANCE.emoteWheelSlots);
            // The owner's ask, row by row: three plain emoji, Happy and
            // Question, and your own species' Pose.
            expect(starters).toContain('emoji.happy');
            expect(starters).toContain('emoji.question');
            expect(starters).toContain('anim.pose');
            expect(starters.filter(id => id.startsWith('emoji.'))).toHaveLength(5);
        });

        it('prices every shop row off BALANCE and nothing else', () => {
            const rows = shopEmotes();
            expect(rows.length).toBeGreaterThan(0);
            for (const def of rows) {
                const tier = (def.source as { tier: keyof typeof BALANCE.emotePrice }).tier;
                expect(emotePrice(def), def.id).toBe(BALANCE.emotePrice[tier]);
                expect(emotePrice(def), def.id).toBeGreaterThan(0);
            }
            // ...and charges nothing for anything that is not for sale.
            expect(emotePrice(getEmoteDef('anim.pose')!)).toBe(0);
        });

        it('names a real belt on every dojo row', () => {
            for (const def of EMOTE_REGISTRY.filter(d => d.source.kind === 'dojo')) {
                expect(EMOTE_SOURCE_BELTS, def.id).toContain((def.source as { belt: string }).belt);
            }
        });

        it('names a real flower species on every ledger row', () => {
            for (const def of EMOTE_REGISTRY.filter(d => d.source.kind === 'ledger')) {
                expect(EMOTE_SOURCE_SPECIES, def.id).toContain(
                    (def.source as { species: string }).species,
                );
            }
        });

        it('gives every ladder something to give', () => {
            // A player who never opens a shop still collects — the point of
            // hooking three existing tables rather than inventing a fourth.
            expect(beltEmoteIds(['white'])).not.toHaveLength(0);
            expect(fishingEmotes()).not.toHaveLength(0);
            expect(ledgerEmoteIds(['daisy'])).not.toHaveLength(0);
        });

        it('derives belt emotes from held belts only', () => {
            const white = beltEmoteIds(['white']);
            const all = beltEmoteIds([...EMOTE_SOURCE_BELTS]);
            expect(all.length).toBeGreaterThan(white.length);
            for (const id of white) expect(all).toContain(id);
            expect(beltEmoteIds([])).toEqual([]);
            // An unknown belt is not a belt.
            expect(beltEmoteIds(['plaid'])).toEqual([]);
        });

        it('derives ledger emotes from completed species only', () => {
            expect(ledgerEmoteIds([])).toEqual([]);
            expect(ledgerEmoteIds(['sunflower'])).toEqual([]);
            const all = ledgerEmoteIds([...EMOTE_SOURCE_SPECIES]);
            expect(new Set(all).size).toBe(all.length);
        });

        it('round-trips a fishing prize id', () => {
            for (const def of fishingEmotes()) {
                const prizeId = emotePrizeId(def.id);
                expect(prizeId, def.id).toMatch(/^emote-/);
                expect(emoteIdForPrize(prizeId)).toBe(def.id);
                expect(def.costTickets).toBeGreaterThan(0);
            }
            expect(emoteIdForPrize('skin-reed')).toBeNull();
        });

        it('sorts the pond shelf by what it costs', () => {
            const costs = fishingEmotes().map(p => p.costTickets);
            expect([...costs].sort((a, b) => a - b)).toEqual(costs);
        });

        it('gives every row exactly one source', () => {
            // The registry is the single source of truth (doc 23 §11.4) — a
            // shop price and a belt cannot both claim the same emote,
            // because there is only one field to claim it in.
            const kinds = new Set(EMOTE_REGISTRY.map(def => def.source.kind));
            expect([...kinds].sort()).toEqual(['dojo', 'fishing', 'ledger', 'shop', 'starter', 'story']);
        });

        it('earns the little dance at the second Lantern Festival, and never sells it', () => {
            const row = getEmoteDef('anim.little-dance')!;
            expect(row.source).toEqual({ kind: 'story', beat: 'act4.festival' });
            expect(emotePrice(row)).toBe(0);
            expect(shopEmotes().map(def => def.id)).not.toContain(row.id);
            expect(fishingEmotes().map(def => def.id)).not.toContain(row.id);
            expect(starterEmoteIds()).not.toContain(row.id);
        });

        it('derives story emotes from played beats only', () => {
            expect(storyEmoteBeats()).toEqual(['act4.festival']);
            expect(storyEmoteIds([])).toEqual([]);
            expect(storyEmoteIds(['act4.terapagos'])).toEqual([]);
            expect(storyEmoteIds(['act4.festival'])).toEqual(['anim.little-dance']);
        });
    });

    // ─── choreography (doc 71 §15 item 9) ───

    describe('choreography', () => {
        it('names the little dance on its row, and on no other', () => {
            const rows = EMOTE_REGISTRY.filter(def => emoteChoreography(def) !== null);
            expect(rows.map(def => [def.id, emoteChoreography(def)])).toEqual([['anim.little-dance', 'little-dance']]);
        });

        it('degrades to a Hop where a choreography cannot play, a chain every sprite can reach', () => {
            const row = getEmoteDef('anim.little-dance')!;
            expect(row.kind).toBe('anim');
            expect(resolveEmoteAnimation(row, name => UNIVERSAL_ANIMATIONS.includes(name))).toBe('Hop');
            // Walk and Hop, the dance's two animations, are both universal.
            expect(UNIVERSAL_ANIMATIONS).toEqual(expect.arrayContaining(['Walk', 'Hop']));
        });
    });
});
