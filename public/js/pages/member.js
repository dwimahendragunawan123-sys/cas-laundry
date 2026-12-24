import { db, ref, push, update, remove, serverTimestamp, listen } from "../firebase.js";
import { esc, fmtDate, snapToList, toast, openModal, confirmDialog, waLink } from "../utils.js";

export default function render(el) {
  let members = [];
  let search = "";

  el.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2>Data Member</h2>
          <p class="muted" id="m-count">Memuat…</p>
        </div>
        <button class="btn primary" id="m-add" type="button">+ Tambah Member</button>
      </div>
      <div class="toolbar">
        <div class="field grow">
          <input type="search" id="m-search" placeholder="Cari nama, no. HP, atau alamat…" aria-label="Cari member" />
        </div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Nama</th><th>No. HP / WhatsApp</th><th>Alamat</th><th>Terdaftar</th><th></th></tr></thead>
          <tbody id="m-rows"><tr><td colspan="5" class="empty">Memuat…</td></tr></tbody>
        </table>
      </div>
    </section>`;

  const $ = (s) => el.querySelector(s);

  function renderRows() {
    const q = search.toLowerCase();
    const rows = members.filter((m) => !q || `${m.nama} ${m.noHp} ${m.alamat}`.toLowerCase().includes(q));
    $("#m-count").textContent = `${members.length} member terdaftar`;
    $("#m-rows").innerHTML = rows.length
      ? rows
          .map((m) => {
            const wa = waLink(m.noHp);
            return `<tr>
              <td><b>${esc(m.nama)}</b></td>
              <td class="nowrap">${esc(m.noHp || "–")}${wa ? ` <a class="btn sm ghost" href="${wa}" target="_blank" rel="noopener">WA</a>` : ""}</td>
              <td class="cell-wrap">${esc(m.alamat || "–")}</td>
              <td class="nowrap">${fmtDate(m.createdAt)}</td>
              <td class="nowrap">
                <button class="btn sm" data-edit="${m.id}" type="button">Ubah</button>
                <button class="btn sm ghost text-danger" data-del="${m.id}" type="button">Hapus</button>
              </td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="5" class="empty">${members.length ? "Tidak ada member yang cocok." : "Belum ada member. Klik “Tambah Member”."}</td></tr>`;
  }

  function openForm(m = null) {
    openModal({
      title: m ? "Ubah Member" : "Tambah Member",
      body: `
        <div class="field"><label for="f-nama">Nama</label>
          <input id="f-nama" name="nama" required maxlength="80" value="${esc(m?.nama)}" /></div>
        <div class="field"><label for="f-hp">No. HP / WhatsApp</label>
          <input id="f-hp" name="noHp" type="tel" inputmode="tel" required pattern="\\+?[0-9 ]{8,16}" title="Angka saja, 8–16 digit" placeholder="08xxxxxxxxxx" value="${esc(m?.noHp)}" /></div>
        <div class="field"><label for="f-alamat">Alamat</label>
          <textarea id="f-alamat" name="alamat" required maxlength="300">${esc(m?.alamat)}</textarea></div>`,
      onSubmit: async (f) => {
        const data = {
          nama: f.nama.value.trim(),
          noHp: f.noHp.value.trim(),
          alamat: f.alamat.value.trim(),
          updatedAt: serverTimestamp(),
        };
        if (!data.nama) return toast("Nama wajib diisi.", "warning"), false;
        if (m) {
          await update(ref(db, `members/${m.id}`), data);
          toast("Data member diperbarui.", "success");
        } else {
          await push(ref(db, "members"), { ...data, createdAt: serverTimestamp() });
          toast("Member baru ditambahkan.", "success");
        }
      },
    });
  }

  $("#m-add").addEventListener("click", () => openForm());
  $("#m-search").addEventListener("input", (e) => {
    search = e.target.value.trim();
    renderRows();
  });
  $("#m-rows").addEventListener("click", async (e) => {
    const editId = e.target.closest("[data-edit]")?.dataset.edit;
    const delId = e.target.closest("[data-del]")?.dataset.del;
    if (editId) openForm(members.find((m) => m.id === editId));
    if (delId) {
      const m = members.find((x) => x.id === delId);
      const ok = await confirmDialog(
        `Hapus member "${m?.nama}"? Riwayat transaksinya tetap tersimpan (nama pelanggan tercatat di tiap transaksi).`,
        { title: "Hapus Member" }
      );
      if (!ok) return;
      try {
        await remove(ref(db, `members/${delId}`));
        toast("Member dihapus.", "success");
      } catch (err) {
        toast("Gagal menghapus: " + err.message, "error");
      }
    }
  });

  const unsub = listen(ref(db, "members"), (snap) => {
    members = snapToList(snap).sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
    renderRows();
  });

  return () => unsub();
}
