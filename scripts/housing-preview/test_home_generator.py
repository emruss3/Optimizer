"""Regression checks for ten known workflow routes and artifact lineage."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import run_home_generator as generator

ROOT = generator.HERE.parents[1]
HOUSING = ROOT / 'src/features/site-plan/housing'
ASSETS = ROOT / 'public/home-designs/middle-tennessee/placement'


class HomeGeneratorTest(unittest.TestCase):
    def test_ten_cases_keep_their_catalog_and_generator_evidence_explicit(self):
        inventory = generator.inventory()
        expected = {'warwick': 'gh01-v8', 'gladeview': 'mj02-v4', 'harpeth': 'br02-v9',
                    'hardeman': 'fr02-v5', 'conar': 'fr01-v5', 'lockwood': 'br01-v6',
                    'belmont': 'gh02-v8', 'dogwood': 'mj01-v8',
                    'paddock': 'ga01-v4', 'station-creek': 'ga02-v4'}
        self.assertEqual({key: v['catalogRevision'] for key, v in inventory.items()}, expected)
        openings = json.loads((HOUSING / 'portfolioApertureReceipts.json').read_text())
        views = json.loads((HOUSING / 'portfolioObliqueReceipts.json').read_text())
        for key, case in inventory.items():
            with self.subTest(home=key):
                revision = case['catalogRevision']
                asset = ASSETS.parent / case['catalogAsset']
                mesh = generator.digest(asset)
                if key == 'warwick':
                    self.assertTrue(case['catalogIsSourceOutput'])
                    review = json.loads((asset.parent / 'review.json').read_text())
                    self.assertEqual(mesh, review['artifacts']['model']['sha256'])
                    self.assertEqual(review['checkedOpenings'], 34)
                    self.assertNotEqual(mesh, generator.digest(ASSETS / 'gh01-v7.glb'))
                else:
                    receipt = openings[revision]
                    self.assertGreater(receipt['openingCount'], 0)
                    self.assertEqual(receipt['openingCount'], receipt['seen'])
                    self.assertEqual((receipt['partial'], receipt['review']), (0, 0))
                    self.assertEqual(mesh, receipt['sha256'])
                    self.assertEqual(mesh, views[revision]['meshSha256'])
                    self.assertFalse(case['catalogIsSourceOutput'])
                for stage in case['stages']:
                    self.assertTrue((generator.HERE / stage).is_file(), stage)
                self.assertTrue(case['regressions'])
                self.assertEqual(case['workflow'], 'source-first' if key in ('warwick', 'gladeview', 'hardeman', 'station-creek', 'dogwood')
                                 else 'catalog-feature-replay')
                if case['intake']:
                    profile = generator.source_hashes(generator.CASES[key])
                    self.assertEqual(set(profile), {'exterior', 'plans'} if key == 'station-creek' else {'exterior', 'main', 'upper'})
                    self.assertEqual(len(set(profile.values())), len(profile))
                    self.assertTrue(all(len(s) == 64 for s in profile.values()))

    def test_recognizes_hashes_in_any_order_and_rejects_wrong_home(self):
        for key in ('warwick', 'gladeview', 'hardeman', 'station-creek', 'dogwood'):
            case = generator.CASES[key]
            hashes = list(generator.source_hashes(case).values())
            paths = tuple(map(Path, ('z.jpg', 'a.jpg', 'k.jpg')[:len(hashes)]))
            with patch.object(generator, 'digest', side_effect=dict(zip(paths, reversed(hashes))).__getitem__):
                self.assertEqual(generator.route(paths), key)
                with self.assertRaisesRegex(ValueError, 'No catalog model was substituted'):
                    generator.route(paths, 'gladeview' if key == 'warwick' else 'warwick')
                with self.assertRaisesRegex(ValueError, 'do not match'):
                    generator.route([paths[0], paths[0], *paths[2:]])

    def test_warwick_alias_preserves_both_exact_plan_inputs(self):
        case = generator.CASES['warwick']
        sources = generator.source_hashes(case)
        alias = '660094e8584502831e27a9f1a8a33d5251892c06798c352dba7e2f6685ccd78f'
        actual = {*sources.values(), alias} - {sources['exterior']}
        self.assertEqual(generator.match_source_hashes(case, actual), {**sources, 'exterior': alias})
        self.assertIsNone(generator.match_source_hashes(case, actual - {sources['upper']} | {'different-plan'}))

    def test_unknown_or_non_ported_uploads_do_not_run_or_create_outputs(self):
        with TemporaryDirectory() as temp:
            paths = [Path(temp) / str(i) for i in range(3)]
            for path in paths:
                path.write_bytes(('not a known source input ' + path.name).encode())
            out = Path(temp) / 'review'
            with patch.object(subprocess, 'run') as worker:
                with self.assertRaisesRegex(ValueError, 'No catalog model was substituted'):
                    generator.produce(paths, out)
                for key, case in generator.CASES.items():
                    if 'source' in case:
                        continue
                    with self.assertRaisesRegex(ValueError, 'no original-image intake'):
                        generator.produce(paths, out, key)
                worker.assert_not_called()
                self.assertFalse(out.exists())

    def test_render_replay_rejects_catalog_symlink_even_if_bytes_match(self):
        with TemporaryDirectory() as temp:
            out = Path(temp)
            revision = generator.CASES['paddock']['catalog']
            published = ASSETS / (revision + '.glb')
            (out / published.name).symlink_to(published)
            (out / 'feature-replay-receipt.json').write_text(json.dumps({
                'home': 'paddock', 'workflow': 'catalog-feature-replay', 'catalogRevision': revision,
                'modelSha256': generator.digest(published), 'matchesPublished': True,
            }))
            with patch.object(subprocess, 'run') as worker:
                with self.assertRaisesRegex(ValueError, 'local rebuilt model'):
                    generator.render_replay('paddock', out)
                worker.assert_not_called()

    def test_shared_intake_binds_the_correct_outputs_and_rejects_swaps(self):
        for key in ('warwick', 'gladeview', 'hardeman', 'station-creek', 'dogwood'):
            with self.subTest(home=key), TemporaryDirectory() as temp:
                out = Path(temp) / 'run'
                case = generator.CASES[key]
                status, plans, openings = case['auditFields']

                def compile_fixture(args, check):
                    self.assertTrue(check)
                    self.assertEqual(Path(args[1]), generator.HERE / case['intake'])
                    self.assertIn('--render', args)
                    if case.get('intakeProfile'):
                        self.assertEqual(Path(args[args.index('--profile') + 1]), generator.HERE / case['source'])
                    self.assertEqual(args[-4:], [case['renderOptions'][0], '900', case['renderOptions'][1], '16'])
                    out.mkdir()
                    for role, name in case['outputs'].items():
                        (out / name).write_text(role)
                    (out / case['outputs']['geometry']).write_text(json.dumps({'openings': ['one', 'two']}))
                    (out / case['outputs']['audit']).write_text(json.dumps({status: 'PASS', plans: 2, openings: 2}))

                photos = tuple(map(Path, ('a.jpg', 'b.jpg', 'c.jpg')[:len(generator.source_hashes(case))]))
                by_file = dict(zip(photos, generator.source_hashes(case).values()))
                file_digest = generator.digest
                with patch.object(generator, 'digest', side_effect=lambda p: by_file[p] if p in by_file else file_digest(p)), \
                     patch.object(subprocess, 'run', side_effect=compile_fixture):
                    receipt = generator.produce(photos, out, key, 900, 16)
                self.assertEqual(receipt, generator.check_bundle(out, key))
                image = out / case['outputs']['facade']
                image.write_bytes(b'different catalog render')
                with self.assertRaisesRegex(ValueError, 'changed after verification'):
                    generator.check_bundle(out, key)

    def test_batch_cannot_silently_replay_or_drop_incomplete_homes(self):
        with TemporaryDirectory() as temp:
            root=Path(temp)
            manifest=root / 'test.json'
            request={key:{'blocked':'No verified complete inputs'} for key in generator.CASES}
            request['conar']={'inputs':['front.jpg','main.jpg','elevation.jpg']}
            manifest.write_text(json.dumps(request))
            with patch.object(generator, 'replay_feature') as replay:
                report = generator.run_original_batch(manifest, root / 'out')
                replay.assert_not_called()
            self.assertEqual(set(report), set(generator.CASES))
            self.assertEqual(report['conar']['status'], 'failed')
            self.assertEqual(report['hardeman']['status'], 'blocked')
            self.assertFalse((root / 'out' / 'conar').exists())
            del request['lockwood']
            manifest.write_text(json.dumps(request))
            with self.assertRaisesRegex(ValueError, 'List all ten'):
                generator.run_original_batch(manifest, root / 'incomplete')


if __name__ == '__main__':
    unittest.main()
