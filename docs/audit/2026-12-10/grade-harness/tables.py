import json,glob,collections
NAMES={'mf553602':'1023 21st Ave N (multifamily, wrap garage)','mf660125':'5525 Mt View Rd (multifamily)','p659461':'468 Ponder Pl (multifamily)','p659512':'451 Ponder Pl (multifamily)','th667574':'2622 W Heiman St (townhomes, 32 homes)','sf550510':'2400 W Heiman St (subdivision, 43 homes)','sf682644':'4701 Bowfield Dr (subdivision, 35 lots)','sf680001':'0 Union Hill Rd (3 lots)','mf487850':'1011 21st Ave N (multifamily, two bars)'}
order=['sf682644','sf550510','sf680001','th667574','mf553602','p659461','p659512','mf660125','mf487850']
def qs(a,p):
    a=sorted(a); return a[min(len(a)-1,max(0,round(p*(len(a)-1))))] if a else None
import sys,os
D=sys.argv[1] if len(sys.argv)>1 else '.'
order=[p for p in order if os.path.exists(f'{D}/m_{p}_review.json') and os.path.exists(f'{D}/m_{p}_rendering.json')]
R={(p,l):json.load(open(f'{D}/m_{p}_{l}.json')) for p in order for l in ('review','rendering')}
out=[]
out.append('### T1. The surface the 3D lays things on (a 6 m lattice of the grading plan) against the grading plan itself\n')
out.append('| Plan | median gap | p90 | p99 | max | parcel area off by >1 in | >6 in |\n|---|---|---|---|---|---|---|')
for p in order:
    l=R[(p,'rendering')]['latticeVsGrade_in']; out.append(f"| {NAMES[p]} | {l['med']} in | {l['p90']} in | {l['p99']} in | {l['max']} in | {l['over1in_pct']}% | {l['over6in_pct']}% |")
out.append('\n### T2. What is seen, by kind: height above the grading plan (Illustrated look). "Skin" is the median; the range is p05 to p95\n')
out.append('| Plan | lawn | street asphalt | drive / parking pavement | driveway | graded sidewalk | building walk ribbon | curb top |\n|---|---|---|---|---|---|---|---|')
def pick(r,pred):
    best=None
    for k,v in r['M1b_seenVsGrade'].items():
        if pred(k) and (best is None or v['n']>best[1]['n']): best=(k,v)
    return f"{best[1]['skin_in']} in ({best[1]['p05_in']} to {best[1]['p95_in']})" if best else 'none'
for p in order:
    r=R[(p,'rendering')]
    out.append(f"| {NAMES[p]} | {pick(r,lambda k:k.startswith('open -> ') and ('lot|grass' in k or 'site|grass' in k))} | {pick(r,lambda k:k.startswith('street -> pavement'))} | {pick(r,lambda k:(k.startswith('drive -> ') or k.startswith('parking -> ')) and ('court-pavement' in k or 'pavement|asphalt' in k))} | {pick(r,lambda k:k.startswith('driveway -> driveway'))} | {pick(r,lambda k:'graded-walk' in k)} | {pick(r,lambda k:k.startswith('open -> walk/'))} | {pick(r,lambda k:k.endswith('-> curb|concrete') and (k.startswith('open') or k.startswith('street')))} |")
out.append('\n### T3. Curbs: share of free pavement edge that has a curb, and the curb as built. The curb\'s height is read against the paving at the curb\'s own line (3/4 in inside the edge; since step 6b) and, as before, against the paving 27.5 in inside the edge\n')
out.append('| Plan | look | paved kind | free edge | with curb | curb above pavement at its line (p05 / median / p95) | curb above pavement 27.5 in in (p05 / median / p95) | curb top above ground behind (p05 / median / p95) |\n|---|---|---|---|---|---|---|---|')
for p in order:
    for l in ('review','rendering'):
        for k,c in R[(p,l)]['M4_curbs'].items():
            rv=c['reveal_in']; bk=c['aboveBack_in']
            f=lambda s: f"{s['p05']} / {s['med']} / {s['p95']} in" if s.get('n',0)>=10 else '-'
            al=c.get('revealAtLine_in') or {}
            out.append(f"| {NAMES[p].split(' (')[0]} | {'Review' if l=='review' else 'Illustrated'} | {k} | {c['free_edge_ft']} ft | {c['curbed_pct']}% | {f(al)} | {f(rv)} | {f(bk)} |")
out.append('\n### T4. Edges: the height step drawn between two neighbours (Illustrated look), p05 / median / p95, and the same step less the grading plan\'s own step\n')
out.append('| Plan | edge (inside kind [what is drawn] / outside kind [what is drawn]) | length | drawn step | drawn less plan |\n|---|---|---|---|---|')
want=['driveway[driveway|concrete] | open[graded-walk|concrete]','driveway[driveway|concrete] | open[lot|grass]','building[BUILDING-PAD] | open[lot|grass]','building[BUILDING-PAD] | open[site|grass]','building[BUILDING-PAD] | driveway[driveway|concrete]','street[pavement|fresh-asphalt] | open[curb|concrete]','drive[pavement|asphalt] | open[site|grass]','parking[court-pavement|fresh-asphalt] | open[site|grass]','drive[curb|concrete] | open[site|grass]','building[BUILDING-PAD] | open[walk/0|concrete]','building[BUILDING-PAD] | parking[court-pavement|fresh-asphalt]','drive[court-pavement|fresh-asphalt] | drive[streets|asphalt]','street[pavement|fresh-asphalt] | driveway[driveway|concrete]','drive[pavement|asphalt] | open[approach|concrete]']
for p in order:
    e=R[(p,'rendering')]['M2_edgeSteps_in']
    for w in want:
        if w in e and e[w]['len_ft']>=15:
            v=e[w]; out.append(f"| {NAMES[p].split(' (')[0]} | {w.replace('|',' ').replace('  ',' / ',1) if False else w.replace(' | ',' / ').replace('|',':')} | {v['len_ft']} ft | {' / '.join(str(x) for x in v['drawnStep_in'])} in | {' / '.join(str(x) for x in v['drawnMinusPlan_in']) if v['drawnMinusPlan_in'] else '-'} in |")
out.append('\n### T5. Streets and sidewalks: slopes along each line, 3D against the grading plan (lines over 60 ft)\n')
out.append('| Plan | line | length | running max 3D (plan) | cross max 3D / p95 (plan max / p95) | grade reversals 3D (plan) | 3D above plan p05 / median / p95 / max | what is on top along the line |\n|---|---|---|---|---|---|---|---|')
for p in order:
    for ln in R[(p,'rendering')]['M3_lines']:
        if ln['len_ft']<60 or ln['kind']=='walk-ribbon' and any(x['id']==ln['id'] and x['kind'].startswith('finished') for x in R[(p,'rendering')]['M3_lines']): continue
        a=ln['aboveGrade_in']; tops=', '.join(f"{k.split('|')[0]} {v}" for k,v in sorted(ln['topClasses'].items(),key=lambda kv:-kv[1]))
        out.append(f"| {NAMES[p].split(' (')[0]} | {ln['kind']} {ln['id']} | {ln['len_ft']} ft | {ln['run3d_max_pct']}% ({ln['runPlan_max_pct']}%) | {ln['cross3d_max_pct']}% / {ln['cross3d_p95_pct']}% ({ln['crossPlan_max_pct']}% / {ln['crossPlan_p95_pct']}%) | {ln['reversals3d']} ({ln['reversalsPlan']}) | {a.get('p05')} / {a.get('med')} / {a.get('p95')} / {a.get('max')} in | {tops} |")
out.append('\n### T6. Sidewalks as the grading reports them, and paved areas\n')
out.append('| Plan | sidewalk | reported max running | max cross | |\n|---|---|---|---|---|')
for p in order:
    for w in R[(p,'rendering')]['M3_finishedWalksReported']: out.append(f"| {NAMES[p].split(' (')[0]} | {w['kind']} {w['id']} | {w['maxRunningPct']}% | {w['maxCrossPct']}% | {'over 5%' if w['maxRunningPct']>5 else ''} |")
out.append('\n| Plan | paved kind | count | area | steepest 3D slope: median / worst | steepest plan slope: median / worst | over 12% in the plan | lumps (distance from one flat plane): median / worst |\n|---|---|---|---|---|---|---|---|')
for p in order:
    by=collections.defaultdict(list)
    for q in R[(p,'rendering')]['M3_paved']: by[q['kind']].append(q)
    for k,L in by.items():
        s3=[q['slope3d_max_pct'] for q in L if q['slope3d_max_pct'] is not None]; sp=[q['slopePlan_max_pct'] for q in L]; res=[q['planeResidual_max_in'] for q in L if q['planeResidual_max_in'] is not None]
        out.append(f"| {NAMES[p].split(' (')[0]} | {k} | {len(L)} | {sum(q['area_sf'] for q in L)} sf | {qs(s3,.5)}% / {max(s3,default=None)}% | {qs(sp,.5)}% / {max(sp)}% | {sum(1 for v in sp if v>12)} | {qs(res,.5)} / {max(res,default=None)} in |")
out.append('\n### T7. Stoops, front walks and garage aprons (same in both looks)\n')
out.append('| Plan | kind | count | end on a hard surface | end short of one (distance) | nothing hard within 39 ft | end within 1 in of what it meets | climbs UP from the door to its end (median / worst) | steeper than 8.33% | crosses another building |\n|---|---|---|---|---|---|---|---|---|---|')
for p in order:
    A=R[(p,'rendering')]['M5_approaches']
    for kind in ('walk','apron'):
        L=[a for a in A if a['kind']==kind]
        if not L: continue
        on=[a for a in L if a['missH_ft']==0]; short=[a for a in L if a['missH_ft'] not in (None,0)]; none=[a for a in L if a['missH_ft'] is None]
        ok=[a for a in on if a['endAboveHard_in'] is not None and abs(a['endAboveHard_in'])<=1]
        up=[a['rise_in'] for a in L if a['rise_in']<-1]
        out.append(f"| {NAMES[p].split(' (')[0]} | {'front walk' if kind=='walk' else 'garage apron'} | {len(L)} | {len(on)} | {len(short)}{' ('+str(max(a['missH_ft'] for a in short))+' ft)' if short else ''} | {len(none)} | {len(ok)} of {len(on)} | {len(up)}{' ('+str(qs(up,.5))+' / '+str(min(up))+' in)' if up else ''} | {sum(1 for a in L if a['slope_pct'] is not None and abs(a['slope_pct'])>8.33)} | {sum(1 for a in L if a['crossesBuilding'])} |")
out.append('\n| Plan | building entries with a graded walk | blocked | reasons |\n|---|---|---|---|')
for p in order:
    E=R[(p,'rendering')]['M5_entries']
    if E: out.append(f"| {NAMES[p].split(' (')[0]} | {sum(1 for e in E if e['state']=='connected')} | {sum(1 for e in E if e['state']=='blocked')} | {'; '.join(sorted(set(e['reason'][:70] for e in E)))} |")
out.append('\n### T8. Buildings against the ground at their walls (1 ft out), Illustrated look\n')
out.append('| Plan | buildings | plan ground less floor pad: median / highest / lowest | drawn ground less pad: median / highest / lowest | drawn ground over 2 in above the pad on most of the perimeter | drawn over 12 in above somewhere | pad less engine pad | retaining wall pieces (total, tallest) | building pairs within 20 ft on different pads (largest difference) |\n|---|---|---|---|---|---|---|---|---|')
for p in order:
    r=R[(p,'rendering')]; B=[b for b in r['M6_buildings'] if b.get('pad_ft') is not None]
    col=lambda k,s:[b[k][s] for b in B if b[k].get('n')]
    pe=[abs(b['padVsEngine_ft']) for b in B if b['padVsEngine_ft'] is not None]
    w=r['M6_walls']; sa=r['M6_slopeAway']
    out.append(f"| {NAMES[p].split(' (')[0]} | {len(B)} | {qs(col('planAtWall_in','med'),.5)} / {max(col('planAtWall_in','max'))} / {min(col('planAtWall_in','min'))} in | {qs(col('seenAtWall_in','med'),.5)} / {max(col('seenAtWall_in','max'))} / {min(col('seenAtWall_in','min'))} in | {sum(1 for b in B if (b['seenAbovePad_over2in_pct'] or 0)>50)} of {len(B)} | {sum(1 for b in B if b['seenAtWall_in'].get('max',0)>12)} | {('0 ft ('+str(len(pe))+' pads)') if pe and max(pe)==0 else (str(max(pe))+' ft' if pe else 'no engine pads')} | {len(w)} ({round(sum(x['length_ft'] for x in w))} ft, {max([x['height_ft'] for x in w],default=0)} ft) | {sa['withDifferentPads']} of {sa['buildingPairsWithin20ft']} ({sa['worstPadDiff_ft']} ft) |")
out.append('\n### T9. Surfaces drawn within 1/4 in of each other at the top (flicker risk), Illustrated look\n')
out.append('| Plan | total area | largest pairs |\n|---|---|---|')
for p in order:
    z=R[(p,'rendering')]['M1b_zfight']; pairs=collections.Counter()
    for k,v in z.items(): a,b=sorted(x.split('|')[0] for x in k.split(' ~ ')); pairs[f'{a} / {b}']+=v['area_sf']
    out.append(f"| {NAMES[p].split(' (')[0]} | {sum(pairs.values())} sf | {'; '.join(f'{k} {v} sf' for k,v in pairs.most_common(3))} |")
out.append('\n### T10. Build time in the test runner (no browser), ms\n')
out.append('| Plan | grading | 3D model (Review) | 3D model (Illustrated, all trees) | parts Review / Illustrated |\n|---|---|---|---|---|')
for p in order: out.append(f"| {NAMES[p].split(' (')[0]} | {R[(p,'review')]['ms']['grade']} | {R[(p,'review')]['ms']['model']} | {R[(p,'rendering')]['ms']['model']} | {R[(p,'review')]['parts']} / {R[(p,'rendering')]['parts']} |")
# Rows added with step 1 of the one-ground-mesh rebuild. They go after T10 so that T1 to T10 stay comparable, line for line, with runs made before.
LOOKS=(('review','Review'),('rendering','Illustrated'))
short=lambda p: NAMES[p].split(' (')[0]
out.append('\n### T1b. The ground as drawn against the grading plan (curbs and stoop slabs left out), and what trees and cars stand on against the ground as drawn\n')
out.append('| Plan | look | points | drawn less plan: median (signed) | distance from the plan: median / p90 / p99 / max | off by >1 in | >6 in | stood-on less drawn: median (signed) | distance: median / p90 / p99 / max | off by >1 in |\n|---|---|---|---|---|---|---|---|---|---|')
for p in order:
    for l,L in LOOKS:
        r=R[(p,l)]; d=r.get('T1b_drawnVsGrade_in'); g=r.get('T1b_groundAtVsDrawn_in')
        if not d or not d.get('n'): continue
        out.append(f"| {short(p)} | {L} | {d['n']} | {d['signedMed']} in | {d['med']} / {d['p90']} / {d['p99']} / {d['max']} in | {d['over1in_pct']}% | {d['over6in_pct']}% | {g['signedMed']} in | {g['med']} / {g['p90']} / {g['p99']} / {g['max']} in | {g['over1in_pct']}% |")
out.append('\n### T11. Triangles and time, as the model counts them while it builds (every part it lays: ground, paving, curbs, buildings; trees are not in it)\n')
out.append('| Plan | look | triangles | laying ms | cutting ms | cuts that fell back | largest kinds (owner:material triangles) |\n|---|---|---|---|---|---|---|')
for p in order:
    for l,L in LOOKS:
        g=R[(p,l)].get('T11_groundStats')
        if not g: continue
        kinds='; '.join(f"{k.replace('|',':')} {int(v):,}" for k,v in list(g['triangles'].items())[:12])
        out.append(f"| {short(p)} | {L} | {int(g['total']):,} | {g['layMs']:,} | {g['cutMs']:,} | {g['fallbacks']} | {kinds} |")
        m=g.get('mesh')
        if m: out.append(f"| {short(p)} | {L}, the one mesh | {m['triangles']:,} | {'; '.join(f'{k} {round(v)}' for k,v in m['ms'].items())} | | | plan reads {m['planReads']:,}; cells {m['cells']:,}; open edges {m['openEdges']}; steps the plan does not explain {m['unexplainedSteps']} |")
out.append('\n### T12. Ground drawn more than once (two or more kinds over the same point, at any height), and gaps\n')
out.append('| Plan | look | drawn more than once | share of the parcel outside buildings | largest pairs | points with nothing drawn | of those, under a steep face that looks up (a curb\'s face) | open mesh edges | slits in 3D (count, ft, worst) |\n|---|---|---|---|---|---|---|---|---|')
for p in order:
    for l,L in LOOKS:
        r=R[(p,l)]; t=r.get('T12_twice')
        if not t: continue
        m=(r.get('T11_groundStats') or {}).get('mesh')
        pairs='; '.join(f"{k.replace('|',':')} {v:,} sf" for k,v in list(t['pairs'].items())[:3])
        out.append(f"| {short(p)} | {L} | {t['area_sf']:,} sf | {t['share_pct']}% | {pairs} | {r['M1b_holes']['n']} | {r['M1b_holes'].get('underSteepFace','-')}{(' (' + ', '.join(f'{k} {v}' for k,v in list(r['M1b_holes'].get('underSteepBy',{}).items())[:3]) + ')') if r['M1b_holes'].get('underSteepBy') else ''} | {m['openEdges'] if m else '-'} | {(str(r['T12_slits']['open']) + ', ' + str(r['T12_slits']['openFt']) + ' ft, ' + str(r['T12_slits']['worstIn']) + ' in') if r.get('T12_slits') else '-'} |")
# Rows added with step 6: the plan's lines as drawn
f3=lambda a: f"{a.get('p05')} / {a.get('med')} / {a.get('p95')}" if a and a.get('n') else '-'
out.append("\n### T13. Lines: each curb at its own line, the rings pads were levelled on, retaining walls (Illustrated look)\n")
out.append('| Plan | curb kind | stations | without a curb | curb top over its paving edge (p05 / median / p95) | the plan\'s own step at the line | curb top over the plan behind the line |\n|---|---|---|---|---|---|---|')
for p in order:
    r=R[(p,'rendering')]
    for k,c in (r.get('T13_curbs') or {}).items():
        out.append(f"| {short(p)} | {k} | {c['stations']} | {c['withoutCurb']} | {f3(c['topOverPavingEdge_in'])} in | {f3(c['planStep_in'])} in | {f3(c['topOverPlanBehind_in'])} in |")
out.append('\n| Plan | pad ring stations where the plan steps over 1 in | the plan\'s step there | drawn less plan (p05 / median / p95) | off by >1 in | stations where the plan does not step: drawn step p95 / max |\n|---|---|---|---|---|---|')
for p in order:
    t=R[(p,'rendering')].get('T13_padRings')
    if not t: continue
    fl=t['flatDrawnStep_in']
    out.append(f"| {short(p)} | {t['steppedStations']} | {f3(t['planStep_in'])} in | {f3(t['drawnLessPlan_in'])} in | {t['offOver1in_pct']}% | {fl.get('p95','-')} / {fl.get('max','-')} in |")
out.append('\n| Plan | walls drawn | ground within 3 ft of a wall, off the plan: median / p95 / worst | the plan\'s step across the wall (20 in each side) | drawn step less plan (p05 / median / p95) | wall face / pad edge triangles |\n|---|---|---|---|---|---|')
for p in order:
    t=R[(p,'rendering')].get('T13_walls')
    if not t: continue
    n=t['nearGroundOff_in']
    out.append(f"| {short(p)} | {t['walls']} | {n.get('med','-')} / {n.get('p95','-')} / {n.get('max','-')} in | {f3(t['stepPlan_in'])} in | {f3(t['stepDrawnLessPlan_in'])} in | {t['faceTriangles']['retaining']:,} / {t['faceTriangles']['plinth']:,} |")
out.append('\n| Plan | look | ground within 3 ft of a wall over 6 in off the plan | in the cell of a defect of the plan the mesh lists in stats.steps | in a 1 cm square of the plan (its own memo square) that a wall line the mesh lists in stats.steps passes through | drawn by other code (a basin; not excused) | the rest | the rest (x, y in m: inches off), worst first |\n|---|---|---|---|---|---|---|---|')
for p in order:
  for l in ('review','rendering'):
    t=R[(p,l)].get('T13_walls')
    if not t or 'nearListed' not in t: continue
    out.append(f"| {short(p)} | {'Review' if l=='review' else 'Illustrated'} | {t['nearOver6in']} | {t['nearListed']} | {t.get('nearSquares', t.get('nearRaster','-'))} | {t.get('nearCut','-')} | {t.get('nearRest', len(t['nearUnlisted']))} | {'; '.join(f'{q[0]}, {q[1]}: {q[2]}' for q in t['nearUnlisted'][:12])} |")
open(f'{D}/tables.md','w').write('\n'.join(out)+'\n')
print(len(out),'lines')
