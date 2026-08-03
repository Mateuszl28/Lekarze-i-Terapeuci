"use client";

import React, { useEffect, useState } from "react";
import { generateStaffEmail } from "@/app/utils/staffEmail";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

interface Placowka { id: string; name: string; type: string; isActive: boolean; commissionRate: number; obrotMiesiac?: number; }
interface Przedstawiciel { id: string; name: string; email?: string; isActive: boolean; commissionRate: number | null; placowki: Placowka[]; obrotWlasny?: number; prognozowanyPrzychod?: number; }
interface Dyrektor {
  id: string; name: string; email?: string; isActive: boolean; commissionRate: number | null;
  przedstawiciele: Przedstawiciel[]; aktywniPrzedstawiciele: number;
  obrotWlasny?: number; stawkaProwizji?: number; prognozowanyPrzychod?: number;
}

const pct = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(2).replace(/\.00$/, "")}%`);
const zl = (grosze?: number) => ((grosze ?? 0) / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
// Kazdy dyrektor ma inny kolor naglowka karty.
const KOLORY_DYR = ["#064743", "#5b21b6", "#9a3412", "#155e75", "#9f1239", "#166534", "#3730a3", "#854d0e"];
const kolorDyr = (i: number) => KOLORY_DYR[i % KOLORY_DYR.length];
const inpCls = "w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-[#064743]";
const lblCls = "block text-xs font-medium text-gray-500 mb-1";

export default function AdminSalesStructure() {
  const [dyrektorzy, setDyrektorzy] = useState<Dyrektor[]>([]);
  const [osieroceni, setOsieroceni] = useState<Przedstawiciel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modal, setModal] = useState<null | "handlowiec" | "partner">(null);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const emptyH = { firstName: "", lastName: "", email: "", phone: "", password: "", level: "director", parentId: "", commissionRate: "0.35" };
  const emptyP = { name: "", type: "apteka", nip: "", address: "", acquiredBy: "" };
  const [hForm, setHForm] = useState<any>(emptyH);
  const [pForm, setPForm] = useState<any>(emptyP);
  // Dopoki admin nie ruszy pola e-mail, generujemy je automatycznie z imienia
  // i nazwiska (x.nazwisko@lekarzeiterapeuci.pl). Po recznej edycji zostawiamy.
  const [emailReczny, setEmailReczny] = useState(false);

  // Rola strukturalna: admin dodaje wprost; dyrektor składa wnioski; przedstawiciel tylko podgląd.
  const [role, setRole] = useState<{ isAdmin: boolean; level: string | null }>({ isAdmin: false, level: null });
  const [requests, setRequests] = useState<any[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    try {
      const [tree, rol, reqs] = await Promise.all([
        fetch(`${API_URL}/api/sales-structure/tree`, { credentials: "include" }).then(r => r.json()).catch(() => null),
        fetch(`${API_URL}/api/sales-structure/my-structure-role`, { credentials: "include" }).then(r => r.json()).catch(() => null),
        fetch(`${API_URL}/api/sales-structure/requests`, { credentials: "include" }).then(r => r.json()).catch(() => null),
      ]);
      if (tree?.success) { setDyrektorzy(tree.data.dyrektorzy || []); setOsieroceni(tree.data.osieroceni || []); setError(null); }
      else setError(tree?.message || "Błąd ładowania struktury");
      if (rol?.success) setRole(rol.data);
      if (reqs?.success) setRequests(reqs.data || []);
    } catch { setError("Błąd sieci"); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  // Admin dodaje wprost; kazdy handlowiec (dyrektor i przedstawiciel) moze zglosic
  // dodanie handlowca i placowki (wniosek -> zatwierdza admin) - i nic wiecej.
  const canAdd = role.isAdmin || role.level != null;
  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(null), 4000); };

  const approveReq = async (id: string) => {
    const res = await fetch(`${API_URL}/api/sales-structure/requests/${id}/approve`, { method: "POST", credentials: "include" });
    const j = await res.json();
    flash(j.message || (j.success ? "Zatwierdzono." : "Błąd."));
    load();
  };
  const rejectReq = async (id: string) => {
    if (!confirm("Odrzucić ten wniosek?")) return;
    await fetch(`${API_URL}/api/sales-structure/requests/${id}/reject`, { method: "POST", credentials: "include" });
    flash("Wniosek odrzucony."); load();
  };

  const wszyscyPrzedstawiciele = dyrektorzy.flatMap(d => d.przedstawiciele.map(p => ({ id: p.id, name: p.name })));

  const addHandlowiec = async (e: React.FormEvent) => {
    e.preventDefault(); setFormErr(null);
    if (!hForm.firstName.trim() || !hForm.lastName.trim() || !hForm.email.trim() || String(hForm.password).length < 6) {
      setFormErr("Uzupełnij imię, nazwisko, e-mail i hasło (min. 6 znaków)."); return;
    }
    if (hForm.level === "representative" && !hForm.parentId) { setFormErr("Wybierz dyrektora dla przedstawiciela."); return; }
    setSaving(true);
    try {
      const body: any = { firstName: hForm.firstName, lastName: hForm.lastName, email: hForm.email, phone: hForm.phone, password: hForm.password, level: hForm.level };
      if (hForm.level === "representative") { body.parentId = hForm.parentId; body.commissionRate = parseFloat(hForm.commissionRate) / 100; }
      const isReq = !role.isAdmin;
      const url = isReq ? `${API_URL}/api/sales-structure/requests` : `${API_URL}/api/sales-structure/members-with-account`;
      const payload = isReq ? { kind: "member", data: body } : body;
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.success) { setModal(null); setHForm(emptyH); setEmailReczny(false); flash(isReq ? "Wniosek wysłany — czeka na zatwierdzenie administratora." : "Handlowiec dodany."); load(); }
      else setFormErr(json.message || "Nie udało się dodać.");
    } catch { setFormErr("Błąd sieci."); } finally { setSaving(false); }
  };

  const addPartner = async (e: React.FormEvent) => {
    e.preventDefault(); setFormErr(null);
    if (!pForm.name.trim() || !pForm.acquiredBy) { setFormErr("Podaj nazwę i wybierz handlowca (przedstawiciela)."); return; }
    setSaving(true);
    try {
      const data = { name: pForm.name, type: pForm.type, nip: pForm.nip || null, address: pForm.address || null, acquiredBy: pForm.acquiredBy };
      const isReq = !role.isAdmin;
      const url = isReq ? `${API_URL}/api/sales-structure/requests` : `${API_URL}/api/sales-structure/placowki`;
      const payload = isReq ? { kind: "placowka", data } : data;
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(payload) });
      const json = await res.json();
      if (json.success) { setModal(null); setPForm(emptyP); flash(isReq ? "Wniosek wysłany — czeka na zatwierdzenie administratora." : "Partner dodany."); load(); }
      else setFormErr(json.message || "Nie udało się dodać.");
    } catch { setFormErr("Błąd sieci."); } finally { setSaving(false); }
  };

  if (loading) return <div className="flex justify-center py-16"><div className="w-8 h-8 border-4 border-[#DAE9E6] border-t-[#064743] rounded-full animate-spin" /></div>;
  if (error) return <div className="bg-red-50 text-red-700 p-4 rounded-lg">{error}</div>;

  const liczbaHandlowcow = dyrektorzy.length + dyrektorzy.reduce((a, d) => a + d.przedstawiciele.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Struktura handlowa ({liczbaHandlowcow} osób)</h2>
          {!role.isAdmin && role.level != null && <p className="text-xs text-amber-600 mt-1">Możesz zgłosić dodanie handlowca i placówki — dodanie zatwierdza administrator.</p>}
        </div>
        {canAdd && (
          <div className="flex gap-2">
            <button onClick={() => { setFormErr(null); setModal("handlowiec"); }} className="px-4 py-2 bg-[#064743] text-white rounded-lg hover:bg-[#1A5D54] text-sm font-medium">{role.isAdmin ? "+ Dodaj handlowca" : "+ Zgłoś handlowca"}</button>
            <button onClick={() => { setFormErr(null); setModal("partner"); }} className="px-4 py-2 bg-white border border-[#064743] text-[#064743] rounded-lg hover:bg-[#DAE9E6]/30 text-sm font-medium">{role.isAdmin ? "+ Dodaj partnera" : "+ Zgłoś partnera"}</button>
          </div>
        )}
      </div>

      {notice && <div className="rounded-lg bg-[#E8F3F1] border border-[#BBE5C8] px-4 py-2.5 text-sm text-[#0b3d38]">{notice}</div>}

      {requests.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100 font-semibold text-gray-800 text-sm">{role.isAdmin ? `Wnioski do zatwierdzenia (${requests.filter(r => r.status === "pending").length})` : "Twoje wnioski"}</div>
          <div className="divide-y divide-gray-100">
            {requests.map(r => {
              const opis = r.kind === "member"
                ? `${r.data?.firstName || ""} ${r.data?.lastName || ""} — ${r.data?.level === "director" ? "dyrektor" : "handlowiec"}`
                : `${r.data?.name || ""} (${r.data?.type || "placówka"})`;
              return (
                <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <span className="font-medium text-gray-900">{r.kind === "member" ? "Osoba" : "Partner"}:</span> {opis}
                    <span className="block text-xs text-gray-400">zgłosił: {r.requestedByName || "—"} · {new Date(r.createdAt).toLocaleString("pl-PL")}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {r.status === "pending" ? (
                      role.isAdmin ? (
                        <>
                          <button onClick={() => approveReq(r.id)} className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700">Zatwierdź</button>
                          <button onClick={() => rejectReq(r.id)} className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-medium hover:bg-red-100">Odrzuć</button>
                        </>
                      ) : <span className="text-xs font-medium text-amber-600">oczekuje</span>
                    ) : (
                      <span className={`text-xs font-medium ${r.status === "approved" ? "text-green-600" : "text-gray-400"}`}>{r.status === "approved" ? "zatwierdzony" : "odrzucony"}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {modal === "handlowiec" && (
        <Modal title="Dodaj handlowca" onClose={() => setModal(null)}>
          <form onSubmit={addHandlowiec} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lblCls}>Poziom</label>
                <select className={inpCls} value={hForm.level} onChange={e => setHForm({ ...hForm, level: e.target.value })}>
                  <option value="director">Dyrektor</option>
                  <option value="representative">Przedstawiciel (handlowiec)</option>
                </select>
              </div>
              {hForm.level === "representative" && (
                <div><label className={lblCls}>Przełożony (dyrektor)</label>
                  <select className={inpCls} value={hForm.parentId} onChange={e => setHForm({ ...hForm, parentId: e.target.value })}>
                    <option value="">— wybierz —</option>
                    {dyrektorzy.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              )}
              <div><label className={lblCls}>Imię</label><input className={inpCls} value={hForm.firstName} onChange={e => { const firstName = e.target.value; setHForm((prev: any) => ({ ...prev, firstName, email: emailReczny ? prev.email : generateStaffEmail(firstName, prev.lastName) })); }} /></div>
              <div><label className={lblCls}>Nazwisko</label><input className={inpCls} value={hForm.lastName} onChange={e => { const lastName = e.target.value; setHForm((prev: any) => ({ ...prev, lastName, email: emailReczny ? prev.email : generateStaffEmail(prev.firstName, lastName) })); }} /></div>
              <div><label className={lblCls}>E-mail (login)</label><input type="email" className={inpCls} value={hForm.email} onChange={e => { setEmailReczny(true); setHForm({ ...hForm, email: e.target.value }); }} placeholder="np. a.nowak@lekarzeiterapeuci.pl" /><p className="text-[11px] text-gray-400 mt-1">Generowany automatycznie: pierwsza litera imienia . nazwisko @lekarzeiterapeuci.pl</p></div>
              <div><label className={lblCls}>Telefon</label><input className={inpCls} value={hForm.phone} onChange={e => setHForm({ ...hForm, phone: e.target.value })} /></div>
              <div><label className={lblCls}>Hasło (min. 6)</label><input type="text" className={inpCls} value={hForm.password} onChange={e => setHForm({ ...hForm, password: e.target.value })} /></div>
              {hForm.level === "representative" && (
                <div><label className={lblCls}>Prowizja dyr. (%) 0,25–0,5</label><input className={inpCls} value={hForm.commissionRate} onChange={e => setHForm({ ...hForm, commissionRate: e.target.value })} placeholder="0.35" /></div>
              )}
            </div>
            {formErr && <p className="text-sm text-red-600">{formErr}</p>}
            <button type="submit" disabled={saving} className="w-full py-2 bg-[#064743] text-white rounded-lg hover:bg-[#1A5D54] text-sm font-medium disabled:opacity-50">{saving ? "Dodawanie..." : "Dodaj handlowca"}</button>
          </form>
        </Modal>
      )}

      {modal === "partner" && (
        <Modal title="Dodaj partnera (placówkę)" onClose={() => setModal(null)}>
          <form onSubmit={addPartner} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2"><label className={lblCls}>Nazwa</label><input className={inpCls} value={pForm.name} onChange={e => setPForm({ ...pForm, name: e.target.value })} placeholder="np. Apteka Pod Orłem" /></div>
              <div><label className={lblCls}>Typ</label>
                <select className={inpCls} value={pForm.type} onChange={e => setPForm({ ...pForm, type: e.target.value })}>
                  <option value="apteka">Apteka</option><option value="stacja">Stacja</option><option value="sklep">Sklep</option><option value="firma">Firma</option><option value="przychodnia">Przychodnia</option>
                </select>
              </div>
              <div><label className={lblCls}>NIP</label><input className={inpCls} value={pForm.nip} onChange={e => setPForm({ ...pForm, nip: e.target.value })} /></div>
              <div className="col-span-2"><label className={lblCls}>Adres</label><input className={inpCls} value={pForm.address} onChange={e => setPForm({ ...pForm, address: e.target.value })} /></div>
              <div className="col-span-2"><label className={lblCls}>Handlowiec (pozyskujący)</label>
                <select className={inpCls} value={pForm.acquiredBy} onChange={e => setPForm({ ...pForm, acquiredBy: e.target.value })}>
                  <option value="">— wybierz przedstawiciela —</option>
                  {wszyscyPrzedstawiciele.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                {wszyscyPrzedstawiciele.length === 0 && <p className="text-xs text-amber-600 mt-1">Najpierw dodaj przedstawiciela — placówkę pozyskuje handlowiec (poziom 2).</p>}
              </div>
            </div>
            {formErr && <p className="text-sm text-red-600">{formErr}</p>}
            <button type="submit" disabled={saving} className="w-full py-2 bg-[#064743] text-white rounded-lg hover:bg-[#1A5D54] text-sm font-medium disabled:opacity-50">{saving ? "Dodawanie..." : "Dodaj partnera"}</button>
          </form>
        </Modal>
      )}

      {/* Progi prowizyjne - legenda */}
      <div className="bg-white rounded-xl shadow-sm p-5 border border-gray-100">
        <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Progi i stawki prowizyjne</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          <div className="p-3 rounded-lg bg-[#F4FAF9] border border-[#DAE9E6]">
            <p className="font-semibold text-[#064743]">Przedstawiciel — własne placówki</p>
            <p className="text-gray-600 mt-1">Progresywnie od obrotu własnego (placówki + własne kody rabatowe): do 150 000 zł → 4%, 150 001–500 000 → 6%, powyżej 500 000 → 8%.</p>
          </div>
          <div className="p-3 rounded-lg bg-[#F4FAF9] border border-[#DAE9E6]">
            <p className="font-semibold text-[#064743]">Dyrektor — zespół handlowców</p>
            <p className="text-gray-600 mt-1">Progresywnie od obrotu zespołu: do 150 000 zł → 1%, 150 001–600 000 → 1,5%, powyżej 600 000 → 2%. Placówka (partner) dodatkowo 5%.</p>
          </div>
          <div className="p-3 rounded-lg bg-[#F4FAF9] border border-[#DAE9E6]">
            <p className="font-semibold text-[#064743]">Placówka</p>
            <p className="text-gray-600 mt-1">5% od własnego obrotu netto.</p>
          </div>
        </div>
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 mt-3">
          ⚠️ Obrót własny i prognozowany przychód liczone są z <strong>opłaconych</strong> zamówień w bieżącym miesiącu, po użytym kodzie rabatowym: kod przypisany do placówki liczy się placówce, pozostałe — handlowcowi, który kod wystawił.
        </p>
      </div>

      {/* Dyrektorzy */}
      {dyrektorzy.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm p-8 text-center text-gray-500">Brak dyrektorów w strukturze.</div>
      ) : dyrektorzy.map((d, i) => {
        return (
          <div key={d.id} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            {/* Naglowek dyrektora + progi */}
            <div className="p-5 text-white" style={{ backgroundColor: kolorDyr(i) }}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded">Dyrektor</span>
                    <h3 className="font-bold text-lg">{d.name}</h3>
                    {!d.isActive && <span className="text-xs bg-red-500/80 px-2 py-0.5 rounded">nieaktywny</span>}
                  </div>
                  <p className="text-sm text-white/70">{d.email}</p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
                <ProgKafel
                  label="Aktywni przedstawiciele"
                  value={String(d.aktywniPrzedstawiciele)}
                  ok={null}
                  info=""
                />
                <ProgKafel
                  label="Obrót sieci własnej"
                  value={zl(d.obrotWlasny)}
                  ok={null}
                  info="obrót zespołu w tym miesiącu"
                />
                <ProgKafel
                  label="Prognozowany przychód"
                  value={zl(d.prognozowanyPrzychod)}
                  ok={null}
                  info={`1/1,5/2% od obrotu zespołu · efekt. ${pct(d.stawkaProwizji ?? null)}`}
                />
              </div>
            </div>

            {/* Przedstawiciele */}
            <div className="p-5">
              {d.przedstawiciele.length === 0 ? (
                <p className="text-sm text-gray-400">Brak przypisanych przedstawicieli.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-500 border-b border-gray-100">
                        <th className="py-2 pr-3 font-medium">Handlowiec (przedstawiciel)</th>
                        <th className="py-2 px-3 font-medium text-right">Obrót własny (mies.)</th>
                        <th className="py-2 px-3 font-medium text-right">Prognozowany przychód</th>
                        <th className="py-2 px-3 font-medium">Placówki</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {d.przedstawiciele.map((p) => {
                        return (
                          <tr key={p.id} className="hover:bg-gray-50/50 align-top">
                            <td className="py-2.5 pr-3">
                              <div className="font-medium text-gray-900">{p.name}</div>
                              <div className="text-xs text-gray-400">{p.email}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right text-gray-900">{zl(p.obrotWlasny)}</td>
                            <td className="py-2.5 px-3 text-right font-medium text-[#0b5f58]">{zl(p.prognozowanyPrzychod)}<span className="block text-[10px] text-gray-400 font-normal">4/6/8% od placówek</span></td>
                            <td className="py-2.5 px-3">
                              {p.placowki.length === 0 ? <span className="text-gray-400">0</span> : (
                                <div className="space-y-0.5">
                                  {p.placowki.map(pl => (
                                    <div key={pl.id} className="text-gray-700">
                                      {pl.name} <span className="text-gray-400">· {pl.type} · {pct(pl.commissionRate)}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {p.isActive
                                ? <span className="inline-flex items-center gap-1 text-green-700 bg-green-50 border border-green-100 px-2 py-0.5 rounded-full text-xs font-medium">aktywny</span>
                                : <span className="inline-flex items-center gap-1 text-gray-500 bg-gray-50 border border-gray-100 px-2 py-0.5 rounded-full text-xs font-medium">nieaktywny</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })}

      {osieroceni.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800">
          <strong>Przedstawiciele bez dyrektora ({osieroceni.length}):</strong> {osieroceni.map(o => o.name).join(", ")} — wymagają przypisania.
        </div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full max-h-[88vh] overflow-y-auto p-6" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 text-xl" aria-label="Zamknij">&times;</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ProgKafel({ label, value, ok, info }: { label: string; value: string; ok: boolean | null; info: string }) {
  const kolor = ok === true ? "bg-green-400/20 border-green-300/40" : ok === false ? "bg-red-400/20 border-red-300/40" : "bg-white/10 border-white/20";
  const ikona = ok === true ? "✓" : ok === false ? "✕" : "—";
  return (
    <div className={`rounded-lg border px-3 py-2 ${kolor}`}>
      <p className="text-[11px] uppercase tracking-wide text-white/70">{label}</p>
      <p className="text-lg font-bold leading-tight mt-0.5">{value} <span className="text-sm font-normal">{ikona}</span></p>
      <p className="text-[11px] text-white/70">{info}</p>
    </div>
  );
}
