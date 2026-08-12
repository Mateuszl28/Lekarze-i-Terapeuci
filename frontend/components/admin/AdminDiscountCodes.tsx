"use client";

import { useState, useEffect, Fragment } from "react";
import { Loader2, Plus, Trash2, Edit2, Check, X, User, Users, Infinity as InfinityIcon } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

type DiscountType = "percentage" | "amount";
type UsageType = "single" | "multi" | "per_user_single";

interface Redemption {
  email: string | null;
  amountOff: number;
  redeemedAt: string;
}

interface DiscountCode {
  _id: string;
  code: string;
  type: DiscountType;
  value: number;
  usageCount: number;
  maxUses: number | null;
  usageType: UsageType;
  assignedToEmail: string | null;
  validFrom: string | null;
  validUntil: string | null;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  redemptions?: Redemption[];
  isActive: boolean;
  approved?: boolean;
  salesOwner?: string | null;
  createdAt: string;
}

interface Handlowiec {
  id: string;
  name: string;
}

const USAGE_TYPE_LABELS: Record<UsageType, string> = {
  single: "Jednorazowy",
  multi: "Wielokrotny",
  per_user_single: "Raz na osobę",
};

// Wartosci kwotowe backend przechowuje w groszach, panel operuje na zlotowkach.
const groszeToZl = (g: number | null | undefined) =>
  g === null || g === undefined ? "" : String(g / 100);

const formatValue = (c: DiscountCode) =>
  c.type === "percentage" ? `${c.value}%` : `${(c.value / 100).toFixed(2)} zł`;

const emptyForm = {
  code: "",
  bulkCount: 1,
  type: "percentage" as DiscountType,
  value: "" as number | "",
  maxUses: "" as number | "",
  usageType: "multi" as UsageType,
  assignedToEmail: "",
  salesOwner: "",
  validUntil: "",
  maxDiscountAmount: "" as number | "",
  minOrderAmount: "" as number | "",
};

export default function AdminDiscountCodes({ isAdmin = false }: { isAdmin?: boolean }) {
  const [codes, setCodes] = useState<DiscountCode[]>([]);
  const [handlowcy, setHandlowcy] = useState<Handlowiec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [submitLoading, setSubmitLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedPool, setExpandedPool] = useState<string | null>(null);

  const copyCodes = (arr: DiscountCode[]) => {
    navigator.clipboard?.writeText(arr.map((c) => c.code).join("\n")).catch(() => {});
    setNotice(`Skopiowano ${arr.length} ${arr.length === 1 ? "kod" : "kodów"} do schowka.`);
    setTimeout(() => setNotice(null), 2500);
  };
  const togglePool = async (arr: DiscountCode[], activate: boolean) => {
    await Promise.all(
      arr.filter((c) => c.isActive !== activate).map((c) =>
        fetch(`${API_URL}/api/discounts/${c._id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ isActive: activate }) }).catch(() => null)
      )
    );
    setCodes((prev) => prev.map((c) => (arr.some((a) => a._id === c._id) ? { ...c, isActive: activate } : c)));
  };
  const deletePool = async (arr: DiscountCode[]) => {
    const usuwalne = arr.filter((c) => c.usageCount === 0);
    if (!usuwalne.length) { setNotice("Kody w tej puli były używane — można je tylko dezaktywować."); setTimeout(() => setNotice(null), 3000); return; }
    if (!confirm(`Usunąć pulę? Zostanie usuniętych ${usuwalne.length} z ${arr.length} kodów (używane pomijamy).`)) return;
    await Promise.all(usuwalne.map((c) => fetch(`${API_URL}/api/discounts/${c._id}`, { method: "DELETE", credentials: "include" }).catch(() => null)));
    const usuniete = new Set(usuwalne.map((c) => c._id));
    setCodes((prev) => prev.filter((c) => !usuniete.has(c._id)));
  };
  const approveCode = async (id: string, approve: boolean) => {
    await fetch(`${API_URL}/api/discounts/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ approved: approve }) }).catch(() => null);
    setCodes((prev) => prev.map((c) => (c._id === id ? { ...c, approved: approve } : c)));
  };
  const approvePool = async (arr: DiscountCode[]) => {
    const pend = arr.filter((c) => c.approved === false);
    await Promise.all(pend.map((c) => fetch(`${API_URL}/api/discounts/${c._id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ approved: true }) }).catch(() => null)));
    setCodes((prev) => prev.map((c) => (arr.some((a) => a._id === c._id) ? { ...c, approved: true } : c)));
  };

  const isEditing = editingId !== null;
  const isBulk = !isEditing && form.bulkCount > 1;

  const fetchCodes = async () => {
    try {
      const res = await fetch(`${API_URL}/api/discounts`, { credentials: "include" });
      const data = await res.json();
      if (data.success) setCodes(data.data);
      else setError(data.message || "Błąd podczas pobierania kodów");
    } catch {
      setError("Błąd połączenia z serwerem");
    } finally {
      setLoading(false);
    }
  };

  // Lista handlowców do wyboru właściciela kodu. Tylko administrator przypisuje
  // właściciela, więc handlowcowi nie pobieramy jej wcale.
  const fetchHandlowcy = async () => {
    if (!isAdmin) return;
    try {
      const res = await fetch(`${API_URL}/api/sales-structure/members`, { credentials: "include" });
      const data = await res.json();
      if (!data.success) return;
      const lista = (data.data || [])
        .filter((m: any) => m.user?._id)
        .map((m: any) => ({
          id: m.user._id,
          name: `${m.user.firstName} ${m.user.lastName}` +
            (m.level === "director" ? " (dyrektor)" : " (przedstawiciel)"),
        }));
      setHandlowcy(lista);
    } catch { /* brak listy nie blokuje formularza */ }
  };

  useEffect(() => { fetchCodes(); fetchHandlowcy(); }, []);

  const resetForm = () => {
    setForm({ ...emptyForm });
    setEditingId(null);
    setShowForm(false);
  };

  const startEdit = (c: DiscountCode) => {
    setForm({
      code: c.code,
      bulkCount: 1,
      type: c.type,
      value: c.type === "amount" ? c.value / 100 : c.value,
      maxUses: c.maxUses ?? "",
      salesOwner: c.salesOwner || "",
      usageType: c.usageType,
      assignedToEmail: c.assignedToEmail || "",
      validUntil: c.validUntil ? c.validUntil.slice(0, 10) : "",
      maxDiscountAmount: c.maxDiscountAmount !== null ? Number(groszeToZl(c.maxDiscountAmount)) : "",
      minOrderAmount: c.minOrderAmount ? Number(groszeToZl(c.minOrderAmount)) : "",
    });
    setEditingId(c._id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code || form.value === "") return;
    setSubmitLoading(true);
    setNotice(null);

    const body = {
      type: form.type,
      value: Number(form.value),
      maxUses: form.maxUses === "" ? null : Number(form.maxUses),
      usageType: form.usageType,
      assignedToEmail: form.assignedToEmail.trim() || null,
      validUntil: form.validUntil || null,
      maxDiscountAmount: form.maxDiscountAmount === "" ? null : Number(form.maxDiscountAmount),
      minOrderAmount: form.minOrderAmount === "" ? null : Number(form.minOrderAmount),
      isActive: true,
      // Właściciela kodu ustawia wyłącznie administrator; backend i tak pominie
      // to pole od handlowca, ale nie ma powodu go wysyłać.
      ...(isAdmin ? { salesOwner: form.salesOwner || null } : {}),
    };

    try {
      let res: Response;
      if (isEditing) {
        res = await fetch(`${API_URL}/api/discounts/${editingId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ ...body, code: form.code }),
        });
      } else if (isBulk) {
        res = await fetch(`${API_URL}/api/discounts/bulk`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ ...body, prefix: form.code, count: form.bulkCount }),
        });
      } else {
        res = await fetch(`${API_URL}/api/discounts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ ...body, code: form.code }),
        });
      }

      const data = await res.json();
      if (!data.success) {
        // Komunikat z backendu jest konkretny (np. przekroczony zakres wartości),
        // więc pokazujemy go wprost zamiast ogólnego "Błąd".
        alert(data.message || "Nie udało się zapisać kodu");
        return;
      }

      if (isEditing) {
        setCodes(codes.map(c => (c._id === editingId ? data.data : c)));
        setNotice("Kod został zaktualizowany.");
      } else {
        setCodes([...(Array.isArray(data.data) ? data.data : [data.data]), ...codes]);
        setNotice(data.message || "Kod został dodany.");
      }
      resetForm();
    } catch {
      alert("Błąd połączenia z serwerem");
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Czy na pewno chcesz usunąć ten kod rabatowy?")) return;
    try {
      const res = await fetch(`${API_URL}/api/discounts/${id}`, { method: "DELETE", credentials: "include" });
      const data = await res.json();
      if (data.success) {
        setCodes(codes.filter(c => c._id !== id));
      } else {
        // Kody już wykorzystane są chronione przed usunięciem po stronie serwera.
        alert(data.message || "Błąd podczas usuwania kodu");
      }
    } catch {
      alert("Błąd sieci");
    }
  };

  const handleToggleActive = async (id: string, currentActive: boolean) => {
    try {
      const res = await fetch(`${API_URL}/api/discounts/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ isActive: !currentActive }),
      });
      const data = await res.json();
      if (data.success) setCodes(codes.map(c => (c._id === id ? { ...c, isActive: !currentActive } : c)));
      else alert(data.message || "Błąd podczas aktualizacji kodu");
    } catch {
      alert("Błąd sieci");
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center p-12"><Loader2 className="w-8 h-8 animate-spin text-[#064743]" /></div>;
  }

  const inputClass = "w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:border-[#064743] focus:ring-1 focus:ring-[#064743] outline-none";
  const labelClass = "block text-xs font-semibold text-gray-600 mb-1";

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center bg-white p-6 rounded-xl shadow-sm">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Kody rabatowe</h2>
          <p className="text-sm text-gray-500 mt-1">Zarządzaj zniżkami dla pacjentów</p>
        </div>
        <button
          onClick={() => (showForm ? resetForm() : setShowForm(true))}
          className="flex items-center gap-2 bg-[#064743] hover:bg-[#147A60] text-white px-4 py-2 rounded-lg font-medium transition-colors"
        >
          {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showForm ? "Anuluj" : "Dodaj nowy kod"}
        </button>
      </div>

      {notice && (
        <div className="bg-green-50 text-green-800 p-3 rounded-xl border border-green-200 text-sm flex justify-between items-center">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {showForm && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">
            {isEditing ? `Edycja kodu ${form.code}` : "Nowy kod rabatowy"}
          </h3>
          <form onSubmit={handleSubmit} className="space-y-5">

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className={labelClass}>
                  {isBulk ? "Prefiks kodu" : "Kod"} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text" required value={form.code}
                  onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder={isBulk ? "np. ZIMA" : "np. ZIMA2026"}
                  className={inputClass}
                />
              </div>

              {!isEditing && (
                <div>
                  <label className={labelClass}>Liczba kodów</label>
                  <input
                    type="number" min="1" max="1000" value={form.bulkCount}
                    onChange={e => setForm({ ...form, bulkCount: Number(e.target.value) })}
                    className={inputClass}
                  />
                  {isBulk && <p className="text-[11px] text-gray-400 mt-1">Kody powstaną jako {form.code || "PREFIKS"}-XXXXXXXX</p>}
                </div>
              )}

              <div>
                <label className={labelClass}>Typ zniżki <span className="text-red-500">*</span></label>
                <select
                  value={form.type}
                  onChange={e => setForm({ ...form, type: e.target.value as DiscountType })}
                  className={inputClass}
                >
                  <option value="percentage">Procentowa (%)</option>
                  <option value="amount">Kwotowa (zł)</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>
                  Wartość <span className="text-red-500">*</span>
                  <span className="font-normal text-gray-400 ml-1">
                    {form.type === "percentage" ? "(1-100)" : "(w zł)"}
                  </span>
                </label>
                <input
                  type="number" required min={form.type === "percentage" ? 1 : 0.01}
                  max={form.type === "percentage" ? 100 : undefined}
                  step={form.type === "percentage" ? 1 : 0.01}
                  value={form.value}
                  onChange={e => setForm({ ...form, value: e.target.value === "" ? "" : Number(e.target.value) })}
                  placeholder={form.type === "percentage" ? "np. 15" : "np. 20"}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="border-t border-gray-100 pt-5 grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className={labelClass}>Sposób wykorzystania</label>
                <select
                  value={form.usageType}
                  onChange={e => setForm({ ...form, usageType: e.target.value as UsageType })}
                  className={inputClass}
                >
                  <option value="multi">Wielokrotny</option>
                  <option value="single">Jednorazowy</option>
                  <option value="per_user_single">Raz na osobę</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>
                  Limit użyć
                  <span className="font-normal text-gray-400 ml-1">(puste = bez limitu)</span>
                </label>
                <input
                  type="number" min="1" value={form.maxUses}
                  disabled={form.usageType === "single"}
                  onChange={e => setForm({ ...form, maxUses: e.target.value ? Number(e.target.value) : "" })}
                  placeholder={form.usageType === "single" ? "1 (jednorazowy)" : "np. 100"}
                  className={`${inputClass} disabled:bg-gray-50 disabled:text-gray-400`}
                />
              </div>

              {isAdmin && (
                <div>
                  <label className={labelClass}>
                    Właściciel — handlowiec
                    <span className="font-normal text-gray-400 ml-1">(opcjonalnie)</span>
                  </label>
                  <select
                    value={form.salesOwner}
                    onChange={e => setForm({ ...form, salesOwner: e.target.value })}
                    className={`${inputClass} bg-white`}
                  >
                    <option value="">— brak (kod firmowy) —</option>
                    {handlowcy.map(h => (
                      <option key={h.id} value={h.id}>{h.name}</option>
                    ))}
                  </select>
                  <p className="text-[11px] text-gray-500 mt-1">
                    Handlowiec zobaczy ten kod u siebie, a obrót z niego wliczy mu się do prowizji.
                    <strong className="text-gray-700"> Nie ogranicza, kto może kodu użyć</strong> — klienci z zewnątrz nadal mogą.
                  </p>
                </div>
              )}

              <div>
                <label className={labelClass}>
                  Ogranicz użycie do osoby
                  <span className="font-normal text-gray-400 ml-1">(e-mail, opcjonalnie)</span>
                </label>
                <input
                  type="email" value={form.assignedToEmail}
                  onChange={e => setForm({ ...form, assignedToEmail: e.target.value })}
                  placeholder="jan.kowalski@example.com"
                  className={inputClass}
                  disabled={isBulk}
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Rabat imienny: kodu użyje <strong className="text-gray-700">tylko ta osoba</strong>.
                  Do wydania kodu handlowcowi na rozdawanie klientom użyj pola powyżej.
                </p>
                {isBulk && <p className="text-[11px] text-gray-400 mt-1">Niedostępne dla kodów masowych</p>}
              </div>

              <div>
                <label className={labelClass}>
                  Ważny do
                  <span className="font-normal text-gray-400 ml-1">(opcjonalnie)</span>
                </label>
                <input
                  type="date" value={form.validUntil}
                  onChange={e => setForm({ ...form, validUntil: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {form.type === "percentage" && (
                <div>
                  <label className={labelClass}>
                    Maks. kwota rabatu
                    <span className="font-normal text-gray-400 ml-1">(zł, opcjonalnie)</span>
                  </label>
                  <input
                    type="number" min="0" step="0.01" value={form.maxDiscountAmount}
                    onChange={e => setForm({ ...form, maxDiscountAmount: e.target.value === "" ? "" : Number(e.target.value) })}
                    placeholder="np. 50"
                    className={inputClass}
                  />
                </div>
              )}
              <div>
                <label className={labelClass}>
                  Min. wartość zamówienia
                  <span className="font-normal text-gray-400 ml-1">(zł, opcjonalnie)</span>
                </label>
                <input
                  type="number" min="0" step="0.01" value={form.minOrderAmount}
                  onChange={e => setForm({ ...form, minOrderAmount: e.target.value === "" ? "" : Number(e.target.value) })}
                  placeholder="np. 100"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="submit" disabled={submitLoading}
                className="bg-[#064743] hover:bg-[#147A60] text-white px-6 py-2 rounded-lg font-medium transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                {submitLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                {isEditing ? "Zapisz zmiany" : isBulk ? `Wygeneruj ${form.bulkCount} kodów` : "Dodaj kod"}
              </button>
              <button type="button" onClick={resetForm} className="px-6 py-2 rounded-lg font-medium text-gray-600 hover:bg-gray-100">
                Anuluj
              </button>
            </div>
          </form>
        </div>
      )}

      {error ? (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl border border-red-200">{error}</div>
      ) : codes.length === 0 ? (
        <div className="bg-white p-12 rounded-xl shadow-sm text-center">
          <p className="text-gray-500">Brak kodów rabatowych. Kliknij „Dodaj nowy kod”, aby utworzyć pierwszy.</p>
        </div>
      ) : (() => {
        // Kody bulk (PREFIKS-XXXXXXXX) grupujemy w pule; resztę pokazujemy jako pojedyncze.
        const BULK = /^(.+)-[A-Z0-9]{8}$/;
        const mapa = new Map<string, DiscountCode[]>();
        const single: DiscountCode[] = [];
        for (const c of codes) {
          const m = c.code.match(BULK);
          if (m) { const k = m[1]; if (!mapa.has(k)) mapa.set(k, []); mapa.get(k)!.push(c); }
          else single.push(c);
        }
        const pule = [...mapa.entries()];
        return (
          <div className="space-y-6">
            {pule.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Pule kodów ({pule.length})</h3>
                {pule.map(([prefix, arr]) => {
                  const uzyte = arr.reduce((s, c) => s + c.usageCount, 0);
                  const aktywne = arr.filter((c) => c.isActive).length;
                  const oczek = arr.filter((c) => c.approved === false).length;
                  const rozw = expandedPool === prefix;
                  return (
                    <div key={prefix} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
                      <div className="p-4 flex flex-wrap items-center gap-x-5 gap-y-2 cursor-pointer hover:bg-gray-50/50" onClick={() => setExpandedPool(rozw ? null : prefix)}>
                        <div className="flex items-center gap-2">
                          <span className="text-gray-400">{rozw ? "▾" : "▸"}</span>
                          <span className="font-mono font-bold text-gray-900">{prefix}-∗</span>
                          <span className="px-2 py-0.5 bg-[#DAE9E6] text-[#064743] rounded-full text-xs font-semibold">{arr.length} kodów</span>
                          {oczek > 0 && <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full text-xs font-semibold">{oczek} do zatwierdzenia</span>}
                        </div>
                        <div className="text-sm text-gray-600">Zniżka: <span className="font-medium text-gray-900">{formatValue(arr[0])}</span></div>
                        <div className="text-sm text-gray-600">Wykorzystane: <span className="font-medium text-gray-900">{uzyte}</span></div>
                        <div className="text-sm text-gray-600">Aktywne: <span className={`font-medium ${aktywne ? "text-green-700" : "text-gray-400"}`}>{aktywne}/{arr.length}</span></div>
                        <div className="ml-auto flex items-center gap-2 flex-wrap" onClick={(e) => e.stopPropagation()}>
                          {isAdmin && oczek > 0 && <button onClick={() => approvePool(arr)} className="text-xs px-2.5 py-1.5 bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium">Zatwierdź pulę</button>}
                          <button onClick={() => copyCodes(arr)} className="text-xs px-2.5 py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">Kopiuj kody</button>
                          <button onClick={() => togglePool(arr, aktywne < arr.length)} className="text-xs px-2.5 py-1.5 border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50">{aktywne < arr.length ? "Aktywuj" : "Dezaktywuj"}</button>
                          {isAdmin && <button onClick={() => deletePool(arr)} className="text-xs px-2.5 py-1.5 border border-red-200 text-red-600 rounded-lg hover:bg-red-50">Usuń pulę</button>}
                        </div>
                      </div>
                      {rozw && (
                        <div className="border-t border-gray-100 max-h-72 overflow-y-auto divide-y divide-gray-50">
                          {arr.map((c) => {
                            const limit = c.usageType === "single" ? 1 : c.maxUses;
                            return (
                              <div key={c._id} className="px-4 py-2 flex items-center gap-3 text-sm">
                                <span className="font-mono text-gray-800 flex-1 truncate">{c.code}</span>
                                {c.approved === false && <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded font-semibold">oczekuje</span>}
                                <button onClick={() => copyCodes([c])} className="text-xs text-gray-400 hover:text-gray-700">kopiuj</button>
                                <span className="text-xs text-gray-500 w-16 text-right">{c.usageCount}/{limit ?? "∞"}</span>
                                {isAdmin && c.approved === false && <button onClick={() => approveCode(c._id, true)} className="text-xs text-green-700 hover:underline">zatwierdź</button>}
                                <button onClick={() => handleToggleActive(c._id, c.isActive)} className={`text-xs px-2 py-0.5 rounded-full ${c.isActive ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}`}>{c.isActive ? "aktywny" : "wyłączony"}</button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {single.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Pojedyncze kody ({single.length})</h3>
                <div className="bg-white rounded-xl shadow-sm overflow-hidden border border-gray-100">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase font-semibold text-gray-600">
                        <tr>
                          <th className="px-6 py-4">Kod</th>
                          <th className="px-6 py-4">Zniżka</th>
                          <th className="px-6 py-4">Rodzaj</th>
                          <th className="px-6 py-4">Użycie / właściciel</th>
                          <th className="px-6 py-4">Użycia</th>
                          <th className="px-6 py-4">Ważność</th>
                          <th className="px-6 py-4">Status</th>
                          <th className="px-6 py-4 text-right">Akcje</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {single.map((code) => {
                  const expired = code.validUntil ? new Date(code.validUntil) < new Date() : false;
                  const limit = code.usageType === "single" ? 1 : code.maxUses;
                  const exhausted = limit !== null && limit !== undefined && code.usageCount >= limit;
                  return (
                    <Fragment key={code._id}>
                      <tr className="hover:bg-gray-50/50 transition-colors">
                        <td className="px-6 py-4 font-mono font-bold text-gray-900">{code.code}{code.approved === false && <span className="ml-2 text-[10px] px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded font-semibold align-middle">oczekuje</span>}</td>
                        <td className="px-6 py-4 font-medium text-gray-900">{formatValue(code)}</td>
                        <td className="px-6 py-4 text-gray-600 text-xs">{USAGE_TYPE_LABELS[code.usageType] || code.usageType}</td>
                        <td className="px-6 py-4 text-xs">
                          {code.assignedToEmail ? (
                            <span className="inline-flex items-center gap-1 text-indigo-700" title={code.assignedToEmail}>
                              <User className="w-3 h-3" />
                              <span className="max-w-[140px] truncate">{code.assignedToEmail}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-gray-400"><Users className="w-3 h-3" /> Otwarty</span>
                          )}
                          {/* Właściciel to inna rzecz niż ograniczenie użycia - kod może
                              być jednocześnie otwarty dla wszystkich i należeć do handlowca. */}
                          {code.salesOwner && (
                            <div className="mt-0.5 text-[11px] text-emerald-700 truncate max-w-[160px]">
                              {handlowcy.find(h => h.id === code.salesOwner)?.name || "handlowiec"}
                            </div>
                          )}
                        </td>
                        <td className="px-6 py-4 text-gray-600">
                          <button
                            onClick={() => setExpandedId(expandedId === code._id ? null : code._id)}
                            className="hover:underline disabled:no-underline"
                            disabled={!code.usageCount}
                          >
                            <span className={`font-semibold ${exhausted ? "text-red-600" : "text-gray-900"}`}>{code.usageCount}</span>
                            <span className="text-gray-400"> / {limit ?? "∞"}</span>
                          </button>
                        </td>
                        <td className="px-6 py-4 text-xs">
                          {code.validUntil ? (
                            <span className={expired ? "text-red-600 font-medium" : "text-gray-600"}>
                              {new Date(code.validUntil).toLocaleDateString("pl-PL")}
                              {expired && " (minęła)"}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-gray-400"><InfinityIcon className="w-3 h-3" /> bezterminowo</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <button
                            onClick={() => handleToggleActive(code._id, code.isActive)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                              code.isActive
                                ? "bg-green-100 text-green-800 hover:bg-green-200"
                                : "bg-gray-100 text-gray-800 hover:bg-gray-200"
                            }`}
                          >
                            {code.isActive ? <><Check className="w-3 h-3" /> Aktywny</> : <><X className="w-3 h-3" /> Nieaktywny</>}
                          </button>
                        </td>
                        <td className="px-6 py-4 text-right whitespace-nowrap">
                          {isAdmin && code.approved === false && (
                            <button onClick={() => approveCode(code._id, true)} className="text-xs px-2.5 py-1 mr-1 bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium align-middle">Zatwierdź</button>
                          )}
                          <button
                            onClick={() => startEdit(code)}
                            className="text-gray-500 hover:text-[#064743] hover:bg-gray-100 p-2 rounded-lg transition-colors"
                            title="Edytuj"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          {isAdmin && (
                            <button
                              onClick={() => handleDelete(code._id)}
                              className="text-red-500 hover:text-red-700 hover:bg-red-50 p-2 rounded-lg transition-colors"
                              title={code.usageCount > 0 ? "Kod był używany — można go tylko dezaktywować" : "Usuń"}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                      {expandedId === code._id && !!code.redemptions?.length && (
                        <tr className="bg-gray-50">
                          <td colSpan={8} className="px-6 py-4">
                            <p className="text-xs font-semibold text-gray-600 mb-2">Historia wykorzystań</p>
                            <ul className="space-y-1">
                              {code.redemptions.map((r, i) => (
                                <li key={i} className="text-xs text-gray-600 flex gap-4">
                                  <span className="w-40">{new Date(r.redeemedAt).toLocaleString("pl-PL")}</span>
                                  <span className="flex-1">{r.email || "—"}</span>
                                  <span className="font-medium">−{(r.amountOff / 100).toFixed(2)} zł</span>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
