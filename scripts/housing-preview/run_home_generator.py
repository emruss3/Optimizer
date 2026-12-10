"""Route reviewed photo/plan sets to their generator and bind its outputs.

No catalog fallback. Catalog-only replays stay discoverable in the inventory but
cannot be run against uploaded images until they have a source intake.
"""
import argparse
import hashlib
import json
import os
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
    files = [p for p in folder.rglob('*') if p.is_file() and p.suffix.lower() in extensions]
    files.extend(HERE / p for p in case.get('sharedSourceCode', []))
    return {p.relative_to(HERE).as_posix(): digest(p) for p in sorted(files)}


def match_source_hashes(case, observed):
    profile = json.loads((HERE / case['source']).read_text())
    canonical = source_hashes(case)
    registered = {
        role: {sha, *(v['sha256'] for v in profile.get('sourceAliases', {})
                       .get('photo' if role == 'exterior' else role, []))}
        for role, sha in canonical.items()
    }
    matches = {role: observed & choices for role, choices in registered.items()}
    if len(observed) != len(canonical) or any(len(values) != 1 for values in matches.values()):
        return None
    return {role: next(iter(values)) for role, values in matches.items()}


def route(inputs, home=None):
    if home is not None and 'source' not in CASES[home]:
        raise ValueError(f'{CASES[home]["name"]} has feature replays but no original-image intake yet.')
    if len(inputs) < 2:
        raise ValueError('Supply an exterior image and every floor-plan sheet (or the original combined sheet).')
    observed = {digest(path) for path in inputs}
    if len(observed) != len(inputs):
        raise ValueError('Repeated source file. These files do not match the reviewed source set.')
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
    if case.get('intakeProfile'):
        command.extend(['--profile', str(HERE / case['source'])])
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
    if case.get('sourceQualification'):
        receipt['sourceQualification'] = case['sourceQualification']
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
    if receipt.get('sourceQualification') != case.get('sourceQualification'):
        raise ValueError('Source qualification differs from the registered case.')
    if (receipt.get('sourceSha256') != source_hashes(case)
            or match_source_hashes(case, set(accepted.values())) != accepted):
        raise ValueError('Source set does not match the reviewed generator profile.')
    if receipt.get('generatorSha256') != generator_hashes(case):
        raise ValueError('The generator or source profile changed. Generate a new review bundle.')
    files, count = validate_outputs(out, case)
    if files != receipt.get('artifacts') or count != receipt.get('checkedOpenings'):
        raise ValueError('An artifact changed after verification. Do not substitute a catalog asset.')
    return receipt


def run_original_batch(manifest, out, width=None, samples=None):
    """Run the reviewed original uploads and explicitly account for every home."""
    request = json.loads(manifest.read_text())
    if set(request) != set(CASES):
        raise ValueError('List all ten home IDs with source files or an explicit blocked reason.')
    jobs = {}
    for key, item in request.items():
        if set(item) == {'blocked'} and isinstance(item['blocked'], str) and item['blocked'].strip():
            jobs[key] = item
        elif set(item) == {'inputs'} and isinstance(item['inputs'], list) and all(isinstance(a, str) for a in item['inputs']):
            jobs[key] = {'inputs': [manifest.parent / p for p in item['inputs']]}
        else:
            raise ValueError(f'Invalid original-input job for {key}.')
    out = out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    report = {}
    for key, item in jobs.items():
        if 'blocked' in item:
            report[key] = {'status': 'blocked', 'detail': item['blocked']}
        else:
            try:
                receipt = produce(item['inputs'], out / key, key, width, samples)
                check_bundle(out / key, key)
                report[key] = {'status': 'generated', 'workflow': receipt['workflow'],
                               'receipt': f'{key}/generator-receipt.json',
                               'checkedOpenings': receipt['checkedOpenings']}
            except (ValueError, OSError, subprocess.CalledProcessError) as exc:
                report[key] = {'status': 'failed', 'detail': str(exc)}
        (out / 'original-batch-report.json').write_text(json.dumps(report, indent=2) + '\n')
    return report


def replay_feature(home, out, render=False):
    """Rebuild a published feature fixture from its pinned catalog inputs."""
    case = CASES[home]
    if 'baseline' not in case:
        raise ValueError('No catalog replay is registered for this home. Use generate for the originals.')
    out = out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    base = PLACEMENT / (case['baseline'] + '.glb')
    published = PLACEMENT / (case['catalog'] + '.glb')
    candidate = out / published.name
    folder = HERE / 'portfolio'

    def run(script, *args, env=None):
        with (out / (script + '.log')).open('w') as log:
            subprocess.run(['blender', '-b', '-t', '2', '--python-exit-code', '1',
                            '--python', str(folder / script), '--', *map(str, args)],
                           check=True, stdout=log, stderr=subprocess.STDOUT, env=env)
    def plan(slug):
        filename = out / 'catalog-plan.json'
        revision = case['catalog'].rsplit('-v', 1)[1]
        subprocess.run([str(ROOT / 'node_modules/.bin/vite-node'),
                        str(HERE / 'export_generator_regression_plan.ts'), slug,
                        str(filename), revision], cwd=ROOT, check=True)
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
    elif home in ('paddock', 'station-creek'):
        (out / base.name).symlink_to(base)
        slug = case['catalog'].split('-v')[0]
        script = ('refine_paddock_belmont_drainage.py' if home == 'paddock'
                  else 'refine_suburban_sides.py')
        run(script, out, slug)
    elif home in ('belmont', 'dogwood'):
        coord = out / 'coordinated-geometry.json'
        subprocess.run([str(ROOT / 'node_modules/.bin/vite-node'),
                        str(folder / 'exportCoordinatedGeometry.ts'),
                        str(coord), '--dogwood-reference'], cwd=ROOT, check=True)
        if home == 'belmont':
            geometry = json.loads(coord.read_text())
            coord.write_text(json.dumps({'gh02': geometry['gh02']}) + '\n')
            (out / base.name).symlink_to(base)
            run('build_coordinated_exteriors.py', coord, out)
        else:
            sheet = plan('mj01')
            run('replay_dogwood_reference.py', folder / 'dogwood_reference_profile.json',
                base, sheet, candidate, coord)
            run('verify_dogwood_reference.py', base, sheet,
                PLACEMENT.parent / 'edited-reference/full/mj01.webp', candidate)
    else:
        raise ValueError('No feature replay is implemented for this case.')
    sheet = out / 'catalog-plan.json'
    if not sheet.is_file():
        sheet = plan(case['catalog'].split('-v')[0])
    actual = digest(candidate)
    if actual != digest(published):
        raise ValueError('Replay differs from the published fixture. Review the changed geometry or exporter before replacing it.')
    rec = {'home': home, 'workflow': 'catalog-feature-replay', 'catalogRevision': case['catalog'],
           'baselineSha256': digest(base), 'modelSha256': actual, 'matchesPublished': True,
           'plans': {p.name: digest(p) for p in (sheet, *sorted(out.glob('floor-*.svg')))}}
    (out / 'feature-replay-receipt.json').write_text(json.dumps(rec, indent=2) + '\n')
    return render_replay(home, out) if render else rec


def render_replay(home, out):
    '''Render a freshly replayed catalog fixture, never substitute the catalog GLB.'''
    case = CASES[home]
    out = out.resolve()
    path = out / 'feature-replay-receipt.json'
    rec = json.loads(path.read_text())
    if ('baseline' not in case or rec.get('home') != home or
            rec.get('workflow') != 'catalog-feature-replay' or
            rec.get('catalogRevision') != case['catalog'] or not rec.get('matchesPublished')):
        raise ValueError('A verified feature replay is required before rendering.')
    filename = case['catalog'] + '.glb'
    glb = out / filename
    actual = digest(glb)
    if glb.is_symlink() or actual != rec.get('modelSha256') or actual != digest(PLACEMENT / filename):
        raise ValueError('The local rebuilt model does not match the replay receipt.')
    slug = case['catalog'].split('-v')[0]
    script = HERE / 'portfolio/render_4k.py'
    with (out / 'render_4k.py.log').open('w') as log:
        subprocess.run(['blender', '-b', '-t', '2', '--python-exit-code', '1',
                        '--python', str(script), '--', str(out / 'preview'), slug, str(glb)],
                       check=True, stdout=log, stderr=subprocess.STDOUT,
                       env={**os.environ, 'PORTFOLIO_THREADS': '2', 'PORTFOLIO_SAMPLES': '20',
                            'PORTFOLIO_RESOLUTION_PERCENT': '32', 'PORTFOLIO_SITE_STYLE': 'reference-daylight'})
    street = out / 'preview' / slug / 'street-3840.jpg'
    rendered = json.loads(street.with_suffix('.receipt.json').read_text())
    if rendered['model_sha256'] != actual or not street.is_file():
        raise ValueError('The rendered exterior does not match the freshly rebuilt model.')
    rec['facade'] = {'file': street.relative_to(out).as_posix(),
                     'sha256': digest(street), 'width': rendered['width'], 'height': rendered['height']}
    path.write_text(json.dumps(rec, indent=2) + '\n')
    return rec


def inventory():
    out = {}
    for key, case in CASES.items():
        revision = case['catalog']
        out[key] = {
            'name': case['name'], 'catalogRevision': revision,
            'catalogAsset': case.get('catalogAsset', 'placement/' + revision + '.glb'),
            'catalogIsSourceOutput': case.get('catalogIsSourceOutput', False),
            'workflow': 'source-first' if 'source' in case else 'catalog-feature-replay',
            'intake': case.get('intake'), 'baseline': case.get('baseline'),
            'stages': case['stages'], 'regressions': case['regressions'],
        }
    return out


def run_reviewed_study(home, inputs, out, *, render=False, render_interiors=False,
                       render_interior_details=False, width=None, samples=None):
    """Run a source-pinned review outside the owned and placement catalog."""
    if home not in {'molene','93162el'}:
        raise ValueError('Unknown reviewed study.')
    folder=HERE/'plan-photo-source'
    profile=folder/'fixtures'/f'{home}-reviewed.json'
    before=json.loads(profile.read_text())['sources']
    observed=[digest(p) for p in inputs]
    if sorted(observed)!=sorted(before.values()):
        raise ValueError('The supplied originals do not match the reviewed source files.')
    out=out.resolve()
    code={p.name:digest(p) for p in (*folder.glob('*.py'),profile,HERE/'gladeview-source'/'bim_ifc.py',
                                     HERE/'gladeview-source'/'verify_ifc.py')}
    cmd=[sys.executable,str(folder/'intake.py'),'--profile',str(profile),'--inputs',
         *[str(p.resolve()) for p in inputs],'--out',str(out)]
    if render:
        cmd.append('--render')
    if render_interiors:
        cmd.append('--render-interiors')
    if render_interior_details:
        cmd.append('--render-interior-details')
    for name,num in (('--width',width),('--samples',samples)):
        if num is not None:
            cmd.extend([name,str(num)])
    subprocess.run(cmd,check=True)
    audit=json.loads((out/'audit.json').read_text())
    if audit['status']!='PASS' or not audit.get('interiorChecks'):
        raise ValueError('Interior exchange checks did not pass.')
    receipt={'home':home,'workflow':'reviewed-source-study','catalogRelease':False,
             'sourceSha256':before,'generatorSha256':code,
             'artifacts':{p.name:digest(p) for p in out.iterdir() if p.suffix!='.log'}}
    (out/'study-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    return receipt


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cmds = cli.add_subparsers(dest='command', required=True)
    cmds.add_parser('inventory')
    gen = cmds.add_parser('generate')
    gen.add_argument('--home', choices=CASES)
    gen.add_argument('--inputs', type=Path, nargs='+', required=True)
    gen.add_argument('--out', type=Path, required=True)
    gen.add_argument('--width', type=int)
    gen.add_argument('--samples', type=int)
    batch = cmds.add_parser('generate-original-batch')
    batch.add_argument('--manifest', type=Path, required=True)
    batch.add_argument('--out', type=Path, required=True)
    batch.add_argument('--width', type=int)
    batch.add_argument('--samples', type=int)
    study=cmds.add_parser('generate-reviewed-study')
    study.add_argument('--home',choices=('molene','93162el'),required=True)
    study.add_argument('--inputs',type=Path,nargs='+',required=True)
    study.add_argument('--out',type=Path,required=True)
    study.add_argument('--render',action='store_true')
    study.add_argument('--render-interiors',action='store_true')
    study.add_argument('--render-interior-details',action='store_true')
    study.add_argument('--width',type=int)
    study.add_argument('--samples',type=int)
    replay = cmds.add_parser('replay-feature')
    replay.add_argument('--home', choices=CASES, required=True)
    replay.add_argument('--out', type=Path, required=True)
    replay.add_argument('--render', action='store_true', help='Produce a new street render from the rebuilt GLB')
    rerender = cmds.add_parser('render-replay')
    rerender.add_argument('--home', choices=CASES, required=True)
    rerender.add_argument('--out', type=Path, required=True)
    verify = cmds.add_parser('verify-bundle')
    verify.add_argument('--home', choices=CASES)
    verify.add_argument('--out', type=Path, required=True)
    args = cli.parse_args()
    try:
        if args.command == 'inventory':
            result = inventory()
        elif args.command == 'generate':
            result = produce(args.inputs, args.out, args.home, args.width, args.samples)
        elif args.command == 'generate-original-batch':
            result = run_original_batch(args.manifest, args.out, args.width, args.samples)
        elif args.command == 'generate-reviewed-study':
            result = run_reviewed_study(args.home,args.inputs,args.out,render=args.render,
                                        render_interiors=args.render_interiors,render_interior_details=args.render_interior_details,
                                        width=args.width,samples=args.samples)
        elif args.command == 'replay-feature':
            result = replay_feature(args.home, args.out, args.render)
        elif args.command == 'render-replay':
            result = render_replay(args.home, args.out)
        else:
            result = check_bundle(args.out, args.home)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        cli.exit(1, f'Home generation stopped: {error}\n')
    print(json.dumps(result, indent=2))
    if args.command == 'generate-original-batch' and any(job['status'] != 'generated' for job in result.values()):
        cli.exit(1, 'Original-input batch incomplete. See original-batch-report.json for each home.\n')


if __name__ == '__main__':
    main()
