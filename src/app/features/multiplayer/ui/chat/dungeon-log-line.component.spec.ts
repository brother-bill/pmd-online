import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { HUD_ICON_PATHS } from '../../../../shared/components/hud-icon/hud-icon.component';
import { entityRef, logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { logText } from '../../../../../testing/log-text';
import { DungeonLogLineComponent } from './dungeon-log-line.component';
import { dungeonLogView } from './dungeon-log-view';

function row(line: LogLine): HTMLElement {
    const fixture = TestBed.createComponent(DungeonLogLineComponent);
    fixture.componentRef.setInput('view', dungeonLogView(line, (key, params) => logText(key, params)));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

describe('DungeonLogLineComponent', () => {
    it('a Pokémon that wants to join: the icon in place of the glyph, and a name that is only the sentence', () => {
        const line = logLine('dungeon.log.recruit.offer', { name: entityRef('neutral', 'Oddish') });
        const el = row(line);
        const icon = el.querySelector('app-hud-icon')!;
        expect(icon.getAttribute('aria-hidden')).toBe('true');
        expect(icon.querySelector('path')?.getAttribute('d')).toBe(HUD_ICON_PATHS.coop);
        expect(el.querySelector('.tone-glyph')).toBeNull();
        expect(el.getAttribute('aria-label')).toBe('Woah! Oddish wants to join your team!');
    });

    it('any other line keeps its tone glyph', () => {
        const el = row(logLine('dungeon.log.recruit.stored', { name: entityRef('neutral', 'Oddish') }));
        expect(el.querySelector('.tone-glyph')).not.toBeNull();
        expect(el.querySelector('app-hud-icon')).toBeNull();
    });
});
