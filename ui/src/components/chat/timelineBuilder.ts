import { ToolExecutionCard } from './types';

export interface TimelineResult {
  timelineExecutions: ToolExecutionCard[];
  finalAnswerContent: string;
  finalAnswerThought: string | null;
}

/**
 * Strips step thoughts that are already displayed inside the tool timeline
 * from the combined `rawThought`, leaving only the post-tool synthesis thought.
 */
function extractRemainingFinalThought(
  executions: ToolExecutionCard[],
  rawThought?: string | null
): string | null {
  const full = (rawThought || '').trim();
  if (!full) return null;

  let remaining = full;
  const seen = new Set<string>();
  for (const exec of executions) {
    const t = (exec.thought || '').trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    const idx = remaining.indexOf(t);
    if (idx !== -1) {
      remaining = (remaining.slice(0, idx) + remaining.slice(idx + t.length)).trim();
    }
  }
  return remaining.length > 0 ? remaining : null;
}

/**
 * Pairs tool executions with their corresponding step reasoning and intermediate statements,
 * separating the step-by-step timeline from the final response without dropping or duplicating thoughts.
 */
export function buildTimelineSteps(
  executions: ToolExecutionCard[],
  rawContent: string,
  rawThought?: string | null
): TimelineResult {
  if (!executions || executions.length === 0) {
    return {
      timelineExecutions: [],
      finalAnswerContent: rawContent || '',
      finalAnswerThought: rawThought?.trim() ? rawThought.trim() : null,
    };
  }

  // Deduplicate repeated step thoughts on parallel tool calls in the same step
  const seenStepThought = new Set<number>();
  const seenStepText = new Set<number>();
  const normalized = executions.map((exec, idx) => {
    const stepNum = exec.step && exec.step > 0 ? exec.step : idx + 1;
    let stepThought = exec.thought?.trim() ? exec.thought.trim() : null;
    if (stepThought) {
      if (seenStepThought.has(stepNum)) {
        stepThought = null;
      } else {
        seenStepThought.add(stepNum);
      }
    }
    let stepText = exec.text?.trim() ? exec.text.trim() : null;
    if (stepText) {
      if (seenStepText.has(stepNum)) {
        stepText = null;
      } else {
        seenStepText.add(stepNum);
      }
    }
    return {
      ...exec,
      step: stepNum,
      thought: stepThought,
      text: stepText,
    };
  });

  const alreadyHasStepMeta = normalized.some(e => e.text || e.thought);
  if (alreadyHasStepMeta) {
    return {
      timelineExecutions: normalized,
      finalAnswerContent: rawContent || '',
      finalAnswerThought: extractRemainingFinalThought(normalized, rawThought),
    };
  }

  // Fallback for legacy messages without per-step metadata
  const paragraphs = (rawContent || '')
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(Boolean);

  const transitionPrefixes = [
    'let me try', 'let me check', 'let me find', 'let me search',
    'let me grab', 'let me pull', 'let me send', 'looking at',
    'i found a reference', 'i found a', 'i will try', 'i will search',
    'searching for', 'checking', 'trying with',
  ];

  const uniqueSteps = Array.from(new Set(normalized.map(e => e.step || 1)));
  const matchedStepTexts: string[] = [];
  const remainingParagraphs: string[] = [];

  for (const para of paragraphs) {
    const lower = para.toLowerCase();
    const isTransition = transitionPrefixes.some(pref => lower.startsWith(pref));
    if (isTransition && matchedStepTexts.length < uniqueSteps.length) {
      matchedStepTexts.push(para);
    } else {
      remainingParagraphs.push(para);
    }
  }

  const thoughtParagraphs = (rawThought || '')
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(Boolean);

  const assignedStepThought = new Set<number>();
  const assignedStepText = new Set<number>();

  const timelineExecutions = normalized.map(exec => {
    const stepNum = exec.step || 1;
    const stepOrderIdx = uniqueSteps.indexOf(stepNum);

    let text: string | null = null;
    if (!assignedStepText.has(stepNum) && stepOrderIdx >= 0 && matchedStepTexts[stepOrderIdx]) {
      text = matchedStepTexts[stepOrderIdx];
      assignedStepText.add(stepNum);
    }

    let thought: string | null = null;
    if (!assignedStepThought.has(stepNum) && stepOrderIdx >= 0 && thoughtParagraphs[stepOrderIdx]) {
      thought = thoughtParagraphs[stepOrderIdx];
      assignedStepThought.add(stepNum);
    }

    return { ...exec, text, thought };
  });

  const finalAnswerContent = remainingParagraphs.join('\n\n') || rawContent || '';
  const finalAnswerThought =
    thoughtParagraphs.length > uniqueSteps.length
      ? thoughtParagraphs.slice(uniqueSteps.length).join('\n\n')
      : null;

  return {
    timelineExecutions,
    finalAnswerContent,
    finalAnswerThought,
  };
}
