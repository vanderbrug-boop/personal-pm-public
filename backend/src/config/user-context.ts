/**
 * Single source of truth for personalizing the AI agent's system prompts.
 * All personal details (name, family, company) come from env vars with
 * sensible defaults so the app works out-of-the-box but is fully
 * customizable per user.
 *
 * Set these in backend/.env — see .env.example for the full list.
 */

export interface UserContext {
  /** First name (used in greetings, system prompts, chat) */
  firstName: string;
  /** Full name (used when the agent needs to know the full surname) */
  fullName: string;
  /** Email address (used as VAPID contact for web push) */
  email: string;
  /** Short biography paragraph inserted into AI system prompts */
  bio: string;
  /** Company / work context label (shown in UI as the "work" category name) */
  companyName: string;
}

export function getUserContext(): UserContext {
  const firstName = process.env.USER_FIRST_NAME || "there";
  const fullName = process.env.USER_FULL_NAME || firstName;
  const email = process.env.USER_EMAIL || "user@example.com";
  const companyName = process.env.USER_COMPANY_NAME || "Work";
  const bio =
    process.env.USER_BIO ||
    `${fullName} is a busy professional with work, home, family, and creative commitments.`;

  return { firstName, fullName, email, bio, companyName };
}

/**
 * Convenience: get the personality / context block that's injected
 * at the top of every AI system prompt. Keeps formatting consistent
 * across agent, morning briefing, evening briefing, focus curator,
 * meeting prep, and weekly review.
 */
export function getUserBioBlock(): string {
  const ctx = getUserContext();
  return `About ${ctx.firstName}:\n${ctx.bio}`;
}
