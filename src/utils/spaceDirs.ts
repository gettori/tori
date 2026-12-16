// The sidebar owns the config; rule lookups only need each space's folder. A
// plain value, not a signal: lookups run when an action asks, and a signal
// written from the sidebar's config load reordered its other effects.
let dirs: Record<string, string> = {};

export function setSpaceDirs(spaces: readonly { name: string; path: string }[]): void {
  dirs = Object.fromEntries(spaces.map((s) => [s.name, s.path]));
}

export function spaceDir(name: string): string | null {
  return dirs[name] ?? null;
}

export function spaceNamed(path: string): string | null {
  return Object.entries(dirs).find(([, dir]) => dir === path)?.[0] ?? null;
}
