// The quiz flow rules live in code. The AI only fills in wording and goal-specific questions.
import { CONFIDENCE, LIMITS } from './constants.js';

/**
 * Decides what to do after the AI classified the goal.
 *   confidence >= 0.8      -> ask the user to confirm
 *   0.5 .. 0.8 + options   -> let the user choose between the top guesses
 *   below 0.5              -> ask ONE clarifying question (only once), then the user picks
 */
export function decideClassification(c, { clarifyRounds = 0 } = {}) {
  const options = [{ domain: c.domain, goalType: c.goalType }, ...c.alternatives];
  if (c.confidence >= CONFIDENCE.confirm) return { action: 'confirm' };
  if (c.confidence >= CONFIDENCE.choose) {
    return c.alternatives.length ? { action: 'choose', options } : { action: 'confirm', lowConfidence: true };
  }
  if (clarifyRounds >= 1) return { action: 'choose', options };
  return {
    action: 'clarify',
    question: c.clarifyingQuestion || 'In a few words, what exactly do you want to achieve?',
  };
}

// Fixed screens: profile, goal, confirm, basics, sleep, fixed commitments, family and rest, preferences, summary.
const FIXED_SCREENS = 9;

export function screenCount({ followupCount = 0, clarifyRounds = 0 } = {}) {
  return FIXED_SCREENS + followupCount + clarifyRounds;
}

export function assertScreenBudget(args) {
  const n = screenCount(args);
  if (n > LIMITS.maxScreens) throw new Error(`Quiz would have ${n} screens, limit is ${LIMITS.maxScreens}`);
  return n;
}

/** Basics rating is never trusted on its own: 4-5 still needs a quick verification question later. */
export function skillStatus(rating) {
  if (rating <= 1) return { level: 'missing', needsVerification: false, needsMoreQuestions: true };
  if (rating === 2) return { level: 'weak', needsVerification: false, needsMoreQuestions: true };
  if (rating === 3) return { level: 'partial', needsVerification: false, needsMoreQuestions: false };
  return { level: 'strong', needsVerification: true, needsMoreQuestions: false };
}

export function safetyNotices({ ageGroup, classification }) {
  const notices = [];
  if (classification.risk === 'sensitive') {
    notices.push(
      'This plan is a time plan, not medical, mental-health or financial advice. Check important health or money decisions with a qualified professional.',
    );
  }
  if (ageGroup === 'under18') {
    notices.push('Under-18 safety rules apply: at least 8 hours of sleep is always protected.');
  }
  return notices;
}
