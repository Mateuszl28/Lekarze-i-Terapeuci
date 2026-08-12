"use client";

import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

interface Jednostka {
  id: string;
  name: string;
  specialization: string;
  synonyms: string[];
  isActive: boolean;
}

export default function AdminJednostki() {
  const [items, setItems] = useState<Jednostka[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const empty = { name: "", specialization: "", synonyms: "" };
  const [form, setForm] = useState(empty);

  const load = async () => {
    try {
      const res = await fetch(`${API_URL}/api/jednostki`, { credentials: "include" });
      const json = await res.json();
      if (json.success) setItems(json.data);
    } catch { /* pomijamy */ } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!form.name.trim() || !form.specialization.trim()) { setErr("Podaj nazwę jednostki i specjalizację docelową."); return; }
    setSaving(true);
    try {
      const body = { name: form.name, specialization: form.specialization, synonyms: form.synonyms };
      const url = editId ? `${API_URL}/api/jednostki/${editId}` : `${API_URL}/api/jednostki`;
      const res = await fetch(url, { method: editId ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
      const json = await res.json();
      if (json.success) { setForm(empty); setEditId(null); load(); }
      else setErr(json.message || "Nie udało się zapisać.");
    } catch { setErr("Błąd sieci."); } finally { setSaving(false); }
  };

  const startEdit = (j: Jednostka) => { setEditId(j.id); setForm({ name: j.name, specialization: j.specialization, synonyms: (j.synonyms || []).join(", ") }); };
  const cancelEdit = () => { setEditId(null); setForm(empty); };

  const toggleActive = async (j: Jednostka) => {
    await fetch(`${API_URL}/api/jednostki/${j.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ isActive: !j.isActive }) });
    load();
  };
  const remove = async (j: Jednostka) => {
    if (!confirm(`Usunąć jednostkę „${j.name}"?`)) return;
    await fetch(`${API_URL}/api/jednostki/${j.id}`, { method: "DELETE", credentials: "include" });
    load();
  };

  const inp = "w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-[#064743]";
  const lbl = "block text-xs font-medium text-gray-500 mb-1";

  if (loading) return <div className="flex justify-center py-16"><div className="w-8 h-8 border-4 border-[#DAE9E6] border-t-[#064743] rounded-full animate-spin" /></div>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-gray-900">Jednostki i słowa substytuty ({items.length})</h2>
        <p className="text-sm text-gray-500 mt-1">Dodaj jednostkę (schorzenie/usługę) i potoczne słowa pacjenta. Gdy pacjent użyje takiego słowa, zgłoszenie trafi do wskazanej specjalizacji.</p>
      </div>

      {/* Formularz dodawania / edycji */}
      <form onSubmit={submit} className="bg-white rounded-xl shadow-sm p-5 border border-gray-100 space-y-3">
        <h3 className="text-sm font-semibold text-gray-700">{editId ? "Edytuj jednostkę" : "Dodaj jednostkę"}</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div><label className={lbl}>Nazwa jednostki</label><input className={inp} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="np. Trądzik" /></div>
          <div><label className={lbl}>Specjalizacja docelowa</label><input className={inp} value={form.specialization} onChange={e => setForm({ ...form, specialization: e.target.value })} placeholder="np. Dermatolog" /></div>
        </div>
        <div>
          <label className={lbl}>Słowa substytuty (synonimy, po przecinku)</label>
          <input className={inp} value={form.synonyms} onChange={e => setForm({ ...form, synonyms: e.target.value })} placeholder="np. pryszcze, wypryski, cera trądzikowa" />
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={saving} className="px-4 py-2 bg-[#064743] text-white rounded-lg hover:bg-[#1A5D54] text-sm font-medium disabled:opacity-50">{saving ? "Zapisywanie..." : editId ? "Zapisz zmiany" : "Dodaj jednostkę"}</button>
          {editId && <button type="button" onClick={cancelEdit} className="px-4 py-2 border border-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50">Anuluj</button>}
        </div>
      </form>

      {/* Lista */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        {items.length === 0 ? (
          <div className="text-center py-10 text-sm text-gray-500">Brak jednostek. Dodaj pierwszą powyżej.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="text-left px-4 py-2 font-medium">Jednostka</th>
                <th className="text-left px-4 py-2 font-medium">Specjalizacja</th>
                <th className="text-left px-4 py-2 font-medium">Słowa substytuty</th>
                <th className="text-left px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items.map(j => (
                <tr key={j.id} className={`hover:bg-gray-50/50 ${!j.isActive ? "opacity-50" : ""}`}>
                  <td className="px-4 py-2.5 font-medium text-gray-900">{j.name}</td>
                  <td className="px-4 py-2.5 text-gray-700">{j.specialization}</td>
                  <td className="px-4 py-2.5 text-gray-500">
                    <div className="flex flex-wrap gap-1">
                      {(j.synonyms || []).map((s, i) => <span key={i} className="px-1.5 py-0.5 bg-gray-100 rounded text-xs">{s}</span>)}
                      {(!j.synonyms || j.synonyms.length === 0) && <span className="text-gray-300">—</span>}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <button onClick={() => toggleActive(j)} className={`text-xs font-medium px-2 py-0.5 rounded-full ${j.isActive ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"}`}>{j.isActive ? "aktywna" : "wyłączona"}</button>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button onClick={() => startEdit(j)} className="text-xs text-blue-600 hover:underline mr-3">Edytuj</button>
                    <button onClick={() => remove(j)} className="text-xs text-red-600 hover:underline">Usuń</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
