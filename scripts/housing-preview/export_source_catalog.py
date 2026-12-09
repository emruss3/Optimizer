"""Package coherent generator outputs for catalog review, not lot placement."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil
import subprocess

from run_home_generator import CASES, HERE, ROOT, check_bundle, digest, source_hashes, validate_outputs

PUBLIC = ROOT / 'public/home-designs/middle-tennessee/generator-reviews'
INDEX = ROOT / 'src/features/site-plan/housing/portfolioGeneratorReviews.json'
ARCHIVES = HERE / 'source_catalog_archives.json'
VERIFIERS = {
    'warwick': ('warwick-source/verify.py', True),
    'gladeview': ('gladeview-source/roundtrip.py', False),
}
SLUGS = {'warwick': 'gh01', 'gladeview': 'mj02'}


def review_bundle(home, source, archived):
    case = CASES[home]
    files, count = validate_outputs(source, case)
    geometry = json.loads((source / files['geometry']['file']).read_text())
    hashes = geometry.get('sourceHashes')
    if hashes is None:
        hashes = {('exterior' if row['role'] == 'photo' else row['role']): row['sha256']
                  for row in geometry['sourceManifest']}
    if hashes != source_hashes(case):
        raise ValueError('The model does not match the reviewed input image hashes.')
    if archived:
        lock = json.loads(ARCHIVES.read_text())[home]
        if lock != {role: row['sha256'] for role, row in files.items() if role != 'audit'}:
            raise ValueError('Archived bundle differs from the pinned reviewed outputs.')
    else:
        check_bundle(source, home)
    check, requires_geometry = VERIFIERS[home]
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        for row in files.values():
            shutil.copyfile(source / row['file'], work / row['file'])
        if home == 'warwick':
            extras = ('Warwick-site-court.svg',)
        else:
            extras = ('Gladeview-roof-interfaces.json',)
        for name in extras:
            shutil.copyfile(source / name, work / name)
        args = [str(work / files['geometry']['file'])] if requires_geometry else []
        subprocess.run(['blender', '-b', '-t', '2', '--python-exit-code', '1',
                        '--python', str(HERE / check), '--', *args, str(work)],
                       check=True, stdout=subprocess.DEVNULL)
        rechecked, count = validate_outputs(work, case)
        return files, rechecked['audit']['sha256'], count, geometry, work.joinpath(
            files['audit']['file']).read_bytes()


def inputs_used(source, home):
    receipt = check_bundle(source, home)
    return receipt.get('inputSha256', receipt['sourceSha256'])


def run(home, source, archived):
    files, audit_sha, count, geometry, audit_bytes = review_bundle(home, source, archived)
    slug = SLUGS[home]
    files['audit']['sha256'] = audit_sha
    signature = sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:12]
    revision = ('archive-' if archived else 'source-') + files['model']['sha256'][:12] + '-' + signature
    target = PUBLIC / slug / revision
    target.mkdir(parents=True, exist_ok=True)
    for role, info in files.items():
        if role == 'audit':
            (target / info['file']).write_bytes(audit_bytes)
        else:
            shutil.copyfile(source / info['file'], target / info['file'])
    baseline = json.loads(ARCHIVES.read_text())[home]
    entry = {
        'revision': revision, 'workflow': 'archived-source-run' if archived else 'fresh-source-run',
        'legacyPlacement': CASES[home]['catalog'], 'checkedOpenings': count,
        'grossStudyPlatesSf': round(sum(l['grossStudySf'] for l in geometry['levels']), 1),
        'sourceSha256': source_hashes(CASES[home]), 'artifacts': files,
        'matchesArchived': {role: files[role]['sha256'] == baseline[role]
                            for role in ('model','bim','mainPlan','upperPlan')},
        'inputSha256': (None if archived else inputs_used(source, home)),
    }
    (target / 'review.json').write_text(json.dumps(entry, indent=2) + '\n')
    index = json.loads(INDEX.read_text()) if INDEX.exists() else {}
    index[slug] = entry
    INDEX.write_text(json.dumps(index, indent=2, sort_keys=True) + '\n')
    print(f'{slug} {revision}: {count} verified openings, catalog review only')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', choices=SLUGS, required=True)
    parser.add_argument('--bundle', type=Path, required=True)
    parser.add_argument('--archived', action='store_true', help='verify a pinned archive without upload receipt')
    args = parser.parse_args()
    run(args.home, args.bundle.resolve(), args.archived)
