"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Header from "@/components/Header";
import UstawieniaKonta from "@/components/UstawieniaKonta";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

// Pozycje menu wg makiety klienta. kind: 'real' = dziala na danych,
// 'soon' = sekcja przygotowana, do podpiecia nowej funkcji.
type Kind = "real" | "soon";
interface MenuItem { id: string; icon: string; label: string; kind: Kind; }
const MENU: MenuItem[] = [
  { id: "pulpit", icon: "🏠", label: "Pulpit", kind: "real" },
  { id: "nowe", icon: "🩺", label: "Nowe konsultacje", kind: "real" },
  { id: "historia", icon: "📋", label: "Historia konsultacji", kind: "real" },
  { id: "dzis", icon: "📅", label: "Dzisiejsze konsultacje", kind: "real" },
  { id: "tydzien", icon: "📆", label: "Konsultacje tygodniowe", kind: "real" },
  { id: "miesiac", icon: "🗓️", label: "Konsultacje miesięczne", kind: "real" },
  { id: "erecepty", icon: "💊", label: "E-recepty", kind: "real" },
  { id: "ezla", icon: "📄", label: "e-ZLA", kind: "real" },
  { id: "skierowania", icon: "🧾", label: "Skierowania", kind: "real" },
  { id: "statystyki", icon: "📈", label: "Statystyki", kind: "real" },
  { id: "rozliczenia", icon: "💰", label: "Rozliczenia", kind: "real" },
  { id: "powiadomienia", icon: "🔔", label: "Powiadomienia", kind: "real" },
  { id: "notatnik", icon: "📝", label: "Notatnik / Przypomnienia", kind: "soon" },
  { id: "todo", icon: "📌", label: "Lista zadań (To-do)", kind: "soon" },
  { id: "dostepnosc", icon: "🟢", label: "Dostępność", kind: "real" },
  { id: "profil", icon: "👤", label: "Profil lekarza", kind: "real" },
  { id: "ustawienia", icon: "⚙️", label: "Ustawienia", kind: "soon" },
];

interface Submission {
  id: string;
  submissionType: string;
  status: string;
  submittedAt: string;
  appointmentDate: string | null;
  appointmentTime: string | null;
  isRead: boolean;
  specialization: string | null;
  medicinesCount?: number;
  patient: { firstName: string; lastName: string; pesel: string };
}

const FINISHED = ["completed", "cancelled"];
const zl = (grosze: number) => (grosze / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";

function statusLabel(s: string) {
  return ({ pending: "Oczekująca", reviewed: "W trakcie", completed: "Zrealizowana", cancelled: "Anulowana" } as any)[s] || s;
}
function statusBadge(s: string) {
  return ({
    pending: "bg-yellow-50 text-yellow-700 border-yellow-100",
    reviewed: "bg-blue-50 text-blue-700 border-blue-100",
    completed: "bg-green-50 text-green-700 border-green-100",
    cancelled: "bg-red-50 text-red-700 border-red-100",
  } as any)[s] || "bg-slate-50 text-slate-600 border-slate-100";
}
function typeLabel(t: string) {
  return ({ prescription: "E-recepta", medical_leave: "e-ZLA", consultation: "Konsultacja", treatment_continuation: "Kontynuacja leczenia" } as any)[t] || t;
}
function refDate(s: Submission) {
  return new Date(s.appointmentDate || s.submittedAt);
}
function isToday(d: Date) { const n = new Date(); return d.toDateString() === n.toDateString(); }
function isThisWeek(d: Date) {
  const n = new Date();
  const day = (n.getDay() + 6) % 7; // poniedzialek = 0
  const start = new Date(n); start.setHours(0, 0, 0, 0); start.setDate(n.getDate() - day);
  const end = new Date(start); end.setDate(start.getDate() + 7);
  return d >= start && d < end;
}
function isThisMonth(d: Date) { const n = new Date(); return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear(); }

export default function DoctorPanelPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [subs, setSubs] = useState<Submission[]>([]);
  const [pool, setPool] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState("pulpit");
  const [bio, setBio] = useState("");
  const [savingBio, setSavingBio] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Skierowania
  const [skier, setSkier] = useState<any[]>([]);
  const emptyForm = { type: "do_specjalisty", target: "", patientName: "", submissionId: "", diagnosis: "", notes: "" };
  const [skForm, setSkForm] = useState<any>(emptyForm);
  const [skSaving, setSkSaving] = useState(false);
  const [skErr, setSkErr] = useState<string | null>(null);

  // Rozliczenia
  const [settle, setSettle] = useState<any>(null);

  const notify = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2500); };

  const fetchSkier = async () => {
    try {
      const r = await fetch(`${API_URL}/api/skierowania`, { credentials: "include" });
      const j = await r.json();
      if (j.success) setSkier(j.data || []);
    } catch { /* pomijamy */ }
  };

  const createSkier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSkErr(null);
    if (!skForm.target.trim() || !skForm.patientName.trim()) {
      setSkErr("Uzupełnij pacjenta i cel skierowania.");
      return;
    }
    setSkSaving(true);
    try {
      const r = await fetch(`${API_URL}/api/skierowania`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify(skForm),
      });
      const j = await r.json();
      if (j.success) { setSkForm(emptyForm); notify("Skierowanie wystawione"); fetchSkier(); }
      else setSkErr(j.message || "Nie udało się wystawić skierowania.");
    } catch { setSkErr("Błąd sieci."); }
    finally { setSkSaving(false); }
  };

  const cancelSkier = async (id: string) => {
    if (!confirm("Anulować to skierowanie?")) return;
    try {
      const r = await fetch(`${API_URL}/api/skierowania/${id}/cancel`, { method: "PATCH", credentials: "include" });
      if (r.ok) { notify("Skierowanie anulowane"); fetchSkier(); }
    } catch { /* pomijamy */ }
  };

  useEffect(() => {
    (async () => {
      try {
        const meRes = await fetch(`${API_URL}/api/auth/me`, { credentials: "include" });
        if (!meRes.ok) { router.push("/login"); return; }
        const me = (await meRes.json())?.data?.user;
        if (!me || (me.role !== "doctor" && me.role !== "administrator")) { router.push("/login"); return; }
        setUser(me);

        const [pr, ms, pl, sk, st] = await Promise.all([
          fetch(`${API_URL}/api/doctor/me`, { credentials: "include" }).then(r => r.ok ? r.json() : null).catch(() => null),
          fetch(`${API_URL}/api/doctor/my-submissions`, { credentials: "include" }).then(r => r.ok ? r.json() : null).catch(() => null),
          fetch(`${API_URL}/api/doctor/pool/submissions`, { credentials: "include" }).then(r => r.ok ? r.json() : null).catch(() => null),
          fetch(`${API_URL}/api/skierowania`, { credentials: "include" }).then(r => r.ok ? r.json() : null).catch(() => null),
          fetch(`${API_URL}/api/doctor/settlements`, { credentials: "include" }).then(r => r.ok ? r.json() : null).catch(() => null),
        ]);
        if (pr?.success) { setProfile(pr.data); setBio(pr.data.bio || ""); }
        if (ms?.success) setSubs(ms.data.submissions || []);
        if (pl?.success) setPool(pl.data.submissions || []);
        if (sk?.success) setSkier(sk.data || []);
        if (st?.success) setSettle(st.data);
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  const counts = useMemo(() => {
    const active_ = subs.filter(s => !FINISHED.includes(s.status));
    return {
      nowe: subs.filter(s => s.status === "pending").length,
      wtrakcie: subs.filter(s => s.status === "reviewed").length,
      zakonczoneDzis: subs.filter(s => s.status === "completed" && isToday(new Date(s.submittedAt))).length,
      dzis: subs.filter(s => isToday(refDate(s))).length,
      tydzien: subs.filter(s => isThisWeek(refDate(s))).length,
      miesiac: subs.filter(s => isThisMonth(refDate(s))).length,
      aktywne: active_.length,
      erecepty: subs.filter(s => s.submissionType === "prescription").length,
      ezla: subs.filter(s => s.submissionType === "medical_leave").length,
      nieprzeczytane: subs.filter(s => !s.isRead).length,
    };
  }, [subs]);

  const toggleOnline = async () => {
    if (!profile) return;
    const nowy = !profile.isOnline;
    setProfile({ ...profile, isOnline: nowy });
    try {
      await fetch(`${API_URL}/api/doctor/me`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ isOnline: nowy }),
      });
      notify(nowy ? "Jesteś teraz Online" : "Przełączono na Offline");
    } catch { setProfile({ ...profile, isOnline: !nowy }); }
  };

  const saveBio = async () => {
    setSavingBio(true);
    try {
      const res = await fetch(`${API_URL}/api/doctor/me`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ bio }),
      });
      if (res.ok) { setProfile((p: any) => ({ ...p, bio })); notify("Zapisano profil"); }
    } finally { setSavingBio(false); }
  };

  if (loading) {
    return <div className="min-h-screen bg-slate-50 flex items-center justify-center"><div className="w-10 h-10 border-4 border-slate-200 border-t-[#064743] rounded-full animate-spin" /></div>;
  }

  const activeItem = MENU.find(m => m.id === active)!;

  return (
    <div className="min-h-screen bg-slate-50">
      <Header />
      {toast && (
        <div className="fixed top-24 right-5 z-50 bg-[#064743] text-white px-5 py-3 rounded-lg shadow-lg text-sm font-medium">{toast}</div>
      )}

      <div className="max-w-7xl mx-auto px-4 pt-24 pb-10 flex flex-col md:flex-row gap-6">
        {/* Sidebar */}
        <aside className="md:w-64 flex-shrink-0">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3 md:sticky md:top-24">
            <div className="px-3 py-3 mb-2 border-b border-slate-100">
              <p className="font-bold text-slate-900 leading-tight">{user?.firstName} {user?.lastName}</p>
              <p className="text-xs text-slate-500">Panel lekarza</p>
              <span className={`inline-flex items-center gap-1.5 mt-2 text-xs font-semibold ${profile?.isOnline ? "text-green-600" : "text-slate-400"}`}>
                <span className={`w-2 h-2 rounded-full ${profile?.isOnline ? "bg-green-500" : "bg-slate-300"}`} />
                {profile?.isOnline ? "Online" : "Offline"}
              </span>
            </div>
            <nav className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible">
              {MENU.map(m => {
                const on = m.id === active;
                const badge = m.id === "nowe" ? counts.nowe : m.id === "powiadomienia" ? counts.nieprzeczytane : 0;
                return (
                  <button key={m.id} onClick={() => setActive(m.id)}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition ${on ? "bg-[#064743] text-white" : "text-slate-600 hover:bg-slate-50"}`}>
                    <span aria-hidden>{m.icon}</span>
                    <span className="flex-1 text-left">{m.label}</span>
                    {badge > 0 && <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${on ? "bg-white/20 text-white" : "bg-red-500 text-white"}`}>{badge}</span>}
                    {m.kind === "soon" && <span className={`text-[9px] uppercase tracking-wide ${on ? "text-white/70" : "text-slate-300"}`}>wkrótce</span>}
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Content */}
        <main className="flex-1 min-w-0">
          <div className="mb-5 flex items-center gap-2">
            <span className="text-2xl" aria-hidden>{activeItem.icon}</span>
            <h1 className="text-2xl font-bold text-slate-900">{activeItem.label}</h1>
          </div>

          {active === "pulpit" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Stat n={counts.nowe} label="Nowe konsultacje" color="text-yellow-600" />
                <Stat n={counts.wtrakcie} label="W trakcie" color="text-blue-600" />
                <Stat n={counts.zakonczoneDzis} label="Zakończone dziś" color="text-green-600" />
                <Stat n={counts.aktywne} label="Aktywne łącznie" color="text-[#064743]" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Stat n={counts.dzis} label="Dzisiejsze konsultacje" color="text-[#064743]" />
                <Stat n={counts.tydzien} label="W tym tygodniu" color="text-[#064743]" />
                <Stat n={counts.miesiac} label="W tym miesiącu" color="text-[#064743]" />
              </div>
              <SubList title="Najnowsze zgłoszenia" items={subs.slice(0, 6)} />
            </div>
          )}

          {active === "nowe" && <SubList items={subs.filter(s => !FINISHED.includes(s.status))} pool={pool} onPool empty="Brak nowych konsultacji." />}
          {active === "historia" && <SubList items={subs.filter(s => FINISHED.includes(s.status))} empty="Brak zakończonych konsultacji." />}
          {active === "dzis" && <SubList items={subs.filter(s => isToday(refDate(s)))} empty="Brak konsultacji na dziś." />}
          {active === "tydzien" && <SubList items={subs.filter(s => isThisWeek(refDate(s)))} empty="Brak konsultacji w tym tygodniu." />}
          {active === "miesiac" && <SubList items={subs.filter(s => isThisMonth(refDate(s)))} empty="Brak konsultacji w tym miesiącu." />}
          {active === "erecepty" && <SubList items={subs.filter(s => s.submissionType === "prescription")} empty="Brak zgłoszeń e-recept." />}
          {active === "ezla" && <SubList items={subs.filter(s => s.submissionType === "medical_leave")} empty="Brak zgłoszeń e-ZLA." />}

          {active === "skierowania" && (
            <div className="space-y-6">
              {/* Formularz wystawienia */}
              <form onSubmit={createSkier} className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-4">
                <h3 className="font-bold text-slate-900">Wystaw skierowanie</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Rodzaj</label>
                    <select value={skForm.type} onChange={e => setSkForm({ ...skForm, type: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#064743] focus:bg-white">
                      <option value="do_specjalisty">Do specjalisty</option>
                      <option value="na_badania">Na badania</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                      {skForm.type === "na_badania" ? "Zakres badań" : "Specjalista"}
                    </label>
                    <input value={skForm.target} onChange={e => setSkForm({ ...skForm, target: e.target.value })}
                      placeholder={skForm.type === "na_badania" ? "np. Morfologia, TSH, USG jamy brzusznej" : "np. Kardiolog"}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#064743] focus:bg-white" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Pacjent</label>
                    <input value={skForm.patientName} onChange={e => setSkForm({ ...skForm, patientName: e.target.value })}
                      placeholder="Imię i nazwisko"
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#064743] focus:bg-white" />
                    {subs.length > 0 && (
                      <select
                        onChange={e => {
                          const s = subs.find(x => x.id === e.target.value);
                          if (s) setSkForm((f: any) => ({ ...f, submissionId: s.id, patientName: `${s.patient?.firstName || ""} ${s.patient?.lastName || ""}`.trim() }));
                        }}
                        defaultValue=""
                        className="w-full mt-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-500 focus:outline-none">
                        <option value="">…lub wybierz z moich konsultacji</option>
                        {subs.map(s => <option key={s.id} value={s.id}>{s.patient?.firstName} {s.patient?.lastName} · {typeLabel(s.submissionType)}</option>)}
                      </select>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Rozpoznanie (opcjonalnie)</label>
                    <input value={skForm.diagnosis} onChange={e => setSkForm({ ...skForm, diagnosis: e.target.value })}
                      placeholder="np. Nadciśnienie tętnicze (I10)"
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#064743] focus:bg-white" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Uwagi (opcjonalnie)</label>
                  <textarea value={skForm.notes} onChange={e => setSkForm({ ...skForm, notes: e.target.value })} rows={2}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#064743] focus:bg-white" />
                </div>
                {skErr && <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{skErr}</div>}
                <button type="submit" disabled={skSaving}
                  className="px-5 py-2.5 bg-[#064743] hover:bg-[#053734] text-white rounded-lg text-sm font-semibold transition disabled:opacity-50">
                  {skSaving ? "Wystawianie..." : "Wystaw skierowanie"}
                </button>
              </form>

              {/* Lista wystawionych */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-100 font-bold text-slate-900 text-sm">Wystawione skierowania ({skier.length})</div>
                {skier.length === 0 ? (
                  <div className="text-center py-10 text-sm text-slate-500">Brak wystawionych skierowań.</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {skier.map(s => (
                      <div key={s.id} className={`p-4 flex items-start justify-between gap-4 ${s.status === "anulowane" ? "opacity-60" : ""}`}>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${s.type === "na_badania" ? "bg-blue-50 text-blue-700 border-blue-100" : "bg-purple-50 text-purple-700 border-purple-100"}`}>{s.typeLabel}</span>
                            <span className="font-semibold text-slate-900 text-sm">{s.target}</span>
                            {s.status === "anulowane" && <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">ANULOWANE</span>}
                          </div>
                          <p className="text-sm text-slate-700 mt-0.5">Pacjent: <span className="font-medium">{s.patientName}</span></p>
                          {s.diagnosis && <p className="text-xs text-slate-500">Rozpoznanie: {s.diagnosis}</p>}
                          {s.notes && <p className="text-xs text-slate-500">Uwagi: {s.notes}</p>}
                          <p className="text-xs text-slate-400 mt-0.5">{new Date(s.createdAt).toLocaleString("pl-PL")}</p>
                        </div>
                        {s.status !== "anulowane" && (
                          <button onClick={() => cancelSkier(s.id)} className="text-xs text-red-600 hover:underline whitespace-nowrap">Anuluj</button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {active === "rozliczenia" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <StatMoney label="Bieżący miesiąc" grosze={settle?.summary?.thisMonth?.earningGrosze ?? 0} sub={`${settle?.summary?.thisMonth?.count ?? 0} konsultacji`} />
                <StatMoney label="Poprzedni miesiąc" grosze={settle?.summary?.lastMonth?.earningGrosze ?? 0} sub={`${settle?.summary?.lastMonth?.count ?? 0} konsultacji`} />
                <StatMoney label="Łącznie" grosze={settle?.summary?.total?.earningGrosze ?? 0} sub={`${settle?.summary?.total?.count ?? 0} konsultacji`} />
              </div>
              <p className="text-sm text-slate-600">
                Twój udział: <strong>{settle?.sharePercent ?? 60}%</strong> wartości każdej opłaconej konsultacji. Kwoty netto do wypłaty; rozliczenie poza systemem (księgowość).
              </p>
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-100 font-bold text-slate-900 text-sm">Rozliczone konsultacje</div>
                {!settle || settle.list.length === 0 ? (
                  <div className="text-center py-10 px-6">
                    <p className="text-sm text-slate-500">Brak rozliczonych konsultacji.</p>
                    <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">Rozliczenia naliczają się z <strong>opłaconych</strong> konsultacji. Płatności online (Stripe) są obecnie wyłączone — rozliczenia ruszą automatycznie po ich włączeniu.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="text-left px-4 py-2 font-medium">Data</th>
                          <th className="text-left px-4 py-2 font-medium">Typ</th>
                          <th className="text-right px-4 py-2 font-medium">Wartość brutto</th>
                          <th className="text-right px-4 py-2 font-medium">Twój udział</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {settle.list.map((r: any) => (
                          <tr key={r.id} className="hover:bg-slate-50/50">
                            <td className="px-4 py-2 text-slate-600">{new Date(r.date).toLocaleDateString("pl-PL")}</td>
                            <td className="px-4 py-2">{typeLabel(r.type)}</td>
                            <td className="px-4 py-2 text-right text-slate-600">{zl(r.grossGrosze)}</td>
                            <td className="px-4 py-2 text-right font-semibold text-[#064743]">{zl(r.earningGrosze)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {active === "statystyki" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Stat n={counts.erecepty} label="E-recepty" color="text-purple-600" />
                <Stat n={counts.ezla} label="e-ZLA" color="text-rose-600" />
                <Stat n={counts.miesiac} label="W tym miesiącu" color="text-[#064743]" />
                <Stat n={subs.length} label="Wszystkie zgłoszenia" color="text-slate-700" />
              </div>
              <Placeholder icon="📈" title="Rozszerzone statystyki — wkrótce" desc="Wykresy w czasie, średni czas realizacji, skuteczność i porównania okresów." />
            </div>
          )}

          {active === "powiadomienia" && (
            <div className="space-y-3">
              {subs.filter(s => !s.isRead).length === 0 ? (
                <Placeholder icon="🔔" title="Brak nowych powiadomień" desc="Tu pojawią się nowe konsultacje, zbliżające się terminy i komunikaty administratora." />
              ) : subs.filter(s => !s.isRead).slice(0, 20).map(s => (
                <div key={s.id} className="bg-white rounded-xl border border-slate-200/80 p-4 flex items-center gap-3">
                  <span className="text-xl">🩺</span>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-slate-800">Nowa konsultacja oczekuje na realizację — {typeLabel(s.submissionType)}</p>
                    <p className="text-xs text-slate-500">{s.patient?.firstName} {s.patient?.lastName} · {new Date(s.submittedAt).toLocaleString("pl-PL")}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {active === "dostepnosc" && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 max-w-lg">
              <p className="text-sm text-slate-600 mb-4">Ustaw, czy aktualnie przyjmujesz konsultacje. Offline oznacza, że nowe zgłoszenia nie będą do Ciebie kierowane.</p>
              <button onClick={toggleOnline}
                className={`inline-flex items-center gap-3 px-5 py-3 rounded-xl font-semibold transition ${profile?.isOnline ? "bg-green-50 text-green-700 border border-green-200" : "bg-slate-100 text-slate-500 border border-slate-200"}`}>
                <span className={`w-3 h-3 rounded-full ${profile?.isOnline ? "bg-green-500" : "bg-slate-400"}`} />
                {profile?.isOnline ? "Jesteś Online — kliknij, aby przejść w Offline" : "Jesteś Offline — kliknij, aby przejść w Online"}
              </button>
            </div>
          )}

          {active === "profil" && profile && (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 max-w-2xl space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <Field label="Imię i nazwisko" value={`${profile.userId?.firstName || ""} ${profile.userId?.lastName || ""}`} />
                <Field label="E-mail" value={profile.userId?.email || "—"} />
                <Field label="Specjalizacje" value={(profile.specializations || []).join(", ") || "—"} />
                <Field label="Dostępność" value={profile.availabilityType === "scheduled" ? "Wg grafiku" : "Całodobowo (24/7)"} />
                <Field label="Limit aktywnych pacjentów" value={String(profile.maxActivePatients ?? "—")} />
                <Field label="Telefon do połączeń (VoIP)" value={profile.hasVoipPhone ? "Ustawiony ✓" : "Brak"} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Bio / opis</label>
                <textarea value={bio} onChange={e => setBio(e.target.value)} rows={4}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#064743] focus:bg-white transition" />
                <button onClick={saveBio} disabled={savingBio}
                  className="mt-2 px-4 py-2 bg-[#064743] hover:bg-[#053734] text-white rounded-lg text-sm font-semibold transition disabled:opacity-50">
                  {savingBio ? "Zapisywanie..." : "Zapisz profil"}
                </button>
              </div>
              <p className="text-xs text-slate-400">Specjalizacje i grafik pochodzą z ProAssist / administratora i są tu tylko do wglądu.</p>
            </div>
          )}

          {active === "ustawienia" && (
            <UstawieniaKonta />
          )}
          {activeItem.kind === "soon" && active !== "ustawienia" && (
            <Placeholder
              icon={activeItem.icon}
              title={`${activeItem.label} — wkrótce`}
              desc={
                active === "skierowania" ? "Wystawianie i lista skierowań na badania i do specjalistów." :
                active === "rozliczenia" ? "Podsumowanie wynagrodzeń za zrealizowane konsultacje i historia rozliczeń." :
                active === "notatnik" ? "Notatki, przypinanie ważnych, przypomnienia z datą i godziną, archiwum." :
                active === "todo" ? "Lista zadań: uzupełnić dokumentację, zmienić godziny dostępności, sprawdzić rozliczenie." :
                "Ta sekcja jest przygotowana i zostanie podpięta w kolejnym kroku."
              }
            />
          )}
        </main>
      </div>
    </div>
  );

  // --- pomocnicze komponenty ---
  function SubList({ title, items, empty, pool, onPool }: { title?: string; items: Submission[]; empty?: string; pool?: Submission[]; onPool?: boolean }) {
    const wszystkie = onPool ? [...items] : items;
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {title && <div className="px-5 py-3 border-b border-slate-100 font-bold text-slate-900 text-sm">{title}</div>}
        {onPool && pool && pool.length > 0 && (
          <div className="px-5 py-2 bg-orange-50 text-xs text-orange-700 border-b border-orange-100">
            W koszyku ogólnym czeka {pool.length} zgłoszeń — przejmij je w panelu /admin.
          </div>
        )}
        {wszystkie.length === 0 ? (
          <div className="text-center py-12 text-sm text-slate-500">{empty || "Brak pozycji."}</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {wszystkie.map(s => (
              <div key={s.id} className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50/50">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-900 text-sm">{typeLabel(s.submissionType)}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadge(s.status)}`}>{statusLabel(s.status)}</span>
                    {!s.isRead && <span className="px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-800 text-[10px] font-bold">NOWE</span>}
                  </div>
                  <p className="text-sm text-slate-700 mt-0.5 truncate">{s.patient?.firstName} {s.patient?.lastName} <span className="text-slate-400">· {s.patient?.pesel}</span></p>
                  <p className="text-xs text-slate-400">
                    {new Date(s.submittedAt).toLocaleDateString("pl-PL")}
                    {s.appointmentDate && ` · termin: ${new Date(s.appointmentDate).toLocaleDateString("pl-PL")}${s.appointmentTime ? " " + s.appointmentTime : ""}`}
                    {s.specialization && ` · ${s.specialization}`}
                  </p>
                </div>
                <a href={`/admin/submissions/${s.id}`} className="text-xs font-semibold text-[#064743] hover:underline whitespace-nowrap">Szczegóły →</a>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
}

function Stat({ n, label, color }: { n: number; label: string; color: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
      <p className={`text-3xl font-bold leading-none ${color}`}>{n}</p>
      <p className="text-xs text-slate-500 mt-2">{label}</p>
    </div>
  );
}
function StatMoney({ label, grosze, sub }: { label: string; grosze: number; sub: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-2xl font-bold text-[#064743] mt-1">{zl(grosze)}</p>
      <p className="text-xs text-slate-400 mt-1">{sub}</p>
    </div>
  );
}
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">{label}</p>
      <p className="text-slate-800 mt-0.5">{value}</p>
    </div>
  );
}
function Placeholder({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center">
      <div className="text-4xl mb-3" aria-hidden>{icon}</div>
      <h3 className="font-bold text-slate-800">{title}</h3>
      <p className="text-sm text-slate-500 max-w-md mx-auto mt-1.5">{desc}</p>
    </div>
  );
}
