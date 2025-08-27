import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DialogPokemonSelectorComponent } from './pokemon-selector-dialog.component';

describe('DialogDungeonGeneratorComponent', () => {
    let component: DialogPokemonSelectorComponent;
    let fixture: ComponentFixture<DialogPokemonSelectorComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [DialogPokemonSelectorComponent],
        }).compileComponents();

        fixture = TestBed.createComponent(DialogPokemonSelectorComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});
