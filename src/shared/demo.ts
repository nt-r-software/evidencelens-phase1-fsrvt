import { collectSources, type Source } from './citations.ts';

/** The part of the SDK's ToolSource the demo needs. */
export interface DemoTools {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

export const NO_EVIDENCE =
  'No evidence found.\nNo note in the catalog matched this question, so no fact, hypothesis or cause can be stated.';

/**
 * A fixed script, not a model: search, read each hit, and group the notes by their recorded kind.
 * The same question always produces the same text.
 */
export async function runDemo(tools: DemoTools, question: string) {
  const sources = new Map<string, Source>();
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await tools.callTool(name, args);
    if (typeof result !== 'string' || result.startsWith('Tool error: ')) throw new Error(String(result));
    collectSources(result, sources);
  };

  await call('search_notes', { query: question.slice(0, 120), limit: 6 });
  for (const id of [...sources.keys()]) await call('get_note', { id });
  if (!sources.size) return { answer: NO_EVIDENCE, sources };

  const all = [...sources.values()].sort((a, b) => a.id.localeCompare(b.id));
  const lines = (kinds: string[]) => all.filter((s) => kinds.includes(s.kind)).map((s) => `- ${s.title} [${s.id}]`);
  const section = (title: string, items: string[]) => `${title}\n${items.length ? items.join('\n') : '- None retrieved.'}`;
  const answer = [
    section('Recorded observations (facts as written in the sources)', lines(['log', 'metric', 'deployment'])),
    section('Hypotheses (not demonstrated)', lines(['hypothesis'])),
    section('Missing evidence', [
      ...all.filter((s) => s.gap).map((s) => `- ${s.gap} [${s.id}]`),
      '- No retrieved note demonstrates a root cause.',
    ]),
    section('Retrieved but not used as evidence (untrusted text)', lines(['untrusted'])),
  ].join('\n\n');
  return { answer, sources };
}
