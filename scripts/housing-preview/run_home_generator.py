"""Route reviewed photo/plan sets to their generator and bind its outputs.

No catalog fallback. Catalog-only replays stay discoverable in the inventory but
cannot be run against uploaded images until they have a source intake.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PLACEMENT = ROOT / 'public/home-designs/middle-tennessee/placement'
CASES = json.loads((HERE / 'generator_cases.json').read_text())


def digest(path):
    with path.open('rb') as stream:
        h = hashlib.sha256()
        for block in iter(lambda: stream.read(65536), b''):
            h.update(block)
        return h.hexdigest()


def source_hashes(case):
    profile = json.loads((HERE / case['source']).read_text())
    if 'images' in profile:
        return {('exterior' if i['role'] == 'photo' else i['role']): i['sha256']
                for i in profile['images']}
    return profile['sources']


def generator_hashes(case):
    folder = (HERE / case['intake']).parent
    extensions = {'.py', '.json', '.jpg', '.png', '.hdr'}
    return {p.relative_to(HERE).as_posix(): digest(p) for p in sorted(folder.rglob('*'))
            if p.is_file() and p.suffix.lower() in extensions}


def match_source_hashes(case, observed):
    profile = json.loads((HERE / case['source']).read_text())
    canonical = source_hashes(case)
    registered = {
        role: {sha, *(v['sha256'] for v in profile.get('sourceAliases', {})
                       .get('photo' if role == 'exterior' else role, []))}
        for role, sha in canonical.items()
    }
    matches = {role: observed & choices for role, choices in registered.items()}
    if len(observed) != 3 or any(len(values) != 1 for values in matches.values()):
        return None
    return {role: next(iter(values)) for role, values in matches.items()}


def route(inputs, home=None):
    if home is not None and 'source' not in CASES[home]:
        raise ValueError(f'{CASES[home]["name"]} has feature replays but no original-image intake yet.')
    if len(inputs) != 3:
        raise ValueError('Supply exactly one exterior photo and both floor plans.')
    observed = {digest(path) for path in inputs}
    options = [key for key, case in CASES.items()
               if 'source' in case and match_source_hashes(case, observed)]
    if len(options) != 1 or (home and home != options[0]):
        raise ValueError('These files do not match the selected reviewed source set. No catalog model was substituted.')
    return options[0]


def validate_outputs(out, case):
    objects = {}
    for role, filename in case['outputs'].items():
        path = out / filename
        if not path.is_file() or path.stat().st_size == 0 or path.is_symlink():
            raise ValueError(f'Missing or invalid {role} output: {filename}')
        objects[role] = {'file': filename, 'sha256': digest(path)}
    geometry = json.loads((out / objects['geometry']['file']).read_text())
    audit = json.loads((out / objects['audit']['file']).read_text())
    status, plans, openings = case['auditFields']
    count = len(geometry['openings'])
    if not (count and audit.get(status) == 'PASS' and audit.get(plans) == 2
            and audit.get(openings) == count):
        raise ValueError('Model, both plans and IFC were not verified by the source round-trip.')
    return objects, count


def produce(inputs, out, home=None, width=None, samples=None):
    if any(v is not None and v < 1 for v in (width, samples)):
        raise ValueError('Width and samples must be positive.')
    key = route(inputs, home)
    case = CASES[key]
    out = out.resolve()
    if out.exists():
        raise ValueError('Select a new output directory.')
    code = generator_hashes(case)
    input_hashes = match_source_hashes(case, {digest(p) for p in inputs})
    command = [sys.executable, str(HERE / case['intake']), '--inputs',
               *(str(p.resolve()) for p in inputs), '--out', str(out), '--render']
    for option, value in zip(case['renderOptions'], (width, samples)):
        if value is not None:
            command.extend([option, str(value)])
    subprocess.run(command, check=True)
    if code != generator_hashes(case) or input_hashes != match_source_hashes(case, {digest(p) for p in inputs}):
        raise ValueError('The generator or source images changed during the run.')
    files, count = validate_outputs(out, case)
    receipt = {
        'format': 1, 'home': key, 'workflow': 'source-first',
        'sourceSha256': source_hashes(case), 'inputSha256': input_hashes, 'generatorSha256': code,
        'checkedOpenings': count, 'artifacts': files,
    }
    (out / 'generator-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    return receipt


def check_bundle(out, home=None):
    receipt = json.loads((out / 'generator-receipt.json').read_text())
    key = receipt.get('home')
    case = CASES.get(key, {})
    if (receipt.get('format') != 1 or receipt.get('workflow') != 'source-first'
            or 'source' not in case or (home and key != home)):
        raise ValueError('This bundle is not a source-first run for the requested home.')
    accepted = receipt.get('inputSha256', receipt.get('sourceSha256', {}))
    if (receipt.get('sourceSha256') != source_hashes(case)
            or match_source_hashes(case, set(accepted.values())) != accepted):
        raise ValueError('Source set does not match the reviewed generator profile.')
    if receipt.get('generatorSha256') != generator_hashes(case):
        raise ValueError('The generator or source profile changed. Generate a new review bundle.')
    files, count = validate_outputs(out, case)
    if files != receipt.get('artifacts') or count != receipt.get('checkedOpenings'):
        raise ValueError('An artifact changed after verification. Do not substitute a catalog asset.')
    return receipt


def replay_feature(home, out):
    """Rebuild a published feature fixture from its pinned catalog inputs."""
    case = CASES[home]
    if 'source' in case:
        raise ValueError('This home already has an original-image intake. Use generate.')
    out = out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    base = PLACEMENT / (case['baseline'] + '.glb')
    published = PLACEMENT / (case['catalog'] + '.glb')
    candidate = out / published.name
    folder = HERE / 'portfolio'

    def run(script, *args):
        with (out / (script + '.log')).open('w') as log:
            subprocess.run(['blender', '-b', '-t', '2', '--python-exit-code', '1',
                            '--python', str(folder / script), '--', *map(str, args)],
                           check=True, stdout=log, stderr=subprocess.STDOUT)
    def plan(slug):
        filename = out / 'catalog-plan.json'
        subprocess.run([str(ROOT / 'node_modules/.bin/vite-node'),
                        str(HERE / 'export_generator_regression_plan.ts'), slug,
                        str(filename)], cwd=ROOT, check=True)
        return filename

    if home == 'harpeth':
        roof = out / 'roof.glb'
        joinery = out / 'joinery.glb'
        roof_profile = folder / 'harpeth_cross_gables.json'
        joinery_profile = folder / 'harpeth_street_joinery.json'
        run('build_cross_gable_roof.py', roof_profile, base, roof)
        run('verify_cross_gable_roof.py', roof_profile, base, roof)
        run('build_street_joinery.py', joinery_profile, roof, joinery)
        run('verify_street_joinery.py', joinery_profile, plan('br02'), roof, joinery)
        run('build_harpeth_front_details.py', folder / 'harpeth_front_details.json', joinery, candidate)
        run('verify_harpeth_front_details.py', joinery, candidate)
    elif home == 'hardeman':
        run('rebuild_hardeman_plumb.py', PLACEMENT, out)
    elif home == 'conar':
        (out / base.name).symlink_to(base)
        run('refine_conar_reference.py', out)
    elif home == 'lockwood':
        run('replay_lockwood_reference.py', folder / 'lockwood_reference_profile.json',
            base, plan('br01'), candidate)
        run('verify_lockwood_reference.py', candidate)
    else:
        raise ValueError('No feature replay is implemented for this case.')
    actual = digest(candidate)
    if actual != digest(published):
        raise ValueError('Replay differs from the published fixture. Review the changed geometry or exporter before replacing it.')
    rec = {'home': home, 'workflow': 'catalog-feature-replay', 'catalogRevision': case['catalog'],
           'baselineSha256': digest(base), 'modelSha256': actual, 'matchesPublished': True}
    (out / 'feature-replay-receipt.json').write_text(json.dumps(rec, indent=2) + '\n')
    return rec


def inventory():
    out = {}
    for key, case in CASES.items():
        revision = case['catalog']
        out[key] = {
            'name': case['name'], 'catalogRevision': revision,
            'catalogIsSourceOutput': case.get('catalogIsSourceOutput', False),
            'workflow': 'source-first' if 'source' in case else 'catalog-feature-replay',
            'intake': case.get('intake'), 'baseline': case.get('baseline'),
            'stages': case['stages'], 'regressions': case['regressions'],
        }
    return out


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cmds = cli.add_subparsers(dest='command', required=True)
    cmds.add_parser('inventory')
    gen = cmds.add_parser('generate')
    gen.add_argument('--home', choices=CASES)
    gen.add_argument('--inputs', type=Path, nargs=3, required=True)
    gen.add_argument('--out', type=Path, required=True)
    gen.add_argument('--width', type=int)
    gen.add_argument('--samples', type=int)
    replay = cmds.add_parser('replay-feature')
    replay.add_argument('--home', choices=CASES, required=True)
    replay.add_argument('--out', type=Path, required=True)
    verify = cmds.add_parser('verify-bundle')
    verify.add_argument('--home', choices=CASES)
    verify.add_argument('--out', type=Path, required=True)
    args = cli.parse_args()
    try:
        if args.command == 'inventory':
            result = inventory()
        elif args.command == 'generate':
            result = produce(args.inputs, args.out, args.home, args.width, args.samples)
        elif args.command == 'replay-feature':
            result = replay_feature(args.home, args.out)
        else:
            result = check_bundle(args.out, args.home)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        cli.exit(1, f'Home generation stopped: {error}\n')
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
