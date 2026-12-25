import { of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { registerListWorld } from '../../../../../testing/register-list-services';
import { useRecruitReceipts } from '../../../../../testing/recruit-receipts-switch';
import { RegisterListService } from './register-list.service';

/** The list opened by itself, and the one word to a player with no account (doc 28 §3.1.17). A new `page()` is a reload. */
function setup() {
    const world = registerListWorld();
    const opened = vi.fn(() => ({ closed: of(undefined) }));
    const confirm = vi.fn(async (_data: { title: string; body: string; notice?: boolean }) => true);
    const page = (online = true) => {
        const services = world.page([
            { provide: DialogService, useValue: { open: opened, confirm } },
            { provide: ONLINE_FEATURES, useValue: online },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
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

describe('with the switch off', () => {
    useRecruitReceipts(false);

    it('nothing is read, and nothing said', async () => {
        const s = setup();
        const run = s.page();
        expect(await run.list.prepare()).toBe(false);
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
        expect(s.confirm.mock.calls[0][0]).toMatchObject({ notice: true, body: 'story.register.no-account.body' });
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
