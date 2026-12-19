#!/usr/bin/env python3
"""Convert the observed RAMSES 19 HUD subset for the pinned October 2018 viewer.

Offline copies only. Unsupported objects (including OEM fonts/text) stop conversion.
This establishes serialization compatibility, not firmware or signal compatibility.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
from extract import HEADER, LIMIT, scene_header

PROFILE = 'kombi-19-hud-to-october-2018'
SDK = 'f394d76833b7bfe7155bd511cd600992886867cc'
MAX_COUNT = 100000


class Reader:
    def __init__(self, data, start=0, end=None):
        self.data, self.pos = data, start
        self.end = len(data) if end is None else end
        if not 0 <= start <= self.end <= len(data):
            raise ValueError('Invalid section bounds')

    def take(self, size):
        if size < 0 or self.pos + size > self.end:
            raise ValueError('Truncated section at byte {}'.format(self.pos))
        value = self.data[self.pos:self.pos + size]
        self.pos += size
        return value

    def u32(self):
        return struct.unpack('<I', self.take(4))[0]

    def count(self):
        n = self.u32()
        if n > MAX_COUNT:
            raise ValueError('Excessive collection count')
        return n

    def string(self):
        size = self.u32()
        if size > 8192:
            raise ValueError('Excessive string length')
        return self.take(size).decode('utf-8')

    def ids(self):
        return [self.u32() for _ in range(self.count())]

    def finish(self):
        if self.pos != self.end:
            raise ValueError('Unconsumed bytes at {}'.format(self.pos))


def header(data):
    match = HEADER.match(data)
    if len(data) > LIMIT or not match or match.group(1, 2) != (b'19.0.0', b'7945ed1'):
        raise ValueError('Not the observed RAMSES 19.0.0 / 7945ed1 profile')
    return match.end()


def resources(data, allow_fonts=False):
    start = header(data)
    offsets = Reader(data, start)
    high, low = struct.unpack('<QQ', offsets.take(16))
    if high != offsets.pos or low >= len(data):
        raise ValueError('Invalid resource section offsets')
    r = Reader(data, high, low)
    total, types = r.count(), r.count()
    rows, seen_types, seen_ids, seen_resources = [], set(), set(), set()
    for _ in range(types):
        kind, count = r.u32(), r.count()
        if kind in seen_types:
            raise ValueError('Duplicate resource type block')
        seen_types.add(kind)
        if kind not in {21, 55, *range(58, 67)} and not (allow_fonts and kind == 67):
            raise ValueError('Unsupported resource type {} (fonts/text are not implemented)'.format(kind))
        for _ in range(count):
            offset, oid, name = r.pos, r.u32(), r.string()
            content, resource_id = r.take(16).hex(), r.take(16).hex()
            if oid in seen_ids or resource_id in seen_resources:
                raise ValueError('Duplicate resource identity')
            seen_ids.add(oid)
            seen_resources.add(resource_id)
            row = dict(offset=offset, type=kind, id=oid, name=name,
                       contentHash=content, resourceId=resource_id)
            if kind == 67:
                row['fontKind'] = r.u32()
                if row['fontKind'] not in (1, 2):
                    raise ValueError('Unsupported font representation')
            elif 58 <= kind <= 66:
                row.update(elements=r.u32(), dataType=r.u32())
            elif kind == 55:
                row.update(width=r.u32(), height=r.u32(), format=r.u32())
            else:
                row['uniforms'] = [dict(name=r.string(), dataType=r.u32(), elements=r.u32(),
                                        semantic=r.u32(), textureType=r.u32()) for _ in range(r.count())]
                row['attributes'] = [dict(name=r.string(), dataType=r.u32(), semantic=r.u32())
                                     for _ in range(r.count())]
            row['end'] = r.pos
            rows.append(row)
    r.finish()
    if len(rows) != total:
        raise ValueError('Resource count mismatch')
    # Validate the observed low-level table without decoding resource payloads.
    toc = Reader(data, low)
    count = toc.count()
    entries = []
    for _ in range(count):
        kind = toc.u32()
        content = toc.take(16).hex()
        unpacked, packed, offset, size = struct.unpack('<4I', toc.take(16))
        if kind not in range(1, 9 if allow_fonts else 7) or max(unpacked, packed, size) > LIMIT or not size:
            raise ValueError('Unsupported or excessive low-level resource')
        entries.append((offset, size, content))
    end = toc.pos
    contents = set()
    for offset, size, content in sorted(entries):
        if offset < end or offset + size > len(data) or content in contents:
            raise ValueError('Overlapping, truncated or duplicate low-level resource')
        end = offset + size
        contents.add(content)
    if any(row['contentHash'] not in contents for row in rows):
        raise ValueError('High-level resource has no low-level content')
    return rows


def convert(scene, resource_data):
    start = header(scene)
    metadata = scene_header(scene, start)
    if not metadata:
        raise ValueError('Unsupported scene metadata/action table')
    resource_rows = resources(resource_data)
    effects = {}
    for row in resource_rows:
        if row['type'] == 21:
            if row['contentHash'] in effects:
                raise ValueError('Ambiguous effect content identity')
            effects[row['contentHash']] = row['resourceId']
    effect_ids = set(effects.values())
    r = Reader(scene, metadata['highLevelOffset'])
    scene_object, scene_name = r.u32(), r.string()
    r.take(8)  # maximum latency
    total, types = r.count(), r.count()
    edits, objects, seen_types, seen_ids, references = [], [], set(), {scene_object}, []

    def edit(offset, size, replacement, reason):
        edits.append(dict(offset=offset, before=scene[offset:offset+size].hex(),
                          after=replacement.hex(), reason=reason))

    for _ in range(types):
        block, kind, count = r.pos, r.u32(), r.count()
        if kind in seen_types:
            raise ValueError('Duplicate scene type block')
        seen_types.add(kind)
        if kind not in {8, 10, 11, 14, 15, 17, 26, 27, 70, 71, 73}:
            raise ValueError('Unsupported scene object type {}'.format(kind))
        if kind in (70, 71, 73):
            edit(block, 4, struct.pack('<I', kind-3), 'October SDK object type')
        for _ in range(count):
            offset, oid, name = r.pos, r.u32(), r.string()
            if oid in seen_ids:
                raise ValueError('Duplicate scene object identity')
            seen_ids.add(oid)
            row = dict(offset=offset, type=kind, id=oid, name=name)
            if kind == 8:
                r.take(12)
                if (r.u32(), r.u32()) != (0, 0):
                    raise ValueError('Nested animation objects are not supported')
            elif kind in (10, 11, 14):
                r.take(12)
            elif kind == 15:
                r.take(16)
                references.extend([(r.u32(), 26), (r.u32(), 27)])
            elif kind == 17:
                r.take(16)
            elif kind == 26:
                if r.take(16).hex() not in effect_ids:
                    raise ValueError('Unresolved appearance effect')
                r.take(12)
                r.take(r.count()*9)
            elif kind == 27:
                field, effect = r.pos, r.take(16).hex()
                if effect not in effects:
                    raise ValueError('Unresolved geometry effect')
                edit(field, 16, bytes.fromhex(effects[effect]), 'Effect content hash to resource ID')
                r.take(12)
            elif kind == 70:
                r.take(4)
                references.extend((oid, 15) for oid in r.ids())
                field = r.pos
                if r.u32() != 0:
                    raise ValueError('RenderGroup text collection requires the explicit static preview mode')
                edit(field, 4, b'', 'Empty RenderGroup text collection')
                references.extend((oid, 70) for oid in r.ids())
            elif kind == 71:
                r.take(4)
                references.append((r.u32(), 17))
                if r.u32() != 0:
                    raise ValueError('Render targets are unsupported in this HUD profile')
                references.extend((oid, 70) for oid in r.ids())
            elif kind == 73:
                if r.u32() != 55:
                    raise ValueError('Only Texture2D samplers are supported')
                r.take(4)
            objects.append(row)
    r.finish()
    if len(objects) != total:
        raise ValueError('Scene object count mismatch')
    object_types = {row['id']: row['type'] for row in objects}
    if any(object_types.get(oid) != kind for oid, kind in references):
        raise ValueError('Unresolved or mismatched scene object reference')
    edit(metadata['markerOffset']-8, 8, b'', 'Observed opaque metadata extension')
    output = bytearray(scene)
    boundary = len(scene)
    for change in sorted(edits, key=lambda x: x['offset'], reverse=True):
        offset, size = change['offset'], len(bytes.fromhex(change['before']))
        if offset + size > boundary:
            raise ValueError('Overlapping conversion edits')
        output[offset:offset+size] = bytes.fromhex(change['after'])
        boundary = offset
    manifest = dict(profile=PROFILE, targetSdk=SDK, sceneName=scene_name,
                    sourceSceneSha256=hashlib.sha256(scene).hexdigest(),
                    outputSceneSha256=hashlib.sha256(output).hexdigest(),
                    unchangedResourcesSha256=hashlib.sha256(resource_data).hexdigest(),
                    edits=sorted(edits, key=lambda x: x['offset']), objects=objects,
                    resources=resource_rows,
                    limitations=['No OEM executable emulation', 'No signal bindings',
                                 'No CarPlay video input', 'No font/text conversion'])
    return bytes(output), manifest


def read_bounded(path):
    if path.stat().st_size > LIMIT:
        raise ValueError('Input too large')
    with path.open('rb') as stream:
        data = stream.read(LIMIT+1)
    if len(data) > LIMIT:
        raise ValueError('Input too large')
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', type=Path)
    parser.add_argument('output', type=Path, help='New private directory')
    parser.add_argument('--scene', default='HUD_High3_Navi')
    args = parser.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*', args.scene):
        parser.error('Invalid scene basename')
    scene = read_bounded(args.assets/(args.scene+'.ramscene'))
    resource_data = read_bounded(args.assets/(args.scene+'_resources.ramres'))
    converted, manifest = convert(scene, resource_data)
    args.output.mkdir(parents=True, exist_ok=False)
    (args.output/(args.scene+'.ramscene')).write_bytes(converted)
    (args.output/(args.scene+'_resources.ramres')).write_bytes(resource_data)
    (args.output/'conversion.json').write_text(json.dumps(manifest, indent=2))
    print('Converted {} objects; {} explicit edits. Resources unchanged.'.format(
        len(manifest['objects']), len(manifest['edits'])))


if __name__ == '__main__':
    main()
