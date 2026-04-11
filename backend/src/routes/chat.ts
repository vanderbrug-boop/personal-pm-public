import { Hono } from "hono";
import db from "../db.js";
import { handleChatMessage } from "../agent.js";

const chat = new Hono();

// POST / — send a message to the chat agent
chat.post("/", async (c) => {
  const body = await c.req.json();
  const { message } = body;

  if (!message || typeof message !== "string") {
    return c.json({ error: "message field is required" }, 400);
  }

  try {
    const response = await handleChatMessage(message);
    return c.json({ response });
  } catch (error) {
    console.error("Chat error:", error);
    return c.json({ error: "Chat request failed" }, 500);
  }
});

// GET /history — return last 50 chat messages
chat.get("/history", (c) => {
  const messages = db
    .prepare(
      "SELECT id, role, content, created_at FROM chat_messages ORDER BY created_at DESC LIMIT 50"
    )
    .all();

  // Return in chronological order
  return c.json((messages as Array<Record<string, unknown>>).reverse());
});

export default chat;
