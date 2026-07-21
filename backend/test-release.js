require('dotenv').config();
const mongoose = require('mongoose');
const PatientSubmission = require('./models/PatientSubmission');

async function test() {
  await mongoose.connect(process.env.MONGODB_URI);
  const sub = await PatientSubmission.findOne({ status: { $nin: ['completed', 'cancelled'] }, assignedAdminId: { $ne: null } });

    if (!sub) {
    console.log("No assigned submission found.");
    return;
  }

    console.log("Found submission:", sub._id, "Assigned to:", sub.assignedAdminId);
  sub.referralToPool = true;
  sub.pooledAt = new Date();

    try {
    await sub.save();
    console.log("Successfully saved!");
  } catch (err) {
    console.error("Validation error or save error:", err);
  }

    await mongoose.disconnect();
}

test();
