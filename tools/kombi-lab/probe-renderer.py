#!/usr/bin/env python3
"""Bounded, offline compatibility probe for the public scene viewer; not a simulator."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import sys
from extract import HEADER, scene_header


def load_result(log, code):
    reported = "Scene loaded from '" in log
    errors = [line for line in re.sub(r'\x1b\[[0-9;]*m', '', log).splitlines() if '[ Error ]' in line]
    loaded = reported and not errors and code in (0, 124)
    return dict(exitCode=code, loaderReportedLoaded=reported, sceneLoaded=loaded, loadErrors=errors,
                frameVerified=False, status='loaded-but-frame-unverified' if loaded else 'load-not-confirmed')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('build', type=Path)
    p.add_argument('assets', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--scene', default='HUD_High3_Navi')
    p.add_argument('--image', default='dashboard-kombi-render-experimental')
    p.add_argument('--experimental-metadata-layout', action='store_true',
                   help='Omit the observed opaque 8-byte metadata extension in a temporary scene copy only')
    a = p.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9_.-]+', a.scene):
        p.error('Invalid scene basename')
    viewer = 'ramses-scene-viewer-x11-egl-es-3-0'
    if not (a.build/'bin'/viewer).is_file():
        p.error('Build the scene viewer first')
    sources = [a.assets/(a.scene+'.ramscene'), a.assets/(a.scene+'_resources.ramres')]
    if not all(s.is_file() for s in sources):
        p.error('Missing scene/resource pair')
    a.output.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix='kombi-viewer-') as temp:
        staging = Path(temp)
        data = sources[0].read_bytes()
        if a.experimental_metadata_layout:
            header = HEADER.match(data)
            parsed = scene_header(data, header.end()) if header else None
            if not header or header[1] != b'19.0.0' or header[2] != b'7945ed1' or not parsed:
                raise ValueError('Not the observed KOMBI scene layout')
            marker = parsed['markerOffset']
            data = data[:marker-8] + data[marker:]
        (staging/'scene.ramses').write_bytes(data)
        shutil.copyfile(str(sources[1]), str(staging/'scene.ramres'))
        command = ['docker', 'run', '--rm', '--platform', 'linux/amd64', '--network', 'none',
                   '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
                   '--memory=1g', '--cpus=2', '--pids-limit=128', '--ulimit', 'core=0',
                   '--tmpfs', '/tmp:rw,size=128m', '-e', 'HOME=/tmp', '-e', 'LIBGL_ALWAYS_SOFTWARE=1',
                   '-v', str(a.build.resolve())+':/build:ro', '-v', str(staging)+':/assets:ro',
                   '-w', '/tmp', a.image, 'timeout', '--kill-after=3s', '30s',
                   'xvfb-run', '-a', '-s', '-screen 0 1280x480x24', '/build/bin/'+viewer,
                   '-s', '/assets/scene', '-r', '/assets/scene.ramres', '-w', '1280', '-h', '480']
        with (a.output/'viewer.log').open('wb') as log:
            result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT)
    log = (a.output/'viewer.log').read_text(errors='replace')
    report = load_result(log, result.returncode)
    report.update(scene=a.scene, experimentalMetadataLayout=a.experimental_metadata_layout)
    (a.output/'result.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    print('Log:', a.output/'viewer.log')
    return 0 if report['sceneLoaded'] else 1


if __name__ == '__main__':
    sys.exit(main())
