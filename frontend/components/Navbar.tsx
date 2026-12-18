"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api";

const ROLES = [
  { href: "/citizen", label: "Citizen", subtitle: "Report & Track" },
  { href: "/officer", label: "Officer", subtitle: "GIS Command" },
  { href: "/worker", label: "Worker", subtitle: "Field Ops" },
];

export default function Navbar() {
  const pathname = usePathname();
  const [apiState, setApiState] = useState<"checking" | "online" | "offline">("checking");

  useEffect(() => {
    let mounted = true;
    fetchHealth()
      .then((res) => {
        if (mounted) {
          setApiState(res.status === "ok" ? "online" : "offline");
        }
      })
      .catch(() => {
        if (mounted) setApiState("offline");
      });
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-5 w-5 text-sky-400"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 3C8.5 7.5 6 10.7 6 14a6 6 0 0 0 12 0c0-3.3-2.5-6.5-6-11z"
              />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-[#0F172A]">
                Pravah AI
              </span>
              <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 sm:inline-block">
                KDMC • PS20
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Predictive Urban Waterlogging &amp; Drainage Intelligence
            </p>
          </div>
        </div>

        <nav
          aria-label="Role Switcher"
          className="flex items-center gap-1 rounded-xl border border-slate-200 bg-[#F8FAFC] p-1"
        >
          {ROLES.map((role) => {
            const active = pathname === role.href || pathname?.startsWith(`${role.href}/`);
            return (
              <Link
                key={role.href}
                href={role.href}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all sm:px-4 ${
                  active
                    ? "bg-[#0F172A] text-white shadow-sm"
                    : "text-slate-600 hover:bg-white hover:text-[#0F172A]"
                }`}
              >
                <span>{role.label}</span>
                <span
                  className={`ml-1.5 hidden text-[10px] font-normal md:inline ${
                    active ? "text-slate-300" : "text-slate-400"
                  }`}
                >
                  {role.subtitle}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 lg:flex">
          <span
            className={`h-2 w-2 rounded-full ${
              apiState === "online"
                ? "bg-emerald-500"
                : apiState === "offline"
                  ? "bg-red-500"
                  : "bg-amber-400 animate-pulse"
            }`}
          />
          <span>
            {apiState === "online"
              ? "FastAPI + ML Ready"
              : apiState === "offline"
                ? "API Connecting..."
                : "Checking API..."}
          </span>
        </div>
      </div>
    </header>
  );
}
