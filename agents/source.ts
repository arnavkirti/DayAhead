// agents/source.ts: optional demo source text for a workload.
// A completion is only checkable against something, so the gateway needs the text it summarised.
import { existsSync, readFileSync } from 'node:fs';

export function sourceFor(kind: string): string | undefined {
  const path = `agents/sources/${kind}.md`;
  return existsSync(path) ? readFileSync(path, 'utf8').trim() : undefined;
}
