"""Regression tests for the original-plan interior fixtures and shared kernel."""
from collections import Counter
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

HERE=Path(__file__).resolve().parent
PROFILE=HERE/'plan-photo-source'
sys.path.insert(0,str(PROFILE))
from intake import compile_trace
from interior import slab_mesh, walls_pieces
from facade_math import sash_layout, rake_height
from fitout import axes, basin_rects, components, cutouts, peninsula_outline, shower_outline, to_local, to_world


def read(key):
    return json.loads((PROFILE/'fixtures'/f'{key}-reviewed.json').read_text())


def compile_profile(p):
    return compile_trace(p,list(p['sources'].values()))


class ReviewedInteriorTests(unittest.TestCase):
    def test_source_shapes_are_not_rectangular_fixture_symbols(self):
        profile=read('molene')
        main,upper=compile_profile(profile)['interior']['floors']
        kitchen={x['id']:x for x in main['fixtures']}
        bath={x['id']:x for x in upper['fixtures']}
        peninsula=kitchen['m-kitchen-peninsula']; shower=bath['m-primary-shower']
        self.assertEqual(len([x for x in kitchen.values() if x['type']=='stool']),3)
        self.assertGreater(len(peninsula_outline(peninsula)),8)
        pan=shower_outline(shower)
        self.assertEqual(len(pan),5)
        self.assertNotEqual(pan[0][0],pan[-1][0])
        self.assertNotEqual(pan[0][1],pan[-1][1])
        self.assertIn('diagonal-glass-door',{key for key,_,_ in components(shower,bath)})
        self.assertIn('curved-worktop',{key for key,_,_ in components(peninsula,kitchen)})
        self.assertEqual(main['reviewViews'][0]['room'],'kitchen')
        self.assertEqual(upper['reviewViews'][0]['room'],'m-primary-bath')
        profile['interior']['floors'][0]['fixtureDetails']['m-kitchen-sink']['host']='m-kitchen-peninsula'
        with self.assertRaisesRegex(ValueError,'Curved worktop with unreviewed cutout'):
            compile_profile(profile)

    def test_detail_view_must_reference_real_room(self):
        p=read('93162el')
        p['interior']['floors'][0]['reviewViews'][0][1]='fictitious'
        with self.assertRaisesRegex(ValueError,'Invalid interior detail camera'):
            compile_profile(p)

    def test_laundry_sink_is_a_separate_supported_source_fixture(self):
        model=compile_profile(read('93162el'))
        main=model['interior']['floors'][0]
        by_id={f['id']:f for f in main['fixtures']}
        fixture=by_id['ad-mud-utility-sink']
        self.assertEqual(fixture['room'],'ad-mud')
        self.assertEqual(fixture['ifcClass'],'IfcSanitaryTerminal')
        self.assertNotIn('host',fixture)
        self.assertLess(by_id['ad-washer']['rect'][2],by_id['ad-dryer']['rect'][0])
        self.assertLess(by_id['ad-dryer']['rect'][2],fixture['rect'][0])
        names={n for n,_,_ in components(fixture,by_id)}
        self.assertTrue({'utility-leg-0','utility-leg-3','basin-0','drain-0'}<=names)

    def test_source_joinery_preserves_individual_sash_layout_and_arch(self):
        molene=compile_profile(read('molene'))
        ad=compile_profile(read('93162el'))
        def op(model,label):
            return next(o for o in model['openings'] if o['label']==label)
        self.assertEqual(op(molene,'Garage-over bedroom pair')['sashes'],[[2,3],[2,3]])
        for label,sashes,panes in [('Primary front pair',2,16),('Living triple window',3,30)]:
            o=op(molene,label)
            self.assertEqual((len(o['sashes']),len(o['liteLayout'])),(sashes,panes))
        self.assertEqual(op(ad,'Small entry upper sash')['sashes'],[[2,3]])
        door=op(ad,'Recessed arched entry')
        arc=door['archProfile']
        self.assertAlmostEqual(max(p[1] for p in arc),door['heightFt'])
        self.assertGreater(arc[12][1]-arc[0][1],1.8)
        self.assertEqual(len(ad['stackedWindowPanels'][0]['windows']),6)
        self.assertNotIn('Porch roof',molene['requiredRoofNames'])
        sample=sash_layout(4,4,[[2,3],[2,4]])
        self.assertGreater(min(r[3] for r in sample if r[0]==1)-max(r[4] for r in sample if r[0]==0),.14)
        self.assertAlmostEqual(rake_height(3.25,[(0,1),(2,2),(4.5,7)]),4.5)

    def test_publisher_room_dimensions_drive_geometry(self):
        ad=compile_profile(read('93162el'))
        for level,room,w,h in [(0,'ad-kitchen',184,180),(1,'ad-loft',144,228)]:
            space=ad['interior']['floors'][level]['rooms'][room]
            self.assertEqual(space['sourcePrintedInches'],[w,h])
            self.assertEqual(space['dimensionsFt'],[w/12,h/12])
            x,y=zip(*space['ring'])
            self.assertAlmostEqual(max(x)-min(x),w/12)
            self.assertAlmostEqual(max(y)-min(y),h/12)

    def test_fixtures_cannot_appear_on_a_setback_facade(self):
        profile=read('93162el')
        shower=next(f for f in profile['interior']['floors'][0]['fixtures'] if f[0]=='ad-master-shower')
        shower[3][1]=.67
        with self.assertRaisesRegex(ValueError,'Fixture projects outside its floor'):
            compile_profile(profile)

    def test_fitout_uses_drawn_rooms_approaches_basin_counts_and_worktop_hosts(self):
        for name,host,sink,closet,operation in (
            ('molene','m-kitchen-north','m-kitchen-sink','m-bed-closet-door','bifold'),
            ('93162el','ad-cook-island','ad-island-sink','ad-suite2-closet-door','double'),
        ):
            model=compile_profile(read(name))
            main,upper=model['interior']['floors']
            data={f['id']:f for f in main['fixtures']}
            self.assertEqual(data[sink]['host'],host)
            self.assertEqual(len(cutouts(data[host],data)),2)
            self.assertEqual(data[host]['heightFt'],data[sink]['heightFt'])
            self.assertEqual(next(d for d in upper['doors'] if d['id']==closet)['operation'],operation)
            for floor in (main,upper):
                by_id={o['id']:o for o in floor['fixtures']}
                for o in by_id.values():
                    w,d=axes(o);u,v=.32*w,.74*d
                    p=to_world(o,u,v);s,t=to_local(o,*p)
                    self.assertAlmostEqual(u,s)
                    self.assertAlmostEqual(v,t)
                    pp=components(o,by_id)
                    self.assertEqual(len(pp),len({name for name,_,_ in pp}))
                    for part,_,rings in pp:
                        for ring,z in rings:
                            self.assertTrue(all(-.0001<=u<=w+.0001 and -.0001<=v<=d+.0001 for u,v in ring),(o['id'],part))
            for f in (main,upper):
                for r in f['rooms'].values():
                    if len(r['ring'])>4:
                        self.assertLess(r['areaSf'],r['dimensionsFt'][0]*r['dimensionsFt'][1])
        ad=compile_profile(read('93162el'))['interior']['floors'][0]
        owner=next(o for o in ad['fixtures'] if o['id']=='ad-master-vanity')
        self.assertEqual(len(basin_rects(owner)),2)
        self.assertEqual(next(d for d in ad['doors'] if d['id']=='ad-pantry-door')['host'],'ad-pantry-south')

    def test_hosted_sink_cannot_overlap_wall_or_disconnected_worktop(self):
        p=read('molene')
        raw=p['interior']['floors'][0]
        raw['fixtureDetails']['m-kitchen-sink']['host']='m-kitchen-east'
        with self.assertRaisesRegex(ValueError,'Sink cutout outside finished worktop'):
            compile_profile(p)
        raw['fixtureDetails']['m-kitchen-sink']['host']='m-powder-sink'
        with self.assertRaisesRegex(ValueError,'Invalid sink worktop host'):
            compile_profile(p)
    def test_slab_has_one_closed_thickness_skin_around_void(self):
        ring=[(0,0),(12,0),(12,14),(0,14)]
        v,f=slab_mesh(ring,[(5,2,8,10)],9,9.5)
        edges=Counter(tuple(sorted((b,a))) for cut in f for a,b in zip(cut,cut[1:]+cut[:1]))
        self.assertEqual(set(edges.values()),{2})
        area=0
        for face in f:
            if all(v[i][2]==9.5 for i in face):
                p=[v[i][:2] for i in face]
                area+=abs(sum(x*Y-X*y for (x,y),(X,Y) in zip(p,p[1:]+p[:1])))/2
        self.assertEqual(area,12*14-3*8)

    def test_original_profiles_keep_geometry_general_and_garages_separate(self):
        specs=(
          ('molene','garage','m-garage-entry','garage-north',[11,19+10/12],2,{'m-primary','m-wic','m-hall-bath'}),
          ('93162el','ad-garage','ad-garage-mud-door','ad-garage-sep',[13,22],1,
           {'ad-loft','ad-flex','ad-upper-bath'}))
        for key,room,door,wall,dims,count,up in specs:
            with self.subTest(key=key):
                p=read(key)
                model=compile_profile(p)
                d=model['interior']
                main,upper=d['floors']
                self.assertEqual(len(d['stairs']['flights']),count)
                self.assertGreaterEqual(len(d['stairs']['treads']),14)
                self.assertTrue(up<=set(upper['rooms']))
                self.assertEqual([i['id'] for i in main['doors'] if room in i['connects']],[door])
                for got,want in zip(main['rooms'][room]['dimensionsFt'],dims):
                    self.assertAlmostEqual(got,want,places=5)
                host=main['walls'][wall]
                self.assertEqual(len(list(walls_pieces(host))),3)
                self.assertTrue(any(x['type']=='shower' for x in main['fixtures']+upper['fixtures']))
                self.assertTrue(any(x['type']=='washer' for x in main['fixtures']))

    def test_gate_rejects_blocked_stairs_and_mislabeled_garage_faces(self):
        p=read('molene')
        small=deepcopy(p)
        small['interior']['stairs']['upperVoidFt'][3]-=1
        with self.assertRaisesRegex(ValueError,'does not cover'):
            compile_profile(small)
        bad=deepcopy(p)
        bad['interior']['floors'][0]['dimensionFaces']['garage'][0][1][0]+=1
        with self.assertRaisesRegex(ValueError,'wall face reference'):
            compile_profile(bad)
        bad=deepcopy(p)
        bad['interior']['floors'][0]['doors']=[x for x in bad['interior']['floors'][0]['doors'] if x[0]!='m-garage-entry']
        with self.assertRaisesRegex(ValueError,'without a documented connection'):
            compile_profile(bad)

    def test_source_swap_is_not_a_reviewed_rerun(self):
        p=read('93162el')
        with self.assertRaisesRegex(ValueError,'original'):
            compile_trace(p,['not-the-original']*len(p['sources']))
