"""Compare static guidance evidence in two known CarPlay ELF files; never execute them."""
import argparse
import hashlib
import json
from pathlib import Path
import re

HASHES = {
    '030_016_002': 'ddb33e33161387c6479c391684b3d019b0de54ecfcee8d6877eca94aa62f3e50',
    '036_010_004': '1df38d199a6521aa5bfd0fef313ea4cbfb78caa6b753a5cad8a8df0bf04bde5a',
}
MARKERS = [
    'CurrentLaneGuiding', 'Succeeded to convert to CAPI LaneGuiding',
    'ManeuverGeometry', 'junctionElementExitAngle:',
    'Invalid junctionElementExitAngle value', 'estimatedTimeOfArrival:',
    'updateEventsOnRouteAsync', 'ConclusiveDart', 'checkAndProcessThirdPartyApps',
    'resetThirdPartyApp', 'Third-party-app stopped. Setting guidance state as INACTIVE',
    'stopGuidanceAsync', 'stopGuidance2Async',
]


def audit(root):
    builds = {}
    for build, expected in HASHES.items():
        data = (root / build / 'carplay').read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if digest != expected:
            raise ValueError('Unrecognized ELF: ' + build)
        strings = [s.decode('ascii') for s in re.findall(rb'[ -~]{8,}', data)]
        builds[build] = {
            'sha256': digest,
            'markers': {term: any(term in s for s in strings) for term in MARKERS},
            'sourceVersionHints': sorted(set(re.findall(r'/usr/src/debug/carplay/([^/]+)/', '\n'.join(strings))))
        }
    return {'evidence': 'static strings only; neither reachability nor live delivery verified', 'builds': builds}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('verified_directory', type=Path)
    print(json.dumps(audit(parser.parse_args().verified_directory), indent=2))
