import { db, ref, get, push, update, remove, query, orderByChild, limitToLast, serverTimestamp, listen } from "../firebase.js";
import {
  STATUS_JEMPUT, esc, fmtDateTime, snapToList, toast, openModal, confirmDialog, waLink,
  toDateTimeInput, startOfDay, endOfDay, hashParams, getDeviceLocation,
} from "../utils.js";

function normalizeLokasi(lok) {
  if (!lok || typeof lok !== "object") return null;
  const lat = Number(lok.lat);
  const lng = Number(lok.lng);
  const akurasi = Number(lok.akurasi);
  const waktu = Number(lok.waktu);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return null;
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) return null;
  return {
    lat,
    lng,
    akurasi: Number.isFinite(akurasi) && akurasi >= 0 ? Math.round(akurasi) : 0,
    waktu: Number.isFinite(waktu) ? waktu : Date.now(),
  };
}

function mapsUrl(lok) {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${lok.lat},${lok.lng}`)}`;
}

export default function render(el, { user }) {
  let jemput = [];
  let members = [];
  let petugas = [];
  let trxAktif = [];
  let filter = "aktif";
  let search = "";

  el.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>Antar Jemput</h2>
          <p class="muted">Pencatatan jadwal, alamat, status proses, dan petugas yang bertanggung jawab.</p>
        </div>
        <button class="btn primary" id="j-add" type="button">+ Jadwal Baru</button>
      </div>
      <div class="toolbar">
        <div class="seg" id="j-filter">
          <button type="button" data-f="aktif" class="active">Aktif</button>
          ${Object.entries(STATUS_JEMPUT).map(([k, v]) => `<button type="button" data-f="${k}">${v}</button>`).join("")}
          <button type="button" data-f="semua">Semua</button>
        </div>
        <div class="field grow"><input type="search" id="j-search" placeholder="Cari nama / alamat / petugas…" aria-label="Cari jadwal" /></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Jadwal</th><th>Pelanggan</th><th>Alamat</th><th>Petugas</th><th>Transaksi</th><th>Status</th><th></th></tr></thead>
          <tbody id="j-rows"><tr><td colspan="7" class="empty">Memuat…</td></tr></tbody>
        </table>
      </div>
    </section>`;

  const $ = (s) => el.querySelector(s);

  function renderRows() {
    const q = search.toLowerCase();
    const now = Date.now();
    const today0 = startOfDay(now).getTime();
    const today1 = endOfDay(now).getTime();
    let rows = jemput.filter(
      (j) =>
        (filter === "semua" || (filter === "aktif" ? j.status !== "selesai" : j.status === filter)) &&
        (!q || `${j.nama} ${j.alamat} ${j.petugas} ${j.noHp}`.toLowerCase().includes(q))
    );
    rows = rows.sort((a, b) => (filter === "selesai" || filter === "semua" ? b.jadwal - a.jadwal : a.jadwal - b.jadwal));

    $("#j-rows").innerHTML = rows.length
      ? rows
          .map((j) => {
            const wa = waLink(j.noHp);
            const lok = normalizeLokasi(j.lokasi);
            const mapHref = lok ? mapsUrl(lok) : null;
            let tanda = "";
            if (j.status !== "selesai") {
              if (j.jadwal >= today0 && j.jadwal <= today1) tanda = '<span class="badge primary">Hari ini</span>';
              else if (j.jadwal < now) tanda = '<span class="badge danger">Terlewat</span>';
            }
            return `<tr>
              <td class="nowrap"><b>${fmtDateTime(j.jadwal)}</b><span class="cell-sub">${tanda}</span></td>
              <td>${esc(j.nama)}<span class="cell-sub">${esc(j.noHp || "–")}${wa ? ` · <a href="${esc(wa)}" target="_blank" rel="noopener">WA</a>` : ""}</span></td>
              <td class="cell-wrap">${esc(j.alamat)}${j.catatan ? `<span class="cell-sub">${esc(j.catatan)}</span>` : ""}${mapHref ? `<span class="cell-sub"><a class="loc-link" href="${esc(mapHref)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>Lihat peta${lok.akurasi ? ` (±${esc(lok.akurasi)} m)` : ""}</a></span>` : ""}</td>
              <td class="nowrap">${esc(j.petugas || "–")}</td>
              <td class="nowrap">${j.kodeTransaksi ? esc(j.kodeTransaksi) : '<span class="muted">–</span>'}</td>
              <td><select data-status="${j.id}" aria-label="Status jadwal ${esc(j.nama)}">
                ${Object.entries(STATUS_JEMPUT).map(([k, v]) => `<option value="${k}" ${k === j.status ? "selected" : ""}>${v}</option>`).join("")}
              </select></td>
              <td class="nowrap">
                <button class="btn sm" type="button" data-edit="${j.id}">Ubah</button>
                <button class="btn sm ghost text-danger" type="button" data-del="${j.id}">Hapus</button>
              </td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="7" class="empty">${jemput.length ? "Tidak ada jadwal pada filter ini." : "Belum ada jadwal antar-jemput."}</td></tr>`;
  }

  /** j = data jadwal yang diedit; preset = isian awal (mis. dari transaksi). */
  function openForm(j = null, preset = {}) {
    const v = { ...preset, ...(j || {}) };
    const jadwal = v.jadwal || Math.ceil((Date.now() + 30 * 60000) / (15 * 60000)) * 15 * 60000;
    const trxOptions = [...trxAktif];
    if (v.transaksiId && !trxOptions.some((t) => t.id === v.transaksiId)) {
      trxOptions.unshift({ id: v.transaksiId, kode: v.kodeTransaksi || "(transaksi)", namaPelanggan: v.nama });
    }

    let currentLokasi = normalizeLokasi(v.lokasi);

    const { form } = openModal({
      title: j ? "Ubah Jadwal Antar-Jemput" : "Jadwal Antar-Jemput Baru",
      body: `
        <div class="field"><label for="j-member">Ambil data dari member</label>
          <select id="j-member" name="memberId">
            <option value="">— isi manual / non-member —</option>
            ${members.map((m) => `<option value="${m.id}" ${m.id === v.memberId ? "selected" : ""}>${esc(m.nama)} — ${esc(m.noHp || "")}</option>`).join("")}
          </select></div>
        <div class="row-2">
          <div class="field"><label for="j-nama">Nama Pelanggan</label><input id="j-nama" name="nama" required maxlength="80" value="${esc(v.nama)}" /></div>
          <div class="field"><label for="j-hp">No. HP</label><input id="j-hp" name="noHp" type="tel" value="${esc(v.noHp)}" /></div>
        </div>
        <div class="field"><label for="j-alamat">Alamat Pelanggan</label><textarea id="j-alamat" name="alamat" required maxlength="300">${esc(v.alamat)}</textarea></div>
        <div class="field">
          <span class="label">Titik Lokasi (opsional)</span>
          <div class="loc-row">
            <button type="button" class="btn sm" id="j-loc-btn">${currentLokasi ? "Ambil Ulang" : "Ambil Lokasi Saya"}</button>
            <button type="button" class="btn sm ghost text-danger" id="j-loc-clear" ${currentLokasi ? "" : "hidden"}>Hapus lokasi</button>
          </div>
          <div id="j-loc-preview"></div>
          <div id="j-loc-error"></div>
        </div>
        <div class="row-2">
          <div class="field"><label for="j-jadwal">Jadwal (tanggal & jam)</label><input id="j-jadwal" name="jadwal" type="datetime-local" required value="${toDateTimeInput(jadwal)}" /></div>
          <div class="field"><label for="j-petugas">Petugas</label>
            <input id="j-petugas" name="petugas" list="j-petugas-list" required maxlength="60" value="${esc(v.petugas)}" placeholder="${petugas.length ? "Pilih / ketik nama" : "Ketik nama petugas"}" />
            <datalist id="j-petugas-list">${petugas.map((p) => `<option value="${esc(p.nama)}"></option>`).join("")}</datalist>
          </div>
        </div>
        <div class="row-2">
          <div class="field"><label for="j-status">Status Proses</label>
            <select id="j-status" name="status">${Object.entries(STATUS_JEMPUT).map(([k, l]) => `<option value="${k}" ${k === (v.status || "dijemput") ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="field"><label for="j-trx">Transaksi terkait (opsional)</label>
            <select id="j-trx" name="transaksiId">
              <option value="">— tidak ada —</option>
              ${trxOptions.map((t) => `<option value="${t.id}" ${t.id === v.transaksiId ? "selected" : ""}>${esc(t.kode)} — ${esc(t.namaPelanggan)}</option>`).join("")}
            </select></div>
        </div>
        <div class="field"><label for="j-catatan">Catatan (opsional)</label><input id="j-catatan" name="catatan" maxlength="200" value="${esc(v.catatan)}" placeholder="mis. patokan rumah" /></div>`,
      onSubmit: async (f) => {
        const t = trxOptions.find((x) => x.id === f.transaksiId.value);
        const data = {
          memberId: f.memberId.value,
          nama: f.nama.value.trim(),
          noHp: f.noHp.value.trim(),
          alamat: f.alamat.value.trim(),
          jadwal: new Date(f.jadwal.value).getTime(),
          petugas: f.petugas.value.trim(),
          status: f.status.value,
          transaksiId: t?.id || "",
          kodeTransaksi: t?.kode || "",
          catatan: f.catatan.value.trim(),
          updatedAt: serverTimestamp(),
        };
        if (currentLokasi) {
          data.lokasi = {
            lat: currentLokasi.lat,
            lng: currentLokasi.lng,
            akurasi: currentLokasi.akurasi,
            waktu: currentLokasi.waktu,
          };
        } else if (j && j.lokasi) {
          data.lokasi = null;
        }
        if (!Number.isFinite(data.jadwal)) return toast("Jadwal tidak valid.", "warning"), false;
        if (j) {
          await update(ref(db, `jemput/${j.id}`), data);
          toast("Jadwal diperbarui.", "success");
        } else {
          await push(ref(db, "jemput"), { ...data, createdAt: serverTimestamp(), dibuatOleh: user.email || "" });
          toast("Jadwal antar-jemput ditambahkan.", "success");
        }
      },
    });

    const locBtn = form.querySelector("#j-loc-btn");
    const locClear = form.querySelector("#j-loc-clear");
    const locPreview = form.querySelector("#j-loc-preview");
    const locError = form.querySelector("#j-loc-error");

    function renderLokasiPreview() {
      if (!currentLokasi) {
        locBtn.textContent = "Ambil Lokasi Saya";
        locClear.hidden = true;
        locPreview.innerHTML = '<span class="hint">Opsional. Tekan tombol di atas untuk mencatat koordinat lokasi saat ini.</span>';
        return;
      }
      const coord = `${currentLokasi.lat.toFixed(6)}, ${currentLokasi.lng.toFixed(6)}`;
      const akurasi = currentLokasi.akurasi;
      const warn =
        akurasi > 100
          ? `<div class="alert warning" role="alert">Akurasi rendah (±${esc(akurasi)} m), disarankan mengambil lokasi dari HP di area terbuka.</div>`
          : "";
      locBtn.textContent = "Ambil Ulang";
      locClear.hidden = false;
      locPreview.innerHTML = `
        <div class="loc-box">
          <div class="loc-meta">
            <span><b>${esc(coord)}</b></span>
            <span class="badge ${akurasi > 100 ? "warning" : "success"}">±${esc(akurasi)} m</span>
            <a class="loc-link" href="${esc(mapsUrl(currentLokasi))}" target="_blank" rel="noopener">Lihat di Google Maps</a>
          </div>
          ${warn}
        </div>`;
    }
    renderLokasiPreview();

    locBtn.addEventListener("click", async () => {
      locError.innerHTML = "";
      locBtn.disabled = true;
      locBtn.textContent = "Mencari lokasi...";
      try {
        const lok = await getDeviceLocation();
        if (!form.isConnected) return;
        currentLokasi = lok;
        renderLokasiPreview();
        if (lok.akurasi > 100) {
          toast(`Lokasi diambil dengan akurasi rendah (±${lok.akurasi} m).`, "warning");
        } else {
          toast(`Lokasi berhasil diambil (±${lok.akurasi} m).`, "success");
        }
      } catch (err) {
        if (!form.isConnected) return;
        locError.innerHTML = `<div class="alert danger" role="alert">${esc(err?.message || "Gagal mengambil lokasi.")}</div>`;
        locBtn.textContent = currentLokasi ? "Ambil Ulang" : "Ambil Lokasi Saya";
      } finally {
        if (form.isConnected) locBtn.disabled = false;
      }
    });

    locClear.addEventListener("click", () => {
      currentLokasi = null;
      locError.innerHTML = "";
      renderLokasiPreview();
    });

    form.memberId.addEventListener("change", () => {
      const m = members.find((x) => x.id === form.memberId.value);
      if (!m) return;
      form.nama.value = m.nama || "";
      form.noHp.value = m.noHp || "";
      form.alamat.value = m.alamat || "";
    });
  }

  $("#j-add").addEventListener("click", () => openForm());
  $("#j-filter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    filter = b.dataset.f;
    $("#j-filter").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    renderRows();
  });
  $("#j-search").addEventListener("input", (e) => {
    search = e.target.value.trim();
    renderRows();
  });
  $("#j-rows").addEventListener("change", async (e) => {
    const id = e.target.dataset.status;
    if (!id) return;
    try {
      await update(ref(db, `jemput/${id}`), { status: e.target.value, updatedAt: serverTimestamp() });
      toast(`Status diubah menjadi ${STATUS_JEMPUT[e.target.value]}.`, "success");
    } catch (err) {
      toast("Gagal mengubah status: " + err.message, "error");
    }
  });
  $("#j-rows").addEventListener("click", async (e) => {
    const editId = e.target.closest("[data-edit]")?.dataset.edit;
    const delId = e.target.closest("[data-del]")?.dataset.del;
    if (editId) openForm(jemput.find((x) => x.id === editId));
    if (delId) {
      const j = jemput.find((x) => x.id === delId);
      if (!(await confirmDialog(`Hapus jadwal antar-jemput ${j?.nama} (${fmtDateTime(j?.jadwal)})?`, { title: "Hapus Jadwal" }))) return;
      try {
        await remove(ref(db, `jemput/${delId}`));
        toast("Jadwal dihapus.", "success");
      } catch (err) {
        toast("Gagal menghapus: " + err.message, "error");
      }
    }
  });

  const unsubs = [
    listen(query(ref(db, "jemput"), orderByChild("jadwal"), limitToLast(300)), (snap) => {
      jemput = snapToList(snap);
      renderRows();
    }),
    listen(ref(db, "members"), (snap) => {
      members = snapToList(snap).sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
    }),
    listen(ref(db, "pengaturan/petugas"), (snap) => {
      petugas = snapToList(snap).sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
    }),
    listen(query(ref(db, "transaksi"), orderByChild("createdAt"), limitToLast(100)), (snap) => {
      trxAktif = snapToList(snap).reverse().filter((t) => t.status !== "selesai");
    }),
  ];

  // Dibuka dari halaman Transaksi: #/antar-jemput?trx=ID
  const trxId = hashParams().get("trx");
  if (trxId) {
    history.replaceState(null, "", "#/antar-jemput");
    get(ref(db, `transaksi/${trxId}`))
      .then(async (s) => {
        const t = s.val();
        if (!t || !el.isConnected) return;
        // pastikan daftar member/petugas sudah termuat sebelum form dibuka
        const [ms, ps] = await Promise.all([get(ref(db, "members")), get(ref(db, "pengaturan/petugas"))]);
        members = snapToList(ms).sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
        petugas = snapToList(ps);
        if (!el.isConnected) return;
        openForm(null, {
          memberId: t.memberId || "",
          nama: t.namaPelanggan,
          noHp: t.noHp,
          alamat: t.alamat,
          transaksiId: trxId,
          kodeTransaksi: t.kode,
        });
      })
      .catch((err) => toast("Gagal memuat transaksi: " + err.message, "error"));
  }

  return () => unsubs.forEach((u) => u());
}
