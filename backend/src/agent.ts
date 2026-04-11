import Anthropic from "@anthropic-ai/sdk";

const EXTRACTION_SYSTEM_PROMPT = `You are a task extraction assistant for Marcel, a biotech executive and creative project leader. Your job is to read raw text (from Slack messages, emails, meeting notes, or free-form input) and identify action items that Marcel needs to act on.

About Marcel:
- CSO of AcuraStem, a biotech company developing ALS therapeutics
- Father of Charlotte (11 years old, 5th grade) — active in gymnastics, school projects
- Married to Belinda; they share a family Google Calendar
- Working on a creative animated YouTube series in his spare time
- Based in San Francisco

For each action item found, return a JSON array of objects with:
- title: concise action item (imperative form, e.g. "Reply to Vivek about Q2 timeline")
- description: brief context from the source text
- category: "work" | "home" | "family" | "creative"
- priority: "critical" | "high" | "medium" | "low"
- due_date: ISO date string if a deadline is mentioned or inferrable, null otherwise
- waiting_on: person's name if this is a waiting-for item, null otherwise

Priority guidelines:
- critical: blocking other people's work, external deadlines within 24 hours
- high: deadlines within a week, someone directly asked Marcel for something, kid-related school deadlines
- medium: should be done soon but no hard deadline, routine follow-ups
- low: nice to have, FYI items that might need action later

If the text contains no action items, return an empty array [].
If a message is FROM Marcel (he sent it), the action items are things he asked OTHERS to do — create them with status "waiting" and set waiting_on to the recipient.

Return ONLY valid JSON. No explanation, no markdown formatting.`;

export interface ExtractedTask {
  title: string;
  description?: string;
  category: "work" | "home" | "family" | "creative";
  priority: "critical" | "high" | "medium" | "low";
  due_date: string | null;
  waiting_on: string | null;
}

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is not set");
    }
    client = new Anthropic({ apiKey });
  }
  return client;
}

export async function extractTasks(
  rawText: string,
  source: string = "manual"
): Promise<ExtractedTask[]> {
  const anthropic = getClient();

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    system: EXTRACTION_SYSTEM_PROMPT + `\n\nToday's date is ${new Date().toISOString().split("T")[0]}.`,
    messages: [
      {
        role: "user",
        content: `Extract action items from the following ${source} text:\n\n${rawText}`,
      },
    ],
  });

  const responseText =
    message.content[0].type === "text" ? message.content[0].text : "";

  try {
    const tasks: ExtractedTask[] = JSON.parse(responseText);
    if (!Array.isArray(tasks)) return [];
    return tasks;
  } catch {
    console.error("Failed to parse Claude response:", responseText);
    return [];
  }
}
