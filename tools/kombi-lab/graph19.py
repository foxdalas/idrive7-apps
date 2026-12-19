#!/usr/bin/env python3
"""Inspect serialized parent/child links; object names do not establish signal bindings."""
import argparse
import hashlib
import json
import struct
from pathlib import Path
from adapter19 import read_bounded
from static19 import parse_scene


def inspect(data, queries=('NaviBB', 'NavigationContainer')):
    metadata, _, name, objects = parse_scene(data)
    nodes = {}
    for row in objects:
        if row['type'] not in (10, 11, 14, 15, 17, 68):
            continue
        handle, visibility, transform = struct.unpack_from('<III', data, row['bodyOffset'])
        if handle in nodes or visibility not in (0, 1):
            raise ValueError('Duplicate node handle or invalid visibility')
        nodes[handle] = dict(row, nodeHandle=handle, visible=bool(visibility), transformHandle=transform)
    table, start = metadata['actionTableOffset'], metadata['markerOffset']+12
    actions = [struct.unpack_from('<II', data, table+i*8) for i in range(metadata['actionCount'])]
    allocated, children, parents = set(), {}, {}
    for i, (kind, offset) in enumerate(actions):
        if kind in (3, 7):
            raise ValueError('Node release/removal needs separate graph interpretation')
        if kind not in (2, 6):
            continue
        end = actions[i+1][1] if i+1 < len(actions) else metadata['actionBytes']
        if end-offset != 8:
            raise ValueError('Unsupported node action layout')
        a, b = struct.unpack_from('<II', data, start+offset)
        if kind == 2:
            if b in allocated:
                raise ValueError('Duplicate node allocation')
            allocated.add(b)
        else:
            if a not in allocated or b not in allocated or b in parents:
                raise ValueError('Unallocated node or duplicate parent')
            children.setdefault(a, []).append(b)
            parents[b] = a
    if allocated != set(nodes):
        raise ValueError('High/low-level node sets differ')
    # Iterative traversal validates acyclicity and computes descendant counts once.
    roots = allocated-set(parents)
    counts, visited = {}, set()
    for root in roots:
        stack = [(root, False)]
        while stack:
            handle, done = stack.pop()
            if done:
                kids = children.get(handle, [])
                counts[handle] = (sum(1+counts[k][0] for k in kids),
                                  sum((nodes[k]['type']==15)+counts[k][1] for k in kids))
            else:
                if handle in visited:
                    raise ValueError('Cyclic graph')
                visited.add(handle)
                stack.append((handle, True))
                stack.extend((k, False) for k in children.get(handle, []))
    if visited != allocated:
        raise ValueError('Cyclic graph without root')
    matches = []
    for handle, row in nodes.items():
        if not any(query.casefold() in row['name'].casefold() for query in queries):
            continue
        descendant_count, mesh_count = counts[handle]
        matches.append(dict(id=row['id'], name=row['name'], type=row['type'], nodeHandle=handle,
                            visible=row['visible'], transformHandle=row['transformHandle'],
                            parent=nodes[parents[handle]]['name'] if handle in parents else None,
                            children=[nodes[k]['name'] for k in children.get(handle, [])],
                            descendantNodes=descendant_count, descendantMeshes=mesh_count,
                            signalBinding='unverified'))
    return dict(version=1, sceneName=name, sceneSha256=hashlib.sha256(data).hexdigest(),
                nodeCount=len(nodes), queries=list(queries), matches=matches,
                limitation='Serialized graph only; runtime-created geometry and signal bindings are unknown')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('scene', type=Path)
    p.add_argument('output', type=Path)
    args = p.parse_args()
    report = inspect(read_bounded(args.scene))
    with args.output.open('x') as out:
        json.dump(report, out, indent=2)
    print('{} nodes; {} matching objects'.format(report['nodeCount'], len(report['matches'])))
