const STOPWORDS = new Set(['of', 'and', 'the', 'in', 'a', 'an', 'to', 'for', 'with', 'on']);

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
const DEFINITION_PHRASES = ['whats', 'what is', 'what are', 'what s', 'tell me about', 'talk about', 'learn about'];

const FILLER = new Set(['what', 'whats', 'which', 'who', 'why', 'when', 'where', 'how', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'there', 'tell', 'about', 'please', 'know', 'want', 'like', 'also', 'some', 'many', 'much', 'long', 'with', 'from', 'have', 'been', 'being', 'your', 'this', 'that', 'them', 'they', 'then', 'hello', 'thanks', 'thank']);

export const wantsDetail = (text: string) => /\b(in (more )?detail|more detail(s|ed)?|detailed|elaborate)\b/i.test(text);

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const singular = (word: string) => word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
const tokens = (text: string) => normalize(text).split(' ').filter(word => word && !STOPWORDS.has(word)).map(singular);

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
    .filter(topic => topic.exact || !anyExact)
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

function leftover(text: string, title: string): string[] {
  const own = new Set(tokens(title));
  return [...new Set(tokens(text))].filter(word => word.length >= 4 && !own.has(word) && !FILLER.has(word) && !findSections(word).length);
}

export function analyzeQuery(text: string, titles: string[]): QueryHints {
  const topics = findTopics(text, titles);
  const multi = /\b(vs|versus|compare[d]?|difference|between|than)\b/i.test(text) || (text.match(/\?/g) ?? []).length > 1 || /(^|\s)2[.)]\s/.test(text);
  const sure = topics.length === 1 && topics[0].exact && !multi && leftover(text, topics[0].title).length === 0 ? topics[0].title : undefined;
  return { topics, sure, sections: findSections(text) };
}

export function renderHints(latest: QueryHints, earlierTopics: string[], text = ''): string {
  const lines = [
    latest.topics.length ? `- Topics found in the latest message: ${latest.topics.map(t => `${t.title}${t.exact ? '' : ' (spelling guessed)'}`).join('; ')}` : '- Topics found in the latest message: none',
    `- Section asked for: ${latest.sections.length ? latest.sections.join(', ') : 'none detected'}`,
    ...(/[^\x00-\x7f]/.test(text) ? ['- Language: the message is not plain English. Judge intent by meaning, as you would for English.'] : []),
    `- Topics found in earlier user turns: ${earlierTopics.length ? earlierTopics.join('; ') : 'none'}`,
  ];
  return `\n\n## Detected hints\n\nComputed by fuzzy-matching the message against the document index (topic titles and standard sections such as definition, causes, symptoms, diagnosis, treatment, prevention). Spelling mistakes are tolerated. They are evidence for your decision, not orders.\n\n${lines.join('\n')}`;
}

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
