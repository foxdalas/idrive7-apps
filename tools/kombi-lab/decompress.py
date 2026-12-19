#!/usr/bin/env python3
"""Read XML source ranges and decompress only the SWFL 5c57 graphics container."""
import argparse
import json
from pathlib import Path
import subprocess
import xml.etree.ElementTree as ET


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path, help='One firmware version directory')
    parser.add_argument('output', type=Path, help='New output directory')
    args = parser.parse_args()
    manifests = list(args.input.glob('swfl_00005c57.xml.*'))
    if len(manifests) != 1 or manifests[0].stat().st_size > 1024*1024:
        raise ValueError('Expected exactly one bounded SWFL 5c57 XML manifest')
    xml = manifests[0]
    binary = xml.with_name(xml.name.replace('.xml.', '.bin.'))
    tree = ET.parse(xml)
    ns = {'x': 'binary-header.xsd'}
    rows = []
    for seg in tree.findall('.//x:FLASH-SEGMENT', ns):
        def value(name):
            return seg.find('x:' + name, ns).text
        address, stop = (int(value(x), 16) for x in ('TARGET-START-ADDRESS', 'TARGET-END-ADDRESS'))
        if address < 0xda000000:
            continue
        start, end = (int(value(x), 16) for x in ('SOURCE-START-ADDRESS', 'SOURCE-END-ADDRESS'))
        size = stop-address+1
        if not (0 <= start <= end < binary.stat().st_size and 0 < size <= 64*1024*1024):
            raise ValueError('Invalid source/target bounds')
        if seg.get('COMPRESSION-STATUS') != 'COMPRESSED' or value('COMPRESSION-METHOD') != 'NRV':
            raise ValueError('Unsupported compression')
        rows.append(dict(source=binary.name, offset=start, compressedBytes=end-start+1,
                         address=address, bytes=size, file='swfl_00005c57_%08x.bin' % address))
    if not rows or len(rows) > 32 or sum(r['bytes'] for r in rows) > 256*1024*1024:
        raise ValueError('Unexpected segment count/size')
    args.output.mkdir(parents=True, exist_ok=False)
    for row in rows:
        subprocess.run(['nrv-unpack', str(binary), str(row['offset']), str(row['compressedBytes']),
                        str(row['bytes']), str(args.output/row['file'])], check=True, timeout=30)
    (args.output/'segments.json').write_text(json.dumps(rows, indent=2))
    print('Decompressed {} graphics segments'.format(len(rows)))


if __name__ == '__main__':
    main()
