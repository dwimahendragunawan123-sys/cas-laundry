import { db, ref, push, update, remove, query, orderByChild, limitToLast, serverTimestamp, listen } from "../firebase.js";
import { subscribeScale, getScaleState } from "../scale.js";
import {
  LAYANAN, DEFAULT_TARIF, STATUS_TRX, esc, rupiah, num, round2, fmtDateTime, fmtAge,
  snapToList, toast, confirmDialog, makeKode,
} from "../utils.js";

export default function render(el, { user }) {
  let members = [];
  let tarif = { ...DEFAULT_TARIF };
  let sumber = "manual"; // "timbangan" | "manual"
  let captured = null; // salinan data timbangan saat tombol "Ambil" ditekan
  let trx = [];
  let filter = "semua";
  let search = "";

  el.innerHTML = `
    <div class="grid split">
      <form class="card" id="trx-form" autocomplete="off">
        <div class="card-head"><div><h2>Transaksi Baru</h2><p class="muted">Biaya dihitung otomatis: berat (kg) × tarif layanan.</p></div></div>

        <div class="field">
          <span class="label">Pelanggan</span>
          <div class="seg">
            <label><input type="radio" name="mode" value="member" checked /> Member</label>
            <label><input type="radio" name="mode" value="baru" /> Pelanggan Baru</label>
          </div>
        </div>

        <div id="mode-member">
          <div class="field">
            <label for="t-member">Pilih Member</label>
            <input type="search" id="t-member-cari" placeholder="Ketik untuk menyaring nama / no. HP…" aria-label="Saring member" />
            <select id="t-member" name="memberId"><option value="">— pilih member —</option></select>
            <span class="hint" id="t-member-info"></span>
          </div>
        </div>

        <div id="mode-baru" hidden>
          <div class="row-2">
            <div class="field"><label for="t-nama">Nama Pelanggan</label><input id="t-nama" name="namaBaru" maxlength="80" /></div>
            <div class="field"><label for="t-hp">No. HP / WhatsApp</label><input id="t-hp" name="hpBaru" type="tel" inputmode="tel" placeholder="08xxxxxxxxxx" /></div>
          </div>
          <div class="field"><label for="t-alamat">Alamat</label><textarea id="t-alamat" name="alamatBaru" maxlength="300"></textarea></div>
          <label class="check" style="margin-bottom:.9rem"><input type="checkbox" name="simpanMember" checked /> Simpan sebagai member baru</label>
        </div>

        <div class="field">
          <span class="label">Jenis Layanan</span>
          <div class="opt-grid" id="t-layanan"></div>
        </div>

        <div class="field">
          <label for="t-berat">Berat Cucian (kg)</label>
          <div class="input-group wrap">
            <input id="t-berat" name="berat" type="number" step="0.01" min="0" inputmode="decimal" placeholder="0,00" />
            <button type="button" class="btn primary" id="t-ambil" disabled>Ambil dari Timbangan</button>
          </div>
          <span class="hint" id="t-sumber">Sumber berat: input manual</span>
        </div>

        <div class="row-2">
          <div class="field">
            <label for="t-status">Status</label>
            <select id="t-status" name="status">${Object.entries(STATUS_TRX).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
          </div>
          <div class="field"><label for="t-catatan">Catatan (opsional)</label><input id="t-catatan" name="catatan" maxlength="200" placeholder="mis. jangan dicampur" /></div>
        </div>

        <div class="total-box">
          <div><span class="label">Total Biaya</span><small id="t-rumus">Pilih layanan & isi berat</small></div>
          <strong id="t-total">Rp 0</strong>
        </div>

        <div class="actions">
          <button type="reset" class="btn ghost">Reset</button>
          <button type="submit" class="btn primary" id="t-simpan">Simpan Transaksi</button>
        </div>
      </form>

      <aside class="card stat stat-hero side-first" id="t-live">
        <div class="stat-label">Pembacaan Timbangan (real-time)</div>
        <div class="stat-value xl" id="t-live-berat">–</div>
        <div class="stat-sub" id="t-live-status">Menghubungkan…</div>
        <div class="stat-sub" style="margin-top:1rem">Letakkan cucian di timbangan, tunggu angka stabil, lalu tekan <b>Ambil dari Timbangan</b>. Jika perangkat offline, isi berat secara manual.</div>
      </aside>
    </div>

    <section class="card">
      <div class="card-head">
        <div><h2>Daftar Transaksi</h2><p class="muted">100 transaksi terakhir. Ubah status langsung dari tabel.</p></div>
      </div>
      <div class="toolbar">
        <div class="seg" id="t-filter">
          <button type="button" data-f="semua" class="active">Semua</button>
          ${Object.entries(STATUS_TRX).map(([k, v]) => `<button type="button" data-f="${k}">${v}</button>`).join("")}
        </div>
        <div class="field grow"><input type="search" id="t-search" placeholder="Cari kode / nama / no. HP…" aria-label="Cari transaksi" /></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Kode / Tanggal</th><th>Pelanggan</th><th>Layanan</th><th class="num">Berat</th><th class="num">Total</th><th>Status</th><th></th></tr></thead>
          <tbody id="t-rows"><tr><td colspan="7" class="empty">Memuat…</td></tr></tbody>
        </table>
      </div>
    </section>`;

  const $ = (s) => el.querySelector(s);
  const form = $("#trx-form");
  const beratInput = $("#t-berat");

  // ---------- Pelanggan ----------
  function setMode(mode) {
    $("#mode-member").hidden = mode !== "member";
    $("#mode-baru").hidden = mode !== "baru";
    form.memberId.required = mode === "member";
    form.namaBaru.required = mode === "baru";
  }
  form.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener("change", () => setMode(form.mode.value)));
  setMode("member");

  function fillMemberSelect() {
    const sel = form.memberId;
    const current = sel.value;
    const q = $("#t-member-cari").value.trim().toLowerCase();
    const list = members.filter((m) => !q || m.id === current || `${m.nama} ${m.noHp}`.toLowerCase().includes(q));
    sel.innerHTML =
      `<option value="">— pilih member (${list.length}) —</option>` +
      list.map((m) => `<option value="${m.id}">${esc(m.nama)} — ${esc(m.noHp || "tanpa HP")}</option>`).join("");
    sel.value = list.some((m) => m.id === current) ? current : "";
    if (q && !sel.value && list.length === 1) sel.value = list[0].id;
    showMemberInfo();
  }
  function showMemberInfo() {
    const m = members.find((x) => x.id === form.memberId.value);
    $("#t-member-info").textContent = m ? `Alamat: ${m.alamat || "-"}` : members.length ? "" : "Belum ada member — pilih “Pelanggan Baru”.";
  }
  $("#t-member-cari").addEventListener("input", fillMemberSelect);
  form.memberId.addEventListener("change", showMemberInfo);

  // ---------- Layanan & total ----------
  function renderLayanan() {
    const checked = form.querySelector('input[name="layanan"]:checked')?.value;
    $("#t-layanan").innerHTML = Object.entries(LAYANAN)
      .map(
        ([k, v]) => `<label class="opt">
          <input type="radio" name="layanan" value="${k}" ${k === checked ? "checked" : ""} />
          <span class="opt-body"><b>${v.label}</b><small>${rupiah(tarif[k])}/kg</small></span>
        </label>`
      )
      .join("");
  }
  function recalc() {
    const layanan = form.querySelector('input[name="layanan"]:checked')?.value;
    const kg = round2(parseFloat(beratInput.value));
    const t = Number(tarif[layanan]) || 0;
    $("#t-total").textContent = rupiah(layanan ? Math.round(kg * t) : 0);
    $("#t-rumus").textContent = layanan
      ? `${num(kg)} kg × ${rupiah(t)} (${LAYANAN[layanan].label})`
      : "Pilih layanan & isi berat";
  }
  form.addEventListener("change", recalc);
  renderLayanan();

  // ---------- Berat dari timbangan / manual ----------
  function setSumberHint() {
    $("#t-sumber").innerHTML =
      sumber === "timbangan"
        ? `Sumber berat: <span class="badge primary">Timbangan</span> (${num(captured.berat, 1)} g, ${fmtDateTime(captured.waktu)})`
        : "Sumber berat: input manual";
  }
  $("#t-ambil").addEventListener("click", () => {
    const s = getScaleState();
    if (!s.online) return toast("Perangkat timbangan offline. Gunakan input manual.", "warning");
    if (!(s.berat > 0)) return toast("Berat terbaca 0. Letakkan cucian di timbangan terlebih dahulu.", "warning");
    captured = { ...s.data };
    sumber = "timbangan";
    beratInput.value = (s.berat / 1000).toFixed(2);
    setSumberHint();
    recalc();
  });
  beratInput.addEventListener("input", () => {
    sumber = "manual";
    captured = null;
    setSumberHint();
    recalc();
  });

  const renderLive = (s) => {
    $("#t-live").classList.toggle("stale", !s.online);
    $("#t-live-berat").textContent = s.berat == null ? "–" : num(s.berat / 1000, 2) + " kg";
    $("#t-live-status").innerHTML = !s.loaded
      ? "Menghubungkan…"
      : `<span class="status-dot ${s.online ? "on" : "off"}"></span> ${s.online ? "Online" : "Offline"}${s.ageMs != null ? " · update " + fmtAge(s.ageMs) : ""}`;
    $("#t-ambil").disabled = !s.online;
    $("#t-ambil").title = s.online ? "" : "Perangkat offline — isi berat manual";
  };

  // ---------- Simpan ----------
  function resetState() {
    sumber = "manual";
    captured = null;
    setMode("member");
    $("#t-member-cari").value = "";
    fillMemberSelect();
    setSumberHint();
    recalc();
  }
  form.addEventListener("reset", () => setTimeout(resetState, 0));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const mode = form.mode.value;
    const layanan = form.querySelector('input[name="layanan"]:checked')?.value;
    const beratKg = round2(parseFloat(beratInput.value));
    if (!layanan) return toast("Pilih jenis layanan.", "warning");
    if (!(beratKg > 0)) return toast("Berat harus lebih dari 0 kg.", "warning");

    const updates = {};
    let pel;
    if (mode === "member") {
      const m = members.find((x) => x.id === form.memberId.value);
      if (!m) return toast("Pilih member terlebih dahulu.", "warning");
      pel = { memberId: m.id, nama: m.nama, noHp: m.noHp || "", alamat: m.alamat || "" };
    } else {
      pel = {
        memberId: "",
        nama: form.namaBaru.value.trim(),
        noHp: form.hpBaru.value.trim(),
        alamat: form.alamatBaru.value.trim(),
      };
      if (!pel.nama) return toast("Nama pelanggan wajib diisi.", "warning");
      if (form.simpanMember.checked) {
        const mk = push(ref(db, "members")).key;
        updates[`members/${mk}`] = {
          nama: pel.nama, noHp: pel.noHp, alamat: pel.alamat,
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        };
        pel.memberId = mk;
      }
    }

    const tarifKg = Number(tarif[layanan]) || 0;
    const total = Math.round(beratKg * tarifKg);
    const kode = makeKode();
    const status = form.status.value;
    const tk = push(ref(db, "transaksi")).key;
    updates[`transaksi/${tk}`] = {
      kode,
      memberId: pel.memberId,
      namaPelanggan: pel.nama,
      noHp: pel.noHp,
      alamat: pel.alamat,
      layanan,
      tarif: tarifKg,
      beratKg,
      beratGram: sumber === "timbangan" ? Number(captured.berat) : Math.round(beratKg * 1000),
      sumberBerat: sumber,
      total,
      status,
      catatan: form.catatan.value.trim(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      selesaiPada: status === "selesai" ? serverTimestamp() : null,
      dibuatOleh: user.email || "",
    };
    if (sumber === "timbangan" && captured) {
      const pk = push(ref(db, "penimbangan")).key;
      updates[`penimbangan/${pk}`] = {
        beratGram: Number(captured.berat),
        gps_valid: !!captured.gps_valid,
        lat: Number.isFinite(captured.lat) ? captured.lat : null,
        lng: Number.isFinite(captured.lng) ? captured.lng : null,
        waktuAlat: Number(captured.waktu) || null,
        dicatatPada: serverTimestamp(),
        sumber: "transaksi",
        transaksiId: tk,
        keterangan: `${kode} – ${pel.nama}`,
        dicatatOleh: user.email || "",
      };
    }

    const btn = $("#t-simpan");
    btn.disabled = true;
    try {
      await update(ref(db), updates); // satu operasi atomik (member + transaksi + penimbangan)
      toast(`Transaksi ${kode} tersimpan — ${rupiah(total)}`, "success");
      form.reset();
    } catch (err) {
      console.error(err);
      toast("Gagal menyimpan: " + err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Daftar transaksi ----------
  function renderList() {
    const q = search.toLowerCase();
    const rows = trx.filter(
      (t) =>
        (filter === "semua" || t.status === filter) &&
        (!q || `${t.kode} ${t.namaPelanggan} ${t.noHp}`.toLowerCase().includes(q))
    );
    $("#t-rows").innerHTML = rows.length
      ? rows
          .map(
            (t) => `<tr>
              <td class="nowrap"><b>${esc(t.kode)}</b><span class="cell-sub">${fmtDateTime(t.createdAt)}</span></td>
              <td>${esc(t.namaPelanggan)}<span class="cell-sub">${t.memberId ? "Member" : "Non-member"} · ${esc(t.noHp || "–")}</span></td>
              <td class="nowrap">${esc(LAYANAN[t.layanan]?.label || t.layanan)}<span class="cell-sub">${rupiah(t.tarif)}/kg</span></td>
              <td class="num">${num(t.beratKg)} kg<span class="cell-sub">${t.sumberBerat === "timbangan" ? "timbangan" : "manual"}</span></td>
              <td class="num"><b>${rupiah(t.total)}</b></td>
              <td><select data-status="${t.id}" aria-label="Status ${esc(t.kode)}">
                ${Object.entries(STATUS_TRX).map(([k, v]) => `<option value="${k}" ${k === t.status ? "selected" : ""}>${v}</option>`).join("")}
              </select></td>
              <td class="nowrap">
                <a class="btn sm" href="#/antar-jemput?trx=${t.id}">Antar-Jemput</a>
                <button class="btn sm ghost text-danger" type="button" data-del="${t.id}">Hapus</button>
              </td>
            </tr>`
          )
          .join("")
      : `<tr><td colspan="7" class="empty">${trx.length ? "Tidak ada transaksi yang cocok." : "Belum ada transaksi."}</td></tr>`;
  }

  $("#t-filter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]");
    if (!b) return;
    filter = b.dataset.f;
    $("#t-filter").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    renderList();
  });
  $("#t-search").addEventListener("input", (e) => {
    search = e.target.value.trim();
    renderList();
  });
  $("#t-rows").addEventListener("change", async (e) => {
    const id = e.target.dataset.status;
    if (!id) return;
    const status = e.target.value;
    try {
      await update(ref(db, `transaksi/${id}`), {
        status,
        updatedAt: serverTimestamp(),
        selesaiPada: status === "selesai" ? serverTimestamp() : null,
      });
      toast(`Status diubah menjadi ${STATUS_TRX[status]}.`, "success");
    } catch (err) {
      toast("Gagal mengubah status: " + err.message, "error");
    }
  });
  $("#t-rows").addEventListener("click", async (e) => {
    const id = e.target.closest("[data-del]")?.dataset.del;
    if (!id) return;
    const t = trx.find((x) => x.id === id);
    if (!(await confirmDialog(`Hapus transaksi ${t?.kode} (${t?.namaPelanggan})?`, { title: "Hapus Transaksi" }))) return;
    try {
      await remove(ref(db, `transaksi/${id}`));
      toast("Transaksi dihapus.", "success");
    } catch (err) {
      toast("Gagal menghapus: " + err.message, "error");
    }
  });

  // ---------- Listener ----------
  const unsubs = [
    listen(ref(db, "members"), (snap) => {
      members = snapToList(snap).sort((a, b) => String(a.nama).localeCompare(String(b.nama), "id"));
      fillMemberSelect();
    }),
    listen(ref(db, "pengaturan/tarif"), (snap) => {
      tarif = { ...DEFAULT_TARIF, ...(snap.val() || {}) };
      renderLayanan();
      recalc();
    }),
    listen(query(ref(db, "transaksi"), orderByChild("createdAt"), limitToLast(100)), (snap) => {
      trx = snapToList(snap).reverse();
      renderList();
    }),
    subscribeScale(renderLive),
  ];

  return () => unsubs.forEach((u) => u());
}
