import { db, ref, push, query, orderByChild, limitToLast, startAt, equalTo, serverTimestamp, listen } from "../firebase.js";
import { subscribeScale, getScaleState } from "../scale.js";
import { esc, num, rupiah, fmtGram, fmtDateTime, fmtDate, fmtTime, fmtAge, snapToList, startOfDay, toast, OFFLINE_MS, getDeviceLocation } from "../utils.js";

function mapsUrl(lat, lng) {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`;
}

function hasValidDeviceGps(d) {
  return !!(d && d.gps_valid && Number.isFinite(Number(d.lat)) && Number.isFinite(Number(d.lng)));
}

export default function render(el, { user }) {
  el.innerHTML = `
    <section class="grid cols-4">
      <article class="card stat stat-hero span-all" id="d-hero">
        <div class="stat-label">Berat Saat Ini</div>
        <div class="stat-value xl" id="d-berat">–</div>
        <div class="stat-sub" id="d-gram">Menunggu data timbangan…</div>
      </article>
      <article class="card stat">
        <div class="stat-label">Status Perangkat</div>
        <div class="stat-value" id="d-status"><span class="status-dot"></span>–</div>
        <div class="stat-sub" id="d-age"></div>
      </article>
      <article class="card stat">
        <div class="stat-label">Pembacaan Terakhir</div>
        <div class="stat-value" id="d-jam">–</div>
        <div class="stat-sub" id="d-tgl"></div>
      </article>
      <article class="card stat span-all">
        <div class="gps-head">
          <div class="stat-label">Lokasi GPS Perangkat</div>
          <div class="loc-row">
            <button class="btn sm" id="d-loc-btn" type="button">Gunakan Lokasi Perangkat Ini</button>
            <button class="btn sm ghost" id="d-loc-switch" type="button" hidden></button>
          </div>
        </div>
        <div class="stat-value" id="d-gps">–</div>
        <div class="stat-sub" id="d-coord"></div>
        <div id="d-gps-error"></div>
      </article>
    </section>

    <section class="grid cols-3">
      <article class="card stat">
        <div class="stat-label">Transaksi Hari Ini</div>
        <div class="stat-value" id="d-trx">–</div>
        <div class="stat-sub" id="d-trx-kg"></div>
      </article>
      <article class="card stat">
        <div class="stat-label">Pendapatan Hari Ini</div>
        <div class="stat-value" id="d-pendapatan">–</div>
        <div class="stat-sub"><a href="#/laporan">Lihat laporan &rarr;</a></div>
      </article>
      <article class="card stat">
        <div class="stat-label">Antar-Jemput Aktif</div>
        <div class="stat-value" id="d-jemput">–</div>
        <div class="stat-sub"><a href="#/antar-jemput">Kelola antar-jemput &rarr;</a></div>
      </article>
    </section>

    <section class="card">
      <div class="card-head">
        <div>
          <h2>Data Hasil Penimbangan Terbaru</h2>
          <p class="muted">10 pencatatan terakhir — dari transaksi (tombol "Ambil dari Timbangan") atau tombol di samping.</p>
        </div>
        <button class="btn primary" id="d-catat" type="button" disabled>Catat Pembacaan Saat Ini</button>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Dicatat</th><th class="num">Berat</th><th>Waktu Alat</th><th>GPS</th><th>Sumber</th><th>Keterangan</th></tr></thead>
          <tbody id="d-rows"><tr><td colspan="6" class="empty">Memuat…</td></tr></tbody>
        </table>
      </div>
    </section>`;

  const $ = (s) => el.querySelector(s);
  const unsubs = [];
  let browserLoc = null; // fallback lokasi dari browser { lat, lng, akurasi, waktu }
  let preferBrowser = false;
  let lastDeviceGpsValid = false;
  let locating = false;

  const locBtn = $("#d-loc-btn");
  const locSwitch = $("#d-loc-switch");
  const gpsError = $("#d-gps-error");

  function renderGpsCard(d) {
    const deviceOk = hasValidDeviceGps(d);
    const useBrowser = !!browserLoc && (!deviceOk || preferBrowser);

    if (!locating) {
      locBtn.textContent = browserLoc ? "Perbarui Lokasi" : "Gunakan Lokasi Perangkat Ini";
      locBtn.disabled = false;
    }

    if (deviceOk && browserLoc) {
      locSwitch.hidden = false;
      locSwitch.textContent = useBrowser ? "Gunakan GPS Alat" : "Lihat Lokasi Browser";
    } else {
      locSwitch.hidden = true;
    }

    if (useBrowser) {
      const lat = Number(browserLoc.lat);
      const lng = Number(browserLoc.lng);
      const akurasi = Number.isFinite(browserLoc.akurasi) ? Math.max(0, Math.round(browserLoc.akurasi)) : 0;
      const coord = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      const warn =
        akurasi > 100
          ? `<div class="alert warning" role="alert">Akurasi rendah (±${esc(akurasi)} m) — lokasi dari Wi-Fi/IP perangkat. Untuk hasil lebih akurat, gunakan HP di area terbuka.</div>`
          : "";
      $("#d-gps").innerHTML = '<span class="badge primary">Lokasi perangkat (browser)</span>';
      $("#d-coord").innerHTML = `
        <div class="loc-meta">
          <span>${esc(coord)}</span>
          <span class="badge ${akurasi > 100 ? "warning" : "success"}">±${esc(akurasi)} m</span>
          <a class="loc-link" href="${esc(mapsUrl(lat, lng))}" target="_blank" rel="noopener">Lihat di Google Maps</a>
        </div>
        ${warn}`;
    } else if (deviceOk) {
      const lat = Number(d.lat);
      const lng = Number(d.lng);
      const coord = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      $("#d-gps").innerHTML = '<span class="badge success">GPS valid</span>';
      $("#d-coord").innerHTML = `${esc(coord)} · <a class="loc-link" href="${esc(mapsUrl(lat, lng))}" target="_blank" rel="noopener">Lihat di Google Maps</a>`;
    } else if (!d) {
      $("#d-gps").textContent = "–";
      $("#d-coord").textContent = "Belum ada data dari perangkat timbangan. Anda dapat menggunakan lokasi perangkat ini.";
    } else {
      $("#d-gps").innerHTML = '<span class="badge warning">Belum fix</span>';
      $("#d-coord").textContent = "Modul GPS belum mendapat sinyal satelit.";
    }
  }

  locBtn.addEventListener("click", async () => {
    gpsError.innerHTML = "";
    locating = true;
    locBtn.disabled = true;
    locBtn.textContent = "Mencari lokasi...";
    try {
      const lok = await getDeviceLocation();
      if (!el.isConnected) return;
      browserLoc = lok;
      preferBrowser = !hasValidDeviceGps(getScaleState().data);
      if (lok.akurasi > 100) {
        toast(`Lokasi perangkat diambil dengan akurasi rendah (±${lok.akurasi} m).`, "warning");
      } else {
        toast(`Lokasi perangkat berhasil diambil (±${lok.akurasi} m).`, "success");
      }
    } catch (err) {
      if (!el.isConnected) return;
      gpsError.innerHTML = `<div class="alert danger" role="alert">${esc(err?.message || "Gagal mengambil lokasi perangkat.")}</div>`;
    } finally {
      locating = false;
      if (el.isConnected) {
        locBtn.disabled = false;
        renderGpsCard(getScaleState().data);
      }
    }
  });

  locSwitch.addEventListener("click", () => {
    preferBrowser = !preferBrowser;
    renderGpsCard(getScaleState().data);
  });

  // ---- Realtime timbangan ----
  unsubs.push(
    subscribeScale((s) => {
      const d = s.data;
      $("#d-hero").classList.toggle("stale", !s.online);
      $("#d-catat").disabled = !(s.online && s.berat > 0);

      if (s.error) {
        $("#d-berat").textContent = "–";
        $("#d-gram").textContent = "Tidak bisa membaca data: " + s.error.message;
      } else if (!s.loaded) {
        $("#d-gram").textContent = "Menghubungkan…";
      } else if (!d) {
        $("#d-berat").textContent = "–";
        $("#d-gram").textContent = "Belum ada data dari perangkat.";
      } else {
        $("#d-berat").textContent = s.berat == null ? "–" : num(s.berat / 1000, 2) + " kg";
        $("#d-gram").textContent =
          (s.berat == null ? "" : num(s.berat, 1) + " gram") + (s.online ? "" : " · data terakhir (perangkat offline)");
      }

      $("#d-status").innerHTML = !s.loaded
        ? '<span class="status-dot"></span>–'
        : s.online
          ? '<span class="status-dot on"></span>Online'
          : '<span class="status-dot off"></span>Offline';
      $("#d-age").textContent =
        s.ageMs != null
          ? `Update ${fmtAge(s.ageMs)} (batas ${OFFLINE_MS / 1000} dtk)`
          : "Belum pernah mengirim data";

      $("#d-jam").textContent = d?.waktu ? fmtTime(d.waktu) : "–";
      $("#d-tgl").textContent = d?.waktu ? fmtDate(d.waktu, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";

      const deviceOk = hasValidDeviceGps(d);
      // Jika GPS alat baru menjadi valid, prioritaskan kembali sinyal dari alat fisik.
      if (!lastDeviceGpsValid && deviceOk) {
        preferBrowser = false;
      }
      lastDeviceGpsValid = deviceOk;
      renderGpsCard(d);
    })
  );

  $("#d-catat").addEventListener("click", async (e) => {
    const s = getScaleState();
    if (!s.online || !(s.berat > 0)) return toast("Perangkat offline atau berat 0.", "warning");
    const d = s.data;
    const deviceOk = hasValidDeviceGps(d);
    const useFallback = !deviceOk && !!browserLoc;
    e.currentTarget.disabled = true;
    try {
      await push(ref(db, "penimbangan"), {
        beratGram: s.berat,
        gps_valid: deviceOk || useFallback,
        lat: deviceOk ? Number(d.lat) : useFallback ? Number(browserLoc.lat) : null,
        lng: deviceOk ? Number(d.lng) : useFallback ? Number(browserLoc.lng) : null,
        sumberGps: deviceOk ? "alat" : useFallback ? "browser" : null,
        waktuAlat: Number(d.waktu) || null,
        dicatatPada: serverTimestamp(),
        sumber: "dashboard",
        keterangan: useFallback ? "Dicatat dari dashboard (lokasi browser)" : "Dicatat dari dashboard",
        dicatatOleh: user.email || "",
      });
      toast(`Pembacaan ${fmtGram(s.berat)} dicatat.`, "success");
    } catch (err) {
      toast("Gagal mencatat: " + err.message, "error");
    }
  });

  // ---- Tabel penimbangan terbaru ----
  unsubs.push(
    listen(query(ref(db, "penimbangan"), orderByChild("dicatatPada"), limitToLast(10)), (snap) => {
      const rows = snapToList(snap).reverse();
      $("#d-rows").innerHTML = rows.length
        ? rows
            .map((p) => {
              const gpsCell =
                p.gps_valid && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng))
                  ? `${esc(`${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`)}${p.sumberGps === "browser" ? ' <span class="muted">(browser)</span>' : ""}`
                  : '<span class="muted">tidak valid</span>';
              return `<tr>
                <td class="nowrap">${fmtDateTime(p.dicatatPada)}</td>
                <td class="num"><b>${fmtGram(p.beratGram)}</b></td>
                <td class="nowrap">${p.waktuAlat ? fmtDateTime(p.waktuAlat) : "–"}</td>
                <td class="nowrap">${gpsCell}</td>
                <td><span class="badge ${p.sumber === "transaksi" ? "primary" : "neutral"}">${p.sumber === "transaksi" ? "Transaksi" : "Dashboard"}</span></td>
                <td>${esc(p.keterangan || "")}</td>
              </tr>`;
            })
            .join("")
        : '<tr><td colspan="6" class="empty">Belum ada data penimbangan yang dicatat.</td></tr>';
    })
  );

  // ---- Ringkasan hari ini ----
  unsubs.push(
    listen(query(ref(db, "transaksi"), orderByChild("createdAt"), startAt(startOfDay(new Date()).getTime())), (snap) => {
      const list = snapToList(snap);
      const kg = list.reduce((a, t) => a + (Number(t.beratKg) || 0), 0);
      $("#d-trx").textContent = list.length;
      $("#d-trx-kg").textContent = `Total ${num(kg)} kg cucian`;
      $("#d-pendapatan").textContent = rupiah(list.reduce((a, t) => a + (Number(t.total) || 0), 0));
    })
  );

  const jemputCount = { dijemput: 0, diantar: 0 };
  const showJemput = () => {
    $("#d-jemput").textContent = jemputCount.dijemput + jemputCount.diantar;
  };
  for (const st of ["dijemput", "diantar"]) {
    unsubs.push(
      listen(query(ref(db, "jemput"), orderByChild("status"), equalTo(st)), (snap) => {
        jemputCount[st] = snap.numChildren();
        showJemput();
      })
    );
  }

  return () => unsubs.forEach((u) => u());
}
