export const KDMC_CREWS: string[] = [
  "Ward A (Kalyan West) — Desilting Crew 1",
  "Ward A (Kalyan West) — Jetting Suction Unit",
  "Ward B (Kalyan East) — Desilting Crew 2",
  "Ward B (Kalyan East) — Nallah Rapid Squad",
  "Ward C (Dombivli West) — Creek & Culvert Crew",
  "Ward D (Dombivli East) — MIDC Rapid Response",
  "Ward E (Shahad & Ambivli) — Underpass Unit",
  "KDMC Central — Emergency Heavy Vacuum Truck",
];

export function recommendCrewForWard(ward: string, priorityTier: string): string {
  const w = ward.toLowerCase();
  const urgent = priorityTier === "CRITICAL";
  if (w.includes("ward a") || w.includes("kalyan west")) {
    return urgent
      ? "Ward A (Kalyan West) — Jetting Suction Unit"
      : "Ward A (Kalyan West) — Desilting Crew 1";
  }
  if (w.includes("ward b") || w.includes("kalyan east")) {
    return urgent
      ? "Ward B (Kalyan East) — Nallah Rapid Squad"
      : "Ward B (Kalyan East) — Desilting Crew 2";
  }
  if (w.includes("ward c") || w.includes("dombivli west")) {
    return "Ward C (Dombivli West) — Creek & Culvert Crew";
  }
  if (w.includes("ward d") || w.includes("dombivli east")) {
    return "Ward D (Dombivli East) — MIDC Rapid Response";
  }
  if (w.includes("ward e") || w.includes("shahad") || w.includes("ambivli")) {
    return "Ward E (Shahad & Ambivli) — Underpass Unit";
  }
  return urgent
    ? "KDMC Central — Emergency Heavy Vacuum Truck"
    : "Ward A (Kalyan West) — Desilting Crew 1";
}
