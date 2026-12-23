import { Injector } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { FloorEvent, FloorEventBody } from '../../multiplayer/lib/protocol';
import { AppEvents, EventBus } from '../../../shared/events';
import { setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { DungeonScene } from './dungeon.scene';
import { SILENT_MP_EVENT_LOG } from '../../../../testing/mp-event-log.fake';

const HOST = 'aaa-host';
const OWNER = 'mmm-owner';
const OBSERVER = 'zzz-observer';

function client(selfId: string) {
    const session = {
        selfId,
        peers: () => [HOST, OWNER, OBSERVER].filter(id => id !== selfId).map(peerId => ({
            peerId, floor: 1, location: 'dungeon', hp: 20, maxHp: 20,
        })),
        peersOnFloor: () => session.peers(),
        broadcastFloorEvents: vi.fn(), sendFloorIntent: vi.fn(() => true),
        requestSnapshot: vi.fn(), sendSnapshot: vi.fn(),
        requestFloorHistory: vi.fn(), sendFloorHistoryPage: vi.fn(),
        onSparArenaState: vi.fn(),
        onFloorEvent: undefined as ((event: FloorEvent, from: string) => void) | undefined,
    };
    const sync = Injector.create({ providers: [
        FloorSyncService, SILENT_MP_EVENT_LOG, { provide: PartySessionService, useValue: session },
    ] }).get(FloorSyncService);
    sync.startFloor(1);
    sync.seedExpectedPeers([HOST, OWNER, OBSERVER].map((peerId, x) => ({
        peerId, pos: { x, y: 1 }, roomIndex: 0,
    })));
    const hit = vi.fn();
    const cue = vi.fn();
    const faint = vi.fn();
    const thrown = vi.fn();
    sync.onPeerHit = hit;
    sync.onPeerCue = cue;
    sync.onPeerFainted = faint;
    sync.onPeerThrew = thrown;
    let seq = 0;
    const deliverTwice = (body: FloorEventBody) => {
        const event = { seq: ++seq, floor: 1, body };
        session.onFloorEvent!(event, HOST);
        session.onFloorEvent!(event, HOST);
    };
    return { sync, session, hit, cue, faint, thrown, deliverTwice };
}

describe('ordered teammate ghost cues', () => {
    const hit = { targetPeerId: OWNER, damage: 4, status: ['burn'], boosts: { atk: -1 } };
    const bodies: FloorEventBody[] = [
        { kind: 'enemyActed', enemyId: 'enemy-1', action: 'attack', direction: 'down', hits: [hit] },
        { kind: 'strikeResolved', peerId: HOST, seq: 1, at: { x: 0, y: 1 }, direction: 'down',
            moveName: 'Tackle', strikes: [{ vfx: [], hits: [hit] }], log: [] },
        { kind: 'strikeResolved', peerId: OWNER, seq: 2, at: { x: 1, y: 1 }, direction: 'down',
            moveName: 'Growth', strikes: [], self: { boosts: { atk: 1 } }, log: [] },
    ];
    it.each(bodies)('renders $kind hit/self once for observers and never on the owner', body => {
        for (const self of [OWNER, OBSERVER]) {
            const c = client(self);
            c.deliverTwice(body);
            expect(c.hit).toHaveBeenCalledTimes(self === OWNER ? 0 : 1);
            c.sync.stopFloor();
        }
    });
    it.each(['levelUp', 'megaEvolve'] as const)('renders %s once, skipping its owner', kind => {
        for (const self of [OWNER, OBSERVER]) {
            const c = client(self);
            c.deliverTwice({ kind: 'peerCue', peerId: OWNER, cue: kind, level: 12, forme: 'Mega' });
            expect(c.cue).toHaveBeenCalledTimes(self === OWNER ? 0 : 1);
            c.sync.stopFloor();
        }
    });
    it('orders a faint and throw only once despite duplicate delivery', () => {
        const c = client(OBSERVER);
        c.deliverTwice({ kind: 'peerThrew', peerId: OWNER, direction: 'down', itemKey: 'stick' });
        c.deliverTwice({ kind: 'peerFainted', peerId: OWNER });
        expect(c.thrown).toHaveBeenCalledTimes(1);
        expect(c.faint).toHaveBeenCalledTimes(1);
        c.sync.stopFloor();
    });
    it('fans out a host cue without spending an action', () => {
        const c = client(HOST);
        c.sync.submitIntent({ kind: 'peerCue', cue: 'levelUp', level: 12 });
        expect(c.session.broadcastFloorEvents).toHaveBeenCalledWith(expect.arrayContaining([
            expect.objectContaining({ body: { kind: 'peerCue', peerId: HOST, cue: 'levelUp', level: 12 } }),
        ]));
        expect(c.sync.myTurn()).toBe(true);
        expect(c.cue).not.toHaveBeenCalled();
        c.sync.stopFloor();
    });
    it.each(['levelUp', 'megaEvolve'] as const)('plays %s effect, sound and line only on the observer', cue => {
        const sound = vi.fn();
        EventBus.on(AppEvents.PLAY_BATTLE_SFX, sound);
        const pose = vi.fn();
        const effect = vi.fn();
        const log = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            session: { selfId: OWNER, peers: () => [{ peerId: OBSERVER, name: 'Pikachu' }] },
            partyPresenceController: { ghosts: new Map([[OBSERVER, { sprite: {} }]]) },
            playGhostPose: pose, tweens: { add: effect }, dungeonTurnStore: { addMessage: log },
            peerMirrors: new Map(),
        }) as DungeonScene;
        DungeonScene.prototype['renderPeerCue'].call(scene, { kind: 'peerCue', peerId: OWNER, cue });
        expect(pose).not.toHaveBeenCalled();
        expect(sound).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
        DungeonScene.prototype['renderPeerCue'].call(scene, {
            kind: 'peerCue', peerId: OBSERVER, cue, level: 12, forme: 'Mega',
        });
        expect(pose).toHaveBeenCalledTimes(1);
        expect(effect).toHaveBeenCalledTimes(1);
        expect(sound).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledTimes(1);
    });
    it('draws one number, blink, status puff and stat arrow without touching the owner', () => {
        const rig = { showStatusApplied: vi.fn(), showStatStageChange: vi.fn() };
        const ghost = { sprite: {}, blinking: false };
        const number = vi.fn();
        const tween = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            session: { selfId: OWNER },
            partyPresenceController: { ghosts: new Map([[OBSERVER, ghost]]), statusRigs: new Map([[OBSERVER, rig]]) },
            showDamageNumber: number,
            tweens: { add: tween },
        }) as DungeonScene;
        DungeonScene.prototype['renderGhostHit'].call(scene, OWNER, hit);
        expect(number).not.toHaveBeenCalled();
        DungeonScene.prototype['renderGhostHit'].call(scene, OBSERVER, hit);
        expect(number).toHaveBeenCalledExactlyOnceWith(`peer-${OBSERVER}`, 4);
        expect(tween).toHaveBeenCalledTimes(1);
        expect(rig.showStatusApplied).toHaveBeenCalledExactlyOnceWith('burn');
        expect(rig.showStatStageChange).toHaveBeenCalledExactlyOnceWith({ atk: -1 });
    });
    it('does not replay a throw on its owner', () => {
        const c = client(OWNER);
        c.deliverTwice({ kind: 'peerThrew', peerId: OWNER, direction: 'down', itemKey: 'stick' });
        expect(c.thrown).not.toHaveBeenCalled();
        c.sync.stopFloor();
    });
    it('plays the faint before dimming and does not animate the owner', async () => {
        const finish: (() => void)[] = [];
        const ghost = { sprite: { setAlpha: vi.fn(), setScale: vi.fn().mockReturnThis(), scaleX: 1, scaleY: 1 }, direction: 'down',
            driver: { playNamed: vi.fn(), getAnimDurationMs: () => 100, setIdle: vi.fn() } };
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            session: { selfId: OWNER }, partyPresenceController: { ghosts: new Map([[OBSERVER, ghost]]) },
            tweens: { add: (config: { onComplete: () => void }) => finish.push(config.onComplete) },
            time: { delayedCall: (_ms: number, run: () => void) => run() },
        }) as DungeonScene;
        DungeonScene.prototype['playGhostPose'].call(scene, OWNER, 'Faint', true);
        expect(ghost.driver.playNamed).not.toHaveBeenCalled();
        DungeonScene.prototype['playGhostPose'].call(scene, OBSERVER, 'Faint', true);
        // One turn on the spot first (no Rotate loaded: the eight facings), then the collapse.
        await vi.waitFor(() => expect(finish).toHaveLength(1));
        expect(new Set(ghost.driver.setIdle.mock.calls.map(([dir]) => dir as string)).size).toBe(8);
        expect(ghost.driver.playNamed).toHaveBeenCalledExactlyOnceWith('Hurt', 'down');
        expect(ghost.sprite.setAlpha).not.toHaveBeenCalledWith(0.25);
        finish[0]();
        expect(ghost.sprite.setAlpha).toHaveBeenLastCalledWith(0.25);
    });
    it('collapses at once, with no spin, under Reduce motion', () => {
        setReducedMotionOverride(true);
        try {
            const tween = vi.fn();
            const ghost = { sprite: { setAlpha: vi.fn(), scaleX: 1, scaleY: 1 }, direction: 'down',
                driver: { playNamed: vi.fn(), setIdle: vi.fn() } };
            const scene = Object.assign(Object.create(DungeonScene.prototype), {
                session: { selfId: OWNER }, partyPresenceController: { ghosts: new Map([[OBSERVER, ghost]]) },
                tweens: { add: tween },
            }) as DungeonScene;
            DungeonScene.prototype['playGhostPose'].call(scene, OBSERVER, 'Faint', true);
            expect(tween).toHaveBeenCalledTimes(1);
            expect(ghost.driver.setIdle).not.toHaveBeenCalled();
        } finally {
            setReducedMotionOverride(undefined);
        }
    });
});
