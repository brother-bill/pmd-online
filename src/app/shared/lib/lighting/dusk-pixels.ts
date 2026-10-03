import { BALANCE } from '../../config/balance.config';

/** Pure RGBA grade. Neither source bytes nor alpha (including hidden RGB) are changed in place. */
export function duskPixels(source: Uint8ClampedArray): Uint8ClampedArray {
    if (source.length % 4 !== 0) throw new RangeError('Expected RGBA pixels');
    const result = new Uint8ClampedArray(source);
    const grade = BALANCE.lighting.grade;
    for (let offset = 0; offset < source.length; offset += 4) {
        if (source[offset + 3] === 0) continue;
        const rgb = [source[offset], source[offset + 1], source[offset + 2]];
        const green = rgb[1] > rgb[0] * grade.greenDominance && rgb[1] > rgb[2] * grade.greenDominance;
        const luma = rgb.reduce((sum, value, channel) => sum + value * grade.luma[channel], 0);
        for (let channel = 0; channel < 3; channel++) {
            // Selective desaturation leaves the warm red/yellow family intact before the single multiply.
            const value = green ? (rgb[channel] * (1 - grade.greenDesaturation)
                + luma * grade.greenDesaturation) * grade.teal[channel] : rgb[channel];
            result[offset + channel] = grade.shadowLift
                + value * grade.violetMultiply[channel] * grade.highlightCompression;
        }
    }
    return result;
}
