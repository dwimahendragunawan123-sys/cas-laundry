// Shell aplikasi: auth guard, router berbasis hash, sidebar, indikator perangkat.
import { auth, onAuthStateChanged, signOut } from "./firebase.js";
import { startScale, stopScale, subscribeScale } from "./scale.js";
import { fmtAge } from "./utils.js";

const ROUTES = {
  dashboard: { title: "Dashboard", load: () => import("./pages/dashboard.js") },
  member: { title: "Data Member", load: () => import("./pages/member.js") },
  transaksi: { title: "Data Transaksi", load: () => import("./pages/transaksi.js") },
  "antar-jemput": { title: "Antar Jemput", load: () => import("./pages/antarjemput.js") },
  riwayat: { title: "Riwayat Data", load: () => import("./pages/riwayat.js") },
  laporan: { title: "Laporan", load: () => import("./pages/laporan.js") },
  pengaturan: { title: "Pengaturan", load: () => import("./pages/pengaturan.js") },
};

const view = document.getElementById("view");
const pageTitle = document.getElementById("page-title");
let currentUser = null;
let cleanup = null;
let navToken = 0;
let started = false;

function runCleanup() {
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.remove());
  if (cleanup) {
    try {
      cleanup();
    } catch (e) {
      console.error(e);
    }
    cleanup = null;
  }
}

async function navigate() {
  const name = location.hash.replace(/^#\/?/, "").split("?")[0] || "dashboard";
  const key = ROUTES[name] ? name : "dashboard";
  const route = ROUTES[key];
  const token = ++navToken;

  runCleanup();
  document.querySelectorAll("[data-route]").forEach((a) => a.classList.toggle("active", a.dataset.route === key));
  pageTitle.textContent = route.title;
  document.title = `${route.title} — CAS Laundry`;
  document.body.classList.remove("nav-open");
  view.innerHTML = '<div class="loading">Memuat…</div>';

  try {
    const mod = await route.load();
    if (token !== navToken) return;
    view.innerHTML = "";
    window.scrollTo(0, 0);
    cleanup = mod.default(view, { user: currentUser }) || null;
  } catch (err) {
    console.error(err);
    if (token === navToken) {
      view.innerHTML = `<div class="card"><h2>Gagal memuat halaman</h2><p class="muted">${String(err.message || err)}</p></div>`;
    }
  }
}

// Sidebar (mobile)
document.getElementById("btn-menu").addEventListener("click", () => document.body.classList.add("nav-open"));
document.getElementById("backdrop").addEventListener("click", () => document.body.classList.remove("nav-open"));

document.getElementById("btn-logout").addEventListener("click", async () => {
  runCleanup();
  stopScale();
  await signOut(auth);
});

// Indikator status timbangan di topbar
const pill = document.getElementById("device-pill");
subscribeScale((s) => {
  const dot = pill.querySelector(".status-dot");
  const text = pill.querySelector("span:last-child");
  dot.className = "status-dot " + (s.online ? "on" : s.loaded ? "off" : "");
  text.textContent = !s.loaded ? "Timbangan…" : s.online ? "Timbangan online" : "Timbangan offline";
  pill.title = s.ageMs != null ? "Update terakhir " + fmtAge(s.ageMs) : "Belum ada data";
});

onAuthStateChanged(auth, (user) => {
  if (!user) {
    location.replace("login.html");
    return;
  }
  currentUser = user;
  document.getElementById("user-email").textContent = user.email || "-";
  document.getElementById("user-avatar").textContent = (user.email || "A")[0].toUpperCase();
  document.getElementById("boot").hidden = true;
  document.getElementById("app").hidden = false;
  startScale();
  if (!started) {
    started = true;
    window.addEventListener("hashchange", navigate);
    navigate();
  }
});
