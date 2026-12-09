import unittest
from window_sash_layout import double_hung_layout


class WindowLayoutTest(unittest.TestCase):
    def test_double_hung_pair_is_four_physical_sashes(self):
        frames, panes, sashes=double_hung_layout([5,11,2,12,17],2)
        self.assertEqual((len(sashes),len(panes)),(4,16))
        for sash in sashes:
            self.assertEqual(sum(p[1]==sash for p in panes),4)
            self.assertEqual(sum(n.startswith(sash) and n.endswith(('stile','rail')) for n,_ in frames),4)
        low=next(q for _,s,q in panes if s=='unit-1 sash-1')
        high=next(q for _,s,q in panes if s=='unit-1 sash-2')
        self.assertGreater(high[1],low[1])
        self.assertTrue(any(s=='unit coupling mullion' for s,_ in frames))

    def test_single_unit_keeps_grids_inside_opening(self):
        _,panes,sashes=double_hung_layout([3,6,-2.7,13,18.2],1)
        self.assertEqual((len(sashes),len(panes)),(2,8))
        for _,_,(x,y,z,X,Y,Z) in panes:
            self.assertTrue(3<x<X<6 and -2.7<y<Y<-2.3 and 13<z<Z<18.2)

    def test_rejects_impossible_frame_width(self):
        with self.assertRaises(ValueError):
            double_hung_layout([.5,1.6,0,0,7],2)

if __name__=='__main__':unittest.main()
