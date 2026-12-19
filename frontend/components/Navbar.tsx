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
    <header className="sticky top-0 z-30 border-b border-sky-200/80 bg-white/95 shadow-2xs backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/officer" className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/pravah-logo.png"
              alt="Pravah AI — Detect, Locate, Resolve"
              className="h-10 w-auto object-contain sm:h-11"
            />
          </Link>
          <span className="hidden rounded-full border border-sky-200 bg-[#F0F7FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#0B2545] sm:inline-block">
            KDMC • PS20
          </span>
        </div>

        <nav
          aria-label="Role Switcher"
          className="flex items-center gap-1 rounded-xl border border-sky-200 bg-[#F0F7FF] p-1"
        >
          {ROLES.map((role) => {
            const active = pathname === role.href || pathname?.startsWith(`${role.href}/`);
            return (
              <Link
                key={role.href}
                href={role.href}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all sm:px-4 ${
                  active
                    ? "bg-[#0B2545] text-white shadow-sm ring-1 ring-[#0284C7]/40"
                    : "text-[#0B2545]/75 hover:bg-white hover:text-[#0284C7]"
                }`}
              >
                <span>{role.label}</span>
                <span
                  className={`ml-1.5 hidden text-[10px] font-normal md:inline ${
                    active ? "text-sky-200" : "text-slate-500"
                  }`}
                >
                  {role.subtitle}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 rounded-full border border-sky-200 bg-[#F4F8FC] px-3 py-1 text-xs font-medium text-[#0B2545] lg:flex">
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
