"use client";

interface PaginationBarProps {
  currentPage: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  label?: string;
}

export const DEFAULT_PAGE_SIZE = 10;

export default function PaginationBar({
  currentPage,
  totalItems,
  pageSize = DEFAULT_PAGE_SIZE,
  onPageChange,
  label = "items",
}: PaginationBarProps) {
  if (totalItems === 0) return null;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  // Build up to 5 compact page numbers centered around safePage
  const maxButtons = 5;
  let winStart = Math.max(1, safePage - 2);
  const winEnd = Math.min(totalPages, winStart + maxButtons - 1);
  if (winEnd - winStart + 1 < maxButtons) {
    winStart = Math.max(1, winEnd - maxButtons + 1);
  }
  const pageNumbers: number[] = [];
  for (let p = winStart; p <= winEnd; p++) pageNumbers.push(p);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-white px-3 py-2 text-[11px] text-[#0B2545] shadow-2xs">
      <span className="font-medium text-slate-600">
        Showing <strong className="text-[#0B2545]">{start}–{end}</strong> of{" "}
        <strong className="text-[#0B2545]">{totalItems}</strong> {label}
      </span>

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-[#0B2545] hover:bg-sky-50 disabled:opacity-40"
        >
          Prev
        </button>

        {pageNumbers.map((num) => (
          <button
            key={num}
            type="button"
            onClick={() => onPageChange(num)}
            className={`min-w-[28px] rounded-lg px-2 py-1 font-mono text-[11px] font-bold transition ${
              num === safePage
                ? "bg-[#0B2545] text-white"
                : "border border-slate-200 bg-[#F8FBFF] text-[#0B2545] hover:bg-sky-50"
            }`}
          >
            {num}
          </button>
        ))}

        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-[#0B2545] hover:bg-sky-50 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
