import { EmoteStage } from './emote-stage';
import type { EmoteDriverLike, EmoteStageHooks } from './emote-stage';
import { getEmoteDef } from '../../config/emote-registry';
import { BALANCE } from '../../config/balance.config';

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
    /** Ends the n-th particle played: `true` completes it, `false` fails it. */
    endParticle(n: number, ok?: boolean): Promise<void>;
    timers: { ms: number; cb: () => void }[];
    runTimers(): void;
    /** Stands in for ChatBubbleManager.revision — bump it to "say" something. */
    revision: { value: number };
}

function harness(
    options: {
        hasAnimation?: (name: string) => boolean;
        noDriver?: boolean;
        portrait?: string | null;
        reducedMotion?: boolean;
        /** The scene has no sprite to play a particle on. */
        noParticleHead?: boolean;
    } = {},
): Harness {
    const bubbles: Harness['bubbles'] = [];
    const played: Harness['played'] = [];
    const idled: string[] = [];
    const particles: string[] = [];
    const timers: Harness['timers'] = [];
    const ends: { resolve(): void; reject(): void }[] = [];
    const revision = { value: 0 };

    const driver: EmoteDriverLike = {
        direction: 'left',
        playNamed: (anim, direction) => void played.push({ anim, direction }),
        setIdle: direction => void idled.push(direction),
    };

    const hooks: EmoteStageHooks = {
        driver: () => (options.noDriver ? null : driver),
        // Default: a "full sheet" species — it has everything in the sample.
        hasAnimation: (_id, name) => (options.hasAnimation ?? (() => true))(name),
        bubble: (speakerId, text, icon) => void bubbles.push({ speakerId, text, icon }),
        loadPortrait:
            options.portrait === undefined
                ? undefined
                : () => Promise.resolve(options.portrait ?? null),
        playParticle: (_id, sheet) => {
            if (options.noParticleHead) return null;
            particles.push(sheet);
            return new Promise<void>((resolve, reject) => ends.push({ resolve, reject }));
        },
        bubbleRevision: () => revision.value,
        delay: (ms, cb) => void timers.push({ ms, cb }),
        reducedMotion: options.reducedMotion,
    };

    return {
        stage: new EmoteStage(hooks),
        bubbles,
        played,
        idled,
        particles,
        async endParticle(n, ok = true) {
            if (ok) ends[n].resolve();
            else ends[n].reject();
            // Let the settled promise's handlers run.
            await Promise.resolve();
            await Promise.resolve();
        },
        timers,
        runTimers: () => timers.splice(0).forEach(t => t.cb()),
        revision,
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

    it('plays the PMD particle FIRST, then bubbles the glyph — never one or the other', async () => {
        // Both are drawn over the head; shown together they overlap (owner
        // 2026-09-29 chose to sequence them).
        const h = harness();
        h.stage.perform('self', pmd, 'Happy');
        expect(h.particles).toEqual([pmd.sheet]);
        expect(h.bubbles).toEqual([]);

        await h.endParticle(0);
        expect(h.bubbles).toEqual([{ speakerId: 'self', text: pmd.glyph, icon: undefined }]);
        // The fallback timer that fires later does not bubble it twice.
        h.runTimers();
        expect(h.bubbles).toHaveLength(1);
    });

    it('bubbles at once when the particle fails to play', async () => {
        const h = harness();
        h.stage.perform('self', pmd, 'Happy');
        await h.endParticle(0, false);
        expect(h.bubbles.map(b => b.text)).toEqual([pmd.glyph]);
    });

    it('bubbles at once when there is no sprite to play it on', () => {
        const h = harness({ noParticleHead: true });
        h.stage.perform('self', pmd, 'Happy');
        expect(h.bubbles.map(b => b.text)).toEqual([pmd.glyph]);
    });

    it('never holds the glyph longer than the BALANCE bound', () => {
        // A sheet still loading, or a sprite a teardown took before it could
        // report its end: the glyph goes up on the timer instead.
        const h = harness();
        h.stage.perform('self', pmd, 'Happy');
        expect(h.timers.map(t => t.ms)).toEqual([BALANCE.emoteParticleBubbleMaxWaitMs]);
        expect(BALANCE.emoteParticleBubbleMaxWaitMs).toBeGreaterThanOrEqual(800); // Exclaim: 24 frames at 30 fps
        h.runTimers();
        expect(h.bubbles.map(b => b.text)).toEqual([pmd.glyph]);
    });

    it('stands down if the speaker said something while the particle played', async () => {
        // A chat line that went up in the meantime is the newer thing.
        const h = harness();
        h.stage.perform('self', pmd, 'Happy');
        h.revision.value++;
        await h.endParticle(0);
        h.runTimers();
        expect(h.bubbles).toEqual([]);
    });

    it("lets a second emote's glyph win over a slow first particle", async () => {
        const h = harness();
        const sweat = getEmoteDef('emoji.sweatdrop')!;
        h.stage.perform('self', pmd, 'Happy');
        h.stage.perform('self', sweat, 'Sweatdrop');
        await h.endParticle(1);
        await h.endParticle(0);
        expect(h.bubbles.map(b => b.text)).toEqual([sweat.glyph]);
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
