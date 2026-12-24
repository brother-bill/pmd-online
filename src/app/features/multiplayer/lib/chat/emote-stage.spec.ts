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
        /** A portrait load the spec settles itself (wins over `portrait`). */
        portraitLoad?: () => Promise<string | null>;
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
            options.portraitLoad ??
            (options.portrait === undefined
                ? undefined
                : () => Promise.resolve(options.portrait ?? null)),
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

/** A stub body with `playEmote`/`endEmote`, every call logged in order. */
function emoteBody(calls: string[], timers: Harness['timers'], opts: { reducedMotion?: boolean } = {}): EmoteStage {
    return new EmoteStage({
        driver: () => ({
            facing: 'up-left',
            playNamed: () => void calls.push('playNamed'),
            setIdle: () => void calls.push('setIdle'),
            playEmote: (anim, dir, hold) => void calls.push(`playEmote:${anim}:${dir}:${hold}`),
            endEmote: dir => void calls.push(`endEmote:${dir}`),
        }),
        hasAnimation: () => true,
        bubble: () => undefined,
        delay: (ms, cb) => void timers.push({ ms, cb }),
        reducedMotion: opts.reducedMotion,
    });
}

describe('EmoteStage — anim (doc 23 §11.3)', () => {
    const dance = getEmoteDef('anim.dance')!;
    const nod = getEmoteDef('anim.nod')!;

    it('plays a gesture on a species that has it, then idles', () => {
        const h = harness();
        h.stage.perform('self', nod, 'Nod');
        expect(h.played).toEqual([{ anim: 'Nod', direction: 'left' }]);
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

    it('holds a gesture for the BALANCE duration, and less under reduced motion', () => {
        expect(harness().timers).toHaveLength(0);
        const normal = harness();
        normal.stage.perform('self', nod, 'Nod');
        expect(normal.timers[0].ms).toBe(BALANCE.emoteAnimHoldMs);

        const reduced = harness({ reducedMotion: true });
        reduced.stage.perform('self', nod, 'Nod');
        expect(reduced.timers[0].ms).toBe(BALANCE.emoteAnimReducedMs);
        expect(BALANCE.emoteAnimReducedMs).toBeLessThan(BALANCE.emoteAnimHoldMs);
    });

    it('bubbles the NAME when the scene has no sprite for the speaker', () => {
        // A scene that knows where the speaker stands but has no body to
        // animate: the bubble is what a reader of this map can see.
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

    it('bubbles the glyph when the chain only reaches Idle: a body at rest shows nothing', () => {
        // Azumarill's Sit: no Sit, no Laying, so the chain ends on its rest.
        const h = harness({ hasAnimation: name => ['Idle', 'Walk'].includes(name) });
        h.stage.perform('self', getEmoteDef('anim.sit')!, 'Sit');
        expect(h.played).toEqual([]);
        expect(h.bubbles.map(b => b.text)).toEqual([getEmoteDef('anim.sit')!.glyph]);
    });

    it('plays a gesture through playEmote and ends it through endEmote when the body has them', () => {
        const calls: string[] = [];
        const timers: Harness['timers'] = [];
        emoteBody(calls, timers).perform('self', nod, 'Nod');
        timers.splice(0).forEach(t => t.cb());
        // The body's own facing, not 'down', when it reports no `direction`.
        expect(calls).toEqual([`playEmote:Nod:up-left:${BALANCE.emoteAnimHoldMs}`, 'endEmote:up-left']);
    });

    it('keeps a looping row going until the speaker moves: no timer ends it (owner 2026-12-06)', () => {
        // "Nap emote ends by itself; stay asleep until you move." The body's
        // own walk or next play ends the hold (`PMDAnimationDriver`), so the
        // stage sets no timer at all.
        for (const [id, anim] of [['anim.nap', 'Sleep'], ['anim.dance', 'Dance'], ['anim.spin', 'Rotate']]) {
            const calls: string[] = [];
            const timers: Harness['timers'] = [];
            emoteBody(calls, timers).perform('self', getEmoteDef(id)!, id);
            expect(calls, id).toEqual([`playEmote:${anim}:up-left:until-moved`]);
            expect(timers, id).toEqual([]);
        }
    });

    it("an older gesture's timer does not stand a newer looping emote up", () => {
        const calls: string[] = [];
        const timers: Harness['timers'] = [];
        const stage = emoteBody(calls, timers);
        stage.perform('self', nod, 'Nod');
        stage.perform('self', getEmoteDef('anim.nap')!, 'Nap');
        timers.splice(0).forEach(t => t.cb());
        expect(calls).toEqual([`playEmote:Nod:up-left:${BALANCE.emoteAnimHoldMs}`, 'playEmote:Sleep:up-left:until-moved']);
    });

    it('holds a looping row one short beat under reduced motion, as any other', () => {
        // An endless dance or spin is the motion the setting opts out of, on
        // this screen, whoever performs it.
        const calls: string[] = [];
        const timers: Harness['timers'] = [];
        emoteBody(calls, timers, { reducedMotion: true }).perform('self', dance, 'Dance');
        timers.splice(0).forEach(t => t.cb());
        expect(calls).toEqual([`playEmote:Dance:up-left:${BALANCE.emoteAnimReducedMs}`, 'endEmote:up-left']);
    });

    it('times a looping row like a gesture on a body that cannot hold one', () => {
        // No `playEmote`: one bare play, which nothing would ever end.
        const h = harness();
        h.stage.perform('self', getEmoteDef('anim.nap')!, 'Nap');
        expect(h.played).toEqual([{ anim: 'Sleep', direction: 'left' }]);
        expect(h.timers.map(t => t.ms)).toEqual([BALANCE.emoteAnimHoldMs]);
        h.runTimers();
        expect(h.idled).toEqual(['left']);
    });

    it('fetches a sheet the body has not loaded before playing it, and only the newest emote plays', async () => {
        let loaded = new Set(['Idle', 'Walk']);
        const played: string[] = [];
        const loads: ((value: void) => void)[] = [];
        const stage = new EmoteStage({
            driver: () => ({
                playNamed: anim => void played.push(anim),
                setIdle: () => undefined,
                hasAnimation: anim => loaded.has(anim),
                preloadAnimations: () => new Promise<void>(resolve => void loads.push(resolve)),
            }),
            hasAnimation: () => true,
            bubble: () => undefined,
            delay: () => undefined,
        });
        stage.perform('self', dance, 'Dance');
        stage.perform('self', getEmoteDef('anim.spin')!, 'Spin');
        expect(played, 'nothing plays before its sheet lands').toEqual([]);
        loaded = new Set([...loaded, 'Dance', 'Rotate']);
        loads.forEach(resolve => resolve());
        await new Promise(resolve => setTimeout(resolve));
        expect(played, "the dance was overtaken by the spin").toEqual(['Rotate']);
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
        stage.perform('peer-1', nod, 'Nod');
        present = false;
        expect(() => timers.splice(0).forEach(t => t.cb())).not.toThrow();
    });
});

/**
 * A body that can dance: it holds a frame as an emote and says when that
 * hold has been let go, as `PMDAnimationDriver` does. `walk()` is the
 * player walking off, which lets any hold go.
 */
function dancingBody(log: string[], opts: { loaded?: Set<string> } = {}) {
    let holding = false;
    const body = {
        facing: 'down',
        playNamed: (anim: string, dir: string) => void log.push(`playNamed:${anim}:${dir}`),
        setIdle: (dir: string) => void log.push(`setIdle:${dir}`),
        playEmote: (anim: string, dir: string, hold: unknown) => {
            holding = true;
            log.push(`playEmote:${anim}:${dir}:${String(hold)}`);
        },
        endEmote: (dir: string) => {
            if (!holding) return;
            holding = false;
            log.push(`endEmote:${dir}`);
        },
        holdFrame: (anim: string, dir: string, frame: number, ms?: number) => {
            holding = ms !== undefined;
            log.push(`holdFrame:${anim}:${dir}:${frame}:${ms}`);
            return true;
        },
        get emoteHolding() {
            return holding;
        },
        getWalkFrameCount: () => 4,
        getAnimDurationMs: () => 500,
        hasAnimation: (anim: string) => (opts.loaded ? opts.loaded.has(anim) : true),
        preloadAnimations: (names: readonly string[]) => {
            log.push(`preload:${names.join(',')}`);
            for (const name of names) opts.loaded?.add(name);
            return Promise.resolve();
        },
        walk: () => {
            holding = false;
            log.push('walk');
        },
    } satisfies EmoteDriverLike & { walk(): void };
    return body;
}

/** Let the dance's awaits run, then fire the timers it set, `rounds` times. */
async function dance(timers: Harness['timers'], rounds = 8): Promise<void> {
    for (let i = 0; i < rounds; i++) {
        for (let j = 0; j < 5; j++) await Promise.resolve();
        timers.splice(0).forEach(t => t.cb());
    }
}

describe('EmoteStage — the little dance (doc 71 §15 item 9)', () => {
    const littleDance = getEmoteDef('anim.little-dance')!;
    const step = BALANCE.littleDance.stepMs;

    function stageFor(body: EmoteDriverLike | null, timers: Harness['timers'], opts: { reducedMotion?: boolean; hasAnimation?: (name: string) => boolean } = {}) {
        const bubbles: string[] = [];
        const stage = new EmoteStage({
            driver: () => body,
            hasAnimation: (_id, name) => (opts.hasAnimation ?? (() => true))(name),
            bubble: (_id, text) => void bubbles.push(text),
            delay: (ms, cb) => void timers.push({ ms, cb }),
            reducedMotion: opts.reducedMotion,
        });
        return { stage, bubbles };
    }

    it('plays the cutscenes\' choreography: two held Walk steps, a held Hop, then rest facing the way it faced', async () => {
        const log: string[] = [];
        const timers: Harness['timers'] = [];
        const { stage, bubbles } = stageFor(dancingBody(log), timers);
        stage.perform('self', littleDance, 'Little Dance');
        await dance(timers);
        expect(log).toEqual([
            'preload:Walk,Hop',
            `holdFrame:Walk:left:1:${step}`,
            `holdFrame:Walk:right:3:${step}`,
            `playEmote:Hop:down:${BALANCE.littleDance.hopMaxMs}`,
            'endEmote:down',
            'setIdle:down',
        ]);
        // A body animation, like every anim row: no bubble over it.
        expect(bubbles).toEqual([]);
    });

    it('holds each step as an emote, so the walker idling every frame cannot stand the body up mid-step', async () => {
        const log: string[] = [];
        const timers: Harness['timers'] = [];
        const body = dancingBody(log);
        const { stage } = stageFor(body, timers);
        stage.perform('self', littleDance, 'Little Dance');
        await dance(timers, 0);
        await Promise.resolve();
        expect(log.at(-1)).toBe(`holdFrame:Walk:left:1:${step}`);
        expect(body.emoteHolding).toBe(true);
        expect(timers.map(t => t.ms)).toEqual([step]);
    });

    it('stops where it is when the player walks off', async () => {
        const log: string[] = [];
        const timers: Harness['timers'] = [];
        const body = dancingBody(log);
        const { stage } = stageFor(body, timers);
        stage.perform('self', littleDance, 'Little Dance');
        for (let j = 0; j < 5; j++) await Promise.resolve();
        body.walk();
        await dance(timers);
        expect(log).toEqual(['preload:Walk,Hop', `holdFrame:Walk:left:1:${step}`, 'walk']);
    });

    it('stops when the speaker emotes again, and the newer emote plays', async () => {
        const log: string[] = [];
        const timers: Harness['timers'] = [];
        const { stage } = stageFor(dancingBody(log), timers);
        stage.perform('self', littleDance, 'Little Dance');
        for (let j = 0; j < 5; j++) await Promise.resolve();
        stage.perform('self', getEmoteDef('anim.nap')!, 'Nap');
        await dance(timers);
        expect(log.filter(line => line.startsWith('holdFrame'))).toEqual([`holdFrame:Walk:left:1:${step}`]);
        expect(log).toContain('playEmote:Sleep:down:until-moved');
        expect(log.some(line => line.startsWith('playEmote:Hop'))).toBe(false);
    });

    it('is the two-step alone under reduced motion: no hop', async () => {
        const log: string[] = [];
        const timers: Harness['timers'] = [];
        const { stage } = stageFor(dancingBody(log), timers, { reducedMotion: true });
        stage.perform('self', littleDance, 'Little Dance');
        await dance(timers);
        expect(log.filter(line => line.startsWith('holdFrame'))).toHaveLength(2);
        expect(log.some(line => line.includes('Hop:'))).toBe(false);
        expect(log.slice(-2)).toEqual(['endEmote:down', 'setIdle:down']);
    });

    it('fetches the Hop a town walker has not loaded before it starts', async () => {
        const log: string[] = [];
        const timers: Harness['timers'] = [];
        const { stage } = stageFor(dancingBody(log, { loaded: new Set(['Idle', 'Walk']) }), timers);
        stage.perform('self', littleDance, 'Little Dance');
        expect(log, 'nothing moves before the sheet lands').toEqual(['preload:Hop']);
        await dance(timers);
        expect(log.filter(line => line.startsWith('holdFrame'))).toHaveLength(2);
    });

    it('hops on a body that cannot hold a frame as an emote (the club, an older driver)', () => {
        const h = harness();
        h.stage.perform('self', littleDance, 'Little Dance');
        expect(h.played).toEqual([{ anim: 'Hop', direction: 'left' }]);
        h.runTimers();
        expect(h.idled).toEqual(['left']);
    });

    it('hops on a sprite whose manifest has no Walk to borrow', async () => {
        const log: string[] = [];
        const timers: Harness['timers'] = [];
        const { stage } = stageFor(dancingBody(log), timers, { hasAnimation: name => name !== 'Walk' });
        stage.perform('self', littleDance, 'Little Dance');
        expect(log).toEqual([`playEmote:Hop:down:${BALANCE.emoteAnimHoldMs}`]);
    });

    it('bubbles the name for a speaker this scene has no sprite for', () => {
        const timers: Harness['timers'] = [];
        const { stage, bubbles } = stageFor(null, timers);
        stage.perform('peer-1', littleDance, 'Little Dance');
        expect(bubbles).toEqual(['Little Dance']);
    });
});

describe('EmoteStage — portrait (doc 23 §11.3)', () => {
    const happy = getEmoteDef('portrait.happy')!;

    /** A load the test resolves by hand, to stand in for a first CDN fetch. */
    function deferred(): { load: () => Promise<string | null>; resolve(key: string | null): void; reject(): void } {
        let settle!: (key: string | null) => void;
        let fail!: () => void;
        const promise = new Promise<string | null>((res, rej) => {
            settle = res;
            fail = () => rej(new Error('404'));
        });
        return { load: () => promise, resolve: key => settle(key), reject: () => fail() };
    }

    const flush = async () => {
        for (let i = 0; i < 4; i++) await Promise.resolve();
    };

    it('shows a cached portrait at once, and only the portrait', async () => {
        // Owner 2026-12-02: the glyph flashed up, then the face over it.
        const h = harness({ portrait: 'portrait-0025-Happy' });
        h.stage.perform('self', happy, 'Happy');
        await flush();
        expect(h.bubbles).toEqual([{ speakerId: 'self', text: 'Happy', icon: 'portrait-0025-Happy' }]);
        // The grace timer firing afterwards adds nothing.
        h.runTimers();
        expect(h.bubbles).toHaveLength(1);
    });

    it('an uncached portrait that lands within the grace shows ONE image, never the glyph first', async () => {
        const load = deferred();
        const h = harness({ portraitLoad: load.load });
        h.stage.perform('self', happy, 'Happy');
        await flush();
        // Nothing yet: the bubble waits for the face rather than flash the glyph.
        expect(h.bubbles).toEqual([]);
        expect(h.timers.map(t => t.ms)).toEqual([BALANCE.emotePortraitGraceMs]);
        load.resolve('portrait-0025-Happy');
        await flush();
        h.runTimers();
        expect(h.bubbles).toEqual([{ speakerId: 'self', text: 'Happy', icon: 'portrait-0025-Happy' }]);
    });

    it('a portrait slower than the grace leaves the glyph standing, with no late swap', async () => {
        const load = deferred();
        const h = harness({ portraitLoad: load.load });
        h.stage.perform('self', happy, 'Happy');
        h.runTimers();
        expect(h.bubbles).toEqual([{ speakerId: 'self', text: happy.glyph, icon: undefined }]);
        load.resolve('portrait-0025-Happy');
        await flush();
        expect(h.bubbles).toHaveLength(1);
    });

    it('keeps the glyph bubble when the species has no portrait — at once, not after the grace', async () => {
        const h = harness({ portrait: null });
        h.stage.perform('self', happy, 'Happy');
        await flush();
        expect(h.bubbles).toEqual([{ speakerId: 'self', text: happy.glyph, icon: undefined }]);
        h.runTimers();
        expect(h.bubbles).toHaveLength(1);
    });

    it('falls back to the glyph when the load fails', async () => {
        const load = deferred();
        const h = harness({ portraitLoad: load.load });
        h.stage.perform('self', happy, 'Happy');
        load.reject();
        await flush();
        h.runTimers();
        expect(h.bubbles).toEqual([{ speakerId: 'self', text: happy.glyph, icon: undefined }]);
    });

    it("a speaker's newer emote is not overwritten by the older one's late portrait", async () => {
        const load = deferred();
        const h = harness({ portraitLoad: load.load });
        h.stage.perform('self', happy, 'Happy');
        h.stage.perform('self', getEmoteDef('emoji.happy')!, 'Happy');
        load.resolve('portrait-0025-Happy');
        await flush();
        h.timers.splice(0).filter(t => t.ms === BALANCE.emotePortraitGraceMs).forEach(t => t.cb());
        expect(h.bubbles.map(b => b.icon)).toEqual([undefined]);
        expect(h.bubbles[0].text).toBe(getEmoteDef('emoji.happy')!.glyph);
    });

    it('waits the same under reduced motion: a timer, no added animation', async () => {
        const load = deferred();
        const h = harness({ portraitLoad: load.load, reducedMotion: true });
        h.stage.perform('self', happy, 'Happy');
        expect(h.bubbles).toEqual([]);
        load.resolve('portrait-0025-Happy');
        await flush();
        expect(h.bubbles).toHaveLength(1);
        expect(h.played).toEqual([]);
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

    it('has the body act a plain glyph out under the one bubble, and rest after', () => {
        const h = harness();
        const zzz = getEmoteDef('emoji.zzz')!;
        h.stage.perform('self', zzz, 'Zzz');
        expect(h.bubbles.map(b => b.text)).toEqual([zzz.glyph]);
        expect(h.played.map(p => p.anim)).toEqual(['Sleep']);
        expect(h.timers.map(t => t.ms)).toEqual([BALANCE.emoteAnimHoldMs]);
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
        for (const id of ['anim.dance', 'anim.pose', 'anim.little-dance', 'portrait.sad', 'emoji.happy', 'emoji.note']) {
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

describe('EmoteStage — the accent sound (doc 71 §15 item 15)', () => {
    function accented(accent: (speakerId: string) => string | null, extra: Partial<EmoteStageHooks> = {}) {
        const sounds: string[] = [];
        const bubbles: string[] = [];
        const timers: (() => void)[] = [];
        const stage = new EmoteStage({
            driver: () => ({
                direction: 'down',
                playNamed: () => undefined,
                setIdle: () => undefined,
                playEmote: () => undefined,
                endEmote: () => undefined,
            }),
            hasAnimation: () => true,
            bubble: (_id, text) => void bubbles.push(text),
            delay: (_ms, cb) => void timers.push(cb),
            accentSfx: accent,
            playSfx: key => void sounds.push(key),
            ...extra,
        });
        return { stage, sounds, bubbles, timers };
    }

    it('rings once as an emote starts, for every kind', () => {
        const h = accented(id => (id === 'self' ? 'EVT_Bell' : null));
        h.stage.perform('self', getEmoteDef('anim.nod')!, 'Nod');
        h.stage.perform('self', getEmoteDef('emoji.happy')!, 'Happy');
        h.stage.perform('self', getEmoteDef('portrait.happy')!, 'Happy');
        expect(h.sounds).toEqual(['EVT_Bell', 'EVT_Bell', 'EVT_Bell']);
    });

    it('rings once for a looping row, never again on its repeats or its end', () => {
        const h = accented(() => 'EVT_Bell');
        h.stage.perform('self', getEmoteDef('anim.dance')!, 'Dance');
        h.timers.splice(0).forEach(cb => cb());
        expect(h.sounds).toEqual(['EVT_Bell']);
    });

    it('rings for nobody the scene names no sound for', () => {
        const h = accented(id => (id === 'self' ? 'EVT_Bell' : null));
        h.stage.perform('peer-1', getEmoteDef('emoji.happy')!, 'Happy');
        expect(h.sounds).toEqual([]);
        expect(h.bubbles).toEqual([getEmoteDef('emoji.happy')!.glyph]);
    });

    it('a sound that throws leaves the emote as it was', () => {
        const h = accented(() => 'EVT_Bell', {
            playSfx: () => {
                throw new Error('no audio context');
            },
        });
        h.stage.perform('self', getEmoteDef('emoji.happy')!, 'Happy');
        // The glyph, not the last-resort name bubble.
        expect(h.bubbles).toEqual([getEmoteDef('emoji.happy')!.glyph]);
    });

    it('a scene with no player asks nothing', () => {
        const accent = vi.fn(() => 'EVT_Bell');
        const h = accented(accent, { playSfx: undefined });
        h.stage.perform('self', getEmoteDef('emoji.happy')!, 'Happy');
        expect(accent).not.toHaveBeenCalled();
    });
});
