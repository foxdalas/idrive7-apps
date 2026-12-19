#!/usr/bin/env python3
"""Build a self-contained offline scene inventory and application replay page."""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def build(inventory):
    if inventory.get('version') != 1 or not isinstance(inventory.get('files'), list):
        raise ValueError('Unsupported inventory')
    modules = []
    for name in ['maneuver_session', 'maneuvers', 'route_identity', 'lanes']:
        source = (ROOT / 'apps/foxdalas_dashboard/src' / (name + '.js')).read_text()
        if '</script' in source.lower():
            raise ValueError('Unsafe inline module source')
        modules.append('factories[%s] = function(module,exports,require){\n%s\n};' %
                       (json.dumps('./' + name + '.js'), source))
    data = json.dumps(inventory, ensure_ascii=True).replace('<', '\\u003c')
    return (Path(__file__).with_name('lab.html').read_text()
            .replace('/* INVENTORY */', 'const inventory = ' + data + ';')
            .replace('/* MODULES */', '\n'.join(modules)))

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inventory', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    document = build(json.loads(args.inventory.read_text()))
    with args.output.open('x') as out:
        out.write(document)
    print(args.output)
