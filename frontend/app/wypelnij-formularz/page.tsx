"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { servicesData } from "@/components/ServiceFormsSection";
import { serviceTheme } from "@/app/utils/serviceTheme";
import { KonsultacjaForm } from "@/components/forms/KonsultacjaForm";
import { EReceptaForm } from "@/components/forms/EReceptaForm";
import { L4Form } from "@/components/forms/L4Form";
import { KontynuacjaForm } from "@/components/forms/KontynuacjaForm";

function WypelnijFormularzInner() {
  const searchParams = useSearchParams();
  const serviceParam = searchParams.get("service") || "Wizyta lekarska ogólna";

  let activeIndex = 0;
  if (serviceParam === "e-Recepta online") activeIndex = 1;
  else if (serviceParam === "L4 online") activeIndex = 2;
  else if (serviceParam === "Kontynuacja leczenia") activeIndex = 3;

  const svc = servicesData[activeIndex];
  const Icon = svc.icon;

  // Kolor naglowka dziedziczymy z uslugi wybranej na stronie glownej (ten sam
  // helper co przy zamowieniach). Dzieki temu np. rozowa "Tabletka dzien po"
  // otwiera rozowy formularz, a nie generyczny zielony. Tytul tez pokazuje
  // faktycznie wybrana usluge, a nie ogolna nazwe formularza.
  const theme = serviceTheme(serviceParam);
  const tytul = (serviceParam && serviceParam.trim()) || svc.label;

  return (
    <div className="min-h-screen bg-[#F8FAFB] flex flex-col">
      <Header />
      <main className="flex-grow pt-5 pb-16 px-4 sm:px-8 xl:px-16 w-full max-w-7xl mx-auto">
        <div className="bg-white rounded-[24px] border border-slate-100 shadow-[0_8px_40px_rgba(0,0,0,0.04)] overflow-hidden">
          <div
            className="px-6 py-5 border-b border-slate-100 flex items-center gap-4"
            style={{ background: `linear-gradient(to right, ${theme.bg}, #f8fafc)` }}
          >
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 shadow-sm"
              style={{ backgroundColor: theme.color }}
            >
              <Icon className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className={`text-lg font-extrabold text-slate-900`}>
                <span style={{ color: theme.color }}>{svc.num}</span> {tytul.toUpperCase()}
              </h3>
              <p className="text-xs text-slate-500 font-semibold mt-0.5">{svc.subtitle}</p>
            </div>
          </div>

          <div className="p-6">
            {activeIndex === 0 && <KonsultacjaForm />}
            {activeIndex === 1 && <EReceptaForm />}
            {activeIndex === 2 && <L4Form />}
            {activeIndex === 3 && <KontynuacjaForm />}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function WypelnijFormularzPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#F8FAFB] flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#DAE9E6] border-t-[#064743] rounded-full animate-spin" />
      </div>
    }>
      <WypelnijFormularzInner />
    </Suspense>
  );
}
