#!/usr/bin/env python3
"""Offline extraction of the observed KOMBI 160_002_002 eMMCboot LZ4 table.

Input: already decompressed SWFL 5c58 segments. No firmware is executed or changed.
Addresses are table values, not verified live process addresses or patch locations.
"""
import argparse
import ctypes
import ctypes.util
import hashlib
import json
from pathlib import Path
import re
import struct

BASE = 0xa000
LIMIT = 128 * 1024 * 1024
SEGMENTS = ((0xd2000000, 0x100000), (0xd2100000, 0x100000),
            (0xd2200000, 0xe00000), (0xd3000000, 0x1000000))
TERMS = re.compile(rb'(NaviBB|NavigationContainer|NaviMask|NaviJunctionView|'
                   rb'ReducedGuidingMode|DCSM_Map|DCSM_LaneGuiding|MAP REQ|CONTENT LOCK)')


def records(data, base=BASE):
    if len(data) > LIMIT or base < 0 or base + 16 > len(data):
        raise ValueError('Invalid image bounds')
    if data[base:base+8] != b'eMMCboot':
        raise ValueError('Missing observed eMMCboot header')
    revision, count = struct.unpack_from('<II', data, base+8)
    if revision != 20 or not 1 <= count <= 256:
        raise ValueError('Unsupported table header')
    table_end = base + 16 + count * 24
    if table_end > len(data):
        raise ValueError('Truncated table')
    rows, previous_end, total = [], table_end, 0
    for i in range(count):
        offset, address, packed, size, memory_size, flags = struct.unpack_from('<6I', data, base+16+i*24)
        start, end = base+offset, base+offset+packed
        total += size
        if (start < previous_end or end > len(data) or not 0 < packed <= LIMIT or
                not 0 < size <= 32*1024*1024 or memory_size < size or total > LIMIT):
            raise ValueError('Invalid or overlapping payload range')
        rows.append(dict(index=i, offset=offset, address=address, compressedBytes=packed,
                         bytes=size, memoryBytes=memory_size, opaqueFlags=flags))
        previous_end = end
    return rows


def extract(source, output, library):
    chunks, sources = [], []
    for address, size in SEGMENTS:
        path = source / ('swfl_00005c58_%08x.bin' % address)
        if path.stat().st_size != size:
            raise ValueError('Unexpected segment size: ' + path.name)
        chunk = path.read_bytes()
        chunks.append(chunk)
        sources.append(dict(file=path.name, bytes=size, sha256=hashlib.sha256(chunk).hexdigest()))
    data = b''.join(chunks)
    if data[:4] != b'ipk.':
        raise ValueError('Missing IPK header')
    rows = records(data)
    lib = ctypes.CDLL(library)
    decode = lib.LZ4_decompress_safe
    decode.argtypes = [ctypes.c_char_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
    decode.restype = ctypes.c_int
    output.mkdir(parents=True, exist_ok=False)
    matches = []
    # Scan contiguous address ranges together so strings spanning records survive.
    runs = []
    for row in rows:
        start = BASE + row['offset']
        buf = ctypes.create_string_buffer(row['bytes'])
        actual = decode(data[start:start+row['compressedBytes']], buf, row['compressedBytes'], row['bytes'])
        if actual != row['bytes']:
            raise ValueError('LZ4 output length mismatch at record ' + str(row['index']))
        raw = buf.raw
        row['file'] = '%03d_%08x.bin' % (row['index'], row['address'])
        row['sha256'] = hashlib.sha256(raw).hexdigest()
        (output / row['file']).write_bytes(raw)
        if runs and runs[-1][0] + len(runs[-1][1]) == row['address']:
            runs[-1][1].extend(raw)
        else:
            runs.append((row['address'], bytearray(raw)))
    for address, raw in runs:
        for match in re.finditer(rb'[ -~]{6,}', raw):
            if TERMS.search(match.group()) and len(match.group()) <= 1024:
                matches.append(dict(tableAddress=hex(address+match.start()), text=match.group().decode('ascii')))
    report = dict(version=1, sources=sources, records=rows, matches=matches,
                  limitation='Static names only. Conditions, runtime addresses and signal bindings unverified.')
    (output/'native-image.json').write_text(json.dumps(report, indent=2)+'\n')
    return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path)
    p.add_argument('output', type=Path, help='New directory for local extracted data')
    p.add_argument('--lz4-library', default=ctypes.util.find_library('lz4'))
    args = p.parse_args()
    if not args.lz4_library:
        p.error('Specify --lz4-library with the installed liblz4 path')
    report = extract(args.source, args.output, args.lz4_library)
    print('{} records decoded; {} navigation/slot string matches'.format(len(report['records']), len(report['matches'])))
