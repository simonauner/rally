/**
 * Which of a model's parts a car wears, by the career parts fitted to it (Upgrade ids, CarParams.fitted). A part
 * named '<part>+<id>' (or '<part>+<id>+<id>') is for a car with those career parts, where it takes the place of the
 * plain '<part>'; where several fit, the one that names most career parts does (the first of them in the model).
 */
export function worn(names: readonly string[], fitted: readonly string[]): Set<string> {
  const best = new Map<string, string>();
  const count = (name: string) => name.split('+').length;
  for (const name of names) {
    const [part = '', ...ids] = name.split('+');
    if (!ids.every((id) => fitted.includes(id))) continue;
    const now = best.get(part);
    if (now === undefined || count(name) > count(now)) best.set(part, name);
  }
  return new Set(best.values());
}
