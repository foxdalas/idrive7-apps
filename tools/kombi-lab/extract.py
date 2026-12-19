#!/usr/bin/env python3
"""Extract graphics only from already decompressed KOMBI SWFL 5c57 segments.
Observed container layout: 01, entry count (u8), records (u32 BE size + 60 byte path), bodies.
This does not parse signatures, execute firmware, or establish RAMSES compatibility.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
from collections import Counter

LIMIT = 256 * 1024 * 1024
HEADER = re.compile(rb'^\[RamsesVersion:([^\]\n]+)\]\n\[GitHash:([0-9a-f]+)\]\n')


def scene_header(body, start):
    """Observed metadata/action-table layout; no interpretation of action payloads."""
    fields = ['nodes', 'cameras', 'transforms', 'renderables', 'renderStates',
              'dataLayouts', 'dataInstances', 'renderGroups', 'renderPasses',
              'renderTargets', 'renderBuffers', 'textureSamplers', 'dataBuffers',
              'animationSystems', 'textureBuffers']
    if start + 72 > len(body):
        return None
    scene_id = struct.unpack_from('<Q', body, start)[0]
    counts = dict(zip(fields, struct.unpack_from('<15I', body, start + 8)))
    name_size = struct.unpack_from('<I', body, start + 68)[0]
    end = start + 72 + name_size
    if name_size > 256 or end + 20 > len(body):
        return None
    # These eight bytes are observed in all 19 scenes but their semantics are unknown.
    if body[end:end+8] != bytes.fromhex('0001000000010000') or body[end+8:end+12] != b'RAMS':
        return None
    marker = end + 8
    actions, size = struct.unpack_from('<II', body, marker + 4)
    table = marker + 12 + size
    if not actions or actions > 1000000 or table + actions*8 > len(body):
        return None
    rows = [struct.unpack_from('<II', body, table + i*8) for i in range(actions)]
    offsets = [offset for _, offset in rows]
    if not size or any(offset >= size for offset in offsets) or offsets != sorted(offsets):
        return None
    return dict(sceneId=scene_id, name=body[start+72:end].decode('utf-8', errors='replace'),
                counts=counts, opaqueMetadata=body[end:marker].hex(), markerOffset=marker,
                actionCount=actions, actionBytes=size, actionTableOffset=table,
                highLevelOffset=table+actions*8,
                actionTypeCounts=dict(Counter(kind for kind, _ in rows)))


def graphics(data):
    if len(data) > LIMIT or len(data) < 66 or data[0] != 1 or not data[1]:
        raise ValueError('Unsupported or oversized container')
    count = data[1]
    offset = 2 + count * 64
    if offset > len(data):
        raise ValueError('Truncated file table')
    entries, seen = [], set()
    for i in range(count):
        record = data[2 + 64*i:2 + 64*(i+1)]
        size = int.from_bytes(record[:4], 'big')
        name_bytes, sep, padding = record[4:].partition(b'\0')
        if not sep or any(padding):
            raise ValueError('Invalid padded file name')
        name = name_bytes.decode('ascii')
        if not re.fullmatch(r'/eMMCgp1/[A-Za-z0-9_.-]+', name) or name in seen:
            raise ValueError('Unsafe or duplicate file name')
        seen.add(name)
        if not size or offset + size > len(data):
            raise ValueError('File exceeds container bounds: ' + name)
        if name.endswith(('.ramscene', '.ramres')):
            body = data[offset:offset+size]
            match = HEADER.match(body)
            if not match:
                raise ValueError('Missing RAMSES header: ' + name)
            # Length-prefixed strings only; strings are evidence, not a decoded scene graph.
            labels = []
            if name.endswith('.ramscene'):
                for candidate in re.finditer(rb'\|[ -~]{5,}', body):
                    start = candidate.start()
                    length = int.from_bytes(body[start-4:start], 'little') if start >= 4 else 0
                    if 5 < length <= len(candidate.group()) and length <= 2048:
                        label = body[start:start+length].decode('ascii')
                        if '|' in label[1:]:
                            labels.append({'offset': start, 'name': label})
            entries.append((dict(file=Path(name).name, sourcePath=name, offset=offset,
                bytes=size, sha256=hashlib.sha256(body).hexdigest(),
                ramsesVersion=match[1].decode(), gitHash=match[2].decode(), labels=labels,
                header=scene_header(body, match.end()) if name.endswith('.ramscene') else None), body))
        offset += size
    return entries


def load_segments(folder):
    parts = sorted((int(p.stem.rsplit('_', 1)[1], 16), p)
                   for p in folder.glob('swfl_00005c57_*.bin')
                   if int(p.stem.rsplit('_', 1)[1], 16) >= 0xda000000)
    if not parts or parts[0][0] != 0xda000000:
        raise ValueError('Missing SWFL 5c57 segment at da000000')
    total = sum(p.stat().st_size for _, p in parts)
    if total > LIMIT:
        raise ValueError('Segment set too large')
    for (a, p), (b, _) in zip(parts, parts[1:]):
        if a + p.stat().st_size != b:
            raise ValueError('Noncontiguous segments')
    return b''.join(p.read_bytes() for _, p in parts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('segments', type=Path)
    parser.add_argument('output', type=Path, help='New private output directory; never committed')
    args = parser.parse_args()
    entries = graphics(load_segments(args.segments))
    args.output.mkdir(parents=True, exist_ok=False)
    for info, body in entries:
        (args.output / info['file']).write_bytes(body)
    inventory = dict(version=1, renderer='not-validated',
        note='Names extracted from serialized strings; no message-to-object binding established.',
        files=[info for info, _ in entries])
    (args.output / 'inventory.json').write_text(json.dumps(inventory, ensure_ascii=False, indent=2))
    print('Extracted {} graphics files into {}'.format(len(entries), args.output))


if __name__ == '__main__':
    main()
