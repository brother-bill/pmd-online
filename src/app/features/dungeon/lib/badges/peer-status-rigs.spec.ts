import { describe, beforeEach, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
// Real Phaser cannot be imported under jsdom (see `phaser.mock.ts`), and the
// rig reaches for `Phaser.Scenes.Events` / `Phaser.Animations.Events`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { AssetService } from '../../../../core/services/asset.service';
import MANIFEST from '../../../../../testing/fixtures/icon-manifest.json';
import {
    type FakePhaserScene,
    type FakeSprite,
} from '../../../../../testing/phaser-scene.fake';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { STATUS_META } from '../turn-system/status-engine';
import { StatusBadgeRig, type BadgeAnchor } from './status-badge-rig';
import { fakeBadgeScene } from './badge-scene.fake';
import { reconcilePeerStatusRigs, type GhostAnchor } from './peer-status-rigs';

/**
 * Status badges over a party GHOST (doc 10 §2.1 bucket 2).
 *
 * Owner, 2026-09-21: "Some things are not synced between players that well.
 * Like status condition symbols." The state always crossed — presence has
 * carried `st`/`stg` since the mirrors were built, and the host already
 * resolves enemy hits against them. What did not cross was the PICTURE: your
 * own burn was the real animated `icon/` badge, and a teammate's was an 8px
 * Phaser `Text` of `STATUS_META.glyph`, a row of emoji in a font
 * (`Pokemon-MD`) that has none of them.
 *
 * So the assertions that matter here are about the drawing being the SAME
 * drawing, and about the row being driven by nothing but what the owner
 * reports — which is the two-clocks rule. A remote copy that ticked its own
 * countdown would clear a status on our screen that the owner still has.
 */

function setup(): { fake: FakePhaserScene; loader: SheetLoaderService } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: AssetService,
                useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
            },
        ],
    });
    const fake = fakeBadgeScene();
    const loader = TestBed.inject(SheetLoaderService);
    fake.seedJson('sheet_icon_manifest', MANIFEST);
    loader.initFromCache(fake.scene, ['icon']);
    return { fake, loader };
}

/** A ghost: the translucent stand-in the scene draws for a same-floor peer. */
function ghost(fake: FakePhaserScene, x = 100, y = 200): GhostAnchor {
    const sprite = fake.scene.add.sprite(x, y, 'ghost') as unknown as FakeSprite;
    sprite.setAlpha(0.55);
    return { sprite: sprite as unknown as BadgeAnchor & { visible: boolean } };
}

/** The production call, with the rig wired to the spec's loader. */
function reconcile(
    fake: FakePhaserScene,
    loader: SheetLoaderService,
    ghosts: Map<string, GhostAnchor>,
    peers: { peerId: string; st?: string; stg?: string }[],
    rigs: Map<string, StatusBadgeRig>,
): void {
    reconcilePeerStatusRigs(
        fake.scene,
        ghosts,
        peers,
        rigs,
        (scene, anchor) =>
            new StatusBadgeRig(scene, anchor, { sheets: loader, reducedMotion: true }),
    );
}

/** Drain the rig's in-flight sheet loads (the fake completes them on start). */
function settle(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}

/** Live badge sprites, i.e. everything drawn from an `icon/` strip. */
function badgeSprites(fake: FakePhaserScene): FakeSprite[] {
    return fake.sprites.filter(s => !s.destroyed && s.texture.includes('sheet:icon:'));
}

describe('peer status badges', () => {
    let fake: FakePhaserScene;
    let loader: SheetLoaderService;
    let rigs: Map<string, StatusBadgeRig>;
    let ghosts: Map<string, GhostAnchor>;

    beforeEach(() => {
        ({ fake, loader } = setup());
        rigs = new Map();
        ghosts = new Map([['peer-a', ghost(fake)]]);
    });

    it('renders a status this client never applied, in the leader’s own badge art', async () => {
        // Nothing local ever touched a status: the only input is the wire.
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'burn' }], rigs);
        await settle();

        expect(rigs.get('peer-a')!.row).toEqual(['burn']);
        const drawn = badgeSprites(fake);
        expect(drawn).toHaveLength(1);
        // The SAME sheet the leader's own row plays — not a glyph, not a
        // second, weaker picture of the same fact.
        expect(drawn[0].texture).toBe(`sheet:icon:${STATUS_META.burn.icon}`);
        // Translucent with the ghost it belongs to, so a teammate's row can
        // never be mistaken for your own.
        expect(drawn[0].alpha).toBe(0.55);
        expect(drawn[0].visible).toBe(true);
    });

    it('clears when the owner stops reporting it — expiry and cure look the same from here', async () => {
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'sleep' }], rigs);
        await settle();
        expect(rigs.get('peer-a')!.row).toEqual(['sleep']);

        // They woke up / drank a Heal Seed: presence simply stops saying it.
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: '' }], rigs);
        await settle();

        expect(rigs.get('peer-a')!.row).toEqual([]);
        expect(badgeSprites(fake)).toEqual([]);
    });

    it('never counts down on its own — the owner is the only clock', async () => {
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'cringe' }], rigs);
        await settle();

        // Frames pass, the turn loop runs, nothing on the wire changes.
        for (let i = 0; i < 50; i++) fake.fireSceneEvent('postupdate');
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'cringe' }], rigs);
        await settle();

        expect(rigs.get('peer-a')!.row).toEqual(['cringe']);
    });

    it('orders a multi-status row the same way every client does', async () => {
        // Deliberately not the table's order on the wire.
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'burn,sleep' }], rigs);
        await settle();

        const table = Object.keys(STATUS_META);
        expect(rigs.get('peer-a')!.row).toEqual(
            ['burn', 'sleep'].sort((a, b) => table.indexOf(a) - table.indexOf(b)),
        );
    });

    it('mirrors stat stages too, and ignores a stat this build has no arrow for', async () => {
        reconcile(
            fake,
            loader,
            ghosts,
            [{ peerId: 'peer-a', stg: 'atk:4,nonsense:99' }],
            rigs,
        );
        await settle();

        expect(rigs.get('peer-a')!.statStageRow).toHaveLength(1);
        expect(rigs.get('peer-a')!.row).toEqual([]);
    });

    it('takes the row with a ghost the scene hides, and gives it back', async () => {
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'poison' }], rigs);
        await settle();
        expect(badgeSprites(fake)[0].visible).toBe(true);

        // A boss intro stages a stand-in for this teammate.
        ghosts.get('peer-a')!.sprite.visible = false;
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'poison' }], rigs);
        expect(badgeSprites(fake)[0].visible).toBe(false);
        // Kept, not rebuilt: coming back must not replay the arrival beat.
        expect(rigs.get('peer-a')!.row).toEqual(['poison']);

        ghosts.get('peer-a')!.sprite.visible = true;
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'poison' }], rigs);
        expect(badgeSprites(fake)[0].visible).toBe(true);
    });

    it('a ghost that leaves the floor takes its row with it', async () => {
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'burn' }], rigs);
        await settle();
        expect(badgeSprites(fake)).toHaveLength(1);

        ghosts.delete('peer-a');
        reconcile(fake, loader, ghosts, [], rigs);

        expect(rigs.size).toBe(0);
        expect(badgeSprites(fake)).toEqual([]);
    });

    it('re-anchors when a ghost is REBUILT under the same peer id', async () => {
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'burn' }], rigs);
        await settle();
        const first = rigs.get('peer-a')!;

        // Presence caught up with the peer's real species, or they mega-
        // evolved: the scene destroys the ghost and builds another.
        ghosts.set('peer-a', ghost(fake, 300, 400));
        reconcile(fake, loader, ghosts, [{ peerId: 'peer-a', st: 'burn' }], rigs);
        await settle();

        expect(rigs.get('peer-a')).not.toBe(first);
        expect(rigs.get('peer-a')!.anchor).toBe(ghosts.get('peer-a')!.sprite);
        // The row followed the new body rather than staying where the old
        // one stood.
        expect(badgeSprites(fake).map(s => s.x)).toEqual([300]);
    });

    it('a peer with no presence row yet draws nothing rather than throwing', async () => {
        reconcile(fake, loader, ghosts, [], rigs);
        await settle();

        expect(rigs.get('peer-a')!.row).toEqual([]);
        expect(badgeSprites(fake)).toEqual([]);
    });
});
