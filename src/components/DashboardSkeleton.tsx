export function DashboardSkeleton() {
  return (
    <div className="flex flex-col pb-4">
      {/* Header skeleton */}
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <div>
          <div className="skeleton" style={{ width: 160, height: 16, marginBottom: 6 }} />
          <div className="skeleton" style={{ width: 120, height: 13 }} />
        </div>
        <div className="skeleton rounded-full" style={{ width: 36, height: 36 }} />
      </div>

      {/* ChatPromptBar skeleton */}
      <div className="px-4 py-1.5">
        <div className="skeleton rounded-[12px]" style={{ width: "100%", height: 44 }} />
      </div>

      {/* Calendar skeleton */}
      <div className="px-4 py-2">
        <div className="skeleton" style={{ width: 50, height: 14, marginBottom: 8 }} />
        <div className="rounded-[12px] border-thin overflow-hidden">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 px-3 py-3"
              style={{
                borderTop: i > 1 ? "0.5px solid var(--border-color)" : undefined,
              }}
            >
              <div className="skeleton" style={{ width: 50, height: 13 }} />
              <div className="flex-1">
                <div className="skeleton" style={{ width: "70%", height: 14 }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Tasks skeleton */}
      <div className="px-4 py-2">
        <div className="flex items-center gap-2 mb-2">
          <div className="skeleton" style={{ width: 40, height: 14 }} />
          <div className="skeleton rounded-full" style={{ width: 24, height: 18 }} />
        </div>
        <div className="flex gap-2 mb-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="skeleton rounded-full"
              style={{ width: 64, height: 28 }}
            />
          ))}
        </div>
        <div className="flex flex-col gap-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="skeleton rounded-[8px]"
              style={{ width: "100%", height: 68 }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
