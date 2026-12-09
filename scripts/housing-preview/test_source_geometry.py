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

    def test_upper_envelope_splits_a_valley_and_preserves_closed_shells(self):
        from collections import Counter
        from roof_seams import exposed_faces, visible_join, watertight_skin
        low=patch_box('rising from left',lambda x,y:4-x/5)
        high=patch_box('rising from right',lambda x,y:2+x/5)
        sides=exposed_faces([low,high])
        self.assertEqual(max(p[0] for poly in sides[0] for p in poly),5.)
        self.assertEqual(min(p[0] for poly in sides[1] for p in poly),5.)
        self.assertEqual(visible_join(low,high,[low,high])[0][3],'valley')
        for side in sides:
            _,faces=watertight_skin(side)
            counts=Counter(tuple(sorted((a,b))) for f in faces for a,b in zip(f,f[1:]+f[:1]))
            self.assertTrue(all(c==2 for c in counts.values()))

    def test_upper_envelope_resolves_coplanar_ownership_without_doubling(self):
        from roof_seams import exposed_faces
        a,b=patch_box('first',4),patch_box('second',4,x0=3,x1=14)
        self.assertEqual(min(pt[0] for poly in exposed_faces([a,b])[1] for pt in poly),10.)

    def test_inner_wall_corner_meets_both_source_offsets_without_shifting_outer_corner(self):
        from wall_join import miter_slopes
        ring=[(0,0),(10,0),(10,7),(0,7)]
        a0,a1=miter_slopes(ring,0)
        b0,b1=miter_slopes(ring,1)
        self.assertEqual((a0,a1,b0,b1),(-1.,1.,-1.,1.))
        d=-.56
        self.assertEqual((10+a1*d,-d),(10+d,b0*d))
