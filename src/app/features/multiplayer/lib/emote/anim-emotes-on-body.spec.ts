import { EventEmitter } from 'node:events';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../../../core/services/asset.service';
import { HubWorldPlayer } from '../../../../core/scenes/hub-props/HubWorldPlayer';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EMOTE_REGISTRY, emoteChoreography, emoteLoops, getEmoteDef } from '../../../../shared/config/emotes/emote-registry';
import type { EmoteDef } from '../../../../shared/config/emotes/emote-registry';
import { HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import type { FakeSprite } from '../../../../../testing/phaser-scene.fake';
import { EmoteStage } from '../chat/emote-stage';

/**
 * Every `anim()` emote, played on a real body (owner 2026-12-03: "when I Nap
 * it just types it in the chat, but it doesn't use the sleep animation for my
 * pokemon azumarill").
 *
 * Two things lost the animation, and these pin both, for every row:
 *
 * - **The walker re-idled over it.** `HubWorldPlayer.update` calls `setIdle`
 *   on every frame it stands still (the dungeon leader's `setIdleFrame` does
 *   the same), and `EmoteStage` played the emote with a bare `playNamed`, so
 *   the next frame put Idle back. No `anim` row was ever seen on the
 *   player's own body. `PMDAnimationDriver.playEmote` now holds it.
 * - **The sheet was not loaded.** A town walker loads `HUB_PLAYER_ANIMATIONS`
 *   (Idle, Walk, Attack, Shoot, Charge) and a ghost `HUB_NPC_ANIMATIONS`;
 *   none of the emote animations is in either. The driver played its
 *   stand-in, Idle, while it fetched the sheet, so a peer's first nap of the
 *   session showed nothing either. `EmoteStage` now fetches it first.
 *
 * And a third, which the chat line used to hide: a chain that bottoms out at
 * Idle (Azumarill has no Nod, Sit, Laying, LookUp, Eat or DeepBreath) plays
 * nothing anyone can see, so it bubbles the glyph instead.
 *
 * The species are real: each list is the default variant's animations in
 * `assets.tahatime.com/sprites/<dex>/manifest.json`, read 2026-12-03.
 * Azumarill is the owner's; Pikachu has a full sheet (every first choice but
 * Appeal, Shake and Dance); Geodude has the ten universal animations and two
 * more, so most rows walk their chain down to the fallback.
 */
const SPECIES = [
    {
        id: '0184',
        name: 'Azumarill',
        anims: ['Attack', 'Charge', 'Double', 'Hop', 'Hurt', 'Idle', 'Rotate', 'Shoot', 'Sleep', 'Swing', 'Twirl', 'Walk'],
    },
    {
        id: '0025',
        name: 'Pikachu',
        anims: [
            'Attack', 'Charge', 'Cringe', 'DeepBreath', 'Double', 'Eat', 'EventSleep', 'Faint', 'Float', 'Head',
            'HitGround', 'Hop', 'Hurt', 'Idle', 'Laying', 'LeapForth', 'LookUp', 'LostBalance', 'Nod', 'Pain', 'Pose',
            'Pull', 'QuickStrike', 'Rotate', 'Shock', 'Shoot', 'Sink', 'Sit', 'Sleep', 'Swing', 'Trip', 'Tumble',
            'TumbleBack', 'Wake', 'Walk',
        ],
    },
    {
        id: '0074',
        name: 'Geodude',
        anims: ['Attack', 'Charge', 'Double', 'Hop', 'Hurt', 'Idle', 'Punch', 'Rotate', 'Shoot', 'Sleep', 'Swing', 'Walk'],
    },
] as const;

type Species = (typeof SPECIES)[number];

/**
 * The rows that play one animation. A choreography row (the little dance)
 * has its own tests at the end of this file: what it shows is a sequence,
 * not one name.
 */
const ANIM_EMOTES = EMOTE_REGISTRY.filter(def => def.kind === 'anim' && emoteChoreography(def) === null);

/**
 * Phaser's `anims.pause(frame)`, which the stock fake sprite lacks: it stops
 * the clock on that frame (`PMDAnimationDriver.holdFrame`, the little dance).
 */
function withPause<T extends object>(sprite: T): T {
    const target = sprite as unknown as FakeSprite & { anims: { pause?: (frame?: unknown) => unknown; pausedAt?: unknown } };
    target.anims.pause = (frame?: unknown) => {
        target.anims.isPlaying = false;
        target.anims.pausedAt = frame;
        return target;
    };
    return sprite;
}

/** The chain's first animation the species has: what the emote must show. */
function expectedAnimation(def: EmoteDef, species: Species): string {
    const has = new Set<string>(species.anims);
    return [def.anim!.animation, ...def.anim!.degradeTo].find(name => has.has(name))!;
}

/** Let the on-demand sheet load and the stage's `then` run. */
async function settle(): Promise<void> {
    for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setTimeout(resolve));
}

/** A stage over one body, with its timers and bubbles in the spec's hands. */
function stageFor(driver: () => PMDAnimationDriver | undefined) {
    const timers: { ms: number; cb: () => void }[] = [];
    const bubbles: string[] = [];
    const stage = new EmoteStage({
        // The hooks `SceneChatLayer` hands the stage for a body.
        driver: () => driver() ?? null,
        hasAnimation: (_id, name) => driver()?.hasAnimationInManifest(name) ?? false,
        bubble: (_id, text) => void bubbles.push(text),
        delay: (ms, cb) => void timers.push({ ms, cb }),
    });
    return { stage, timers, bubbles, runTimers: () => timers.splice(0).forEach(timer => timer.cb()) };
}

/** The town walker, as `HubWorldPlayer.spec.ts` mounts it, for one species. */
async function walker(species: Species) {
    TestBed.configureTestingModule({
        providers: [{ provide: AssetService, useValue: { getAssetUrl: (url: string) => url } }],
    });
    const fake = fakePhaserScene(makeSpriteManifest(species.anims, { id: species.id, name: species.name }));
    const events = new EventEmitter().setMaxListeners(0);
    const key = Object.assign(new EventEmitter(), { isDown: false });
    const addSprite = fake.scene.add.sprite;
    fake.scene.add.sprite = ((...args: Parameters<typeof addSprite>) =>
        // The walker's update retires a body whose frame has no source.
        withPause(Object.assign(addSprite(...args), { frame: { source: {}, data: {} } }))) as typeof addSprite;
    Object.assign(fake.scene, {
        events,
        input: { keyboard: { createCursorKeys: () => ({ up: key, down: key, left: key, right: key }), addKey: () => key } },
        physics: {
            add: {
                existing: (sprite: object) =>
                    Object.assign(sprite, {
                        body: { setSize: vi.fn(), setOffset: vi.fn(), setCollideWorldBounds: vi.fn(), setVelocity: vi.fn() },
                    }),
            },
        },
    });
    fake.coldManifest();
    fake.deferLoads(false);
    const player = TestBed.runInInjectionContext(
        () => new HubWorldPlayer(fake.scene as Scene, 0, 0, species.id, HUB_PLAYER_ANIMATIONS),
    );
    await player.ready;
    const frame = () => void events.emit('update');
    return { fake, player, key, frame };
}

/** A peer's ghost: a bare driver on the ghost's set, with nothing re-idling it. */
async function ghost(species: Species) {
    const fake = fakePhaserScene(makeSpriteManifest(species.anims, { id: species.id, name: species.name }));
    const addSprite = fake.scene.add.sprite;
    fake.scene.add.sprite = ((...args: Parameters<typeof addSprite>) => withPause(addSprite(...args))) as typeof addSprite;
    const manager = new PokemonSpriteManager(fake.scene, species.id, { animations: HUB_NPC_ANIMATIONS });
    await manager.loadStandalone();
    const driver = new PMDAnimationDriver(fake.scene, manager);
    driver.initSprites(0, 0);
    driver.setIdle('left');
    return { fake, driver };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('every anim() emote on the local walker (owner 2026-12-03)', () => {
    for (const species of SPECIES) {
        describe(species.name, () => {
            for (const def of ANIM_EMOTES) {
                const expected = expectedAnimation(def, species);
                const label = expected === 'Idle' ? 'bubbles its glyph (the chain only reaches Idle)' : `plays ${expected} and holds it`;
                it(`${def.id}: ${label}`, async () => {
                    const { player, frame } = await walker(species);
                    const { stage, bubbles, timers, runTimers } = stageFor(() => player.driver);
                    frame();
                    expect(player.driver!.shownAnimation).toBe('Idle');

                    stage.perform('self', def, def.id);
                    await settle();
                    // Frames of standing still: the walker idles on every one.
                    frame();
                    frame();

                    if (expected === 'Idle') {
                        expect(bubbles, 'a body at rest shows nothing, so the glyph does').toEqual([def.glyph]);
                        expect(player.driver!.shownAnimation).toBe('Idle');
                        return;
                    }
                    expect(bubbles).toEqual([]);
                    expect(player.driver!.shownAnimation, 'the emote survives the walker standing still').toBe(expected);
                    if (emoteLoops(def)) {
                        // Owner 2026-12-06: it goes on until the player moves.
                        expect(timers, 'nothing ends a looping emote on a timer').toEqual([]);
                        const body = player.sprite as unknown as FakeSprite;
                        expect(body.playConfig, 'on repeat, whether or not it loops on its own').toMatchObject({ repeat: -1 });
                        for (let i = 0; i < 10; i++) frame();
                        expect(player.driver!.shownAnimation).toBe(expected);
                        return;
                    }
                    expect(timers.map(timer => timer.ms)).toEqual([BALANCE.emoteAnimHoldMs]);

                    // The hold ends on the stage's timer, and the body rests.
                    runTimers();
                    frame();
                    expect(player.driver!.shownAnimation).toBe('Idle');
                });
            }
        });
    }

    it('chooses the first choice where the species has it, and walks the chain where it does not', () => {
        const nap = ANIM_EMOTES.find(def => def.id === 'anim.nap')!;
        const sit = ANIM_EMOTES.find(def => def.id === 'anim.sit')!;
        const [azumarill, pikachu] = SPECIES;
        expect(expectedAnimation(nap, azumarill), "the owner's own case").toBe('Sleep');
        expect(expectedAnimation(sit, pikachu)).toBe('Sit');
        expect(expectedAnimation(sit, azumarill)).toBe('Idle');
        // Every row reaches something on every species: no chain runs dry.
        for (const species of SPECIES) for (const def of ANIM_EMOTES) expect(expectedAnimation(def, species)).toBeTruthy();
    });

    it('walking off ends the emote at once', async () => {
        const { player, key, frame } = await walker(SPECIES[0]);
        const { stage } = stageFor(() => player.driver);
        stage.perform('self', ANIM_EMOTES.find(def => def.id === 'anim.nap')!, 'Nap');
        await settle();
        frame();
        expect(player.driver!.shownAnimation).toBe('Sleep');

        key.isDown = true;
        frame();
        expect(player.driver!.shownAnimation).toBe('Walk');
        key.isDown = false;
        frame();
        expect(player.driver!.shownAnimation, 'standing again is resting, not napping').toBe('Idle');
    });

    it('a one-shot that finishes returns to rest on its own, before the hold is up', async () => {
        const { player, frame } = await walker(SPECIES[0]);
        const { stage, timers } = stageFor(() => player.driver);
        // Azumarill has no Pose: its Show Off is a Swing.
        stage.perform('self', ANIM_EMOTES.find(def => def.id === 'anim.pose')!, 'Pose');
        await settle();
        frame();
        expect(player.driver!.shownAnimation).toBe('Swing');

        // Phaser ends a one-shot by stopping on its last frame; the next
        // frame of standing still rests the body, the hold notwithstanding.
        const body = player.sprite as unknown as FakeSprite;
        body.anims.isPlaying = false;
        frame();
        expect(player.driver!.shownAnimation).toBe('Idle');
        expect(timers, 'the hold timer is still pending, and harmless').toHaveLength(1);
    });

    it('draws every frame of the gesture, however slow the device; an attack keeps Phaser\'s catch-up', async () => {
        // The game clock runs in wall time, so on a device drawing a frame
        // every 400ms Phaser's catch-up ran a 0.35s Pose to its end inside
        // one step, and the walker stood the body up before it was drawn
        // (e2e nightly run 47459928541). An emote's play turns the catch-up
        // off for that play alone.
        const { player, frame } = await walker(SPECIES[1]);
        const { stage } = stageFor(() => player.driver);
        stage.perform('self', ANIM_EMOTES.find(def => def.id === 'anim.pose')!, 'Show Off');
        await settle();
        frame();
        const body = player.sprite as unknown as FakeSprite;
        expect(player.driver!.shownAnimation).toBe('Pose');
        expect(body.playConfig).toMatchObject({ skipMissedFrames: false });

        player.driver!.playNamed('Attack', 'down');
        expect(body.playConfig?.skipMissedFrames, 'a play that is not an emote is left as it was').toBeUndefined();
    });

    it("an older emote's timer does not cut a newer one short", async () => {
        const { player, frame } = await walker(SPECIES[1]);
        const { stage, timers } = stageFor(() => player.driver);
        stage.perform('self', ANIM_EMOTES.find(def => def.id === 'anim.nod')!, 'Nod');
        await settle();
        stage.perform('self', ANIM_EMOTES.find(def => def.id === 'anim.nap')!, 'Nap');
        await settle();
        frame();
        expect(player.driver!.shownAnimation).toBe('Sleep');

        expect(timers, "only the nod's: a nap has none").toHaveLength(1);
        timers.shift()!.cb();
        frame();
        expect(player.driver!.shownAnimation).toBe('Sleep');
    });

    it('a looping emote ends when the player acts: any other play wakes the body', async () => {
        const { player, frame } = await walker(SPECIES[1]);
        const { stage } = stageFor(() => player.driver);
        stage.perform('self', ANIM_EMOTES.find(def => def.id === 'anim.dance')!, 'Dance');
        await settle();
        frame();
        // Pikachu has no Dance or Twirl: its dance is a spin, on repeat.
        expect(player.driver!.shownAnimation).toBe('Rotate');

        // A swing (the town's action key) is a play like any other.
        player.driver!.playNamed('Attack', 'down');
        expect(player.driver!.shownAnimation).toBe('Attack');
        const body = player.sprite as unknown as FakeSprite;
        body.anims.isPlaying = false;
        frame();
        expect(player.driver!.shownAnimation, 'and after it, the body rests: the dance is over').toBe('Idle');
    });
});

describe("every anim() emote on a peer's ghost (what other players see)", () => {
    for (const species of SPECIES) {
        it(`${species.name}: each row shows on its first use, with the sheet fetched first`, async () => {
            const { fake, driver } = await ghost(species);
            const { stage, bubbles, runTimers } = stageFor(() => driver);
            for (const def of ANIM_EMOTES) {
                const expected = expectedAnimation(def, species);
                bubbles.length = 0;
                stage.perform('peer-a', def, def.id);
                await settle();
                if (expected === 'Idle') {
                    expect(bubbles, def.id).toEqual([def.glyph]);
                } else {
                    expect(driver.shownAnimation, def.id).toBe(expected);
                    expect(fake.loadedAnimNames(), `${def.id} fetched its own sheet`).toContain(expected);
                }
                runTimers();
                if (emoteLoops(def) && expected !== 'Idle') {
                    // Other players see it go on until this peer walks off.
                    expect(driver.shownAnimation, `${def.id} goes on`).toBe(expected);
                    driver.playWalk('left');
                    driver.setIdle('left');
                }
                expect(driver.shownAnimation, `${def.id} rests after`).toBe('Idle');
            }
        });
    }

    it('bubbles the glyph when the sheet never lands, rather than resting in place', async () => {
        const { driver } = await ghost(SPECIES[0]);
        const nap = ANIM_EMOTES.find(def => def.id === 'anim.nap')!;
        // The fetch settles with nothing loaded: a 404 or a timeout.
        const load = vi.spyOn(driver, 'preloadAnimations').mockResolvedValue(undefined);
        const { stage, bubbles } = stageFor(() => driver);
        stage.perform('peer-a', nap, 'Nap');
        await settle();
        expect(load).toHaveBeenCalledWith(['Sleep']);
        expect(bubbles).toEqual([nap.glyph]);
        expect(driver.shownAnimation).toBe('Idle');
    });
});

/**
 * The little dance on a real body (doc 71 §15 item 9): two held Walk frames
 * and a Hop, the cutscenes' choreography (`little-dance.ts`), on the wheel.
 * The walker idles on every frame it stands still, which is what the held
 * steps must survive; any species can do it (Walk and Hop are universal).
 */
describe('the little dance on a real body (doc 71 §15 item 9)', () => {
    const littleDance = getEmoteDef('anim.little-dance')!;

    /** Run the dance's pending timer, let its awaits settle, and stand still a frame. */
    async function nextBeat(timers: { cb: () => void }[], frame: () => void): Promise<void> {
        timers.splice(0).forEach(timer => timer.cb());
        await settle();
        frame();
    }

    for (const species of SPECIES) {
        it(`${species.name}: steps left, steps right, hops, and rests, through the walker standing still`, async () => {
            const { player, frame } = await walker(species);
            const { stage, bubbles, timers } = stageFor(() => player.driver);
            frame();
            const driver = player.driver!;
            const body = player.sprite as unknown as FakeSprite;
            const facing = driver.facing;

            stage.perform('self', littleDance, 'Little Dance');
            await settle();
            frame();
            frame();
            expect(bubbles, 'a body animation, not a bubble').toEqual([]);
            expect(driver.shownAnimation, 'the first step survives the walker idling').toBe('Walk');
            expect(body.anims.currentAnim?.key).toMatch(/_Walk_left$/);
            expect(body.anims.isPlaying, 'a held frame, not a walk').toBe(false);
            expect(timers.map(timer => timer.ms)).toEqual([BALANCE.littleDance.stepMs]);

            await nextBeat(timers, frame);
            expect(body.anims.currentAnim?.key).toMatch(/_Walk_right$/);
            expect(body.anims.isPlaying).toBe(false);

            await nextBeat(timers, frame);
            expect(driver.shownAnimation, 'the hop, fetched while the feet stepped').toBe('Hop');
            expect(body.anims.currentAnim?.key).toContain(`_Hop_${facing}`);

            await nextBeat(timers, frame);
            expect(driver.shownAnimation).toBe('Idle');
            expect(driver.facing, 'facing the way it faced before').toBe(facing);
            expect(timers).toEqual([]);
        });
    }

    it('walking off mid-dance ends it there: no more steps, no hop', async () => {
        const { player, key, frame } = await walker(SPECIES[0]);
        const { stage, timers } = stageFor(() => player.driver);
        frame();
        stage.perform('self', littleDance, 'Little Dance');
        await settle();
        frame();
        expect(player.driver!.shownAnimation).toBe('Walk');

        key.isDown = true;
        frame();
        key.isDown = false;
        frame();
        expect(player.driver!.shownAnimation).toBe('Idle');

        for (let beat = 0; beat < 3; beat++) await nextBeat(timers, frame);
        expect(player.driver!.shownAnimation, 'the dance does not take the body back').toBe('Idle');
    });

    it("a peer's ghost dances it too, from a cold Hop", async () => {
        const { fake, driver } = await ghost(SPECIES[2]);
        const { stage, bubbles, timers } = stageFor(() => driver);
        const frame = () => driver.setIdle('left');
        stage.perform('peer-a', littleDance, 'Little Dance');
        await settle();
        frame();
        expect(bubbles).toEqual([]);
        expect(driver.shownAnimation).toBe('Walk');
        await nextBeat(timers, frame);
        await nextBeat(timers, frame);
        expect(driver.shownAnimation).toBe('Hop');
        expect(fake.loadedAnimNames()).toContain('Hop');
        await nextBeat(timers, frame);
        expect(driver.shownAnimation).toBe('Idle');
    });
});
