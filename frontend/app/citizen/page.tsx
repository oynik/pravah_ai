import Navbar from "@/components/Navbar";

export default function CitizenPlaceholderPage() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <Navbar />
      <main className="mx-auto max-w-2xl px-4 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h1 className="text-lg font-bold">Citizen Portal (Phase 5)</h1>
          <p className="mt-2 text-sm text-slate-600">
            Geotagged flood reporting, commuter flood safety map, and ticket progress tracking will be built in Phase 5.
          </p>
        </div>
      </main>
    </div>
  );
}
