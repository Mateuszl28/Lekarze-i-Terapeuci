const mongoose = require('mongoose');
const PDFDocument = require('pdfkit');
const DiscountCode = require('../models/DiscountCode');
const PatientSubmission = require('../models/PatientSubmission');
const { logActivity } = require('../services/auditService');

const zl = (grosze) => ((grosze || 0) / 100).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zl';

// Statystyki obrotu/uzyc dla podanych kodow (z oplaconych zamowien).
async function statystykiKodow(codeStrings) {
  if (!codeStrings.length) return {};
  const agg = await PatientSubmission.aggregate([
    { $match: { discountCode: { $in: codeStrings }, paymentStatus: 'paid' } },
    { $group: { _id: '$discountCode', obrot: { $sum: '$finalAmount' }, uzycia: { $sum: 1 }, rabaty: { $sum: '$discountAmount' } } }
  ]);
  const mapa = {};
  for (const a of agg) mapa[a._id] = { obrot: a.obrot || 0, uzycia: a.uzycia || 0, rabaty: a.rabaty || 0 };
  return mapa;
}

function serializuj(kod, stat) {
  const s = stat || { obrot: 0, uzycia: 0, rabaty: 0 };
  const commission = Math.round(s.obrot * (kod.commissionRate || 0));
  return {
    id: kod._id,
    influencerName: kod.influencerName,
    code: kod.code,
    discountPercent: kod.value,               // znizka dla klienta (%)
    commissionPercent: (kod.commissionRate || 0) * 100, // prowizja influencera (%)
    isActive: kod.isActive,
    validUntil: kod.validUntil,
    createdAt: kod.createdAt,
    uzycia: s.uzycia,
    obrot: s.obrot,
    udzieloneRabaty: s.rabaty,
    prowizja: commission
  };
}

// Poniedzialek (UTC) danego tygodnia ISO - do etykiet zakresu dat w zestawieniu.
function isoWeekMonday(isoYear, isoWeek) {
  const simple = new Date(Date.UTC(isoYear, 0, 1 + (isoWeek - 1) * 7));
  const dow = simple.getUTCDay() || 7; // niedziela=7
  simple.setUTCDate(simple.getUTCDate() - dow + 1);
  return simple;
}
const dataUTC = (d) => `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;

// Wspolna agregacja: obrot/uzycia/prowizja influencerow w rozbiciu na tygodnie ISO.
// Zwraca tablice tygodni (najnowszy pierwszy), kazdy z lista influencerow.
async function obliczTygodnie(limitWeeks = 12) {
  const kody = await DiscountCode.find({ influencerName: { $ne: null } }).select('code influencerName commissionRate').lean();
  if (!kody.length) return [];
  const kodInfo = {};
  for (const k of kody) kodInfo[k.code] = { influencerName: k.influencerName, commissionRate: k.commissionRate || 0 };
  const codeStrings = kody.map(k => k.code);

  const agg = await PatientSubmission.aggregate([
    { $match: { discountCode: { $in: codeStrings }, paymentStatus: 'paid' } },
    { $addFields: { dt: { $ifNull: ['$paidAt', '$submittedAt'] } } },
    { $group: {
      _id: { y: { $isoWeekYear: '$dt' }, w: { $isoWeek: '$dt' }, code: '$discountCode' },
      obrot: { $sum: '$finalAmount' }, uzycia: { $sum: 1 }, rabaty: { $sum: '$discountAmount' }
    } }
  ]);

  const tygodnie = {};
  for (const a of agg) {
    const key = `${a._id.y}-W${String(a._id.w).padStart(2, '0')}`;
    const info = kodInfo[a._id.code] || { influencerName: '(nieznany)', commissionRate: 0 };
    const prowizja = Math.round((a.obrot || 0) * info.commissionRate);
    if (!tygodnie[key]) {
      const monday = isoWeekMonday(a._id.y, a._id.w);
      const sunday = new Date(monday); sunday.setUTCDate(monday.getUTCDate() + 6);
      tygodnie[key] = {
        key, isoYear: a._id.y, isoWeek: a._id.w,
        start: monday.toISOString(), end: sunday.toISOString(),
        label: `Tydzień ${a._id.w}/${a._id.y} (${dataUTC(monday)}–${dataUTC(sunday)})`,
        obrot: 0, uzycia: 0, rabaty: 0, prowizja: 0, influencerzy: []
      };
    }
    const t = tygodnie[key];
    t.obrot += a.obrot || 0; t.uzycia += a.uzycia || 0; t.rabaty += a.rabaty || 0; t.prowizja += prowizja;
    t.influencerzy.push({ influencerName: info.influencerName, code: a._id.code, obrot: a.obrot || 0, uzycia: a.uzycia || 0, prowizja });
  }

  const lista = Object.values(tygodnie).sort((x, y) => (y.isoYear - x.isoYear) || (y.isoWeek - x.isoWeek));
  lista.forEach(t => t.influencerzy.sort((a, b) => b.obrot - a.obrot));
  return lista.slice(0, limitWeeks);
}

// GET /api/influencers/weekly  (admin) - zestawienie tygodniowe
exports.weekly = async (req, res) => {
  try {
    const weeks = Math.min(Math.max(parseInt(req.query.weeks, 10) || 12, 1), 52);
    const tygodnie = await obliczTygodnie(weeks);
    res.json({ success: true, data: { tygodnie } });
  } catch (err) {
    console.error('[influencers] weekly:', err);
    res.status(500).json({ success: false, message: 'Nie udało się pobrać zestawienia tygodniowego.' });
  }
};

// GET /api/influencers/weekly/report?week=YYYY-Www  (admin) - zestawienie tygodniowe PDF
exports.weeklyReport = async (req, res) => {
  try {
    const tygodnie = await obliczTygodnie(52);
    const wybrany = req.query.week
      ? tygodnie.find(t => t.key === req.query.week)
      : tygodnie[0]; // domyslnie najnowszy tydzien

    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const etykietaPliku = wybrany ? wybrany.key : 'brak-danych';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="zestawienie-influencerzy-${etykietaPliku}.pdf"`);
    doc.pipe(res);

    doc.fontSize(20).fillColor('#064743').text('Zestawienie tygodniowe – influencerzy');
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#666').text('lekarzeiterapeuci.pl – program influencerski');
    doc.moveDown(1);

    if (!wybrany) {
      doc.fontSize(12).fillColor('#999').text('Brak opłaconych zamówień z kodami influencerów w wybranym okresie.');
      doc.end();
      return;
    }

    doc.fontSize(13).fillColor('#000').font('Helvetica-Bold').text(wybrany.label);
    doc.font('Helvetica').moveDown(0.6);

    // Naglowek tabeli
    const col = { inf: 50, kod: 240, uzy: 340, obrot: 400, prow: 480 };
    doc.fontSize(9).fillColor('#666').font('Helvetica-Bold');
    const yH = doc.y;
    doc.text('Influencer', col.inf, yH);
    doc.text('Kod', col.kod, yH);
    doc.text('Użycia', col.uzy, yH, { width: 50, align: 'right' });
    doc.text('Obrót', col.obrot, yH, { width: 70, align: 'right' });
    doc.text('Prowizja', col.prow, yH, { width: 65, align: 'right' });
    doc.moveTo(50, doc.y + 2).lineTo(545, doc.y + 2).strokeColor('#ccc').stroke();
    doc.moveDown(0.5);

    doc.font('Helvetica').fillColor('#000').fontSize(9);
    for (const inf of wybrany.influencerzy) {
      if (doc.y > 780) doc.addPage();
      const y = doc.y;
      doc.fillColor('#000');
      doc.text((inf.influencerName || '-').slice(0, 34), col.inf, y, { width: 185 });
      doc.text(inf.code, col.kod, y, { width: 95 });
      doc.text(String(inf.uzycia), col.uzy, y, { width: 50, align: 'right' });
      doc.text(zl(inf.obrot), col.obrot, y, { width: 70, align: 'right' });
      doc.text(zl(inf.prowizja), col.prow, y, { width: 65, align: 'right' });
      doc.moveDown(0.4);
    }

    doc.moveTo(50, doc.y + 2).lineTo(545, doc.y + 2).strokeColor('#ccc').stroke();
    doc.moveDown(0.5);
    const yS = doc.y;
    doc.font('Helvetica-Bold').fillColor('#064743');
    doc.text('RAZEM', col.inf, yS);
    doc.text(String(wybrany.uzycia), col.uzy, yS, { width: 50, align: 'right' });
    doc.text(zl(wybrany.obrot), col.obrot, yS, { width: 70, align: 'right' });
    doc.text(zl(wybrany.prowizja), col.prow, yS, { width: 65, align: 'right' });

    doc.moveDown(2);
    doc.font('Helvetica').fontSize(8).fillColor('#999')
      .text('Wygenerowano automatycznie. Obrót i prowizja liczone z opłaconych zamówień z kodami influencerów w danym tygodniu ISO.', 50, doc.y);

    doc.end();
  } catch (err) {
    console.error('[influencers] weeklyReport:', err);
    if (!res.headersSent) res.status(500).json({ success: false, message: 'Nie udało się wygenerować zestawienia PDF.' });
  }
};

// GET /api/influencers  (admin) - lista kodow influencerow ze statystykami
exports.list = async (req, res) => {
  try {
    const kody = await DiscountCode.find({ influencerName: { $ne: null } }).sort({ createdAt: -1 });
    const stats = await statystykiKodow(kody.map(k => k.code));
    res.json({ success: true, data: kody.map(k => serializuj(k, stats[k.code])) });
  } catch (err) {
    console.error('[influencers] list:', err);
    res.status(500).json({ success: false, message: 'Nie udało się pobrać listy influencerów.' });
  }
};

// POST /api/influencers  (admin) - utworzenie kodu influencera
exports.create = async (req, res) => {
  try {
    const { influencerName, code, discountPercent, commissionPercent, validUntil } = req.body;

    if (!influencerName || !String(influencerName).trim()) {
      return res.status(400).json({ success: false, message: 'Podaj imię/nazwę influencera.' });
    }
    const kod = String(code || '').trim().toUpperCase();
    if (!kod) return res.status(400).json({ success: false, message: 'Podaj kod rabatowy.' });

    const znizka = parseInt(discountPercent, 10);
    if (!Number.isInteger(znizka) || znizka < 1 || znizka > 100) {
      return res.status(400).json({ success: false, message: 'Zniżka dla klienta musi być z zakresu 1–100%.' });
    }
    const prowizja = parseFloat(commissionPercent);
    if (!Number.isFinite(prowizja) || prowizja < 0 || prowizja > 100) {
      return res.status(400).json({ success: false, message: 'Prowizja influencera musi być z zakresu 0–100%.' });
    }

    if (await DiscountCode.findOne({ code: kod })) {
      return res.status(409).json({ success: false, message: 'Kod o tej nazwie już istnieje.' });
    }

    const doc = await DiscountCode.create({
      code: kod,
      type: 'percentage',
      value: znizka,
      usageType: 'multi',
      influencerName: String(influencerName).trim(),
      commissionRate: prowizja / 100,
      validUntil: validUntil ? new Date(validUntil) : null,
      isActive: true,
      approved: true, // kody influencerow tworzy admin - od razu aktywne
      createdBy: req.user.id
    });

    logActivity({
      req, action: 'create', entityType: 'DiscountCode',
      entityId: doc._id, entityLabel: `Influencer ${doc.influencerName} (${doc.code})`,
      changes: [{ field: 'influencerName', from: null, to: doc.influencerName }]
    });

    res.status(201).json({ success: true, data: serializuj(doc, null) });
  } catch (err) {
    if (err.name === 'ValidationError') return res.status(400).json({ success: false, message: 'Nieprawidłowe dane kodu.' });
    console.error('[influencers] create:', err);
    res.status(500).json({ success: false, message: 'Nie udało się utworzyć kodu influencera.' });
  }
};

// PUT /api/influencers/:id  (admin) - edycja (prowizja, znizka, nazwa, aktywnosc)
exports.update = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Nieprawidłowy identyfikator.' });
    const doc = await DiscountCode.findOne({ _id: id, influencerName: { $ne: null } });
    if (!doc) return res.status(404).json({ success: false, message: 'Nie znaleziono kodu influencera.' });

    if (req.body.influencerName !== undefined && String(req.body.influencerName).trim()) doc.influencerName = String(req.body.influencerName).trim();
    if (req.body.discountPercent !== undefined) {
      const z = parseInt(req.body.discountPercent, 10);
      if (Number.isInteger(z) && z >= 1 && z <= 100) doc.value = z;
    }
    if (req.body.commissionPercent !== undefined) {
      const p = parseFloat(req.body.commissionPercent);
      if (Number.isFinite(p) && p >= 0 && p <= 100) doc.commissionRate = p / 100;
    }
    if (req.body.isActive !== undefined) doc.isActive = !!req.body.isActive;
    if (req.body.validUntil !== undefined) doc.validUntil = req.body.validUntil ? new Date(req.body.validUntil) : null;

    await doc.save();
    res.json({ success: true, data: serializuj(doc, null) });
  } catch (err) {
    console.error('[influencers] update:', err);
    res.status(500).json({ success: false, message: 'Nie udało się zaktualizować kodu.' });
  }
};

// DELETE /api/influencers/:id  (admin)
exports.remove = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Nieprawidłowy identyfikator.' });
    const doc = await DiscountCode.findOne({ _id: id, influencerName: { $ne: null } });
    if (!doc) return res.status(404).json({ success: false, message: 'Nie znaleziono kodu influencera.' });
    await doc.deleteOne();
    logActivity({
      req, action: 'delete', entityType: 'DiscountCode',
      entityId: doc._id, entityLabel: `Influencer ${doc.influencerName} (${doc.code})`,
      changes: [{ field: 'influencerName', from: doc.influencerName, to: null }]
    });
    res.json({ success: true, message: 'Kod influencera został usunięty.' });
  } catch (err) {
    console.error('[influencers] remove:', err);
    res.status(500).json({ success: false, message: 'Nie udało się usunąć kodu.' });
  }
};

// GET /api/influencers/:id/report  (admin) - raport PDF rozliczenia influencera
exports.report = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Nieprawidłowy identyfikator.' });
    const kod = await DiscountCode.findOne({ _id: id, influencerName: { $ne: null } });
    if (!kod) return res.status(404).json({ success: false, message: 'Nie znaleziono kodu influencera.' });

    // Oplacone zamowienia z tym kodem (do listy pozycji w raporcie).
    const zamowienia = await PatientSubmission.find({ discountCode: kod.code, paymentStatus: 'paid' })
      .select('orderNumber serviceType finalAmount discountAmount paidAt submittedAt')
      .sort({ paidAt: -1, submittedAt: -1 })
      .limit(2000)
      .lean();

    const obrot = zamowienia.reduce((s, z) => s + (z.finalAmount || 0), 0);
    const rabaty = zamowienia.reduce((s, z) => s + (z.discountAmount || 0), 0);
    const prowizja = Math.round(obrot * (kod.commissionRate || 0));

    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const nazwaPliku = `raport-${String(kod.influencerName).replace(/[^\w]/g, '_')}-${kod.code}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${nazwaPliku}"`);
    doc.pipe(res);

    // Naglowek
    doc.fontSize(20).fillColor('#064743').text('Raport rozliczenia influencera', { align: 'left' });
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#666').text('lekarzeiterapeuci.pl - program influencerski');
    doc.moveDown(1);

    // Dane influencera
    doc.fillColor('#000').fontSize(12);
    const wiersz = (etykieta, wartosc) => {
      doc.font('Helvetica-Bold').text(etykieta + '  ', { continued: true }).font('Helvetica').text(String(wartosc));
    };
    wiersz('Influencer:', kod.influencerName);
    wiersz('Kod rabatowy:', kod.code);
    wiersz('Znizka dla klienta:', `${kod.value}%`);
    wiersz('Prowizja influencera:', `${((kod.commissionRate || 0) * 100).toFixed(2).replace(/\.?0+$/, '')}%`);
    wiersz('Status:', kod.isActive ? 'aktywny' : 'nieaktywny');
    doc.moveDown(1);

    // Podsumowanie
    doc.fontSize(13).fillColor('#064743').font('Helvetica-Bold').text('Podsumowanie');
    doc.moveDown(0.3);
    doc.fillColor('#000').fontSize(12);
    wiersz('Liczba oplaconych zamowien:', zamowienia.length);
    wiersz('Obrot z kodu:', zl(obrot));
    wiersz('Udzielone znizki klientom:', zl(rabaty));
    doc.moveDown(0.3);
    doc.fontSize(14).fillColor('#0b5f58').font('Helvetica-Bold')
      .text(`Prowizja do wyplaty: ${zl(prowizja)}`);
    doc.font('Helvetica').fillColor('#000').moveDown(1);

    // Tabela zamowien
    doc.fontSize(13).fillColor('#064743').font('Helvetica-Bold').text('Zamowienia');
    doc.moveDown(0.4);
    const kolX = { lp: 50, nr: 80, usluga: 200, kwota: 470 };
    doc.fontSize(9).fillColor('#666').font('Helvetica-Bold');
    doc.text('Lp.', kolX.lp, doc.y, { continued: false });
    const yNag = doc.y - 11;
    doc.text('Nr zamowienia', kolX.nr, yNag);
    doc.text('Usluga', kolX.usluga, yNag);
    doc.text('Kwota', kolX.kwota, yNag, { width: 75, align: 'right' });
    doc.moveTo(50, doc.y + 2).lineTo(545, doc.y + 2).strokeColor('#ccc').stroke();
    doc.moveDown(0.5);

    doc.font('Helvetica').fillColor('#000').fontSize(9);
    if (zamowienia.length === 0) {
      doc.fillColor('#999').text('Brak oplaconych zamowien z tym kodem.', 50);
    } else {
      zamowienia.forEach((z, i) => {
        if (doc.y > 780) { doc.addPage(); }
        const y = doc.y;
        doc.fillColor('#000');
        doc.text(String(i + 1), kolX.lp, y, { width: 25 });
        doc.text(z.orderNumber || String(z._id).slice(-8), kolX.nr, y, { width: 110 });
        doc.text((z.serviceType || '-').slice(0, 40), kolX.usluga, y, { width: 260 });
        doc.text(zl(z.finalAmount), kolX.kwota, y, { width: 75, align: 'right' });
        doc.moveDown(0.4);
      });
    }

    doc.moveDown(2);
    doc.fontSize(8).fillColor('#999').text(`Wygenerowano automatycznie. Obrot liczony z oplaconych zamowien z kodem ${kod.code}.`, 50, doc.y);

    doc.end();
  } catch (err) {
    console.error('[influencers] report:', err);
    if (!res.headersSent) res.status(500).json({ success: false, message: 'Nie udało się wygenerować raportu.' });
  }
};
