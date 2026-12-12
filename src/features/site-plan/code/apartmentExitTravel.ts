/**
 * Exit-access travel and dead-end limits for common-corridor R-2 apartments.
 *
 * Source: IBC 2024 Table 1017.2 (Exit Access Travel Distance) and Table 1020.4
 * (Dead Ends), for Group R. Metro Nashville adopts the 2024 IBC
 * (`nashvilleApartmentCode` in apartmentCore.ts).
 *
 * Not the 125 ft figures in apartmentCore.ts: those are the single-exit
 * eligibility path limits under IBC 1006.3.3 / Metro BL2025-898 (≤4 dwellings a
 * floor, ≤3 or ≤6 stories). Multi-exit apartment floors use Table 1017.2.
 *
 * IBC 903.2.8 requires sprinklers in R-2 with three or more dwellings, so a
 * typical multifamily plan is the sprinklered column (250 ft travel / 50 ft
 * dead end). Pass sprinklered:false only when the plan is known unsprinklered.
 */

export type ExitAccessSprinkler = 'none' | '13' | '13R';

export interface ExitAccessTravelLimits {
  /** IBC Table 1017.2 Group R, feet. */
  exitTravelFt: number;
  /** IBC Table 1020.4, feet. */
  deadEndFt: number;
  /** Separation fraction for the ordinary two-exit case (IBC 1007.1.1). */
  separationFraction: number;
  sprinkler: ExitAccessSprinkler;
  citation: string;
}

/** Governing exit-access limits for the building type and sprinkler status. */
export function exitAccessTravelLimits(sprinkler: ExitAccessSprinkler = '13'): ExitAccessTravelLimits {
  const sprinklered = sprinkler === '13' || sprinkler === '13R';
  return {
    exitTravelFt: sprinklered ? 250 : 200,
    deadEndFt: sprinklered ? 50 : 20,
    // Sprinklered buildings may use one-third of the diagonal (1007.1.1).
    separationFraction: sprinklered ? 1 / 3 : 1 / 2,
    sprinkler,
    citation: sprinklered
      ? 'IBC 2024 Table 1017.2 (Group R, sprinklered) · Table 1020.4 (sprinklered)'
      : 'IBC 2024 Table 1017.2 (Group R, unsprinklered) · Table 1020.4 (unsprinklered)',
  };
}

/** R-2 with three or more dwellings is sprinklered (IBC 903.2.8). */
export function sprinklerForApartmentHomes(homes: number): ExitAccessSprinkler {
  return homes >= 3 ? '13' : 'none';
}

export type CorridorPt = readonly [number, number];

export interface CorridorTravelInput {
  corridors: readonly (readonly [CorridorPt, CorridorPt])[];
  /** Points that stand in for unit doors on the hall (door, or door projection). */
  unitDoors: readonly CorridorPt[];
  /** Stair approach points on the hall (reservation face midpoints or projections). */
  stairApproaches: readonly CorridorPt[];
  limits: ExitAccessTravelLimits;
  /** Join corridor ends within this distance (feet). */
  joinFt?: number;
}

export interface CorridorTravelMeasure {
  worstTravelFt: number | null;
  deadEndsFt: number[];
  worstDeadEndFt: number | null;
  withinTravel: boolean | null;
  withinDeadEnd: boolean | null;
  connectedDoors: number;
  stairCount: number;
  limits: ExitAccessTravelLimits;
  /** Suggested stair count so an open corridor of this network's longest path stays within the travel limit. */
  stairsSuggested: number;
}

const dist = (a: CorridorPt, b: CorridorPt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

type Node = { id: number; at: CorridorPt };
type Edge = { a: number; b: number; length: number };

/** Build an undirected corridor graph from centreline segments. */
function corridorGraph(corridors: readonly (readonly [CorridorPt, CorridorPt])[], joinFt: number) {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const near = (p: CorridorPt) => {
    for (const n of nodes) if (dist(n.at, p) <= joinFt) return n.id;
    const id = nodes.length;
    nodes.push({ id, at: p });
    return id;
  };
  for (const [a, b] of corridors) {
    const length = dist(a, b);
    if (!(length > 0.05)) continue;
    edges.push({ a: near(a), b: near(b), length });
  }
  // Connect nearby free ends (corner junctions between bars).
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = dist(nodes[i]!.at, nodes[j]!.at);
      if (d > 0.05 && d <= joinFt && !edges.some(e => (e.a === i && e.b === j) || (e.a === j && e.b === i))) {
        edges.push({ a: i, b: j, length: d });
      }
    }
  }
  // T-junctions: a corridor end that lands mid-span on another corridor (U spine
  // into its arms) must join the network, or travel never sees stairs on the arms.
  // Only original endpoints are sources; newly split edge pieces stay scannable so
  // a second arm can still join the same spine.
  const endpointCount = nodes.length;
  for (let ni = 0; ni < endpointCount; ni++) {
    const p = nodes[ni]!.at;
    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei]!;
      if (e.a === ni || e.b === ni || e.length < 1e-6) continue;
      const a = nodes[e.a]!.at, b = nodes[e.b]!.at;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-9) continue;
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
      if (t <= 1e-4 || t >= 1 - 1e-4) continue;
      const at: CorridorPt = [a[0] + dx * t, a[1] + dy * t];
      if (dist(p, at) > joinFt) continue;
      const id = nodes.length;
      nodes.push({ id, at });
      edges.push({ a: e.a, b: id, length: e.length * t });
      edges.push({ a: id, b: e.b, length: e.length * (1 - t) });
      e.length = 0;
      e.a = id;
      e.b = id;
      edges.push({ a: ni, b: id, length: Math.max(dist(p, at), 1e-3) });
    }
  }
  return { nodes, edges };
}

function projectToEdges(p: CorridorPt, nodes: Node[], edges: Edge[]) {
  let best: { edge: number; t: number; at: CorridorPt; dist: number } | null = null;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    const a = nodes[e.a]!.at, b = nodes[e.b]!.at;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    const at: CorridorPt = [a[0] + dx * t, a[1] + dy * t];
    const d = dist(p, at);
    if (!best || d < best.dist) best = { edge: i, t, at, dist: d };
  }
  return best;
}

/** Shortest-path distances from one graph node along corridor edges. */
function dijkstra(nodes: Node[], edges: Edge[], start: number) {
  const adj = nodes.map(() => [] as { to: number; w: number }[]);
  for (const e of edges) {
    adj[e.a]!.push({ to: e.b, w: e.length });
    adj[e.b]!.push({ to: e.a, w: e.length });
  }
  const distN = nodes.map(() => Infinity);
  distN[start] = 0;
  const todo = new Set([start]);
  while (todo.size) {
    let u: number | undefined;
    for (const c of todo) if (u == null || distN[c]! < distN[u]!) u = c;
    if (u == null) break;
    todo.delete(u);
    for (const { to, w } of adj[u]!) {
      const next = distN[u]! + w;
      if (next + 1e-9 < distN[to]!) {
        distN[to] = next;
        todo.add(to);
      }
    }
  }
  return distN;
}

/**
 * Measure exit-access travel along the corridor network from each unit door
 * to the nearest stair approach, and dead-end length beyond the outermost stairs.
 */
export function measureCorridorExitTravel(input: CorridorTravelInput): CorridorTravelMeasure | null {
  const joinFt = input.joinFt ?? 4;
  const { nodes, edges } = corridorGraph(input.corridors, joinFt);
  if (!nodes.length || !edges.length) return null;

  // Insert projected stations as temporary nodes on their edges.
  const stationNodes: { kind: 'door' | 'stair'; node: number; off: number }[] = [];
  const addStation = (p: CorridorPt, kind: 'door' | 'stair', maxOff: number) => {
    const hit = projectToEdges(p, nodes, edges);
    if (!hit || hit.dist > maxOff) return;
    const e = edges[hit.edge]!;
    if (hit.t <= 1e-4) {
      stationNodes.push({ kind, node: e.a, off: hit.dist });
      return;
    }
    if (hit.t >= 1 - 1e-4) {
      stationNodes.push({ kind, node: e.b, off: hit.dist });
      return;
    }
    const id = nodes.length;
    nodes.push({ id, at: hit.at });
    edges.push({ a: e.a, b: id, length: e.length * hit.t });
    edges.push({ a: id, b: e.b, length: e.length * (1 - hit.t) });
    // Retire the split edge by zeroing it (keep indices stable for later projections).
    e.length = 0;
    e.a = id;
    e.b = id;
    stationNodes.push({ kind, node: id, off: hit.dist });
  };

  for (const d of input.unitDoors) addStation(d, 'door', Math.max(input.corridors[0] ? 20 : 20, 12));
  for (const s of input.stairApproaches) addStation(s, 'stair', 20);

  const liveEdges = edges.filter(e => e.length > 1e-6 && e.a !== e.b);
  const stairs = stationNodes.filter(s => s.kind === 'stair');
  const doors = stationNodes.filter(s => s.kind === 'door');

  let worstTravelFt: number | null = null;
  let connectedDoors = 0;
  if (stairs.length) {
    const fromStairs = stairs.map(s => dijkstra(nodes, liveEdges, s.node));
    for (const d of doors) {
      // Travel along the hall network only. The projection is the door/stair
      // station on the corridor; perpendicular bank depth is not exit-access length.
      const travel = Math.min(...fromStairs.map(distN => distN[d.node]!));
      if (!Number.isFinite(travel)) continue;
      connectedDoors++;
      worstTravelFt = worstTravelFt == null ? travel : Math.max(worstTravelFt, travel);
    }
  }

  // Dead ends: from each degree-1 node, distance along the unique path to the nearest stair.
  const degree = nodes.map(() => 0);
  for (const e of liveEdges) {
    degree[e.a]!++;
    degree[e.b]!++;
  }
  const deadEndsFt: number[] = [];
  if (stairs.length) {
    const fromStairs = stairs.map(s => dijkstra(nodes, liveEdges, s.node));
    for (let i = 0; i < nodes.length; i++) {
      if (degree[i] !== 1) continue;
      const d = Math.min(...fromStairs.map(distN => distN[i]!));
      if (Number.isFinite(d)) deadEndsFt.push(d);
    }
  }
  const worstDeadEndFt = deadEndsFt.length ? Math.max(...deadEndsFt) : null;

  // Longest path length on the corridor graph (tree / sparse): diameters via multi-source.
  let longestPath = 0;
  if (nodes.length) {
    const first = dijkstra(nodes, liveEdges, 0);
    let far = 0;
    for (let i = 1; i < first.length; i++) if (first[i]! > first[far]!) far = i;
    const second = dijkstra(nodes, liveEdges, far);
    longestPath = Math.max(0, ...second.filter(Number.isFinite));
  }

  const R = input.limits.exitTravelFt;
  // Open path with stairs at coverage intervals of 2R (ends included): n >= 1 + ceil(D/(2R)) when D>0.
  const stairsSuggested = !Number.isFinite(longestPath) || longestPath <= 0
    ? Math.max(1, stairs.length || 1)
    : Math.max(2, 1 + Math.ceil(longestPath / (2 * R) - 1e-9));

  const withinTravel = worstTravelFt == null ? null : worstTravelFt <= input.limits.exitTravelFt + 1e-6;
  const withinDeadEnd = worstDeadEndFt == null ? null : worstDeadEndFt <= input.limits.deadEndFt + 1e-6;

  return {
    worstTravelFt,
    deadEndsFt,
    worstDeadEndFt,
    withinTravel,
    withinDeadEnd,
    connectedDoors,
    stairCount: stairs.length,
    limits: input.limits,
    stairsSuggested,
  };
}
