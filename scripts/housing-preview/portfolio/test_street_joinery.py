import copy
import json
from pathlib import Path
import unittest
from build_street_joinery import pane_bounds, plan_check


class StreetJoineryTest(unittest.TestCase):
    def setUp(self):
        self.profile=json.loads(Path(__file__).with_name('harpeth_street_joinery.json').read_text())

    def test_schedule_models_75_distinct_cells(self):
        names=set()
        for row in self.profile['windows']:
            cells=list(pane_bounds(row))
            self.assertEqual(len(cells),row['columns']*(len(row['rowBreaks'])-1))
            xmin,xmax,y,zmin,zmax=row['boundsFt']
            for name,(x,X,plane,z,Z) in cells:
                self.assertNotIn(name,names);names.add(name)
                self.assertTrue(xmin<=x<X<=xmax+1e-9 and zmin<=z<Z<=zmax+1e-9)
                self.assertAlmostEqual(plane-y,.036)
        self.assertEqual(len(names),75)

    def test_upper_openings_have_two_sashes_and_twelve_panes_each(self):
        rows=[r for r in self.profile['windows'] if r['level']==1]
        self.assertEqual(len(rows),3)
        for row in rows:
            self.assertEqual(row['sashColumns'],[2,2])
            self.assertEqual(len(list(pane_bounds(row))),12)

    def test_rejects_unordered_bands(self):
        row=copy.deepcopy(self.profile['windows'][0]);row['rowBreaks']=[0,.5,.4,1]
        with self.assertRaises(ValueError):
            list(pane_bounds(row))

    def test_sash_changes_do_not_authorize_moving_opening(self):
        plan={'floors':[{'openings':[]},{'openings':[]}]}
        for r in [*self.profile['windows'],self.profile['entry']]:
            x,X,y,*_=r['boundsFt']
            plan['floors'][r['level']]['openings'].append({'x1':x,'x2':X,'y':y,'kind':'entry' if r is self.profile['entry'] else 'window'})
        plan_check(self.profile,plan)
        self.profile['windows'][0]['columns']=2
        plan_check(self.profile,plan)
        self.profile['windows'][0]['boundsFt'][0]+=.5
        with self.assertRaises(AssertionError):
            plan_check(self.profile,plan)


if __name__=='__main__':
    unittest.main()
