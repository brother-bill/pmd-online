import { spendable, splitPayment } from './split-payment';

describe('splitPayment — a town price between the bag and the Persian Bank', () => {
    it('pays from the bag alone when the bag covers it, bank untouched', () => {
        expect(splitPayment(300, 500, 1_000)).toEqual({ carried: 300, bank: 0 });
        expect(splitPayment(500, 500, 0)).toEqual({ carried: 500, bank: 0 });
    });

    it('empties the bag first and takes only the shortfall from the bank', () => {
        expect(splitPayment(800, 300, 1_000)).toEqual({ carried: 300, bank: 500 });
    });

    it('pays all of it from the bank when the bag is empty', () => {
        expect(splitPayment(400, 0, 400)).toEqual({ carried: 0, bank: 400 });
    });

    it('refuses when the bag and the bank together are short', () => {
        expect(splitPayment(1_001, 500, 500)).toBeNull();
        expect(splitPayment(1, 0, 0)).toBeNull();
    });

    it('pays exactly the price when the two together just cover it', () => {
        expect(splitPayment(1_000, 400, 600)).toEqual({ carried: 400, bank: 600 });
    });

    it('a free price moves nothing', () => {
        expect(splitPayment(0, 0, 0)).toEqual({ carried: 0, bank: 0 });
    });

    it('floors a fractional price and refuses a negative or non-finite one', () => {
        expect(splitPayment(99.9, 50, 100)).toEqual({ carried: 50, bank: 49 });
        expect(splitPayment(-5, 100, 100)).toBeNull();
        expect(splitPayment(Number.NaN, 100, 100)).toBeNull();
        expect(splitPayment(Number.POSITIVE_INFINITY, 100, 100)).toBeNull();
    });

    it('reads a balance that is not a whole, positive number as empty', () => {
        expect(splitPayment(100, Number.NaN, 100)).toEqual({ carried: 0, bank: 100 });
        expect(splitPayment(100, -40, 100)).toEqual({ carried: 0, bank: 100 });
        expect(splitPayment(100, 100, Number.NaN)).toEqual({ carried: 100, bank: 0 });
    });

    it('spendable is what the till can reach: bag plus bank', () => {
        expect(spendable(300, 700)).toBe(1_000);
        expect(spendable(300, Number.NaN)).toBe(300);
    });
});
