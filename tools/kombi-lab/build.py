#!/usr/bin/env python3
"""Build a self-contained offline scene inventory and application replay page."""
import argparse
import base64
import json
from pathlib import Path
from capture import frame_pixels
from adapter19 import read_bounded
from graph19 import inspect

ROOT = Path(__file__).resolve().parents[2]

def build(inventory, previews=None, graphs=None):
    if inventory.get('version') != 1 or not isinstance(inventory.get('files'), list):
        raise ValueError('Unsupported inventory')
    modules = []
    for name in ['maneuver_session', 'maneuvers', 'route_identity', 'lanes', 'native_guidance', 'guidance', 'map', 'metrics']:
        source = (ROOT / 'apps/foxdalas_dashboard/src' / (name + '.js')).read_text()
        if '</script' in source.lower():
            raise ValueError('Unsafe inline module source')
        modules.append('factories[%s] = function(module,exports,require){\n%s\n};' %
                       (json.dumps('./' + name + '.js'), source))
    modules.append('factories["./lab_playback.js"] = function(module,exports,require){\n'+
                   Path(__file__).with_name('playback.js').read_text()+'\n};')
    fonts = []
    for suffix, weight in [('Regular', 400), ('Bold', 700)]:
        font = ROOT/'apps/foxdalas_dashboard/package/fonts'/('LiberationSans-'+suffix+'.ttf')
        fonts.append("@font-face{font-family:'Liberation Sans';font-weight:%d;src:url(data:font/ttf;base64,%s)}" %
                     (weight, base64.b64encode(font.read_bytes()).decode('ascii')))
    data = json.dumps(inventory, ensure_ascii=True).replace('<', '\\u003c')
    return (Path(__file__).with_name('lab.html').read_text()
            .replace('/* INVENTORY */', 'const inventory = ' + data + ';')
            .replace('/* PREVIEWS */', 'const previews = '+json.dumps(previews or {}, ensure_ascii=True).replace('<', '\\u003c')+';')
            .replace('/* GRAPHS */', 'const graphs = '+json.dumps(graphs or {}, ensure_ascii=True).replace('<', '\\u003c')+';')
            .replace('/* CUE_FONTS */', '\n'.join(fonts))
            .replace('/* MODULES */', '\n'.join(modules)))


def load_previews(directories, inventory):
    previews = {}
    seen = set()
    files = {f['file'] for f in inventory['files']}
    for folder in directories:
        if folder.resolve() in seen:
            raise ValueError('Duplicate preview directory')
        seen.add(folder.resolve())
        report_path, image_path = folder/'result.json', folder/'frame.bmp'
        if report_path.stat().st_size > 1024*1024 or image_path.stat().st_size > 8*1024*1024:
            raise ValueError('Preview too large')
        report = json.loads(report_path.read_text())
        name = report.get('scene', '')+'.ramscene'
        if name not in files:
            raise ValueError('Unknown preview scene')
        if not all(report.get(k) is True for k in ('sceneLoaded', 'rendererReachedRendered', 'captureWritten')):
            raise ValueError('Preview loading/rendering not confirmed')
        data = image_path.read_bytes()
        report['pixels'] = frame_pixels(data)
        # A screenshot is static evidence, never certification of vehicle behavior.
        report['frameVerified'] = False
        preview = dict(image='data:image/bmp;base64,'+base64.b64encode(data).decode('ascii'), report=report)
        if name not in previews:
            previews[name] = dict(variants=[])
        previews[name]['variants'].append(preview)
    return previews


def load_graphs(paths, inventory):
    graphs = {}
    known = {row['file']: row for row in inventory['files']}
    for path in paths:
        if path.name not in known or path.name in graphs:
            raise ValueError('Unknown or duplicate graph scene')
        graph = inspect(read_bounded(path))
        if graph['sceneSha256'] != known[path.name].get('sha256'):
            raise ValueError('Graph scene does not match inventory')
        graphs[path.name] = graph
    return graphs


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inventory', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--preview', type=Path, action='append', default=[],
                        help='Private native probe output with result.json and frame.bmp; repeatable')
    parser.add_argument('--scene-graph', type=Path, action='append', default=[],
                        help='Original scene matching the inventory; inspect navigation group descendants')
    args = parser.parse_args()
    inventory = json.loads(args.inventory.read_text())
    document = build(inventory, load_previews(args.preview, inventory), load_graphs(args.scene_graph, inventory))
    with args.output.open('x') as out:
        out.write(document)
    print(args.output)
