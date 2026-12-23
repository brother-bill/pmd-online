import { Injectable, effect, inject, untracked } from '@angular/core';

import { BALANCE } from '../../../shared/config/balance.config';
import { PMD_DIRECTIONS, pmdDirIndex } from '../../../shared/lib/grid/grid-util';
import { peerSpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { PresencePacer } from '../../multiplayer/lib/presence-pacer';
import { RoomSyncState, type RoomSyncMessage, type RoomSyncPose } from '../../multiplayer/lib/room-sync';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { BIG_HOME, isDesignRoom } from '../view-3d/rooms/pack-room';
import type { SharedRoomStage } from '../view-3d/rooms/pack-room-together';

/**
 * What the party calls a room, or null for one nobody else is in: a room of
 * the packs or a floor of the shop is everyone's, a design room is its
 * player's, and a home is of whoever's it is.
 */
function sharedName(room: string, homeOf: string | null): string | null {
    if (room === BIG_HOME.id) return homeOf && `home:${homeOf}`;
    return isDesignRoom({ id: room }) ? null : room;
}

/**
 * The party in one furnished room together (`room-sync.ts`): sends what the
 * stage tells of whoever plays here to the peers in the same room, and shows
 * on it what they do. `attach` a stage while its dialog is open; which room
 * it shows it says itself. Nothing heard here is saved.
 */
@Injectable({ providedIn: 'root' })
export class RoomSyncService {
    private readonly party = inject(PartySessionService);
    /** The stage of the dialog on top, the ones under it before it. */
    private readonly stages: { readonly stage: SharedRoomStage; room: string | null }[] = [];
    /** The shared room on show here, or null. */
    private room: string | null = null;
    private state = new RoomSyncState();
    /** Who else is in it, and where; null until they say. */
    private readonly here = new Map<string, RoomSyncPose | null>();
    private readonly answers = new Map<string, PresencePacer>();
    private asked: ReadonlySet<string> = new Set();
    private said = '';
    private timer: ReturnType<typeof setInterval> | null = null;

    constructor() {
        this.party.onRoomSync = (message, from) => this.hear(message, from);
        effect(() => {
            const peers = new Set(this.party.peers().map(({ peerId }) => peerId));
            untracked(() => this.meet(peers));
        });
    }

    /**
     * Share a stage's rooms with the party until the answer is called.
     * `homeOf` says whose home it shows, when it shows one: a visit's
     * `plotKey`, which for a player at home is their own peer id.
     */
    attach(stage: SharedRoomStage, homeOf: string | null = null): () => void {
        const entry = { stage, room: null as string | null };
        this.stages.push(entry);
        const shares = (kind: 'set' | 'turn', id: string, value: boolean | number): void => {
            if (this.stages.at(-1) === entry) this.tell(kind, id, value);
        };
        stage.share({
            room: id => {
                entry.room = sharedName(id, homeOf);
                if (this.stages.at(-1) === entry) this.enter(entry.room);
            },
            switched: (key, on) => shares('set', key, on),
            turned: (id, turn) => shares('turn', id, turn),
        });
        this.timer ??= setInterval(() => this.sayPose(), BALANCE.roomSync.poseGapMs);
        return () => {
            const at = this.stages.indexOf(entry);
            if (at < 0) return;
            const top = at === this.stages.length - 1;
            if (top) this.enter(null);
            this.stages.splice(at, 1);
            stage.share(null);
            if (!this.stages.length) {
                clearInterval(this.timer!);
                this.timer = null;
            } else if (top) this.enter(this.stages.at(-1)!.room);
        };
    }

    private get stage(): SharedRoomStage | null {
        return this.stages.at(-1)?.stage ?? null;
    }

    /** Leave the room there was, and ask whoever is in the new one what it looks like now. */
    private enter(id: string | null): void {
        this.toRoom({ kind: 'bye' });
        this.here.clear();
        this.state = new RoomSyncState();
        this.said = '';
        this.room = id;
        this.stage?.showGuests([]);
        if (this.room) this.party.sendRoomSync({ room: this.room, kind: 'ask' });
    }

    /** The party changed: ask who is new, forget who is gone, and draw the rest as they look now. */
    private meet(peers: ReadonlySet<string>): void {
        for (const id of peers) if (this.room && !this.asked.has(id)) this.party.sendRoomSync({ room: this.room, kind: 'ask' }, id);
        this.asked = peers;
        for (const id of this.here.keys()) if (!peers.has(id)) this.here.delete(id);
        for (const id of this.answers.keys()) if (!peers.has(id)) this.answers.delete(id);
        this.draw();
    }

    private hear(message: RoomSyncMessage, from: string): void {
        if (!this.room) return;
        if (message.kind === 'bye' || message.room !== this.room) {
            // Whoever speaks from another room is no longer in this one.
            if (this.here.delete(from)) this.draw();
            return;
        }
        if (!this.here.has(from)) this.here.set(from, null);
        switch (message.kind) {
            case 'ask':
                this.answer(from);
                return;
            case 'me':
                this.here.set(from, message.pose);
                this.draw();
                return;
            case 'set':
            case 'turn':
                this.take(message.kind, [{ ...message, by: from }]);
                return;
            case 'all':
                if (message.pose) this.here.set(from, message.pose);
                this.draw();
                this.take('set', message.sets);
                this.take('turn', message.turns);
        }
    }

    private take(kind: 'set' | 'turn', entries: readonly { readonly id: string; readonly value: boolean | number; readonly count: number; readonly by: string }[]): void {
        const news = entries.filter(({ id, value, count, by }) => this.state.take(kind, { id, value, count, by }));
        if (!news.length) return;
        if (kind === 'set') this.stage?.takeSwitches(new Map(news.map(({ id, value }) => [id, !!value])));
        else this.stage?.takeTurns(new Map(news.map(({ id, value }) => [id, Number(value)])));
    }

    /** All of the room to one peer, now or once it may have it again. */
    private answer(to: string): void {
        let pacer = this.answers.get(to);
        if (!pacer) {
            pacer = new PresencePacer(BALANCE.roomSync.answerGapMs, () => {
                if (this.room && this.here.has(to)) this.party.sendRoomSync({ room: this.room, kind: 'all', pose: this.pose(), ...this.state.all() }, to);
            });
            this.answers.set(to, pacer);
        }
        pacer.request();
    }

    private tell(kind: 'set' | 'turn', id: string, value: boolean | number): void {
        if (!this.room) return;
        const by = this.party.selfId;
        if (kind === 'set') {
            const entry = this.state.write('set', id, !!value, by);
            if (entry) this.toRoom({ kind, id, value: entry.value, count: entry.count });
        } else {
            const entry = this.state.write('turn', id, Number(value), by);
            if (entry) this.toRoom({ kind, id, value: entry.value, count: entry.count });
        }
    }

    /** Where the Pokémon is, when that has changed and someone is here to see it. */
    private sayPose(): void {
        if (!this.room || !this.here.size) return;
        const pose = this.pose();
        const said = JSON.stringify(pose);
        if (!pose || said === this.said) return;
        this.said = said;
        this.toRoom({ kind: 'me', pose });
    }

    private pose(): RoomSyncPose | null {
        const pose = this.stage?.pose();
        if (!pose) return null;
        const cm = (meters: number): number => Math.round(meters * 100) / 100;
        return { ...pose, x: cm(pose.x), z: cm(pose.z), dir: pmdDirIndex(pose.dir) };
    }

    private toRoom(message: { readonly kind: 'bye' } | { readonly kind: 'me'; readonly pose: RoomSyncPose } | { readonly kind: 'set'; readonly id: string; readonly value: boolean; readonly count: number } | { readonly kind: 'turn'; readonly id: string; readonly value: number; readonly count: number }): void {
        const { room } = this;
        if (room) for (const to of this.here.keys()) this.party.sendRoomSync({ room, ...message }, to);
    }

    private draw(): void {
        const { stage } = this;
        if (!stage || !this.room) return;
        stage.showGuests(this.party.peers().flatMap(peer => {
            const pose = this.here.get(peer.peerId);
            return pose ? [{ ...pose, dir: PMD_DIRECTIONS[pose.dir], id: peer.peerId, name: peer.name, species: peer.species, variant: peerSpriteVariant(peer, 'town') }] : [];
        }));
    }
}
