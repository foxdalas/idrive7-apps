#!/usr/bin/env python3
import struct
import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/kombi-lab'))
from native_image import records


def fixture():
    data = bytearray(80)
    data[:16] = b'eMMCboot' + struct.pack('<II', 20, 2)
    struct.pack_into('<6I', data, 16, 64, 0x1000, 4, 3, 3, 4)
    struct.pack_into('<6I', data, 40, 68, 0x2000, 4, 3, 3, 4)
    return data


class TableTests(unittest.TestCase):
    def test_valid(self):
        rows = records(fixture(), 0)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1]['address'], 0x2000)

    def test_truncated(self):
        with self.assertRaises(ValueError):
            records(fixture()[:65], 0)

    def test_overlapping(self):
        data = fixture()
        struct.pack_into('<I', data, 40, 66)
        with self.assertRaises(ValueError):
            records(data, 0)

    def test_payload_inside_table(self):
        data = fixture()
        struct.pack_into('<I', data, 16, 60)
        with self.assertRaises(ValueError):
            records(data, 0)

    def test_size_limit(self):
        data = fixture()
        struct.pack_into('<I', data, 28, 0xffffffff)
        with self.assertRaises(ValueError):
            records(data, 0)

    def test_unknown_header(self):
        data = fixture()
        struct.pack_into('<I', data, 8, 21)
        with self.assertRaises(ValueError):
            records(data, 0)


if __name__ == '__main__':
    unittest.main()
