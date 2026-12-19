"""Bounded pixel measurements for native RAMSES screenshots."""
import struct


def frame_pixels(data):
    """Measure uncompressed RGB BMPs from the SDK; nonblack is not visual correctness."""
    if len(data) < 54 or len(data) > 64*1024*1024 or data[:2] != b'BM':
        raise ValueError('Unsupported capture')
    offset, dib = struct.unpack_from('<II', data, 10)
    width, signed_height, planes, bits, compression = struct.unpack_from('<iiHHI', data, 18)
    height = abs(signed_height)
    if (dib < 40 or offset < 14+dib or not 0 < width <= 4096 or not 0 < height <= 4096
            or planes != 1 or bits not in (24, 32) or compression != 0):
        raise ValueError('Unsupported capture layout')
    stride = ((width*bits+31)//32)*4
    if offset + height*stride > len(data):
        raise ValueError('Truncated capture')
    nonblack, colors = 0, set()
    bounds = [width, height, -1, -1]
    for row in range(height):
        y = height-1-row if signed_height > 0 else row
        for x in range(width):
            pos = offset+row*stride+x*(bits//8)
            pixel = data[pos:pos+3]
            if len(colors) < 257:
                colors.add(pixel)
            if any(pixel):
                nonblack += 1
                bounds = [min(bounds[0], x), min(bounds[1], y), max(bounds[2], x), max(bounds[3], y)]
    return dict(width=width, height=height, nonBlackPixels=nonblack,
                distinctColorsCapped257=len(colors), nonBlackBounds=bounds if nonblack else None)
