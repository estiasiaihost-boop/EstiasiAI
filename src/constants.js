// Every list the AI is allowed to choose from. The AI can never invent values outside these lists.

export const DOMAINS = [
  'health_fitness',
  'financial',
  'career',
  'education_academic',
  'personal_development',
  'family_relationships',
  'mental_wellbeing',
  'business',
  'languages',
  'hobbies_creative',
  'travel',
  'knowledge_growth',
  'lifestyle_habits',
  'social_impact',
  'spiritual',
  'other',
];

export const GOAL_TYPES = ['exam', 'skill_learning', 'habit', 'project', 'outcome', 'other'];
export const CLARITY = ['clear', 'vague'];
export const EFFORT_TYPES = ['study', 'practice', 'physical', 'creative', 'social', 'mixed'];
export const RISK = ['normal', 'sensitive'];

// Goals where a wrong plan could hurt someone: show a notice and tell the AI to stay conservative.
export const SENSITIVE_DOMAINS = new Set(['health_fitness', 'financial', 'mental_wellbeing']);

export const AGE_GROUPS = ['under18', '18plus'];
export const SITUATIONS = ['school', 'university', 'working', 'self_employed', 'other'];
export const FOCUS_TIMES = ['morning', 'afternoon', 'evening', 'night'];
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const LIMITS = {
  maxAiFollowups: 4,
  maxSkills: 5,
  maxScreens: 14,
  nameMax: 60,
  countryMax: 60,
  goalMax: 300,
  answerMax: 500,
  maxFixedBlocks: 20,
  maxHoursPerDay: 8,
  minSleepHoursUnder18: 8,
  sleepWarnHours: 6,
  minBlockMinutes: 30,
  bufferRatio: 0.15,
  defaultEssentialsHours: 3,
};

export const CONFIDENCE = { confirm: 0.8, choose: 0.5 };

export const SLOT_MINUTES = 15;
export const SLOTS_PER_DAY = 96;
export const SLOTS_PER_WEEK = SLOTS_PER_DAY * 7;

// Categories for daily tasks (the AI picks one; code keeps it inside this list).
export const TASK_CATEGORIES = ['work', 'study', 'health', 'family', 'home', 'money', 'social', 'creative', 'personal', 'other'];
export const TASK_STATUSES = ['pending', 'done', 'missed'];
export const TASK_LIMITS = { titleMax: 120, minMinutes: 1, maxMinutes: 720, perDayMax: 50, rangeDaysMax: 92 };
