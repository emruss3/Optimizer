/** A lot-fit note can predate the home shown on the plan. Do not present its estimate as a survey or use it for pricing. */
const estimate = /\b(?:a\s+)?([\d,]+(?:\.\d+)?)\s*[- ]\s*ft\s+driveway\b/i;

export function driveLengthNote(length: number | null | undefined, notes: string[] = []): string | null {
  if (length === undefined) return null;
  const stated = notes.map(n => estimate.exec(n)?.[1]).find(Boolean);
  const conflict = stated && (length === null || Math.abs(Number(stated.replace(/,/g, '')) - length) > 1);
  const basis = length === null
    ? 'Driveway length unknown. No continuous driveway could be traced from the house to the street. Water, sewer and electric service lengths and costs are unverified.'
    : `The drawn driveway measures ${length} ft. Water, sewer and electric services follow that route.`;
  return conflict ? `${basis} The original ${stated} ft estimate was not used for pricing.` : basis;
}

export function driveNotes(notes: string[], length: number | null | undefined): string[] {
  const message = driveLengthNote(length, notes);
  if (!message) return notes;
  return [message, ...notes.map(n => n.replace(estimate, 'a proposed driveway'))];
}
