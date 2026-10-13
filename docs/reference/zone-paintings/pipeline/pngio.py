"""Stdlib-only PNG decode/encode for the zone-painting pipeline.

Pure Python on purpose: the boxes that run this (the fleet container, the
host's bare python3) do not all have an imaging library, and the job is
small — 70 GBA-sized captures — so speed does not matter and portability
does.

Decode accepts every colour type and the 1/2/4/8-bit depths, palette
transparency (tRNS) and Adam7 interlacing, and always returns 8-bit RGBA.
16-bit sources are refused rather than reduced: a GBA capture is never
16-bit, so one would mean the file is not what the catalogue says it is.

Encode always writes 8-bit RGBA, non-interlaced, zlib level 9, with the
per-row filter picked by the usual minimum-sum-of-absolute-differences
heuristic. The output is a pure function of the pixels, so two runs (or two
boxes on the same Python) produce byte-identical files and cdn.plan's MD5
check reports them `same`.
"""
import struct
import zlib

SIGNATURE = b'\x89PNG\r\n\x1a\n'

# Adam7 passes: (x start, y start, x step, y step).
ADAM7 = (
    (0, 0, 8, 8),
    (4, 0, 8, 8),
    (0, 4, 4, 8),
    (2, 0, 4, 4),
    (0, 2, 2, 4),
    (1, 0, 2, 2),
    (0, 1, 1, 2),
)

CHANNELS = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}


class PngError(ValueError):
    pass


class Image:
    """8-bit RGBA, row-major, `rgba` is a bytearray of width*height*4."""

    __slots__ = ('width', 'height', 'rgba', 'source_mode')

    def __init__(self, width, height, rgba, source_mode='RGBA'):
        if len(rgba) != width * height * 4:
            raise PngError(f'pixel buffer is {len(rgba)} bytes, expected {width * height * 4}')
        self.width = width
        self.height = height
        self.rgba = rgba
        # e.g. "P4" (4-bit palette), "RGB8", "RGBA8" — reported, never used for output.
        self.source_mode = source_mode

    def pixel(self, x, y):
        i = (y * self.width + x) * 4
        return tuple(self.rgba[i:i + 4])

    def row(self, y):
        w4 = self.width * 4
        return bytes(self.rgba[y * w4:(y + 1) * w4])

    def column(self, x):
        w4 = self.width * 4
        return b''.join(bytes(self.rgba[y * w4 + x * 4:y * w4 + x * 4 + 4]) for y in range(self.height))

    def crop(self, x0, y0, x1, y1):
        """Half-open box [x0, x1) × [y0, y1)."""
        if not (0 <= x0 < x1 <= self.width and 0 <= y0 < y1 <= self.height):
            raise PngError(f'crop box {(x0, y0, x1, y1)} outside {self.width}x{self.height}')
        w4 = self.width * 4
        out = bytearray()
        for y in range(y0, y1):
            out += self.rgba[y * w4 + x0 * 4:y * w4 + x1 * 4]
        return Image(x1 - x0, y1 - y0, out, self.source_mode)


def _paeth(a, b, c):
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def _unfilter(data, offset, rows, stride, bpp):
    """Reverse the per-row filters of one (sub)image. Returns (rows, new offset)."""
    out = []
    prev = bytearray(stride)
    for _ in range(rows):
        ftype = data[offset]
        line = bytearray(data[offset + 1:offset + 1 + stride])
        if len(line) != stride:
            raise PngError('truncated image data')
        offset += 1 + stride
        if ftype == 0:
            pass
        elif ftype == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 0xFF
        elif ftype == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif ftype == 3:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif ftype == 4:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                upleft = prev[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + _paeth(left, prev[i], upleft)) & 0xFF
        else:
            raise PngError(f'unknown filter type {ftype}')
        out.append(line)
        prev = line
    return out, offset


def _samples(line, width, channels, depth):
    """Unpack one unfiltered row into a flat list of integer samples."""
    if depth == 8:
        return list(line[:width * channels])
    per_byte = 8 // depth
    mask = (1 << depth) - 1
    out = []
    n = width * channels
    for byte in line:
        for k in range(per_byte):
            out.append((byte >> (8 - depth * (k + 1))) & mask)
            if len(out) == n:
                return out
    return out


def decode(blob):
    if blob[:8] != SIGNATURE:
        raise PngError('not a PNG (bad signature)')
    pos = 8
    ihdr = None
    palette = None
    trns = None
    idat = bytearray()
    while pos < len(blob):
        if pos + 8 > len(blob):
            raise PngError('truncated chunk header')
        (length,) = struct.unpack('>I', blob[pos:pos + 4])
        ctype = blob[pos + 4:pos + 8]
        body = blob[pos + 8:pos + 8 + length]
        if len(body) != length:
            raise PngError(f'truncated {ctype!r} chunk')
        (crc,) = struct.unpack('>I', blob[pos + 8 + length:pos + 12 + length])
        if zlib.crc32(ctype + body) & 0xFFFFFFFF != crc:
            raise PngError(f'CRC mismatch in {ctype!r}')
        pos += 12 + length
        if ctype == b'IHDR':
            ihdr = struct.unpack('>IIBBBBB', body)
        elif ctype == b'PLTE':
            palette = [tuple(body[i:i + 3]) for i in range(0, len(body), 3)]
        elif ctype == b'tRNS':
            trns = bytes(body)
        elif ctype == b'IDAT':
            idat += body
        elif ctype == b'IEND':
            break
    if ihdr is None:
        raise PngError('no IHDR')
    width, height, depth, color, comp, filt, interlace = ihdr
    if comp != 0 or filt != 0:
        raise PngError('unsupported compression/filter method')
    if color not in CHANNELS:
        raise PngError(f'unknown colour type {color}')
    if depth == 16:
        raise PngError('16-bit PNG: not expected for a GBA capture — inspect the file')
    if depth not in (1, 2, 4, 8) or (color in (2, 4, 6) and depth != 8):
        raise PngError(f'invalid bit depth {depth} for colour type {color}')
    if color == 3 and palette is None:
        raise PngError('palette image without PLTE')

    channels = CHANNELS[color]
    bpp = max(1, channels * depth // 8)
    raw = zlib.decompress(bytes(idat))

    def to_rgba(samples, n):
        px = bytearray(n * 4)
        if color == 6:
            px[:] = bytes(samples)
        elif color == 2:
            key = struct.unpack('>HHH', trns) if trns and len(trns) == 6 else None
            for i in range(n):
                r, g, b = samples[i * 3:i * 3 + 3]
                a = 0 if key and (r, g, b) == key else 255
                px[i * 4:i * 4 + 4] = bytes((r, g, b, a))
        elif color == 3:
            alphas = trns or b''
            for i in range(n):
                idx = samples[i]
                if idx >= len(palette):
                    raise PngError(f'palette index {idx} out of range ({len(palette)} entries)')
                r, g, b = palette[idx]
                a = alphas[idx] if idx < len(alphas) else 255
                px[i * 4:i * 4 + 4] = bytes((r, g, b, a))
        else:
            scale = 255 // ((1 << depth) - 1)
            key = struct.unpack('>H', trns)[0] if color == 0 and trns and len(trns) == 2 else None
            for i in range(n):
                if color == 4:
                    v, a = samples[i * 2], samples[i * 2 + 1]
                else:
                    v = samples[i]
                    a = 0 if key is not None and v == key else 255
                g = v * scale
                px[i * 4:i * 4 + 4] = bytes((g, g, g, a))
        return px

    rgba = bytearray(width * height * 4)
    if interlace == 0:
        stride = (width * channels * depth + 7) // 8
        rows, _ = _unfilter(raw, 0, height, stride, bpp)
        for y, line in enumerate(rows):
            rgba[y * width * 4:(y + 1) * width * 4] = to_rgba(_samples(line, width, channels, depth), width)
    elif interlace == 1:
        offset = 0
        for x0, y0, dx, dy in ADAM7:
            pw = (width - x0 + dx - 1) // dx if width > x0 else 0
            ph = (height - y0 + dy - 1) // dy if height > y0 else 0
            if pw == 0 or ph == 0:
                continue
            stride = (pw * channels * depth + 7) // 8
            rows, offset = _unfilter(raw, offset, ph, stride, bpp)
            for j, line in enumerate(rows):
                px = to_rgba(_samples(line, pw, channels, depth), pw)
                y = y0 + j * dy
                for i in range(pw):
                    x = x0 + i * dx
                    o = (y * width + x) * 4
                    rgba[o:o + 4] = px[i * 4:i * 4 + 4]
    else:
        raise PngError(f'unknown interlace method {interlace}')

    mode = {0: 'L', 2: 'RGB', 3: 'P', 4: 'LA', 6: 'RGBA'}[color] + str(depth)
    return Image(width, height, rgba, mode)


def read(path):
    with open(path, 'rb') as f:
        return decode(f.read())


def _chunk(ctype, body):
    return struct.pack('>I', len(body)) + ctype + body + struct.pack('>I', zlib.crc32(ctype + body) & 0xFFFFFFFF)


def _filter_rows(img):
    """Pick a filter per row by minimum sum of |signed residual| (libpng's heuristic)."""
    bpp = 4
    stride = img.width * 4
    prev = bytes(stride)
    out = bytearray()
    for y in range(img.height):
        line = img.row(y)
        left = bytes(bpp) + line[:-bpp]
        upleft = bytes(bpp) + prev[:-bpp]
        candidates = (
            (0, line),
            (1, bytes((line[i] - left[i]) & 0xFF for i in range(stride))),
            (2, bytes((line[i] - prev[i]) & 0xFF for i in range(stride))),
            (3, bytes((line[i] - ((left[i] + prev[i]) >> 1)) & 0xFF for i in range(stride))),
            (4, bytes((line[i] - _paeth(left[i], prev[i], upleft[i])) & 0xFF for i in range(stride))),
        )
        best = min(candidates, key=lambda c: (sum(b if b < 128 else 256 - b for b in c[1]), c[0]))
        out.append(best[0])
        out += best[1]
        prev = line
    return bytes(out)


def _unfiltered_rows(img):
    w4 = img.width * 4
    return b''.join(b'\x00' + bytes(img.rgba[y * w4:(y + 1) * w4]) for y in range(img.height))


def encode(img, fast=False):
    """`fast` skips the filter search (filter 0 everywhere): for previews, never for staged art."""
    ihdr = struct.pack('>IIBBBBB', img.width, img.height, 8, 6, 0, 0, 0)
    idat = zlib.compress(_unfiltered_rows(img) if fast else _filter_rows(img), 9)
    return SIGNATURE + _chunk(b'IHDR', ihdr) + _chunk(b'IDAT', idat) + _chunk(b'IEND', b'')


def write(path, img, fast=False):
    blob = encode(img, fast)
    with open(path, 'wb') as f:
        f.write(blob)
    return blob
