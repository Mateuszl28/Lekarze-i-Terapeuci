const mongoose = require('mongoose');

// Licznik sekwencyjny uzywany do generowania czytelnych numerow zamowien.
// Osobna kolekcja, bo findOneAndUpdate z $inc jest atomowe - dwa rownolegle
// zgloszenia nie moga dostac tego samego numeru.
const counterSchema = new mongoose.Schema({
  _id: {
    type: String,
    required: true
  },
  seq: {
    type: Number,
    default: 0
  }
});

counterSchema.statics.next = async function (key) {
  const doc = await this.findByIdAndUpdate(
    key,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return doc.seq;
};

const Counter = mongoose.model('Counter', counterSchema);

module.exports = Counter;
