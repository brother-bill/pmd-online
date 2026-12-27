import { InjectionToken } from '@angular/core';
import type { GuildEmblem } from '@singularity/pmd-contracts';
import type Phaser from 'phaser';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';

/** A dancer's floating name, as the ghost layer drives it (the town's `GhostLabel`). */
export interface StadiumNameplate {
    readonly y: number;
    readonly displayHeight: number;
    setPosition(x: number, y: number): unknown;
    setText(text: string): unknown;
    setColor(colour: string): unknown;
    setVisible(visible: boolean): unknown;
    destroy(): unknown;
}

/**
 * The Guild by a dancer's name (doc 102 §4 idea 5): the town knows it and is
 * above this feature, so it fills this in (`provideStadiumGuildMarks`). By
 * default nobody wears one.
 */
export interface StadiumGuildMarks {
    /** What to put by this peer's name: a tag, an emblem and "Guildmate" or ''; null for no Guild. */
    of(peer: PeerPresence): { readonly tag: string; readonly emblem: GuildEmblem; readonly note: string } | null;
    /** `words` with that emblem before them. */
    nameplate(scene: Phaser.Scene, words: Phaser.GameObjects.Text, emblem?: GuildEmblem): StadiumNameplate;
}

export const STADIUM_GUILD_MARKS = new InjectionToken<StadiumGuildMarks>('STADIUM_GUILD_MARKS', {
    providedIn: 'root',
    factory: () => ({ of: () => null, nameplate: (_scene, words) => words }),
});
