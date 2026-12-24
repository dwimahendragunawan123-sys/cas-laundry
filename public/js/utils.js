// Konstanta & helper umum (format, tanggal, modal, toast, CSV).

export const LAYANAN = {
  cuci: { label: "Cuci", desc: "Cuci saja" },
  cuci_kering: { label: "Cuci + Kering", desc: "Cuci lalu dikeringkan" },
  setrika: { label: "Setrika", desc: "Setrika saja" },
};

/** Tarif default (Rp/kg) dipakai sebelum admin menyimpan tarif di halaman Pengaturan. */
export const DEFAULT_TARIF = { cuci: 5000, cuci_kering: 7000, setrika: 4000 };

export const STATUS_TRX = { baru: "Baru", diproses: "Diproses", selesai: "Selesai" };
export const STATUS_JEMPUT = { dijemput: "Dijemput", diantar: "Diantar", selesai: "Selesai" };

/** Perangkat dianggap offline jika field "waktu" lebih lama dari ini. */
export const OFFLINE_MS = 15000;

export const pad = (n) => String(n).padStart(2, "0");

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const rupiah = (n) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");
export const num = (n, d = 2) =>
  (Number(n) || 0).toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });

/** Berat gram -> teks (gram jika < 1 kg, selain itu kg). */
export function fmtGram(g) {
  const v = Number(g);
  if (g == null || !Number.isFinite(v)) return "–";
  return Math.abs(v) >= 1000 ? num(v / 1000, 2) + " kg" : num(v, 1) + " g";
}

// ---------- Tanggal ----------
export function fmtDateTime(ms) {
  if (!ms) return "–";
  const d = new Date(ms);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fmtDate(ms, opts = { day: "numeric", month: "short", year: "numeric" }) {
  if (!ms) return "–";
  return new Date(ms).toLocaleDateString("id-ID", opts);
}
export function fmtTime(ms) {
  if (!ms) return "–";
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function fmtAge(ms) {
  if (ms == null || !Number.isFinite(ms)) return "";
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} detik lalu`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} menit lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}
export function toDateInput(d = new Date()) {
  d = new Date(d);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function fromDateInput(s) {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function toDateTimeInput(ms) {
  const d = new Date(ms);
  return `${toDateInput(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
export function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
/** Senin sebagai awal minggu. */
export function startOfWeek(d) {
  const x = startOfDay(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

/** Kode transaksi: TRX-YYMMDD-HHMMSS */
export function makeKode(ms = Date.now()) {
  const d = new Date(ms);
  return `TRX-${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// ---------- Data ----------
/** DataSnapshot -> array {id, ...value}, urutan mengikuti query. */
export function snapToList(snap) {
  const out = [];
  snap.forEach((c) => {
    out.push({ id: c.key, ...c.val() });
  });
  return out;
}

export function waLink(hp) {
  let d = String(hp || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("0")) d = "62" + d.slice(1);
  else if (d.startsWith("8")) d = "62" + d;
  return "https://wa.me/" + d;
}

export function badge(status) {
  const label = STATUS_TRX[status] || STATUS_JEMPUT[status] || status || "–";
  return `<span class="badge ${esc(status)}">${esc(label)}</span>`;
}

export function hashParams() {
  return new URLSearchParams(location.hash.split("?")[1] || "");
}

/**
 * Mengambil koordinat lokasi perangkat menggunakan Geolocation API.
 * Mengembalikan Promise<{ lat, lng, akurasi, waktu }>.
 */
export function getDeviceLocation() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) {
      reject(
        new Error(
          "Fitur lokasi membutuhkan koneksi aman (HTTPS atau localhost). Buka aplikasi lewat HTTPS agar lokasi dapat diakses."
        )
      );
      return;
    }
    if (!("geolocation" in navigator) || !navigator.geolocation) {
      reject(new Error("Browser atau perangkat ini tidak mendukung fitur lokasi (Geolocation API)."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          reject(new Error("Koordinat lokasi yang diterima tidak valid. Silakan coba lagi."));
          return;
        }
        resolve({
          lat: latitude,
          lng: longitude,
          akurasi: Number.isFinite(accuracy) ? Math.max(0, Math.round(accuracy)) : 0,
          waktu: Date.now(),
        });
      },
      (err) => {
        switch (err?.code) {
          case err.PERMISSION_DENIED:
            reject(
              new Error(
                "Izin lokasi ditolak. Klik ikon gembok/pengaturan situs di bilah alamat browser, ubah izin Lokasi menjadi Izinkan, lalu muat ulang halaman dan coba lagi."
              )
            );
            break;
          case err.POSITION_UNAVAILABLE:
            reject(
              new Error(
                "Informasi lokasi tidak tersedia dari perangkat/GPS. Pastikan GPS aktif dan coba kembali."
              )
            );
            break;
          case err.TIMEOUT:
            reject(
              new Error(
                "Waktu pencarian lokasi habis (15 detik). Silakan coba lagi di area yang lebih terbuka."
              )
            );
            break;
          default:
            reject(new Error("Gagal mengambil lokasi perangkat. Silakan coba lagi."));
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

// ---------- UI ----------
export function toast(msg, type = "info", ms = 3800) {
  let box = document.getElementById("toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.setAttribute("role", "status");
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => {
    t.classList.add("hide");
    setTimeout(() => t.remove(), 250);
  }, ms);
}

/**
 * Modal berisi <form>. onSubmit(form) boleh async; kembalikan false agar modal tetap terbuka.
 */
export function openModal({ title, body, submitText = "Simpan", danger = false, onSubmit, onClose }) {
  const root = document.createElement("div");
  root.className = "modal-backdrop";
  root.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <form class="modal-form">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button type="button" class="icon-btn" data-close aria-label="Tutup">&#x2715;</button>
        </div>
        <div class="modal-body">${body}</div>
        <div class="modal-foot">
          <button type="button" class="btn ghost" data-close>Batal</button>
          <button type="submit" class="btn ${danger ? "danger" : "primary"}">${esc(submitText)}</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(root);
  const form = root.querySelector("form");
  const onKey = (e) => e.key === "Escape" && close();
  function close() {
    if (!root.isConnected) return;
    root.remove();
    document.removeEventListener("keydown", onKey);
    onClose?.();
  }
  document.addEventListener("keydown", onKey);
  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) close();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const r = await onSubmit?.(form);
      if (r !== false) close();
    } catch (err) {
      console.error(err);
      toast("Gagal: " + (err.message || err), "error");
    } finally {
      btn.disabled = false;
    }
  });
  setTimeout(() => form.querySelector(".modal-body input, .modal-body select, .modal-body textarea")?.focus(), 30);
  return { root, form, close };
}

export function confirmDialog(message, { title = "Konfirmasi", okText = "Hapus", danger = true } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    openModal({
      title,
      body: `<p style="margin:0">${esc(message)}</p>`,
      submitText: okText,
      danger,
      onSubmit: () => {
        ok = true;
      },
      onClose: () => resolve(ok),
    });
  });
}

/** Unduh CSV (pemisah ";" agar langsung rapi di Excel berbahasa Indonesia). */
export function downloadCsv(filename, rows) {
  const cell = (v) => {
    let s = v ?? "";
    if (typeof s === "string" && /^[=+@]/.test(s)) {
      s = "'" + s;
    }
    s = String(s);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
