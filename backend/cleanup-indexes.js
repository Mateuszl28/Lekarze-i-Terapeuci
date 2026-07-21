const mongoose = require('mongoose');

mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/receptomat', {
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000
});

mongoose.connection.on('connected', async () => {
  console.log('Connected to MongoDB');

    try {
    const db = mongoose.connection.db;
    const usersCollection = db.collection('users');

    const indexesArray = await usersCollection.listIndexes().toArray();
    console.log('Current indexes:', indexesArray.map(idx => idx.name));

    const usernameIndexExists = indexesArray.some(idx => idx.name === 'username_1');
    if (usernameIndexExists) {
      await usersCollection.dropIndex('username_1');
      console.log('✓ Dropped username_1 index');
    } else {
      console.log('ℹ username_1 index not found');
    }

    const emailIndexExists = indexesArray.some(idx => idx.name === 'email_1');
    const phoneIndexExists = indexesArray.some(idx => idx.name === 'phone_1');

        if (emailIndexExists) {
      console.log('✓ email_1 index exists');
    }
    if (phoneIndexExists) {
      console.log('✓ phone_1 index exists');
    }

        console.log('\nIndex cleanup completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('Error during cleanup:', error);
    process.exit(1);
  }
});

mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err);
  process.exit(1);
});
