"use client";

import { useState } from "react";
import type { LifeArea, Priority } from "@/lib/types";
import { LIFE_AREA_LABELS } from "@/lib/colors";

interface AddTaskModalProps {
  onClose: () => void;
  onCreate: (task: {
    title: string;
    category?: string;
    priority?: string;
    due_date?: string;
    notes?: string;
  }) => Promise<void>;
}

const categories: LifeArea[] = ["work", "home", "family", "creative"];
const priorities: Priority[] = ["high", "medium", "low"];

export function AddTaskModal({ onClose, onCreate }: AddTaskModalProps) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<LifeArea>("work");
  const [priority, setPriority] = useState<Priority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;

    setSaving(true);
    try {
      await onCreate({
        title: title.trim(),
        category,
        priority,
        due_date: dueDate || undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0"
        style={{ backgroundColor: "rgba(0,0,0,0.4)" }}
      />

      {/* Modal sheet */}
      <div
        className="relative w-full max-w-[480px] rounded-t-[16px] p-4 pb-8"
        style={{ backgroundColor: "var(--bg-primary)" }}
      >
        {/* Handle bar */}
        <div className="flex justify-center mb-4">
          <div
            className="rounded-full"
            style={{
              width: 36,
              height: 4,
              backgroundColor: "var(--border-color)",
            }}
          />
        </div>

        <h2
          className="font-semibold mb-4"
          style={{ fontSize: 16, color: "var(--text-primary)" }}
        >
          New task
        </h2>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {/* Title */}
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What needs to be done?"
            autoFocus
            className="w-full rounded-[8px] border-thin px-3 py-2.5 bg-transparent outline-none"
            style={{
              fontSize: 14,
              color: "var(--text-primary)",
            }}
          />

          {/* Category pills */}
          <div>
            <label
              style={{
                fontSize: 12,
                color: "var(--text-secondary)",
                display: "block",
                marginBottom: 6,
              }}
            >
              Category
            </label>
            <div className="flex gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className="rounded-full px-3 py-1.5 transition-colors"
                  style={{
                    fontSize: 12,
                    backgroundColor:
                      category === cat
                        ? `var(--${cat}-bg)`
                        : "var(--bg-tertiary)",
                    color:
                      category === cat
                        ? `var(--${cat}-text)`
                        : "var(--text-secondary)",
                    border:
                      category === cat
                        ? `1px solid var(--${cat}-border)`
                        : "1px solid transparent",
                  }}
                >
                  {LIFE_AREA_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          {/* Priority pills */}
          <div>
            <label
              style={{
                fontSize: 12,
                color: "var(--text-secondary)",
                display: "block",
                marginBottom: 6,
              }}
            >
              Priority
            </label>
            <div className="flex gap-2">
              {priorities.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className="rounded-full px-3 py-1.5 capitalize transition-colors"
                  style={{
                    fontSize: 12,
                    backgroundColor:
                      priority === p
                        ? "var(--bg-tertiary)"
                        : "var(--bg-secondary)",
                    color:
                      priority === p
                        ? "var(--text-primary)"
                        : "var(--text-secondary)",
                    border:
                      priority === p
                        ? "1px solid var(--border-color)"
                        : "1px solid transparent",
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Due date */}
          <div>
            <label
              style={{
                fontSize: 12,
                color: "var(--text-secondary)",
                display: "block",
                marginBottom: 6,
              }}
            >
              Due date (optional)
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-[8px] border-thin px-3 py-2 bg-transparent outline-none"
              style={{
                fontSize: 14,
                color: "var(--text-primary)",
              }}
            />
          </div>

          {/* Actions */}
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-[8px] py-2.5 transition-colors"
              style={{
                fontSize: 14,
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-secondary)",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || saving}
              className="flex-1 rounded-[8px] py-2.5 font-medium transition-opacity"
              style={{
                fontSize: 14,
                backgroundColor: "var(--work-border)",
                color: "#fff",
                opacity: !title.trim() || saving ? 0.5 : 1,
              }}
            >
              {saving ? "Adding..." : "Add task"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
