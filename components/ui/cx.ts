type ClassName<S> = string | ((state: S) => string | undefined) | undefined;

/** Puts the house classes in front of a part's `className`, which may be a function of its state. */
export function cx<S>(base: string, className: ClassName<S>): string | ((state: S) => string) {
  if (typeof className === "function") return (state: S) => `${base} ${className(state) ?? ""}`;
  return className ? `${base} ${className}` : base;
}
