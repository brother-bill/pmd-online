import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeRoomsDialogComponent } from './home-rooms-dialog.component';

afterEach(() => TestBed.resetTestingModule());

it('names the room choices, disables the current room, and offers room, outside and cancel actions', async () => {
    const close = vi.fn();
    const data = { currentId: 'main', rooms: [
        { id: 'main', w: 12, h: 8, placed: [] },
        { id: 'ext', w: 8, h: 6, placed: [] },
    ] };
    await TestBed.configureTestingModule({
        imports: [HomeRoomsDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: DIALOG_DATA, useValue: data },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(HomeRoomsDialogComponent);
    fixture.detectChanges();
    // The dialog's own buttons; the frame's header X is not one of them.
    const buttons = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
            'button:not([data-pmd-frame-close])',
        ),
    ];
    expect(buttons).toHaveLength(4);
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].textContent).toContain('story.home.room.ext');
    // Native buttons give keyboard/touch activation; the shared dialog
    // bridge supplies gamepad focus/activation without editor input bindings.
    expect(buttons[1].tabIndex).toBe(0);
    buttons[1].click();
    expect(close).toHaveBeenLastCalledWith('ext');
    buttons[2].click();
    expect(close).toHaveBeenLastCalledWith('outside');
    buttons[3].click();
    expect(close).toHaveBeenLastCalledWith();
    expect(data.rooms[0].placed).toEqual([]);
});
