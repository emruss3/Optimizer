/** Do not consume a preview request until its own authored house is in the live model. */
export function pendingHomeFocus(input: {
  id?: string | null | undefined;
  token?: number | undefined;
  framedToken: number;
  authored: readonly string[];
  subjects: ReadonlyArray<{ id?: string | undefined }>;
}): { id: string; token: number } | null {
  const { id, token, framedToken, authored, subjects } = input;
  if (!id || !token || token === framedToken || !authored.includes(id) || !subjects.some(subject => subject.id === id)) return null;
  return { id, token };
}
