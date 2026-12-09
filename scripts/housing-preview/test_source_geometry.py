"""Regression tests for trace-only roof/detail helpers (no Blender needed)."""
import sys
from pathlib import Path
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parent/'plan-photo-source'))
from roof_seams import crossing, exposed_intervals, patch
from facade_math import segmental_arch


def patch_box(name,z,story=1,x0=0,x1=10):
    h=z if callable(z) else lambda x,y:z
    return patch(name,story,[(x,y,h(x,y)) for x,y in ((x0,0),(x1,0),(x1,5),(x0,5))])


class SourceGeometryTests(unittest.TestCase):
    def test_trim_clips_only_higher_competing_roofs_on_its_story(self):
        edge=[(0,1,1),(10,1,1)]
        covers=[patch_box('A',20),patch_box('B',1.3,x0=2,x1=4),
                patch_box('C',1.7,x0=3,x1=7),patch_box('D',.8),patch_box('E',4,story=0)]
        self.assertEqual(exposed_intervals('A',1,edge,covers),[(0,.2),(.7,1)])

    def test_roof_height_threshold_is_solved_within_footprint(self):
        edge=[(0,1,1),(10,1,1)]
        cut=exposed_intervals('A',1,edge,[patch_box('B',lambda x,y:x/5)])
        self.assertAlmostEqual(cut[0][1],.57,places=5)

    def test_plane_crossing_is_interior_and_coincident_planes_are_not_valleys(self):
        flat=patch_box('A',1.5)
        slope=patch_box('B',lambda x,y:x/5)
        ends=crossing(flat,slope)
        self.assertTrue(ends)
        self.assertEqual({round(p[0],6) for p in ends},{7.5})
        self.assertEqual({round(p[1],6) for p in ends},{0,5})
        self.assertIsNone(crossing(flat,patch_box('C',1.5)))
        self.assertIsNone(crossing(flat,patch_box('D',lambda x,y:x/5,x0=7.5)))

    def test_segmental_arch_centers_on_the_registered_door_without_shrinking_it(self):
        vertices=segmental_arch(12,3.2,6.73,7.49,pieces=18)
        self.assertEqual(len(vertices),19)
        self.assertAlmostEqual(vertices[0][0],10.4)
        self.assertAlmostEqual(vertices[-1][0],13.6)
        self.assertAlmostEqual(vertices[0][1],6.73)
        self.assertAlmostEqual(vertices[9][1],7.49)
        with self.assertRaises(ValueError):
            segmental_arch(12,2,6,8)
