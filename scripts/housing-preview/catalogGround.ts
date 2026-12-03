/** Catalog-only display geometry in feet. Nothing here implies site access or a fit. */
type Face = 'front' | 'back' | 'left' | 'right';
type Door = { face: Face; kind: string; point: readonly [number, number]; width: number };
type Rect = [x: number, y: number, width: number, depth: number];

export function catalogGround([x, y, w, d]: readonly [number, number, number, number], doors: readonly Door[], use?: { cottagePad?: boolean; motorCourt?: Rect }) {
  const east = x + w, north = y + d;
  const roadRun = 250;
  const road = (axis: 'front' | 'back' | 'left' | 'right'): Rect => {
    if (axis === 'front') return [x - roadRun, y - 40, w + 2 * roadRun, 22];
    if (axis === 'back') return [x - roadRun, north + 14, w + 2 * roadRun, 16];
    if (axis === 'left') return [x - 30, y - 18, 16, d + 48];
    return use?.motorCourt ? [use.motorCourt[0] + use.motorCourt[2], y - 40, 16, d + 70] : [east + 14, y - 18, 16, d + 48];
  };
  const streetFaces = new Set<Face>(['front']);
  const paths: { kind: 'driveway' | 'walk'; rect: Rect }[] = [
    { kind: 'walk', rect: [x - roadRun, y - 18, w + 2 * roadRun, 4] },
  ];
  for (const door of doors) {
    const [a, b] = door.point;
    const drive = door.kind === 'garage';
    const width = drive ? Math.max(9, door.width + 1.5) : Math.max(4, door.width + 0.6);
    // Only a vehicle door implies a display lane. Yard doors get small landings, not
    // invented streets. Real fixture placements take their own geometry instead.
    if (drive) streetFaces.add(door.face);
    let rect: Rect;
    if (door.face === 'front') {
      const edge = door.kind === 'garden' ? b - 5 : y - (drive ? 18 : 14);
      rect = [a - width / 2, edge, width, b - edge];
    } else if (door.face === 'back') {
      const edge = drive ? north + 14 : b + 5;
      rect = [a - width / 2, b, width, edge - b];
    } else {
      const edge = drive ? door.face === 'left' ? x - 14 : use?.motorCourt?.[0] ?? east + 14 : a + (door.face === 'left' ? -5 : 5);
      rect = [Math.min(a, edge), b - width / 2, Math.abs(a - edge), width];
    }
    if (rect[2] > 0 && rect[3] > 0) paths.push({ kind: drive ? 'driveway' : 'walk', rect });
  }
  if (use?.cottagePad) {
    const a = east - 5.25;
    paths.push({ kind: 'driveway', rect: [a - 4.5, y - 18, 9, 18] });
  }
  if (use?.motorCourt) {
    paths.push({ kind: 'driveway', rect: use.motorCourt });
  }
  return { streets: [...streetFaces].map(face => ({ face, rect: road(face) })), paths };
}

/** The fixture already draws threshold-to-road paths. Do not add a second, inferred apron
 * across the opposite shoulder. The actual parcel path never calls this helper. */
export function catalogSurfaces<T extends { id?: string }>(polygons: T[]): T[] {
  return polygons.filter(p => !p.id?.startsWith('illustration:street-connection'));
}

/** Cosmetic front curb and control joints, never across a vehicle or walk crossing. */
export function catalogFrontFinish(display: ReturnType<typeof catalogGround>) {
  const front = display.streets.find(road => road.face === 'front')!;
  const walk = display.paths[0]!.rect;
  const [x, y, width, depth] = walk;
  const right = x + width;
  const drives = display.paths.slice(1).filter(p => p.kind === 'driveway').map(p => p.rect);
  const keepOut = (line: number, radius: number): Array<[number, number]> =>
    drives.filter(([, py, , ph]) => py <= line + radius && py + ph >= line - radius)
      .map(([px, , pw]): [number, number] => [Math.max(x, px - 0.25), Math.min(right, px + pw + 0.25)])
      .filter(([a, b]) => b > a).sort(([a], [b]) => a - b);
  const edge = front.rect[1] + front.rect[3];
  const breaks = keepOut(edge, 0.15);
  const curb: Rect[] = [];
  let last = x;
  for (const [a, b] of [...breaks, [right, right]] as Array<[number, number]>) {
    if (a - last > 0.25) curb.push([last, edge - 0.45, a - last, 0.45]);
    last = Math.max(last, b);
  }
  const joints: Rect[] = [];
  const crossings = display.paths.slice(1).map(p => p.rect)
    .filter(([, py, , ph]) => py + ph > y - 0.2 && py < y + depth + 0.2);
  for (let px = x + 5; px < right; px += 5) {
    if (!crossings.some(([a, , w]) => px >= a - 0.16 && px <= a + w + 0.16))
      joints.push([px, y, 0.022, depth]);
  }
  return { curb, joints };
}
