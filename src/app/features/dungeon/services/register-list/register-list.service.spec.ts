import { of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { enInstant } from '../../../../../testing/en-pack';
import type { ReceiptAsk } from '../../../../shared/lib/registry/waiting-receipts';
import { registerListWorld } from '../../../../../testing/register-list-services';
import { useRecruitReceipts } from '../../../../../testing/recruit-receipts-switch';
import { RegisterListService } from './register-list.service';

const WILD: ReceiptAsk = { kind: 'wild', floor: 2, species: 'Whismur', gender: null };
const BOSS: ReceiptAsk = { kind: 'boss', slot: 0, shiny: false, gender: null };

/** The list opened by itself, and the one word to a player with no account (doc 28 §3.1.17). A new `page()` is a reload. */
function setup() {
    const world = registerListWorld();
    const opened = vi.fn(() => ({ closed: of(undefined) }));
    const confirm = vi.fn(async (_data: { title: string; body: string; notice?: boolean }) => true);
    const page = (online = true) => {
        const services = world.page([
            { provide: DialogService, useValue: { open: opened, confirm } },
            { provide: ONLINE_FEATURES, useValue: online },
            { provide: TranslationService, useValue: { instant: (key: string, params?: Record<string, unknown>) => enInstant(key, params) } },
        ]);
        return { ...services, list: TestBed.inject(RegisterListService) };
    };
    return { ...world, page, opened, confirm };
}

describe('the list after a run', () => {
    useRecruitReceipts(true);

    it('comes back after a page that closed on it, and not once it was answered', async () => {
        const s = setup();
        const run = s.page();
        await run.joins('a', 'b');
        expect(await run.list.prepare()).toBe(true);
        // The page closes while the list is open: nothing was answered.
        const town = s.page();
        expect(await town.list.prepare()).toBe(true);
        await town.list.offer();
        expect(s.opened).toHaveBeenCalledOnce();
        expect(await town.list.prepare()).toBe(false);
        expect(await s.page().list.prepare()).toBe(false);
    });

    it('sends what still waits first, so a run played offline is on it', async () => {
        const s = setup();
        s.register.state.online = false;
        const run = s.page();
        await run.joins('a');
        expect(await run.list.prepare()).toBe(false);
        s.register.state.online = true;
        expect(await s.page().list.prepare()).toBe(true);
    });

    it('is not opened over a square that was left while its chunk came in', async () => {
        const s = setup();
        const run = s.page();
        await run.joins('a');
        await run.list.prepare();
        await run.list.offer(() => false);
        expect(s.opened).not.toHaveBeenCalled();
        expect(await run.list.prepare()).toBe(true);
    });

    it('asks nothing signed out', async () => {
        const s = setup();
        s.account.id = null;
        expect(await s.page().list.prepare()).toBe(false);
        expect(s.register.calls).toEqual([]);
    });
});

describe('the line under a Pokémon that asks to join', () => {
    useRecruitReceipts(true);
    afterEach(() => vi.useRealTimers());

    const reads = (s: ReturnType<typeof setup>) => s.register.calls.length;

    it.each([
        [8, 'Can be registered after the run. 8 places left today.'],
        [1, 'Can be registered after the run. 1 place left today.'],
        [0, 'Can be registered from tomorrow. No places left today.'],
    ])('with %i places left: %s', async (places, line) => {
        const s = setup();
        s.register.state.places = places;
        const { list } = s.page();
        await list.readPlaces();
        expect(list.askLine(WILD)).toBe(line);
        expect(list.askLine(undefined)).toBe("This Pokémon can't be registered.");
    });

    it.each([
        [8, 2, 'Can be registered after the run. 2 boss places left today.'],
        [8, 1, 'Can be registered after the run. 1 boss place left today.'],
        [1, 2, 'Can be registered after the run. 1 boss place left today.'],
        [6, 0, 'Can be registered from tomorrow. No boss places left today.'],
        [0, 0, 'Can be registered from tomorrow. No places left today.'],
    ])('a boss, with %i places left and %i for bosses: %s', async (places, bossPlaces, line) => {
        const s = setup();
        Object.assign(s.register.state, { places, bossPlaces });
        const { list } = s.page();
        await list.readPlaces();
        expect(list.askLine(BOSS)).toBe(line);
    });

    it('a shiny boss uses no boss place, so it is told the places of any Pokémon', async () => {
        const s = setup();
        Object.assign(s.register.state, { places: 6, bossPlaces: 0 });
        const { list } = s.page();
        await list.readPlaces();
        expect(list.askLine({ ...BOSS, shiny: true })).toBe('Can be registered after the run. 6 places left today.');
    });

    it('counts the places down as they are taken', async () => {
        const s = setup();
        const { list, open, joins } = s.page();
        await joins('a');
        await open.refresh();
        await open.register(open.choices().map(({ receipt }) => receipt));
        expect(list.askLine(WILD)).toBe('Can be registered after the run. 7 places left today.');
    });

    it('leaves out a number it has not heard, asks for it behind the question, and has it for the next', async () => {
        const s = setup();
        const { list, open } = s.page();
        expect(list.askLine(WILD)).toBe('Can be registered after the run.');
        await vi.waitFor(() => expect(open.placesToday()).not.toBeNull());
        expect(list.askLine(WILD)).toBe('Can be registered after the run. 8 places left today.');
        expect(reads(s)).toBe(1);
        await list.readPlaces();
        expect(reads(s)).toBe(1);
    });

    it('leaves out yesterday\'s number, and says no number while the Guild is out of reach', async () => {
        const s = setup();
        s.register.state.places = 0;
        const { list } = s.page();
        await list.readPlaces();
        s.register.state.online = false;
        vi.setSystemTime(Date.now() + 26 * 60 * 60 * 1000);
        expect(list.askLine(WILD)).toBe('Can be registered after the run.');
        await list.readPlaces();
        expect(list.askLine(WILD)).toBe('Can be registered after the run.');
    });

    it('is not there with no account, or in a build with no server', () => {
        const s = setup();
        expect(s.page(false).list.askLine(WILD)).toBeUndefined();
        s.account.id = null;
        const { list } = s.page();
        expect(list.askLine(WILD)).toBeUndefined();
        expect(list.askLine(undefined)).toBeUndefined();
        expect(reads(s)).toBe(0);
    });

    it('a shiny that joined is told of only when it can\'t be registered, and with no account none can', () => {
        const s = setup();
        const line = 'story.register.run.shiny-stays';
        const { list } = s.page();
        expect(list.shinyLine(WILD)).toBeUndefined();
        expect(list.shinyLine(undefined)).toBe(line);
        expect(s.page(false).list.shinyLine(undefined)).toBeUndefined();
        s.account.id = null;
        expect(s.page().list.shinyLine(WILD)).toBe(line);
    });
});

describe('with the switch off', () => {
    useRecruitReceipts(false);

    it('nothing is read, and nothing said', async () => {
        const s = setup();
        const run = s.page();
        expect(await run.list.prepare()).toBe(false);
        expect(run.list.askLine(undefined)).toBeUndefined();
        expect(run.list.shinyLine(undefined)).toBeUndefined();
        s.account.id = null;
        await s.page().list.sayNoAccount();
        expect(s.confirm).not.toHaveBeenCalled();
    });
});

describe('no account', () => {
    useRecruitReceipts(true);

    it('is said once per save, reloads included', async () => {
        const s = setup();
        s.account.id = null;
        const one = s.page();
        await one.list.sayNoAccount();
        await one.list.sayNoAccount();
        await s.page().list.sayNoAccount();
        expect(s.confirm).toHaveBeenCalledOnce();
        expect(s.confirm.mock.calls[0][0]).toMatchObject({ notice: true, body: enInstant('story.register.no-account.body') });
    });

    it('is said again when the page closed before it was read', async () => {
        const s = setup();
        s.account.id = null;
        s.confirm.mockReturnValueOnce(new Promise(() => undefined));
        void s.page().list.sayNoAccount();
        await vi.waitFor(() => expect(s.confirm).toHaveBeenCalledOnce());
        await s.page().list.sayNoAccount();
        expect(s.confirm).toHaveBeenCalledTimes(2);
    });

    it('is not said to a player who has one, or in a build with no server', async () => {
        const s = setup();
        await s.page().list.sayNoAccount();
        s.account.id = null;
        await s.page(false).list.sayNoAccount();
        expect(s.confirm).not.toHaveBeenCalled();
    });
});
