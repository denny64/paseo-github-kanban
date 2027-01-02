// No imports: the tests run this file directly under Node's type stripping.

export const SORTS = [
  { id: "priority", label: "Priority" },
  { id: "updated", label: "Last updated" },
  { id: "created", label: "Created" },
  { id: "repo", label: "Project" },
] as const;
export type SortId = (typeof SORTS)[number]["id"];
export type Sort = { by: SortId; reverse: boolean };

// Each list holds the picked values; empty means "show all".
export type Filters = { repos: string[]; types: string[]; priorities: string[]; labels: string[] };
export type FilterId = keyof Filters;
export const NO_FILTERS: Filters = { repos: [], types: [], priorities: [], labels: [] };

// The value that stands for "no type" or "no priority" in a filter.
export const NONE = "";

type Filterable = {
  repo: { nameWithOwner: string };
  type: { name: string } | null;
  priority: { name: string; rank: number } | null;
  labels: readonly { name: string }[];
  createdAt: string;
  updatedAt: string;
};

const allows = (picked: readonly string[], value: string) => picked.length === 0 || picked.includes(value);

// Values within one filter widen the result, separate filters narrow it.
export function matches(card: Filterable, filters: Filters): boolean {
  return (
    allows(filters.repos, card.repo.nameWithOwner) &&
    allows(filters.types, card.type?.name ?? NONE) &&
    allows(filters.priorities, card.priority?.name ?? NONE) &&
    (filters.labels.length === 0 || card.labels.some((label) => filters.labels.includes(label.name)))
  );
}

export function compareCards({ by, reverse }: Sort): (a: Filterable, b: Filterable) => number {
  const updated = (a: Filterable, b: Filterable) => b.updatedAt.localeCompare(a.updatedAt);
  const rank = (card: Filterable) => card.priority?.rank ?? Number.MAX_SAFE_INTEGER;
  // Reversing turns the chosen order around, not the tie-breakers behind it.
  const flip = reverse ? -1 : 1;
  const priority = (a: Filterable, b: Filterable, sign = 1) => {
    // No priority stays last either way.
    if (!a.priority !== !b.priority) return a.priority ? -1 : 1;
    return sign * (rank(a) - rank(b)) || updated(a, b);
  };
  if (by === "priority") return (a, b) => priority(a, b, flip);
  if (by === "created") return (a, b) => flip * b.createdAt.localeCompare(a.createdAt);
  if (by === "repo") return (a, b) => flip * a.repo.nameWithOwner.localeCompare(b.repo.nameWithOwner) || priority(a, b);
  return (a, b) => flip * updated(a, b);
}
