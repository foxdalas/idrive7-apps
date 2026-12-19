#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest
import struct
import sys

spec = importlib.util.spec_from_file_location('extract', Path(__file__).resolve().parents[1] / 'tools/kombi-lab/extract.py')
extract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extract)
sys.modules['extract'] = extract
probe_spec = importlib.util.spec_from_file_location('probe', Path(__file__).resolve().parents[1] / 'tools/kombi-lab/probe-renderer.py')
probe = importlib.util.module_from_spec(probe_spec)
probe_spec.loader.exec_module(probe)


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


if __name__ == '__main__':
    unittest.main()
