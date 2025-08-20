"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabaseClient";

// [CFG:DB_TYPES] Tablo satır tipi – yeni kolon eklediğinde burayı güncelle
type Row = { id: number; name: string; user_id: string | null };

// ===========================
// Page Component
// ===========================
export default function Home() {
  // ---------------- AUTH ----------------
  // [AUTH:STATE] Oturum & email OTP alanları
  const [session, setSession] = useState<
    Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]
  >(null);
  const [email, setEmail] = useState("");
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // ---------------- DATA/UI ----------------
  // [UI:STATE] Liste/mesaj/form durumları
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  // [UI:FORM_INSERT]
  const [name, setName] = useState("");
  const [busyAdd, setBusyAdd] = useState(false);

  // [UI:FORM_EDIT]
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [busyEdit, setBusyEdit] = useState(false);

  // [RT:LOG] Realtime log paneli
  const [logs, setLogs] = useState<string[]>([]);
  const addLog = (s: string) =>
    setLogs((prev) => [new Date().toLocaleTimeString() + "  " + s, ...prev].slice(0, 50));

  // ---------------- AUTH EFFECTS ----------------
  useEffect(() => {
    // [AUTH:GET_SESSION] ilk oturumu çek
    supabase.auth.getSession().then(({ data }) => setSession(data.session));

    // [AUTH:SUBSCRIBE] magic link dönüşlerini izle
    const { data: sub } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // [AUTH:SIGNIN] email/OTP
  const signInWithEmail = async () => {
    if (!email.trim()) return setAuthMsg("E-posta adresi yaz.");
    setAuthBusy(true);
    setAuthMsg(null);

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: typeof window !== "undefined" ? window.location.origin : undefined,
      },
    });

    setAuthBusy(false);
    if (error) setAuthMsg(error.message);
    else setAuthMsg("Giriş linki e-postana gönderildi. Mail kutunu kontrol et ✉️");
  };

  // [AUTH:SIGNOUT]
  const signOut = async () => {
    await supabase.auth.signOut();
    setRows([]);
    setLogs([]);
    setMsg(null);
  };

  // ---------------- DATA LOAD (user-scoped) ----------------
  // [CFG:DB_TABLE] Tablo adı – İLERİDE DEĞİŞTİRECEĞİN NOKTA
  const TABLE_NAME = "test"; // ← farklı tabloya geçersen sadece bunu değiştir

  // [API:LOAD] sadece giriş yapan kullanıcının verisi
  const load = async () => {
    if (!session) return;
    setLoading(true);

    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select("*")
      // [CFG:FILTERS] kullanıcı filtresi – başka filtreler/arama vs. burada
      .eq("user_id", session.user.id)
      // [CFG:SORT] sıralama
      .order("id", { ascending: true });

    if (error) setMsg(error.message);
    else setRows((data ?? []) as Row[]);
    setLoading(false);
  };

  useEffect(() => {
    if (!session) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // ---------------- REALTIME ----------------
  // [RT:CHANNEL_NAME] – birden fazla tablo dinlemek istersen yeni kanallar açacağız
  const channelName = useMemo(
    () => `${TABLE_NAME}-rt-${Math.random().toString(36).slice(2, 8)}`,
    [TABLE_NAME]
  );

  useEffect(() => {
    if (!session) return;

    // [RT:SUBSCRIBE] tablo değişikliklerini izle
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        // [CFG:RT_SCOPE] schema/table/event kapsamı
        { event: "*", schema: "public", table: TABLE_NAME },
        async (payload) => {
          const id = (payload.new as any)?.id ?? (payload.old as any)?.id;
          addLog(`${payload.eventType} id=${id}`);
          await load(); // her olayda güncel veriyi (kendi user_id ile) çek
        }
      )
      .subscribe();

      return () => {
    supabase.removeChannel(channel);   // veya: return () => void supabase.removeChannel(channel);
  };
}, [channelName, session]);

  // ---------------- ACTIONS ----------------
  // [API:INSERT]
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !session) return;
    setBusyAdd(true);

    const { data, error } = await supabase
      .from(TABLE_NAME)
      // [CFG:INSERT_FIELDS] – yeni kolon eklediğinde burada gönder
      .insert({ name, user_id: session.user.id })
      .select()
      .single();

    if (error) setMsg(error.message);
    else if (data) {
      setRows((prev) => [...prev, data as Row]); // optimistic
      setName("");
      setMsg(null);
    }
    setBusyAdd(false);
  };

  // [API:EDIT_START]
  const startEdit = (r: Row) => {
    setEditingId(r.id);
    setEditingName(r.name);
  };
  const cancelEdit = () => {
    setEditingId(null);
    setEditingName("");
  };

  // [API:UPDATE]
  const saveEdit = async () => {
    if (editingId == null || !editingName.trim()) return;
    setBusyEdit(true);

    const { data, error } = await supabase
      .from(TABLE_NAME)
      .update({ name: editingName }) // [CFG:UPDATE_FIELDS] – güncellenecek kolonlar
      .eq("id", editingId)
      .select()
      .single();

    if (error) setMsg(error.message);
    else if (data) {
      setRows((prev) => prev.map((r) => (r.id === (data as Row).id ? (data as Row) : r)));
      cancelEdit();
      setMsg(null);
    }
    setBusyEdit(false);
  };

  // [API:DELETE]
  const remove = async (id: number) => {
    const prev = rows;
    setRows((r) => r.filter((x) => x.id !== id)); // optimistic

    const { error } = await supabase.from(TABLE_NAME).delete().eq("id", id);
    if (error) {
      setRows(prev); // rollback
      setMsg(error.message);
    } else {
      setMsg(null);
    }
  };

  // ---------------- STYLES (UI) ----------------
  const card: React.CSSProperties = {
    background: "#121417",
    border: "1px solid #2a2f38",
    borderRadius: 12,
    padding: 16,
  };
  const btn: React.CSSProperties = {
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid #2a2f38",
    background: "#1d2127",
    color: "#eaeef5",
    cursor: "pointer",
  };
  const input: React.CSSProperties = {
    padding: 8,
    borderRadius: 8,
    border: "1px solid #2a2f38",
    background: "#0e1114",
    color: "#eaeef5",
  };

  // ---------------- UI: LOGIN ----------------
  if (!session) {
    return (
      <div style={{ minHeight: "100vh", background: "#0b0e11", color: "#eaeef5" }}>
        <div style={{ maxWidth: 540, margin: "0 auto", padding: 24 }}>
          <header style={{ marginBottom: 16 }}>
            <h1 style={{ margin: 0 }}>Pushouse MVP — Giriş</h1>
            <p style={{ margin: "6px 0 0 0", color: "#9aa4b2" }}>
              E-posta adresini yaz, magic link ile giriş yap.
            </p>
          </header>

          <section style={{ ...card }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="email"
                placeholder="ornek@domain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ ...input, flex: 1 }}
              />
              <button onClick={signInWithEmail} disabled={authBusy || !email.trim()} style={btn}>
                {authBusy ? "Gönderiliyor..." : "Mail ile giriş"}
              </button>
            </div>

            {authMsg && <p style={{ marginTop: 12, color: "#9aa4b2" }}>{authMsg}</p>}

            <p style={{ marginTop: 12, color: "#6f7a86", fontSize: 12 }}>
              Supabase <strong>Auth → Providers → Email</strong> etkin olmalı ve
              <strong> Redirect URLs</strong> içine <code>http://localhost:3000</code> ekli olmalı.
            </p>
          </section>
        </div>
      </div>
    );
  }

  // ---------------- UI: APP ----------------
  return (
    <div style={{ minHeight: "100vh", background: "#0b0e11", color: "#eaeef5" }}>
      <div style={{ maxWidth: 860, margin: "0 auto", padding: 24 }}>
        <header style={{ marginBottom: 16, display: "flex", justifyContent: "space-between" }}>
          <div>
            <h1 style={{ margin: 0 }}>Pushouse MVP — Test</h1>
            <p style={{ margin: "6px 0 0 0", color: "#9aa4b2" }}>
              Kullanıcıya özel (user_id) + Auth + CRUD + Realtime
            </p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ color: "#9aa4b2", fontSize: 12 }}>{session.user?.email}</div>
            <button onClick={signOut} style={{ ...btn, marginTop: 6 }}>Çıkış Yap</button>
          </div>
        </header>

        {msg && (
          <div style={{ ...card, borderColor: "#553333", background: "#1a0f0f", marginBottom: 12 }}>
            <strong>Hata:</strong> {msg}
          </div>
        )}

        {/* [UI:INSERT] */}
        <section style={{ ...card, marginBottom: 16 }}>
          <form onSubmit={add} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input
              style={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Yeni isim..."
            />
            <button type="submit" disabled={busyAdd || !name.trim()} style={btn}>
              {busyAdd ? "Ekleniyor..." : "Ekle"}
            </button>
          </form>
        </section>

        {/* [UI:LIST] */}
        <section style={{ ...card, marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Kayıtlar</h3>
            {loading && <span style={{ color: "#9aa4b2" }}>Yükleniyor…</span>}
          </div>

          {rows.length === 0 ? (
            <p style={{ color: "#9aa4b2", margin: 0 }}>Hiç veri yok</p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {rows.map((r) => (
                <li
                  key={r.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "10px 0",
                    borderBottom: "1px solid #1c222a",
                  }}
                >
                  {editingId === r.id ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flex: 1 }}>
                      <input
                        style={{ ...input, width: "100%" }}
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        autoFocus
                      />
                      <button onClick={saveEdit} disabled={busyEdit || !editingName.trim()} style={btn}>
                        {busyEdit ? "Kaydediliyor…" : "Kaydet"}
                      </button>
                      <button onClick={cancelEdit} style={btn}>İptal</button>
                    </div>
                  ) : (
                    <>
                      <span style={{ color: "#eaeef5" }}>
                        <strong>#{r.id}</strong> — {r.name}
                      </span>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button onClick={() => startEdit(r)} style={btn}>Düzenle</button>
                        <button onClick={() => remove(r.id)} style={btn}>Sil</button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* [UI:REALTIME_LOG] */}
        <section style={{ ...card }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Realtime Log</h3>
            <button onClick={() => setLogs([])} style={btn}>Temizle</button>
          </div>
          {logs.length === 0 ? (
            <p style={{ color: "#9aa4b2", margin: 0 }}>Henüz bir olay yok</p>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {logs.map((l, i) => (
                <li key={i} style={{ padding: "6px 0", borderBottom: "1px dashed #26303a" }}>
                  {l}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
