import type Phaser from 'phaser';
import { hasLiveAnimationFrames, hasLiveTextureFrame } from '../../../features/dungeon/lib/dungeon-player/animation-lifetime';

export interface StadiumSpriteSnapshot {
    id: number;
    visit: number;
    name: string;
    visible: boolean;
    rendered: boolean;
    texture: string;
    frame: string | number | null;
    liveFrame: boolean;
    registeredFrame: boolean;
    intendedFrame: boolean;
    sourceId: number | null;
}

export interface StadiumSpriteViolation {
    renderedFrame: number;
    actor: StadiumSpriteSnapshot;
    reason: string;
}

type Image = Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;
interface Reflection {
    source: Image;
    mirror: Image;
    attachments?: Map<Image, Image>;
}
type Club = Phaser.Scene & { clubVisitId: number; reflections: Reflection[] };

/** Classifies display state, never loader/manager state. Hidden pending bodies are safe. */
export function stadiumSpriteProblem(actor: StadiumSpriteSnapshot, actors: readonly StadiumSpriteSnapshot[], visit: number): string | null {
    if (!actor.visible && !actor.rendered) return null;
    if (actor.visit !== visit) return 'retired visit';
    if (!actor.texture || actor.texture.startsWith('__') || /placeholder/i.test(actor.texture)) return 'placeholder texture';
    if (!actor.liveFrame || !actor.registeredFrame) return 'dead or replaced frame';
    if (!actor.intendedFrame) return 'unintended Pokemon frame';
    if (actor.sourceId !== null) {
        const source = actors.find(entry => entry.id === actor.sourceId);
        if (!source?.visible || !source.liveFrame || !source.registeredFrame ||
            source.texture !== actor.texture || source.frame !== actor.frame) return 'reflection differs from live source';
    }
    return null;
}

/** Game-level postrender survives Club shutdown/re-entry; stop releases the sole listener. */
export class StadiumSpriteDiagnostics {
    private readonly ids = new Map<Image, { id: number; visit: number }>();
    private frames = 0;
    private actors: StadiumSpriteSnapshot[] = [];
    private readonly violations: StadiumSpriteViolation[] = [];
    private stopped = false;

    constructor(private readonly game: Phaser.Game) {
        game.events.on('postrender', this.sample);
    }

    private readonly sample = (): void => {
        ++this.frames;
        const club = this.game.scene.getScenes(true).find(scene => scene.scene.key === 'ClubScene') as Club | undefined;
        this.actors = [];
        if (!club) return;
        const sources = new Map<Image, Image>();
        for (const entry of club.reflections) {
            sources.set(entry.mirror, entry.source);
            for (const [source, mirror] of entry.attachments ?? []) sources.set(mirror, source);
        }
        const objects = new Set(club.children.list.filter(object => /^club-(avatar(?:-shadow)?|peer(?:-shadow)?|actor-.+|reflection-.+|worn-reflection-.+)$/.test(object.name) && 'texture' in object) as Image[]);
        for (const [mirror, source] of sources) { objects.add(mirror); objects.add(source); }
        const identity = (object: Image) => {
            let identity = this.ids.get(object);
            if (!identity) {
                identity = { id: this.ids.size + 1, visit: club.clubVisitId };
                this.ids.set(object, identity);
            }
            return identity;
        };
        for (const object of objects) {
            const texture = object.texture?.key ?? '';
            const frame = object.frame;
            const isBody = /^(club-avatar|club-peer|club-actor-.+)$/.test(object.name) && !object.name.endsWith('-shadow');
            const animation = 'anims' in object ? object.anims.currentAnim : undefined;
            this.actors.push({
                ...identity(object), name: object.name, visible: object.visible && object.alpha > 0,
                rendered: club.cameras.cameras.some(camera => camera.renderList.includes(object)),
                texture, frame: frame?.name ?? null, liveFrame: hasLiveTextureFrame(frame),
                registeredFrame: !!frame && this.game.textures.exists(texture) && this.game.textures.getFrame(texture, frame.name) === frame,
                intendedFrame: !isBody || (/_Anim_\d{4}_/.test(texture) && /-Anim_/.test(String(frame?.name)) &&
                    hasLiveAnimationFrames(animation) && !!animation?.frames.some(entry => entry.frame === frame)),
                sourceId: sources.has(object) ? identity(sources.get(object)!).id : null,
            });
        }
        for (const actor of this.actors) {
            const reason = stadiumSpriteProblem(actor, this.actors, club.clubVisitId);
            if (reason) this.violations.push({ renderedFrame: this.frames, actor: { ...actor }, reason });
        }
    };

    report(): { frames: number; actors: StadiumSpriteSnapshot[]; violations: StadiumSpriteViolation[] } {
        return { frames: this.frames, actors: this.actors.map(actor => ({ ...actor })), violations: this.violations.map(entry => ({ ...entry, actor: { ...entry.actor } })) };
    }

    stop(): void {
        if (this.stopped) return;
        this.game.events.off('postrender', this.sample);
        this.ids.clear();
        this.stopped = true;
    }
}

/** One species' sprite loads in the Stadium, this visit only. */
export interface StadiumSpeciesLoads {
    /** The loader service's requests for it, by cache key (`<id>[coat]:anims:<set>`). */
    loads: { cacheKey: string; state: string; phase: string }[];
    /** Its files the room's Phaser loader still holds: queued, in flight or processing. */
    files: string[];
}

/**
 * Where ONE species' loads stand in the Stadium, apart from the rest of the
 * room's. The cast is built one member at a time (`ClubScene.buildCast`
 * awaits each spawn), so the scene loader as a whole stays busy until the
 * last barfly's sheet lands. A wait on "the loader is idle" after one
 * species fails is therefore a wait on every species queued behind it.
 */
export function stadiumSpeciesLoads(
    club: { debugLifecycleVisit?: number; load: Pick<Phaser.Loader.LoaderPlugin, 'list' | 'inflight' | 'queue'> },
    snapshots: readonly { cacheKey: string; visit?: number; state: string; phase: string }[],
    dexNo: string,
): StadiumSpeciesLoads {
    const id = dexNo.padStart(4, '0');
    // Every key a sprite manager queues carries the id between underscores
    // (`Idle_Anim_0311_0000`, `animData_0311_0000`, `pokemon_0311_manifest`).
    const ofSpecies = new RegExp(`_${id}(?:_|$)`);
    const files = [club.load.list, club.load.inflight, club.load.queue]
        .flatMap(set => [...set].filter(file => ofSpecies.test(file.key)).map(file => `${file.type}:${file.key}`));
    const loads = snapshots
        .filter(entry => entry.visit === club.debugLifecycleVisit && entry.cacheKey.split(':')[0] === id)
        .map(({ cacheKey, state, phase }) => ({ cacheKey, state, phase }));
    return { loads, files };
}

/** Only the regression species; refuse to evict a texture still used by a display object. */
export function evictStadiumTestSprites(game: Phaser.Game, unload: (id: string) => void): string[] {
    const selected = (key: string) => /_(?:Anim|Shadow)_0311_/.test(key);
    for (const scene of game.scene.getScenes(false)) {
        for (const object of scene.children.list) {
            if ('texture' in object && selected((object as Image).texture?.key ?? '')) {
                throw new Error('Stadium test texture still has a display object');
            }
        }
    }
    unload('0311');
    const removed = game.textures.getTextureKeys().filter(selected);
    for (const key of removed) {
        for (const animation of game.anims.getAnimsFromTexture(key)) game.anims.remove(animation);
        game.textures.remove(key);
    }
    return removed;
}
