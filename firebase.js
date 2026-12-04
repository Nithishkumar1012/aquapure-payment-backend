const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

let credential;

if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  credential = cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
} else {
  credential = cert(require('./serviceAccountKey.json'));
}

const app = getApps().length
  ? getApps()[0]
  : initializeApp({ credential });

module.exports = {
  db: getFirestore(app),
  auth: getAuth(app),
};