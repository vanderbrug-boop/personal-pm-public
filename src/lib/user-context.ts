/**
 * Frontend equivalent of backend/src/config/user-context.ts.
 * Reads NEXT_PUBLIC_* env vars at build time so the UI can show
 * the user's name in greetings, their company label in category
 * pickers, etc.
 */

export const USER_CONTEXT = {
  firstName: process.env.NEXT_PUBLIC_USER_FIRST_NAME || "there",
  companyName: process.env.NEXT_PUBLIC_USER_COMPANY_NAME || "Work",
} as const;
