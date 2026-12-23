import React, { useState, useEffect } from "react";
import { supabase } from "./supabaseClient.js";

/* [17-dic-2026] Buzón de solicitudes. Fran: «un ícono de ayuda junto a cerrar sesión;
   se abre una ventana: ¿encontraste un problema o tienes una sugerencia de mejora?
   Sube un título, una descripción y un screenshot». Se guarda en buzon_solicitudes
   (misma tabla en cada app) y el screenshot en el bucket privado «buzon».
   Una tarea programada de Fran lo revisa todos los días por la tarde. */
const APP = "adminapp";
const MAX_MB = 8;

export default function Buzon({ className = "" }) {
  const [abierto, setAbierto] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [quien, setQuien] = useState(() => { try { return localStorage.getItem("buzon_quien") || ""; } catch (e) { return ""; } });
  const [correo, setCorreo] = useState(() => { try { return localStorage.getItem("buzon_correo") || ""; } catch (e) { return ""; } });
  const [tipo, setTipo] = useState("problema");
  const [vistaTab, setVistaTab] = useState("nueva");
  const [mias, setMias] = useState(null);
  const [archivo, setArchivo] = useState(null);
  const [vista, setVista] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (!archivo) { setVista(""); return; }
    const u = URL.createObjectURL(archivo); setVista(u);
    return () => URL.revokeObjectURL(u);
  }, [archivo]);

  // Pegar un screenshot con Ctrl/Cmd+V mientras la ventana está abierta.
  useEffect(() => {
    if (!abierto) return;
    const onPaste = (e) => {
      const it = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith("image/"));
      if (it) { const f = it.getAsFile(); if (f) setArchivo(f); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [abierto]);

  // Prellena el correo con el de la sesión si la persona no ha puesto otro.
  useEffect(() => {
    if (!abierto || correo) return;
    supabase.auth.getUser().then(({ data }) => { const e = data?.user?.email; if (e) setCorreo(e); }).catch(() => {});
  }, [abierto]);

  // «Mis solicitudes»: las que mandó esta cuenta, con su estado y la respuesta.
  const cargarMias = async () => {
    setMias(null);
    const r = await supabase.from("buzon_solicitudes").select("id,created_at,tipo,titulo,estado,respuesta,quien").order("id", { ascending: false }).limit(50);
    setMias(r.error ? { error: r.error.message } : (r.data || []));
  };
  useEffect(() => { if (abierto && vistaTab === "mias") cargarMias(); }, [abierto, vistaTab]);

  const limpiar = () => { setTitulo(""); setDescripcion(""); setArchivo(null); setTipo("problema"); };

  const enviar = async () => {
    setMsg(null);
    if (!titulo.trim() || !descripcion.trim() || !quien.trim()) { setMsg({ t: "err", m: "Pon tu nombre, un título y la descripción." }); return; }
    if (correo.trim() && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(correo.trim())) { setMsg({ t: "err", m: "Revisa tu correo." }); return; }
    if (archivo && archivo.size > MAX_MB * 1024 * 1024) { setMsg({ t: "err", m: `La imagen pesa más de ${MAX_MB} MB.` }); return; }
    setEnviando(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      const email = u?.user?.email || "";
      let screenshot = null;
      if (archivo) {
        const ext = (archivo.name?.split(".").pop() || archivo.type.split("/")[1] || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
        const ruta = `${APP}/${new Date().toISOString().slice(0, 10)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const up = await supabase.storage.from("buzon").upload(ruta, archivo, { contentType: archivo.type || "image/png" });
        if (up.error) throw new Error("No se pudo subir la imagen: " + up.error.message);
        screenshot = ruta;
      }
      const ins = await supabase.from("buzon_solicitudes").insert({
        app: APP, tipo, titulo: titulo.trim(), descripcion: descripcion.trim(), quien: quien.trim(),
        email, correo_aviso: correo.trim().toLowerCase() || null, screenshot, pantalla: window.location.pathname + window.location.hash,
      });
      if (ins.error) throw new Error(ins.error.message);
      try { localStorage.setItem("buzon_quien", quien.trim()); localStorage.setItem("buzon_correo", correo.trim()); } catch (e) { /* sin storage */ }
      limpiar();
      setMsg({ t: "ok", m: "¡Gracias! Quedó registrado. Cuando quede hecho te llega un correo, y lo ves en «Mis solicitudes»." });
    } catch (e) {
      setMsg({ t: "err", m: e.message || String(e) });
    }
    setEnviando(false);
  };

  return (
    <>
      <button onClick={() => { setAbierto(true); setMsg(null); }} title="¿Encontraste un problema o tienes una sugerencia?"
        className={className || "ml-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/30 text-emerald-50 text-xs font-medium hover:bg-white/15 transition-colors"}>
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
        Reportar
      </button>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" onClick={() => !enviando && setAbierto(false)}>
          <div className="w-full max-w-lg rounded-xl bg-white text-stone-800 shadow-xl p-5 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-semibold">¿Encontraste un problema o tienes una sugerencia?</h2>
              <button onClick={() => setAbierto(false)} className="text-stone-400 hover:text-stone-700 text-lg leading-none" aria-label="Cerrar">×</button>
            </div>
            <div className="mt-3 flex gap-1 border-b border-stone-200 text-xs">
              {[["nueva", "Nueva solicitud"], ["mias", "Mis solicitudes"]].map(([v, l]) => (
                <button key={v} onClick={() => setVistaTab(v)}
                  className={"px-3 py-1.5 -mb-px border-b-2 " + (vistaTab === v ? "border-emerald-700 text-emerald-800 font-semibold" : "border-transparent text-stone-500")}>{l}</button>
              ))}
            </div>
            {vistaTab === "mias" ? (
              <div className="mt-3 text-sm">
                {mias === null && <p className="text-xs text-stone-500">Cargando…</p>}
                {mias && mias.error && <p className="text-xs text-red-700">{mias.error}</p>}
                {Array.isArray(mias) && mias.length === 0 && <p className="text-xs text-stone-500">Todavía no has mandado ninguna.</p>}
                {Array.isArray(mias) && mias.map((m) => (
                  <div key={m.id} className="py-2 border-b border-stone-100">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">#{m.id} · {m.titulo}</span>
                      <span className={"text-[10px] px-2 py-0.5 rounded-full " + ({ nueva: "bg-stone-100 text-stone-600", en_revision: "bg-amber-100 text-amber-800", hecha: "bg-emerald-100 text-emerald-800", descartada: "bg-red-50 text-red-700" }[m.estado] || "bg-stone-100")}>
                        {({ nueva: "Recibida", en_revision: "En revisión", hecha: "Hecha", descartada: "Descartada" }[m.estado] || m.estado)}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500">{new Date(m.created_at).toLocaleDateString("es-MX")} · {m.quien} · {m.tipo === "mejora" ? "Mejora" : "Falla"}</p>
                    {m.respuesta && <p className="text-xs text-emerald-800 mt-1">{m.respuesta}</p>}
                  </div>
                ))}
              </div>
            ) : (<>
            <p className="text-xs text-stone-500 mt-1">Pon un título, explica qué pasó o qué quisieras mejorar, y sube un screenshot. También puedes pegarlo con Ctrl+V.</p>
            <div className="mt-4 space-y-3 text-sm">
              <div className="flex gap-2">
                {[["problema", "Algo falla"], ["mejora", "Sugerencia de mejora"]].map(([v, l]) => (
                  <button key={v} onClick={() => setTipo(v)}
                    className={"px-3 py-1.5 rounded-full border text-xs " + (tipo === v ? "bg-emerald-700 text-white border-emerald-700" : "border-stone-300 text-stone-600")}>{l}</button>
                ))}
              </div>
              <label className="block">
                <span className="text-xs text-stone-500">¿Quién eres?</span>
                <input value={quien} onChange={(e) => setQuien(e.target.value)} placeholder="Tu nombre"
                  className="mt-1 w-full rounded border border-stone-300 px-3 py-2" />
              </label>
              <label className="block">
                <span className="text-xs text-stone-500">Tu correo (para avisarte cuando quede)</span>
                <input value={correo} onChange={(e) => setCorreo(e.target.value)} type="email" placeholder="tu@innovacionsolar.com"
                  className="mt-1 w-full rounded border border-stone-300 px-3 py-2" />
              </label>
              <label className="block">
                <span className="text-xs text-stone-500">Título</span>
                <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={140} placeholder="Ej. El total de cobranza no cuadra"
                  className="mt-1 w-full rounded border border-stone-300 px-3 py-2" />
              </label>
              <label className="block">
                <span className="text-xs text-stone-500">Descripción</span>
                <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={5}
                  placeholder="Qué estabas haciendo, qué esperabas que pasara y qué pasó. Si es una mejora, qué te ayudaría."
                  className="mt-1 w-full rounded border border-stone-300 px-3 py-2" />
              </label>
              <label className="block">
                <span className="text-xs text-stone-500">Screenshot</span>
                <input type="file" accept="image/*" onChange={(e) => setArchivo(e.target.files?.[0] || null)} className="mt-1 block w-full text-xs" />
              </label>
              {vista && <img src={vista} alt="Screenshot" className="max-h-48 rounded border border-stone-200" />}
              {msg && <div className={"text-xs px-3 py-2 rounded " + (msg.t === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")}>{msg.m}</div>}
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setAbierto(false)} disabled={enviando} className="px-4 py-2 rounded border border-stone-300 text-stone-600 text-sm">Cerrar</button>
                <button onClick={enviar} disabled={enviando} className="px-4 py-2 rounded bg-emerald-700 text-white text-sm disabled:opacity-60">{enviando ? "Subiendo…" : "Subir"}</button>
              </div>
            </div>
            </>)}
          </div>
        </div>
      )}
    </>
  );
}
