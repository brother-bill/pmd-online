import type { EmoteDriverLike } from '../../multiplayer/lib/chat/emote-stage';
import type { PmdBillboard } from '../../../shared/lib/three/pmd-billboard';
import type { PmdAnimationSheet } from '../../../shared/lib/three/pmd-sprite-sheets';

/**
 * An emote's animation on a body at the lake, yours or another angler's
 * (doc 108 §4). `EmoteStage` decides what plays and for how long, as in
 * town; this is the body it drives. Any phase of the line ends one, as
 * walking off does in town.
 */
export interface LakeEmote {
    readonly role: string;
    /** On repeat until the body does something else; otherwise once, and held. */
    readonly loop: boolean;
    /** The billboard it plays on, once it does. */
    on: PmdBillboard | null;
}

/** A body an emote can play on. */
export interface LakeEmoteBody {
    readonly billboard: PmdBillboard;
    /** One more animation for it, or undefined when it cannot be had. */
    load(role: string): Promise<PmdAnimationSheet | undefined>;
    set(emote: LakeEmote | null): void;
}

/** Drives the body `find` answers with now: it can leave, or change its coat, while a sheet loads. */
export function lakeEmoteDriver(find: () => LakeEmoteBody | null): EmoteDriverLike {
    const play = (role: string, loop: boolean): void => find()?.set({ role, loop, on: null });
    const rest = (): void => find()?.set(null);
    return {
        playNamed: role => play(role, false),
        playEmote: (role, _direction, hold) => play(role, hold === 'until-moved'),
        endEmote: rest,
        setIdle: rest,
        hasAnimation: role => find()?.billboard.hasRole(role) ?? false,
        preloadAnimations: async roles => {
            await Promise.all(
                roles.map(async role => {
                    const sheet = await find()?.load(role);
                    if (sheet) find()?.billboard.adopt(role, sheet);
                }),
            );
        },
    };
}

/** One frame of `emote` on `billboard`: `start` plays its role once, which only the first frame asks for. */
export function showLakeEmote(emote: LakeEmote, billboard: PmdBillboard, nowMs: number, start: () => void): void {
    if (emote.on === billboard) return;
    // The same emote again plays again, from its first frame.
    if (billboard.role === emote.role) billboard.play('Idle', nowMs);
    start();
    if (billboard.role !== emote.role) return;
    if (emote.loop) billboard.play(emote.role, nowMs);
    emote.on = billboard;
}
