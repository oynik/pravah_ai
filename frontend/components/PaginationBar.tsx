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

  return (
    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-white/90 px-3 py-2 text-[11px] text-[#0B2545]">
      <span className="font-medium text-slate-600">
        Showing <strong className="text-[#0B2545]">{start}–{end}</strong> of{" "}
        <strong className="text-[#0B2545]">{totalItems}</strong> {label} (max {pageSize}/page)
      </span>

      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-[#0B2545] hover:bg-sky-50 disabled:opacity-40"
          >
            Prev
          </button>
          <span className="px-2 font-mono font-bold text-[#0284C7]">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-[#0B2545] hover:bg-sky-50 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
