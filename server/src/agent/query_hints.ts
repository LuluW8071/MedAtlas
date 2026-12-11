/** Router hints: fuzzy-match the user's words against document topic titles and the section headings the corpus really uses (definition, causes and symptoms, treatment, ...). Pure and offline. */

const STOPWORDS = new Set(['of', 'and', 'the', 'in', 'a', 'an', 'to', 'for', 'with', 'on']);

// Stems of words that ask for a standard section, taken from the most common corpus subheadings.
const SECTIONS: Record<string, string[]> = {
  definition: ['definit', 'describ', 'overview', 'explain', 'meaning', 'about'],
  causes: ['cause', 'reason', 'origin', 'risk', 'trigger'],
  symptoms: ['symptom', 'symptoms', 'sign', 'feel'],
  diagnosis: ['diagnos', 'diagnosis', 'test', 'detect', 'screen', 'examin', 'scan'],
  treatment: ['treat', 'treatment', 'cure', 'therap', 'remed', 'medicat', 'manag', 'drug', 'surger'],
  prevention: ['prevent', 'prevention', 'avoid', 'protect'],
  prognosis: ['prognos', 'outlook', 'recover', 'surviv', 'expectan'],
  'side effects': ['effect', 'complicat', 'interact', 'precaut', 'danger'],
  dosage: ['dose', 'dosag'],
};
// Phrases are matched on the normalized text, so "what is" counts as a definition request.
const DEFINITION_PHRASES = ['whats', 'what is', 'what are', 'what s', 'tell me about', 'talk about', 'learn about'];

// Question scaffolding that says nothing about the subject; any other leftover word may be a second subject.
const FILLER = new Set(['what', 'whats', 'which', 'who', 'why', 'when', 'where', 'how', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'there', 'tell', 'about', 'please', 'know', 'want', 'like', 'also', 'some', 'many', 'much', 'long', 'with', 'from', 'have', 'been', 'being', 'your', 'this', 'that', 'them', 'they', 'then', 'hello', 'thanks', 'thank']);

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Trailing plural s dropped so "Anemias" the title and "anemia" the question match exactly.
const singular = (word: string) => word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
const tokens = (text: string) => normalize(text).split(' ').filter(word => word && !STOPWORDS.has(word)).map(singular);

/** Damerau-Levenshtein (adjacent swaps cost 1): "sympotms" is one edit from "symptoms". */
export function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 0; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

const allowedEdits = (length: number) => length >= 9 ? 2 : length >= 5 ? 1 : 0;
const fuzzyEqual = (a: string, b: string, maxEdits = 2) => a === b || (a[0] === b[0] && editDistance(a, b) <= Math.min(maxEdits, allowedEdits(Math.min(a.length, b.length))));

export interface TopicHint { title: string; exact: boolean }
export interface QueryHints { topics: TopicHint[]; sure?: string; sections: string[] }

/** Titles whose every word appears in the text (typos tolerated). The longest title wins over its own sub-titles ("Breast Cancer" over "Cancer"). */
export function findTopics(text: string, titles: string[]): TopicHint[] {
  const words = [...new Set(tokens(text))];
  const found = titles.flatMap(title => {
    const parts = tokens(title);
    if (!parts.length) return [];
    const hits = parts.map(part => words.includes(part) ? 'exact' : words.some(word => fuzzyEqual(part, word, 1)) ? 'fuzzy' : '');
    return hits.every(Boolean) ? [{ title, parts, exact: hits.every(hit => hit === 'exact') }] : [];
  });
  const covered = (inner: string[], outer: string[]) => inner.length < outer.length && inner.every(part => outer.includes(part));
  const anyExact = found.some(topic => topic.exact);
  return found
    .filter(a => !found.some(b => covered(a.parts, b.parts)))
    .filter(topic => topic.exact || !anyExact) // a guessed spelling never competes with an exact title
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.parts.length - a.parts.length)
    .slice(0, 3)
    .map(({ title, exact }) => ({ title, exact }));
}

export function findSections(text: string): string[] {
  const normalized = normalize(text);
  const words = normalized.split(' ').filter(Boolean);
  const hits = Object.entries(SECTIONS).filter(([, stems]) => stems.some(stem => words.some(word => word.length >= 3 && fuzzyEqual(word.slice(0, Math.max(stem.length, 3)), stem)))).map(([name]) => name);
  if (DEFINITION_PHRASES.some(phrase => ` ${normalized} `.includes(` ${phrase} `)) && !hits.includes('definition')) hits.unshift('definition');
  return hits;
}

/** Content words that are neither the title, a section word nor question scaffolding. */
function leftover(text: string, title: string): string[] {
  const own = new Set(tokens(title));
  return [...new Set(tokens(text))].filter(word => word.length >= 4 && !own.has(word) && !FILLER.has(word) && !findSections(word).length);
}

/** `sure` is set only when exactly one title matches with every word spelled exactly and nothing else in the message looks like a subject, so it is safe to use as a metadata filter. */
export function analyzeQuery(text: string, titles: string[]): QueryHints {
  const topics = findTopics(text, titles);
  // Comparisons and multi-question messages may name a topic the index lacks, so never filter on them.
  const multi = /\b(vs|versus|compare[d]?|difference|between|than)\b/i.test(text) || (text.match(/\?/g) ?? []).length > 1 || /(^|\s)2[.)]\s/.test(text);
  const sure = topics.length === 1 && topics[0].exact && !multi && leftover(text, topics[0].title).length === 0 ? topics[0].title : undefined;
  return { topics, sure, sections: findSections(text) };
}

/** Prompt block appended to the router prompt; empty when nothing was detected. */
export function renderHints(latest: QueryHints, earlierTopics: string[], text = ''): string {
  const lines = [
    latest.topics.length ? `- Topics found in the latest message: ${latest.topics.map(t => `${t.title}${t.exact ? '' : ' (spelling guessed)'}`).join('; ')}` : '- Topics found in the latest message: none',
    `- Section asked for: ${latest.sections.length ? latest.sections.join(', ') : 'none detected'}`,
    ...(/[^\x00-\x7f]/.test(text) ? ['- Language: the message is not plain English. Judge intent by meaning, as you would for English.'] : []),
    `- Topics found in earlier user turns: ${earlierTopics.length ? earlierTopics.join('; ') : 'none'}`,
  ];
  return `\n\n## Detected hints\n\nComputed by fuzzy-matching the message against the document index (topic titles and standard sections such as definition, causes, symptoms, diagnosis, treatment, prevention). Spelling mistakes are tolerated. They are evidence for your decision, not orders.\n\n${lines.join('\n')}`;
}

/**
 * Local models sometimes drop or swap letters when they copy a rare term into the rewritten query. Any word that is neither in the
 * conversation nor a known title word, but is one or two edits from one that is, is restored to that spelling (title words first).
 */
export function repairSpelling(query: string, source: string, titles: string[]): string {
  const known = new Set<string>();
  for (const word of source.toLowerCase().match(/[a-z][a-z-]+/g) ?? []) known.add(word);
  const vocabulary = new Set<string>();
  for (const title of titles) for (const word of title.toLowerCase().match(/[a-z][a-z-]+/g) ?? []) vocabulary.add(word);
  return query.replace(/[A-Za-z][A-Za-z-]{4,}/g, word => {
    const lower = word.toLowerCase();
    if (known.has(lower) || vocabulary.has(lower)) return word;
    const limit = lower.length >= 9 ? 2 : 1;
    let best: { word: string; distance: number } | undefined;
    for (const pool of [vocabulary, known]) {
      for (const candidate of pool) {
        if (candidate[0] !== lower[0] || Math.abs(candidate.length - lower.length) > limit) continue;
        const distance = editDistance(lower, candidate);
        if (distance <= limit && (!best || distance < best.distance)) best = { word: candidate, distance };
      }
      if (best) break;
    }
    if (!best) return word;
    return word[0] === word[0].toUpperCase() ? best.word[0].toUpperCase() + best.word.slice(1) : best.word;
  });
}
