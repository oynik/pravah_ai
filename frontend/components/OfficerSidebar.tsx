"use client";

import Link from "next/link";

export type OfficerSection =
  | "dashboard"
  | "locations"
  | "reports"
  | "priority"
  | "tasks"
  | "analytics";

interface OfficerSidebarProps {
  activeSection: OfficerSection;
  onSelectSection: (section: OfficerSection) => void;
  counts: {
    locations: number;
    reports: number;
    priority: number;
    tasks: number;
  };
}

const NAV_ITEMS: {
  key: OfficerSection;
  label: string;
  badgeKey?: "locations" | "reports" | "priority" | "tasks";
  icon: "grid" | "pin" | "doc" | "bolt" | "check" | "chart";
}[] = [
  { key: "dashboard", label: "Dashboard", icon: "grid" },
  { key: "locations", label: "Locations", badgeKey: "locations", icon: "pin" },
  { key: "reports", label: "Reports", badgeKey: "reports", icon: "doc" },
  { key: "priority", label: "Priority Zones", badgeKey: "priority", icon: "bolt" },
  { key: "tasks", label: "Crew Tasks", badgeKey: "tasks", icon: "check" },
  { key: "analytics", label: "Analytics", icon: "chart" },
];

function NavIcon({ kind, active }: { kind: string; active: boolean }) {
  const cls = active ? "h-4 w-4 text-[#0284C7]" : "h-4 w-4 text-slate-400";
  switch (kind) {
    case "grid":
      return (
        <svg viewBox="0 0 20 20" fill="currentColor" className={cls}>
          <path d="M3 4a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1V4zm8 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V4zM3 12a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1v-4zm8 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z" />
        </svg>
      );
    case "pin":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M10 17s6-4.35 6-9a6 6 0 10-12 0c0 4.65 6 9 6 9z" />
          <circle cx="10" cy="8" r="2" />
        </svg>
      );
    case "doc":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 3h6l4 4v10a1 1 0 01-1 1H5a1 1 0 01-1-1V4a1 1 0 011-1h1zm2 8h4m-4 3h4" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M11 2L4 11h5l-1 7 8-9h-5l0-7z" />
        </svg>
      );
    case "check":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 10.5l4 4 8-9" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 16V9m6 7V5m6 11v-4" />
        </svg>
      );
  }
}

export default function OfficerSidebar({
  activeSection,
  onSelectSection,
  counts,
}: OfficerSidebarProps) {
  return (
    <aside className="relative hidden w-60 shrink-0 flex-col justify-between overflow-hidden border-r border-slate-200/70 bg-white lg:flex">
      {/* Subtle decorative water wave at bottom */}
      <svg
        aria-hidden="true"
        viewBox="0 0 240 120"
        className="pointer-events-none absolute bottom-0 left-0 w-full text-[#EFF6FF]"
        preserveAspectRatio="none"
      >
        <path
          fill="currentColor"
          d="M0,45 C60,15 140,85 240,35 L240,120 L0,120 Z"
        />
      </svg>

      <div className="relative z-10 p-5">
        {/* Centered Drop Brand Logo matching reference */}
        <Link href="/officer" className="mb-7 flex items-center gap-2.5 px-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/pravah-logo.png"
            alt="Pravah AI"
            className="h-9 w-auto object-contain"
          />
        </Link>

        {/* Primary Branch Navigation */}
        <nav aria-label="Officer Command Navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = activeSection === item.key;
            const badgeVal = item.badgeKey ? counts[item.badgeKey] : null;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectSection(item.key)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition ${
                  active
                    ? "bg-[#EAF3FF] text-[#0B2545]"
                    : "text-slate-600 hover:bg-slate-50 hover:text-[#0B2545]"
                }`}
              >
                <span className="flex items-center gap-3">
                  <NavIcon kind={item.icon} active={active} />
                  <span>{item.label}</span>
                </span>
                {badgeVal !== null && badgeVal > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active
                        ? "bg-[#0284C7] text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {badgeVal}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Portal Switchers */}
        <div className="mt-7 border-t border-slate-100 pt-4">
          <div className="mb-2 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Field Portals
          </div>
          <div className="space-y-1">
            <Link
              href="/citizen"
              className="flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-[#0284C7]"
            >
              <span>Citizen App</span>
              <span className="text-[11px] text-slate-400">↗</span>
            </Link>
            <Link
              href="/worker"
              className="flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-[#0284C7]"
            >
              <span>Worker Field Ops</span>
              <span className="text-[11px] text-slate-400">↗</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom Tagline matching mockup */}
      <div className="relative z-10 p-6">
        <p className="text-[11px] font-medium leading-relaxed text-slate-400">
          Smart Water.
          <br />
          A Better Tomorrow.
        </p>
      </div>
    </aside>
  );
}
