// AI providers. "openai" talks to the OpenAI Chat Completions API with strict JSON-schema output.
// "mock" is a keyword-based stand-in so the whole quiz can be tried without an API key.
import { CLARITY, DOMAINS, EFFORT_TYPES, GOAL_TYPES, RISK, TASK_CATEGORIES } from './constants.js';
import { CATEGORIZE_SYSTEM, CLASSIFY_SYSTEM, FOLLOWUPS_SYSTEM, WISHES_SYSTEM, WEEK_SYSTEM, STUDY_SYSTEM, studyUser, categorizeUser, classifyUser, followupsUser, weekUser, wishesUser } from './prompts.js';
import { cleanWishItems, fallbackWishes } from './weekplan.js';
import { keywordCategory, overlapsGoal } from './tasks.js';
import { fallbackStudy } from './study.js';
import { fallbackPoints } from './runrules.js';
import { AiError, sanitizeClassification, sanitizeFollowups } from './sanitize.js';

const CLASSIFY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['domain', 'goalType', 'clarity', 'effortType', 'risk', 'confidence', 'alternatives', 'clarifyingQuestion', 'summary'],
  properties: {
    domain: { type: 'string', enum: DOMAINS },
    goalType: { type: 'string', enum: GOAL_TYPES },
    clarity: { type: 'string', enum: CLARITY },
    effortType: { type: 'string', enum: EFFORT_TYPES },
    risk: { type: 'string', enum: RISK },
    confidence: { type: 'number' },
    alternatives: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['domain', 'goalType'],
        properties: { domain: { type: 'string', enum: DOMAINS }, goalType: { type: 'string', enum: GOAL_TYPES } },
      },
    },
    clarifyingQuestion: { type: 'string' },
    summary: { type: 'string' },
  },
};

const FOLLOWUPS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['questions', 'skills'],
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'type', 'options'],
        properties: {
          text: { type: 'string' },
          type: { type: 'string', enum: ['text', 'choice'] },
          options: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    skills: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['name'], properties: { name: { type: 'string' } } },
    },
  },
};

const CATEGORIZE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['category', 'onGoal'],
  properties: { category: { type: 'string', enum: TASK_CATEGORIES }, onGoal: { type: 'boolean' } },
};
const sanitizeCategory = (raw) => ({
  category: TASK_CATEGORIES.includes(raw?.category) ? raw.category : 'other',
  onGoal: raw?.onGoal === true,
});

const WISHES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'sessionsPerWeek', 'minutes'],
        properties: { title: { type: 'string' }, sessionsPerWeek: { type: 'integer' }, minutes: { type: 'integer' } },
      },
    },
  },
};
const WEEK_SCHEMA = { type: 'object', additionalProperties: false, required: ['points'], properties: { points: { type: 'array', items: { type: 'string' } } } };
const sanitizeWeek = (raw) => ({ points: (Array.isArray(raw?.points) ? raw.points : []).filter((x) => typeof x === 'string').map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 160)).filter(Boolean).slice(0, 7) });
const STUDY_SCHEMA = { type: 'object', additionalProperties: false, required: ['title', 'summary', 'gaps'], properties: { title: { type: 'string' }, summary: { type: 'array', items: { type: 'string' } }, gaps: { type: 'array', items: { type: 'string' } } } };
const sanitizeStudy = (raw) => raw;
const sanitizeWishes = (raw) => ({ items: cleanWishItems(raw?.items) });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createOpenAI({
  apiKey,
  model = 'gpt-4o-mini',
  baseUrl = 'https://api.openai.com/v1',
  timeoutMs = 30000,
  retryDelayMs = 800,
  log = () => {},
}) {
  if (!apiKey) throw new AiError('no_key', 'OPENAI_API_KEY is not set');

  async function callOnce(system, user, name, schema) {
    let res;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new AiError('network', e.name === 'TimeoutError' ? 'OpenAI request timed out' : 'OpenAI request failed');
    }
    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500;
      // The response body is NOT logged: it can echo request content.
      const e = new AiError(retryable ? 'retryable_http' : 'http', `OpenAI returned HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    let data;
    try {
      data = await res.json();
    } catch {
      throw new AiError('bad_output', 'OpenAI response was not JSON');
    }
    const message = data?.choices?.[0]?.message;
    if (message?.refusal) throw new AiError('refusal', 'The model refused this request');
    try {
      return JSON.parse(message?.content);
    } catch {
      throw new AiError('bad_output', 'Model output was not valid JSON');
    }
  }

  // One retry for rate limits, server errors, timeouts and unparseable output. Then the caller falls back.
  async function call(system, user, name, schema, sanitize) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return sanitize(await callOnce(system, user, name, schema));
      } catch (e) {
        lastError = e;
        const again = e instanceof AiError && ['network', 'retryable_http', 'bad_output'].includes(e.code);
        log(`AI attempt ${attempt + 1} failed: ${e.code || e.name}`);
        if (!again || attempt === 1) break;
        await sleep(retryDelayMs);
      }
    }
    throw lastError;
  }

  return {
    provider: 'openai',
    classify: (input) => call(CLASSIFY_SYSTEM, classifyUser(input), 'goal_classification', CLASSIFY_SCHEMA, sanitizeClassification),
    followups: (input) => call(FOLLOWUPS_SYSTEM, followupsUser(input), 'goal_followups', FOLLOWUPS_SCHEMA, sanitizeFollowups),
    categorize: (input) => call(CATEGORIZE_SYSTEM, categorizeUser(input), 'task_category', CATEGORIZE_SCHEMA, sanitizeCategory),
    summarizeWeek: async (input) => (await call(WEEK_SYSTEM, weekUser(input), 'week_summary', WEEK_SCHEMA, sanitizeWeek)).points,
    summarizeStudy: (input) => call(STUDY_SYSTEM, studyUser(input), 'study_summary', STUDY_SCHEMA, sanitizeStudy),
    extractWishes: async (input) => (await call(WISHES_SYSTEM, wishesUser(input), 'week_wishes', WISHES_SCHEMA, sanitizeWishes)).items,
  };
}

// ---------------------------------------------------------------- mock (no API key needed)
const MOCK_RULES = [
  [/\b(ielts|toefl|sat|gcse|a\/?l|o\/?l|exam|scholarship|pass)\b/i, 'education_academic', 'exam', 'study'],
  [/\b(engineer|developer|programmer|cyber|doctor|nurse|lawyer|accountant|job|career|promotion)\b/i, 'career', 'outcome', 'mixed'],
  [/\b(learn|speak|fluent)\b.*\b(english|japanese|german|french|korean|spanish)\b|\b(english|japanese|german|french|korean|spanish)\b/i, 'languages', 'skill_learning', 'practice'],
  [/\b(lose weight|gym|run|fitness|muscle|diet)\b/i, 'health_fitness', 'habit', 'physical'],
  [/\b(save money|invest|debt|budget)\b/i, 'financial', 'outcome', 'mixed'],
  [/\b(guitar|piano|drawing|photography|cooking|write a book)\b/i, 'hobbies_creative', 'skill_learning', 'creative'],
];

export function createMock() {
  return {
    provider: 'mock',
    async categorize({ title, goal }) {
      return { category: keywordCategory(title), onGoal: overlapsGoal(title, goal) };
    },
    async summarizeWeek({ facts }) {
      return fallbackPoints(facts);
    },
    async summarizeStudy({ transcript, hint }) {
      return fallbackStudy({ transcript, hint });
    },
    async extractWishes({ text }) {
      return fallbackWishes(text);
    },
    async classify({ goal, clarification }) {
      const text = `${goal} ${clarification || ''}`;
      const hit = MOCK_RULES.find(([re]) => re.test(text));
      if (!hit) {
        return sanitizeClassification({ domain: 'other', goalType: 'other', confidence: 0.3, clarifyingQuestion: 'Is this about an exam, a career, a skill, or a habit?', summary: goal });
      }
      const [, domain, goalType, effortType] = hit;
      const alt = MOCK_RULES.filter(([, d]) => d !== domain).slice(0, 1).map(([, d, g]) => ({ domain: d, goalType: g }));
      return sanitizeClassification({ domain, goalType, effortType, clarity: 'clear', confidence: 0.85, alternatives: alt, summary: goal });
    },
    async followups({ classification }) {
      const byType = {
        exam: {
          questions: [
            { text: 'Which exam is it, and when is it?', type: 'text', options: [] },
            { text: 'Which stream or subject group are you in?', type: 'text', options: [] },
            { text: 'What result are you aiming for?', type: 'text', options: [] },
          ],
          skills: [{ name: 'Subject 1' }, { name: 'Subject 2' }, { name: 'Subject 3' }],
        },
        outcome: {
          questions: [
            { text: 'Exactly what do you want to become or reach?', type: 'text', options: [] },
            { text: 'What is already in place toward it?', type: 'text', options: [] },
          ],
          skills: [{ name: 'Core knowledge' }, { name: 'Practical skills' }],
        },
      };
      const picked = byType[classification.goalType] || {
        questions: [
          { text: 'Why does this goal matter to you?', type: 'text', options: [] },
          { text: 'How do you prefer to learn?', type: 'choice', options: ['Reading', 'Videos', 'Practice', 'A mix'] },
        ],
        skills: [{ name: 'Current level' }],
      };
      return sanitizeFollowups(picked);
    },
  };
}

export function createAI(env = process.env, log = () => {}) {
  if (env.AI_PROVIDER === 'mock') return createMock();
  if (!env.OPENAI_API_KEY) return null;
  return createOpenAI({
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL || undefined,
    baseUrl: env.OPENAI_BASE_URL || undefined,
    log,
  });
}
