import { Injectable } from '@angular/core';

@Injectable({
    providedIn: 'root',
})
export class UserService {
    name = 'Bill';
    constructor() {
        console.log('UserService constructor');
        this.name = 'Jill';
    }
}
