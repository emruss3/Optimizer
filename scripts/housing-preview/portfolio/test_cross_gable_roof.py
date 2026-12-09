import copy
import json
from pathlib import Path
import unittest

from build_cross_gable_roof import solve


class CrossGableTest(unittest.TestCase):
    def setUp(self):
        self.profile=json.loads(Path(__file__).with_name('harpeth_cross_gables.json').read_text())

    def test_shared_intersection_from_two_planes(self):
        sheets, host, joins=solve(self.profile)
        for a,b,p,q,kind in joins:
            if kind=='valley':
                self.assertTrue(any(p in segment and q in segment for segment in host))
                self.assertIn(p,sheets[a])
                self.assertIn(q,sheets[a])

    def test_edit_changes_both_sides_of_valley_and_ridge(self):
        before, _, _=solve(self.profile)
        revised=copy.deepcopy(self.profile)
        revised['gables'][1]['peakZ']+=.65
        after, host, joins=solve(revised)
        for side in ('West','East'):
            n=f'Harpeth dormer 2 {side} slate'
            self.assertNotEqual(before[n],after[n])
        ridge=next(j for j in joins if j[0]=='Harpeth dormer 2 West slate' and j[-1]=='dormer ridge')
        self.assertAlmostEqual(ridge[2][2],31.21)
        self.assertTrue(any(ridge[3] in section for section in host))

    def test_reject_overlapping_dormer(self):
        self.profile['gables'][1]['center']=self.profile['gables'][0]['center']+1
        with self.assertRaisesRegex(ValueError,'crosses another'):
            solve(self.profile)


if __name__=='__main__':
    unittest.main()
