#!/usr/bin/env python3
"""Explicit, incomplete static preview of RAMSES 19 main scenes. No dynamic text.

Combines shared Init/Main resources, retains text transforms as non-drawing groups,
and inventories omitted text. This is a diagnostic viewing copy, never a car patch.
"""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import struct
from adapter19 import Reader, header, resources, convert, read_bounded
from extract import LIMIT, scene_header


def u32(*values):
    return struct.pack('<'+'I'*len(values), *values)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def parse_scene(data):
    metadata = scene_header(data, header(data))
    if not metadata:
        raise ValueError('Unsupported scene metadata')
    r = Reader(data, metadata['highLevelOffset'])
    scene_id, name = r.u32(), r.string()
    r.take(8)
    counter = r.pos
    total, types = r.count(), r.count()
    rows, seen, type_ids = [], {scene_id}, set()
    for _ in range(types):
        kind, count = r.u32(), r.count()
        if kind in type_ids:
            raise ValueError('Duplicate scene type block')
        if kind not in {8, 10, 11, 14, 15, 17, 26, 27, 68, 69, 70, 71, 73, 93}:
            raise ValueError('Unsupported static scene object type {}'.format(kind))
        type_ids.add(kind)
        for _ in range(count):
            row = dict(offset=r.pos, type=kind, id=r.u32(), name=r.string(), bodyOffset=r.pos)
            if row['id'] in seen:
                raise ValueError('Duplicate object identity')
            seen.add(row['id'])
            if kind == 8:
                r.take(12)
                if (r.u32(), r.u32()) != (0, 0):
                    raise ValueError('Nested animation objects are unsupported')
            elif kind in (10, 11, 14):
                r.take(12)
            elif kind == 15:
                row.update(nodeHandle=r.u32(), visibility=r.u32(), transformHandle=r.u32(),
                           renderableHandle=r.u32(), appearance=r.u32(), geometry=r.u32())
            elif kind == 17:
                r.take(16)
            elif kind == 26:
                r.take(28)
                r.take(r.count()*9)
            elif kind == 27:
                r.take(28)
            elif kind == 68:
                row.update(nodeHandle=r.u32(), visibility=r.u32(), transformHandle=r.u32(),
                           stringObject=r.u32(), styleObject=r.u32(), appearance=r.u32())
                row['inputs'] = [dict(effectContentHash=r.take(16).hex(), name=r.string(),
                                      dataType=r.u32(), semantic=r.u32(), elements=r.u32(), index=r.u32())
                                 for _ in range(3)]
                # Meaning of these three words is not established by this viewer.
                row['opaqueWords'] = [r.u32() for _ in range(3)]
            elif kind == 69:
                row.update(sizeValue=r.u32(), flagsValue=r.u32())
                row['fontResources'] = [r.take(16).hex() for _ in range(r.count())]
            elif kind == 70:
                row.update(handle=r.u32(), meshes=r.ids(), texts=r.ids(), groups=r.ids())
            elif kind == 71:
                r.take(12)
                r.ids()
            elif kind == 73:
                r.take(8)
            elif kind == 93:
                size = r.count()
                if size > 8192:
                    raise ValueError('Text string too long')
                row['value'] = r.take(size*4).decode('utf-32-le')
                if r.u32() != 0:
                    raise ValueError('Missing wide-string terminator')
            else:
                raise ValueError('Unsupported static scene object type {}'.format(kind))
            row['end'] = r.pos
            rows.append(row)
    r.finish()
    if total != len(rows):
        raise ValueError('Scene count mismatch')
    return metadata, counter, name, rows


def merge_resources(sources):
    if not sources or sum(len(data) for _, data in sources) > LIMIT:
        raise ValueError('Missing or excessive resource inputs')
    records, payloads, inventory, provenance = {}, {}, [], []
    all_records, all_payloads = {}, {}
    source_names = set()
    for name, data in sources:
        if name in source_names:
            raise ValueError('Duplicate resource source')
        source_names.add(name)
        start = header(data)
        version_header = data[:start]
        rows = resources(data, allow_fonts=True)
        provenance.append(dict(file=name, sha256=digest(data)))
        for row in rows:
            inventory.append(dict(row, source=name))
            # Resource object IDs are local to each file; content/resource IDs are retained.
            record = (row['type'], data[row['offset']+4:row['end']])
            key = row['resourceId']
            if key in all_records and all_records[key] != record:
                raise ValueError('Conflicting shared resource ID')
            all_records[key] = record
            if row['type'] == 67:
                continue
            records[key] = record
        low = struct.unpack_from('<Q', data, start+8)[0]
        toc = Reader(data, low)
        for _ in range(toc.count()):
            kind, content = toc.u32(), toc.take(16)
            unpacked, packed, offset, size = struct.unpack('<4I', toc.take(16))
            record = (kind, unpacked, packed, data[offset:offset+size])
            if content in all_payloads and all_payloads[content] != record:
                raise ValueError('Conflicting shared resource content')
            all_payloads[content] = record
            if kind in (7, 8):
                continue  # Both observed font payload representations are omitted explicitly.
            payloads[content] = record
    types = sorted({kind for kind, _ in records.values()})
    high = bytearray(u32(len(records), len(types)))
    assignments = []
    for kind in types:
        selected = [(key, body) for key, (t, body) in records.items() if t == kind]
        high.extend(u32(kind, len(selected)))
        for key, body in selected:
            oid = len(assignments)+1
            high.extend(u32(oid)+body)
            assignments.append(dict(resourceId=key, outputObjectId=oid))
    low = len(version_header)+16+len(high)
    offset = low+4+36*len(payloads)
    toc, bodies = bytearray(u32(len(payloads))), bytearray()
    for content, (kind, unpacked, packed, body) in payloads.items():
        toc.extend(u32(kind)+content+u32(unpacked, packed, offset, len(body)))
        offset += len(body)
        bodies.extend(body)
    result = version_header+struct.pack('<QQ', len(version_header)+16, low)+high+toc+bodies
    resources(result)  # Revalidate rebuilt offsets and identities with the strict subset parser.
    return bytes(result), inventory, dict(inputs=provenance, assignments=assignments,
                                        outputSha256=digest(result))


def filter_meshes(scene, metadata, rows, queries):
    if not queries:
        return scene, []
    meshes = {row['renderableHandle']: row for row in rows if row['type'] == 15}
    if len(meshes) != sum(row['type'] == 15 for row in rows):
        raise ValueError('Duplicate renderable handle')
    selected = set()
    for query in queries:
        matched = {handle for handle, row in meshes.items() if query.casefold() in row['name'].casefold()}
        if not query or not matched:
            raise ValueError('Mesh filter matched nothing: '+query)
        selected.update(matched)
    output, changes, visited = bytearray(scene), [], set()
    table, start = metadata['actionTableOffset'], metadata['markerOffset']+12
    actions = [struct.unpack_from('<II', scene, table+i*8) for i in range(metadata['actionCount'])]
    for i, (kind, offset) in enumerate(actions):
        if kind in (36, 37, 40):  # Allocate/ReleaseRenderable, SetRenderableVisibility in the pinned SDK.
            raise ValueError('Separate renderable mutations are unsupported by the mesh filter')
        if kind != 131:
            continue
        end = actions[i+1][1] if i+1 < len(actions) else metadata['actionBytes']
        if end-offset != 49:
            raise ValueError('Unsupported CompoundRenderable layout')
        handle = struct.unpack_from('<I', scene, start+offset)[0]
        if handle not in meshes or handle in visited:
            raise ValueError('Unresolved or duplicate renderable action')
        visited.add(handle)
        at = start+offset+36  # isVisible, after handle/node/indices/effect/state.
        if output[at] not in (0, 1):
            raise ValueError('Invalid renderable visibility')
        if handle not in selected and output[at]:
            output[at] = 0
            changes.append(dict(offset=at, before='01', after='00', mesh=meshes[handle]['name']))
    if visited != set(meshes):
        raise ValueError('Mesh filtering requires one CompoundRenderable action per mesh')
    return bytes(output), changes


def prepare(scene, sources, queries=()):
    metadata, counter, name, rows = parse_scene(scene)
    merged, resource_rows, resource_report = merge_resources(sources)
    by_id = {row['id']: row for row in rows}
    font_ids = {row['resourceId'] for row in resource_rows if row['type'] == 67}
    effect_hashes = {row['contentHash'] for row in resource_rows if row['type'] == 21}
    texts, text_appearances, styles, strings = [], set(), set(), set()
    for row in rows:
        if row['type'] != 68:
            continue
        for field, kind in [('stringObject', 93), ('styleObject', 69), ('appearance', 26)]:
            if by_id.get(row[field], {}).get('type') != kind:
                raise ValueError('Unresolved text '+field)
        style, string = by_id[row['styleObject']], by_id[row['stringObject']]
        if not style['fontResources'] or any(font not in font_ids for font in style['fontResources']):
            raise ValueError('Unresolved font cascade; include matching Init resources')
        if any(value['effectContentHash'] not in effect_hashes for value in row['inputs']):
            raise ValueError('Unresolved text effect; include matching Init resources')
        texts.append(dict(row, defaultText=string['value'], style=style))
        text_appearances.add(row['appearance'])
        styles.add(style['id'])
        strings.add(string['id'])
    if styles != {row['id'] for row in rows if row['type'] == 69} or strings != {row['id'] for row in rows if row['type'] == 93}:
        raise ValueError('Unreferenced text objects need separate interpretation')
    groups, changes = defaultdict(list), []
    for row in rows:
        kind = row['type']
        raw = scene[row['offset']:row['end']]
        if kind in (69, 93) or row['id'] in text_appearances:
            changes.append(dict(id=row['id'], type=kind, action='omit-text-only-object', offset=row['offset'], end=row['end']))
            continue
        if kind == 68:
            raw = scene[row['offset']:row['bodyOffset']+12]
            kind = 10
            changes.append(dict(id=row['id'], type=68, action='retain-transform-as-GroupNode', offset=row['offset'], end=row['end']))
        elif kind == 70:
            if any(by_id.get(oid, {}).get('type') != 68 for oid in row['texts']):
                raise ValueError('Unresolved RenderGroup text reference')
            raw = (scene[row['offset']:row['bodyOffset']]+u32(row['handle'], len(row['meshes']))+
                   u32(*row['meshes'])+u32(0, len(row['groups']))+u32(*row['groups']))
            if row['texts']:
                changes.append(dict(id=row['id'], type=70, action='omit-text-membership', textIds=row['texts']))
        groups[kind].append(raw)
    high = scene[metadata['highLevelOffset']:counter]+u32(sum(map(len, groups.values())), len(groups))
    for kind, records in sorted(groups.items()):
        high += u32(kind, len(records))+b''.join(records)
    filtered, visibility_changes = filter_meshes(scene, metadata, rows, queries)
    intermediate = filtered[:metadata['highLevelOffset']]+high
    output, compatibility = convert(intermediate, merged)
    manifest = dict(profile='kombi-19-static-without-dynamic-text', sceneName=name,
                    sourceSceneSha256=digest(scene), outputSceneSha256=digest(output),
                    resources=resource_report, textInventory=texts,
                    fontInventory=[row for row in resource_rows if row['type'] == 67],
                    structuralChanges=changes, visibilityEdits=visibility_changes, meshNameFilters=list(queries),
                    compatibility=compatibility,
                    limitations=['Dynamic text omitted; text transforms retained',
                                 'Font cascades inventoried, not rendered', 'No vehicle state controller',
                                 'No signal bindings or CarPlay video', 'Mesh selection is an offline diagnostic filter'])
    return output, merged, manifest


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('assets', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--scene', default='BMW_AG_Combustion_Main')
    p.add_argument('--shared', action='append', required=True, help='Matching shared scene basename, e.g. BMW_AG_Combustion_Init')
    p.add_argument('--mesh-name-contains', action='append', default=[], help='Keep original visibility only for matching mesh paths; repeat for OR')
    args = p.parse_args()
    for name in [args.scene]+args.shared:
        if not re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*', name):
            p.error('Invalid scene basename')
    if any(not q or len(q) > 1024 for q in args.mesh_name_contains):
        p.error('Mesh filters must be nonempty and at most 1024 characters')
    scene = read_bounded(args.assets/(args.scene+'.ramscene'))
    sources = [(name+'_resources.ramres', read_bounded(args.assets/(name+'_resources.ramres')))
               for name in args.shared+[args.scene]]
    output, resource_data, manifest = prepare(scene, sources, args.mesh_name_contains)
    args.output.mkdir(parents=True, exist_ok=False)
    (args.output/(args.scene+'.ramscene')).write_bytes(output)
    (args.output/(args.scene+'_resources.ramres')).write_bytes(resource_data)
    (args.output/'conversion.json').write_text(json.dumps(manifest, indent=2))
    print('Static preview: {} dynamic labels omitted; {} meshes hidden by filter.'.format(
        len(manifest['textInventory']), len(manifest['visibilityEdits'])))


if __name__ == '__main__':
    main()
