import { auth, configReady, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail } from "./firebase.js";
import { toast } from "./utils.js";

const form = document.getElementById("login-form");
const errBox = document.getElementById("login-error");
const btn = document.getElementById("btn-login");

const PESAN_ERROR = {
  "auth/invalid-credential": "Email atau password salah.",
  "auth/wrong-password": "Email atau password salah.",
  "auth/user-not-found": "Akun tidak ditemukan.",
  "auth/invalid-email": "Format email tidak valid.",
  "auth/user-disabled": "Akun ini dinonaktifkan.",
  "auth/too-many-requests": "Terlalu banyak percobaan. Coba lagi beberapa saat lagi.",
  "auth/network-request-failed": "Tidak ada koneksi internet.",
  "auth/operation-not-allowed": "Login Email/Password belum diaktifkan di Firebase Console.",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "API key di firebaseConfig.js tidak valid.",
};

if (!configReady) {
  document.getElementById("config-warning").hidden = false;
  btn.disabled = true;
}

onAuthStateChanged(auth, (user) => {
  if (user) location.replace("index.html");
});

document.getElementById("toggle-pass").addEventListener("click", (e) => {
  const input = form.password;
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  e.currentTarget.textContent = show ? "Sembunyi" : "Lihat";
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  errBox.hidden = true;
  btn.disabled = true;
  btn.textContent = "Memproses…";
  try {
    await signInWithEmailAndPassword(auth, form.email.value.trim(), form.password.value);
    // redirect ditangani onAuthStateChanged
  } catch (err) {
    console.error(err);
    errBox.textContent = PESAN_ERROR[err.code] || "Gagal masuk: " + err.message;
    errBox.hidden = false;
    btn.disabled = false;
    btn.textContent = "Masuk";
  }
});

document.getElementById("btn-forgot").addEventListener("click", async () => {
  const email = form.email.value.trim();
  if (!email) {
    toast("Isi email terlebih dahulu, lalu klik 'Lupa password?' lagi.", "warning");
    form.email.focus();
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    toast("Link reset password dikirim ke " + email, "success");
  } catch (err) {
    toast(PESAN_ERROR[err.code] || err.message, "error");
  }
});
