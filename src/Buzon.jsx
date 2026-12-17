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
  const [tipo, setTipo] = useState("problema");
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

  const limpiar = () => { setTitulo(""); setDescripcion(""); setArchivo(null); setTipo("problema"); };

  const enviar = async () => {
    setMsg(null);
    if (!titulo.trim() || !descripcion.trim() || !quien.trim()) { setMsg({ t: "err", m: "Pon tu nombre, un título y la descripción." }); return; }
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
        email, screenshot, pantalla: window.location.pathname + window.location.hash,
      });
      if (ins.error) throw new Error(ins.error.message);
      try { localStorage.setItem("buzon_quien", quien.trim()); } catch (e) { /* sin storage */ }
      limpiar();
      setMsg({ t: "ok", m: "¡Gracias! Quedó registrado. Lo revisamos y te avisamos." });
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
        Ayuda
      </button>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" onClick={() => !enviando && setAbierto(false)}>
          <div className="w-full max-w-lg rounded-xl bg-white text-stone-800 shadow-xl p-5 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-semibold">¿Encontraste un problema o tienes una sugerencia?</h2>
              <button onClick={() => setAbierto(false)} className="text-stone-400 hover:text-stone-700 text-lg leading-none" aria-label="Cerrar">×</button>
            </div>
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
          </div>
        </div>
      )}
    </>
  );
}
