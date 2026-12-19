"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api";

interface MobilePortalHeaderProps {
  role: "citizen" | "worker";
  subtitle: string;
}

const PORTALS: { key: "citizen" | "officer" | "worker"; href: string; label: string }[] = [
  { key: "citizen", href: "/citizen", label: "Citizen" },
  { key: "officer", href: "/officer", label: "Officer" },
  { key: "worker", href: "/worker", label: "Worker" },
];

export default function MobilePortalHeader({
  role,
  subtitle,
}: MobilePortalHeaderProps) {
  const [online, setOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const ping = () => {
      fetchHealth()
        .then((res) => {
          if (active) setOnline(res.status === "ok");
        })
        .catch(() => {
          if (active) setOnline(false);
        });
    };
    ping();
    const timer = setInterval(ping, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-2 px-4">
        <div className="flex items-center gap-2">
          <Link href={role === "citizen" ? "/citizen" : "/worker"} className="flex items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/pravah-logo.png"
              alt="Pravah AI"
              className="h-8 w-auto object-contain"
            />
          </Link>
          <span className="hidden rounded-full bg-[#EAF3FF] px-2 py-0.5 text-[10px] font-bold text-[#0284C7] sm:inline">
            {subtitle}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <nav
            aria-label="Switch App"
            className="flex items-center gap-0.5 rounded-full border border-slate-200/80 bg-[#F8FBFF] p-0.5"
          >
            {PORTALS.map((p) => {
              const active = p.key === role;
              return (
                <Link
                  key={p.key}
                  href={p.href}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "bg-[#0B2545] text-white"
                      : "text-slate-600 hover:bg-white hover:text-[#0B2545]"
                  }`}
                >
                  {p.label}
                </Link>
              );
            })}
          </nav>

          <span
            title={online ? "Server Online" : "Connecting..."}
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              online === true
                ? "bg-emerald-500"
                : online === false
                  ? "bg-rose-500"
                  : "bg-amber-400 animate-pulse"
            }`}
          />
        </div>
      </div>
    </header>
  );
}
