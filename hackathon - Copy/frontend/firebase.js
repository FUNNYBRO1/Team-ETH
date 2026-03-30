/**
 * ══════════════════════════════════════════════
 * firebase.js — ETH BUILDER
 * Handles: Firebase init, Google Auth, Firestore
 * ══════════════════════════════════════════════
 *
 * 🔧 SETUP: Replace the firebaseConfig values below
 * with your own project credentials from:
 * https://console.firebase.google.com → Project Settings
 */

// ─── 1. FIREBASE CONFIGURATION ───────────────
// TODO: Replace with your Firebase project config
 const firebaseConfig = {
    apiKey: "AIzaSyB_aim7iRU1sMVkSEekN28hUIcZVpZmiwk",
    authDomain: "iiitps2.firebaseapp.com",
    projectId: "iiitps2",
    storageBucket: "iiitps2.firebasestorage.app",
    messagingSenderId: "212610018160",
    appId: "1:212610018160:web:cdde220951bc6e7a2dbdb5"
  };



// ─── 2. INITIALIZE FIREBASE ───────────────────
firebase.initializeApp(firebaseConfig);

const auth      = firebase.auth();
const db        = firebase.firestore();
const googleProvider = new firebase.auth.GoogleAuthProvider();

// ─── 3. GOOGLE SIGN-IN ────────────────────────
/**
 * Opens a Google popup sign-in.
 * Returns the user credential on success.
 */
async function signInWithGoogle() {
  try {
    const result = await auth.signInWithPopup(googleProvider);
    return result.user;
  } catch (err) {
    console.error("[Firebase] Sign-in error:", err);
    throw err;
  }
}

// ─── 4. SIGN OUT ──────────────────────────────
async function signOutUser() {
  try {
    await auth.signOut();
  } catch (err) {
    console.error("[Firebase] Sign-out error:", err);
    throw err;
  }
}

// ─── 5. AUTH STATE LISTENER ───────────────────
/**
 * Calls onLogin(user) when user logs in,
 * calls onLogout() when user logs out.
 */
function onAuthStateChange(onLogin, onLogout) {
  auth.onAuthStateChanged((user) => {
    if (user) {
      console.log("[Firebase] User authenticated:", user.email);
      onLogin(user);
    } else {
      console.log("[Firebase] No user signed in.");
      onLogout();
    }
  });
}

// ─── 6. FIRESTORE: SAVE FILE METADATA ─────────
/**
 * Saves a file's metadata to Firestore under the user's collection.
 * Path: users/{userId}/files/{auto-id}
 *
 * @param {string} userId - Firebase Auth UID
 * @param {Object} fileData - { name, type, size, dropboxUrl }
 * @returns {DocumentReference}
 */
async function saveFileMetadata(userId, fileData) {
  try {
    const docRef = await db
      .collection("users")
      .doc(userId)
      .collection("files")
      .add({
        name:       fileData.name,
        type:       fileData.type,
        size:       fileData.size,
        dropboxUrl: fileData.dropboxUrl,
        userId:     userId,
        createdAt:  firebase.firestore.FieldValue.serverTimestamp()
      });
    console.log("[Firestore] File saved, ID:", docRef.id);
    return docRef;
  } catch (err) {
    console.error("[Firestore] Save error:", err);
    throw err;
  }
}

// ─── 7. FIRESTORE: GET USER'S FILES ───────────
/**
 * Fetches all files for a given user, ordered by creation date.
 *
 * @param {string} userId - Firebase Auth UID
 * @returns {Array} - Array of file objects
 */
async function getUserFiles(userId) {
  try {
    const snapshot = await db
      .collection("users")
      .doc(userId)
      .collection("files")
      .orderBy("createdAt", "desc")
      .get();

    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));
  } catch (err) {
    console.error("[Firestore] Fetch error:", err);
    throw err;
  }
}

// ─── 8. FIRESTORE: REAL-TIME LISTENER ─────────
/**
 * Listen for real-time file changes for a user.
 * Auto-updates the UI when files are added/removed.
 *
 * @param {string} userId
 * @param {Function} callback - called with updated file array
 * @returns {Function} unsubscribe function
 */
function listenToUserFiles(userId, callback) {
  return db
    .collection("users")
    .doc(userId)
    .collection("files")
    .orderBy("createdAt", "desc")
    .onSnapshot((snapshot) => {
      const files = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      callback(files);
    }, (err) => {
      console.error("[Firestore] Listener error:", err);
    });
}

/**
 * ══════════════════════════════════════════════
 * FIRESTORE SECURITY RULES (set in Firebase Console)
 * ══════════════════════════════════════════════
 *
 * rules_version = '2';
 * service cloud.firestore {
 *   match /databases/{database}/documents {
 *     // Users can only read/write their own files
 *     match /users/{userId}/files/{fileId} {
 *       allow read, write: if request.auth != null
 *                          && request.auth.uid == userId;
 *     }
 *   }
 * }
 */