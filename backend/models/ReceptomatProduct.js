const mongoose = require('mongoose');

const receptomatSchema = new mongoose.Schema(
  {
    lp: { type: Number, index: true },
    nazwaProduktuLeczniczego: { type: String, required: true, index: true },
    nazwaPowszechnieStosowana: { type: String, index: true },
    moc: String,
    postacFarmaceutyczna: String,
    nrPozwolenia: { type: String, index: true },
    waznoscPozwolenia: Date,
    podmiotOdpowiedzialny: String,
    kodATC: { type: String, index: true },
    substancjaCzynna: { type: String, index: true },
    gatunkiDocelowe: String,
    opakowanieZgodyPrezesa: String,
    katDost: String,
    klasPLW: String,
    numerGTIN: { type: String, index: true },
    numerEU: String
  },
  {
    collection: 'receptomat_products',
    timestamps: true
  }
);

receptomatSchema.index({ nazwaProduktuLeczniczego: 'text', nazwaPowszechnieStosowana: 'text' });

const ReceptomatProduct = mongoose.model('ReceptomatProduct', receptomatSchema);
module.exports = ReceptomatProduct;
