"use client";

import { useState, useRef, useEffect } from "react";
import type { LifeArea } from "@/lib/types";
import { LIFE_AREA_LABELS } from "@/lib/colors";

interface CreateProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (project: {
    name: string;
    description?: string;
    category: string;
  }) => void;
}

const CATEGORIES: Array<{ value: string; label: string }> = [
  { value: "work", label: LIFE_AREA_LABELS.work },
  { value: "home", label: LIFE_AREA_LABELS.home },
  { value: "family", label: LIFE_AREA_LABELS.family },
  { value: "creative", label: LIFE_AREA_LABELS.creative },
];

export function CreateProjectModal({
  open,
  onClose,
  onCreate,
}: CreateProjectModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("work");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      setCategory("work");
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = () => {
    if (!name.trim()) return;
    onCreate({
      name: name.trim(),
      description: description.trim() || undefined,
      category,
    });
    onClose();
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50"
        style={{ backgroundColor: "rgba(0,0,0,0.3)" }}
        onClick={onClose}
      />

      <div
        className="fixed left-0 right-0 bottom-0 z-50 flex flex-col action-sheet-enter"
        style={{
          backgroundColor: "var(--bg-primary)",
          borderRadius: "16px 16px 0 0",
          borderTop: "0.5px solid var(--border-color)",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        {/* Handle bar */}
        <div className="flex justify-center pt-2 pb-1">
          <div
            className="rounded-full"
            style={{
              width: 36,
              height: 4,
              backgroundColor: "var(--text-tertiary)",
              opacity: 0.5,
            }}
          />
        </div>

        <div className="px-5 pb-4">
          <h2
            className="font-semibold mb-3"
            style={{ fontSize: 17, color: "var(--text-primary)" }}
          >
            New Project
          </h2>

          {/* Name */}
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name"
            className="w-full bg-transparent outline-none py-2.5 px-3 rounded-[10px] border-thin mb-2"
            style={{
              fontSize: 14,
              color: "var(--text-primary)",
              backgroundColor: "var(--bg-secondary)",
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSubmit();
            }}
          />

          {/* Description */}
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (optional)"
            rows={2}
            className="w-full bg-transparent outline-none py-2.5 px-3 rounded-[10px] border-thin mb-3 resize-none"
            style={{
              fontSize: 13,
              color: "var(--text-primary)",
              backgroundColor: "var(--bg-secondary)",
            }}
          />

          {/* Category chips */}
          <div className="flex gap-2 mb-4">
            {CATEGORIES.map((cat) => {
              const isActive = category === cat.value;
              const c = cat.value as LifeArea;
              return (
                <button
                  key={cat.value}
                  onClick={() => setCategory(cat.value)}
                  className="shrink-0 rounded-full px-3 py-1.5 transition-colors"
                  style={{
                    fontSize: 12,
                    fontWeight: isActive ? 600 : 400,
                    backgroundColor: isActive
                      ? `var(--${c}-bg)`
                      : "var(--bg-tertiary)",
                    color: isActive
                      ? `var(--${c}-text)`
                      : "var(--text-secondary)",
                    border: isActive
                      ? `1px solid var(--${c}-border)`
                      : "1px solid transparent",
                  }}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Actions */}
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="flex-1 rounded-[10px] py-2.5 font-medium"
              style={{
                fontSize: 14,
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-primary)",
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSubmit}
              disabled={!name.trim()}
              className="flex-1 rounded-[10px] py-2.5 font-medium transition-opacity"
              style={{
                fontSize: 14,
                backgroundColor: `var(--${category as LifeArea}-border)`,
                color: "#fff",
                opacity: name.trim() ? 1 : 0.4,
              }}
            >
              Create
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
