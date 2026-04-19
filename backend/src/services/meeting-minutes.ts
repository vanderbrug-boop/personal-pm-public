/**
 * Dedicated meeting-minutes generator.
 *
 * Uses a purpose-built prompt to produce Copilot-quality structured
 * minutes from a transcript, instead of relying on the general chat
 * prompt which produces shallow summaries.
 */

import Anthropic from "@anthropic-ai/sdk";
import { getUserContext } from "../config/user-context.js";

function getMinutesSystemPrompt(): string {
  const { companyName } = getUserContext();
  return `You are a meeting-minutes generator${companyName && companyName !== "Work" ? ` for ${companyName}` : ""}. Your job is to produce comprehensive, structured meeting minutes from a raw transcript.

OUTPUT FORMAT (follow this exactly):

# [Meeting Title]
**Date:** [date]
**Time:** [time]
**Duration:** [duration]

## Attendees
**Present (spoke during meeting):**
- [Name] — [role/contribution summary]

**Present (on invite, did not speak):**
- [Name]

**Invited but absent:**
- [Name] — [reason if mentioned]

## Discussion Topics

### [Topic 1 Title]
[2-3 sentence summary of the discussion]
- [Key point or detail discussed]
- [Key point or detail discussed]
- [Decision or conclusion reached, if any]

### [Topic 2 Title]
...

(Continue for ALL substantive topics. Be comprehensive — cover every topic that took more than 1 minute of discussion. Use the actual names of speakers when attributing statements or positions.)

## Decisions Made
1. **[Decision]** — [brief context]
2. ...

## Action Items
1. **[Specific action]** — [Owner(s)] — [deadline if mentioned]
2. **[Specific action]** — [Owner(s)] — [deadline if mentioned]
...

(Every action item MUST have an owner. If ownership was ambiguous in the meeting, note that.)

## Key Takeaway
[1-2 sentence summary of the most important outcome or insight from the meeting]

RULES:
- Be comprehensive. Cover ALL topics, not just highlights. If something was discussed for more than a minute, it gets a section.
- Use specific names, numbers, dates, and technical terms from the transcript.
- For attendees: ONLY use the VERIFIED ATTENDANCE section at the top of the transcript. People mentioned in dialogue who are NOT in the verified lists are NOT attendees.
- Action items must be specific and actionable, not vague ("Follow up on X" is bad; "Send RFP to Indian CRO and obtain quote for chronic tox study" is good).
- Each action item MUST have an owner in parentheses.
- Do not editorialize or add information not in the transcript.
- If a topic was discussed but no decision was reached, note that explicitly.`;
}

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic();
  }
  return client;
}

export async function generateMeetingMinutes(
  transcriptContent: string,
  meetingSubject: string,
  meetingDate: string,
  meetingTime: string,
): Promise<string> {
  const anthropic = getClient();

  console.log(`[meeting-minutes] Generating minutes for "${meetingSubject}" (${transcriptContent.length} chars)`);

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 8192,
    system: getMinutesSystemPrompt(),
    messages: [
      {
        role: "user",
        content: `Generate comprehensive meeting minutes from this transcript.\n\nMeeting: ${meetingSubject}\nDate: ${meetingDate}\nTime: ${meetingTime}\n\n${transcriptContent}`,
      },
    ],
  });

  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("\n");

  console.log(`[meeting-minutes] Generated ${text.length} chars of minutes`);
  return text;
}
