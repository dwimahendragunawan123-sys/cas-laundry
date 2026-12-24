// Inisialisasi Firebase + re-export fungsi SDK yang dipakai, supaya versi SDK
// cukup diatur di satu file ini saja.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  onValue,
  get,
  set,
  push,
  update,
  remove,
  query,
  orderByChild,
  limitToLast,
  startAt,
  endAt,
  equalTo,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./firebaseConfig.js";
import { toast } from "./utils.js";

export const configReady = !String(firebaseConfig.apiKey || "").startsWith("ISI_");

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

export { onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail };
export { ref, onValue, get, set, push, update, remove, query, orderByChild, limitToLast, startAt, endAt, equalTo, serverTimestamp };

/** onValue + penanganan error standar (mis. permission denied). Mengembalikan fungsi unsubscribe. */
export function listen(q, cb) {
  return onValue(q, cb, (err) => {
    console.error(err);
    toast("Gagal memuat data: " + err.message, "error");
  });
}
