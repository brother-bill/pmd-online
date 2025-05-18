import { Injectable } from '@angular/core';

@Injectable({
    providedIn: 'root',
})
export class UserService {
    name = 'Bill';
    constructor() {
        this.name = 'Jill';
    }

    hasPokemon() {
        return false;
    }
}
