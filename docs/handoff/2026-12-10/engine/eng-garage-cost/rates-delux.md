# Garage and basement rates from DELUX WeHo (LIVE-4, NUM-4)

Owner, 2026-12-11: "Yes ... We went below grade for Delux, so you can get some pricing for earthwork and concrete
package, etc. there."

Loaded on live 2026-12-11 in `training.ai_config` key `mf_garage_cost` (release `proforma_garage_delux_2026-12-11`):

| Key | Value | Meaning |
|---|---|---|
| `above_grade_psf` | 95.63 | $ per sq ft of garage floor, any garage level |
| `below_grade_psf` | 106.50 | $ per sq ft of garage floor, a level below grade (adds rock anchors) |
| `building_rate_garage_psf_gsf` | 45.11 | $ per GSF of the podium rate that is DELUX's own garage, taken out when every level is priced |
| `basement_dig_cy` | 236.12 | $ per CY of basement excavation with rock, haul-off and shoring, at a 10 ft level height |
| `levels_in_building_rate` | 0 | no garage level is assumed to sit inside the podium rate any more |
| `enabled` | true | |

Price basis: the DELUX GC contract, 2024-06-17 (`cost.source` DELUX-PAYAPP23, `price_basis_date`). **Not escalated.** The
owner's note on that source: "contracted 2024-06-17 at the peak of construction prices. Treat as a high-side comp."

## Sources

1. `cost.line`, project DELUX, source DELUX-PAYAPP23 (CCS application for payment 23, period to 2026-05-26, revised
   schedule of values, 99.53% complete). Contract $29,558,537 + change orders $2,551,284.44 = $32,109,821.44 =
   $277.28 x 115,803 GSF (MF-01, the podium `hard_cost_psf`).
2. Architect's area table: The Bradley Projects, `240705_4th Ave TAKE - OFFS.pdf`, sheet RE 00 "Calculations", dated
   07/05/24 (SharePoint: BPH Deals / Closed Deals / DELUX WeHo).
3. GMP contract attachments: `A102-2017 - 1300 4th AVE S - ATTACHMENTS_240617_Rev Attachment D.pdf` (Attachment A drawing
   index, Attachment B contractor clarifications, Attachment C GMP control estimate), 2024-06-17.
4. Geotechnical report: Terracon 18225215, `1300 4th Ave S Multifamily Terracon Geo Report 18225215 Final.pdf`,
   2023-02-21.

## DELUX's garage

| Fact | Value | Source |
|---|---|---|
| Garage levels | 2: PG1 and PG2 | (2) RE 00; (3) A1.05 "Parking garage level 1 plan", A1.06-07 "Parking garage level 2" |
| Level below grade | 1: PG1 | (4) "one-story below grade parking garage", "up to 15 feet of cut to develop final grade for the lowest levels"; (3) S0.11B "Garage level PG1 foundation plan", S0.12BC "Garage level PG2 concrete framing plan" (PG2 is a framed deck, PG1 the slab on rock) |
| Area not counted in GSF | PG1 24,455 sq ft, PG2 34,793 sq ft, total 59,248 sq ft | (2) "GSF per level, not counted" |
| Of which parking | 51,841 sq ft (garage 49,143, horizontal circulation 1,308, vertical circulation 1,390) | (2) "GSF per space, parking"; the other 7,407 sq ft not counted are 4,285 residential, 1,078 amenity, 504 mechanical, 1,540 storage |
| Does the 115,803 GSF include the garage? | **No** | (2) the garage is "not counted"; 115,803 is the counted total (grand total with garage 175,051) |
| Garage stalls | 117 (PG1 57, PG2 60), plus 9 surface | (2) "Parking per level" |
| Parking area per garage stall | 443 sq ft (51,841 / 117) | arithmetic |
| Soil and rock | fill to 8.5 ft, clay to 10.5-30.5 ft, limestone at refusal; no groundwater observed | (4) |

## The garage package (lines that are the garage)

GC markup on DELUX: fee $1,250,000 + contingency $124,498.27 + permits $55,000 = $1,429,498 on $30,680,323.44 of trade
lines and change orders, factor **1.046593**.

| Line | Amount | In the package because |
|---|---|---|
| DELUX-PAYAPP23-0033 Concrete subcontract | $3,882,000 | the concrete of the podium: PG1 slab and walls, PG2 post-tensioned deck, the area B decks above (3: S0.12BC/BP, S1.11BC/BP, S1.21BC/BP). See the caveat below |
| -0037 Masonry, parking garage area B | $710,970 | garage CMU (3: "shear wall infills along Column C in the Parking Garage to be CMU") |
| -0041 Structural steel embeds, parking garage | $75,000 | named garage |
| -0078 Fire sprinkler insulation, garage | $35,000 | named garage |
| -0057 Overhead door | $21,400 | the garage door (3: Div. 12 "Overhead garage doors") |
| -0105 CO 18 Garage height bar | $6,132 | named garage |
| -0117 CO 30 Parking rough-ins | $4,176 | named parking |
| -0124 CO 37 Louver PG2 | $2,187 | named PG2 |
| **Any garage level** | **$4,736,865** | x 1.046593 / 51,841 sq ft = **$95.63 per sq ft** |
| -0031 Rock anchors | $254,000 | (3) "Rock anchors are required for Area B Parking Garage shear foundations": the level cut into rock |
| **Below grade adds** | **$254,000** | x 1.046593 / 24,455 sq ft (PG1) = $10.87; **$106.50 per sq ft** below grade |

Left in the building rate (not garage, or not separable): deck coating $272,560 (3: "Traffic coatings are not included
for the parking garage", so it is the pool deck and balconies); micropiles and pile caps $318,000 and grade beams
$150,000 (3: "Soil conditions for Area A", the wood building, not the garage); CO 3 area A grade beams, CO 5 and CO 6
micropiles, CO 2 stepped foundations, CO 4 A line CMU (area A or not located); caulking and waterproofing $252,155 (the
below-grade wall waterproofing is inside it, not split); garage MEP (plumbing "subcontractor + fixtures + garage
piping", garage HVAC, lighting and sprinklers sit inside whole-building subcontracts); CO 13 EV chargers $83,858 (an
equipment choice, not structure); CO 17 PG2 / side A flooring $33,853 (PG2 holds homes).

**Caveat on the concrete subcontract.** It is the whole concrete package, so it also carries the area A foundations and
the area B decks at Level 1 and Level 2 that carry homes. Charging all of it to the 51,841 sq ft of parking puts the
per-sq-ft garage rate on the high side. The rule that keeps the total honest: the same package is taken out of the
podium rate ($45.11 per GSF), so a plan shaped like DELUX costs what DELUX cost, and a plan with more garage per GSF
costs more, with less costs less. The garage-labelled trades alone would be $17.26 per sq ft; that is the floor, and
it would leave the garage's structure inside the building rate.

## Taking DELUX's garage out of the podium rate

The podium rate $277.28 per GSF contains DELUX's garage. Pricing every level by its area and leaving the rate whole
would count a garage twice. So when every garage level of a podium plan is priced, the engine adds one negative line:
(4,736,865 + 254,000) x 1.046593 / 115,803 GSF = **$45.11 per GSF**. Check on DELUX itself: 115,803 x 45.11 =
$5,223,406 = 27,386 sq ft above grade x 95.63 + 24,455 below grade x 106.50 (to the dollar before rounding the rates).

## Basement excavation: $236.12 per CY, haul and shoring included

| Line | Amount | Note |
|---|---|---|
| DELUX-PAYAPP23-0022 Site grading | $1,796,960 | the GMP's Div. 02 "Excavation of rock/soils for parking garage (to include hauloff)" is the only sitework line of this size, and (3) lists "Erosion control and site grading" separately (the pay app carries that as -0021 Site demo and erosion control $175,370). Identified by amount and scope; the GMP's printed figures are not in row order, so this is a reading, not a label |
| DELUX-PAYAPP23-0026 Foundation wall shoring | $246,500 | (3) "Soil and rock shoring will be required in Area B Parking Garage during the mass excavation"; $126,250 in the GMP, $246,500 at the final draw |
| Total x 1.046593 | $2,138,679 | |
| Volume, on the pro forma's own convention | 24,455 sq ft x 10 ft / 27 = 9,057 CY | the pro forma applies the rate at the garage level height the app sends (10 ft, `garage_level_height_ft`); on the same convention the rate reproduces DELUX's **$87.45 per sq ft of below-grade level** |
| **Rate** | **$236.12 per CY** | |

DELUX's real cut was up to 15 ft (4). Measured at 13 ft the same dollars are $181.63 per CY, at 15 ft $157.42 per CY;
the per-sq-ft cost is the same either way because the pro forma applies the rate at 10 ft. Rock is in it: the contract
includes "rock excavation for grading, excavation and utilities ... to the depths indicated" (3, clarification 10).
Not in it: dewatering (none observed at DELUX), the below-grade wall waterproofing (inside caulking and waterproofing).

**Surface earthwork and haul are not changed.** DELUX gives no better number for surface cut (its line is a basement
dug into rock, not site grading) and no separate haul price (the haul-off is inside the excavation line). The cost set
keeps `site:excavation_cy` $32.25 per CY (TDOT statewide proxy) and `site:haul_off_load` $500 per 12 CY (owner
placeholder) for surface cut and export. The basement line has no separate export line when `basement_dig_cy` is
loaded, since its rate includes the haul-off.

DELUX's own unit rates for extra work (3, clarification 10), recorded for reference, not loaded: $85 per CY undercut,
excavation, loading and hauling of unsuitable soils; $90 per ton imported granular fill or shot rock in place; $850 per
hour hoe ram with operator (8 hour minimum); $350 per CY lean concrete.

## What it does on live (measured 2026-12-11 through PostgREST as anon)

| Plan | Homes | Total uses before | after | Garage lines after |
|---|---|---|---|---|
| 1023 21st Ave N (553602), the app's plan (P1 157 + B1 196 stalls, 74,797 sq ft each) | 349 / 349 | $130,891,186 | $140,770,989 | P1 $7,152,837; B1 $7,965,881; garage out of the rate -$13,805,149; basement 27,703 CY $6,541,136 |
| 553602, the tie-out fixture's exact request | 349 / 349 | $130,419,592 | $140,299,393 | same lines |
| 553602, the engine's stored plan (priced all in) | 349 / 349 | $139,430,890 | $138,798,849 | P1 55,870 sq ft $5,342,848; B1 74,740 sq ft $7,959,810; -$13,805,149; no basement line (all-in rate) |
| 2700 Charlotte Ave (558613), stored plan, cold | 515 / 515 | $197,390,731 | $189,703,929 | P1 59,940 sq ft $5,732,062; B1 79,920 sq ft $8,511,480; -$20,162,185 |

On the 553602 app plan, hard cost goes from $78,064,087 to $85,918,792 (+$7,854,705): the garage itself is
+$1,313,569 net of what the podium rate already carried, and the basement dig is +$6,541,136. Before this release the
dig was priced nowhere on an app plan.

The stored engine plans (all in, what the plan pickers rank) move by the garage they draw against DELUX's 0.448 sq ft
of parking per GSF: from -$9,534,224 (691065, 0.30 sq ft per GSF) to +$6,089,110 (469303, 0.74) of hard cost across
the 14 podium plans and 1 wrap plan. The pickers choose among plans within 2% of the most homes before cost
(`mf_ai_default.units_within` 0.98), so a garage price can reorder only plans that are already near the maximum.

## Open

- The concrete caveat above. A split of the concrete subcontract by level (from the contractor's breakdown) would tighten
  both rates; it is not in the files read.
- Wrap plans (487945): the garage area the engine sends is levels x plate, 197,682 sq ft for 278 stalls (711 sq ft per
  stall); at $95.63 that is $18.9M before the credit. A free-standing deck may also cost less per sq ft than a podium.
- Editing GSF on the Financials tab scales the garage with it (the app's model carries the garage in its $ per GSF).
- Dewatering and below-grade wall waterproofing are not priced.
- Not escalated from 2024-06-17. The owner calls this contract high side; an index was not applied.
