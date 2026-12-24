import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { packRoomSync, parseRoomSync, type RoomSyncMessage } from '../../multiplayer/lib/room-sync';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { RoomGuest, RoomPose, RoomShareHooks, SharedRoomStage } from '../view-3d/rooms/pack-room-together';
import { RoomSyncService } from './room-sync.service';

/** A party of players on one wire: every message is packed, sent as text and read again. */
class Wire {
    readonly players = new Map<string, Player>();
    readonly sent: { readonly from: string; readonly to: string; readonly message: RoomSyncMessage }[] = [];

    join(...names: string[]): Player[] {
        const made = names.map(name => new Player(name, this));
        for (const player of made) this.players.set(player.id, player);
        for (const player of this.players.values()) player.meet();
        return made;
    }

    send(from: string, message: RoomSyncMessage, to?: string): void {
        for (const player of this.players.values()) {
            if (player.id === from || (to !== undefined && player.id !== to)) continue;
            const read = parseRoomSync(JSON.parse(JSON.stringify(packRoomSync(message))));
            expect(read).toEqual(message);
            this.sent.push({ from, to: player.id, message });
            player.party.onRoomSync?.(read!, from);
        }
    }
}

class Player {
    readonly peers = signal<readonly { peerId: string; name: string; species: string }[]>([]);
    readonly party: { selfId: string; peers: Player['peers']; sendRoomSync: (message: RoomSyncMessage, to?: string) => void; onRoomSync?: (message: RoomSyncMessage, from: string) => void };
    readonly sync: RoomSyncService;

    constructor(readonly id: string, private readonly wire: Wire) {
        this.party = { selfId: id, peers: this.peers, sendRoomSync: (message, to) => wire.send(id, message, to) };
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: PartySessionService, useValue: this.party }], teardown: { destroyAfterEach: false } });
        this.sync = TestBed.inject(RoomSyncService);
        TestBed.tick();
    }

    /** Everyone else in the party, as this one's session lists them. */
    meet(): void {
        this.peers.set([...this.wire.players.values()].filter(({ id }) => id !== this.id).map(({ id }) => ({ peerId: id, name: `${id}!`, species: 'Eevee' })));
        // Its own injector's effect, whichever module the test bed holds now.
        (this.sync as unknown as { meet(peers: ReadonlySet<string>): void }).meet(new Set(this.peers().map(({ peerId }) => peerId)));
    }
}

class Stage implements SharedRoomStage {
    hooks: RoomShareHooks | null = null;
    at: RoomPose = { x: 1, z: 2, dir: 'left', moving: false, seat: null, lying: false };
    readonly switches = new Map<string, boolean>();
    readonly turns = new Map<string, number>();
    guests: readonly RoomGuest[] = [];
    share(hooks: RoomShareHooks | null): void { this.hooks = hooks; }
    pose(): RoomPose { return this.at; }
    takeSwitches(states: ReadonlyMap<string, boolean>): void { for (const [key, on] of states) this.switches.set(key, on); }
    takeTurns(turns: ReadonlyMap<string, number>): void { for (const [id, turn] of turns) this.turns.set(id, turn); }
    showGuests(guests: readonly RoomGuest[]): void { this.guests = guests; }
}

function open(player: Player, room: string, homeOf?: string): { readonly stage: Stage; readonly close: () => void } {
    const stage = new Stage();
    const close = player.sync.attach(stage, homeOf);
    stage.hooks!.room(room);
    return { stage, close };
}

const tick = (ms: number = BALANCE.roomSync.poseGapMs): void => void vi.advanceTimersByTime(ms);

describe('RoomSyncService', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('shows two players in one room each other, walking and sitting', () => {
        const [a, b] = new Wire().join('a', 'b');
        const [one, two] = [open(a, 'room-1'), open(b, 'room-1')];
        tick();
        expect(two.stage.guests).toMatchObject([{ id: 'a', name: 'a!', species: 'Eevee', x: 1, z: 2, dir: 'left', seat: null }]);
        one.stage.at = { x: 1.5, z: 2, dir: 'down', moving: false, seat: 'R1_Sofa_1', lying: true };
        tick();
        expect(two.stage.guests).toMatchObject([{ x: 1.5, dir: 'down', seat: 'R1_Sofa_1', lying: true }]);
        expect(one.stage.guests).toMatchObject([{ id: 'b' }]);
    });

    it('carries doors, lamps and turned pieces, to one who comes later too', () => {
        const [a, b, c] = new Wire().join('a', 'b', 'c');
        const [one, two] = [open(a, 'shop-101'), open(b, 'shop-101')];
        one.stage.hooks!.switched('R1_Door_1/leaf', true);
        two.stage.hooks!.turned('R1_Sofa_1', 45);
        expect(two.stage.switches.get('R1_Door_1/leaf')).toBe(true);
        expect(one.stage.turns.get('R1_Sofa_1')).toBe(45);
        two.stage.hooks!.switched('R1_Door_1/leaf', false);
        const late = open(c, 'shop-101');
        tick(BALANCE.roomSync.answerGapMs);
        expect(late.stage.switches.get('R1_Door_1/leaf')).toBe(false);
        expect(late.stage.turns.get('R1_Sofa_1')).toBe(45);
        expect(late.stage.guests.map(({ id }) => id)).toEqual(['a', 'b']);
    });

    it('keeps rooms apart, and starts one afresh that is come back to alone', () => {
        const [a, b] = new Wire().join('a', 'b');
        const [one, two] = [open(a, 'room-1'), open(b, 'room-2')];
        one.stage.hooks!.switched('lamp', false);
        tick();
        expect(two.stage.switches.size).toBe(0);
        expect(two.stage.guests).toEqual([]);
        two.stage.hooks!.room('room-1');
        tick(BALANCE.roomSync.answerGapMs);
        expect(two.stage.guests).toHaveLength(1);
        expect(two.stage.switches.get('lamp')).toBe(false);
        one.close();
        expect(two.stage.guests).toEqual([]);
        expect(one.stage.hooks).toBeNull();
    });

    it('has a host and their visitors in one home, apart from everybody else\'s', () => {
        const [host, guest, other] = new Wire().join('host', 'guest', 'other');
        const [home, visit, elsewhere] = [open(host, 'home-1', 'host'), open(guest, 'home-1', 'host'), open(other, 'home-1', 'other')];
        tick();
        visit.stage.hooks!.switched('R1_Lamp_1', true);
        expect(home.stage.guests.map(({ id }) => id)).toEqual(['guest']);
        expect(visit.stage.guests.map(({ id }) => id)).toEqual(['host']);
        expect(home.stage.switches.get('R1_Lamp_1')).toBe(true);
        expect(elsewhere.stage.guests).toEqual([]);
        expect(elsewhere.stage.switches.size).toBe(0);
    });

    it('says nothing while a player is at home, in a design room or alone in a room', () => {
        const wire = new Wire();
        const [a] = wire.join('a', 'b');
        for (const room of ['home-1', 'design-1']) {
            const { stage, close } = open(a, room);
            stage.hooks!.switched('lamp', false);
            tick();
            close();
        }
        expect(wire.sent).toEqual([]);
        const { stage } = open(a, 'room-1');
        stage.hooks!.switched('lamp', false);
        for (let i = 0; i < 5; i++) {
            stage.at = { ...stage.at, x: i };
            tick();
        }
        expect(wire.sent.map(({ message }) => message.kind)).toEqual(['ask']);
    });

    it('sends a pose only when it changed, and answers one who keeps asking once a gap', () => {
        const wire = new Wire();
        const [a, b] = wire.join('a', 'b');
        open(a, 'room-1');
        open(b, 'room-1');
        tick(BALANCE.roomSync.answerGapMs * 2);
        wire.sent.length = 0;
        tick(5000);
        expect(wire.sent).toEqual([]);
        for (let i = 0; i < 20; i++) b.party.sendRoomSync({ room: 'room-1', kind: 'ask' });
        tick(BALANCE.roomSync.answerGapMs);
        expect(wire.sent.filter(({ message }) => message.kind === 'all').length).toBeLessThanOrEqual(2);
    });

    it('asks a player who joins the party with the room open, and forgets one who leaves it', () => {
        const wire = new Wire();
        const [a] = wire.join('a');
        const one = open(a, 'room-1');
        one.stage.hooks!.switched('lamp', false);
        const [b] = wire.join('b');
        const two = open(b, 'room-1');
        tick(BALANCE.roomSync.answerGapMs);
        expect(two.stage.switches.get('lamp')).toBe(false);
        expect(one.stage.guests).toHaveLength(1);
        wire.players.delete('b');
        a.meet();
        expect(one.stage.guests).toEqual([]);
    });

    it('shares the dialog on top, and the one under it again once that is shut', () => {
        const [a, b] = new Wire().join('a', 'b');
        const under = open(a, 'room-1');
        const over = open(a, 'room-2');
        const two = open(b, 'room-1');
        tick();
        expect(two.stage.guests).toEqual([]);
        under.stage.hooks!.switched('lamp', false);
        expect(two.stage.switches.size).toBe(0);
        over.close();
        tick(BALANCE.roomSync.answerGapMs);
        expect(two.stage.guests).toHaveLength(1);
        expect(under.stage.guests).toHaveLength(1);
    });
});
