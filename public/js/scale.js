// Satu listener realtime (onValue) ke "timbangan/terkini" untuk seluruh aplikasi.
// Halaman cukup subscribeScale(cb) — cb dipanggil saat data berubah dan tiap 1 detik
// (agar status online/offline ikut diperbarui walau perangkat berhenti mengirim).
import { db, ref, onValue } from "./firebase.js";
import { OFFLINE_MS } from "./utils.js";

const subs = new Set();
let data = null;
let loaded = false;
let error = null;
let offset = 0; // selisih jam browser vs jam server Firebase
let unsubs = [];
let timer = null;

export function getScaleState() {
  const now = Date.now() + offset;
  const waktu = Number(data?.waktu);
  const ageMs = data && Number.isFinite(waktu) ? now - waktu : null;
  // Toleransi kecil untuk waktu perangkat yang sedikit "di depan" jam server.
  const online = ageMs !== null && ageMs <= OFFLINE_MS && ageMs >= -OFFLINE_MS;
  const berat = Number(data?.berat);
  return { loaded, error, data, ageMs, online, berat: Number.isFinite(berat) ? berat : null };
}

function emit() {
  const s = getScaleState();
  subs.forEach((fn) => fn(s));
}

export function startScale() {
  if (unsubs.length) return;
  unsubs.push(
    onValue(ref(db, ".info/serverTimeOffset"), (s) => {
      offset = Number(s.val()) || 0;
    })
  );
  unsubs.push(
    onValue(
      ref(db, "timbangan/terkini"),
      (s) => {
        data = s.val();
        loaded = true;
        error = null;
        emit();
      },
      (err) => {
        console.error(err);
        error = err;
        loaded = true;
        emit();
      }
    )
  );
  timer = setInterval(emit, 1000);
}

export function stopScale() {
  unsubs.forEach((u) => u());
  unsubs = [];
  clearInterval(timer);
  timer = null;
}

export function subscribeScale(fn) {
  subs.add(fn);
  fn(getScaleState());
  return () => subs.delete(fn);
}
