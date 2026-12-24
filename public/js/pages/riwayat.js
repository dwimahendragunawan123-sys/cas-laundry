import { db, ref, get, query, orderByChild, startAt, endAt } from "../firebase.js";
import {
  LAYANAN, esc, num, rupiah, fmtGram, fmtDateTime, snapToList, toast, badge, downloadCsv,
  toDateInput, fromDateInput, startOfDay, endOfDay, addDays,
} from "../utils.js";

export default function render(el) {
  let tab = "transaksi";
  let data = [];

  el.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div><h2>Riwayat Data</h2><p class="muted">Riwayat transaksi dan hasil penimbangan berdasarkan rentang tanggal.</p></div>
        <div class="seg" id="r-tab">
          <button type="button" data-tab="transaksi" class="active">Transaksi</button>
          <button type="button" data-tab="penimbangan">Penimbangan</button>
        </div>
      </div>
      <form class="toolbar" id="r-form">
        <div class="field"><label for="r-dari">Dari tanggal</label><input type="date" id="r-dari" required value="${toDateInput(addDays(new Date(), -6))}" /></div>
        <div class="field"><label for="r-sampai">Sampai tanggal</label><input type="date" id="r-sampai" required value="${toDateInput(new Date())}" /></div>
        <button class="btn primary" type="submit">Tampilkan</button>
        <button class="btn" type="button" id="r-csv">Unduh CSV</button>
      </form>
      <div class="summary" id="r-summary"></div>
      <div class="table-wrap">
        <table class="table">
          <thead id="r-head"></thead>
          <tbody id="r-rows"><tr><td class="empty">Memuat…</td></tr></tbody>
        </table>
      </div>
    </section>`;

  const $ = (s) => el.querySelector(s);
  let loadToken = 0;

  async function load() {
    const dari = startOfDay(fromDateInput($("#r-dari").value)).getTime();
    const sampai = endOfDay(fromDateInput($("#r-sampai").value)).getTime();
    if (!(dari <= sampai)) return toast("Rentang tanggal tidak valid.", "warning");
    const token = ++loadToken;
    const field = tab === "transaksi" ? "createdAt" : "dicatatPada";
    $("#r-rows").innerHTML = '<tr><td class="empty">Memuat…</td></tr>';
    try {
      const snap = await get(query(ref(db, tab), orderByChild(field), startAt(dari), endAt(sampai)));
      if (token !== loadToken || !el.isConnected) return;
      data = snapToList(snap).reverse();
      renderTable();
    } catch (err) {
      console.error(err);
      toast("Gagal memuat riwayat: " + err.message, "error");
    }
  }

  function renderTable() {
    if (tab === "transaksi") {
      $("#r-head").innerHTML = `<tr><th>Tanggal</th><th>Kode</th><th>Pelanggan</th><th>Layanan</th><th class="num">Berat</th><th>Sumber</th><th class="num">Total</th><th>Status</th></tr>`;
      const kg = data.reduce((a, t) => a + (Number(t.beratKg) || 0), 0);
      const total = data.reduce((a, t) => a + (Number(t.total) || 0), 0);
      $("#r-summary").innerHTML = `
        <div><span>Jumlah transaksi</span><b>${data.length}</b></div>
        <div><span>Total berat</span><b>${num(kg)} kg</b></div>
        <div><span>Total nilai</span><b>${rupiah(total)}</b></div>
        <div><span>Dari timbangan</span><b>${data.filter((t) => t.sumberBerat === "timbangan").length}</b></div>`;
      $("#r-rows").innerHTML = data.length
        ? data
            .map(
              (t) => `<tr>
                <td class="nowrap">${fmtDateTime(t.createdAt)}</td>
                <td class="nowrap">${esc(t.kode)}</td>
                <td>${esc(t.namaPelanggan)}</td>
                <td class="nowrap">${esc(LAYANAN[t.layanan]?.label || t.layanan)}</td>
                <td class="num">${num(t.beratKg)} kg</td>
                <td>${t.sumberBerat === "timbangan" ? '<span class="badge primary">Timbangan</span>' : '<span class="badge neutral">Manual</span>'}</td>
                <td class="num">${rupiah(t.total)}</td>
                <td>${badge(t.status)}</td>
              </tr>`
            )
            .join("")
        : '<tr><td colspan="8" class="empty">Tidak ada transaksi pada rentang tanggal ini.</td></tr>';
    } else {
      $("#r-head").innerHTML = `<tr><th>Dicatat</th><th class="num">Berat</th><th>Waktu Alat</th><th>GPS</th><th>Sumber</th><th>Keterangan</th><th>Oleh</th></tr>`;
      const totalG = data.reduce((a, p) => a + (Number(p.beratGram) || 0), 0);
      $("#r-summary").innerHTML = `
        <div><span>Jumlah penimbangan</span><b>${data.length}</b></div>
        <div><span>Total berat</span><b>${fmtGram(totalG)}</b></div>
        <div><span>Rata-rata</span><b>${data.length ? fmtGram(totalG / data.length) : "–"}</b></div>`;
      $("#r-rows").innerHTML = data.length
        ? data
            .map(
              (p) => `<tr>
                <td class="nowrap">${fmtDateTime(p.dicatatPada)}</td>
                <td class="num"><b>${fmtGram(p.beratGram)}</b></td>
                <td class="nowrap">${p.waktuAlat ? fmtDateTime(p.waktuAlat) : "–"}</td>
                <td class="nowrap">${p.gps_valid ? `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}` : '<span class="muted">tidak valid</span>'}</td>
                <td>${p.sumber === "transaksi" ? '<span class="badge primary">Transaksi</span>' : '<span class="badge neutral">Dashboard</span>'}</td>
                <td>${esc(p.keterangan || "")}</td>
                <td class="nowrap">${esc(p.dicatatOleh || "")}</td>
              </tr>`
            )
            .join("")
        : '<tr><td colspan="7" class="empty">Tidak ada data penimbangan pada rentang tanggal ini.</td></tr>';
    }
  }

  $("#r-form").addEventListener("submit", (e) => {
    e.preventDefault();
    load();
  });
  $("#r-tab").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b || b.dataset.tab === tab) return;
    tab = b.dataset.tab;
    $("#r-tab").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    data = [];
    load();
  });
  $("#r-csv").addEventListener("click", () => {
    if (!data.length) return toast("Tidak ada data untuk diunduh.", "warning");
    const periode = `${$("#r-dari").value}_sd_${$("#r-sampai").value}`;
    if (tab === "transaksi") {
      downloadCsv(`riwayat-transaksi_${periode}.csv`, [
        ["Tanggal", "Kode", "Pelanggan", "No HP", "Layanan", "Berat (kg)", "Sumber Berat", "Tarif/kg", "Total", "Status"],
        ...data.map((t) => [fmtDateTime(t.createdAt), t.kode, t.namaPelanggan, t.noHp, LAYANAN[t.layanan]?.label || t.layanan, t.beratKg, t.sumberBerat, t.tarif, t.total, t.status]),
      ]);
    } else {
      downloadCsv(`riwayat-penimbangan_${periode}.csv`, [
        ["Dicatat", "Berat (gram)", "Waktu Alat", "GPS Valid", "Lat", "Lng", "Sumber", "Keterangan", "Oleh"],
        ...data.map((p) => [fmtDateTime(p.dicatatPada), p.beratGram, p.waktuAlat ? fmtDateTime(p.waktuAlat) : "", p.gps_valid ? "ya" : "tidak", p.lat ?? "", p.lng ?? "", p.sumber, p.keterangan, p.dicatatOleh]),
      ]);
    }
  });

  load();
  return () => {
    loadToken++;
  };
}
