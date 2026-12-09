import { HumanMessage } from '@langchain/core/messages';
import { getAgentGraph } from '../src/agent/graph.js';

const graph = await getAgentGraph();
const thread = `flowcheck-${Date.now()}`;
for (const text of process.argv.slice(2)) {
  const out = await graph.invoke({ messages: [new HumanMessage(text)] }, { configurable: { thread_id: thread } });
  const ai = [...out.messages].reverse().find(m => m.type === 'ai');
  console.log(`\nUSER: ${text}\nROUTE: ${out.route}\nAI: ${typeof ai?.content === 'string' ? ai.content.slice(0, 500) : JSON.stringify(ai?.content).slice(0, 500)}`);
}
process.exit(0);
