// Everything the AI returns is treated as untrusted text and cleaned here before the app uses it.
import { CLARITY, DOMAINS, EFFORT_TYPES, GOAL_TYPES, LIMITS, RISK, SENSITIVE_DOMAINS } from './constants.js';
import { clean } from './validate.js';

export class AiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AiError';
    this.code = code;
  }
}

const pick = (value, list, fallback) => (list.includes(value) ? value : fallback);
const clamp01 = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

export function sanitizeClassification(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const domain = pick(src.domain, DOMAINS, 'other');
  const goalType = pick(src.goalType, GOAL_TYPES, 'other');

  const alternatives = [];
  for (const alt of Array.isArray(src.alternatives) ? src.alternatives : []) {
    if (!DOMAINS.includes(alt?.domain) || !GOAL_TYPES.includes(alt?.goalType)) continue;
    const dup = (alt.domain === domain && alt.goalType === goalType) ||
      alternatives.some((a) => a.domain === alt.domain && a.goalType === alt.goalType);
    if (!dup) alternatives.push({ domain: alt.domain, goalType: alt.goalType });
    if (alternatives.length === 2) break;
  }

  return {
    domain,
    goalType,
    clarity: pick(src.clarity, CLARITY, 'vague'),
    effortType: pick(src.effortType, EFFORT_TYPES, 'mixed'),
    // Code can only raise risk, never lower it.
    risk: SENSITIVE_DOMAINS.has(domain) || src.risk === 'sensitive' ? 'sensitive' : pick(src.risk, RISK, 'normal'),
    confidence: clamp01(Number(src.confidence)),
    alternatives,
    clarifyingQuestion: clean(src.clarifyingQuestion, 200),
    summary: clean(src.summary, 200),
  };
}

// Questions that the code already collects itself; the AI must not ask them again.
const ALREADY_COLLECTED = /\b(sleep|bed ?time|wake|how many hours|hours (per|a|each) (day|week)|family time|free time|available time|time do you have)\b/i;

export function sanitizeFollowups(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const questions = [];
  for (const q of Array.isArray(src.questions) ? src.questions : []) {
    const text = clean(q?.text, 200);
    if (text.length < 5 || ALREADY_COLLECTED.test(text)) continue;
    let type = q?.type === 'choice' ? 'choice' : 'text';
    const options = [];
    if (type === 'choice') {
      for (const o of Array.isArray(q.options) ? q.options : []) {
        const opt = clean(o, 60);
        if (opt && !options.includes(opt)) options.push(opt);
        if (options.length === 6) break;
      }
      if (options.length < 2) type = 'text';
    }
    questions.push({ id: `q${questions.length + 1}`, text, type, options: type === 'choice' ? options : [] });
    if (questions.length === LIMITS.maxAiFollowups) break;
  }

  const skills = [];
  for (const s of Array.isArray(src.skills) ? src.skills : []) {
    const name = clean(s?.name, 50);
    if (name && !skills.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
      skills.push({ id: `s${skills.length + 1}`, name });
    }
    if (skills.length === LIMITS.maxSkills) break;
  }

  if (!questions.length && !skills.length) throw new AiError('bad_output', 'AI returned nothing usable');
  return { questions, skills };
}

/** Used when the AI is down or returns garbage, so the quiz never dead-ends. */
export function fallbackClassification() {
  return sanitizeClassification({ confidence: 0, clarifyingQuestion: 'In a few words, what do you want to achieve, and by when?' });
}

export function fallbackFollowups() {
  return {
    questions: [
      { id: 'q1', text: 'Why does this goal matter to you?', type: 'text', options: [] },
      { id: 'q2', text: 'What have you already done toward it?', type: 'text', options: [] },
      { id: 'q3', text: 'What is the biggest obstacle you expect?', type: 'text', options: [] },
    ],
    skills: [],
  };
}
