// A checklist's selection across refreshes (client-safe): the list of students can change under
// the user (the page polls), and their ticks stay on whoever is still listed.

/** The ticked ids of `checked` that are still among `students`. */
export function keptSelection(checked: ReadonlySet<number>, students: readonly { id: number }[]): Set<number> {
  const listed = new Set(students.map((s) => s.id));
  return new Set([...checked].filter((id) => listed.has(id)));
}
