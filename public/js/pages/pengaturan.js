import { db, ref, set, push, remove, serverTimestamp, listen } from "../firebase.js";
import { LAYANAN, DEFAULT_TARIF, OFFLINE_MS, esc, rupiah, fmtDateTime, snapToList, toast, confirmDialog } from "../utils.js";

export default function render(el, { user }) {
  let tarif = { ...DEFAULT_TARIF };
  let petugas = [];
  let tarifDisimpan = false;

  el.innerHTML = `
    <div class="grid split">
      <form class="card" id="p-tarif">
        <div class="card-head"><div><h2>Tarif Layanan per Kg</h2><p class="muted" id="p-tarif-info">Memuat…</p></div></div>
        ${Object.entries(LAYANAN)
          .map(
            ([k, v]) => `<div class="field">
              <label for="p-${k}">${v.label} <span class="hint">— ${v.desc}</span></label>
              <div class="input-group"><span class="btn ghost" aria-hidden="true" style="cursor:default">Rp</span>
              <input id="p-${k}" name="${k}" type="number" min="0" step="100" required inputmode="numeric" /><span class="btn ghost" aria-hidden="true" style="cursor:default">/kg</span></div>
            </div>`
          )
          .join("")}
        <div class="alert info">Perubahan tarif hanya berlaku untuk transaksi baru. Transaksi lama tetap menyimpan tarif saat transaksi dibuat.</div>
        <div class="actions"><button class="btn primary" type="submit">Simpan Tarif</button></div>
      </form>

      <section class="card">
        <div class="card-head"><div><h2>Daftar Petugas</h2><p class="muted">Dipakai sebagai pilihan petugas di halaman Antar Jemput.</p></div></div>
        <form class="input-group" id="p-petugas-form" style="margin-bottom:1rem">
          <input name="nama" required maxlength="60" placeholder="Nama petugas" aria-label="Nama petugas" />
          <button class="btn primary" type="submit">Tambah</button>
        </form>
        <ul class="list-simple" id="p-petugas"><li class="empty">Memuat…</li></ul>

        <div class="card-head" style="margin-top:1.5rem"><div><h2>Info Sistem</h2></div></div>
        <ul class="list-simple">
          <li><span class="muted">Akun</span><span>${esc(user.email)}</span></li>
          <li><span class="muted">Path data timbangan</span><code>timbangan/terkini</code></li>
          <li><span class="muted">Batas status offline</span><span>${OFFLINE_MS / 1000} detik</span></li>
        </ul>
      </section>
    </div>`;

  const $ = (s) => el.querySelector(s);
  const form = $("#p-tarif");
  let dirty = false;
  form.addEventListener("input", () => (dirty = true));

  function fillTarif() {
    if (dirty) return; // jangan timpa isian yang sedang diedit
    for (const k of Object.keys(LAYANAN)) form[k].value = tarif[k];
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = {};
    for (const k of Object.keys(LAYANAN)) {
      const v = Math.round(Number(form[k].value));
      if (!(v >= 0)) return toast(`Tarif ${LAYANAN[k].label} tidak valid.`, "warning");
      data[k] = v;
    }
    try {
      await set(ref(db, "pengaturan/tarif"), { ...data, updatedAt: serverTimestamp(), updatedBy: user.email || "" });
      dirty = false;
      toast("Tarif disimpan: " + Object.keys(LAYANAN).map((k) => `${LAYANAN[k].label} ${rupiah(data[k])}`).join(", "), "success");
    } catch (err) {
      toast("Gagal menyimpan tarif: " + err.message, "error");
    }
  });

  $("#p-petugas-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nama = e.target.nama.value.trim();
    if (!nama) return;
    if (petugas.some((p) => p.nama.toLowerCase() === nama.toLowerCase())) return toast("Petugas sudah ada.", "warning");
    try {
      await push(ref(db, "pengaturan/petugas"), { nama, createdAt: serverTimestamp() });
      e.target.reset();
    } catch (err) {
      toast("Gagal menambah petugas: " + err.message, "error");
    }
  });
  $("#p-petugas").addEventListener("click", async (e) => {
    const id = e.target.closest("[data-del]")?.dataset.del;
    if (!id) return;
    const p = petugas.find((x) => x.id === id);
    if (!(await confirmDialog(`Hapus petugas "${p?.nama}"? Jadwal lama tetap menyimpan nama petugas.`, { title: "Hapus Petugas" }))) return;
    try {
      await remove(ref(db, `pengaturan/petugas/${id}`));
    } catch (err) {
      toast("Gagal menghapus: " + err.message, "error");
    }
  });

  const unsubs = [
    listen(ref(db, "pengaturan/tarif"), (snap) => {
      const v = snap.val();
      tarifDisimpan = !!v;
      tarif = { ...DEFAULT_TARIF, ...(v || {}) };
      $("#p-tarif-info").textContent = tarifDisimpan
        ? `Terakhir diubah ${fmtDateTime(v.updatedAt)}${v.updatedBy ? " oleh " + v.updatedBy : ""}.`
        : "Belum pernah disimpan — saat ini memakai tarif default. Sesuaikan lalu simpan.";
      fillTarif();
    }),
    listen(ref(db, "pengaturan/petugas"), (snap) => {
      petugas = snapToList(snap).sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
      $("#p-petugas").innerHTML = petugas.length
        ? petugas
            .map((p) => `<li><span>${esc(p.nama)}</span><button class="btn sm ghost text-danger" type="button" data-del="${p.id}">Hapus</button></li>`)
            .join("")
        : '<li class="empty">Belum ada petugas.</li>';
    }),
  ];

  return () => unsubs.forEach((u) => u());
}
