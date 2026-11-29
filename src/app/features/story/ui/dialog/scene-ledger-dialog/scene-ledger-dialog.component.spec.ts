import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { SceneLedgerDialogComponent } from './scene-ledger-dialog.component';
import { SceneLedgerService } from '../../../services/scene-ledger.service';
import type { SceneLedgerGroup } from '../../../lib/scene-ledger';
import { enText } from '../../../../../../testing/en-pack';

const transStub = {
    instant: (key: string) => {
        try {
            return enText(key);
        } catch {
            return key;
        }
    },
};

const GROUPS: SceneLedgerGroup[] = [
    {
        campaignId: 'act1',
        nameKey: 'story.campaign.act1.name',
        rows: [
            { beatId: 'act1.awakening', titleKey: 'story.ledger.scene.act1-awakening' },
            { beatId: 'act1.bidoof', titleKey: 'story.ledger.scene.act1-bidoof' },
        ],
    },
    {
        campaignId: 'square',
        nameKey: 'story.campaign.square.name',
        rows: [{ beatId: 'square.charter', titleKey: 'story.ledger.scene.square-charter' }],
    },
];

async function render(groups: SceneLedgerGroup[]) {
    let finish: (value: boolean) => void = () => undefined;
    const replay = vi.fn(() => new Promise<boolean>(resolve => (finish = resolve)));
    await TestBed.configureTestingModule({
        imports: [SceneLedgerDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close: vi.fn() } },
            { provide: TranslationService, useValue: transStub },
            { provide: SceneLedgerService, useValue: { groups: async () => groups, replay } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SceneLedgerDialogComponent);
    fixture.detectChanges();
    // The rows arrive over a few promise hops (read, then, finally).
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, replay, finish: (value: boolean) => finish(value) };
}

describe('SceneLedgerDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('lists each act under its name, each seen scene as a lib card button with its title', async () => {
        const { el } = await render(GROUPS);
        const acts = [...el.querySelectorAll('.ledger-act')].map(h => h.textContent?.trim());
        expect(acts).toEqual([enText('story.campaign.act1.name'), enText('story.campaign.square.name')]);
        const rows = [...el.querySelectorAll<HTMLButtonElement>('.ledger-row')];
        expect(rows.map(row => row.getAttribute('data-beat'))).toEqual(['act1.awakening', 'act1.bidoof', 'square.charter']);
        for (const row of rows) {
            expect(row.tagName).toBe('BUTTON');
            expect(row.getAttribute('type')).toBe('button');
            expect(row.hasAttribute('libgamebtn')).toBe(true);
            expect(row.getAttribute('variant')).toBe('card');
        }
        expect(rows[0].textContent).toContain(enText('story.ledger.scene.act1-awakening'));
        // Each act's list is named by its heading.
        const list = el.querySelector('.ledger-rows')!;
        expect(el.querySelector(`#${list.getAttribute('aria-labelledby')}`)?.textContent?.trim()).toBe(enText('story.campaign.act1.name'));
    });

    it('replays the chosen scene, and ignores another press until it ends', async () => {
        const { fixture, el, replay, finish } = await render(GROUPS);
        const rows = el.querySelectorAll<HTMLButtonElement>('.ledger-row');
        rows[1].click();
        rows[0].click();
        fixture.detectChanges();
        expect(replay).toHaveBeenCalledTimes(1);
        expect(replay).toHaveBeenCalledWith('act1.bidoof');
        expect(rows[1].getAttribute('aria-busy')).toBe('true');
        finish(true);
        await new Promise(resolve => setTimeout(resolve));
        fixture.detectChanges();
        rows[0].click();
        expect(replay).toHaveBeenLastCalledWith('act1.awakening');
    });

    it('says so when the save has seen no scene yet', async () => {
        const { el } = await render([]);
        expect(el.querySelector('[data-testid="scene-ledger-empty"]')?.textContent).toContain(enText('story.ledger.empty'));
        expect(el.querySelector('.ledger-row')).toBeNull();
    });

    it('keeps the scroll on the frame body: a short list of cards, not a chooser', async () => {
        const { el } = await render(GROUPS);
        const frame = el.querySelector('app-pmd-dialog-frame')!;
        expect(frame.classList.contains('scroll-child')).toBe(false);
        expect(frame.classList.contains('scroll-none')).toBe(false);
    });
});
