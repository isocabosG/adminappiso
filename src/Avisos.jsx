// Pantalla de Avisos — AdminAppISO
//
// Quién recibe cada correo automático de las siete apps. Hasta hoy eso se
// tocaba con SQL en el Supabase del Quote Creator; en una semana se pidieron
// dos cambios y los dos pasaron por una consulta a mano.
//
// Archivo aparte, como Usuarios: App.jsx pasa de 7,000 líneas y cada parche a
// ciegas ahí adentro ha costado una caída en producción.
//
// Aquí NO vive ningún permiso. Esta pantalla pinta y apaga controles por
// comodidad; quien impide es la Edge Function `avisos`, que revisa el rol en
// CADA llamada. Y la lista no vive en esta base: vive en la del Quote Creator,
// junto a `send-mail`, que es quien la lee.
import React, { useState, useEffect, useMemo } from "react";

/*
 * LA TRAMPA QUE ESTA PANTALLA EXISTE PARA ENSEÑAR.
 *
 * `send-mail` busca destinatarios de lo más específico a lo más general y se
 * queda con el PRIMER nivel que traiga gente:
 *
 *     1. "requisicion_nueva:iso-service"   ese aviso, de esa app
 *     2. "requisicion_nueva"               ese aviso, venga de donde venga
 *     3. "todos"                           cualquier aviso
 *
 * NO se suman. Si existe el renglón con dos puntos, el general no aporta
 * nadie. Sin esto a la vista, alguien agrega a una persona al aviso general y
 * jura que la app no manda correos.
 */
const esEspecifico = (ev) => ev.includes(":");

const fecha = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d)) return null;
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short" })
    + " " + d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
};

export default function Avisos({ setAviso }) {
  const [datos, setDatos] = useState(null);
  const [err, setErr] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [filtro, setFiltro] = useState("");
  const [nuevos, setNuevos] = useState({});   // evento → correo que se está escribiendo

  const cargar = async () => {
    try { setDatos(await window.avisos({ accion: "listar" })); setErr(null); }
    catch (e) { setErr(String(e?.message || e)); }
  };
  useEffect(() => { cargar(); }, []);

  const hacer = async (payload, aviso, marca) => {
    setOcupado(marca);
    try {
      await window.avisos(payload);
      await cargar();
      setAviso?.({ t: "ok", m: aviso });
      return true;
    } catch (e) {
      setAviso?.({ t: "err", m: String(e?.message || e) });
      return false;
    } finally { setOcupado(null); }
  };

  /** Agrupado por aviso, con su gente ordenada. */
  const grupos = useMemo(() => {
    const m = new Map();
    for (const f of datos?.filas || []) {
      if (!m.has(f.evento)) m.set(f.evento, []);
      m.get(f.evento).push(f);
    }
    for (const [, l] of m) l.sort((a, b) => a.email.localeCompare(b.email));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [datos]);

  /* El filtro busca en el nombre del aviso Y en los correos: la pregunta real
     no es «qué avisos hay» sino «dónde aparece fulano». */
  const q = filtro.trim().toLowerCase();
  const visibles = q
    ? grupos.filter(([ev, l]) =>
      ev.toLowerCase().includes(q) || l.some((f) => f.email.toLowerCase().includes(q)))
    : grupos;

  if (err) return <p className="text-xs text-red-700 bg-red-50 border border-red-300 rounded p-3">{err}</p>;
  if (!datos) return <p className="text-xs text-stone-500">Cargando avisos…</p>;

  const total = (datos.filas || []).length;
  const prendidos = (datos.filas || []).filter((f) => f.activo).length;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Avisos por correo</h2>
        <p className="text-xs text-stone-500">
          Quién recibe cada correo automático de las apps. Apagar a alguien no lo
          borra: el renglón se queda, en gris, con la nota de quién lo puso — y se
          puede volver a prender.
        </p>
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 mt-2">
          <b>Los avisos con dos puntos mandan sobre el general.</b> Si existe
          <code className="mx-1 font-mono">requisicion_nueva:iso-service</code>, la gente de
          <code className="mx-1 font-mono">requisicion_nueva</code> <b>no</b> recibe ésos — no se suman.
          Para que alguien reciba los dos, tiene que estar en los dos.
        </p>
      </div>

      <div className="flex gap-2 items-center flex-wrap">
        <input value={filtro} onChange={(e) => setFiltro(e.target.value)}
          placeholder="Busca una persona o un aviso…"
          className="px-2 py-1.5 border border-stone-300 rounded text-xs w-72" />
        <span className="text-[10px] text-stone-400">
          {visibles.length} de {grupos.length} avisos · {prendidos} de {total} renglones prendidos
        </span>
      </div>

      <div className="space-y-2">
        {visibles.map(([ev, lista]) => {
          const ult = datos.ultimo?.[ev];
          const cuando = fecha(ult?.creado);
          const nuevo = nuevos[ev] || "";
          return (
            <div key={ev} className="bg-white border border-stone-200 rounded-lg p-3">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-xs font-semibold">{ev}</span>
                {esEspecifico(ev) && (
                  <span title="Lleva dos puntos: manda sobre el aviso general del mismo nombre"
                    className="text-[9px] uppercase tracking-wider bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">
                    específico
                  </span>
                )}
                <span className="ml-auto text-[10px] text-stone-400">
                  {/* Sale de `mail_log`: es un hecho, no una tabla escrita a
                      mano de «este aviso lo manda tal app», que es el
                      comentario que un día deja de ser cierto. */}
                  {cuando
                    ? <>último envío {cuando}{ult.app ? ` · ${ult.app}` : ""}</>
                    : <span className="text-stone-300">sin envíos registrados</span>}
                </span>
              </div>

              <div className="flex gap-1.5 flex-wrap mt-2">
                {lista.map((f) => {
                  const esperando = ocupado === f.id;
                  return (
                    <span key={f.id}
                      className={`inline-flex items-center gap-1 rounded-full border pl-2 pr-1 py-0.5 text-[11px] ${
                        f.activo
                          ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                          : "bg-stone-100 border-stone-300 text-stone-400 line-through"}`}>
                      <button disabled={esperando}
                        title={f.activo
                          ? "Recibe este aviso. Clic para apagarlo."
                          : `Apagado. Clic para prenderlo.${f.nota ? "\n" + f.nota : ""}`}
                        onClick={() => hacer(
                          { accion: "activo", id: f.id, activo: !f.activo },
                          `${f.email} ${f.activo ? "ya no recibe" : "vuelve a recibir"} «${ev}».`,
                          f.id)}
                        className="font-mono disabled:opacity-40">
                        {esperando ? "…" : f.email}
                      </button>
                      {/* Borrar es para el renglón que nunca debió existir —un
                          correo mal tecleado—, no para dar de baja a alguien.
                          Para eso está el apagador de al lado. */}
                      <button disabled={esperando}
                        title="Borrar el renglón. Para dar de baja a alguien, mejor apágalo."
                        onClick={() => {
                          if (!window.confirm(`Borrar a ${f.email} de «${ev}».\n\nEsto quita el renglón y su nota. Si sólo quieres que deje de recibirlo, apágalo con un clic en el correo — así queda el rastro.\n\n¿Borrar?`)) return;
                          hacer({ accion: "quitar", id: f.id }, `${f.email} borrado de «${ev}».`, f.id);
                        }}
                        className="text-stone-300 hover:text-red-600 px-0.5 disabled:opacity-40">×</button>
                    </span>
                  );
                })}
                {lista.length === 0 && (
                  <span className="text-[11px] text-stone-400">Nadie. Este aviso cae a la lista de respaldo de send-mail.</span>
                )}
              </div>

              <form className="flex gap-1.5 mt-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const em = nuevo.trim().toLowerCase();
                  if (!em) return;
                  const ok = await hacer({ accion: "agregar", evento: ev, email: em },
                    `${em} agregado a «${ev}».`, "nuevo:" + ev);
                  if (ok) setNuevos({ ...nuevos, [ev]: "" });
                }}>
                <input value={nuevo}
                  onChange={(e) => setNuevos({ ...nuevos, [ev]: e.target.value })}
                  placeholder="agregar a alguien: nombre@innovacionsolar.com"
                  className="flex-1 max-w-sm px-2 py-1 border border-stone-200 rounded text-[11px] font-mono" />
                <button disabled={!nuevo.trim() || ocupado === "nuevo:" + ev}
                  className="px-2.5 py-1 bg-emerald-700 text-white text-[11px] font-medium rounded hover:bg-emerald-800 disabled:opacity-30">
                  {ocupado === "nuevo:" + ev ? "…" : "Agregar"}
                </button>
              </form>
            </div>
          );
        })}
        {visibles.length === 0 && (
          <p className="text-xs text-stone-500">Nada coincide con «{filtro}».</p>
        )}
      </div>

      <p className="text-[10px] text-stone-400">
        La lista vive en el Supabase del Quote Creator, junto al emisor de correo.
        Esta pantalla la lee y la escribe por una puerta con llave: ninguna app
        escribe en la base de otra.
      </p>
    </div>
  );
}
