# Rent comps: the Antioch comp set from the 300 Hickory memorandum (2026-11-30)

Owner: "I would focus on comp set rent, not the data we have as a comp." The rents loaded are the comp sets that brokers and underwriting compare our deals against. The subject properties' own rent rolls are not loaded.

## Loaded (live, `cost.rent_comp` and `cost.rent_comp_unit`)

15 apartment properties in Antioch, market `nashville`, submarket `Antioch`. Source: the 300 Hickory offering memorandum (The Kirkland Company), Rent Comparables pp. 19–29.

| Property | Built | Units | Occupancy | Avg SF | Avg asking rent |
|---|---|---|---|---|---|
| Abbington Heights | 1985 | 274 | 92.0% | 868 | $1,239 |
| Avana Overlook | 1998 | 452 | 92.3% | 1,000 | $1,585 |
| Avana Collins Creek | 1988 | 510 | 90.2% | 1,000 | $1,369 |
| Summit at Cane Ridge | 1985 | 382 | 99.2% | 896 | $1,161 |
| Chimney Top | 1984 | 362 | 83.1% | 801 | $1,235 |
| The Magnolia | 1985 | 548 | 96.2% | 927 | $1,314 |
| Lyric on Bell | 1985 | 336 | 76.9% | 1,071 | $1,187 |
| The Saxony | 1995 | 156 | 93.0% | 982 | $1,274 |
| Timbers at Mill Creek | 1986 | 252 | 88.5% | 833 | $1,312 |
| The Landry | 1989 | 460 | 93.3% | 740 | $1,191 |
| Pinnacle Heights | 1997 | 238 | 98.7% | 940 | $1,257 |
| The Stockwell | 1986 | 406 | 95.8% | 838 | $1,407 |
| Cortland Hickory Hollow | 1996 | 360 | 98.0% | 1,025 | $1,563 |
| Novo Hickory Highlands | 2024 | 186 | 92.5% | 940 | $1,483 |
| The Ravelle at Ridgeview | 2023 | 324 | 97.2% | 941 | $1,751 |

How it was stored:

- **Rents and sizes.** These are the memorandum's asking rents and sizes by floor plan, by bedroom count (studio, 1, 2 and 3 bedrooms).
- **Units by type are implied, and said so in each comp's note.** The memorandum gives each property's total units and unit-weighted average size and rent, but not the count by floor plan. The weights used are the ones closest to equal across floor plans that reproduce both reported averages exactly. All 15 match to the dollar and the square foot.
- **Location.** Each comp is located from its parcel: the same street number, street name and ZIP in the parcel layer.
  - 13 match exactly.
  - Chimney Top is located by the Census geocoder.
  - Timbers at Mill Creek (325 Blue Lake Cir) has no parcel at that number and the geocoder found none. It sits on the nearest parcel on the same street, 300 Blue Lake Cir, and `geocode_source` says so.
- **Dates.** As-of is 2026-10-13, the date the memorandum was filed; it does not state its survey date. Status is lease-up for the 2023–2024 properties and stabilized for the rest.

## Not loaded, and why

- **300 Hickory itself and Callington & Carlyle's own rent rolls.** These are subject properties, so they are not comps (owner). Callington is also in receivership at 57% occupancy. No resident data was read into the database.
- **CEV Murray.** This is student housing leased by the bed (Murray, KY). `cost.rent_comp` has no product column, so by-the-bed rents would mix into apartment rents.
- **Nest at Ellington.** The folder holds only two 15 MB pro forma workbooks, too large for the SharePoint reader in one call.
- **The Callington & Carlyle memorandum (JLL) and proforma.** Their comp sets are Birmingham. They are next, with the market set to Birmingham so they price only Birmingham parcels.

## Effect

- **Antioch parcels.** These now price on these 15 comps. For example, near 1445 Eagle View Blvd the average is $1,357 a month for 918 SF, where the urban-core set averages about $2,300.
- **Urban parcels.** Meharry is unchanged: its 8 local comps within 1.8 miles.
- **Suburban parcels with no comps within 3 miles.** They fall back to the whole Nashville set, which now includes Antioch's rents, so their rents come down too.
