import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { TableDialogComponent } from './table-dialog.component';
import type { TableDialogData } from '../../../../../core/dialogs/table.dialog';
import { AssetService } from '../../../../../core/services/asset.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { TableSessionService } from '../../../../multiplayer/services/table-session.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { getFurnitureDef } from '../../../../../shared/config/furniture-registry';
import { YARD_GAMES } from '../../../../../shared/lib/minigames/yard-games';
import { personasFor } from '../../../../../shared/config/yard-personas';
import { homeTableOpening, resolveHomeInteract } from '../../../../home/lib/home-interact';
import type { PlacedItem } from '../../../../../shared/lib/home-layout/placement';
import { useFurnitureShapes } from '../../../../../../testing/furniture-shapes';

useFurnitureShapes();

/**
 * A placed prize table opens the Play Yard's OWN lobby (doc 26 §5, #474).
 *
 * The walk-up half — which piece a press lands on, which game and table id
 * it resolves to — is `home-interact.spec.ts`. This is the other half: what
 * `plot.scene.ts` hands `TableDialogComponent` for each of the three tables
 * opens that game's lobby, straight in (no picker, no prize wall), seated,
 * and playable solo against the townsfolk the way the yard's table is.
 */

const SELF = 'owner-peer';

/** No room: every send is a no-op, exactly what happens offline. */
class SoloPartySession {
    readonly selfId = SELF;
    peers = () => [];
    announceTable = () => undefined;
    leaveTable = () => undefined;
    sendTableIntent = () => undefined;
    broadcastTableEvents = () => undefined;
    requestTableSnapshot = () => undefined;
    sendTableSnapshot = () => undefined;
}

function placed(furnitureId: string): PlacedItem {
    const def = getFurnitureDef(furnitureId)!;
    return { instanceId: `${furnitureId}-1`, furnitureId, x: 2, y: 2, rot: 0, layer: def.layer };
}

/** The scene's `play` case, minus Phaser: resolve the press, build the data. */
function pressAt(furnitureId: string): TableDialogData {
    const item = placed(furnitureId);
    const found = resolveHomeInteract({ id: 'room-0', w: 8, h: 6, placed: [item] }, { x: 2, y: 2 }, {
        readOnly: false,
    });
    expect(found?.kind).toBe('verb');
    expect(found!.target.verb.verb).toBe('play');
    return homeTableOpening(found!.target.def, found!.target.item, SELF)!;
}

async function open(data: TableDialogData) {
    const closed = new Subject<void>();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
        imports: [TableDialogComponent],
        providers: [
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: PortraitLoaderService, useValue: {} },
            { provide: PartySessionService, useClass: SoloPartySession },
            { provide: SaveService, useValue: {} },
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { closed, close: () => closed.next() } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TableDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const table = TestBed.inject(TableSessionService);
    return { fixture, table, el: fixture.nativeElement as HTMLElement, closed };
}

describe('a home game table opens the yard lobby', () => {
    afterEach(() => TestBed.inject(TableSessionService).close());

    for (const [furnitureId, gameId] of [
        ['chess_table', 'chess'],
        ['card_table', 'concentration'],
        ['gummi_table', 'gummi-drop'],
    ] as const) {
        it(`${furnitureId} → the ${gameId} lobby, seated, with townsfolk to invite`, async () => {
            const data = pressAt(furnitureId);
            const { table, el, fixture } = await open(data);

            // That game's table, at this house's id, hosted by us, in the lobby.
            expect(table.gameId()).toBe(gameId);
            expect(table.state()?.tableId).toBe(`home:${SELF}:${furnitureId}-1`);
            expect(table.state()?.phase).toBe('lobby');
            expect(table.isHost()).toBe(true);
            expect(table.mySeat()).toBe(0);

            // Straight in: the game named in the frame, no picker/prize tabs.
            expect(el.querySelector('app-pmd-tab-strip')).toBeNull();
            expect(el.textContent).toContain(YARD_GAMES[gameId].nameKey);
            expect(el.textContent).toContain('story.yard.lobby.seats');

            // Solo is a real game: the yard's personas are on offer, and one
            // takes the empty seat.
            const invites = [...el.querySelectorAll<HTMLButtonElement>('.personas button')];
            expect(invites.length).toBe(personasFor(gameId).length);
            expect(invites.length).toBeGreaterThan(0);
            invites[0].click();
            fixture.detectChanges();
            expect(table.state()?.seats.map(seat => seat.kind)).toEqual(['peer', 'npc']);
        });
    }

    it('closing the dialog stands up from the table', async () => {
        const { table, closed } = await open(pressAt('chess_table'));
        expect(table.isOpen()).toBe(true);
        closed.next();
        expect(table.isOpen()).toBe(false);
    });
});
