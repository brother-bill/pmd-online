import { EmoteStage } from './emote-stage';
import type { EmoteDriverLike, EmoteStageHooks } from './emote-stage';
import { getEmoteDef } from '../../../../shared/config/emotes/emote-registry';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * Performing the three kinds (doc 23 §11.3), against a stub scene.
 *
 * The invariant every case here is really checking: **every path ends in
 * something visible.** An emote that resolves to nothing is indistinguishable
 * from a dropped message, and the player just pressed a button.
 */

interface Harness {
    stage: EmoteStage;
    bubbles: { speakerId: string; text: string; icon?: string }[];
    played: { anim: string; direction: string }[];
    idled: string[];
    particles: string[];
    timers: { ms: number; cb: () => void }[];
    runTimers(): void;
    /** Every hook call in order — bubbles as `bubble:<text>`, particles as `particle:<sheet>`. */
    calls: string[];
}

function harness(
    options: {
        hasAnimation?: (name: string) => boolean;
        noDriver?: boolean;
        portrait?: string | null;
        reducedMotion?: boolean;
    } = {},
): Harness {
    const bubbles: Harness['bubbles'] = [];
    const played: Harness['played'] = [];
    const idled: string[] = [];
    const particles: string[] = [];
    const timers: Harness['timers'] = [];
    const calls: string[] = [];

    const driver: EmoteDriverLike = {
        direction: 'left',
        playNamed: (anim, direction) => void played.push({ anim, direction }),
        setIdle: direction => void idled.push(direction),
    };

    const hooks: EmoteStageHooks = {
        driver: () => (options.noDriver ? null : driver),
        // Default: a "full sheet" species — it has everything in the sample.
        hasAnimation: (_id, name) => (options.hasAnimation ?? (() => true))(name),
        bubble: (speakerId, text, icon) => {
            calls.push(`bubble:${text}`);
            bubbles.push({ speakerId, text, icon });
        },
        loadPortrait:
            options.portrait === undefined
                ? undefined
                : () => Promise.resolve(options.portrait ?? null),
        playParticle: (_id, sheet) => {
            calls.push(`particle:${sheet}`);
            particles.push(sheet);
        },
        delay: (ms, cb) => void timers.push({ ms, cb }),
        reducedMotion: options.reducedMotion,
    };

    return {
        stage: new EmoteStage(hooks),
        bubbles,
        played,
        idled,
        particles,
        timers,
        runTimers: () => timers.splice(0).forEach(t => t.cb()),
        calls,
    };
}

describe('EmoteStage — anim (doc 23 §11.3)', () => {
    const dance = getEmoteDef('anim.dance')!;

    it('plays the row animation on a species that has it, then idles', () => {
        const h = harness();
        h.stage.perform('self', dance, 'Dance');
        expect(h.played).toEqual([{ anim: 'Dance', direction: 'left' }]);
        expect(h.idled).toEqual([]);
        h.runTimers();
        expect(h.idled).toEqual(['left']);
    });

    it('degrades down the chain for a species that lacks it', () => {
        // The Geodude case: only the universal ten.
        const h = harness({ hasAnimation: name => ['Idle', 'Rotate', 'Walk'].includes(name) });
        h.stage.perform('self', dance, 'Dance');
        expect(h.played).toEqual([{ anim: 'Rotate', direction: 'left' }]);
    });

    it('holds for the BALANCE duration, and less under reduced motion', () => {
        expect(harness().timers).toHaveLength(0);
        const normal = harness();
        normal.stage.perform('self', dance, 'Dance');
        expect(normal.timers[0].ms).toBe(BALANCE.emoteAnimHoldMs);

        const reduced = harness({ reducedMotion: true });
        reduced.stage.perform('self', dance, 'Dance');
        expect(reduced.timers[0].ms).toBe(BALANCE.emoteAnimReducedMs);
        expect(BALANCE.emoteAnimReducedMs).toBeLessThan(BALANCE.emoteAnimHoldMs);
    });

    it('bubbles the NAME when the scene has no sprite for the speaker', () => {
        // A peer mid-dungeon while we are in the square: the log already has
        // the line, and the bubble is what a reader of this map can see.
        const h = harness({ noDriver: true });
        h.stage.perform('peer-1', dance, 'Dance');
        expect(h.played).toEqual([]);
        expect(h.bubbles).toEqual([{ speakerId: 'peer-1', text: 'Dance', icon: undefined }]);
    });

    it('bubbles the glyph when a sprite holds none of the chain', () => {
        const h = harness({ hasAnimation: () => false });
        h.stage.perform('self', dance, 'Dance');
        expect(h.played).toEqual([]);
        expect(h.bubbles[0].text).toBe(dance.glyph);
    });

    it('does not idle a speaker who left while the emote played', () => {
        // Idling a destroyed sprite is the classic scene-teardown crash.
        const bubbles: Harness['bubbles'] = [];
        const timers: Harness['timers'] = [];
        let present = true;
        const stage = new EmoteStage({
            driver: () =>
                present
                    ? { direction: 'up', playNamed: () => undefined, setIdle: () => undefined }
                    : null,
            hasAnimation: () => true,
            bubble: (speakerId, text) => void bubbles.push({ speakerId, text }),
            delay: (ms, cb) => void timers.push({ ms, cb }),
        });
        stage.perform('peer-1', dance, 'Dance');
        present = false;
        expect(() => timers.splice(0).forEach(t => t.cb())).not.toThrow();
    });
});

describe('EmoteStage — portrait (doc 23 §11.3)', () => {
    const happy = getEmoteDef('portrait.happy')!;

    it('bubbles the glyph FIRST, then replaces it with the portrait', async () => {
        // An emote that appears half a second after the button reads as lag.
        const h = harness({ portrait: 'portrait-0025-Happy' });
        h.stage.perform('self', happy, 'Happy');
        expect(h.bubbles).toHaveLength(1);
        expect(h.bubbles[0].text).toBe(happy.glyph);
        await Promise.resolve();
        await Promise.resolve();
        expect(h.bubbles).toHaveLength(2);
        expect(h.bubbles[1].icon).toBe('portrait-0025-Happy');
    });

    it('keeps the glyph bubble when the species has no portrait', async () => {
        const h = harness({ portrait: null });
        h.stage.perform('self', happy, 'Happy');
        await Promise.resolve();
        await Promise.resolve();
        expect(h.bubbles).toHaveLength(1);
        expect(h.bubbles[0].text).toBe(happy.glyph);
    });

    it('still bubbles when the scene cannot load portraits at all', () => {
        const h = harness(); // no loadPortrait hook
        h.stage.perform('self', happy, 'Happy');
        expect(h.bubbles[0].text).toBe(happy.glyph);
    });
});

describe('EmoteStage — emoji (doc 23 §11.3)', () => {
    const pmd = getEmoteDef('emoji.happy')!;

    it('bubbles the glyph AND plays the PMD particle together, never one or the other', () => {
        // Owner 2026-09-29: shown at the same time, the particle drawn clear
        // of the bubble (placeEmoteParticle) — not held back until it ends.
        const h = harness();
        h.stage.perform('self', pmd, 'Happy');
        expect(h.bubbles).toEqual([{ speakerId: 'self', text: pmd.glyph, icon: undefined }]);
        expect(h.particles).toEqual([pmd.sheet]);
        // Nothing is deferred: no timer stands between the two.
        expect(h.timers).toEqual([]);
    });

    it('puts the glyph up FIRST, so the particle has a bubble to clear', () => {
        const h = harness();
        h.stage.perform('self', pmd, 'Happy');
        expect(h.calls).toEqual([`bubble:${pmd.glyph}`, `particle:${pmd.sheet}`]);
    });

    it('bubbles a plain glyph row with no particle', () => {
        const h = harness();
        const plain = getEmoteDef('emoji.heart')!;
        h.stage.perform('self', plain, 'Heart');
        expect(h.bubbles[0].text).toBe(plain.glyph);
        expect(h.particles).toEqual([]);
    });

    it('still bubbles on a surface with no particle layer', () => {
        const bubbles: Harness['bubbles'] = [];
        const stage = new EmoteStage({
            driver: () => null,
            hasAnimation: () => true,
            bubble: (speakerId, text) => void bubbles.push({ speakerId, text }),
            delay: () => undefined,
        });
        stage.perform('self', getEmoteDef('emoji.happy')!, 'Happy');
        expect(bubbles).toHaveLength(1);
    });
});

describe('EmoteStage — the one invariant', () => {
    it('leaves something visible for EVERY row, on the worst possible scene', () => {
        // No driver, no animations, no portraits, no particles.
        for (const id of ['anim.dance', 'anim.pose', 'portrait.sad', 'emoji.happy', 'emoji.note']) {
            const bubbles: Harness['bubbles'] = [];
            const stage = new EmoteStage({
                driver: () => null,
                hasAnimation: () => false,
                bubble: (speakerId, text) => void bubbles.push({ speakerId, text }),
                delay: () => undefined,
            });
            stage.perform('self', getEmoteDef(id)!, 'Some Emote');
            expect(bubbles.length, id).toBeGreaterThan(0);
            expect(bubbles[0].text, id).not.toBe('');
        }
    });

    it('never throws out of perform, whatever the scene does', () => {
        const stage = new EmoteStage({
            driver: () => {
                throw new Error('scene is mid-teardown');
            },
            hasAnimation: () => true,
            bubble: () => undefined,
            delay: () => undefined,
        });
        expect(() => stage.perform('self', getEmoteDef('anim.dance')!, 'Dance')).not.toThrow();
    });
});
