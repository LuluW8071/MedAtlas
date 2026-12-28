import { agentConfig } from '../../config/agent_config.js';
import { logger } from '../../config/logger.js';
import { messageText } from '../message_text.js';
import { chatModel } from '../model.js';
import { loadPrompt, renderPrompt } from '../prompt/prompt_loader.js';
import type { AgentState } from '../state.js';

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

const FILLER = new Set(['how', 'what', 'does', 'are', 'is', 'the', 'and', 'can', 'you', 'tell', 'about', 'usually', 'typically', 'commonly', 'common', 'generally', 'mainly', 'mostly', 'often', 'main', 'primarily', 'normally', 'really', 'be', 'would', 'like', 'explain', 'with', 'for', 'me', 'do', 'of', 'a', 'to']);
const keywords = (text: string) => new Set((text.toLowerCase().match(/[a-z]{2,}/g) ?? []).filter(w => !FILLER.has(w)).map(w => w.replace(/(ing|ed|es|s)$/, '')));
/** Same ask in other words ("How is X prevented?" vs "How is X usually prevented?"). */
const sameAsk = (a: string, b: string) => {
  const [ka, kb] = [keywords(a), keywords(b)];
  const shared = [...ka].filter(w => kb.has(w)).length;
  return Math.max(ka.size, kb.size) > 0 && shared / Math.max(ka.size, kb.size) >= 0.8;
};

export interface Followup { label: string; question: string }

const clean = (text: string) => text.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();

/** Defensively turn model output into a deduped, capped list. IKA format: `QUESTION:` (invitation shown) then `TOPIC_QUERY:` (plain question a click sends). A legacy `label || question` line still parses. */
export function parseFollowups(text: string, count: number, askedBefore: string[] = []): Followup[] {
  const seen = new Set(askedBefore.map(norm));
  const out: Followup[] = [];
  /** A real follow-up is a short question; anything else (an obeyed injection, JSON) is dropped. */
  const add = (label: string, question: string) => {
    if (!question.endsWith('?') || label.length > 160 || seen.has(norm(question)) || askedBefore.some(a => sameAsk(a, question)) || out.some(o => sameAsk(o.question, question)) || out.length >= count) return;
    seen.add(norm(question));
    out.push({ label: label || question, question });
  };
  const tagged = [...text.matchAll(/^\W*QUESTION\s*:\s*(.+)\n+\W*TOPIC_QUERY\s*:\s*(.+)$/gim)];
  if (tagged.length) {
    for (const [, label, question] of tagged) add(clean(label), clean(question));
    return out;
  }
  for (const line of text.split('\n')) {
    const item = line.replace(/^\s*(?:[-*•]+|\d+[.)]|\(\d+\))\s*/, '').trim();
    if (!item || /^none\.?$/i.test(item)) continue;
    const [first, ...rest] = item.split('||');
    add(clean(rest.length ? first : ''), clean(rest.length ? rest.join('||') : first));
  }
  return out;
}

const SKIP_SECTIONS = new Set(['key terms', 'resources', 'definition']);
/** One line per topic with its section names, so the model can offer an angle the answer did not cover. */
export function topicSections(citations: Array<{ topic: string; subheadings?: string[] }>): string {
  const byTopic = new Map<string, Set<string>>();
  for (const c of citations) {
    const sections = byTopic.get(c.topic) ?? new Set<string>();
    for (const heading of c.subheadings ?? []) if (!SKIP_SECTIONS.has(heading.toLowerCase())) sections.add(heading);
    byTopic.set(c.topic, sections);
  }
  return [...byTopic].map(([topic, sections]) => (sections.size ? `${topic} (sections: ${[...sections].join(', ')})` : topic)).join('\n');
}

export const citedTopics = (citations: Array<{ topic: string }>): string[] => [...new Set(citations.map(c => c.topic))];

export async function followupNode(state: AgentState) {
  const { citations } = state;
  // Booking and clarification turns never suggest a topic question.
  if (!agentConfig.followup.enabled || !citations.length || state.route === 'appointment' || state.route === 'clarify') return { followups: [], followupLabels: [], followupTopics: [] };

  try {
    const asked = state.messages.filter(m => m.type === 'human').map(messageText);
    const prompt = renderPrompt(await loadPrompt('followup_node.md'), {
      count: String(agentConfig.followup.count),
      user_query: state.query,
      answer: state.refinedContext,
      already_asked: asked.slice(-20).map(q => `- ${q}`).join('\n') || 'none',
      topics: topicSections(citations),
    });
    const response = await chatModel.invoke([{ role: 'user', content: prompt }], {
      // Keep suggestions out of the user-facing token stream.
      tags: ['langsmith:nostream'],
    });
    const items = parseFollowups(messageText(response), agentConfig.followup.count, asked);
    return { followups: items.map(item => item.question), followupLabels: items.map(item => item.label), followupTopics: citedTopics(citations) };
  } catch (error) {
    logger.warn({ err: error }, 'followup generation failed');
    return { followups: [], followupLabels: [], followupTopics: [] };
  }
}
