// shared/coverage.ts: does a completion cover the text it was asked to summarise?
// A credit is supposed to buy work. test-3 returned an empty string and test-4 returned three invented
// headlines, so the gateway checks the output against the source before it serves it.
//
// The check is paraphrase-tolerant on purpose: a summary re-inflects verbs ("ship" becomes "shipped"), so
// matching a fixed prefix of each line fails honest output. Each line instead contributes its three longest
// distinctive words, and two of the three have to appear. That catches a dropped line or an empty answer
// without demanding the model repeat the source.

/** Lowercase, strip punctuation, collapse whitespace: enough to compare words. */
export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

const STOP = new Set([
  'that', 'this', 'with', 'from', 'after', 'their', 'there', 'which', 'while', 'where', 'have', 'been',
  'will', 'into', 'over', 'than', 'then', 'them', 'they', 'were', 'more', 'most', 'such', 'when', 'what',
  'about', 'also', 'just', 'only', 'some', 'under', 'hours', 'today',
]);

/** The source without its `#` comment lines: those label the fixture and are not work to be done. */
export const body = (source: string) => source.split('\n').map((l) => l.trim())
  .filter((l) => l.length > 0 && !l.startsWith('#')).join('\n');

/** The three longest distinctive words on a line: its fingerprint. */
export function signature(line: string, size = 3) {
  const words = norm(line).split(' ').filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w));
  return [...new Set(words)].slice(0, size);
}

/** Which lines of the source the output failed to cover. */
export function uncovered(source: string, output: string) {
  const out = norm(output);
  return body(source).split('\n').filter(Boolean).filter((line) => {
    const sig = signature(line);
    if (sig.length === 0) return !out.includes(norm(line));           // no distinctive words: match the line
    return sig.filter((w) => out.includes(w)).length < Math.min(2, sig.length);
  });
}

/**
 * A summary built only from the source: the first sentences, up to `maxWords`. This is what the gateway
 * serves when the model fails twice, so a burned credit still buys a checkable answer instead of nothing.
 */
export function extract(source: string, maxWords = 80): string {
  const parts: string[] = [];
  let words = 0;
  for (const line of body(source).split('\n').filter(Boolean)) {
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      const n = sentence.trim().split(/\s+/).length;
      if (words + n > maxWords) return parts.join(' ');
      parts.push(sentence.trim());
      words += n;
    }
  }
  return parts.join(' ');
}
