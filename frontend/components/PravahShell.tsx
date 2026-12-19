"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api";

export type ShellIconKind =
  | "grid"
  | "pin"
  | "doc"
  | "bolt"
  | "check"
  | "chart"
  | "camera"
  | "map"
  | "search"
  | "clock";

export interface ShellNavItem {
  key: string;
  label: string;
  icon: ShellIconKind;
  badge?: number | null;
}

interface PravahShellProps {
  role: "citizen" | "officer" | "worker";
  portalLabel: string;
  avatarLetter: string;
  navItems: ShellNavItem[];
  activeNavKey: string;
  onSelectNav: (key: string) => void;
  refreshSignal?: number;
  children: React.ReactNode;
}

const PORTALS: { key: "citizen" | "officer" | "worker"; href: string; label: string }[] = [
  { key: "citizen", href: "/citizen", label: "Citizen" },
  { key: "officer", href: "/officer", label: "Officer" },
  { key: "worker", href: "/worker", label: "Worker" },
];

function ShellIcon({ kind, active }: { kind: ShellIconKind; active: boolean }) {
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
    case "camera":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 7a2 2 0 012-2h2l1.2-1.5h3.6L13 5h2a2 2 0 012 2v7a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
          <circle cx="10" cy="10.5" r="2.5" />
        </svg>
      );
    case "map":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 5l5-2 4 2 5-2v12l-5 2-4-2-5 2V5z" />
        </svg>
      );
    case "search":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <circle cx="9" cy="9" r="5" />
          <path strokeLinecap="round" d="M13 13l4 4" />
        </svg>
      );
    case "clock":
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className={cls}>
          <circle cx="10" cy="10" r="7" />
          <path strokeLinecap="round" d="M10 6v4l2.5 1.5" />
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

export default function PravahShell({
  role,
  portalLabel,
  avatarLetter,
  navItems,
  activeNavKey,
  onSelectNav,
  refreshSignal = 0,
  children,
}: PravahShellProps) {
  const [apiState, setApiState] = useState<"checking" | "live" | "offline">("checking");

  useEffect(() => {
    let active = true;
    const ping = () => {
      fetchHealth()
        .then((res) => {
          if (active) setApiState(res.status === "ok" ? "live" : "offline");
        })
        .catch(() => {
          if (active) setApiState("offline");
        });
    };
    ping();
    const timer = setInterval(ping, 12000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refreshSignal]);

  return (
    <div className="flex min-h-screen bg-[#F6FAFF] text-[#0B2545]">
      {/* Left Minimal Water-Tech Rail (Sticky while scrolling) */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between overflow-y-auto border-r border-slate-200/70 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen">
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
          <Link href="/officer" className="mb-7 flex items-center gap-2.5 px-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/pravah-logo.png"
              alt="Pravah AI"
              className="h-9 w-auto object-contain"
            />
          </Link>

          <nav aria-label={`${portalLabel} Navigation`} className="space-y-1">
            {navItems.map((item) => {
              const active = activeNavKey === item.key;
              const badge = item.badge;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectNav(item.key)}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition ${
                    active
                      ? "bg-[#EAF3FF] text-[#0B2545]"
                      : "text-slate-600 hover:bg-slate-50 hover:text-[#0B2545]"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <ShellIcon kind={item.icon} active={active} />
                    <span>{item.label}</span>
                  </span>
                  {badge !== null && badge !== undefined && badge > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        active
                          ? "bg-[#0284C7] text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Switch Portal */}
          <div className="mt-7 border-t border-slate-100 pt-4">
            <div className="mb-2 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Switch Role
            </div>
            <div className="space-y-1">
              {PORTALS.map((p) => {
                const isCurrent = p.key === role;
                return (
                  <Link
                    key={p.key}
                    href={p.href}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                      isCurrent
                        ? "bg-[#F4F8FC] font-bold text-[#0284C7]"
                        : "text-slate-600 hover:bg-slate-50 hover:text-[#0B2545]"
                    }`}
                  >
                    <span>{p.label} Portal</span>
                    <span className="text-[11px] text-slate-400">
                      {isCurrent ? "●" : "↗"}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        <div className="relative z-10 p-6">
          <p className="text-[11px] font-medium leading-relaxed text-slate-400">
            Smart Water.
            <br />
            A Better Tomorrow.
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200/70 bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-2.5">
            <Link href="/officer" className="flex items-center lg:hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/pravah-logo.png"
                alt="Pravah AI"
                className="h-8 w-auto object-contain"
              />
            </Link>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-[#F8FBFF] px-3 py-1 text-xs font-semibold text-[#0B2545]">
              <span className="hidden sm:inline">KDMC • PS20</span>
              <span className="hidden text-slate-400 sm:inline">•</span>
              <span className="text-[#0284C7]">{portalLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Compact Top Role Switcher */}
            <nav
              aria-label="Portal Switcher"
              className="flex items-center gap-0.5 rounded-full border border-slate-200/80 bg-[#F8FBFF] p-0.5"
            >
              {PORTALS.map((p) => {
                const isCurrent = p.key === role;
                return (
                  <Link
                    key={p.key}
                    href={p.href}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition sm:px-3 ${
                      isCurrent
                        ? "bg-[#0B2545] text-white"
                        : "text-slate-600 hover:bg-white hover:text-[#0B2545]"
                    }`}
                  >
                    {p.label}
                  </Link>
                );
              })}
            </nav>

            <div className="hidden items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 sm:inline-flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  apiState === "live"
                    ? "bg-emerald-500"
                    : apiState === "offline"
                      ? "bg-rose-500"
                      : "bg-amber-400 animate-pulse"
                }`}
              />
              <span>
                {apiState === "live"
                  ? "Live"
                  : apiState === "offline"
                    ? "Offline"
                    : "Connecting"}
              </span>
            </div>

            <div
              title={portalLabel}
              className="hidden h-8 w-8 items-center justify-center rounded-full bg-[#EAF3FF] text-xs font-bold text-[#0B2545] sm:flex"
            >
              {avatarLetter}
            </div>
          </div>
        </header>

        {/* Mobile Section Switcher (visible below lg where left rail hides) */}
        <div className="border-b border-slate-200/70 bg-white px-4 py-2 lg:hidden">
          <div className="flex flex-wrap gap-1.5">
            {navItems.map((item) => {
              const active = activeNavKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectNav(item.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-[#0B2545] text-white"
                      : "bg-[#F4F8FC] text-slate-600 hover:bg-[#EAF3FF]"
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge !== null && item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                        active ? "bg-[#0284C7] text-white" : "bg-white text-[#0B2545]"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-4 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
