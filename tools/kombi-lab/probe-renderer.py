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
import time
import math
import hashlib
from capture import frame_pixels
from extract import HEADER, scene_header


def conversion_summary(folder, scene_data, resource_path):
    path = folder/'conversion.json'
    if not path.exists():
        return None
    if path.stat().st_size > 32*1024*1024:
        raise ValueError('Conversion manifest too large')
    manifest = json.loads(path.read_text())
    if manifest.get('outputSceneSha256') != hashlib.sha256(scene_data).hexdigest():
        raise ValueError('Conversion manifest does not match the scene')
    expected = manifest.get('unchangedResourcesSha256') or manifest.get('resources', {}).get('outputSha256')
    digest = hashlib.sha256()
    with resource_path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024*1024), b''):
            digest.update(chunk)
    if digest.hexdigest() != expected:
        raise ValueError('Conversion manifest does not match the resources')
    return dict(profile=manifest['profile'], dynamicTextOmitted=len(manifest.get('textInventory', [])),
                meshNameFilters=manifest.get('meshNameFilters', []),
                hiddenMeshes=len(manifest.get('visibilityEdits', [])), limitations=manifest['limitations'])


def camera_arguments(camera):
    if not isinstance(camera, dict) or set(camera) != {'position', 'rotation', 'frustum'} or any(
            not isinstance(camera[k], list) or len(camera[k]) != n or any(
                type(v) not in (int, float) or not math.isfinite(v) or abs(v) > 100000 for v in camera[k])
            for k, n in [('position', 3), ('rotation', 3), ('frustum', 6)]):
        raise ValueError('Invalid camera configuration')
    left, right, bottom, top, near, far = camera['frustum']
    if not (left < right and bottom < top and 0 < near < far):
        raise ValueError('Invalid camera frustum')
    args = ['-ortho']
    for flag, value in zip(['-cpx', '-cpy', '-cpz', '-crx', '-cry', '-crz',
                            '-leftPlane', '-rightPlane', '-bottomPlane', '-topPlane', '-np', '-fp'],
                           camera['position'] + camera['rotation'] + camera['frustum']):
        args.extend([flag, str(value)])
    return args


def load_result(log, code):
    reported = "Scene loaded from '" in log
    clean = re.sub(r'\x1b\[[0-9;]*m', '', log)
    warnings = sorted(set(line.strip() for line in clean.splitlines() if line.lstrip().startswith('WARNING:')))
    errors = [line for line in clean.splitlines() if '[ Error ]' in line or line.lstrip().startswith('ERROR:')]
    # This SDK returns a non-OK validation status for warnings too. Keep parse/GL errors fatal.
    validation_summaries = []
    if warnings and not any(line.lstrip().startswith('ERROR:') for line in clean.splitlines()):
        validation_summaries = [line for line in errors if any(
            key in line for key in ('Scene validate failed: Validation of object revealed issues',
                                   'Client validate failed: Validation of object revealed issues'))]
        errors = [line for line in errors if line not in validation_summaries]
    loaded = reported and not errors and code in (0, 124)
    return dict(exitCode=code, loaderReportedLoaded=reported, sceneLoaded=loaded, loadErrors=errors,
                validationWarnings=warnings, validationSummaries=validation_summaries,
                rendererReachedRendered='is in state RENDERED caused by command SHOW' in clean,
                frameVerified=False, status='loaded-but-frame-unverified' if loaded else 'load-not-confirmed')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('build', type=Path)
    p.add_argument('assets', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--scene', default='HUD_High3_Navi')
    p.add_argument('--image', default='dashboard-kombi-render-experimental')
    p.add_argument('--capture', action='store_true', help='Request a BMP after RENDERED; this does not certify its contents')
    p.add_argument('--camera-json', type=Path, help='Explicit offline orthographic camera: position[3], rotation[3], frustum[left,right,bottom,top,near,far]')
    p.add_argument('--experimental-metadata-layout', action='store_true',
                   help='Omit the observed opaque 8-byte metadata extension in a temporary scene copy only')
    a = p.parse_args()
    camera_args = []
    if a.camera_json:
        camera = json.loads(a.camera_json.read_text())
        try:
            camera_args = camera_arguments(camera)
        except ValueError as error:
            p.error(str(error))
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
        conversion = conversion_summary(a.assets, data, sources[1])
        if a.experimental_metadata_layout:
            header = HEADER.match(data)
            parsed = scene_header(data, header.end()) if header else None
            if not header or header[1] != b'19.0.0' or header[2] != b'7945ed1' or not parsed:
                raise ValueError('Not the observed KOMBI scene layout')
            marker = parsed['markerOffset']
            data = data[:marker-8] + data[marker:]
        (staging/'scene.ramses').write_bytes(data)
        shutil.copyfile(str(sources[1]), str(staging/'scene.ramres'))
        command = ['docker', 'run', '--rm', '-i', '--platform', 'linux/amd64', '--network', 'none',
                   '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
                   '--memory=1g', '--cpus=2', '--pids-limit=128', '--ulimit', 'core=0',
                   '--tmpfs', '/tmp:rw,size=128m', '-e', 'HOME=/tmp', '-e', 'LIBGL_ALWAYS_SOFTWARE=1',
                   '-v', str(a.build.resolve())+':/build:ro', '-v', str(staging)+':/assets:ro',
                   '-v', str(a.output.resolve())+':/capture',
                   '-w', '/tmp', a.image, 'timeout', '--kill-after=3s', '30s',
                   'xvfb-run', '-a', '-s', '-screen 0 1280x480x24', '/build/bin/'+viewer,
                   '-s', '/assets/scene', '-r', '/assets/scene.ramres', '-w', '1280', '-h', '480']
        command.extend(camera_args)
        with (a.output/'viewer.log').open('wb') as log:
            if a.capture:
                process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=log, stderr=subprocess.STDOUT)
                deadline = time.monotonic() + 20
                while process.poll() is None and time.monotonic() < deadline:
                    current_log = (a.output/'viewer.log').read_text(errors='replace')
                    if 'is in state RENDERED caused by command SHOW' in current_log:
                        try:
                            process.stdin.write(b'screenshot -filename /capture/frame.bmp -displayId 0\n')
                            process.stdin.flush()
                        except BrokenPipeError:
                            pass
                        break
                    time.sleep(0.1)
                process.communicate()
                code = process.returncode
            else:
                result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT)
                code = result.returncode
    log = (a.output/'viewer.log').read_text(errors='replace')
    report = load_result(log, code)
    report.update(scene=a.scene, experimentalMetadataLayout=a.experimental_metadata_layout)
    report['captureWritten'] = (a.output/'frame.bmp').is_file()
    report['cameraOverride'] = camera if a.camera_json else None
    report['conversion'] = conversion
    if report['captureWritten']:
        try:
            with (a.output/'frame.bmp').open('rb') as capture:
                report['pixels'] = frame_pixels(capture.read(64*1024*1024+1))
        except ValueError as error:
            report['captureError'] = str(error)
    (a.output/'result.json').write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    print('Log:', a.output/'viewer.log')
    return 0 if report['sceneLoaded'] else 1


if __name__ == '__main__':
    sys.exit(main())
