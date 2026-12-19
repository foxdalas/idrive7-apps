#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest
import struct
import sys
import json
import tempfile
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/kombi-lab'))

spec = importlib.util.spec_from_file_location('extract', Path(__file__).resolve().parents[1] / 'tools/kombi-lab/extract.py')
extract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extract)
sys.modules['extract'] = extract
probe_spec = importlib.util.spec_from_file_location('probe', Path(__file__).resolve().parents[1] / 'tools/kombi-lab/probe-renderer.py')
probe = importlib.util.module_from_spec(probe_spec)
probe_spec.loader.exec_module(probe)
adapter_spec = importlib.util.spec_from_file_location('adapter', Path(__file__).resolve().parents[1] / 'tools/kombi-lab/adapter19.py')
adapter = importlib.util.module_from_spec(adapter_spec)
adapter_spec.loader.exec_module(adapter)
import build as builder
import static19
import graph19


def ints(*values):
    return struct.pack('<'+'I'*len(values), *values)


def string(value):
    data = value.encode()
    return ints(len(data))+data


def tiny_bmp():
    # 2x2 RGB, padded bottom-up rows. One red pixel at (1, 0).
    pixels = b'\0'*8+b'\0\0\0\0\0\xff\0\0'
    bmp = b'BM'+ints(54+len(pixels))+b'\0'*4+ints(54, 40)
    return bmp+struct.pack('<iiHHI', 2, 2, 1, 24, 0)+b'\0'*20+pixels


HEADER = b'[RamsesVersion:19.0.0]\n[GitHash:7945ed1]\n'
CONTENT, RESOURCE = b'a'*16, b'b'*16


def synthetic_resources(kind=21, duplicate_content=False):
    count = 2 if duplicate_content else 1
    rows = b''.join(ints(i+1)+string('effect')+CONTENT+bytes([98+i])*16+ints(0, 0)
                    for i in range(count))
    high = ints(count, 1, kind, count)+rows
    low = len(HEADER)+16+len(high)
    # One opaque payload; converter checks boundaries, native SDK parses its contents separately.
    toc = ints(1, 6)+CONTENT+ints(1, 0, low+40, 1)
    return HEADER+struct.pack('<QQ', len(HEADER)+16, low)+high+toc+b'x'


def synthetic_scene(extra=0, effect=CONTENT, target=0):
    blocks = [
        (8, 10, ints(0)+b'\0'*8+ints(0, 0)),
        (10, 2, ints(0, 1, 0)),
        (15, 6, ints(0, 1, 0, 0, 4, 5)),
        (17, 3, ints(0, 1, 0, 0)),
        (26, 4, RESOURCE+ints(0, 0, 0, 0)),
        (27, 5, effect+ints(0, 0, 6)),
        (70, 7, ints(0, 1, 6, 0, extra)),
        (71, 8, ints(0, 3, target, 1, 7)),
        (73, 9, ints(55, 0)),
    ]
    high = ints(1)+string('synthetic')+b'\0'*8+ints(len(blocks), len(blocks))
    for kind, oid, payload in blocks:
        high += ints(kind, 1, oid)+string('object')+payload
    metadata = struct.pack('<Q15I', 1, *([1]*15))+string('synthetic')
    metadata += bytes.fromhex('0001000000010000')+b'RAMS'+ints(1, 3)
    return HEADER+metadata+b'abc'+ints(2, 0)+high


def font_resources():
    effect = ints(1)+string('effect')+CONTENT+RESOURCE+ints(0, 0)
    font = ints(2)+string('font')+b'd'*16+b'c'*16+ints(1)
    high = ints(2, 2, 21, 1)+effect+ints(67, 1)+font
    low = len(HEADER)+16+len(high)
    toc = ints(2, 6)+CONTENT+ints(1, 0, low+76, 1)
    toc += ints(7)+b'd'*16+ints(1, 0, low+77, 1)
    return HEADER+struct.pack('<QQ', len(HEADER)+16, low)+high+toc+b'xy'


def text_scene():
    base = synthetic_scene()
    metadata, counter, _, rows = static19.parse_scene(base)
    grouped = {}
    for row in rows:
        raw = base[row['offset']:row['end']]
        if row['type'] == 70:
            raw = base[row['offset']:row['bodyOffset']]+ints(0, 1, 6, 1, 20, 0)
        grouped[row['type']] = [raw]
    inputs = b''.join(CONTENT+string('input')+ints(19, 24, 1, 0) for _ in range(3))
    grouped[68] = [ints(20)+string('label')+ints(2, 1, 2, 21, 22, 23)+inputs+ints(1, 0, 0)]
    grouped[69] = [ints(22)+string('style')+ints(43, 63, 1)+b'c'*16]
    grouped[93] = [ints(21)+string('')+ints(2)+b'00'.decode().encode('utf-32-le')+ints(0)]
    grouped[26].append(ints(23)+string('text appearance')+RESOURCE+ints(0, 0, 0, 0))
    high = base[metadata['highLevelOffset']:counter]+ints(sum(map(len, grouped.values())), len(grouped))
    for kind, records in sorted(grouped.items()):
        high += ints(kind, len(records))+b''.join(records)
    return base[:metadata['highLevelOffset']]+high


def graph_scene(mesh=True, cycle=False):
    count = 3 if mesh else 2
    actions = [(2, ints(0, i)) for i in range(count)]+[(6, ints(0, 1))]
    if mesh:
        actions.append((6, ints(1, 2)))
    if cycle:
        actions.append((6, ints(count-1, 0)))
    payload, table = b'', b''
    for kind, body in actions:
        table += ints(kind, len(payload))
        payload += body
    metadata = struct.pack('<Q15I', 1, *([count]*15))+string('graph')
    metadata += bytes.fromhex('0001000000010000')+b'RAMS'+ints(len(actions), len(payload))
    high = ints(1)+string('graph')+b'\0'*8+ints(count, 2 if mesh else 1)
    high += ints(10, 2)+ints(2)+string('NavigationContainer')+ints(0, 1, 0)
    high += ints(3)+string('NavigationContainer|NaviBBLaneGuiding')+ints(1, 1, 1)
    if mesh:
        high += ints(15, 1, 4)+string('mesh')+ints(2, 1, 2, 0, 0, 0)
    return HEADER+metadata+payload+table+high


def container(name='/eMMCgp1/Test.ramscene', body=b'[RamsesVersion:19.0.0]\n[GitHash:abc123]\n'):
    return b'\x01\x01' + len(body).to_bytes(4, 'big') + name.encode().ljust(60, b'\0') + body


class Extraction(unittest.TestCase):
    def test_graphics_and_length_prefixed_labels(self):
        label = b'|HIGH|NavigationContainer'
        body = b'[RamsesVersion:19.0.0]\n[GitHash:abc123]\n' + len(label).to_bytes(4, 'little') + label + b'!'
        info, content = extract.graphics(container(body=body))[0]
        self.assertEqual(content, body)
        self.assertEqual(info['labels'][0]['name'], label.decode())
        self.assertEqual(info['offset'], 66)
        self.assertEqual(info['ramsesVersion'], '19.0.0')

    def test_truncation_and_paths(self):
        valid = container()
        for invalid in [valid[:-1], valid[:65], b'\x02'+valid[1:], container('/eMMCgp1/../Test.ramscene'),
                        container(body=b'Not a scene')]:
            with self.assertRaises(ValueError):
                extract.graphics(invalid)

    def test_non_graphics_not_extracted(self):
        self.assertEqual(extract.graphics(container('/eMMCgp1/Other.bin', b'data')), [])

    def test_scene_table_boundaries(self):
        prefix = struct.pack('<Q15II', 201, *([1]*15), 3) + b'HUD'
        prefix += bytes.fromhex('0001000000010000') + b'RAMS' + struct.pack('<II', 1, 3)
        body = prefix + b'abc' + struct.pack('<II', 2, 0)
        parsed = extract.scene_header(body, 0)
        self.assertEqual(parsed['sceneId'], 201)
        self.assertEqual(parsed['actionTypeCounts'], {2: 1})
        self.assertEqual(parsed['highLevelOffset'], len(body))
        self.assertIsNone(extract.scene_header(body[:-1], 0))
        self.assertIsNone(extract.scene_header(prefix + b'abc' + struct.pack('<II', 2, 3), 0))

    def test_loader_success_message_is_not_proof(self):
        log = "[ Error ] not marked as a scene\nScene loaded from 'scene'"
        self.assertFalse(probe.load_result(log, 0)['sceneLoaded'])
        self.assertFalse(probe.load_result("Scene loaded from 'scene'", 137)['sceneLoaded'])
        result = probe.load_result("Scene loaded from 'scene'", 124)
        self.assertTrue(result['sceneLoaded'])
        self.assertFalse(result['frameVerified'])

    def test_warning_only_validation_does_not_hide_parse_errors(self):
        warning = ("Scene loaded from 'scene'\n[ Error ] Scene validate failed: Validation of object revealed issues\n"
                   "WARNING: rendergroup does not contain any meshes\nis in state RENDERED caused by command SHOW")
        result = probe.load_result(warning, 124)
        self.assertTrue(result['sceneLoaded'])
        self.assertTrue(result['rendererReachedRendered'])
        self.assertFalse(result['frameVerified'])
        self.assertEqual(len(result['validationSummaries']), 1)
        for error in ['\n[ Error ] effect missing', '\nERROR: invalid object']:
            self.assertFalse(probe.load_result(warning+error, 124)['sceneLoaded'])

    def test_camera_constraints(self):
        camera = dict(position=[0, 0, 0], rotation=[0, 0, 0], frustum=[-640, 640, -300, 180, .1, 5000])
        self.assertIn('-ortho', probe.camera_arguments(camera))
        invalid = [None, [], {}, dict(camera, rotation=[0, True, 0]),
                   dict(camera, position=[0, float('nan'), 0]),
                   dict(camera, frustum=[0, 0, -1, 1, .1, 10]), dict(camera, extra=0)]
        for value in invalid:
            with self.assertRaises(ValueError):
                probe.camera_arguments(value)

    def test_bmp_pixels_and_truncation(self):
        bmp = tiny_bmp()
        stats = probe.frame_pixels(bmp)
        self.assertEqual(stats['nonBlackBounds'], [1, 0, 1, 0])
        self.assertEqual(stats['nonBlackPixels'], 1)
        self.assertEqual(stats['distinctColorsCapped257'], 2)
        self.assertEqual(probe.frame_pixels(bmp[:-16]+b'\0'*16)['nonBlackPixels'], 0)
        with self.assertRaises(ValueError):
            probe.frame_pixels(bmp[:-1])

    def test_gallery_requires_successful_render_and_remeasures_pixels(self):
        inventory = dict(version=1, files=[dict(file='test.ramscene')])
        report = dict(scene='test', sceneLoaded=True, rendererReachedRendered=True,
                      captureWritten=True, frameVerified=True, pixels={'nonBlackPixels': 999})
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            (folder/'frame.bmp').write_bytes(tiny_bmp())
            (folder/'result.json').write_text(json.dumps(report))
            previews = builder.load_previews([folder], inventory)
            observed = previews['test.ramscene']['variants'][0]['report']
            self.assertEqual(observed['pixels']['nonBlackPixels'], 1)
            self.assertFalse(observed['frameVerified'])
            with self.assertRaises(ValueError):
                builder.load_previews([folder, folder], inventory)
            for key in ['sceneLoaded', 'rendererReachedRendered', 'captureWritten']:
                (folder/'result.json').write_text(json.dumps(dict(report, **{key: False})))
                with self.assertRaises(ValueError):
                    builder.load_previews([folder], inventory)

    def test_gallery_script_data_is_escaped(self):
        document = builder.build(dict(version=1, files=[]), {'</script><script>attack': {}})
        self.assertNotIn('</script><script>attack', document)


class Adapter(unittest.TestCase):
    def test_conversion_is_auditable_and_leaves_actions_untouched(self):
        scene, resources = synthetic_scene(), synthetic_resources()
        converted, manifest = adapter.convert(scene, resources)
        self.assertEqual(len(manifest['objects']), 9)
        self.assertEqual(len(manifest['edits']), 6)
        # Invert every documented edit and reconstruct the exact input.
        rebuilt = bytearray(converted)
        delta = 0
        for edit in manifest['edits']:
            before, after = bytes.fromhex(edit['before']), bytes.fromhex(edit['after'])
            offset = edit['offset']+delta
            self.assertEqual(bytes(rebuilt[offset:offset+len(after)]), after)
            delta += len(after)-len(before)
        for edit in manifest['edits']:
            offset = edit['offset']
            before, after = bytes.fromhex(edit['before']), bytes.fromhex(edit['after'])
            rebuilt[offset:offset+len(after)] = before
        self.assertEqual(bytes(rebuilt), scene)
        h = extract.scene_header(scene, len(HEADER))
        self.assertEqual(converted[h['markerOffset']-8:h['highLevelOffset']-8],
                         scene[h['markerOffset']:h['highLevelOffset']])
        self.assertIn(RESOURCE, converted)
        self.assertEqual(resources, synthetic_resources())

    def test_unknown_nonempty_and_missing_bindings_rejected(self):
        for scene, resources in [
            (synthetic_scene(extra=1), synthetic_resources()),
            (synthetic_scene(effect=b'z'*16), synthetic_resources()),
            (synthetic_scene(target=90), synthetic_resources()),
            (synthetic_scene(), synthetic_resources(kind=67)),
            (synthetic_scene(), synthetic_resources(duplicate_content=True)),
            (synthetic_scene()+b'extra', synthetic_resources()),
            (synthetic_scene().replace(b'19.0.0', b'20.0.0'), synthetic_resources()),
        ]:
            with self.assertRaises(ValueError):
                adapter.convert(scene, resources)

    def test_all_truncations_rejected(self):
        scene, resources = synthetic_scene(), synthetic_resources()
        for i in range(len(scene)):
            with self.assertRaises(ValueError):
                adapter.convert(scene[:i], resources)
        for i in range(len(resources)):
            with self.assertRaises(ValueError):
                adapter.convert(scene, resources[:i])


class StaticPreview(unittest.TestCase):
    def test_text_inventory_shared_deduplication_and_preserved_transforms(self):
        scene, resource_data = text_scene(), font_resources()
        result, packed, manifest = static19.prepare(scene, [('init', resource_data), ('main', resource_data)])
        self.assertEqual(len(adapter.resources(packed)), 1)
        self.assertEqual(len(manifest['textInventory']), 1)
        self.assertEqual(manifest['textInventory'][0]['defaultText'], '00')
        self.assertEqual(manifest['textInventory'][0]['style']['fontResources'], [(b'c'*16).hex()])
        self.assertEqual(manifest['compatibility']['outputSceneSha256'], static19.digest(result))
        objects = {row['id']: row['type'] for row in manifest['compatibility']['objects']}
        self.assertEqual(objects[20], 10)  # Keep the text node in the graph, without glyph geometry.
        for omitted in [21, 22, 23]:
            self.assertNotIn(omitted, objects)
        h = extract.scene_header(scene, len(HEADER))
        self.assertEqual(scene[h['markerOffset']:h['highLevelOffset']],
                         result[h['markerOffset']-8:h['highLevelOffset']-8])
        self.assertEqual(scene, text_scene())
        self.assertEqual(resource_data, font_resources())

    def test_missing_fonts_conflicting_ids_and_bad_text_are_rejected(self):
        with self.assertRaisesRegex(ValueError, 'font cascade'):
            static19.prepare(text_scene(), [('main', synthetic_resources())])
        with self.assertRaisesRegex(ValueError, 'Conflicting shared resource'):
            static19.merge_resources([('a', synthetic_resources()), ('b', synthetic_resources().replace(b'effect', b'EFFECT'))])
        with self.assertRaisesRegex(ValueError, 'Conflicting shared resource'):
            static19.merge_resources([('a', font_resources()), ('b', font_resources().replace(b'font', b'FONT'))])
        scene = text_scene()
        with self.assertRaises(ValueError):
            static19.parse_scene(scene[:-4]+ints(1))
        for i in range(len(scene)):
            with self.assertRaises(ValueError):
                static19.parse_scene(scene[:i])

    def test_filter_changes_only_visibility_of_unselected_meshes(self):
        # Two complete CompoundRenderable actions with known handles, both visible.
        first = ints(0, 0, 0, 6)+CONTENT+ints(0)+b'\1'+ints(1, 0, 0)
        second = ints(1, 1, 0, 6)+CONTENT+ints(0)+b'\1'+ints(1, 0, 0)
        scene = b'RAMS'+ints(2, 98)+first+second+ints(131, 0, 131, 49)
        metadata = dict(markerOffset=0, actionTableOffset=110, actionCount=2, actionBytes=98)
        rows = [dict(type=15, renderableHandle=0, name='Navigation'), dict(type=15, renderableHandle=1, name='ACC')]
        output, edits = static19.filter_meshes(scene, metadata, rows, ['Navi'])
        self.assertEqual([(i, a, b) for i, (a, b) in enumerate(zip(scene, output)) if a != b], [(97, 1, 0)])
        self.assertEqual(edits[0]['mesh'], 'ACC')
        self.assertEqual(static19.filter_meshes(scene, metadata, rows, ['Navi', 'ACC'])[0], scene)
        with self.assertRaises(ValueError):
            static19.filter_meshes(scene, metadata, rows, ['missing'])
        with self.assertRaises(ValueError):
            static19.filter_meshes(scene, metadata, rows, ['Navi', 'missing'])
        mutation = b'RAMS'+ints(3, 103)+first+second+ints(1)+b'\1'+ints(131, 0, 131, 49, 40, 98)
        with self.assertRaisesRegex(ValueError, 'Separate renderable mutations'):
            static19.filter_meshes(mutation, dict(metadata, actionCount=3, actionBytes=103, actionTableOffset=115), rows, ['Navi'])

    def test_probe_rejects_mismatched_conversion_manifest(self):
        scene, resource, manifest = static19.prepare(text_scene(), [('main', font_resources())])
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            path = folder/'scene.ramres'
            path.write_bytes(resource)
            (folder/'conversion.json').write_text(json.dumps(manifest))
            self.assertEqual(probe.conversion_summary(folder, scene, path)['dynamicTextOmitted'], 1)
            with self.assertRaises(ValueError):
                probe.conversion_summary(folder, scene+b'x', path)
            path.write_bytes(resource+b'x')
            with self.assertRaises(ValueError):
                probe.conversion_summary(folder, scene, path)


class SceneGraph(unittest.TestCase):
    def test_descendants_are_links_not_name_guesses(self):
        graph = graph19.inspect(graph_scene())
        self.assertEqual(graph['nodeCount'], 3)
        self.assertEqual(graph['matches'][0]['descendantNodes'], 2)
        self.assertEqual(graph['matches'][1]['descendantMeshes'], 1)
        self.assertEqual(graph['matches'][1]['parent'], 'NavigationContainer')
        self.assertEqual(graph['matches'][1]['signalBinding'], 'unverified')
        empty = graph19.inspect(graph_scene(mesh=False))
        self.assertEqual(empty['matches'][1]['descendantNodes'], 0)
        self.assertEqual(empty['matches'][1]['descendantMeshes'], 0)
        with self.assertRaisesRegex(ValueError, 'Cyclic'):
            graph19.inspect(graph_scene(cycle=True))

    def test_graph_must_match_inventory(self):
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp)/'test.ramscene'
            data = graph_scene()
            p.write_bytes(data)
            inventory = dict(files=[dict(file=p.name, sha256=static19.digest(data))])
            self.assertEqual(builder.load_graphs([p], inventory)[p.name]['nodeCount'], 3)
            inventory['files'][0]['sha256'] = '0'*64
            with self.assertRaisesRegex(ValueError, 'does not match inventory'):
                builder.load_graphs([p], inventory)


if __name__ == '__main__':
    unittest.main()
