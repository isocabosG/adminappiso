// Pantalla de Avisos — AdminAppISO
//
// Quién recibe cada correo automático de las siete apps, qué dice cada uno, y
// de dónde salen los avisos hechos a mano.
//
// Archivo aparte, como Usuarios: App.jsx pasa de 7,000 líneas y cada parche a
// ciegas ahí adentro ha costado una caída en producción.
//
// Aquí NO vive ningún permiso. La pantalla pinta y apaga controles por
// comodidad; quien impide es la Edge Function `avisos`, que revisa el rol en
// CADA llamada. Y la lista no vive en esta base: vive en la del Quote Creator,
// junto a `send-mail`, que es quien la lee.
//
// LO QUE CAMBIÓ EL 17-DIC-2026, y por qué:
//
//   · La × de borrar ya no cuelga del correo. Fran: «sin querer le pique a la
//     x de un mail y lo elimino». Un botón destructivo a un píxel de uno que
//     se usa todo el tiempo no es un botón, es una trampa. Borrar vive dentro
//     de «Editar», que es donde uno entra a propósito.
//   · Apagar es ahora lo normal y borrar la excepción: apagado se ve, tiene
//     nota y se vuelve a prender; borrado se pierde.
//   · «Ver el correo» enseña el correo DE VERDAD, pedido a `send-mail`. Era
//     eso o que yo escribiera a mano la descripción de dieciocho avisos, y una
//     descripción a mano es el comentario que un día deja de ser cierto.
//   · La lista de bloqueo se ve. `mail_bloqueados` tapa TODO: alguien puede
//     estar en verde aquí y llevar meses sin recibir nada.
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

/*
 * DATOS DE EJEMPLO PARA LA VISTA PREVIA.
 *
 * La primera versión mandaba un cascarón y la mitad de los avisos contestaba
 * «reporte_vacio: no hay hitos por pedir». Eso es correcto AL MANDAR —un
 * correo diario que dice «sin novedades» hace que en tres semanas nadie los
 * abra— pero al previsualizar es un error de la previa, no del aviso: parecía
 * roto algo que está bien.
 *
 * Es UN solo objeto con la unión de los campos que usan las plantillas. Cada
 * una toma lo suyo e ignora el resto, así que no hay que mantener dieciocho
 * muestras. Los nombres salen de leer `send-mail`, no de suponer.
 */
const MUESTRA = (ev) => {
  const base = {
    titulo: "Ejemplo · " + ev,
    subtitulo: "vista previa con datos inventados",
    nota: "Datos de ejemplo. Los de verdad los pone la app en el momento de mandarlo.",
    secciones: [{ titulo: "Una sección", filas: [["Un concepto", "su valor"], ["Otro concepto", "otro valor"]] }],

    proyecto: "CASA DE EJEMPLO", cliente: "Cliente de Ejemplo",
    ov: "SO-00000", so_number: "SO-00000", short_code: "SO-00000",
    folio: "REQ-SO-00000-H1-1", monto: 100000, moneda: "USD",
    tipo: "Fotovoltaico con respaldo", tipo_proyecto: "Instalación",
    vendedor: "Vendedor de Ejemplo", etapa: "Cerrada ganada",
    responsable: "Responsable de Ejemplo", quien: "Quien lo mandó",
    solicito: "Quien lo pidió", reporto: "Quien reportó",
    fecha: "2026-12-17", fecha_inicio: "2026-12-17",
    enlace: "https://is-pmt.vercel.app",

    partidas: [
      { material: "PANEL SOLAR 580W", sku: "PAN580", cantidad: 12, unidad: "Pieza", pedido: 12, entregado: 12, zoho: 12 },
      { material: "CABLE FOTOVOLTAICO 6 MM", sku: "CAB6MM", cantidad: 100, unidad: "Metro", pedido: 100, entregado: 80, zoho: 80 },
    ],
    paquete: "PAQ-00000", envio: "ENV-00000",

    hitos: [{ proyecto: "CASA DE EJEMPLO", ov: "SO-00000", hito: "Estructura",
              partidas: 8, pedir_antes_de: "2026-12-24", dias: -3, estado: "Vencido" }],
    total: 1, vencidos: 1,

    sitio: "Sitio de Ejemplo", prioridad: "alta", tecnico: "Técnico de Ejemplo",
    reportado_por: "Cliente de Ejemplo", resolucion: "Se cambió el inversor.",
    entregables: ["Solar layout", "Diagrama unifilar"],
    sitios: [{ sitio: "Sitio de Ejemplo", cliente: "Cliente de Ejemplo", dias: 120 }],
    visitas: [{ sitio: "Sitio de Ejemplo", tecnico: "Técnico de Ejemplo" }],
    reportes: [{ proyecto: "CASA DE EJEMPLO", quien: "Cuadrilla 1" }],
  };

  /* `dias` significa dos cosas distintas según la plantilla: un NÚMERO de días
     en «ingeniería terminada» y el ARREGLO de días de la rejilla semanal. No
     se puede mandar una sola forma, así que aquí se decide por aviso. */
  if (ev.startsWith("semana_obra")) {
    return {
      ...base,
      dias: ["Lun 15", "Mar 16", "Mié 17", "Jue 18", "Vie 19"],
      filas: [{ titulo: "CASA DE EJEMPLO", celdas: ["", "I", "·", "·", "T"] }],
      requisiciones: [],
    };
  }
  return { ...base, dias: 12 };
};

const campo = "w-full px-2 py-1.5 border border-stone-300 rounded text-xs";

export default function Avisos({ setAviso }) {
  const [datos, setDatos] = useState(null);
  const [err, setErr] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [filtro, setFiltro] = useState("");
  const [abierto, setAbierto] = useState(null);   // qué aviso está en modo editar
  /* La previa se despliega DEBAJO del aviso, no en una ventana encima.
     Fran: «mi idea era que saliera de cada una de esas notificaciones como un
     drop-down para ver el machote». Una ventana modal tapa la lista y obliga a
     cerrarla para comparar dos avisos; esto se queda abierto. */
  const [previa, setPrevia] = useState({});      // evento → {asunto, html, muestra} | {error}
  const [nuevos, setNuevos] = useState({});       // evento → correo que se escribe
  const [desc, setDesc] = useState({});           // evento → descripción en edición
  const [creando, setCreando] = useState(false);

  const cargar = async () => {
    try { setDatos(await window.avisos({ accion: "listar" })); setErr(null); }
    catch (e) { setErr(String(e?.message || e)); }
  };
  useEffect(() => { cargar(); }, []);

  const hacer = async (payload, aviso, marca) => {
    setOcupado(marca);
    try {
      const r = await window.avisos(payload);
      if (aviso !== null) { await cargar(); setAviso?.({ t: "ok", m: aviso }); }
      return r;
    } catch (e) {
      setAviso?.({ t: "err", m: String(e?.message || e) });
      return null;
    } finally { setOcupado(null); }
  };

  const verCorreo = async (ev, datosPropios) => {
    if (previa[ev]) { setPrevia({ ...previa, [ev]: null }); return; }   // segundo clic: cerrar
    setOcupado("previa:" + ev);
    try {
      const r = await window.avisos(
        { accion: "previa", evento: ev, datos: datosPropios || MUESTRA(ev) });
      setPrevia({ ...previa, [ev]: { asunto: r.asunto, html: r.html, muestra: !datosPropios } });
    } catch (e) {
      /* Un aviso que no se deja previsualizar NO está roto: casi siempre es que
         su plantilla exige datos que sólo tiene la app. Se dice así, con el
         motivo tal cual lo contestó `send-mail`, en vez de un error pelón. */
      setPrevia({ ...previa, [ev]: { error: String(e?.message || e) } });
    } finally { setOcupado(null); }
  };

  const grupos = useMemo(() => {
    const m = new Map();
    for (const f of datos?.filas || []) {
      if (!m.has(f.evento)) m.set(f.evento, []);
      m.get(f.evento).push(f);
    }
    /* Un aviso con formato guardado y sin un solo destinatario también sale:
       si no, el que acabas de crear desaparece hasta que le pongas a alguien. */
    for (const a of datos?.avisos || []) if (!m.has(a.evento)) m.set(a.evento, []);
    for (const [, l] of m) l.sort((a, b) => a.email.localeCompare(b.email));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [datos]);

  const metaDe = (ev) => (datos?.avisos || []).find((a) => a.evento === ev) || null;
  const bloqueados = useMemo(
    () => new Map((datos?.bloqueados || []).map((b) => [String(b.email).toLowerCase(), b.motivo])),
    [datos]);

  const q = filtro.trim().toLowerCase();
  const visibles = q
    ? grupos.filter(([ev, l]) =>
      ev.toLowerCase().includes(q) || l.some((f) => f.email.toLowerCase().includes(q)))
    : grupos;

  if (err) return <p className="text-xs text-red-700 bg-red-50 border border-red-300 rounded p-3">{err}</p>;
  if (!datos) return <p className="text-xs text-stone-500">Cargando avisos…</p>;

  const total = (datos.filas || []).length;
  const prendidos = (datos.filas || []).filter((f) => f.activo).length;
  const tapados = (datos.filas || []).filter((f) => f.activo && bloqueados.has(f.email.toLowerCase()));

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Avisos por correo</h2>
        <p className="text-xs text-stone-500">
          Quién recibe cada correo automático de las apps, y qué dice cada uno.
          Un clic en el correo lo apaga o lo prende; <b>apagar no borra</b> — el
          renglón se queda en gris, con su nota. Para borrar, cambiar la
          descripción o ver el correo, entra a <b>Editar</b>.
        </p>
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 mt-2">
          <b>Los avisos con dos puntos mandan sobre el general.</b> Si existe
          <code className="mx-1 font-mono">requisicion_nueva:iso-service</code>, la gente de
          <code className="mx-1 font-mono">requisicion_nueva</code> <b>no</b> recibe ésos — no se suman.
          Para que alguien reciba los dos, tiene que estar en los dos.
        </p>
        {tapados.length > 0 && (
          <p className="text-xs text-red-800 bg-red-50 border border-red-300 rounded p-2 mt-2">
            <b>{tapados.length} renglón(es) prendidos que igual no reciben:</b> esas
            direcciones están en la lista de bloqueo, que tapa todos los correos
            sin importar esta pantalla. Salen con un 🚫 abajo.
          </p>
        )}
      </div>

      <div className="flex gap-2 items-center flex-wrap">
        <input value={filtro} onChange={(e) => setFiltro(e.target.value)}
          placeholder="Busca una persona o un aviso…" className={campo + " w-72"} />
        <span className="text-[10px] text-stone-400">
          {visibles.length} de {grupos.length} avisos · {prendidos} de {total} renglones prendidos
        </span>
        <button onClick={() => setCreando((v) => !v)}
          className="ml-auto px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800">
          {creando ? "Cancelar" : "+ Aviso nuevo"}
        </button>
      </div>

      {creando && <AvisoNuevo
        correosConocidos={[...new Set((datos.filas || []).map((f) => f.email))].sort()}
        hacer={hacer} onListo={() => { setCreando(false); cargar(); }} />}

      <div className="space-y-2">
        {visibles.map(([ev, lista]) => {
          const ult = datos.ultimo?.[ev];
          const cuando = fecha(ult?.creado);
          const meta = metaDe(ev);
          const edit = abierto === ev;
          return (
            <div key={ev} className={`bg-white border rounded-lg p-3 ${edit ? "border-emerald-400" : "border-stone-200"}`}>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-xs font-semibold">{ev}</span>
                {esEspecifico(ev) && (
                  <span title="Lleva dos puntos: manda sobre el aviso general del mismo nombre"
                    className="text-[9px] uppercase tracking-wider bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">
                    específico
                  </span>
                )}
                {meta?.manual && (
                  <span title="Hecho a mano desde esta pantalla, no lo dispara ninguna app"
                    className="text-[9px] uppercase tracking-wider bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded">
                    manual
                  </span>
                )}
                <span className="ml-auto text-[10px] text-stone-400">
                  {/* Sale de `mail_log`: es un hecho, no una tabla escrita a
                      mano de «este aviso lo manda tal app». */}
                  {cuando
                    ? <>último envío {cuando}{ult.app ? ` · ${ult.app}` : ""}</>
                    : <span className="text-stone-300">sin envíos registrados</span>}
                </span>
                {/* VER EL CORREO VA AQUÍ, NO DENTRO DE EDITAR.  [17-dic-2026]
                    Lo había metido en el panel, que es justo donde Fran no lo
                    encontró: «tampoco veo la previa». Es lo que más se va a
                    usar de esta pantalla —saber qué dice un aviso— y no puede
                    costar dos clics ni parecer parte de editar. */}
                <button disabled={ocupado === "previa:" + ev}
                  onClick={() => verCorreo(ev, meta?.manual ? meta.formato : null)}
                  className="text-[11px] px-2 py-0.5 border border-stone-300 rounded hover:bg-stone-50 disabled:opacity-30">
                  {ocupado === "previa:" + ev ? "…" : previa[ev] ? "Ocultar el correo" : "Ver el correo"}
                </button>
                <button onClick={() => { setAbierto(edit ? null : ev); setDesc({ ...desc, [ev]: meta?.descripcion || "" }); }}
                  className="text-[11px] px-2 py-0.5 border border-stone-300 rounded hover:bg-stone-50">
                  {edit ? "Cerrar" : "Editar"}
                </button>
              </div>

              {meta?.descripcion
                ? <p className="text-[11px] text-stone-600 mt-1">{meta.descripcion}</p>
                : <p className="text-[11px] text-stone-400 mt-1 italic">
                    Sin descripción. Mira el correo, o escríbele una en Editar.
                  </p>}

              <div className="flex gap-1.5 flex-wrap mt-2">
                {lista.map((f) => {
                  const esperando = ocupado === f.id;
                  const tapado = bloqueados.get(f.email.toLowerCase());
                  return (
                    <span key={f.id} className="inline-flex items-center gap-1">
                      {/* APAGADO SE VE PRESENTE, NO BORRADO.  [17-dic-2026]
                          Estaba en gris y TACHADO, y tachado se lee como «ya
                          no está»: Fran apagó uno y creyó que lo había
                          eliminado. El renglón sigue ahí, con su nota, y se
                          vuelve a prender de un clic — así que tiene que
                          verse así. El correo se lee igual en los dos
                          estados; lo que cambia es el foco y la palabra. */}
                      <button disabled={esperando}
                        title={f.activo
                          ? `Recibe este aviso. Clic para apagarlo — no se borra.${f.nota ? "\n" + f.nota : ""}`
                          : `Apagado: sigue en la lista pero no recibe. Clic para prenderlo.${f.nota ? "\n" + f.nota : ""}`}
                        onClick={() => hacer(
                          { accion: "activo", id: f.id, activo: !f.activo },
                          `${f.email} ${f.activo ? "ya no recibe" : "vuelve a recibir"} «${ev}».`, f.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] disabled:opacity-40 ${
                          f.activo
                            ? "bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100"
                            : "bg-white border-stone-300 border-dashed text-stone-600 hover:bg-stone-50"}`}>
                        <span className={f.activo ? "text-emerald-600" : "text-stone-300"}>
                          {f.activo ? "●" : "○"}
                        </span>
                        <span className="font-mono">{esperando ? "…" : f.email}</span>
                        {!f.activo && (
                          <span className="text-[9px] uppercase tracking-wider text-stone-400">apagado</span>
                        )}
                      </button>
                      {tapado && (
                        <span title={`Bloqueado: no recibe ningún correo. ${tapado || ""}`}
                          className="text-[11px]">🚫</span>
                      )}
                    </span>
                  );
                })}
                {lista.length === 0 && (
                  <span className="text-[11px] text-stone-400">
                    Nadie. Este aviso cae a la lista de respaldo de send-mail.
                  </span>
                )}
              </div>

              {previa[ev] && <PanelCorreo {...previa[ev]} />}

              {edit && (
                <div className="mt-3 pt-3 border-t border-stone-200 space-y-3">
                  <div>
                    <label className="text-[10px] uppercase tracking-widest text-stone-400">
                      Cambiar la descripción
                    </label>
                    <textarea rows={2} value={desc[ev] ?? ""} placeholder="Para qué sirve y cuándo sale. Lo lee quien venga después de ti."
                      onChange={(e) => setDesc({ ...desc, [ev]: e.target.value })}
                      className={campo + " mt-0.5"} />
                    <div className="flex gap-2 mt-1">
                      <button disabled={ocupado === "desc:" + ev}
                        onClick={() => hacer(
                          { accion: "guardar_aviso", evento: ev, descripcion: desc[ev] ?? "", manual: !!meta?.manual, formato: meta?.formato ?? null },
                          "Descripción guardada.", "desc:" + ev)}
                        className="px-2.5 py-1 bg-emerald-700 text-white text-[11px] rounded hover:bg-emerald-800 disabled:opacity-30">
                        Guardar
                      </button>
                    </div>
                  </div>

                  <form className="flex gap-1.5"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const em = (nuevos[ev] || "").trim().toLowerCase();
                      if (!em) return;
                      const ok = await hacer({ accion: "agregar", evento: ev, email: em },
                        `${em} agregado a «${ev}».`, "nuevo:" + ev);
                      if (ok) setNuevos({ ...nuevos, [ev]: "" });
                    }}>
                    <input value={nuevos[ev] || ""}
                      onChange={(e) => setNuevos({ ...nuevos, [ev]: e.target.value })}
                      placeholder="agregar a alguien: nombre@innovacionsolar.com"
                      className={campo + " flex-1 max-w-sm font-mono text-[11px]"} />
                    <button disabled={!(nuevos[ev] || "").trim() || ocupado === "nuevo:" + ev}
                      className="px-2.5 py-1 bg-emerald-700 text-white text-[11px] rounded hover:bg-emerald-800 disabled:opacity-30">
                      Agregar
                    </button>
                  </form>

                  {/* BORRAR VIVE AQUÍ Y NO AFUERA.  Fran borró un correo sin
                      querer con la × que colgaba del renglón. Entrar a Editar
                      es un acto deliberado; picarle a una × de seis píxeles no.
                      Y aun aquí se pregunta, y se recuerda que apagar existe. */}
                  {lista.length > 0 && (
                    <div>
                      <label className="text-[10px] uppercase tracking-widest text-stone-400">
                        Borrar un renglón
                      </label>
                      <p className="text-[10px] text-stone-400 mb-1">
                        Casi nunca es lo que quieres: borrar pierde la nota de por qué
                        esa persona estaba aquí. Para que deje de recibir, apágala arriba.
                      </p>
                      <div className="flex gap-1.5 flex-wrap">
                        {lista.map((f) => (
                          <button key={f.id} disabled={ocupado === f.id}
                            onClick={() => {
                              if (!window.confirm(`Borrar a ${f.email} de «${ev}».\n\nSe va el renglón y su nota. Si sólo quieres que deje de recibirlo, ciérrale el apagador de arriba — así queda el rastro.\n\n¿Borrar?`)) return;
                              hacer({ accion: "quitar", id: f.id }, `${f.email} borrado de «${ev}».`, f.id);
                            }}
                            className="font-mono text-[11px] px-2 py-0.5 border border-red-200 text-red-700 rounded hover:bg-red-50 disabled:opacity-30">
                            borrar {f.email}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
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

/* El correo, dentro de un iframe, desplegado bajo su aviso.
   `srcDoc` y no `dangerouslySetInnerHTML`: el HTML trae sus propios estilos y
   sueltos en la página se comerían el resto de la pantalla. El iframe también
   lo aísla, que es lo correcto para contenido que arma otra cosa. */
function PanelCorreo({ asunto, html, muestra, error }) {
  if (error) {
    return (
      <div className="mt-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2">
        <b>Este machote no se puede ver sin datos reales.</b> Su plantilla arma una
        tabla con lo que manda la app —las partidas, los hitos, la rejilla de la
        semana— y con datos de ejemplo no alcanza a llenarla. El aviso está bien;
        lo que no alcanza es la previa.
        <div className="font-mono text-[10px] text-amber-700 mt-1">{error}</div>
      </div>
    );
  }
  return (
    <div className="mt-2 border border-stone-200 rounded overflow-hidden">
      <div className="px-2 py-1.5 bg-stone-50 border-b border-stone-200">
        <div className="text-[10px] uppercase tracking-widest text-stone-400">Asunto</div>
        <div className="text-xs font-semibold">{asunto}</div>
      </div>
      {muestra && (
        <p className="text-[10px] text-amber-800 bg-amber-50 border-b border-amber-200 px-2 py-1.5">
          Es el <b>machote</b>, con datos inventados. El diseño, el asunto y las
          secciones son los de verdad; los números y los nombres los pone la app
          en el momento de mandarlo.
        </p>
      )}
      <iframe title="correo" srcDoc={html} className="w-full h-[460px] bg-white" />
    </div>
  );
}

/* Un aviso hecho a mano: clave, contenido y a quién va.
   Usa el formato genérico de `send-mail` —título, subtítulo, nota y secciones—
   que es el único que no necesita una plantilla nueva desplegada. */
function AvisoNuevo({ correosConocidos, hacer, onListo }) {
  const [ev, setEv] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [titulo, setTitulo] = useState("");
  const [subtitulo, setSubtitulo] = useState("");
  const [nota, setNota] = useState("");
  const [secs, setSecs] = useState([{ titulo: "", filas: [["", ""]] }]);
  const [elegidos, setElegidos] = useState([]);
  const [otros, setOtros] = useState("");
  const [yendo, setYendo] = useState(false);
  /* La previa de este formulario vive AQUÍ y no arriba: la clave todavía no
     existe en la lista, así que el panel de su renglón no tendría renglón. */
  const [mio, setMio] = useState(null);

  /* La clave entra al mismo espacio de nombres que los avisos de las apps: si
     se escribe con espacios o acentos, `send-mail` no la va a encontrar nunca
     y el aviso queda mudo sin decir por qué. */
  const clave = ev.trim().toLowerCase().replace(/[^a-z0-9_:]+/g, "_").replace(/^_+|_+$/g, "");

  const formato = () => ({
    titulo: titulo.trim() || clave,
    subtitulo: subtitulo.trim() || undefined,
    nota: nota.trim() || undefined,
    secciones: secs
      .map((s) => ({
        titulo: s.titulo.trim() || undefined,
        filas: s.filas.filter(([k, v]) => k.trim() || v.trim()),
      }))
      .filter((s) => s.titulo || s.filas.length),
  });

  const destinatarios = () => [
    ...elegidos,
    ...otros.split(/[,\s;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean),
  ];

  const guardar = async () => {
    if (!clave) return;
    setYendo(true);
    await hacer({ accion: "guardar_aviso", evento: clave, descripcion, manual: true, formato: formato() },
      `Aviso «${clave}» guardado.`, "nuevo");
    for (const em of destinatarios()) {
      await hacer({ accion: "agregar", evento: clave, email: em }, null, "nuevo");
    }
    setYendo(false);
    onListo();
  };

  const mandar = async () => {
    const d = destinatarios();
    if (!window.confirm(`Mandar «${titulo.trim() || clave}» ahora.\n\nVa a salir un correo de verdad${d.length ? ` a ${d.length} persona(s)` : ""}, además de los que ya tenga el aviso guardado.\n\n¿Mandar?`)) return;
    setYendo(true);
    await hacer({ accion: "enviar", evento: clave, datos: formato(), to: d }, "Correo mandado.", "nuevo");
    setYendo(false);
  };

  return (
    <div className="bg-white border border-emerald-300 rounded-lg p-3 space-y-3">
      <p className="text-[11px] text-stone-500">
        Un aviso hecho a mano. Se guarda con su clave y su gente, y lo puedes
        mandar desde aquí. <b>Para que salga solo</b> —al surtir material, al
        cerrar una obra— alguien tiene que dispararlo desde la app que lo sabe;
        esto no lo programa.
      </p>

      <div className="grid gap-2 md:grid-cols-3">
        <label className="text-[10px] uppercase tracking-widest text-stone-400">Clave
          <input value={ev} onChange={(e) => setEv(e.target.value)} placeholder="aviso_de_almacen"
            className={campo + " mt-0.5 font-mono normal-case tracking-normal"} />
          {clave && clave !== ev.trim() && (
            <span className="block text-[10px] text-amber-700 mt-0.5 normal-case tracking-normal">
              se va a guardar como <code className="font-mono">{clave}</code>
            </span>
          )}
        </label>
        <label className="text-[10px] uppercase tracking-widest text-stone-400 md:col-span-2">Qué es
          <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)}
            placeholder="para qué sirve y cuándo se manda"
            className={campo + " mt-0.5 normal-case tracking-normal"} />
        </label>
        <label className="text-[10px] uppercase tracking-widest text-stone-400">Título
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)}
            className={campo + " mt-0.5 normal-case tracking-normal"} />
        </label>
        <label className="text-[10px] uppercase tracking-widest text-stone-400">Subtítulo
          <input value={subtitulo} onChange={(e) => setSubtitulo(e.target.value)}
            className={campo + " mt-0.5 normal-case tracking-normal"} />
        </label>
        <label className="text-[10px] uppercase tracking-widest text-stone-400">Nota al pie
          <input value={nota} onChange={(e) => setNota(e.target.value)}
            className={campo + " mt-0.5 normal-case tracking-normal"} />
        </label>
      </div>

      <div className="space-y-2">
        {secs.map((s, i) => (
          <div key={i} className="border border-stone-200 rounded p-2">
            <div className="flex gap-2 items-center">
              <input value={s.titulo} placeholder="Título de la sección"
                onChange={(e) => { const c = [...secs]; c[i] = { ...s, titulo: e.target.value }; setSecs(c); }}
                className={campo + " flex-1"} />
              {secs.length > 1 && (
                <button onClick={() => setSecs(secs.filter((_, j) => j !== i))}
                  className="text-[11px] text-stone-400 hover:text-red-600 px-1">quitar sección</button>
              )}
            </div>
            {s.filas.map(([k, v], j) => (
              <div key={j} className="flex gap-2 mt-1">
                <input value={k} placeholder="concepto"
                  onChange={(e) => { const c = [...secs]; const f = [...s.filas]; f[j] = [e.target.value, v]; c[i] = { ...s, filas: f }; setSecs(c); }}
                  className={campo + " flex-1"} />
                <input value={v} placeholder="valor"
                  onChange={(e) => { const c = [...secs]; const f = [...s.filas]; f[j] = [k, e.target.value]; c[i] = { ...s, filas: f }; setSecs(c); }}
                  className={campo + " flex-1"} />
                <button onClick={() => { const c = [...secs]; c[i] = { ...s, filas: s.filas.filter((_, m) => m !== j) }; setSecs(c); }}
                  className="text-stone-300 hover:text-red-600 px-1 text-xs">×</button>
              </div>
            ))}
            <button onClick={() => { const c = [...secs]; c[i] = { ...s, filas: [...s.filas, ["", ""]] }; setSecs(c); }}
              className="text-[11px] text-emerald-700 hover:underline mt-1">+ renglón</button>
          </div>
        ))}
        <button onClick={() => setSecs([...secs, { titulo: "", filas: [["", ""]] }])}
          className="text-[11px] text-emerald-700 hover:underline">+ sección</button>
      </div>

      <div>
        <label className="text-[10px] uppercase tracking-widest text-stone-400">A quién va</label>
        <div className="flex gap-1.5 flex-wrap mt-1">
          {correosConocidos.map((em) => {
            const on = elegidos.includes(em);
            return (
              <button key={em}
                onClick={() => setElegidos(on ? elegidos.filter((x) => x !== em) : [...elegidos, em])}
                className={`font-mono rounded-full border px-2 py-0.5 text-[11px] ${
                  on ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                     : "bg-white border-stone-300 text-stone-500"}`}>
                {em}
              </button>
            );
          })}
        </div>
        <input value={otros} onChange={(e) => setOtros(e.target.value)}
          placeholder="y otros que no estén en la lista, separados por coma"
          className={campo + " mt-1.5 font-mono text-[11px]"} />
      </div>

      <div className="flex gap-2">
        <button disabled={!clave || yendo} onClick={guardar}
          className="px-3 py-1.5 bg-emerald-700 text-white text-xs rounded hover:bg-emerald-800 disabled:opacity-30">
          Guardar el aviso
        </button>
        <button disabled={!clave || yendo} onClick={async () => {
            if (mio) { setMio(null); return; }
            setYendo(true);
            try {
              const r = await window.avisos({ accion: "previa", evento: clave, datos: formato() });
              setMio({ asunto: r.asunto, html: r.html });
            } catch (e) { setMio({ error: String(e?.message || e) }); }
            setYendo(false);
          }}
          className="px-3 py-1.5 border border-stone-300 text-xs rounded hover:bg-stone-50 disabled:opacity-30">
          {mio ? "Ocultar el correo" : "Ver el correo"}
        </button>
        <button disabled={!clave || yendo} onClick={mandar}
          className="px-3 py-1.5 border border-amber-400 text-amber-800 text-xs rounded hover:bg-amber-50 disabled:opacity-30">
          Mandarlo ahora
        </button>
      </div>

      {mio && <PanelCorreo {...mio} />}
    </div>
  );
}
