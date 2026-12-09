import unittest

from roof_overlay import area, cover, peak_rules


class RoofOverlayTest(unittest.TestCase):
    def test_higher_roof_cuts_but_does_not_lose_coverage(self):
        spec={'ridgeX':5,'frontY':1,'peakZ':13,'pitch':1.5,'fallPerFt':1}
        height,rules=peak_rules(spec,1)
        original=[(4,0,10),(8,0,10),(8,6,10),(4,6,10)]
        kept,peak=cover(original,rules)
        self.assertGreater(area(peak),0)
        self.assertAlmostEqual(sum(area(p) for p in kept)+area(peak),area(original))
        self.assertTrue(all(y>=1 and x>=5 and height((x,y,z))>=z-1e-7 for x,y,z in peak))
        self.assertTrue(any(abs(height(p)-p[2])<1e-7 for p in peak))

    def test_roof_below_existing_keeps_original(self):
        spec={'ridgeX':5,'frontY':1,'peakZ':9,'pitch':1.5,'fallPerFt':1}
        _,rules=peak_rules(spec,1)
        original=[(5,1,10),(8,1,10),(8,6,10),(5,6,10)]
        kept,peak=cover(original,rules)
        self.assertFalse(peak)
        self.assertAlmostEqual(sum(area(p) for p in kept),area(original))


if __name__=='__main__':unittest.main()
