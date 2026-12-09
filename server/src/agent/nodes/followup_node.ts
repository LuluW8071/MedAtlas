import { agentConfig } from '../../config/agent_config.js';
import { logger } from '../../config/logger.js';
import { messageText } from '../message_text.js';
import { chatModel } from '../model.js';
import { loadPrompt, renderPrompt } from '../prompt/prompt_loader.js';
import type { AgentState } from '../state.js';

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

export interface Followup { label: string; question: string }

const clean = (text: string) => text.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();

/** Defensively turn model output ("label || question" per line) into a deduped, capped list. A line with no `||` uses the question as its own label. */
export function parseFollowups(text: string, count: number, askedBefore: string[] = []): Followup[] {
  const seen = new Set(askedBefore.map(norm));
  const out: Followup[] = [];
  for (const line of text.split('\n')) {
    const item = line.replace(/^\s*(?:[-*•]+|\d+[.)]|\(\d+\))\s*/, '').trim();
    if (!item || /^none\.?$/i.test(item)) continue;
    const [first, ...rest] = item.split('||');
    const question = clean(rest.length ? rest.join('||') : first);
    const label = clean(first) || question;
    if (!question || seen.has(norm(question))) continue;
    seen.add(norm(question));
    out.push({ label, question });
    if (out.length >= count) break;
  }
  return out;
}

export async function followupNode(state: AgentState) {
  const { citations } = state;
  if (!agentConfig.followup.enabled || !citations.length) return { followups: [], followupLabels: [] };

  try {
    const prompt = renderPrompt(await loadPrompt('followup_node.md'), {
      count: String(agentConfig.followup.count),
      user_query: state.query,
      answer: state.refinedContext,
      topics: [...new Set(citations.map(c => c.topic))].join('\n'),
    });
    const response = await chatModel.invoke([{ role: 'user', content: prompt }], {
      // Keep suggestions out of the user-facing token stream.
      tags: ['langsmith:nostream'],
    });
    const asked = state.messages.filter(m => m.type === 'human').map(messageText);
    const items = parseFollowups(messageText(response), agentConfig.followup.count, asked);
    return { followups: items.map(item => item.question), followupLabels: items.map(item => item.label) };
  } catch (error) {
    logger.warn({ err: error }, 'followup generation failed');
    return { followups: [], followupLabels: [] };
  }
}
