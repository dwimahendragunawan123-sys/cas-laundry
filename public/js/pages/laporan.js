import { db, ref, get, query, orderByChild, startAt, endAt } from "../firebase.js";
import {
  LAYANAN, num, rupiah, snapToList, toast, downloadCsv, fmtDate,
  toDateInput, fromDateInput, startOfDay, endOfDay, addDays, startOfWeek, pad,
} from "../utils.js";

const NAMA_PERIODE = { harian: "Harian", mingguan: "Mingguan", bulanan: "Bulanan" };

function defaultRange(periode) {
  const today = new Date();
  if (periode === "harian") return [new Date(today.getFullYear(), today.getMonth(), 1), today];
  if (periode === "mingguan") return [startOfWeek(addDays(today, -7 * 7)), today];
  return [new Date(today.getFullYear(), 0, 1), today];
}

function bucketStart(d, periode) {
  if (periode === "harian") return startOfDay(d);
  if (periode === "mingguan") return startOfWeek(d);
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function nextBucket(d, periode) {
  if (periode === "harian") return addDays(d, 1);
  if (periode === "mingguan") return addDays(d, 7);
  return new Date(d.getFullYear(), d.getMonth() + 1, 1);
}
function bucketKey(d, periode) {
  const s = bucketStart(d, periode);
  return periode === "bulanan" ? `${s.getFullYear()}-${pad(s.getMonth() + 1)}` : toDateInput(s);
}
function bucketLabel(s, periode) {
  if (periode === "harian") return fmtDate(s, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  if (periode === "mingguan") return `${fmtDate(s, { day: "numeric", month: "short" })} – ${fmtDate(addDays(s, 6), { day: "numeric", month: "short", year: "numeric" })}`;
  return fmtDate(s, { month: "long", year: "numeric" });
}
const emptyAgg = () => ({
  jumlah: 0, kg: 0, total: 0,
  layanan: Object.fromEntries(Object.keys(LAYANAN).map((k) => [k, { jumlah: 0, kg: 0, total: 0 }])),
});

export default function render(el) {
  let hasil = null;

  const [d0, d1] = defaultRange("harian");
  el.innerHTML = `
    <section class="card">
      <div class="card-head no-print">
        <div><h2>Laporan Transaksi</h2><p class="muted">Rekap otomatis jumlah transaksi, berat cucian, dan pendapatan.</p></div>
        <div class="actions">
          <button class="btn" type="button" id="l-csv">Unduh CSV</button>
          <button class="btn" type="button" id="l-print">Cetak / PDF</button>
        </div>
      </div>
      <form class="toolbar no-print" id="l-form">
        <div class="field"><label for="l-periode">Rekap per</label>
          <select id="l-periode">${Object.entries(NAMA_PERIODE).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
        <div class="field"><label for="l-dari">Dari</label><input type="date" id="l-dari" required value="${toDateInput(d0)}" /></div>
        <div class="field"><label for="l-sampai">Sampai</label><input type="date" id="l-sampai" required value="${toDateInput(d1)}" /></div>
        <div class="field"><label for="l-status">Status</label>
          <select id="l-status"><option value="semua">Semua transaksi</option><option value="selesai">Hanya yang selesai</option></select></div>
        <button class="btn primary" type="submit">Buat Laporan</button>
      </form>

      <div class="print-only" id="l-print-head"></div>
      <div class="summary" id="l-summary"></div>

      <h3 style="margin:.5rem 0 .75rem" id="l-judul">Rekap</h3>
      <div class="table-wrap" style="margin-bottom:1.25rem">
        <table class="table">
          <thead><tr><th>Periode</th><th class="num">Transaksi</th><th class="num">Berat</th>
            ${Object.values(LAYANAN).map((l) => `<th class="num">${l.label}</th>`).join("")}
            <th class="num">Pendapatan</th></tr></thead>
          <tbody id="l-rows"><tr><td colspan="${4 + Object.keys(LAYANAN).length}" class="empty">Memuat…</td></tr></tbody>
          <tfoot id="l-foot"></tfoot>
        </table>
      </div>

      <h3 style="margin:.5rem 0 .75rem">Rekap per Jenis Layanan</h3>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Layanan</th><th class="num">Transaksi</th><th class="num">Berat</th><th class="num">Pendapatan</th><th class="num">Porsi</th></tr></thead>
          <tbody id="l-layanan"></tbody>
        </table>
      </div>
    </section>`;

  const $ = (s) => el.querySelector(s);
  let loadToken = 0;

  $("#l-periode").addEventListener("change", (e) => {
    const [a, b] = defaultRange(e.target.value);
    $("#l-dari").value = toDateInput(a);
    $("#l-sampai").value = toDateInput(b);
    buat();
  });

  async function buat() {
    const periode = $("#l-periode").value;
    const dari = startOfDay(fromDateInput($("#l-dari").value));
    const sampai = endOfDay(fromDateInput($("#l-sampai").value));
    const hanyaSelesai = $("#l-status").value === "selesai";
    if (!(dari <= sampai)) return toast("Rentang tanggal tidak valid.", "warning");
    const token = ++loadToken;

    let list;
    try {
      const snap = await get(query(ref(db, "transaksi"), orderByChild("createdAt"), startAt(dari.getTime()), endAt(sampai.getTime())));
      if (token !== loadToken || !el.isConnected) return;
      list = snapToList(snap).filter((t) => !hanyaSelesai || t.status === "selesai");
    } catch (err) {
      console.error(err);
      return toast("Gagal membuat laporan: " + err.message, "error");
    }

    // Siapkan semua periode (termasuk yang kosong) agar laporan berurutan & lengkap
    const buckets = new Map();
    for (let s = bucketStart(dari, periode); s <= sampai; s = nextBucket(s, periode)) {
      buckets.set(bucketKey(s, periode), { label: bucketLabel(s, periode), ...emptyAgg() });
    }
    const all = emptyAgg();
    for (const t of list) {
      const b = buckets.get(bucketKey(new Date(t.createdAt), periode));
      const kg = Number(t.beratKg) || 0;
      const tot = Number(t.total) || 0;
      for (const agg of [b, all]) {
        if (!agg) continue;
        agg.jumlah++;
        agg.kg += kg;
        agg.total += tot;
        if (agg.layanan[t.layanan]) {
          agg.layanan[t.layanan].jumlah++;
          agg.layanan[t.layanan].kg += kg;
          agg.layanan[t.layanan].total += tot;
        }
      }
    }
    hasil = { periode, dari, sampai, hanyaSelesai, rows: [...buckets.values()], all };
    tampilkan();
  }

  function tampilkan() {
    const { periode, dari, sampai, hanyaSelesai, rows, all } = hasil;
    const rentang = `${fmtDate(dari, { day: "numeric", month: "long", year: "numeric" })} – ${fmtDate(sampai, { day: "numeric", month: "long", year: "numeric" })}`;
    const aktif = rows.filter((r) => r.jumlah > 0);
    const terbaik = aktif.reduce((a, r) => (!a || r.total > a.total ? r : a), null);

    $("#l-print-head").innerHTML = `<h2>Laporan Transaksi CAS Laundry</h2><p>Rekap ${NAMA_PERIODE[periode].toLowerCase()} · ${rentang}${hanyaSelesai ? " · hanya transaksi selesai" : ""}<br/>Dicetak: ${new Date().toLocaleString("id-ID")}</p>`;
    $("#l-judul").textContent = `Rekap ${NAMA_PERIODE[periode]} · ${rentang}`;
    $("#l-summary").innerHTML = `
      <div><span>Total pendapatan</span><b>${rupiah(all.total)}</b></div>
      <div><span>Jumlah transaksi</span><b>${all.jumlah}</b></div>
      <div><span>Total berat</span><b>${num(all.kg)} kg</b></div>
      <div><span>Rata-rata / transaksi</span><b>${all.jumlah ? rupiah(all.total / all.jumlah) : "–"}</b></div>
      <div><span>Periode tertinggi</span><b style="font-size:.95rem">${terbaik ? terbaik.label : "–"}</b></div>`;

    const cols = Object.keys(LAYANAN);
    $("#l-rows").innerHTML = rows
      .map(
        (r) => `<tr${r.jumlah ? "" : ' class="muted"'}>
          <td class="nowrap">${r.label}</td>
          <td class="num">${r.jumlah}</td>
          <td class="num">${num(r.kg)} kg</td>
          ${cols.map((k) => `<td class="num">${r.layanan[k].total ? rupiah(r.layanan[k].total) : "–"}</td>`).join("")}
          <td class="num"><b>${rupiah(r.total)}</b></td>
        </tr>`
      )
      .join("");
    $("#l-foot").innerHTML = `<tr><td>Total</td><td class="num">${all.jumlah}</td><td class="num">${num(all.kg)} kg</td>
      ${cols.map((k) => `<td class="num">${rupiah(all.layanan[k].total)}</td>`).join("")}
      <td class="num">${rupiah(all.total)}</td></tr>`;

    $("#l-layanan").innerHTML = cols
      .map((k) => {
        const l = all.layanan[k];
        return `<tr><td>${LAYANAN[k].label}</td><td class="num">${l.jumlah}</td><td class="num">${num(l.kg)} kg</td>
          <td class="num">${rupiah(l.total)}</td><td class="num">${all.total ? num((l.total / all.total) * 100, 1) + "%" : "–"}</td></tr>`;
      })
      .join("");
  }

  $("#l-form").addEventListener("submit", (e) => {
    e.preventDefault();
    buat();
  });
  $("#l-print").addEventListener("click", () => window.print());
  $("#l-csv").addEventListener("click", () => {
    if (!hasil) return;
    const cols = Object.keys(LAYANAN);
    const { rows, all, periode } = hasil;
    downloadCsv(`laporan-${periode}_${$("#l-dari").value}_sd_${$("#l-sampai").value}.csv`, [
      ["Periode", "Jumlah Transaksi", "Berat (kg)", ...cols.map((k) => `Pendapatan ${LAYANAN[k].label}`), "Total Pendapatan"],
      ...rows.map((r) => [r.label, r.jumlah, r.kg.toFixed(2), ...cols.map((k) => r.layanan[k].total), r.total]),
      ["TOTAL", all.jumlah, all.kg.toFixed(2), ...cols.map((k) => all.layanan[k].total), all.total],
    ]);
  });

  buat();
  return () => {
    loadToken++;
  };
}
