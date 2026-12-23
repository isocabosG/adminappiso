import React, { useState, useEffect, useMemo, useCallback, useRef, Fragment, Component } from "react";
import { LOGO_ISO, LEAF_WHITE } from "./logoISO.js";
import { supabase } from "./supabaseClient.js";
import Preguntar from "./Preguntar.jsx";
import Usuarios from "./Usuarios.jsx";
import Avisos from "./Avisos.jsx";
import Buzon from "./Buzon.jsx";
import Ayuda from "./Ayuda.jsx";
import { bomPorHito, sinOrden } from "./mrp.js";
import { leadDe, porqueLead, fechaPedido } from "./hitos.js";

// Recargar de verdad la version desplegada. Un location.reload() pelado puede
// contestarse con el index.html que el navegador tiene en cache y dejarte en la
// version vieja aunque Vercel ya sirva la nueva; por eso primero se tira la
// Cache API y luego se pide el documento con un ?v= que ninguna cache tiene
// guardado. La app no lee parametros de la URL, asi que el ?v= no estorba.
async function recargarVersion() {
  try {
    if (window.caches?.keys) {
      const ks = await window.caches.keys();
      await Promise.all(ks.map((k) => window.caches.delete(k)));
    }
  } catch (e) { /* sin Cache API basta el ?v= de abajo */ }
  try {
    const u = new URL(window.location.href);
    u.searchParams.set("v", Date.now().toString(36));
    window.location.replace(u.toString());
  } catch (e) { window.location.reload(); }
}

function extraerJSON(txt) {
  if (!txt || !txt.trim()) throw new Error("la IA devolvió una respuesta vacía");
  let s = txt.trim();
  const a = s.indexOf("{"); const b = s.lastIndexOf("}");
  if (a >= 0 && b > a) s = s.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) {
    let f = s.replace(/,\s*$/, "");
    const oc = (f.match(/\[/g) || []).length, cc = (f.match(/\]/g) || []).length;
    const oo = (f.match(/{/g) || []).length, co = (f.match(/}/g) || []).length;
    f += "]".repeat(Math.max(0, oc - cc)) + "}".repeat(Math.max(0, oo - co));
    try { return JSON.parse(f); } catch (e2) {
      console.error("Respuesta IA no parseable:", txt);
      throw new Error("formato inesperado de la IA. Empieza con: " + s.slice(0, 160));
    }
  }
}


/* ================================================================
   ADMIN · IMPORTACIONES — INNOVACIÓN SOLAR
   Catálogo con promedio ponderado histórico + ciclo de vida del
   costo (provisional → real) + envío manual a Zoho.
   ================================================================ */

// NOMBRE DE ESTA ENTREGA.  [7-nov-2026]
// `__BUILD__` dice QUE build corre, pero es un numero que nadie reconoce de
// memoria. Este rotulo dice QUE TRAE, y es lo que se mira de un vistazo para
// saber si el despliegue ya entro. Se cambia a mano en cada entrega con nombre.
const RELEASE = "AYUDA POR PESTAÑA";
// Fecha del build en hora de Los Cabos, para el encabezado: «v 17-dic-2026 14:20».
const verBuild = (() => {
  try {
    const d = new Date(String(__BUILD__).replace(" UTC", "Z").replace(" ", "T"));
    if (isNaN(d)) return String(__BUILD__);
    const f = d.toLocaleDateString("es-MX", { timeZone: "America/Mazatlan", day: "2-digit", month: "short", year: "numeric" }).replace(/\./g, "").replace(/ /g, "-");
    const h = d.toLocaleTimeString("es-MX", { timeZone: "America/Mazatlan", hour: "2-digit", minute: "2-digit", hour12: false });
    return `${f} ${h}`;
  } catch (e) { return String(__BUILD__); }
})();

const uid = () => Math.random().toString(36).slice(2, 9);
const mx = (n) => (isFinite(n) ? n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—");
const mx0 = (n) => (isFinite(n) ? n.toLocaleString("es-MX", { maximumFractionDigits: 0 }) : "—");

/* ── CONTRATOS SEPARADOS USD + MXN ─────────────────────────────── [17-dic-2026]
   Fran: «hay proyectos como todos los de Chileno GV que se contrataron una parte, los
   equipos, en USD, y otra parte, la mano de obra, en pesos». Medido en Zoho con la
   SO-01107 (CHILENO GV 7A): la OV es de 196,360 USD y su unica factura de 169,770 USD;
   los pagos de la mano de obra entran en PESOS a BBVA Pesos y Zoho los aplica a esa misma
   factura convertidos al tipo de cambio del dia (281,006 MXN quedaron como 14,216 USD).
   Asi el contrato en pesos se mide en dolares y la app lo daba por 98% cobrado.
   Con `contratoSep.on` en los datos del proyecto cada moneda se mide contra SU contrato:
     · cobrado USD = pagos de Zoho depositados en cuentas de DOLARES (su monto en USD)
                     + pagos a mano marcados USD
     · cobrado MXN = pagos de Zoho depositados en cuentas de PESOS (su bcy_amount, el
                     monto en pesos que de verdad entro) + pagos a mano marcados MXN
   La cuenta se reconoce por el NOMBRE («BBVA Dólares» / «BBVA Pesos»). Para filtros y
   totales se combina en USD al tipo de cambio del dia (decision de Fran); la ficha
   ensena cada moneda aparte. Los contratos se capturan CON IVA, igual que el contratado. */
const ctaMonedaDe = (r) => (/d[oó]lar|usd/i.test(r?.cuenta || "") ? "USD"
  : /peso|mxn/i.test(r?.cuenta || "") ? "MXN" : (r?.cur === "MXN" ? "MXN" : "USD"));
/* [17-dic-2026, tarde] EL COMBINADO VA AL TC DEL CONTRATO, NO AL DE HOY. Fran con CHILENO GV 4B:
   «hasta arriba dice contratado 198,478; deberia decir 196,955, lo de la orden de venta». Tiene
   razon: la OV ya trae la parte en pesos convertida al TC del dia en que se armo, y eso es lo que
   se firmo. Si `totalOV` (con IVA, en USD) es mayor que el contrato USD, ese TC se deduce:
   tcK = contrato MXN / (totalOV - contrato USD) — en la 4B, 492,993.36 / 26,648 = 18.50. Con el,
   el contratado combinado es EXACTO la OV y no se mueve con el dolar. Solo si la OV no lo permite
   (sin total, o menor que la parte USD) se cae al TC de hoy, y se dice. */
/* [18-dic-2026] El contrato separado también viene de Books: campos de la OV «Contrato USD»
   (cf_contrato_usd) y «Contrato MXN» (cf_contrato_mxn), que llena Quote Creator al confirmar o se
   capturan a mano en Books. Fran: «si el contrato viene así, lo debe de jalar». Lo capturado en
   AdminApp (datos.contratoSep, aunque sea apagado) manda sobre Books. */
function sepDeOV(so) {
  if (!so) return null;
  const de = (k) => {
    if (so[k + "_unformatted"] != null) return +so[k + "_unformatted"] || 0;
    if (so[k] != null && so[k] !== "") return +so[k] || 0;
    const c = (so.custom_fields || []).find((f) => f.api_name === k || f.placeholder === k);
    return c ? (+c.value || 0) : 0;
  };
  const usd = de("cf_contrato_usd"), mxn = de("cf_contrato_mxn");
  return (usd > 0 || mxn > 0) ? { on: true, usd, mxn, deBooks: true } : null;
}
function sepEf(datos, so) { return datos?.contratoSep ?? sepDeOV(so); }
function contratoSeparado(datos, pagosOV, tc, totalOV, so) {
  const cs = sepEf(datos, so);
  if (!cs?.on) return null;
  const cUSD = +cs.usd || 0, cMXN = +cs.mxn || 0;
  const resto = (+totalOV || 0) - cUSD;
  const tcK = (cMXN > 0 && resto > 0.5) ? cMXN / resto : 0;
  const tcHoy = tc;
  tc = tcK > 0 ? tcK : tcHoy;
  let zUSD = 0, zMXN = 0, sinPesos = 0;
  for (const r of (pagosOV?.lista || [])) {
    const m = +r.monto || 0;
    if (r.cur === "MXN") { zMXN += m; continue; }                     // pago a factura en pesos
    if (ctaMonedaDe(r) === "MXN") {
      if (+r.bcy > 0) zMXN += +r.bcy;                                  // lo que entro en pesos
      else { sinPesos++; zMXN += tcHoy > 0 ? m * tcHoy : 0; }          // cache viejo sin bcy: aproximado al TC de hoy
    } else zUSD += m;
  }
  let mUSD = 0, mMXN = 0;
  for (const p of (datos?.pagos || [])) { const m = +p.monto || 0; if (p.moneda === "MXN") mMXN += m; else mUSD += m; }
  const cobUSD = zUSD + mUSD, cobMXN = zMXN + mMXN;
  const saldoUSD = Math.max(0, cUSD - cobUSD), saldoMXN = Math.max(0, cMXN - cobMXN);
  const eq = (mxn) => (tc > 0 ? mxn / tc : 0);
  const totalEq = cUSD + eq(cMXN), saldoEq = saldoUSD + eq(saldoMXN);
  const cobEq = Math.max(0, totalEq - saldoEq);
  const pct = totalEq > 0 ? (saldoEq <= 0.5 ? 100 : Math.max(0, Math.min(99, Math.floor((cobEq / totalEq) * 100)))) : null;
  return { cUSD, cMXN, zUSD, zMXN, mUSD, mMXN, cobUSD, cobMXN, saldoUSD, saldoMXN, totalEq, saldoEq, cobEq, pct, sinPesos, sinTc: !(tc > 0),
           tcUsado: tc, tcDelContrato: tcK > 0 };
}
/* ---------------------------------------------------------------------------
   HOY, DONDE ESTÁ LA GENTE — NO EN UTC  [7-nov-2026]

   Esto decía `new Date().toISOString().slice(0, 10)`, que da la fecha en UTC.
   Los Cabos va SIETE HORAS atrás, así que entre las 5 de la tarde y la
   medianoche UTC ya es mañana y la app escribía la fecha de mañana en todo:
   en el movimiento, en el gasto que se manda a Zoho, en los cachés.

   ASÍ SE PERDIÓ EL EGRESO DE 30.48 DÓLARES. Se capturó el 6 de noviembre a
   las 20:08 y se guardó con fecha 7. Zoho opera en Mexico/BajaSur igual que
   nosotros, y el saldo de una cuenta bancaria es el saldo AL DÍA DE HOY: una
   transacción fechada mañana no cuenta todavía. Por eso BBVA Dólares seguía
   en 222,775.41 por más que se le picara «actualizar» — el cargo estaba
   registrado, pero con fecha del día siguiente.

   Las Edge Functions ya restaban las siete horas a mano (`Date.now() - 7h`).
   La que faltaba era la pantalla. Aquí se usa el reloj de la Mac de quien
   captura, que es el mismo huso que Zoho.
--------------------------------------------------------------------------- */
const hoy = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const fileToB64 = (file) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = () => rej(new Error("No se pudo leer el archivo"));
    r.readAsDataURL(file);
  });

// Zona para soltar los PDF de una importacion.
//
// Antes eran tres campos separados y habia que ir a buscar cada archivo en su
// carpeta. Ahora se arrastran todos juntos y la app los clasifica por el nombre.
// La adivinanza se equivoca a veces, asi que CADA archivo trae su selector a la
// vista: adivinar sin poder corregir seria peor que preguntar.
const TIPOS_PDF = { pedimento: "Pedimento", cotizacion: "Cotizacion", factura: "Factura", oc: "OC" };

const adivinaTipoPDF = (nombre = "") => {
  const n = nombre.toLowerCase();
  if (/perezgrovas|cotiz|quote/.test(n)) return "cotizacion";
  if (/pedimento|pedim/.test(n)) return "pedimento";
  return "factura";   // lo mas comun, y lo menos danino si se equivoca
};

// UN PEDIMENTO. LAS COTIZACIONES, LAS QUE HAGAN FALTA.  [20-nov-2026]
//
// El limite era «un pedimento y una cotizacion». La segunda mitad estaba mal y
// se vio en la importacion 6004711: Perezgrovas manda DOS cotizaciones —
// «COTIZACION INNOVACION IMPUESTOS» y «COTIZACION INNOVACION OTROS»— y las dos
// traen datos que la app usa. Con el limite se empujaban: marcar una convertia
// la otra en factura, y al reves. Fran: «le picamos cotizacion y cambia el de
// arriba a factura y viceversa».
//
// Un pedimento SI es uno solo por importacion, y ese limite se queda. Las
// cotizaciones pasan al cajon sin limite, como las facturas, y la extraccion
// las lee TODAS: antes `pdfCot` tomaba la primera que encontrara, asi que aun
// subiendo las dos solo se leia una.
//
// GANA EL QUE LA PERSONA ACABA DE ESCOGER.  [20-nov-2026]
//
// El ganador era siempre `ids[ids.length - 1]`, el ultimo EN ORDEN DE LISTA. Al
// soltar archivos eso esta bien —gana el mas nuevo—, pero al cambiar el tipo a
// mano estaba al reves: si ya habia una cotizacion mas abajo en la lista,
// marcar otra como cotizacion la convertia a ella en factura. Desde afuera se
// ve como si la app se negara a aceptarla.
//
// Fran, 20-nov: «la cotizacion de impuestos no nos deja meterla como
// cotizacion, se auto-cambia a factura». No era que no la dejara: la aceptaba y
// en el mismo instante se la quitaba.
//
// `preferido` es el archivo que la persona acaba de tocar. Si lo hay, gana el;
// y el aviso lo dice, porque un cambio silencioso en OTRO renglon es
// exactamente igual de confuso.
const unoSolo = (lista, preferido = null) => {
  let out = lista;
  for (const t of ["pedimento"]) {
    const ids = out.filter((a) => a.tipo === t).map((a) => a.id);
    if (ids.length > 1) {
      const ganador = (preferido && ids.includes(preferido)) ? preferido : ids[ids.length - 1];
      out = out.map((a) => (a.tipo === t && a.id !== ganador ? { ...a, tipo: "factura" } : a));
    }
  }
  return out;
};

const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB");

function ZonaPDFs({ archivos, setArchivos, onCambio }) {
  const [sobre, setSobre] = useState(false);
  const [leyendo, setLeyendo] = useState(0);
  const [ignorados, setIgnorados] = useState([]);
  const inputRef = useRef(null);

  const agregar = async (lista) => {
    const todos = Array.from(lista || []);
    const pdfs = todos.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    // Lo que no es PDF se dice, no se traga en silencio.
    setIgnorados(todos.filter((f) => !pdfs.includes(f)).map((f) => f.name));
    if (!pdfs.length) return;
    setLeyendo(pdfs.length);
    try {
      const nuevos = [];
      for (const f of pdfs) {
        try {
          nuevos.push({ id: uid(), nombre: f.name, tam: f.size, tipo: adivinaTipoPDF(f.name), b64: await fileToB64(f) });
        } catch {
          setIgnorados((x) => [...x, f.name + " (no se pudo leer)"]);
        }
      }
      if (nuevos.length) setArchivos((prev) => {
        let out = unoSolo([...prev, ...nuevos]);
        // Toda importacion necesita un pedimento. Si ningun nombre lo delato, se
        // lo queda el primer archivo: es corregible de un clic, y deja el boton
        // de extraer vivo en vez de muerto sin explicacion.
        if (!out.some((a) => a.tipo === "pedimento") && out.length) {
          out = out.map((a, i) => (i === 0 ? { ...a, tipo: "pedimento" } : a));
        }
        return out;
      });
      onCambio?.();
    } finally { setLeyendo(0); }
  };

  const [desplazado, setDesplazado] = useState(null);   // a quien se le quito el puesto
  const cambiarTipo = (id, tipo) => setArchivos((prev) => {
    const marcado = prev.map((a) => (a.id === id ? { ...a, tipo } : a));
    const out = unoSolo(marcado, id);
    // Si al escoger este se le cambio el tipo a otro, se dice en voz alta.
    const movido = out.find((a) => a.id !== id && a.tipo !== marcado.find((x) => x.id === a.id)?.tipo);
    setDesplazado(movido ? { nombre: movido.nombre, tipo } : null);
    return out;
  });
  const quitar = (id) => setArchivos((prev) => prev.filter((a) => a.id !== id));

  const nPed = archivos.filter((a) => a.tipo === "pedimento").length;
  const nFac = archivos.filter((a) => a.tipo === "factura").length;

  return (
    <div>
      <div
        onDragOver={(e) => { e.preventDefault(); setSobre(true); }}
        onDragEnter={(e) => { e.preventDefault(); setSobre(true); }}
        onDragLeave={(e) => { e.preventDefault(); setSobre(false); }}
        onDrop={(e) => { e.preventDefault(); setSobre(false); agregar(e.dataTransfer?.files); }}
        onClick={() => inputRef.current?.click()}
        className={`rounded-lg border-2 border-dashed px-4 py-6 text-center cursor-pointer transition-colors ${sobre ? "border-teal-600 bg-teal-50" : "border-stone-300 bg-stone-50/60 hover:border-teal-400 hover:bg-teal-50/40"}`}>
        <p className="text-sm font-medium text-stone-700">
          {leyendo ? `Leyendo ${leyendo} archivo${leyendo > 1 ? "s" : ""}...` : "Arrastra aqui los PDF de esta importacion"}
        </p>
        <p className="mt-1 text-[11px] text-stone-500">Pedimento, cotizacion y facturas, todos juntos. O haz clic para buscarlos.</p>
        <input ref={inputRef} type="file" accept="application/pdf" multiple className="hidden"
          onChange={(e) => { agregar(e.target.files); e.target.value = ""; }} />
      </div>

      {desplazado && (
        <p className="mt-2 text-[11px] text-amber-700">
          Solo cabe un pedimento por importación, así que <b>{desplazado.nombre}</b> pasó a Factura. Si ésa era la buena, cámbiala tú y la otra se moverá.
        </p>
      )}
      {ignorados.length > 0 && (
        <p className="mt-2 text-[11px] text-amber-700">No se agrego: {ignorados.join(", ")} — aqui solo entran PDF.</p>
      )}

      {archivos.length > 0 && (
        <ul className="mt-2 space-y-1">
          {archivos.map((a) => (
            <li key={a.id} className="flex items-center gap-2 bg-white border border-stone-200 rounded px-2.5 py-1.5">
              <span className="text-xs text-stone-700 truncate flex-1" title={a.nombre}>{a.nombre}</span>
              <span className="text-[10px] text-stone-400 tabular-nums">{kb(a.tam)}</span>
              <select value={a.tipo} onChange={(e) => cambiarTipo(a.id, e.target.value)}
                className="text-[11px] border border-stone-300 rounded px-1.5 py-0.5 bg-white text-stone-700">
                {Object.entries(TIPOS_PDF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button onClick={() => quitar(a.id)} className="text-stone-400 hover:text-red-600 text-xs px-1" title="Quitar">&times;</button>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-2 text-[11px] text-stone-500">
        {nPed ? "\u2713 Pedimento listo" : "Falta marcar cual es el pedimento"}
        {" \u00b7 "}
        {nFac ? `${nFac} factura${nFac > 1 ? "s" : ""}` : "sin facturas"}
        {nFac ? "" : " (se necesitan para desglosar los kits)"}
      </p>
    </div>
  );
}

const adivinaCategoria = (desc = "") => {
  const d = desc.toLowerCase();
  if (/(inversor|inverter|sol-?ark|sol ark)/.test(d)) return "Inversor";
  if (/(panel|m[oó]dulo fotovolt|fotovoltaico)/.test(d)) return "Panel";
  if (/(bater|battery|litio|lithium|ecube|xcellent|xtreme|extreme|acumulaci[oó]n|almacenamiento)/.test(d)) return "Batería";
  return "Otro";
};

// Empate determinístico de modelos Renon conocidos → SKU, por el código Mark&No de la factura.
// XTH = Extreme HV, XTL = Extreme LV, XC = Xcellent, EC060 = ECube 60. EM/MC distinguen batería vs módulo de control.
function matchRenonSku(modelo, desc) {
  const s = ((modelo || "") + " " + (desc || "")).toUpperCase();
  const esControl = /\bMC\d|CONTROL BOX|UNIDAD DE CONTROL|POWER CONTROL|M[ÓO]DULO DE CONTROL/.test(s);
  if (/XTH/.test(s)) return esControl ? "MC050" : "BREHV5KW";
  if (/XTL/.test(s)) return esControl ? "MC300" : "BRELV5KW";
  if (/XC-?0?16|XCELLENT/.test(s)) return "BREP16KW";
  if (/EC-?0?60|ECUBE\s*60|ECUBE60/.test(s)) return "ECUBE60";
  return null;
}

const PROMPT_EXTRACCION = `Eres un extractor de datos de comercio exterior mexicano. Recibes varios PDFs: (1) un PEDIMENTO de importación, (2) si vienen, UNA O VARIAS COTIZACIONES de la Agencia Aduanal Perezgrovas —suelen ser dos, una de IMPUESTOS y otra de OTROS gastos, y los conceptos de abajo pueden estar repartidos entre ellas: búscalos en todas— y (3) si viene, la ORDEN DE COMPRA de Innovación Solar, que es el único documento donde el SKU viene escrito. Extrae los datos y responde ÚNICAMENTE con JSON compacto, sin markdown, sin explicaciones. Usa números sin comas ni símbolos. Si un dato no aparece, usa null.

Esquema exacto:
{"numero":"","fecha":"YYYY-MM-DD","tc":0,"aduana":"","proveedorExt":"","pesoBrutoKg":0,"oc":"","partidas":[{"desc":"","cantidad":0,"fobUnitUSD":0,"pesoPartidaKg":0,"igiMXN":0,"sku":""}],"fleteInternacionalMXN":0,"iccMXN":0,"iccUsd":0,"dtaMXN":0,"prvMXN":0,"ivaMXN":0,"honorariosMXN":0,"cruceSDTJusd":0,"cruceSDTJmxn":0}

Reglas:
- numero, fecha, aduana: del PEDIMENTO. tc = TIPO DE CAMBIO oficial del PEDIMENTO (NO el de la cotización, que suele ser distinto).
- ESTRUCTURA DE CADA PARTIDA en el anexo del pedimento: cada renglón trae DOS líneas de números.
   · Línea 1: [fracción] ... [CANTIDAD UMC = PIEZAS] [código UMT] [CANTIDAD UMT = KILOS] [país] [país] [IVA] [tasa] ... [IMPORTE IVA en pesos].
   · Línea 2: [VAL. ADUANA en pesos]  [IMP. PRECIO PAGADO en pesos]  [PRECIO UNITARIO en pesos].
- partidas: una por cada renglón. Para CADA partida:
   · cantidad = CANTIDAD UMC = número de PIEZAS (la PRIMERA cantidad de la línea 1). NUNCA uses la CANTIDAD UMT: ESA ES EL PESO EN KILOS, no piezas ni precio.
   · fobUnitUSD = PRECIO UNITARIO en pesos (línea 2) ÷ tc. Equivale a (IMP. PRECIO PAGADO ÷ tc ÷ piezas). NO es la cantidad UMT.
   · pesoPartidaKg = SOLO cuando el código UMT de ESA partida es de peso (KG, KGS, KILO). Entonces CANTIDAD UMT son los kilos TOTALES de la partida: cópiala tal cual, sin dividir. Si el UMT es PZA, PIEZA, JUEGO, PAR, METRO o cualquier unidad que NO sea peso, pon null — esa cantidad son piezas, no kilos. NUNCA repitas en este campo el mismo número que pusiste en la cantidad de piezas.
   · sku = SOLO si viene la ORDEN DE COMPRA y en ella hay un renglón con la MISMA cantidad y el MISMO precio unitario que esta partida: copia su SKU exacto (en la OC aparece como "SKU : XXXX"). Si no viene OC, o si no empata con claridad, deja "".
   · igiMXN = importe de IGI de esa partida en pesos (0 si la tasa IGI es 0%).
   · desc = descripción CORTA (máximo 40 caracteres, sin repetir texto).
- pesoBrutoKg = el PESO BRUTO impreso en el ENCABEZADO del pedimento (ej. "PESO BRUTO: 19,824.220"). Son los kilos de TODO el embarque, no de una partida.
- oc = número de la orden de compra (ej. PO-02601) si viene ese PDF; si no, "".
- fleteInternacionalMXN = renglón FLETES del pedimento — SIEMPRE EN PESOS, nunca en dólares. dtaMXN, prvMXN, ivaMXN = del cuadro de liquidación del pedimento (pesos).
- LAS COTIZACIONES PEREZGROVAS SE LEEN SIEMPRE EN LA COLUMNA DE PESOS. Traen dos columnas, Dlls y Pesos, y muchos renglones vienen llenos en las dos. La de Pesos es la que se desembolsa y es la que manda SIEMPRE: aunque el renglón traiga importe en Dlls, toma el de Pesos, deja el campo de dólares en null y NUNCA conviertas. Un campo que termina en "Usd" se llena SOLO cuando ese renglón no trae NADA en Pesos (celda vacía, "-" o $0); si se llena el de pesos, el de dólares va en null, y al revés. Nunca los dos.
- ICC (cuenta de gastos americana): búscalo PRIMERO en la cotización Perezgrovas, renglón "Cuenta de Gastos Americana (ICC)", que es lo que de verdad se desembolsó, y toma su importe EN PESOS → iccMXN. Solo si ahí no viene, usa "OTROS INCREMENTABLES" del pedimento, que es el valor declarado y puede diferir por el tipo de cambio.
- honorariosMXN = de la cotización Perezgrovas, el renglón "Total de Honorarios mas Servicios Complementarios" —el último del cuadro, suele venir marcado como "3er deposito"— EN PESOS. Es el TOTAL del bloque, no la suma de sus renglones sueltos (Honorarios Agente Aduanal, Servicios Complementarios, Validacion, Generacion de Cove, Prevalidacion, Reconocimiento Aduanero) ni el "Total Pagos a Terceros", que es otro bloque. Si solo encuentras los renglones sueltos y no el total, súmalos.
- "Flete de San Diego a Tijuana" de la cotización → cruceSDTJmxn, EN PESOS, por la regla de arriba. Ese renglón casi siempre trae los dos importes, el de Dlls y el de Pesos: el que vale es el de Pesos. cruceSDTJusd se llena Únicamente si ese renglón no trae nada en la columna de Pesos.
- Responde solo el JSON.`;

/* ---------- Semilla: costos vigentes hoy en Zoho (MXN, landed) ---------- */
const CAT_ROWS = [
["4000429","ABRAZADERA DE EXTREMO UNIVERSAL EC 33-50MM M","Otro",20,34.0,"4053294000003721619"],
["4000601","ABRAZADERA DE EXTREMO UNIVERSAL MC 30-47MM M","Otro",30,34.0,"4053294000003721638"],
["ABZO0001","ABRAZADERA OMEGA 1","Otro",649,5.14,"4053294000003727714"],
["ABZO0112","ABRAZADERA OMEGA 1 1/2","Otro",807,11.15,"4053294000003727733"],
["ABZO0114","ABRAZADERA OMEGA 1 1/4","Otro",676,9.19,"4053294000003727752"],
["ABZO0012","ABRAZADERA OMEGA 1/2","Otro",62,1.87,"4053294000003727771"],
["ABZO0002","ABRAZADERA OMEGA 2","Otro",788,14.03,"4053294000003727790"],
["ABZO0212","ABRAZADERA OMEGA 2 1/2","Otro",66,18.39,"4053294000003727809"],
["ABZO0003","ABRAZADERA OMEGA 3","Otro",75,27.27,"4053294000003727828"],
["ABZ00034","ABRAZADERA OMEGA 3/4","Otro",347,1.74,"4053294000003727847"],
["ABZO0004","ABRAZADERA OMEGA 4","Otro",3,26.0,"4053294000021429743"],
["PVECSR4","ABRAZADERA REMATE CON TIERRA INCLUIDA PV-EC-","Otro",14,106.25,"4053294000003721657"],
["ABZU0001","ABRAZADERA UÑA 1","Otro",135,2.35,"4053294000003727999"],
["ABZU0112","ABRAZADERA UÑA 1 1/2","Otro",84,3.65,"4053294000003728018"],
["ABZU0114","ABRAZADERA UÑA 1 1/4","Otro",136,4.58,"4053294000003728037"],
["ABZU0012","ABRAZADERA UÑA 1/2","Otro",32,1.8,"4053294000003728056"],
["ABZU0002","ABRAZADERA UÑA 2","Otro",63,15.5,"4053294000003728075"],
["ABZU0034","ABRAZADERA UÑA 3/4","Otro",101,3.0,"4053294000003728094"],
["ABZN0001","ABRAZADERA UNICANAL 1","Otro",1160,6.65,"4053294000002569680"],
["ABZN0112","ABRAZADERA UNICANAL 1 1/2","Otro",1732,8.53,"4053294000003727866"],
["ABZN0114","ABRAZADERA UNICANAL 1 1/4","Otro",1420,8.95,"4053294000003727885"],
["ABZN0012","ABRAZADERA UNICANAL 1/2","Otro",208,10.85,"4053294000003727904"],
["ABZN0002","ABRAZADERA UNICANAL 2","Otro",2776,10.44,"4053294000003727923"],
["ABZN0212","ABRAZADERA UNICANAL 2 1/2","Otro",105,19.47,"4053294000003727942"],
["ABZN0003","ABRAZADERA UNICANAL 3","Otro",195,20.55,"4053294000003727961"],
["ABZN0034","ABRAZADERA UNICANAL 3/4","Otro",910,5.41,"4053294000003727980"],
["ABZN0004","ABRAZADERA UNICANAL 4","Otro",175,17.86,"4053294000022709386"],
["AUTI0001","ABRAZADERA UNION CON TIERRA INCLUIDA PV-IC-S","Otro",0,0,"4053294000003721676"],
["AL5W30L","ACEITE SINTETICO 5W30 LITRO","Otro",30,298.85,"4053294000028301073"],
["358358","ACOPLAMIENTO MOTOR PASO A PASO KOHLER","Otro",1,409.87,"4053294000003721695"],
["0E4394","ACTUADOR DE GOBERNADOR PARA GENERADOR GENERA","Otro",1,3575.35,"4053294000028716399"],
["0E4395","ACTUADOR DE GOBERNADOR PARA GENERADOR GENERA","Otro",1,5891.0,"4053294000029352132"],
["AG27","ACUMULADOR GONHER G27","Batería",3,3681.04,"4053294000023314609"],
["AG51R","ACUMULADOR GONHER G51R","Batería",8,2849.14,"4053294000023314578"],
["ADMD0001","ADAPTADOR MACHO DURMAN 1","Otro",6,130.78,"4053294000005751005"],
["ADMD0012","ADAPTADOR MACHO DURMAN 1/2","Otro",3,76.96,"4053294000005751658"],
["ADMD0034","ADAPTADOR MACHO DURMAN 3/4","Otro",24,77.62,"4053294000003728170"],
["CONDC4X4","ADAPTADOR PARA DUCTO CUADRADO 4X4","Otro",4,57.7,"4053294000004881723"],
["CONDC6X6","ADAPTADOR PARA DUCTO CUADRADO 6X6","Otro",45,71.73,"4053294000002576348"],
["CONDC8X8","ADAPTADOR PARA DUCTO CUADRADO 8X8","Otro",1,181.03,"4053294000029697389"],
["TLPA4010","ADAPTADOR POWERLINE STARTER KIT TL-PA4010","Otro",1,1000.0,"4053294000003728113"],
["S3WIFIST","ADAPTADOR SOLIS WIFI STICK S3-WIFI-ST","Otro",1,144.21,"4053294000029926161"],
["SPL1JX2J","ADAPTADOR SPLITER RJ45 1 JACK X 2 JACK HEMBR","Otro",25,104.83,"4053294000005263041"],
["SPL1JX3J","ADAPTADOR SPLITER RJ45 1 JACK X 3 JACK HEMBR","Otro",131,190.08,"4053294000003728189"],
["08TT847","ADHESIVO AEROSOL 847","Otro",22,282.53,"4053294000012476206"],
["ALMREC","ALAMBRE RECOCIDO","Otro",221,34.7,"4053294000005801376"],
["AMARRADOR","AMARRADOR DE BARILLA","Otro",0,0,"4053294000006012777"],
["AA000038","ANCLA ARPON 3/8","Otro",3465,22.38,"4053294000003728208"],
["AN000038","ARANDELA NEOPRENO 3/8","Otro",5969,5.33,"4053294000003728227"],
["APL00012","ARANDELA PLANA 1/2","Otro",701,1.42,"4053294000003728246"],
["APL00014","ARANDELA PLANA 1/4","Otro",23797,0.54,"4053294000002570144"],
["APL00038","ARANDELA PLANA 3/8","Otro",9061,-20.47,"4053294000003728265"],
["APL00516","ARANDELA PLANA 5/16","Otro",15557,48.02,"4053294000003728284"],
["APLI0038","ARANDELA PLANA INOX 3/8","Otro",3486,1.1,"4053294000024212071"],
["APLI0516","ARANDELA PLANA INOX 5/16","Otro",0,0,"4053294000030994126"],
["API7161","ARANDELA PLANA INOX 7/16 X 1","Otro",980,3.0,"4053294000028076156"],
["AP000012","ARANDELA PRESION 1/2","Otro",548,1.2,"4053294000003728303"],
["APR00014","ARANDELA PRESION 1/4","Otro",450,0.26,"4053294000007420043"],
["AP000038","ARANDELA PRESION 3/8","Otro",7107,1.0,"4053294000003728322"],
["APR7161","ARANDELA PRESION INOX 7/16 X 1","Otro",90,5.17,"4053294000028076171"],
["ARMEX1010","ARMEX 10X10 6MTS","Otro",5,215.0,"4053294000029802006"],
["ARMEX1015","ARMEX 10X15 6MTS","Otro",4,198.27,"4053294000022790076"],
["ARMEX1025","ARMEX 10X25 6MTS","Otro",14,258.62,"4053294000023132688"],
["ARMEX1515","ARMEX 15X15 6MTS","Otro",10,192.45,"4053294000025342850"],
["ARMEX1530","ARMEX 15X30 6MTS","Otro",30,270.28,"4053294000025342819"],
["GM95104","ARNES DE CONVERSION DEL CONTROLADOR KOHLER G","Otro",1,7928.29,"4053294000003721714"],
["ACDCA1F","ARRESTOR CONTRA DESCARGA DE CORRIENTE ALTERN","Otro",3,842.18,"4053294000003721733"],
["ACDCA3F","ARRESTOR CONTRA DESCARGA DE CORRIENTE ALTERN","Otro",3,806.31,"4053294000003721752"],
["ACDCD","ARRESTOR CONTRA DESCARGA DE CORRIENTE DIRECT","Otro",2,833.0,"4053294000003721771"],
["CAL1811","AUXILIAR DE CONTACTOR CAL18-11","Otro",9,111.31,"4053294000003721790"],
["CAL1911","AUXILIAR DE CONTACTOR CAL19-11","Otro",6,247.03,"4053294000003721809"],
["CAL411","AUXILIAR DE CONTACTOR CAL4-11","Otro",2,201.62,"4053294000003721828"],
["BDT00012","BARRA TIERRA DE 12 ESPACIOS","Otro",393,178.98,"4053294000003728341"],
["BDT00004","BARRA TIERRA DE 4 ESPACIOS","Otro",5,123.96,"4053294000002570490"],
["BDT00005","BARRA TIERRA DE 5 ESPACIOS","Otro",1,1.0,"4053294000003728455"],
["BDT00006","BARRA TIERRA DE 6 ESPACIOS","Otro",1,1.0,"4053294000003728474"],
["BDT00007","BARRA TIERRA DE 7 ESPACIOS","Otro",0,0,"4053294000003728493"],
["BDT00008","BARRA TIERRA DE 8 ESPACIOS","Otro",1,1.0,"4053294000004116029"],
["CRM2SS","BASE ESTANDAR PARA RELEVADOR CR-M2SS","Otro",2,75.9,"4053294000005135532"],
["CRPSS","BASE ESTANDAR PARA RELEVADOR CR-PSS","Otro",2,78.0,"4053294000003981415"],
["BMS12411","BASE PARA MONTAJE CINCHOS S-12411BL 1X1","Otro",2643,4.4,"4053294000003728614"],
["BM514938","BASE PARA MONTAJE CINCHOS S-14938BL 1 1/2 X ","Otro",3955,7.04,"4053294000003728595"],
["CRU2S","BASE PARA RELEVADOR ENCAPSULADO CR-U2S","Otro",2,175.0,"4053294000028798377"],
["RTFTS4R","BASE RETROFIT TIGO RTF-TS4-R.","Otro",13,458.83,"4053294000003721847"],
["BPEB2KWH","BATERIA BLUE PLANET ENERGY 2KWH","Batería",771,22038.35,"4053294000003695058"],
["BSS550","BATERIA CICLO PROFUNDO SURRETTE S-550","Batería",1,8305.86,"4053294000003721866"],
["BRCHV5KW","BATERIA ECUBE HV RENON 5.12KWH","Batería",600,16158.64,"4053294000020063701"],
["BREHV5KW","BATERIA EXTREME HV RENON 5.12KWH","Batería",464,15458.16,"4053294000018094672"],
["BRELV5KW","BATERIA EXTREME LV RENON 5.12KWH","Batería",238,15044.17,"4053294000018094590"],
["FS48100","BATERIA HOMEGRID 4.8KWH HG-FS48100-15OSJ1","Batería",44,37371.7,"4053294000002570644"],
["LFP05120","BATERIA LFP LITHION HOMEGRID CP1-LFP05120-1A","Batería",2,40528.0,"4053294000002570682"],
["BPT5KWHV","BATERIA PYTES 5.12KWH HV 48100","Batería",160,25913.45,"4053294000004881056"],
["BPT5KWV5","BATERIA PYTES 5.12KWH V5","Batería",192,24054.34,"4053294000004573613"],
["PHI382460","BATERIA SIMPLIPHI 24 VOLTIOS 3.8KHW PHI-3.8-","Batería",2,41000.0,"4053294000002570701"],
["PHI3848M","BATERIA SIMPLIPHI 48 VOLTIOS 3.8KHW PHI-3.8-","Batería",28,30888.63,"4053294000002570720"],
["PHI4948M","BATERIA SIMPLIPHI 48 VOLTIOS 4.9KHW SPHI-4.9","Batería",0,0,"4053294000003582321"],
["BREP16KW","BATERIA XCELLENT PLUS RENON 16KWH","Batería",43,36887.33,"4053294000018094754"],
["BK102040","BLOCK DE CONCRETO 10X20X40 CMS","Otro",0,0,"4053294000003586183"],
["BK152040","BLOCK DE CONCRETO 15X20X40 CMS","Otro",765,20.69,"4053294000005552058"],
["BK202040","BLOCK DE CONCRETO 20X20X40 CMS","Otro",40,30.17,"4053294000026803013"],
["162201B","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",27,512.22,"4053294000003883012"],
["162202B","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",8,1100.0,"4053294000016410771"],
["163231","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",9,1583.33,"4053294000018937697"],
["163301","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",3,1407.6,"4053294000002570760"],
["163321","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",5,2050.0,"4053294000018937747"],
["163322","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",3,3233.33,"4053294000021359420"],
["163323","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",1,4300.0,"4053294000021359389"],
["163351","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",1,1750.0,"4053294000026690512"],
["165281","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",4,3450.0,"4053294000025140349"],
["165283","BLOQUE DE DISTRIBUCION DE ENERGIA EATON BUSS","Otro",1,10300.0,"4053294000025140316"],
["1250206","BLOQUE DE DISTRIBUCION DE ENERGIA FINDER 9D.","Otro",14,354.21,"4053294000003582340"],
["LDA24500","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO LDA-","Otro",30,2716.67,"4053294000006523046"],
["26350A","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO LDA-","Otro",19,2038.74,"4053294000003745020"],
["LDA26500","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO LDA-","Otro",10,2700.0,"4053294000027688344"],
["24500","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO LDB-","Otro",87,2536.62,"4053294000002570874"],
["26350","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO LDB-","Otro",33,1968.42,"4053294000002570779"],
["26500","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO LDB-","Otro",8,2400.0,"4053294000025164869"],
["115001","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB ","Otro",2,765.0,"4053294000002570798"],
["163211","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB ","Otro",5,1100.0,"4053294000004775651"],
["163251","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB ","Otro",13,843.54,"4053294000003582359"],
["163501","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB ","Otro",8,2012.5,"4053294000002570836"],
["162202","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB ","Otro",3,530.0,"4053294000002570817"],
["212401","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB ","Otro",16,2060.25,"4053294000002570855"],
["1123503","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",1,3850.0,"4053294000024813524"],
["16203","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",2,4500.0,"4053294000031037002"],
["162201","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",7,490.0,"4053294000003582378"],
["212500","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",2,1071.0,"4053294000002570893"],
["22201","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",11,1290.91,"4053294000004414097"],
["245001","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",175,2636.4,"4053294000002570912"],
["245003","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",28,6551.66,"4053294000002570931"],
["26201","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",92,1624.46,"4053294000002570950"],
["26203","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",4,3862.5,"4053294000003582397"],
["263501","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",54,2051.85,"4053294000002570969"],
["265001","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",70,2227.91,"4053294000004492075"],
["265003","BLOQUE DE DISTRIBUCION DE ENERGIA ILSCO PDB-","Otro",7,5600.0,"4053294000026236694"],
["BMU8048","BMU PARA GABINETE BPE 2.0","Otro",23,23440.28,"4053294000002570988"],
["BMUBILX","BMU PARA GABINETE BPE LX","Otro",13,34436.78,"4053294000004692101"],
["0G3224TA","BOBINA DE ENCENDIDO ASSY NO ADV 760/990","Otro",2,1038.87,"4053294000002571007"],
["001380","BOBINA DE INICIO GENERAC 0G885","Otro",4,1300.0,"4053294000025270001"],
["1786935","BOBINA RCT ROGOWSKI FLEXIBLE DE 7 DE DIAMETR","Otro",3,2817.75,"4053294000002571045"],
["ESTOPA01","BOLSA DE ESTOPA","Otro",65,48.34,"4053294000003586221"],
["BBG00000","BOLSA PARA BASURA GRANDE","Otro",0,0,"4053294000003586107"],
["BBM00000","BOLSA PARA BASURA MEDIANA","Otro",0,0,"4053294000003586126"],
["BA04884","BOMBA DE AGUA MAGNUM 35 0F19600106","Otro",1,3500.0,"4053294000004573228"],
["PW020","BOMBA DE CALOR PW020 37400 BTU 1F","Otro",3,29728.34,"4053294000009052886"],
["BCU140K1F","BOMBA DE CALOR ULTRATEMP 140KBTU 1F","Otro",8,103164.62,"4053294000003582416"],
["BCU140K3F","BOMBA DE CALOR ULTRATEMP 140KBTU 3F","Otro",3,113729.33,"4053294000003827620"],
["BCU70K1F","BOMBA DE CALOR ULTRATEMP 70KBTU 1F","Otro",2,71657.5,"4053294000005587368"],
["BPEMERG","BOTON DE PARO DE EMERGENCIA","Otro",1,840.0,"4053294000003831258"],
["BCLSP01","BRAZO COPLE PARA LAMPARA SOLAR POLUX","Otro",2,446.76,"4053294000002571066"],
["BLLSP02","BRAZO LINEAL PARA LAMPARA SOLAR POLUX","Otro",2,446.76,"4053294000002571085"],
["PNL60300","BREAKER OUTBACK PNL-60-300VDC","Otro",3,735.35,"4053294000015416284"],
["BRC00038","BROCA PARA CONCRETO 3/8 X 6","Otro",642,39.17,"4053294000002571104"],
["BRC00058","BROCA PARA CONCRETO 5/8 X 12","Otro",49,97.88,"4053294000013651047"],
["BRM00014","BROCA PARA METAL 1/4 X 5","Otro",252,33.25,"4053294000002571123"],
["BMHSS14","BROCA PARA METAL 1/4 X 5 HSS-G","Otro",97,48.2,"4053294000021117001"],
["BRM00038","BROCA PARA METAL 3/8 X 5","Otro",129,73.83,"4053294000002571142"],
["BMHSS38","BROCA PARA METAL 3/8 X 5 HSS-G","Otro",73,148.0,"4053294000021117032"],
["BRM00516","BROCA PARA METAL 5/16 X 5","Otro",732,51.27,"4053294000002571161"],
["BMHS516","BROCA PARA METAL 5/16 X 5 HSS-G","Otro",370,96.0,"4053294000021117063"],
["BRES0001","BROCHA ESTANDAR 1","Otro",46,8.56,"4053294000002571182"],
["BRES0112","BROCHA ESTANDAR 1 1/2","Otro",27,12.5,"4053294000019349833"],
["BRES0002","BROCHA ESTANDAR 2","Otro",919,11.46,"4053294000002571201"],
["BRES0212","BROCHA ESTANDAR 2 1/2","Otro",24,15.41,"4053294000005834520"],
["BRES0003","BROCHA ESTANDAR 3","Otro",74,16.92,"4053294000002571220"],
["A061K994","BUJIA CUMMINS A061K994","Otro",4,147.0,"4053294000019610087"],
["16844","BUJIA PARA GENERAC 10000016844","Otro",16,265.0,"4053294000004992029"],
["005076","BUJIA PARA GENERAC NGK 1960A173 TR55","Otro",4,159.0,"4053294000022534079"],
["5210286","BUJIA PARA GENERADOR 14RES RESA","Otro",4,489.62,"4053294000029811385"],
["2514213","BUJIA PARA GENERADOR 20RCA RESA RESC","Otro",20,574.46,"4053294000029811331"],
["71654","BUJIA PARA GENERADOR CUMMINS 13GSBA 0167-165","Otro",4,375.0,"4053294000022226314"],
["GM101973","BUJIA PARA GENERADOR KG40","Otro",32,278.34,"4053294000029811223"],
["GM102073","BUJIA PARA GENERADOR KG60","Otro",32,367.61,"4053294000029811277"],
["6213213S","BUJIA PARA GENERADOR KOHLER 6213213-S","Otro",20,288.12,"4053294000021856474"],
["003826","BUJIA PARA MOTOR GAS AP103","Otro",4,159.0,"4053294000020256105"],
["PT20TT","BUJIA PLATINO DENSO PT20TT","Otro",8,150.0,"4053294000014399159"],
["GM105093","BUJIAS GM105093","Otro",64,425.18,"4053294000013316718"],
["CBBHN","BUS BAR HORIZONTAL NEGRO","Otro",18,4.0,"4053294000003745131"],
["CBBHR","BUS BAR HORIZONTAL ROJO","Otro",18,4.0,"4053294000003745094"],
["CBBVN","BUS BAR VERTICAL NEGRO","Otro",3,117.98,"4053294000023132734"],
["CBBVR","BUS BAR VERTICAL ROJO","Otro",3,117.98,"4053294000023132767"],
["CBBAR20","CABLE 20 CMS PARA BUSBAR","Otro",10,8.0,"4053294000003745316"],
["QDLINKFW10","CABLE ADAPTADOR DE TOMA CENTRAL ENPHASE QD-L","Otro",4,507.38,"4053294000028076356"],
["CALUMOC4","CABLE ALUMINIO MONOPOLAR CAL 4 AWG 600V","Otro",6720,37.47,"4053294000002571245"],
["CC1/0NEG","CABLE CAL 1/0 AWG THHW-LS CU 90 600V COLOR N","Otro",3227,178.4,"4053294000002571264"],
["CC104HURN","CABLE CAL 10 AWG 4 HILOS USO RUDO NEGRO","Otro",15,79.56,"4053294000005680695"],
["CM10NEGR","CABLE CAL 10 AWG MARINO 600V COLOR NEGRO","Otro",45,61.6,"4053294000028211271"],
["CM10ROJO","CABLE CAL 10 AWG MARINO 600V COLOR ROJO","Otro",45,61.6,"4053294000028211301"],
["CM10VERD","CABLE CAL 10 AWG MARINO 600V COLOR VERDE","Otro",65,61.6,"4053294000028211286"],
["CC10BLAN","CABLE CAL 10 AWG THHW-LS CU 90 600V COLOR BL","Otro",616,16.72,"4053294000002571283"],
["CC10NEGR","CABLE CAL 10 AWG THHW-LS CU 90 600V COLOR NE","Otro",2258,16.87,"4053294000002571302"],
["CC10ROJO","CABLE CAL 10 AWG THHW-LS CU 90 600V COLOR RO","Otro",1795,17.03,"4053294000002571321"],
["CC10VERD","CABLE CAL 10 AWG THHW-LS CU 90 600V COLOR VE","Otro",21650,18.02,"4053294000002571340"],
["CC12BLAN","CABLE CAL 12 AWG THHW-LS CU 90 600V COLOR BL","Otro",2336,11.03,"4053294000002571359"],
["CC12NEGR","CABLE CAL 12 AWG THHW-LS CU 90 600V COLOR NE","Otro",3009,10.98,"4053294000002571378"],
["CC12ROJO","CABLE CAL 12 AWG THHW-LS CU 90 600V COLOR RO","Otro",1140,11.37,"4053294000002571397"],
["CC12VERD","CABLE CAL 12 AWG THHW-LS CU 90 600V COLOR VE","Otro",1941,11.21,"4053294000002571416"],
["CC143HURN","CABLE CAL 14 AWG 3 HILOS USO RUDO","Otro",60,20.72,"4053294000005717583"],
["CC14BLAN","CABLE CAL 14 AWG THHW-LS CU 90 600V COLOR BL","Otro",626,7.97,"4053294000002571473"],
["CC14NEGR","CABLE CAL 14 AWG THHW-LS CU 90 600V COLOR NE","Otro",768,7.65,"4053294000002571492"],
["CC14ROJO","CABLE CAL 14 AWG THHW-LS CU 90 600V COLOR RO","Otro",561,7.9,"4053294000002571435"],
["CC14VERD","CABLE CAL 14 AWG THHW-LS CU 90 600V COLOR VE","Otro",871,7.39,"4053294000002571454"],
["CM02NEGR","CABLE CAL 2 AWG MARINO 600V COLOR NEGRO","Otro",6,289.96,"4053294000029089398"],
["CM02ROJO","CABLE CAL 2 AWG MARINO 600V COLOR ROJO","Otro",6,289.96,"4053294000029089413"],
["CC02BLAN","CABLE CAL 2 AWG THHW-LS CU 90 600V COLOR BLA","Otro",1485,104.19,"4053294000002571511"],
["CC02NEGR","CABLE CAL 2 AWG THHW-LS CU 90 600V COLOR NEG","Otro",2275,100.98,"4053294000002571530"],
["CC02ROJO","CABLE CAL 2 AWG THHW-LS CU 90 600V COLOR ROJ","Otro",1850,101.61,"4053294000002571549"],
["CC02VERD","CABLE CAL 2 AWG THHW-LS CU 90 600V COLOR VER","Otro",526,122.17,"4053294000005751799"],
["CC02DESN","CABLE CAL 2 AWG THHW-LS CU 90 600V DESNUDO","Otro",27,87.55,"4053294000022811194"],
["CPORT2/06V","CABLE CAL 2/0 AWG PORTAELECTRODOS 600 VOLTS","Otro",300,403.49,"4053294000021347124"],
["CC2/0NEG","CABLE CAL 2/0 AWG THHW-LS CU 90 600V COLOR N","Otro",1931,221.32,"4053294000003981770"],
["CC250NEG","CABLE CAL 250 AWG THHW-LS CU 90 600V COLOR N","Otro",160,495.56,"4053294000017552001"],
["CC3/0NEG","CABLE CAL 3/0 AWG THHW-LS CU 90 600V COLOR N","Otro",1461,268.91,"4053294000002571568"],
["CC300NEG","CABLE CAL 300 AWG THHW-LS CU 90 600V COLOR N","Otro",405,505.9,"4053294000006984001"],
["CC350NEG","CABLE CAL 350 AWG THHW-LS CU 90 600V COLOR N","Otro",132,602.78,"4053294000015769301"],
["CPORT46V","CABLE CAL 4 AWG PORTAELECTRODOS 600 VOLTS","Otro",1953,97.69,"4053294000021830331"],
["CC04BLAN","CABLE CAL 4 AWG THHW-LS CU 90 600V COLOR BLA","Otro",959,68.08,"4053294000003856867"],
["CC04NEGR","CABLE CAL 4 AWG THHW-LS CU 90 600V COLOR NEG","Otro",2312,64.79,"4053294000002571587"],
["CC04ROJO","CABLE CAL 4 AWG THHW-LS CU 90 600V COLOR ROJ","Otro",1976,64.69,"4053294000002571606"],
["CC04VERD","CABLE CAL 4 AWG THHW-LS CU 90 600V COLOR VER","Otro",645,73.78,"4053294000002571625"],
["CC04DESN","CABLE CAL 4 AWG THHW-LS CU 90 600V DESNUDO","Otro",30,90.0,"4053294000022811161"],
["CPORT4/0","CABLE CAL 4/0 AWG PORTAELECTRODOS 1000 VOLTS","Otro",466,824.56,"4053294000002571663"],
["CPORT4/06V","CABLE CAL 4/0 AWG PORTAELECTRODOS 600 VOLTS","Otro",2717,419.32,"4053294000004020595"],
["CC4/0NEG","CABLE CAL 4/0 AWG THHW-LS CU 90 600V COLOR N","Otro",4843,376.6,"4053294000002571644"],
["CC500NEG","CABLE CAL 500 AWG THHW-LS CU 90 600V COLOR N","Otro",1555,976.37,"4053294000024975145"],
["CC06BLAN","CABLE CAL 6 AWG THHW-LS CU 90 600V COLOR BLA","Otro",1389,43.18,"4053294000002571701"],
["CC06NEGR","CABLE CAL 6 AWG THHW-LS CU 90 600V COLOR NEG","Otro",2883,42.72,"4053294000002571720"],
["CC06ROJO","CABLE CAL 6 AWG THHW-LS CU 90 600V COLOR ROJ","Otro",2283,40.17,"4053294000002571758"],
["CC06VERD","CABLE CAL 6 AWG THHW-LS CU 90 600V COLOR VER","Otro",3466,41.75,"4053294000002571739"],
["CM08NEGR","CABLE CAL 8 AWG MARINO 600V COLOR NEGRO","Otro",63,84.04,"4053294000028211316"],
["CM08ROJO","CABLE CAL 8 AWG MARINO 600V COLOR ROJO","Otro",50,84.04,"4053294000028211331"],
["CC08BLAN","CABLE CAL 8 AWG THHW-LS CU 90 600V COLOR BLA","Otro",673,25.99,"4053294000002571777"],
["CC08NEGR","CABLE CAL 8 AWG THHW-LS CU 90 600V COLOR NEG","Otro",1164,24.43,"4053294000002571796"],
["CC08ROJO","CABLE CAL 8 AWG THHW-LS CU 90 600V COLOR ROJ","Otro",1041,25.1,"4053294000002571815"],
["CC08VERD","CABLE CAL 8 AWG THHW-LS CU 90 600V COLOR VER","Otro",3227,28.07,"4053294000002571834"],
["CC08DESN","CABLE CAL 8 AWG THHW-LS CU 90 600V DESNUDO","Otro",339,22.76,"4053294000004312141"],
["CBBAR150","CABLE DE COMUNICACIÓN 150 CMS","Otro",5,93.21,"4053294000020081199"],
["CBBAR30","CABLE DE COMUNICACIÓN 30 CMS","Otro",58,93.21,"4053294000020081146"],
["CONSOLA","CABLE DE COMUNICACION RS232 PARA 48100R - US","Otro",1,295.21,"4053294000004981100"],
["CEP1MTS","CABLE ENPHASE CONECTOR IQ PORTRAIT 1 MTS","Otro",35,190.78,"4053294000003582473"],
["IQ8P3P","CABLE ENPHASE CONECTOR IQ8P-3P PORTRAIT 2.4 ","Otro",41,541.09,"4053294000024355635"],
["USB4935","CABLE EXTENSION USB 2.0 CONECTORES 3.6 MTS","Otro",11,137.07,"4053294000007037504"],
["CBELDEN1","CABLE MULTICONDUCTOR 65% MALLA 2 VIAS 18 AWG","Otro",1592,41.29,"4053294000002571855"],
["CBELDEN2","CABLE MULTICONDUCTOR 65% MALLA 4 VIAS 18 AWG","Otro",2754,45.21,"4053294000005682221"],
["XTC307","CABLE PARA IMPRESORA USB 2.0 A MACHO - USB 2","Otro",20,56.08,"4053294000016707588"],
["CABINTC6","CABLE PARA INTERNET CAT6","Otro",5419,16.42,"4053294000002571876"],
["CABINTC6B","CABLE PARA INTERNET CAT6 BLINDADO","Otro",349,14.15,"4053294000013651451"],
["705042","CABLE PARA INTERNET CAT6 SFTP","Otro",1131,14.89,"4053294000026885884"],
["CCAT609","CABLE PARA INTERNET UTP CAT6 PREPONCHADO 0.9","Otro",95,47.59,"4053294000005004391"],
["CCAT621","CABLE PARA INTERNET UTP CAT6 PREPONCHADO 2.1","Otro",207,39.69,"4053294000002571914"],
["CCAT651","CABLE PARA INTERNET UTP CAT6 PREPONCHADO 5.1","Otro",5,85.35,"4053294000005004416"],
["CP6072","CABLE PORTRAIT ENPHASE Q 60-72 CELDAS","Otro",0,0,"4053294000002571933"],
["C10RHW2N","CABLE SOLAR CAL 10 AWG RHW-2 NEGRO","Otro",50508,20.7,"4053294000002571954"],
["C10RHW2R","CABLE SOLAR CAL 10 AWG RHW-2 ROJO","Otro",51090,21.59,"4053294000002571973"],
["C8RHW2N","CABLE SOLAR CAL 8 AWG RHW-2 NEGRO","Otro",3077,23.26,"4053294000004722835"],
["C8RHW2R","CABLE SOLAR CAL 8 AWG RHW-2 ROJO","Otro",3077,23.26,"4053294000004722806"],
["CTB30","CABLE TERMINAL PARA BATERIA 30 CMS","Otro",24,27.96,"4053294000020081240"],
["CB102750605025","CAJA BUSBAR 10S 2P 750A EN GABINETE 60X50X25","Otro",1,13900.0,"4053294000009052457"],
["CB102825705025","CAJA BUSBAR 10S 2P 825A EN GABINETE 70X50X25","Otro",1,13900.0,"4053294000019191591"],
["CB102825806030","CAJA BUSBAR 10S 2P 825A EN GABINETE 80X60X30","Otro",2,14700.0,"4053294000021728343"],
["CB132750806025","CAJA BUSBAR 13S 2P 750A EN GABINETE 80X60X25","Otro",2,19000.0,"4053294000006178103"],
["CB202825705025","CAJA BUSBAR 20S 2P 825A EN GABINETE 70X50X25","Otro",1,15900.0,"4053294000026833911"],
["CB21705025","CAJA BUSBAR 2P 1000A EN GABINETE 70X50X25 CM","Otro",1,14700.0,"4053294000019163650"],
["CB621000504025","CAJA BUSBAR 6S 2P 1000A EN GABINETE 50X40X25","Otro",3,9900.0,"4053294000027895689"],
["BX19R","CAJA BX19R 12 PARA TABLERO NEMA 3R","Otro",1,6210.0,"4053294000004665803"],
["BX21","CAJA BX21 24 PARA TABLERO","Otro",1,1600.0,"4053294000004665858"],
["BX330A","CAJA BX330A 30 PARA TABLERO","Otro",1,1957.21,"4053294000004665964"],
["BX338","CAJA BX338 42 PARA TABLERO","Otro",1,1957.21,"4053294000004665913"],
["ACM233AR","CAJA COMBINADORA PRO AC MPACK 233A RENON","Otro",2,215990.11,"4053294000022947615"],
["865102501","CAJA DE CONDUCTOS CONEXT XW+","Otro",4,1513.0,"4053294000002572011"],
["CMWNODE","CAJA DEL MEDIDOR WATTNODE","Otro",0,0,"4053294000002572049"],
["MH44M","CAJA MH44M 20 PARA TABLERO","Otro",1,1199.02,"4053294000003582530"],
["MH50M","CAJA MH50M 30 PARA TABLERO","Otro",1,1524.26,"4053294000003582549"],
["MH62","CAJA MH62 42 PARA TABLERO","Otro",2,1837.31,"4053294000003582568"],
["CJR002X4","CAJA REGISTRO 2X4","Otro",228,29.68,"4053294000002572068"],
["CS2519121561","CAJA SECCIONADORA 25X19 1S 2P 15A CON DISYUN","Otro",1,4200.0,"4053294000012577595"],
["CS2519122061","CAJA SECCIONADORA 25X19 1S 2P 20A CON DISYUN","Otro",4,4475.0,"4053294000013296423"],
["CS241061","CAJA SECCIONADORA 2S 4P 10A 600VDC 1MPPT SIN","Otro",2,16830.0,"4053294000002572089"],
["CS3020121061","CAJA SECCIONADORA 30X20 1S 2P 10A CON DISYUN","Otro",1,5500.0,"4053294000027719016"],
["CS3020242061","CAJA SECCIONADORA 30X20 2S 4P 20A CON DISYUN","Otro",4,5775.0,"4053294000015262480"],
["CS3025121061","CAJA SECCIONADORA 30X25 1S 2P 10A CON DISYUN","Otro",1,5200.0,"4053294000020508258"],
["CS3025121561","CAJA SECCIONADORA 30X25 1S 2P 15A CON DISYUN","Otro",3,5133.33,"4053294000005366532"],
["CS3025122051","CAJA SECCIONADORA 30X25 1S 2P 20A CON DISYUN","Otro",1,4600.0,"4053294000025384280"],
["CS30251220551","CAJA SECCIONADORA 30X25 1S 2P 20A CON DISYUN","Otro",1,4900.0,"4053294000026690479"],
["CS3025122061","CAJA SECCIONADORA 30X25 1S 2P 20A CON DISYUN","Otro",9,4944.44,"4053294000004830481"],
["CS3025122561","CAJA SECCIONADORA 30X25 1S 2P 25A CON DISYUN","Otro",1,5500.0,"4053294000023043344"],
["CS3025241051","CAJA SECCIONADORA 30X25 2S 4P 10A CON DISYUN","Otro",0,0,"4053294000005366612"],
["CS3025241062","CAJA SECCIONADORA 30X25 2S 4P 10A CON DISYUN","Otro",0,0,"4053294000004881224"],
["CS3025241561","CAJA SECCIONADORA 30X25 2S 4P 15A CON DISYUN","Otro",4,5900.0,"4053294000003783124"],
["CS3025241562","CAJA SECCIONADORA 30X25 2S 4P 15A CON DISYUN","Otro",1,6900.0,"4053294000003582606"],
["CS3025242061","CAJA SECCIONADORA 30X25 2S 4P 20A CON DISYUN","Otro",27,5851.85,"4053294000014695143"],
["CS3025242062","CAJA SECCIONADORA 30X25 2S 4P 20A CON DISYUN","Otro",2,7700.0,"4053294000013201652"],
["CS3025242561","CAJA SECCIONADORA 30X25 2S 4P 25A CON DISYUN","Otro",2,7000.0,"4053294000016691344"],
["CS3025332061","CAJA SECCIONADORA 30X25 3S 3P 20A CON DISYUN","Otro",0,0,"4053294000003695039"],
["CS3025361061","CAJA SECCIONADORA 30X25 3S 6P 10A CON DISYUN","Otro",1,7200.0,"4053294000020508289"],
["CS3025361561","CAJA SECCIONADORA 30X25 3S 6P 15A CON DISYUN","Otro",1,6800.0,"4053294000003582644"],
["CS3025481561","CAJA SECCIONADORA 30X25 4S 8P 15A CON DISYUN","Otro",1,9600.0,"4053294000003582663"],
["CS3025481562","CAJA SECCIONADORA 30X25 4S 8P 15A SIN DISYUN","Otro",1,6800.0,"4053294000003582682"],
["CS3040242062","CAJA SECCIONADORA 30X40 2S 4P 20A CON DISYUN","Otro",4,8400.0,"4053294000007353103"],
["CS3040361062","CAJA SECCIONADORA 30X40 3S 6P 10A CON DISYUN","Otro",1,9700.0,"4053294000014616394"],
["CS3040481062","CAJA SECCIONADORA 30X40 4S 8P 10A CON DISYUN","Otro",8,10700.0,"4053294000014616369"],
["CS361561","CAJA SECCIONADORA 3S 6P 15A 600VDC 1MPPT CON","Otro",1,6120.0,"4053294000002572127"],
["CS4030121561","CAJA SECCIONADORA 40X30 1S 2P 15A CON DISYUN","Otro",1,5000.0,"4053294000003582720"],
["CS4030122062","CAJA SECCIONADORA 40X30 1S 2P 20A CON DISYUN","Otro",1,5900.0,"4053294000006878713"],
["CS403024152051","CAJA SECCIONADORA 40X30 2S 4P 15/20A CON DIS","Otro",1,7700.0,"4053294000025384489"],
["CS4030241561","CAJA SECCIONADORA 40X30 2S 4P 15A CON DISYUN","Otro",4,6575.0,"4053294000003783105"],
["CS4030241562","CAJA SECCIONADORA 40X30 2S 4P 15A CON DISYUN","Otro",3,7866.67,"4053294000003856952"],
["CS403024252","CAJA SECCIONADORA 40X30 2S 4P 20A CON DISYUN","Otro",1,8000.0,"4053294000028426615"],
["CS4030242552","CAJA SECCIONADORA 40X30 2S 4P 20A CON DISYUN","Otro",4,7300.0,"4053294000021820090"],
["CS4030242062","CAJA SECCIONADORA 40X30 2S 4P 20A CON DISYUN","Otro",35,8202.86,"4053294000005338942"],
["CS4030242562","CAJA SECCIONADORA 40X30 2S 4P 25A CON DISYUN","Otro",2,9200.0,"4053294000017055026"],
["CS361061","CAJA SECCIONADORA 40X30 3S 6P 10A CON DISYUN","Otro",0,0,"4053294000003582739"],
["CS40303615551","CAJA SECCIONADORA 40X30 3S 6P 15A CON DISYUN","Otro",1,7700.0,"4053294000021193092"],
["CS4030361561","CAJA SECCIONADORA 40X30 3S 6P 15A CON DISYUN","Otro",5,7780.0,"4053294000003874306"],
["CS4030361562","CAJA SECCIONADORA 40X30 3S 6P 15A CON DISYUN","Otro",6,7483.5,"4053294000003582796"],
["CS4030361563","CAJA SECCIONADORA 40X30 3S 6P 15A CON DISYUN","Otro",2,8200.0,"4053294000003856933"],
["CS4030362053","CAJA SECCIONADORA 40X30 3S 6P 20A CON DISYUN","Otro",5,9980.0,"4053294000015221036"],
["CS4030362061","CAJA SECCIONADORA 40X30 3S 6P 20A CON DISYUN","Otro",9,7588.89,"4053294000023043461"],
["CS4030362062","CAJA SECCIONADORA 40X30 3S 6P 20A CON DISYUN","Otro",5,9180.0,"4053294000012577477"],
["CS4030362063","CAJA SECCIONADORA 40X30 3S 6P 20A CON DISYUN","Otro",11,11045.45,"4053294000006293001"],
["CS4030362081","CAJA SECCIONADORA 40X30 3S 6P 20A CON DISYUN","Otro",5,7900.0,"4053294000016488776"],
["CS4030362561","CAJA SECCIONADORA 40X30 3S 6P 25A CON DISYUN","Otro",1,9600.0,"4053294000016691315"],
["CS4030362562","CAJA SECCIONADORA 40X30 3S 6P 25A CON DISYUN","Otro",1,10900.0,"4053294000024212552"],
["CS4030362563","CAJA SECCIONADORA 40X30 3S 6P 25A CON DISYUN","Otro",1,12500.0,"4053294000022251144"],
["CS4030481061","CAJA SECCIONADORA 40X30 4S 8P 10A CON DISYUN","Otro",1,9600.0,"4053294000016123060"],
["CS4030481062","CAJA SECCIONADORA 40X30 4S 8P 10A CON DISYUN","Otro",1,9900.0,"4053294000003582815"],
["CS40304815551","CAJA SECCIONADORA 40X30 4S 8P 15A CON DISYUN","Otro",6,8700.0,"4053294000016631294"],
["CS4030481561","CAJA SECCIONADORA 40X30 4S 8P 15A CON DISYUN","Otro",7,5714.86,"4053294000003582853"],
["CS4030481562","CAJA SECCIONADORA 40X30 4S 8P 15A CON DISYUN","Otro",5,6120.8,"4053294000003582872"],
["CS4030482061","CAJA SECCIONADORA 40X30 4S 8P 20A CON DISYUN","Otro",5,8000.0,"4053294000012350245"],
["CS4030482062","CAJA SECCIONADORA 40X30 4S 8P 20A CON DISYUN","Otro",41,10412.2,"4053294000019030189"],
["CS4030482562","CAJA SECCIONADORA 40X30 4S 8P 25A CON DISYUN","Otro",1,11900.0,"4053294000023566414"],
["CS4030510552","CAJA SECCIONADORA 40X30 5S 10P 10A CON DISYU","Otro",1,12500.0,"4053294000003582891"],
["CS5101061","CAJA SECCIONADORA 40X30 5S 10P 10A CON DISYU","Otro",2,10900.0,"4053294000003582910"],
["CS40305101561","CAJA SECCIONADORA 40X30 5S 10P 15A CON DISYU","Otro",3,10233.33,"4053294000012577668"],
["CS40305102052","CAJA SECCIONADORA 40X30 5S 10P 20A CON DISYU","Otro",1,13200.0,"4053294000003744609"],
["CS40305121561","CAJA SECCIONADORA 40X30 5S 12P 15A CON DISYU","Otro",4,10900.0,"4053294000016410996"],
["CS403061215551","CAJA SECCIONADORA 40X30 6S 12P 15A CON DISYU","Otro",2,11900.0,"4053294000016631565"],
["CS481561","CAJA SECCIONADORA 4S 8P 15A 600VDC 1MPPT CON","Otro",3,5362.81,"4053294000002572165"],
["CS5040242061","CAJA SECCIONADORA 50X40 2S 4P 20A CON DISYUN","Otro",4,6300.0,"4053294000029137197"],
["CS5040361563","CAJA SECCIONADORA 50X40 3S 6P 15A CON DISYUN","Otro",1,11500.0,"4053294000007157571"],
["CS5040362062","CAJA SECCIONADORA 50X40 3S 6P 20A CON DISYUN","Otro",1,10800.0,"4053294000014188003"],
["CS5040481562","CAJA SECCIONADORA 50X40 4S 8P 15A CON DISYUN","Otro",1,10900.0,"4053294000007858123"],
["CS5040482062","CAJA SECCIONADORA 50X40 4S 8P 20A CON DISYUN","Otro",3,10333.33,"4053294000007037055"],
["CS5040482064","CAJA SECCIONADORA 50X40 4S 8P 20A CON DISYUN","Otro",14,13600.0,"4053294000026833880"],
["CS50405101062","CAJA SECCIONADORA 50X40 5S 10P 10A CON DISYU","Otro",1,13200.0,"4053294000014695441"],
["CS504051015552","CAJA SECCIONADORA 50X40 5S 10P 15A CON DISYU","Otro",1,12400.0,"4053294000016460125"],
["CS50405102062","CAJA SECCIONADORA 50X40 5S 10P 20A CON DISYU","Otro",1,12800.0,"4053294000027261555"],
["CS50406121062","CAJA SECCIONADORA 50X40 6S 12P 10A CON DISYU","Otro",5,13600.0,"4053294000014695414"],
["CS504061215552","CAJA SECCIONADORA 50X40 6S 12P 15A CON DISYU","Otro",3,13000.0,"4053294000016460096"],
["CS50406121562","CAJA SECCIONADORA 50X40 6S 12P 15A CON DISYU","Otro",5,13600.0,"4053294000007858102"],
["CS50406121563","CAJA SECCIONADORA 50X40 6S 12P 15A CON DISYU","Otro",1,13000.0,"4053294000006178082"],
["CS50406122062","CAJA SECCIONADORA 50X40 6S 12P 20A CON DISYU","Otro",3,13800.0,"4053294000003582948"],
["CS50406122063","CAJA SECCIONADORA 50X40 6S 12P 20A CON DISYU","Otro",2,13600.0,"4053294000007037034"],
["CS50407141063","CAJA SECCIONADORA 50X40 7S 14P 10A CON DISYU","Otro",4,15700.0,"4053294000017754256"],
["CS504071415552","CAJA SECCIONADORA 50X40 7S 14P 15A CON DISYU","Otro",1,14700.0,"4053294000016631265"],
["CS5101551","CAJA SECCIONADORA 5S 10P 15A 550VDC 1MPPT CO","Otro",1,8143.68,"4053294000002572184"],
["CS6121061","CAJA SECCIONADORA 6S 12P 10A 600VDC 1MPPT CO","Otro",1,9180.0,"4053294000002572203"],
["CS6121561","CAJA SECCIONADORA 6S 12P 15A 600VDC 1MPPT CO","Otro",1,10757.77,"4053294000002572241"],
["CS7141061","CAJA SECCIONADORA 7S 14P 10A 600VDC 1MPPT CO","Otro",1,11220.0,"4053294000002572260"],
["COES0016","CALZA ORILLA 1/16 PARA ESTRUCTURA","Otro",638,7.9,"4053294000003765916"],
["COES0014","CALZA ORILLA 1/4 PARA ESTRUCTURA","Otro",1060,-0.2,"4053294000002572300"],
["COES0018","CALZA ORILLA 1/8 PARA ESTRUCTURA","Otro",1544,7.9,"4053294000002572319"],
["COES1830","CALZA ORILLA 1/8 PARA ESTRUCTURA DE 30MM","Otro",187,7.9,"4053294000015409153"],
["COES0036","CALZA ORILLA 3/16 PARA ESTRUCTURA","Otro",14,23.5,"4053294000003765955"],
["CPI994C20","CAMPANA PIRAMIDAL INOX 90 X 90 X 40 CAL 20","Otro",2,14800.0,"4053294000019154845"],
["ELTC151022","CANAL GALVANIZADO 15/8X10 CAL 22","Otro",531,120.76,"4053294000008195059"],
["CBCRUTP","CAPACITOR PARA BOMBA DE CALOR ULTRATEMP","Otro",2,1403.64,"4053294000002572338"],
["CAC1210","CAPUCHON AMARILLO CAL 12 -10 AWG","Otro",95,10.0,"4053294000029281081"],
["CRAC228","CAPUCHON ROJO AMARILLO CAL 22 A 8 AWG","Otro",61,10.0,"4053294000029281031"],
["CRC810","CAPUCHON ROJO CAL 8 -10 AWG","Otro",5,10.0,"4053294000029281056"],
["CKR20RES","CARBURADOR PARA GENERADOR KOHLER 20RES","Otro",1,8131.27,"4053294000002572357"],
["S248002","CARGADOR COOPER SB CPB1 22kW/SOCKET/T2/B","Otro",1,12620.8,"4053294000002572376"],
["SPBCC300","CARGADOR DE BATERIA C300 SIMPLIPHI","Otro",2,3539.7,"4053294000004822118"],
["GM96383","CARGADOR DE BATERIA KOHLER GM96383","Otro",1,3891.21,"4053294000005663249"],
["VFXR3524A01","CARGADOR INTERACTIVO OUTBACK VFXR3524A-01","Otro",2,43040.0,"4053294000002572395"],
["COM136","CARGADOR UNIVERSAL PARA LAPTOP COM-136","Otro",55,567.48,"4053294000013201104"],
["WPPLP10","CARGADOR WALLBOX PULSAR PLUS PLP1 22KW/5M/T2","Otro",1,11723.2,"4053294000002572414"],
["25CIAC22","CARTUCHO INDUSTRIAL 22 AMARILLO","Otro",3570,2.76,"4053294000008195204"],
["44278990","CARTUCHO SEPAARADOR DE AGUA KIRLOSKAR PARA G","Otro",1,787.67,"4053294000029811133"],
["ADEBF40B","CEMENTO ADEBLOCK PLUS FINO BLANCO 40KG","Otro",10,417.45,"4053294000017230554"],
["ADEBR40B","CEMENTO ADEBLOCK PLUS REGULAR BLANCO 40KG","Otro",10,411.4,"4053294000017230595"],
["CMAB40","CEMENTO APLANADO BLANCO 40KG","Otro",5,460.46,"4053294000025585850"],
["BASEC20B","CEMENTO BASECOAT BLANCO 20KG","Otro",210,322.58,"4053294000002572435"],
["CEMG25KG","CEMENTO GRIS 25KG","Otro",178,168.1,"4053294000027675604"],
["CEMG50KG","CEMENTO GRIS 50KG","Otro",695,263.72,"4053294000002572473"],
["QO112L125PG","CENTRO DE CARGA 12C 1F 125A QO112L125PG","Otro",8,1322.74,"4053294000002572492"],
["QO312L125G","CENTRO DE CARGA 12C 3F 125A QO312L125G","Otro",5,2773.86,"4053294000002572511"],
["QO320L125GRB","CENTRO DE CARGA 20C 3F 125A QO320L125GRB","Otro",1,5509.53,"4053294000003744276"],
["QO124L125PG","CENTRO DE CARGA 24C 1F 125A QO124L125PG","Otro",4,2689.86,"4053294000002572530"],
["QO324L125G","CENTRO DE CARGA 24C 3F 125A QO324L125G","Otro",1,3846.74,"4053294000003582967"],
["QO24L70RB","CENTRO DE CARGA 2C 1F 70A NEMA 3R QO24L70RB","Otro",1,1019.54,"4053294000022534294"],
["QO130L200PG","CENTRO DE CARGA 30C 1F 200A QO130L200PG","Otro",4,3348.0,"4053294000015185033"],
["QO130L200PGRB","CENTRO DE CARGA 30C 1F 200A QO130L200PGRB","Otro",2,5725.4,"4053294000003744313"],
["QO403L60NRB","CENTRO DE CARGA 3C 3F 60A NEMA 3R QO403L60NR","Otro",1,1753.5,"4053294000022790025"],
["QO816L100RB","CENTRO DE CARGA 8C 1F 100A NEMA 3R QO816L100","Otro",2,1737.24,"4053294000016402825"],
["QO816L100F","CENTRO DE CARGA 8C 1F 100A QO816L100F","Otro",2,1246.6,"4053294000003744237"],
["GSEC175PV","CENTRO DE CARGA RADIAN GSLC-175-PV-120/240","Otro",2,21240.65,"4053294000002572549"],
["FCEPIXT","CEPILLO PARA SISTEMAS ACRILICOS FESTER","Otro",13,85.98,"4053294000020685513"],
["MTR0909","CHAROLA ALUMINIO DEX 9E NEMA 8A MTR-0909E","Otro",2,1794.33,"4053294000030100534"],
["USGCH12","CHAROLA PASTERO ACERO INOXIDABLE 12 PULG","Otro",3,344.5,"4053294000008195349"],
["CAA0018M","CINTA AISLANTE AMARILLO 18M","Otro",199,14.79,"4053294000002572570"],
["CAZ0018M","CINTA AISLANTE AZUL 18M","Otro",399,14.75,"4053294000002572589"],
["CAB0018M","CINTA AISLANTE BLANCA 18M","Otro",545,14.3,"4053294000002572608"],
["CAN0018M","CINTA AISLANTE NEGRA 18M","Otro",425,21.7,"4053294000002572627"],
["CAR0018M","CINTA AISLANTE ROJA 18M","Otro",604,14.33,"4053294000002572646"],
["CAV0018M","CINTA AISLANTE VERDE 18M","Otro",440,14.35,"4053294000002572665"],
["CGRIS002","CINTA GRIS 2 PARA DUCTO ALTA TEMPERATURA","Otro",59,119.19,"4053294000002572684"],
["CMTA0001","CINTA MASKING TAPE 1 AZUL","Otro",219,66.06,"4053294000002572703"],
["CMTA0002","CINTA MASKING TAPE 2 AZUL","Otro",372,126.38,"4053294000002572722"],
["CSUPER33","CINTA SUPER 33","Otro",23,27.0,"4053294000002572741"],
["CINTFL01","CINTA TEFLON 1","Otro",28,52.74,"4053294000002572760"],
["CINTFL12","CINTA TEFLON 1/2","Otro",67,17.36,"4053294000002572779"],
["CINTFL34","CINTA TEFLON 3/4","Otro",47,19.66,"4053294000002572798"],
["003227","CINTA TERMICA PARA ESCAPE 5CMX","Otro",1,1300.0,"4053294000020256264"],
["CM20ULIN","CINTILLO METAL 20 MARCA ULINE","Otro",3459,23.76,"4053294000002572819"],
["CINPN200","CINTILLO PLASTICO NEGRO 200MM","Otro",67813,0.53,"4053294000002572840"],
["CINPN350","CINTILLO PLASTICO NEGRO 350MM","Otro",86846,1.24,"4053294000002572859"],
["CLAVIJA","CLAVIJA DE USO RUDO","Otro",22,50.66,"4053294000002572880"],
["25CRPDR27","CLAVO CON RONDANA 1 PULG","Otro",3120,2.18,"4053294000008195233"],
["CC00002","CLAVO CONCRETO 2","Otro",7,77.59,"4053294000022790235"],
["CM00212","CLAVO MADERA 2 1/2","Otro",7,43.1,"4053294000022790127"],
["CM00004","CLAVO MADERA 4","Otro",7,43.1,"4053294000022790178"],
["C90HD034","CODO 90 HEMBRA DURMAN 3/4","Otro",9,108.36,"4053294000002572901"],
["C90RD001","CODO 90 RECTO DURMAN 1","Otro",1,116.33,"4053294000005751744"],
["C90RD034","CODO 90 RECTO DURMAN 3/4","Otro",18,116.33,"4053294000002572920"],
["CC450001","CODO COBRE 45 1","Otro",52,43.81,"4053294000002572939"],
["CC450114","CODO COBRE 45 DE 1 1/4","Otro",12,89.0,"4053294000002572958"],
["CC450012","CODO COBRE 45 DE 1/2","Otro",109,14.56,"4053294000002572977"],
["CC450034","CODO COBRE 45 DE 3/4","Otro",185,13.34,"4053294000002572996"],
["CC900034","CODO COBRE 90 3/4","Otro",242,16.04,"4053294000002573015"],
["CC900001","CODO COBRE 90 DE 1","Otro",68,38.98,"4053294000002573034"],
["CC900114","CODO COBRE 90 DE 1 1/4","Otro",16,109.67,"4053294000002573053"],
["CC900012","CODO COBRE 90 DE 1/2","Otro",81,7.84,"4053294000002573072"],
["CODD4X4","CODO PARA DUCTO CUADRADO 4X4","Otro",2,797.25,"4053294000002573091"],
["CODDC6X6","CODO PARA DUCTO CUADRADO 6X6","Otro",30,456.87,"4053294000002573110"],
["CODDC8X8","CODO PARA DUCTO CUADRADO 8X8","Otro",1,2012.1,"4053294000029697407"],
["CPH45002","CODO PVC HIDRAULICO 45 CED40 2","Otro",139,24.9,"4053294000002573129"],
["CPH45034","CODO PVC HIDRAULICO 45 CED40 3/4","Otro",88,6.76,"4053294000025444816"],
["CPH45004","CODO PVC HIDRAULICO 45 CED40 4","Otro",1,40.0,"4053294000021429692"],
["CPH90002","CODO PVC HIDRAULICO 90 CED40 2","Otro",143,24.47,"4053294000002573148"],
["CPH90003","CODO PVC HIDRAULICO 90 CED40 3","Otro",8,20.0,"4053294000021429626"],
["CPH90034","CODO PVC HIDRAULICO 90 CED40 3/4","Otro",204,5.66,"4053294000025444878"],
["COLUMNA","COLUMNA PARA ESTRUCTURA","Otro",423,95.44,"4053294000003967519"],
["CFFWPV12","COMBINADOR FOTOVOLTAICO FWPV-12","Panel",1,4552.77,"4053294000002573167"],
["CFFWPV8","COMBINADOR FOTOVOLTAICO FWPV-8","Panel",2,2720.51,"4053294000002573186"],
["947243","COMPRESOR BOMBA DE CALOR ULTRATEMP 70KBTU 1F","Otro",1,44136.0,"4053294000014126082"],
["473734Z","COMPRESOR SCROLL COPELAND ULTRA TEMP","Otro",1,38520.0,"4053294000005035432"],
["H2OHM","COMPUESTO INTENSIFICADOR DE TIERRAS FISICAS ","Otro",7,345.96,"4053294000022811128"],
["REDIMIX","COMPUESTO MULTIUSOS REDIMIX 21.3 KG","Otro",12,298.99,"4053294000006129234"],
["USG17L","COMPUESTO PASTA PARA TABLAROCA 17L","Otro",1,800.0,"4053294000029258025"],
["CCCE0001","CONDULET C CON EMPAQUE 1","Otro",10,53.65,"4053294000002573205"],
["CCCE0112","CONDULET C CON EMPAQUE 1 1/2","Otro",11,180.85,"4053294000002573224"],
["CCCE0114","CONDULET C CON EMPAQUE 1 1/4","Otro",2,102.29,"4053294000002573243"],
["CCCE0012","CONDULET C CON EMPAQUE 1/2","Otro",2,2.0,"4053294000002573262"],
["CCCE0002","CONDULET C CON EMPAQUE 2","Otro",9,304.45,"4053294000002573281"],
["CCCE0034","CONDULET C CON EMPAQUE 3/4","Otro",9,33.26,"4053294000002573300"],
["CTELB001","CONDULET LB CON EMPAQUE 1","Otro",56,56.87,"4053294000002573433"],
["CTELB112","CONDULET LB CON EMPAQUE 1 1/2","Otro",70,115.11,"4053294000002573452"],
["CTELB114","CONDULET LB CON EMPAQUE 1 1/4","Otro",50,116.9,"4053294000002573471"],
["CTELB012","CONDULET LB CON EMPAQUE 1/2","Otro",10,41.51,"4053294000002573490"],
["CTELB002","CONDULET LB CON EMPAQUE 2","Otro",77,281.75,"4053294000002573509"],
["CTELB212","CONDULET LB CON EMPAQUE 2 1/2","Otro",21,454.76,"4053294000002573528"],
["CCELB034","CONDULET LB CON EMPAQUE 3/4","Otro",36,66.18,"4053294000002573547"],
["CTELL001","CONDULET LL CON EMPAQUE 1","Otro",53,77.69,"4053294000002573699"],
["CTELL112","CONDULET LL CON EMPAQUE 1 1/2","Otro",80,149.23,"4053294000002573718"],
["CTELL114","CONDULET LL CON EMPAQUE 1 1/4","Otro",57,88.3,"4053294000002573737"],
["CTELL012","CONDULET LL CON EMPAQUE 1/2","Otro",8,41.51,"4053294000002573756"],
["CTELL002","CONDULET LL CON EMPAQUE 2","Otro",78,256.52,"4053294000002573775"],
["CTELL212","CONDULET LL CON EMPAQUE 2 1/2","Otro",1,490.69,"4053294000002573794"],
["CTELL034","CONDULET LL CON EMPAQUE 3/4","Otro",15,53.23,"4053294000002573813"],
["CTELR001","CONDULET LR CON EMPAQUE 1","Otro",52,106.0,"4053294000002573946"],
["CTELR112","CONDULET LR CON EMPAQUE 1 1/2","Otro",94,219.26,"4053294000002573965"],
["CTELR114","CONDULET LR CON EMPAQUE 1 1/4","Otro",54,109.21,"4053294000002573984"],
["CTELR012","CONDULET LR CON EMPAQUE 1/2","Otro",13,41.66,"4053294000002574003"],
["CTELR002","CONDULET LR CON EMPAQUE 2","Otro",78,253.87,"4053294000002574022"],
["CTELR212","CONDULET LR CON EMPAQUE 2 1/2","Otro",1,4.0,"4053294000003774952"],
["CTELR034","CONDULET LR CON EMPAQUE 3/4","Otro",20,32.81,"4053294000002574041"],
["CTCE0001","CONDULET T CON EMPAQUE 1","Otro",8,57.76,"4053294000002574193"],
["CTCE0112","CONDULET T CON EMPAQUE 1 1/2","Otro",7,256.23,"4053294000002574212"],
["CTCE0114","CONDULET T CON EMPAQUE 1 1/4","Otro",6,101.69,"4053294000002574231"],
["CTCE0002","CONDULET T CON EMPAQUE 2","Otro",10,230.19,"4053294000002574269"],
["CTCE0034","CONDULET T CON EMPAQUE 3/4","Otro",9,66.18,"4053294000002574288"],
["ACC122A","CONECTOR CHAROLA A CAJA 12 PULGADAS PERALTE ","Otro",5,252.5,"4053294000017840083"],
["123366","CONECTOR CON TIERRA AMARILLO","Otro",3,87.02,"4053294000026560149"],
["CE12P4","CONECTOR ESCALERA A CAJA PARA CHAROLA DE 12 ","Otro",24,124.42,"4053294000024969206"],
["CONGV001","CONECTOR GALV PARED DELGADA 1","Otro",318,10.81,"4053294000002574537"],
["CONGV112","CONECTOR GALV PARED DELGADA 1 1/2","Otro",309,23.83,"4053294000002574556"],
["CONGV114","CONECTOR GALV PARED DELGADA 1 1/4","Otro",488,23.55,"4053294000002574575"],
["CONGV012","CONECTOR GALV PARED DELGADA 1/2","Otro",65,28.97,"4053294000002574594"],
["CONGV002","CONECTOR GALV PARED DELGADA 2","Otro",536,36.06,"4053294000002574632"],
["CONGV212","CONECTOR GALV PARED DELGADA 2 1/2","Otro",30,108.89,"4053294000029045470"],
["CONGV003","CONECTOR GALV PARED DELGADA 3","Otro",10,118.69,"4053294000002574651"],
["CONGV034","CONECTOR GALV PARED DELGADA 3/4","Otro",200,7.76,"4053294000002574670"],
["CONG0001","CONECTOR GLANDULA 1","Otro",492,48.1,"4053294000002574689"],
["CONG0012","CONECTOR GLANDULA 1/2","Otro",5164,14.24,"4053294000002574708"],
["CONG0034","CONECTOR GLANDULA 3/4","Otro",238,53.31,"4053294000002574765"],
["CONHC001","CONECTOR HEMBRA COBRE 1","Otro",59,46.52,"4053294000002574784"],
["CONHC112","CONECTOR HEMBRA COBRE 1 1/2","Otro",5,155.89,"4053294000002574803"],
["CONHC114","CONECTOR HEMBRA COBRE 1 1/4","Otro",12,102.89,"4053294000002574822"],
["CONHC012","CONECTOR HEMBRA COBRE 1/2","Otro",101,13.56,"4053294000002574841"],
["CONHC002","CONECTOR HEMBRA COBRE 2","Otro",5,241.87,"4053294000002574860"],
["CONHC034","CONECTOR HEMBRA COBRE 3/4","Otro",175,27.12,"4053294000002574879"],
["QDCONN10F","CONECTOR HEMBRA ENPHASE QD-CONN-10F","Otro",1,202.68,"4053294000028076456"],
["CHPVC002","CONECTOR HEMBRA PVC HIDRAULICO CED40 2","Otro",80,12.66,"4053294000002574898"],
["CHPVC034","CONECTOR HEMBRA PVC HIDRAULICO CED40 3/4","Otro",20,4.1,"4053294000025444971"],
["CCLT0001","CONECTOR LIQUID TIGHT CURVO DE 1","Otro",237,76.25,"4053294000002574423"],
["CCLT0112","CONECTOR LIQUID TIGHT CURVO DE 1 1/2","Otro",561,156.64,"4053294000002574442"],
["CCLT0114","CONECTOR LIQUID TIGHT CURVO DE 1 1/4","Otro",369,118.28,"4053294000002574461"],
["CCLT0012","CONECTOR LIQUID TIGHT CURVO DE 1/2","Otro",36,33.0,"4053294000002574480"],
["CCLT0002","CONECTOR LIQUID TIGHT CURVO DE 2","Otro",630,226.19,"4053294000002574499"],
["CCLT0034","CONECTOR LIQUID TIGHT CURVO DE 3/4","Otro",157,30.97,"4053294000002574518"],
["CRLT0001","CONECTOR LIQUID TIGHT RECTO DE 1","Otro",364,33.12,"4053294000002574917"],
["CRLT0112","CONECTOR LIQUID TIGHT RECTO DE 1 1/2","Otro",724,105.49,"4053294000002574936"],
["CRLT0114","CONECTOR LIQUID TIGHT RECTO DE 1 1/4","Otro",476,71.86,"4053294000002574955"],
["CRLT0012","CONECTOR LIQUID TIGHT RECTO DE 1/2","Otro",21,21.0,"4053294000002574974"],
["CRLT0002","CONECTOR LIQUID TIGHT RECTO DE 2","Otro",674,142.1,"4053294000002574993"],
["CRLT0034","CONECTOR LIQUID TIGHT RECTO DE 3/4","Otro",209,22.65,"4053294000002575012"],
["CONMC001","CONECTOR MACHO COBRE 1","Otro",134,57.98,"4053294000002575031"],
["CONMC112","CONECTOR MACHO COBRE 1 1/2","Otro",5,114.32,"4053294000002575050"],
["CONMC114","CONECTOR MACHO COBRE 1 1/4","Otro",19,88.34,"4053294000002575069"],
["CONMC012","CONECTOR MACHO COBRE 1/2","Otro",112,14.56,"4053294000002575088"],
["CONMC002","CONECTOR MACHO COBRE 2","Otro",5,240.33,"4053294000002575107"],
["CONMC034","CONECTOR MACHO COBRE 3/4","Otro",217,27.26,"4053294000002575126"],
["QDCONN10M","CONECTOR MACHO ENPHASE QD-CONN-10M","Otro",1,202.68,"4053294000028076431"],
["CMC40002","CONECTOR MACHO PVC HIDRAULICO CED40 2","Otro",107,11.77,"4053294000002575145"],
["CONCMC4F","CONECTOR MC4 HEMBRA PARA CABLES 12-10 AWG","Otro",2800,14.86,"4053294000002575185"],
["CONCMC4M","CONECTOR MC4 MACHO PARA CABLES 12-10 AWG","Otro",2780,12.4,"4053294000002575204"],
["CONVT058","CONECTOR PARA VARILLA DE TIERRA 5/8","Otro",42,33.25,"4053294000005732210"],
["CPVARTF","CONECTOR PARA VARILLA DE TIERRA FISICA 5/8","Otro",1,8.81,"4053294000013108929"],
["CPVCC001","CONECTOR PVC ELECTRICO CED40 1","Otro",695,3.78,"4053294000002575223"],
["CPVCC112","CONECTOR PVC ELECTRICO CED40 1 1/2","Otro",816,8.49,"4053294000002575242"],
["CPVCC014","CONECTOR PVC ELECTRICO CED40 1 1/4","Otro",500,8.01,"4053294000002575261"],
["CPVCC012","CONECTOR PVC ELECTRICO CED40 1/2","Otro",63,1.27,"4053294000002575280"],
["CPVCC002","CONECTOR PVC ELECTRICO CED40 2","Otro",1089,12.35,"4053294000002575299"],
["CPVCC212","CONECTOR PVC ELECTRICO CED40 2 1/2","Otro",285,19.88,"4053294000002575318"],
["CPVCC003","CONECTOR PVC ELECTRICO CED40 3","Otro",220,27.34,"4053294000002575337"],
["CPVCC034","CONECTOR PVC ELECTRICO CED40 3/4","Otro",334,1.99,"4053294000002575356"],
["CPVCC004","CONECTOR PVC ELECTRICO CED40 4","Otro",89,159.13,"4053294000002575375"],
["CRJ45CA5","CONECTOR RJ45 CAT5","Otro",1865,13.79,"4053294000002575394"],
["CRJ45CA6","CONECTOR RJ45 CAT6","Otro",586,4.31,"4053294000002575413"],
["CRJ45C6B","CONECTOR RJ45 CAT6 BLINDADO","Otro",369,7.71,"4053294000015565592"],
["CRJ45C6S","CONECTOR RJ45 CAT6 BLINDADO PARA CABLE SFTP","Otro",366,7.93,"4053294000029455068"],
["2509824S","CONJUNTO DE MOTOR DE ARRANQUE 2509824-S","Otro",1,4976.51,"4053294000022100123"],
["CDI74D","CONO PARA DUCTO INOX 74 CMS DIAMETRO","Otro",1,25800.0,"4053294000022810955"],
["CON5325W","CONTACTO DOBLE 5325W CUADRADO","Otro",224,39.64,"4053294000002575472"],
["AF116","CONTACTOR ABB AF116-30-11-13","Otro",3,7493.13,"4053294000002575491"],
["AF205","CONTACTOR ABB AF205-30-11-13","Otro",1,13889.0,"4053294000002575529"],
["AF26","CONTACTOR ABB AF26-30-00-13","Otro",1,1386.15,"4053294000002575548"],
["AF265","CONTACTOR ABB AF265-30-11-13","Otro",1,17948.96,"4053294000004306345"],
["AF65","CONTACTOR ABB AF65-30-00-13","Otro",4,3972.75,"4053294000002575605"],
["LC1D150G7","CONTACTOR SCHNEIDER LC1D150G7","Otro",1,18486.0,"4053294000002575662"],
["LC1D150M7","CONTACTOR SCHNEIDER LC1D150M7","Otro",2,8670.0,"4053294000002575681"],
["CTGV0001","CONTRA TUERCA GALV 1","Otro",407,3.67,"4053294000002575702"],
["CTGV0112","CONTRA TUERCA GALV 1 1/2","Otro",857,7.26,"4053294000002575721"],
["CTGV0114","CONTRA TUERCA GALV 1 1/4","Otro",500,4.61,"4053294000002575740"],
["CTGV0012","CONTRA TUERCA GALV 1/2","Otro",142,1.46,"4053294000002575759"],
["CTGV0002","CONTRA TUERCA GALV 2","Otro",772,11.01,"4053294000002575778"],
["CTGV0212","CONTRA TUERCA GALV 2 1/2","Otro",110,14.26,"4053294000002575797"],
["CTGV0003","CONTRA TUERCA GALV 3","Otro",154,28.13,"4053294000002575816"],
["CTGV0034","CONTRA TUERCA GALV 3/4","Otro",163,2.18,"4053294000002575835"],
["CTGV0004","CONTRA TUERCA GALV 4","Otro",15,31.21,"4053294000023132798"],
["8651034","CONTROLADOR DE CARGA SOLAR CONEXT PV DE 6KW ","Otro",5,18225.7,"4053294000002575854"],
["FM100300","CONTROLADOR DE CARGA SOLAR OUTBACK FM100-300","Otro",2,20145.0,"4053294000002575873"],
["GM92089","CONTROLADOR DE SERVICIO RDC2 KOHLER GM92089","Otro",4,33374.87,"4053294000002575892"],
["NSRSE30","CONTROLADOR STELLAR EDGE 3.0 MONTAJE DIN NSR","Otro",93,12550.75,"4053294000004232020"],
["HVT240","CONVERTIDOR DC/DC HVT240","Otro",1,27750.0,"4053294000007201013"],
["HVT250","CONVERTIDOR DC/DC HVT250","Otro",3,27750.0,"4053294000004736450"],
["USRDR302","CONVERTIDOR DE CARRIL DIN RS485 A ETHERNET U","Otro",15,854.42,"4053294000002575930"],
["X003QSB","CONVERTIDOR USB A RS485/422","Otro",21,426.1,"4053294000014269899"],
["COPLE040","COPLE 4/0","Otro",0,0,"4053294000002575949"],
["CPAM1012","COPLE AMARILLO 10-12 PONCHABLE","Otro",0,0,"4053294000002575968"],
["CDC00001","COPLE COBRE 1","Otro",95,34.63,"4053294000002575987"],
["CDC00112","COPLE COBRE 1 1/2","Otro",10,118.95,"4053294000002576006"],
["CDC00114","COPLE COBRE 1 1/4","Otro",13,43.33,"4053294000002576025"],
["CDC00012","COPLE COBRE 1/2","Otro",90,6.38,"4053294000002576044"],
["CDC00002","COPLE COBRE 2","Otro",7,140.88,"4053294000002576063"],
["CDC00034","COPLE COBRE 3/4","Otro",246,14.99,"4053294000002576082"],
["CGV00001","COPLE GALV PARED DELGADA 1","Otro",119,9.44,"4053294000002576310"],
["CGV00112","COPLE GALV PARED DELGADA 1 1/2","Otro",143,30.55,"4053294000002576101"],
["CGV00114","COPLE GALV PARED DELGADA 1 1/4","Otro",149,18.7,"4053294000002576120"],
["CGV00012","COPLE GALV PARED DELGADA 1/2","Otro",75,5.02,"4053294000002576139"],
["CGV00002","COPLE GALV PARED DELGADA 2","Otro",220,41.54,"4053294000002576158"],
["CGV00034","COPLE GALV PARED DELGADA 3/4","Otro",167,6.84,"4053294000002576177"],
["CGVPG001","COPLE GALV PARED GRUESA 1","Otro",196,92.58,"4053294000002576196"],
["CGVPG112","COPLE GALV PARED GRUESA 1 1/2","Otro",472,35.33,"4053294000002576215"],
["CGVPG114","COPLE GALV PARED GRUESA 1 1/4","Otro",188,21.73,"4053294000002576234"],
["CGVPG012","COPLE GALV PARED GRUESA 1/2","Otro",20,7.58,"4053294000002576253"],
["CGVPG002","COPLE GALV PARED GRUESA 2","Otro",548,43.56,"4053294000002576272"],
["CGVPG034","COPLE GALV PARED GRUESA 3/4","Otro",221,10.35,"4053294000002576291"],
["CDC004X4","COPLE PARA DUCTO CUADRADO 4X4","Otro",0,0,"4053294000002576329"],
["ADC004X4","COPLE PARA DUCTO CUADRADO 4X4","Otro",5,50.05,"4053294000003728132"],
["ADC006X6","COPLE PARA DUCTO CUADRADO 6X6","Otro",9,436.82,"4053294000003728151"],
["CDC006X6","COPLE PARA DUCTO CUADRADO 6X6","Otro",37,80.0,"4053294000004072133"],
["CP0001/0","COPLE PONCHABLE CAL 1/0 AWG","Otro",96,64.0,"4053294000002576367"],
["CP000010","COPLE PONCHABLE CAL 10 AWG","Otro",14,3.49,"4053294000002576386"],
["CP001012","COPLE PONCHABLE CAL 10-12 AWG","Otro",347,2.67,"4053294000005307442"],
["CP001416","COPLE PONCHABLE CAL 14-16 AWG","Otro",241,2.27,"4053294000005749620"],
["CP000002","COPLE PONCHABLE CAL 2 AWG","Otro",68,43.79,"4053294000002576424"],
["CP0002/0","COPLE PONCHABLE CAL 2/0 AWG","Otro",94,130.69,"4053294000002576443"],
["CP002218","COPLE PONCHABLE CAL 22-18 AWG","Otro",11,65.0,"4053294000029281954"],
["CP0003/0","COPLE PONCHABLE CAL 3/0 AWG","Otro",52,205.85,"4053294000002576462"],
["CP000004","COPLE PONCHABLE CAL 4 AWG","Otro",98,35.22,"4053294000002576481"],
["CP0004/0","COPLE PONCHABLE CAL 4/0 AWG","Otro",121,115.45,"4053294000002576500"],
["CP000500","COPLE PONCHABLE CAL 500 AWG","Otro",6,421.34,"4053294000024975081"],
["CP000006","COPLE PONCHABLE CAL 6 AWG","Otro",88,32.97,"4053294000002576519"],
["CP000008","COPLE PONCHABLE CAL 8 AWG","Otro",78,21.23,"4053294000002576557"],
["CPVCG001","COPLE PVC ELECTRICO CED40 1","Otro",261,4.92,"4053294000002576576"],
["CPVCG112","COPLE PVC ELECTRICO CED40 1 1/2","Otro",238,13.55,"4053294000002576595"],
["CPVCG114","COPLE PVC ELECTRICO CED40 1 1/4","Otro",263,10.02,"4053294000002576614"],
["CPVCG012","COPLE PVC ELECTRICO CED40 1/2","Otro",80,2.31,"4053294000002576633"],
["CPVCG002","COPLE PVC ELECTRICO CED40 2","Otro",453,14.14,"4053294000002576652"],
["CPVCG212","COPLE PVC ELECTRICO CED40 2 1/2","Otro",72,35.31,"4053294000002576671"],
["CPVCG003","COPLE PVC ELECTRICO CED40 3","Otro",154,48.45,"4053294000002576690"],
["CPVCG034","COPLE PVC ELECTRICO CED40 3/4","Otro",155,2.77,"4053294000002576709"],
["CPVCG004","COPLE PVC ELECTRICO CED40 4","Otro",196,130.53,"4053294000002576728"],
["CPHC4012","COPLE PVC HIDRAULICO CED40 1/2","Otro",15,2.41,"4053294000002576747"],
["CPHC4002","COPLE PVC HIDRAULICO CED40 2","Otro",168,10.25,"4053294000002576766"],
["CPHC4003","COPLE PVC HIDRAULICO CED40 3","Otro",16,68.22,"4053294000002576785"],
["CPHC4034","COPLE PVC HIDRAULICO CED40 3/4","Otro",82,4.35,"4053294000025444847"],
["CPHC4004","COPLE PVC HIDRAULICO CED40 4","Otro",34,69.64,"4053294000002576804"],
["CRD00001","COPLE RECTO DURMAN 1","Otro",3,2.0,"4053294000005751703"],
["CRD00034","COPLE RECTO DURMAN 3/4","Otro",8,121.84,"4053294000002576823"],
["AR451A","COPLE RECTO PERALTE 3 1/4 CON TORNILLOS AR-4","Otro",14,42.0,"4053294000017840206"],
["CPRO1822","COPLE ROJO 18-22 PONCHABLE","Otro",21,20.0,"4053294000002576842"],
["COSTAL","COSTAL BLANCO 20X36 PULG","Otro",101,38.77,"4053294000004644451"],
["CQRMC28","CUBETA CEMENQUIN READY MIX 28KG","Otro",27,54.52,"4053294000008195291"],
["GM81234S","CUBIERTA GENERADOR RESIDENCIAL GM81234-S","Otro",1,18309.37,"4053294000017379310"],
["1SDA055030R1","CUBIERTA PARA TERMINAL DE CONTACTOR 1SDA0550","Otro",4,2898.0,"4053294000003583292"],
["LT750AL","CUBIERTA PARA TERMINAL DE CONTACTOR LT750","Otro",6,1017.51,"4053294000005430001"],
["300083BL","CUBIERTA PROTECTORA AZUL PARA RJ45","Otro",30,2.59,"4053294000026041442"],
["CZAP0000","CUBRE CALZADO ESTANDAR","Otro",0,0,"4053294000003586088"],
["CA122A","CURVA AJUSTABLE 12 PULGADAS PERALTE 4 CA-122","Otro",1,1481.15,"4053294000017840124"],
["CGVPD001","CURVA GALV PARED DELGADA 1","Otro",65,54.36,"4053294000002576861"],
["CGVPD112","CURVA GALV PARED DELGADA 1 1/2","Otro",83,93.48,"4053294000002576880"],
["CGVPD114","CURVA GALV PARED DELGADA 1 1/4","Otro",66,102.7,"4053294000002576899"],
["CGVPD012","CURVA GALV PARED DELGADA 1/2","Otro",20,13.89,"4053294000002576918"],
["CGVPD002","CURVA GALV PARED DELGADA 2","Otro",82,116.65,"4053294000002576937"],
["CGVPD003","CURVA GALV PARED DELGADA 3","Otro",3,721.18,"4053294000002576956"],
["CGVPD034","CURVA GALV PARED DELGADA 3/4","Otro",78,26.69,"4053294000002576975"],
["CGPG0001","CURVA GALV PARED GRUESA 1","Otro",93,66.0,"4053294000002576994"],
["CGPG0112","CURVA GALV PARED GRUESA 1 1/2","Otro",165,147.06,"4053294000002577013"],
["CGPG0114","CURVA GALV PARED GRUESA 1 1/4","Otro",67,130.46,"4053294000002577032"],
["CGPG0012","CURVA GALV PARED GRUESA 1/2","Otro",28,23.0,"4053294000002577051"],
["CGPG0002","CURVA GALV PARED GRUESA 2","Otro",176,253.95,"4053294000002577070"],
["CGPG0212","CURVA GALV PARED GRUESA 2 1/2","Otro",4,274.97,"4053294000003807249"],
["CGPG0003","CURVA GALV PARED GRUESA 3","Otro",1,274.97,"4053294000003807288"],
["CGPG0034","CURVA GALV PARED GRUESA 3/4","Otro",51,31.47,"4053294000002577089"],
["CH120890P4","CURVA HORIZONTAL 12 ANCHO RADIO 08 A 90 CH-1","Otro",23,567.85,"4053294000024969237"],
["VH12R08902A","CURVA HORIZONTAL 12 PULGADAS RADIO 08 ANGULO","Otro",1,575.0,"4053294000017840042"],
["UPVCG001","CURVA PVC ELECTRICO CED40 1","Otro",261,16.47,"4053294000002577108"],
["UPVCG112","CURVA PVC ELECTRICO CED40 1 1/2","Otro",277,25.64,"4053294000002577127"],
["UPVCG114","CURVA PVC ELECTRICO CED40 1 1/4","Otro",147,30.54,"4053294000002577146"],
["UPVCG012","CURVA PVC ELECTRICO CED40 1/2","Otro",30,30.0,"4053294000002577165"],
["UPVCG002","CURVA PVC ELECTRICO CED40 2","Otro",469,47.26,"4053294000002577184"],
["UPVCG212","CURVA PVC ELECTRICO CED40 2 1/2","Otro",69,90.11,"4053294000002577203"],
["UPVCG003","CURVA PVC ELECTRICO CED40 3","Otro",108,144.51,"4053294000002577222"],
["UPVCG034","CURVA PVC ELECTRICO CED40 3/4","Otro",150,11.45,"4053294000002577241"],
["UPVCG004","CURVA PVC ELECTRICO CED40 4","Otro",105,253.49,"4053294000002577260"],
["UPVCH012","CURVA PVC HIDRAULICO CED40 1/2","Otro",0,0,"4053294000002577279"],
["091290E","CURVA VERTICAL 90 DE 9AX12R OBMVI091290E","Otro",1,1302.65,"4053294000030100570"],
["VI120890P4","CURVA VERTICAL INTERIOR 12 ANCHO RADIO 08 A ","Otro",13,411.85,"4053294000024969299"],
["DPCBAR","DEV PRO CAJA BUSBAR","Otro",0,0,"4053294000002577317"],
["DP1112E4T","DEV PRO COMPUTADORA MOXA MC-1112-E4-T","Otro",1,1.0,"4053294000004583034"],
["DP8651032","DEV PRO CONTROLADOR DE CARGA SOLAR CONEXT MP","Otro",1,1.0,"4053294000004981309"],
["DP8651034","DEV PRO CONTROLADOR DE CARGA SOLAR CONEXT PV","Otro",7,1.0,"4053294000002577336"],
["DP1250","DEV PRO DISYUNTOR 1PX250A","Otro",8,1.0,"4053294000002577355"],
["DPDCBRK125","DEV PRO DISYUNTOR DE CC DE MONTAJE EN PANEL ","Panel",8,6.0,"4053294000002577374"],
["DP20500","DEV PRO ENRUTADOR EWON FLEXY 20500-00MA/S","Otro",0,0,"4053294000004583134"],
["DP865106001","DEV PRO GENERADOR AUTOMATICO PARA XW+ Y SD","Otro",0,0,"4053294000002577393"],
["DP8650335","DEV PRO GESTION ENERGETICA INSIGHT FACILITY ","Otro",0,0,"4053294000002577412"],
["DP8650330","DEV PRO GESTION ENERGETICA INSIGHT HOME 865-","Otro",0,0,"4053294000002577431"],
["DPJFNC0200A","DEV PRO INTERRUPTOR DE TRANSFERENCIA AUTOMAT","Otro",2,1.0,"4053294000004583187"],
["DP8651080","DEV PRO INTERRUPTOR ELECTRICO SCHNEIDER 100A","Otro",0,0,"4053294000004882271"],
["PRIMO125","DEV PRO INVERSOR FRONIUS PRIMO 12.5-1 208-24","Inversor",0,0,"4053294000002577452"],
["DPPRIMO5","DEV PRO INVERSOR FRONIUS PRIMO 5.0-1 208-240","Inversor",1,1.0,"4053294000005458575"],
["DP865684801","DEV PRO INVERSOR HIBRIDO CONEXT XW 6.8KW 120","Inversor",4,1.0,"4053294000004981288"],
["DP865684821","DEV PRO INVERSOR HIBRIDO CONEXT XW PRO 6.8KW","Inversor",9,1.0,"4053294000002577471"],
["DP865102002","DEV PRO KIT DE APILAMIENTO SCHNEIDER CONEXT ","Otro",9,1.0,"4053294000002577490"],
["DPMIIQ6","DEV PRO MICROINVERSOR ENPHASE IQ6","Inversor",5,1.0,"4053294000004882208"],
["DPWNDWRMB","DEV PRO MONITOR DE ENERGIA MODBUS WATTNODE W","Otro",0,0,"4053294000002577511"],
["DP865101401","DEV PRO PANEL DE DISTRIBUCION DE ENERGIA CON","Panel",3,3.0,"4053294000002577530"],
["DPEDS208A","DEV PRO SWITCH MOXA 8 PUERTOS EDS-208A","Otro",1,1.0,"4053294000004583085"],
["DP036400","DEV PRO TRANSFORMADOR DE CORRIENTE JD-SCT-03","Otro",3,3.0,"4053294000002577549"],
["DICCONCR","DISCO ABRASIVO CORTE CONCRETO 4-1/2","Otro",96,104.1,"4053294000002577570"],
["DICM0412","DISCO ABRASIVO CORTE METAL 4-1/2","Otro",2087,11.64,"4053294000002577589"],
["DLT1716","DISCO LAMINADO 41 2X7 8 G40","Otro",2,68.88,"4053294000006989869"],
["DCBRK125","DISYUNTOR DE CC DE MONTAJE EN PANEL 125A 125","Panel",2,1.0,"4053294000002577610"],
["PNL100125","DISYUNTOR DE CORRIENTE CONTINUA PNL-100-125V","Otro",4,750.38,"4053294000002577629"],
["PNL250DC","DISYUNTOR DE MONTAJE EN PANEL PNL-250-DC","Panel",1,1250.69,"4053294000002577667"],
["PNL50ACDC","DISYUNTOR DE MONTAJE EN PANEL PNL-50-AC/DC","Panel",3,281.18,"4053294000002577686"],
["PNL60ACDC","DISYUNTOR DE MONTAJE EN PANEL PNL-60-AC/DC","Panel",2,200.6,"4053294000002577705"],
["PNL80ADC","DISYUNTOR DE MONTAJE EN PANEL PNL-80-DC","Panel",5,200.6,"4053294000002577724"],
["PNL80GFDI","DISYUNTOR DE MONTAJE EN PANEL PNL-GFDI-80","Panel",3,1148.01,"4053294000002577743"],
["PNL80DGFDI","DISYUNTOR DE MONTAJE EN PANEL PNL-GFDI-80D","Panel",2,1405.73,"4053294000002577762"],
["PNL80QGFDI","DISYUNTOR DE MONTAJE EN PANEL PNL-GFDI-80Q","Panel",4,1999.54,"4053294000002577781"],
["DI52535C22","DUCTERIA INOX 150 X 25 X 35 CAL 22","Otro",1,7800.0,"4053294000019154874"],
["DC4X4152","DUCTO CUADRADO 4X4 1524MM","Otro",11,831.39,"4053294000002577800"],
["DC6X6152","DUCTO CUADRADO 6X6 1524MM","Otro",197,1304.72,"4053294000002577819"],
["DC8X8121","DUCTO CUADRADO 8X8 1219MM","Otro",4,2931.03,"4053294000029697353"],
["DG3005030","DUCTO CUADRADO GALVANIZADO CAL 20 300X50X30 ","Otro",1,11300.0,"4053294000021828109"],
["ECLITE60","ECUBE LITE 60KHW RENON","Batería",4,199134.2,"4053294000028633266"],
["ECUBE60","ECUBE 60AP HV RENON","Batería",0,236443,"4053294000021607671"],
["EL1545C2","ELECTRODO CARBON ACTIVADO 15X45CMS CAL 2 AWG","Otro",13,1927.69,"4053294000002577838"],
["PREAIMP10","ESPATULA ACERO INOXIDABLE 10 PULG","Otro",3,253.0,"4053294000008195320"],
["EPOLIUR1","ESPUMA DE POLIURETANO","Otro",42,131.42,"4053294000002577857"],
["08TT4010","ESQUINERO RECTO 1 1/4X10 4010","Otro",296,62.71,"4053294000012476173"],
["ES10PCM1P1","ESTRUCTURA TOPX 10 PANELES CASA MIGALOO 1 P1","Panel",1,7133.0,"4053294000004463550"],
["ES10PCM1P2","ESTRUCTURA TOPX 10 PANELES CASA MIGALOO 1 P2","Panel",1,4850.0,"4053294000007157387"],
["ES10PCM2P1","ESTRUCTURA TOPX 10 PANELES CASA MIGALOO 2 P1","Panel",1,7133.0,"4053294000004463569"],
["ES10PCM2P2","ESTRUCTURA TOPX 10 PANELES CASA MIGALOO 2 P2","Panel",1,4850.0,"4053294000007157416"],
["ES10PCM3P1","ESTRUCTURA TOPX 10 PANELES CASA MIGALOO 3 P1","Panel",1,7134.0,"4053294000004463588"],
["ES10P0593","ESTRUCTURA TOPX 10 PANELES CASA SANTA ROSA V","Panel",1,14500.0,"4053294000022833959"],
["ES10P0643","ESTRUCTURA TOPX 10 PANELES DIAMANTE CASITA 4","Panel",1,13800.0,"4053294000023566287"],
["ES10P0875","ESTRUCTURA TOPX 10 PANELES ENRIQUE PELAEZ LO","Panel",1,10400.0,"4053294000029137009"],
["ES10PQP12E","ESTRUCTURA TOPX 10 PANELES QUERENCIA PARQUE ","Panel",0,0,"4053294000004775622"],
["ES10PVDM80","ESTRUCTURA TOPX 10 PANELES VDM CIELOS 80","Panel",0,0,"4053294000006597075"],
["ES105P0746","ESTRUCTURA TOPX 105 PANELES ALTILLO 3 Y 8","Panel",1,145900.0,"4053294000027261514"],
["EST105PCR9","ESTRUCTURA TOPX 105 PANELES CHILENO RE 9","Panel",1,124700.61,"4053294000003583389"],
["ES108P0385","ESTRUCTURA TOPX 108 PANELES BLOQUERA SANTA R","Panel",1,54200.0,"4053294000016770229"],
["ES11P0717","ESTRUCTURA TOPX 11 PANELES COSTA VENTANAS 52","Panel",1,18300.0,"4053294000026690422"],
["ES115P00270","ESTRUCTURA TOPX 115 PANELES CASA AÑUITI","Panel",1,111200.0,"4053294000014695379"],
["ES116P00064","ESTRUCTURA TOPX 116 PANELES CHILENO OE15","Panel",2,56750.0,"4053294000012350131"],
["ES12P0841","ESTRUCTURA TOPX 12 PANELES CASA DUCCI","Panel",1,11750.0,"4053294000028426456"],
["ES12P00154","ESTRUCTURA TOPX 12 PANELES CASA J&C","Panel",1,11600.0,"4053294000007636587"],
["ES12PD30EX","ESTRUCTURA TOPX 12 PANELES DANZANTE 30 EXPAN","Panel",0,0,"4053294000004882085"],
["ES12P0819","ESTRUCTURA TOPX 12 PANELES LA JOLLA D6","Panel",1,16300.0,"4053294000027408042"],
["ES12P0856","ESTRUCTURA TOPX 12 PANELES NUEVA CASETA PEDR","Panel",1,11900.0,"4053294000029137047"],
["ES12P00155","ESTRUCTURA TOPX 12 PANELES OFICINA JAVIER MO","Panel",1,10900.0,"4053294000007636558"],
["ES12P0905","ESTRUCTURA TOPX 12 PANELES PALMILLA 41 EXP","Panel",1,23900.0,"4053294000029281106"],
["ES12P00603","ESTRUCTURA TOPX 12 PANELES SCOTT MAZENKO EXP","Panel",1,17400.0,"4053294000023043301"],
["ES12PVCM","ESTRUCTURA TOPX 12 PANELES VILLA CANTAMAR","Panel",1,15500.0,"4053294000006358032"],
["ES120P0359","ESTRUCTURA TOPX 120 PANELES CHILENO RE 17 EX","Panel",1,141600.0,"4053294000016410959"],
["ES120PCO15P1","ESTRUCTURA TOPX 120 PANELES P1 CHILENO OE 15","Panel",1,54200.0,"4053294000003981337"],
["ES124P00064","ESTRUCTURA TOPX 124 PANELES CHILENO OE15","Panel",1,34200.0,"4053294000012350100"],
["ES127P1530","ESTRUCTURA TOPX 127 PANELES CHILENO EV 28 P1","Panel",1,44300.0,"4053294000020342272"],
["ES128PRE19P2","ESTRUCTURA TOPX 128 PANELES CHILENO RE 19 P2","Panel",1,79000.0,"4053294000006839215"],
["ES130P0057","ESTRUCTURA TOPX 130 PANELES CABO DEL SOL 43 ","Panel",1,68900.0,"4053294000016985007"],
["ES130P2057","ESTRUCTURA TOPX 130 PANELES CABO DEL SOL 43 ","Panel",1,88600.0,"4053294000020342353"],
["ES134P0000","ESTRUCTURA TOPX 134 PANELES DIAMANTE BE 8","Panel",1,50700.0,"4053294000025074058"],
["ES138P0660","ESTRUCTURA TOPX 138 PANELES COSTA PALMAS BFV","Panel",1,139100.0,"4053294000025384561"],
["ES14PCBC11E","ESTRUCTURA TOPX 14 PANELES CABO BELLA CRETA ","Panel",0,0,"4053294000004544255"],
["ES14P0448","ESTRUCTURA TOPX 14 PANELES DANIEL LANGARICA","Panel",1,18900.0,"4053294000018534418"],
["ES14P0332","ESTRUCTURA TOPX 14 PANELES MARCOS CAUDURO EL","Panel",1,19200.0,"4053294000015621203"],
["ES14P0502","ESTRUCTURA TOPX 14 PANELES OFICINA HIRAM ARC","Panel",1,13500.0,"4053294000020484066"],
["ES14PVBM","ESTRUCTURA TOPX 14 PANELES VILLA BLUE MOON","Panel",1,16900.0,"4053294000006292067"],
["ES140P0731","ESTRUCTURA TOPX 140 PANELES CHILENO HV 303","Panel",1,144000.0,"4053294000029119071"],
["ES142P0735","ESTRUCTURA TOPX 142 PANELES CHILENO GE 22","Panel",1,189300.0,"4053294000029137125"],
["ES147P0368","ESTRUCTURA TOPX 147 PANELES CHILENO RE 28","Panel",1,176300.0,"4053294000016631236"],
["ES148P1388","ESTRUCTURA TOPX 148 PANELES CABO DEL SOL 14 ","Panel",1,57800.0,"4053294000019991548"],
["ES148P2388","ESTRUCTURA TOPX 148 PANELES CABO DEL SOL 14 ","Panel",1,102400.0,"4053294000023237509"],
["ES15P0579","ESTRUCTURA TOPX 15 PANELES EDUARDO ROMO","Panel",1,19100.0,"4053294000024930274"],
["ES15P0588","ESTRUCTURA TOPX 15 PANELES HARRIET OFICINAS ","Panel",1,20100.0,"4053294000023466559"],
["ES15P0331","ESTRUCTURA TOPX 15 PANELES PUNTA GORDA 2","Panel",1,21600.0,"4053294000015262443"],
["ES15P0262","ESTRUCTURA TOPX 15 PANELES TYSON GARGAS","Panel",1,20100.0,"4053294000017047985"],
["ES152P0733","ESTRUCTURA TOPX 152 PANELES CHILENO GE 08","Panel",1,149900.0,"4053294000026833839"],
["ES16P00762","ESTRUCTURA TOPX 16 PANELES REMANSO 4","Panel",1,19400.0,"4053294000025549215"],
["ES17P0484","ESTRUCTURA TOPX 17 PANELES QUERENCIA VILLA 2","Panel",1,17600.0,"4053294000020508217"],
["ES18PCDSB16","ESTRUCTURA TOPX 18 PANELES CDS BRISAS 16","Panel",1,20200.0,"4053294000003695001"],
["ES18P00625","ESTRUCTURA TOPX 18 PANELES CHILENO BAY MOUNT","Panel",1,16050.0,"4053294000023057106"],
["ES18P00626","ESTRUCTURA TOPX 18 PANELES CHILENO BAY MOUNT","Panel",1,16050.0,"4053294000023057149"],
["ES18P00627","ESTRUCTURA TOPX 18 PANELES CHILENO BAY MOUNT","Panel",1,16050.0,"4053294000023132102"],
["ES18P00628","ESTRUCTURA TOPX 18 PANELES CHILENO BAY MOUNT","Panel",1,16050.0,"4053294000023132155"],
["ES18P0500","ESTRUCTURA TOPX 18 PANELES SALON DE EVENTOS ","Panel",1,17900.0,"4053294000020484138"],
["ES187P00194","ESTRUCTURA TOPX 187 PANELES CHILENO 123","Panel",1,174900.0,"4053294000012350214"],
["ES19P0952","ESTRUCTURA TOPX 19 PANELES DANZANTE 61 EXP S","Panel",1,20200.0,"4053294000030097069"],
["ES20P0314","ESTRUCTURA TOPX 20 PANELES BUGAMBILIAS 15 Y ","Panel",1,25600.0,"4053294000015221001"],
["ES20PC73CF","ESTRUCTURA TOPX 20 PANELES CAMPESTRE 73","Panel",1,27400.0,"4053294000007157542"],
["ES20P00167","ESTRUCTURA TOPX 20 PANELES FUNDADORES 119","Panel",1,22300.0,"4053294000007521408"],
["ES20P00072","ESTRUCTURA TOPX 20 PANELES KENT ANDERSON","Panel",1,30500.0,"4053294000007353074"],
["ES20P00227","ESTRUCTURA TOPX 20 PANELES LUIS VARGAS","Panel",1,28400.0,"4053294000013201619"],
["ES20PQP30","ESTRUCTURA TOPX 20 PANELES QUERENCIA PARQUE ","Panel",0,0,"4053294000003583541"],
["ES208P253P1","ESTRUCTURA TOPX 208 PANELES MARAVILLA 12 Y 1","Panel",1,107300.0,"4053294000028873551"],
["ES208P253P2","ESTRUCTURA TOPX 208 PANELES MARAVILLA 12 Y 1","Panel",1,154200.0,"4053294000029277148"],
["ES21P0763","ESTRUCTURA TOPX 21 PANELES VDM 432","Panel",1,29300.0,"4053294000028841224"],
["ES22P0345","ESTRUCTURA TOPX 22 PANELES VILLA HELENA EXP ","Panel",1,22100.0,"4053294000015936635"],
["ES225P0385","ESTRUCTURA TOPX 225 PANELES BLOQUERA SANTA R","Panel",1,198400.0,"4053294000016488739"],
["ES24P0529","ESTRUCTURA TOPX 24 PANELES CAMPESTRE PUEBLO ","Panel",1,35600.0,"4053294000021193157"],
["ES24P0844","ESTRUCTURA TOPX 24 PANELES OFICINAS PEDREGAL","Panel",1,48900.0,"4053294000030512007"],
["ES24P0424","ESTRUCTURA TOPX 24 PANELES QUERENCIA HORIZON","Panel",1,28800.0,"4053294000017655612"],
["ES25PQHZ3","ESTRUCTURA TOPX 25 PANELES QUERENCIA HORIZON","Panel",1,23700.0,"4053294000004830452"],
["ES25P0356","ESTRUCTURA TOPX 25 PANELES VILLA LUZ DE PERL","Panel",1,42500.0,"4053294000016691198"],
["ES26P00213","ESTRUCTURA TOPX 26 PANELES BUGAMBILIAS 13","Panel",1,34500.0,"4053294000007636672"],
["ES26P0423","ESTRUCTURA TOPX 26 PANELES CASA MARSING","Panel",1,28100.0,"4053294000018534305"],
["ES26P0299","ESTRUCTURA TOPX 26 PANELES REMANSO 9","Panel",1,32300.0,"4053294000028685011"],
["ES28P00032","ESTRUCTURA TOPX 28 PANELES CASA PARSONS","Panel",1,25700.0,"4053294000013201557"],
["ES28PDC2","ESTRUCTURA TOPX 28 PANELES DIAMANTE CASITA 2","Panel",1,37200.0,"4053294000003744831"],
["ES30P2279","ESTRUCTURA TOPX 30 PANELES CASA ESMERALDA P2","Panel",1,21200.0,"4053294000020256575"],
["ES30P0567","ESTRUCTURA TOPX 30 PANELES CASA NAUTILUS","Panel",1,37900.0,"4053294000022251103"],
["ES30PCS","ESTRUCTURA TOPX 30 PANELES CASA SUEÑO","Panel",1,40100.0,"4053294000006685349"],
["ES30P0605","ESTRUCTURA TOPX 30 PANELES MONTELUNA 602 Y 6","Panel",1,35100.0,"4053294000023632526"],
["ES30PTWPES","ESTRUCTURA TOPX 30 PANELES TYWONIAK PESCADER","Panel",1,35193.74,"4053294000003583674"],
["ES33P0726","ESTRUCTURA TOPX 33 PANELES ALTILLO 38","Panel",1,37900.0,"4053294000026119282"],
["ES30PDSH20","ESTRUCTURA TOPX 33 PANELES DIAMANTE SUNSET H","Panel",0,0,"4053294000003695020"],
["ES34PF86","ESTRUCTURA TOPX 34 PANELES FUNDADORES 86","Panel",1,16200.0,"4053294000004881301"],
["ES34P0844","ESTRUCTURA TOPX 34 PANELES OFICINAS PEDREGAL","Panel",1,34700.0,"4053294000029774151"],
["ES36P0592","ESTRUCTURA TOPX 36 PANELES DIAMANTE CARDONAL","Panel",1,48700.0,"4053294000023237689"],
["ES36PQR3E","ESTRUCTURA TOPX 36 PANELES QUERENCIA EL RINC","Panel",1,37355.63,"4053294000003583693"],
["ES37P0452","ESTRUCTURA TOPX 37 PANELES CASA PATRICIA","Panel",1,52200.0,"4053294000019030148"],
["ES38P0833","ESTRUCTURA TOPX 38 PANELES CASA ANGEL","Panel",1,48500.0,"4053294000028426500"],
["ES38P2512","ESTRUCTURA TOPX 38 PANELES QUERENCIA VILLA 3","Panel",1,26900.0,"4053294000022251013"],
["ES38PZ25ES","ESTRUCTURA TOPX 38 PANELES ZACATITOS 25 EXPA","Panel",1,45100.0,"4053294000003783029"],
["ES40PCM","ESTRUCTURA TOPX 40 PANELES CASA MARISOL","Panel",0,0,"4053294000003783067"],
["ES40PC220E","ESTRUCTURA TOPX 40 PANELES CHILENO 220 EXPAN","Panel",1,40100.0,"4053294000003783048"],
["ES40P0697","ESTRUCTURA TOPX 40 PANELES LAGUNA HILLS 69","Panel",2,51750.0,"4053294000025384408"],
["ES40P0820","ESTRUCTURA TOPX 40 PANELES PLAZA PEDREGAL","Panel",1,42600.0,"4053294000029137085"],
["ES40P0706","ESTRUCTURA TOPX 40 PANELES SEAS THE DAY EXP ","Panel",1,57900.0,"4053294000024212511"],
["ES42PDGV18","ESTRUCTURA TOPX 42 PANELES DIAMANTE GV 18","Panel",1,63000.0,"4053294000006292001"],
["ES43P00276","ESTRUCTURA TOPX 43 PANELES FUNDADORES 193","Panel",1,58800.0,"4053294000014616447"],
["ES44P0716","ESTRUCTURA TOPX 44 PANELES REMANSO 5","Panel",1,61700.0,"4053294000027261193"],
["ES45P00075","ESTRUCTURA TOPX 45 PANELES CASA ADELINA","Panel",1,42500.0,"4053294000007353182"],
["ES46P0173","ESTRUCTURA TOPX 46 PANELES CASA ARI","Panel",1,73900.0,"4053294000023566371"],
["ES49P00219","ESTRUCTURA TOPX 49 PANELES QUERENCIA LADERAS","Panel",1,72900.0,"4053294000009735001"],
["ES7PIME","ESTRUCTURA TOPX 5 PANELES IAN MONTGOMERY EXP","Panel",1,7900.0,"4053294000004713508"],
["ES5P0662","ESTRUCTURA TOPX 5 PANELES ZACATITOS 17 RENON","Panel",1,5750.0,"4053294000025033199"],
["ES50P0543","ESTRUCTURA TOPX 50 PANELES CASA ACANTILADO","Panel",1,57500.0,"4053294000021193051"],
["ES50P0403","ESTRUCTURA TOPX 50 PANELES PALMILLA 514","Panel",1,62100.0,"4053294000030073749"],
["ES50P00214","ESTRUCTURA TOPX 50 PANELES REMANSO 3","Panel",1,57500.0,"4053294000007636743"],
["ES50PREM7","ESTRUCTURA TOPX 50 PANELES REMANSO 7","Panel",1,62300.0,"4053294000006685286"],
["ES52P00255","ESTRUCTURA TOPX 52 PANELES CASA 3 AMIGOS","Panel",1,80800.0,"4053294000014695195"],
["ES52PV375","ESTRUCTURA TOPX 52 PANELES VDM 375","Panel",1,52700.0,"4053294000006878684"],
["ES53P0334","ESTRUCTURA TOPX 53 PANELES QUERENCIA MONTAÑA","Panel",1,56200.0,"4053294000015621274"],
["ES54P0698","ESTRUCTURA TOPX 54 PANELES COSTA PALMAS MV 2","Panel",1,66900.0,"4053294000027539211"],
["ES55P0675","ESTRUCTURA TOPX 55 PANELES CASA ENCANTO","Panel",1,71100.0,"4053294000024813481"],
["ES55P00037","ESTRUCTURA TOPX 55 PANELES QUERENCIA PARQUE ","Panel",1,37500.0,"4053294000007772001"],
["ES6P0785","ESTRUCTURA TOPX 6 PANELES CARLOS HUDSON","Panel",1,7600.0,"4053294000027408127"],
["ES6P0629","ESTRUCTURA TOPX 6 PANELES CRISTALERIA LOS CA","Panel",1,7300.0,"4053294000023237608"],
["ES6P0696","ESTRUCTURA TOPX 6 PANELES DIANE SOUCCAR NOPO","Panel",1,6500.0,"4053294000025384323"],
["ES6P0787","ESTRUCTURA TOPX 6 PANELES QUERENCIA ESPIRITU","Panel",1,8900.0,"4053294000027688973"],
["ES6PSMEM24PV","ESTRUCTURA TOPX 6 PANELES SCOTT MANZENKO EXP","Panel",1,6900.0,"4053294000003724024"],
["ES6P0721","ESTRUCTURA TOPX 6 PANELES SERGIO CASTRO","Panel",1,7250.0,"4053294000026119062"],
["ES6P0404","ESTRUCTURA TOPX 6 PANELES THOM TYSON EXP 202","Panel",1,5700.0,"4053294000026041886"],
["ES06P0617","ESTRUCTURA TOPX 6 PANELES VILLA KANGA EXPANS","Panel",1,5400.0,"4053294000022833826"],
["ES60P00594","ESTRUCTURA TOPX 60 PANELES CASA KARINA","Panel",1,73900.0,"4053294000023043418"],
["ES60P0374","ESTRUCTURA TOPX 60 PANELES CHILENO RE 16 EXP","Panel",1,49600.0,"4053294000016631199"],
["ES60P0831","ESTRUCTURA TOPX 60 PANELES COSTA PALMAS BFYV","Panel",1,54600.0,"4053294000026761435"],
["ES60P1130","ESTRUCTURA TOPX 60 PANELES MIGALOO CASA 8 CA","Panel",1,36300.0,"4053294000020375065"],
["ES60P0246","ESTRUCTURA TOPX 60 PANELES QUERENCIA LA VIST","Panel",1,78600.0,"4053294000015262536"],
["ES60P0414","ESTRUCTURA TOPX 60 PANELES QUERENCIA MONTAÑA","Panel",1,66500.0,"4053294000017230018"],
["ES60P083P1","ESTRUCTURA TOPX 60 PANELES SEAS THE DAY P1","Panel",1,83900.0,"4053294000013201704"],
["ES61P00225","ESTRUCTURA TOPX 61 PANELES CHILENO EV33","Panel",1,60500.0,"4053294000012577444"],
["ES61P083P2","ESTRUCTURA TOPX 61 PANELES SEAS THE DAY P2","Panel",1,78300.0,"4053294000015021401"],
["ES62P0530","ESTRUCTURA TOPX 62 PANELES CHILENO EV28","Panel",1,79400.0,"4053294000029137177"],
["ES65P0215","ESTRUCTURA TOPX 65 PANELES DIAMANTE LE 04","Panel",1,100400.0,"4053294000016691278"],
["ES67PD61P1","ESTRUCTURA TOPX 67 PANELES DANZANTE 61 P1","Panel",1,37900.0,"4053294000006580861"],
["ES67PD61P2","ESTRUCTURA TOPX 67 PANELES DANZANTE 61 P2","Panel",1,37900.0,"4053294000006449001"],
["ES68P00217","ESTRUCTURA TOPX 68 PANELES REMANSO 14","Panel",2,83700.0,"4053294000007858073"],
["ES7PC1189","ESTRUCTURA TOPX 7 PANELES CAMPESTRE II 89","Panel",1,8800.0,"4053294000005366503"],
["ES7PKW","ESTRUCTURA TOPX 7 PANELES KARL WALSH","Panel",0,0,"4053294000004668581"],
["ES70PCJONES","ESTRUCTURA TOPX 70 PANELES CASA JONES","Panel",1,80600.0,"4053294000005995447"],
["ES70PQM19P2","ESTRUCTURA TOPX 70 PANELES QUERENCIA MONTAÑA","Panel",1,55200.0,"4053294000003724001"],
["ES75PCHPH5","ESTRUCTURA TOPX 75 PANELES CHILENO PH5","Panel",1,84200.0,"4053294000005640547"],
["ES79P0625","ESTRUCTURA TOPX 79 PANELES CHILENO BAY MOUNT","Panel",1,87450.0,"4053294000022476528"],
["ES79P0626","ESTRUCTURA TOPX 79 PANELES CHILENO BAY MOUNT","Panel",1,87450.0,"4053294000022476581"],
["ES79P0627","ESTRUCTURA TOPX 79 PANELES CHILENO BAY MOUNT","Panel",1,95500.0,"4053294000022667522"],
["ES79P0628","ESTRUCTURA TOPX 79 PANELES CHILENO BAY MOUNT","Panel",1,95500.0,"4053294000022667575"],
["ES8P00137","ESTRUCTURA TOPX 8 PANELES INGRID MIMIYA","Panel",1,11900.0,"4053294000012577562"],
["ES8P0618","ESTRUCTURA TOPX 8 PANELES PUERTO CORTES COLI","Panel",1,12400.0,"4053294000023466644"],
["ES8P0716","ESTRUCTURA TOPX 8 PANELES REMANSO 5","Panel",1,11950.0,"4053294000027895761"],
["ES80PCETP2","ESTRUCTURA TOPX 80 PANELES CASA DEL ESTE P2","Panel",1,82500.0,"4053294000006178053"],
["ES80PCHV210P2","ESTRUCTURA TOPX 80 PANELES CHILENO HV 210 P2","Panel",1,42700.0,"4053294000005591119"],
["ES80P0796","ESTRUCTURA TOPX 80 PANELES COSTA PALMAS OVV ","Panel",1,79900.0,"4053294000029302848"],
["ES86P0750","ESTRUCTURA TOPX 86 PANELES COSTA PALMAS BCC ","Panel",1,81300.0,"4053294000026555145"],
["ES88P0460","ESTRUCTURA TOPX 88 PANELES CHILENO BEACH CAS","Panel",1,80700.0,"4053294000019088051"],
["ES88P0376","ESTRUCTURA TOPX 88 PANELES CHILENO BEACH CAS","Panel",1,82100.0,"4053294000017754215"],
["ES88P0659","ESTRUCTURA TOPX 88 PANELES DIAMANTE CARDONAL","Panel",1,120500.0,"4053294000025140242"],
["ES89P00117","ESTRUCTURA TOPX 89 PANELES CABO DEL SOL RIVE","Panel",1,117200.0,"4053294000014177970"],
["ES9PKSE24","ESTRUCTURA TOPX 9 PANELES KATHY SHERRY EXP 2","Panel",1,9350.0,"4053294000003783086"],
["ES91P0591","ESTRUCTURA TOPX 91 PANELES CHILENO RE 21","Panel",1,106200.0,"4053294000021524188"],
["ES93P0539","ESTRUCTURA TOPX 93 PANELES CHILENO CC4","Panel",1,90900.0,"4053294000021820049"],
["ES96P0660","ESTRUCTURA TOPX 96 PANELES COSTA PALMAS BFV ","Panel",1,26506.9,"4053294000022833744"],
["ES97P0757","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,113450.0,"4053294000025033070"],
["ES97P0758","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,113450.0,"4053294000025033113"],
["ES97P0759","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,110650.0,"4053294000025919045"],
["ES97P0760","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,110650.0,"4053294000025919098"],
["ES97P0768","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,114850.0,"4053294000027141098"],
["ES97P0769","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,114850.0,"4053294000027141141"],
["ES97P0770","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,114850.0,"4053294000027141271"],
["ES97P0771","ESTRUCTURA TOPX 97 PANELES CHILENO BAY MOUNT","Panel",1,114850.0,"4053294000027141324"],
["FFV20","ETIQ. FUENTE DE ENERGIA FOTOVOLTAICA","Otro",0,0,"4053294000004172244"],
["ETIQMX","ETIQ. KIT MX RETRO","Otro",3,0.0,"4053294000004544074"],
["AP7704","EXTENSION ALUMINIO DE 1.8 A 3.6 MTS","Otro",1,784.81,"4053294000025290256"],
["TOWP05FMT","EXTENSION CON PUNTA METAL 1.52 MTS","Otro",2,218.1,"4053294000020685232"],
["160565","EXTENSION DE FIBRA DE VIDRIO 7.2 MTS","Otro",0,0,"4053294000013644356"],
["WA850RE","EXTENSOR DE RANGO UNIVERSAL TL-WA850RE","Otro",73,222.88,"4053294000003583902"],
["AP9201","FELPA DE BORREGO 1 1/4","Otro",2,250.34,"4053294000025290225"],
["CSRFCA4150","FIBRACINTA CMM AUTO ADHERIBLE 4X150","Otro",52,95.76,"4053294000008195262"],
["AHF3F4P221A","FILTRO ACTIVO HARMONICO AHF 3F 4P 220V 100A","Otro",2,254136.51,"4053294000027213216"],
["330373630","FILTRO DE ACEITE 330373630","Otro",2,484.35,"4053294000013316593"],
["A050X362","FILTRO DE ACEITE CUMMINS A050X362","Otro",2,309.0,"4053294000019610009"],
["0D5419","FILTRO DE ACEITE GENERAC 0D5419","Otro",2,570.0,"4053294000014399128"],
["005917","FILTRO DE ACEITE GENERAC A0000","Otro",4,699.0,"4053294000004981987"],
["GM101269","FILTRO DE ACEITE GM101269","Otro",8,324.22,"4053294000013316693"],
["06432100","FILTRO DE ACEITE KIRLOSKAR PARA GENERADOR 80","Otro",1,525.17,"4053294000029811151"],
["2505319","FILTRO DE ACEITE PARA GENERADOR 14RES RESA","Otro",2,293.77,"4053294000029811367"],
["5208004","FILTRO DE ACEITE PARA GENERADOR 20RCA RESA R","Otro",10,344.68,"4053294000029811313"],
["GM102259","FILTRO DE ACEITE PARA GENERADOR KG40","Otro",4,668.01,"4053294000029811205"],
["GM151349","FILTRO DE ACEITE PARA GENERADOR KG60","Otro",4,882.27,"4053294000029811259"],
["FAGK80W","FILTRO DE ACEITE PARA GENERADOR KIRLOSKAR 80","Otro",4,850.97,"4053294000023566582"],
["253107","FILTRO DE AIRE 253107","Otro",8,731.16,"4053294000013316668"],
["30801047801","FILTRO DE AIRE 30801047801","Otro",2,1076.33,"4053294000013316643"],
["A051A078","FILTRO DE AIRE CUMMINS A051A078","Otro",2,500.0,"4053294000019610040"],
["002358","FILTRO DE AIRE GENERAC 0C8127","Otro",1,700.0,"4053294000004992127"],
["005918","FILTRO DE AIRE GENERAC A000008","Otro",4,1520.0,"4053294000004992008"],
["004405","FILTRO DE AIRE GENERAC PA3","Otro",1,2589.0,"4053294000020256074"],
["06770800","FILTRO DE AIRE KIRLOSKAR PARA GENERADOR 80WS","Otro",1,1312.85,"4053294000029811169"],
["1228001","FILTRO DE AIRE PARA GENERADOR 14RES RESA","Otro",2,685.46,"4053294000029811349"],
["6201308","FILTRO DE AIRE PARA GENERADOR 20RCA RESA RES","Otro",10,804.25,"4053294000029811295"],
["20925","FILTRO DE AIRE PARA GENERADOR CUMMINS 13GSBA","Otro",1,679.01,"4053294000022226283"],
["2582107","FILTRO DE AIRE PARA GENERADOR KG40","Otro",4,1558.69,"4053294000029811187"],
["283607","FILTRO DE AIRE PARA GENERADOR KG60","Otro",4,2058.64,"4053294000029811241"],
["3H110200","FILTRO DE COMBUSTIBLE MICRO KIRLOSKAR PARA G","Otro",1,1050.17,"4053294000029811115"],
["3H120100","FILTRO DE COMBUSTIBLE PRE KIRLOSKAR PARA GEN","Otro",2,787.67,"4053294000029811097"],
["FCGK80W","FILTRO DE COMBUSTIBLE PRIMARIO PARA GENERADO","Otro",3,631.67,"4053294000023566520"],
["330370475","FILTRO DE GASOLINA 330370475","Otro",2,837.14,"4053294000013316618"],
["QLCF2503P","FILTRO DE LINEA ELECTRICA Q-LCF-250-3P","Otro",0,0,"4053294000015524139"],
["343304","FILTRO GASOLINA 343304","Otro",8,3682.96,"4053294000013316743"],
["55255","FONDO ANTICORROSIVO NOXID 5525-5 GALON","Otro",2,925.71,"4053294000021962270"],
["NC44S","FRENTE NC44S SOBREPONER","Otro",1,3618.48,"4053294000002577914"],
["NC50S","FRENTE NC50S SOBREPONER","Otro",1,4849.16,"4053294000016868079"],
["NC62VS","FRENTE NC62VS SOBREPONER","Otro",1,4913.59,"4053294000003583940"],
["QOC16US","FRENTE QOC16US SOBREPONER","Otro",1,596.82,"4053294000002583372"],
["QOC24US","FRENTE QOC24US SOBREPONER","Otro",1,672.9,"4053294000003583959"],
["QOC30US","FRENTE QOC30US SOBREPONER","Otro",2,978.6,"4053294000003583978"],
["FBUSNEG","FRONIUS BUSBAR DC NEGATIVO","Otro",57,428.52,"4053294000006287519"],
["FBUSPOS","FRONIUS BUSBAR DC POSITIVO","Otro",36,383.93,"4053294000006287540"],
["FDMR2BOX","FRONIUS DATAMANAGER 2.0 BOX WLAN","Otro",1,5120.5,"4053294000006937127"],
["FDMR2W","FRONIUS DATAMANAGER 2.0 WLAN","Otro",27,4871.94,"4053294000002577935"],
["FDMR2IG","FRONIUS DATAMANAGER 2.0 WLAN IG","Otro",1,5120.5,"4053294000006931621"],
["FSMWR","FRONIUS SMART METER WR 100-600V-3","Otro",65,5819.67,"4053294000002577954"],
["EDR12024","FUENTE DE PODER EDR-120-24 MEANWELL 24VDC 5A","Otro",14,942.46,"4053294000005120001"],
["EDR15024","FUENTE DE PODER EDR-150-24 MEANWELL 24VDC 5A","Otro",23,804.06,"4053294000029549246"],
["NDR12024","FUENTE DE PODER NDR-120-24 MEANWELL 24VDC 5A","Otro",9,839.41,"4053294000028716541"],
["SPFJ100","FUSIBLE 100A 1000V LITTELFUSE SPFJ100","Otro",1,10910.35,"4053294000026969590"],
["F101000","FUSIBLE 10A 1000VDC","Otro",46,44.0,"4053294000002577975"],
["F151000","FUSIBLE 15A 1000VDC","Otro",64,61.56,"4053294000002577994"],
["F15600","FUSIBLE 15A 600VDC","Otro",9,86.87,"4053294000002578013"],
["F11000","FUSIBLE 1A 1000VDC","Otro",28,159.32,"4053294000002578032"],
["F201000","FUSIBLE 20A 1000VDC","Otro",25,30.18,"4053294000002578051"],
["F2011038","FUSIBLE 20A 1000VDC 10X38MM","Otro",48,98.0,"4053294000021356232"],
["F30220","FUSIBLE 30A 220VAC","Otro",30,60.0,"4053294000002578089"],
["F60220","FUSIBLE 60A 220VAC","Otro",6,170.0,"4053294000002578108"],
["HP15M15","FUSIBLE MERSEN 15A 1500VDC I.R. 50KA HP15M15","Otro",10,350.0,"4053294000004142297"],
["HP15M25","FUSIBLE MERSEN 25A 1500VDC I.R. 50KA HP15M25","Otro",5,350.0,"4053294000004172001"],
["G25319341","GABINETE 253X193X41 MM","Otro",1,850.0,"4053294000006621131"],
["GA302514","GABINETE ARGOS 30X25X14 CMS PARA INTERPERIE","Otro",1,1200.0,"4053294000006542432"],
["GCA502L","GABINETE DE CONEXION 2F 50A CA GCA-50-2L","Otro",7,1082.93,"4053294000002578129"],
["GCA802L","GABINETE DE CONEXION 2F 80A CA GCA-80-2L","Otro",2,1434.46,"4053294000002578148"],
["GCA403F","GABINETE DE CONEXION 3F 40A GCA-40-3F","Otro",1,2332.3,"4053294000003981606"],
["AGGCC","GABINETE DE CONEXION DE GENERADOR AGETO","Otro",2,109176.7,"4053294000004573397"],
["GP251911","GABINETE DE POLIMERO 25X19X11 CMS","Otro",0,0,"4053294000004668552"],
["GP302514","GABINETE DE POLIMERO 30X25X14 CMS","Otro",1,1250.0,"4053294000004142248"],
["GP403020","GABINETE DE POLIMERO 40X30X20 CMS","Otro",1,2200.0,"4053294000005366591"],
["LSPINT","GABINETE LSP INTERIOR","Otro",7,2200.0,"4053294000003745279"],
["GB10010030","GABINETE METALICO 100X100X30 CMS","Otro",6,10500.0,"4053294000003584092"],
["CRN106300M","GABINETE METALICO 100X60X30 CMS CRN106300-M","Otro",2,8350.0,"4053294000003584111"],
["CRN108300M","GABINETE METALICO 100X80X30 CMS CRN108300-M","Otro",53,6341.51,"4053294000003584130"],
["GB12010030","GABINETE METALICO 120X100X30 CMS","Otro",3,15850.0,"4053294000028426540"],
["GM252015","GABINETE METALICO 25X20X15 CMS","Otro",1,1500.0,"4053294000026181425"],
["GM302515","GABINETE METALICO 30X25X15 CMS","Otro",2,1850.0,"4053294000029715108"],
["GM303020","GABINETE METALICO 30X30X20 CMS","Otro",2,1800.0,"4053294000029438005"],
["GM403020","GABINETE METALICO 40X30X20 CMS","Otro",8,2087.5,"4053294000003584187"],
["CRN43200M","GABINETE METALICO 40X30X20 CMS CRN43200-M","Otro",4,3262.5,"4053294000003584206"],
["GM404020","GABINETE METALICO 40X40X20 CMS","Otro",13,2203.85,"4053294000015010567"],
["GM504020","GABINETE METALICO 50X40X20 CMS","Otro",4,1956.69,"4053294000003584225"],
["CRN54200M","GABINETE METALICO 50X40X20 CMS CRN54200-M","Otro",18,2510.83,"4053294000003584244"],
["CRN54250M","GABINETE METALICO 50X40X25 CMS CRN54250-M","Otro",11,3358.95,"4053294000003584263"],
["GM505025","GABINETE METALICO 50X50X25 CMS","Otro",4,3400.0,"4053294000003584282"],
["CRN64200M","GABINETE METALICO 60X40X20 CMS CRN64200-M","Otro",3,3550.0,"4053294000006178124"],
["G4A604025","GABINETE METALICO 60X40X25 CMS","Otro",3,3336.76,"4053294000015524974"],
["CRN64250M","GABINETE METALICO 60X40X25 CMS CRN64250-M","Otro",1,3800.0,"4053294000004334146"],
["CRN65200M","GABINETE METALICO 60X50X20 CMS CRN65200M","Otro",2,4100.0,"4053294000006723020"],
["CRN605025","GABINETE METALICO 60X50X25 CMS","Otro",3,4466.67,"4053294000022834000"],
["GM606025","GABINETE METALICO 60X60X25 CMS","Otro",2,4425.0,"4053294000015010631"],
["GM606030","GABINETE METALICO 60X60X30 CMS","Otro",4,4575.0,"4053294000025140283"],
["CRN68300","GABINETE METALICO 60X80X30 CMS","Otro",3,6400.0,"4053294000029009147"],
["GM705025","GABINETE METALICO 70X50X25 CMS","Otro",3,4500.0,"4053294000003584320"],
["CRN75250M","GABINETE METALICO 70X50X25 CMS CRN75250-M","Otro",6,6750.0,"4053294000003584339"],
["GM806025","GABINETE METALICO 80X60X25 CMS","Otro",7,4157.29,"4053294000003584358"],
["CRN86250M","GABINETE METALICO 80X60X25 CMS CRN86250-M","Otro",5,5000.0,"4053294000003920001"],
["GM806030","GABINETE METALICO 80X60X30 CMS","Otro",16,4576.07,"4053294000003584054"],
["BAWGM88300PM","GABINETE METALICO 80X80X30 CMS BAWGM88300PM","Otro",2,6300.0,"4053294000016460154"],
["CRN88300M","GABINETE METALICO 80X80X30 CMS CRN88300-M","Otro",2,8400.0,"4053294000003856971"],
["GME302520","GABINETE METALICO EXTERIOR 30X25X20 CMS","Otro",1,1250.0,"4053294000006358063"],
["NSYCRN325200","GABINETE METALICO EXTERIOR 30x25x20CM NSYCRN","Otro",2,1850.0,"4053294000016410800"],
["GME608030","GABINETE METALICO EXTERIOR 60X80X30 CMS","Otro",2,4600.0,"4053294000015221093"],
["NSYCRN54250","GABINETE METALICO INTERIOR 50X40X25CM NSYCRN","Otro",5,3260.0,"4053294000007998153"],
["NSYCRN65250","GABINETE METALICO INTERIOR 600x500x250MM NSY","Otro",2,4200.0,"4053294000003584377"],
["SRN6425K","GABINETE METALICO INTERIOR 60X40X25 CMS","Otro",2,3653.0,"4053294000014025309"],
["NSYCRN75250M","GABINETE METALICO INTERIOR 70x50x25CM NSYCRN","Otro",2,4950.0,"4053294000006505234"],
["BAWGM86250PM","GABINETE METALICO INTERIOR 800x600x250MM BAW","Otro",1,4500.0,"4053294000003744646"],
["GMN3RAHF","GABINETE METALICO NEMA 3R PARA FILTRO ACTIVO","Otro",1,52422.6,"4053294000027213247"],
["GB303020","GABINETE METALICO NEMA 4 30X30X20","Otro",2,1825.0,"4053294000002578167"],
["NLGENEMA3","GABINETE METALICO PARA EXTERIOR NEMA 3R","Otro",1,34800.0,"4053294000004412470"],
["LSPEXT","GABINETE NEMA 3R LSP EXTERIOR","Otro",2,4500.0,"4053294000003744907"],
["G302520","GABINETE SCHNEIDER 30X25X20 CMS PARA INTERPE","Otro",1,14025.0,"4053294000002578224"],
["G403020","GABINETE SCHNEIDER 40X30X20 CMS PARA INTERPE","Otro",2,1100.5,"4053294000002578243"],
["G505025","GABINETE SCHNEIDER 50X50X25 CMS PARA INTERPE","Otro",1,4500.0,"4053294000002578281"],
["G604020","GABINETE SCHNEIDER 60X40X20 CMS PARA INTERPE","Otro",1,5268.0,"4053294000002578300"],
["244230141","GABINETE TABLEPLAST 244X230X141 MM PARA INTE","Otro",1,1200.0,"4053294000005914545"],
["D2253022","GABINETE TIPO DUCTO ANCHO 22 X LARGO 225 X A","Otro",1,10300.0,"4053294000003584415"],
["D2510525","GABINETE TIPO DUCTO ANCHO 25 X LARGO 105 X A","Otro",1,5900.0,"4053294000003584434"],
["D2511425","GABINETE TIPO DUCTO ANCHO 25 X LARGO 114 X A","Otro",1,6100.0,"4053294000003584453"],
["D2518725","GABINETE TIPO DUCTO ANCHO 25 X LARGO 187 X A","Otro",1,11650.0,"4053294000005307377"],
["D255025","GABINETE TIPO DUCTO ANCHO 25 X LARGO 50 X AL","Otro",2,5400.0,"4053294000005391102"],
["D3012030","GABINETE TIPO DUCTO ANCHO 30 X LARGO 120 X A","Otro",1,11450.0,"4053294000005738001"],
["D3016330","GABINETE TIPO DUCTO ANCHO 30 X LARGO 163 X A","Otro",1,13500.0,"4053294000007037726"],
["D3016930","GABINETE TIPO DUCTO ANCHO 30 X LARGO 169 X A","Otro",0,0,"4053294000006878064"],
["D3018230","GABINETE TIPO DUCTO ANCHO 30 X LARGO 182 X A","Otro",1,10700.0,"4053294000003831239"],
["D2203030","GABINETE TIPO DUCTO ANCHO 30 X LARGO 220 X A","Otro",1,14500.0,"4053294000003584510"],
["D3025730","GABINETE TIPO DUCTO ANCHO 30 X LARGO 257 X A","Otro",1,15400.0,"4053294000006372353"],
["D3030030","GABINETE TIPO DUCTO ANCHO 30 X LARGO 300 X A","Otro",1,16800.0,"4053294000006449401"],
["D3031530","GABINETE TIPO DUCTO ANCHO 30 X LARGO 315 X A","Otro",1,17300.0,"4053294000006449325"],
["D304625","GABINETE TIPO DUCTO ANCHO 30 X LARGO 46 X AL","Otro",2,5300.0,"4053294000003584548"],
["D305030","GABINETE TIPO DUCTO ANCHO 30 X LARGO 50 X AL","Otro",1,5200.0,"4053294000016050842"],
["D257730","GABINETE TIPO DUCTO ANCHO 30 X LARGO 77 X AL","Otro",1,5200.0,"4053294000003584586"],
["DL2515273","GABINETE TIPO DUCTO ESCUADRA ANCHO 25 X LARG","Otro",0,0,"4053294000005413089"],
["DL30224127","GABINETE TIPO DUCTO ESCUADRA ANCHO 30 X LARG","Otro",1,21013.0,"4053294000006216450"],
["DI252225","GABINETE TIPO DUCTO INOX ANCHO 25 X LARGO 22","Otro",1,43600.0,"4053294000022810924"],
["865106001","GENERADOR AUTOMATICO PARA XW+ Y SD","Otro",10,2311.49,"4053294000002578359"],
["KLR28LA","GENERADOR DE AGUA POTABLE ATMOSFERICA KLR-28","Otro",1,28616.92,"4053294000009052855"],
["GENBG45KW","GENERADOR GENERAC BIFASICA RG45KW","Otro",1,335872.09,"4053294000026069082"],
["GENRG60KW","GENERADOR GENERAC RG06024","Otro",1,525342.56,"4053294000007730611"],
["GENRG48KW","GENERADOR GENERAC RG48KW","Otro",1,359708.76,"4053294000003584605"],
["GENKK16U","GENERADOR KOHLER K16U","Otro",1,1.0,"4053294000003639001"],
["GENKK30U","GENERADOR KOHLER K30U","Otro",1,1.0,"4053294000003744350"],
["G14RCA1F","GENERADOR MONOFASICO KOHLER 14RCA 1F","Otro",2,100960.5,"4053294000007011015"],
["G20RCA1F","GENERADOR MONOFASICO KOHLER 20RCA 1F","Otro",16,103593.09,"4053294000003584624"],
["GENKG402F","GENERADOR MONOFASICO KOHLER KG40","Otro",3,389528.81,"4053294000004243005"],
["G80WS603F","GENERADOR TRIFASICO KIRLOSKAR 64KW 3F 80WS60","Otro",0,0,"4053294000019930016"],
["G20RCA3F","GENERADOR TRIFASICO KOHLER 20RCA 3F","Otro",2,121600.6,"4053294000002417065"],
["G26RCA3F","GENERADOR TRIFASICO KOHLER 26RCA 3F","Otro",3,132809.28,"4053294000022988036"],
["GENKG603F","GENERADOR TRIFASICO KOHLER KG60","Otro",4,517158.13,"4053294000004573702"],
["8650335","GESTION ENERGETICA INSIGHT FACILITY 865-0335","Otro",7,10555.75,"4053294000003584681"],
["GM81265","GOBERNADOR ASAMBLEA ELECTRONICA KOHLER","Otro",1,2001.24,"4053294000002578416"],
["GRAPA","GRAPA CURVA 10MM BLANCA","Otro",0,0,"4053294000005717612"],
["GIEST001","GRAPA INTERMEDIA PARA ESTRUCTURA","Otro",1707,10.53,"4053294000002578435"],
["GOEST001","GRAPA ORILLA PARA ESTRUCTURA","Otro",1904,11.12,"4053294000002578454"],
["GRASAANT","GRASA ANTIOXIDANTE","Otro",51,267.86,"4053294000002578473"],
["GRIFA","GRIFA DE 2 BOCAS","Otro",1,181.3,"4053294000006012748"],
["865115501","HERRAMIENTA DE CONFIGURACION CONEXT","Otro",1,8087.75,"4053294000002578492"],
["QDISC10","HERRAMIENTA DE DESCONEXION DE CABLES Q-DISC-","Otro",4,51.68,"4053294000002578511"],
["HDCMC4","HERRAMIENTA DE DESCONEXION PARA CONECTOR MC4","Otro",0,0,"4053294000005035011"],
["QDDISC10","HERRAMIENTA DESCONECTADORA ENPHASE QD-DISC-1","Otro",1,81.42,"4053294000028076531"],
["HB0000","HIDROMETRO PARA BATERIAS","Batería",5,317.56,"4053294000002578530"],
["HJSEGFIN","HOJA DE SEGUETA FINA","Otro",201,23.48,"4053294000002578549"],
["HUB10","HUB 10 PUERTOS OUTBACK HUB10.3","Otro",4,2429.47,"4053294000002578587"],
["H48100R","HUB PARA E-BOX PYTES 48100R","Batería",11,1971.79,"4053294000006043185"],
["HN2OE001","HULE NEOPRENO DOS OJILLOS PARA ESTRUCTURA","Otro",2120,14.7,"4053294000002578606"],
["HN1OE001","HULE NEOPRENO UN OJILLO PARA ESTRUCTURA","Otro",528,5.0,"4053294000002578625"],
["IMPERCUB","IMPERMEABILIZANTE BLANCO CUBETA","Otro",12,2249.33,"4053294000005687074"],
["FIMA5CUB","IMPERMEABILIZANTE BLANCO CUBETA A5 FESTER","Otro",27,1724.08,"4053294000020685451"],
["FIV550CU","IMPERMEABILIZANTE BLANCO CUBETA VAPORTITE 55","Otro",1,2212.76,"4053294000026029004"],
["IMPERBLA","IMPERMEABILIZANTE BLANCO GALON","Otro",88,535.45,"4053294000002578644"],
["NQ442L2C","INTERIOR 42P 225A 3F 4H NQ442L2C","Otro",1,9541.25,"4053294000019855230"],
["NQ442L4C","INTERIOR 42P 400A 3F 4H NQ442L4C","Otro",1,13656.25,"4053294000003584719"],
["NQ304L225S","INTERIOR PARA TABLERO 30P 225A 3F 4H","Otro",1,13656.25,"4053294000002578663"],
["NQ430L2C","INTERIOR PARA TABLERO 30P 225A 3F 4H NQ430L2","Otro",2,8000.0,"4053294000003584738"],
["NF430L2C","INTERIOR PARA TABLERO 30P 250A 3F 4H NF430L2","Otro",1,10040.92,"4053294000016868038"],
["ABBXT1C1603P","INTERRUPTOR ABB TMAX XT1C 160 3P XT1C 160 TM","Otro",4,3030.0,"4053294000003745057"],
["ABBXT1C63A","INTERRUPTOR ABB XT1C 63A 1SDA067395R1","Otro",12,1601.33,"4053294000003584759"],
["IS230MON","INTERRUPTOR DE SEGURIDAD 2P 30A MONOFASICO","Otro",0,0,"4053294000002578701"],
["IS230N3R","INTERRUPTOR DE SEGURIDAD 2P 30A NEMA 3R","Otro",2,3518.83,"4053294000002578720"],
["INTSE2PX40AM","INTERRUPTOR DE SEGURIDAD 2P 40A MONOFASICO","Otro",2,3825.0,"4053294000015603929"],
["IS250MON","INTERRUPTOR DE SEGURIDAD 2P 50A MONOFASICO","Otro",1,3900.0,"4053294000018534389"],
["INTSE2PX60AM","INTERRUPTOR DE SEGURIDAD 2P 60A MONOFASICO","Otro",13,3880.77,"4053294000003584797"],
["INTSE2PX80AM","INTERRUPTOR DE SEGURIDAD 2P 80A MONOFASICO","Otro",3,9933.33,"4053294000015262406"],
["IS3100MO","INTERRUPTOR DE SEGURIDAD 3P 100A MONOFASICO","Otro",1,7055.0,"4053294000002578739"],
["INTSE3PX30A","INTERRUPTOR DE SEGURIDAD 3P 30A","Otro",2,3400.0,"4053294000003584835"],
["IS3P30220","INTERRUPTOR DE SEGURIDAD 3P 30A 220V","Otro",2,5227.5,"4053294000002578758"],
["IS340TRI","INTERRUPTOR DE SEGURIDAD 3P 40A TRIFASICO","Otro",2,4900.0,"4053294000015659856"],
["INTSE3PX60A","INTERRUPTOR DE SEGURIDAD 3P 60A CON SUPRESOR","Otro",5,3360.2,"4053294000003874329"],
["D322NRB","INTERRUPTOR DE SEGURIDAD 3P 60A NEMA 3R D322","Otro",3,8993.2,"4053294000027992295"],
["IS360TRI","INTERRUPTOR DE SEGURIDAD 3P 60A TRIFASICO","Otro",9,4284.1,"4053294000002578777"],
["INTSE3PX60AN3R","INTERRUPTOR DE SEGURIDAD 3P 60A TRIFASICO NE","Otro",2,10800.0,"4053294000003744683"],
["DU222RB","INTERRUPTOR DE SEGURIDAD SIN PORTA FUSIBLE 2","Otro",2,3375.0,"4053294000003744720"],
["RTSN200G3","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA GENE","Otro",2,18014.71,"4053294000002578796"],
["RXSC200A3","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA GENE","Otro",1,9455.86,"4053294000026069135"],
["KSSAFNA0150S","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA KOHL","Otro",1,43906.9,"4053294000004243024"],
["ARTA0150S","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA KOHL","Otro",1,22950.0,"4053294000002578815"],
["JCTC0100A","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA KOHL","Otro",0,0,"4053294000002417084"],
["JFNC0100","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA KOHL","Otro",10,8950.62,"4053294000002578853"],
["JFNC0200A","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA KOHL","Otro",0,0,"4053294000003584778"],
["JFNC0400A","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA KOHL","Otro",1,40527.59,"4053294000022181748"],
["MTC100","INTERRUPTOR DE TRANSFERENCIA AUTOMATICA MTC1","Otro",1,24263.56,"4053294000022988077"],
["ID100050","INTERRUPTOR DESCONECTADOR 1000VDC 50A","Otro",7,1600.0,"4053294000004444031"],
["ID1200160","INTERRUPTOR DESCONECTADOR 1200V 160A MCCB","Otro",0,0,"4053294000002578891"],
["ID120032","INTERRUPTOR DESCONECTADOR 1200VDC 32A","Otro",0,0,"4053294000002578910"],
["ID60045","INTERRUPTOR DESCONECTADOR 600VDC 45A DC","Otro",2,1100.0,"4053294000002578929"],
["ID60050","INTERRUPTOR DESCONECTADOR 600VDC 50A DC","Otro",0,0,"4053294000014814805"],
["INTD2PX32A","INTERRUPTOR DISYUNTOR 2P 32A 1000VDC","Otro",3,1000.0,"4053294000005587153"],
["8651080","INTERRUPTOR ELECTRICO SCHNEIDER 100A 125VDC","Otro",6,627.64,"4053294000002578948"],
["MCBS800","INTERRUPTOR MCB S800 2P S PV 32A 800V DC","Otro",2,2091.0,"4053294000002578967"],
["EDB34040","INTERRUPTOR MINI ATORNILLABLE 3PX40A EDB3404","Otro",5,2763.5,"4053294000016868168"],
["EDB34090","INTERRUPTOR MINI ATORNILLABLE 3PX90A EDB3409","Otro",1,3841.85,"4053294000027539011"],
["INTSE2PX60AMN3R","INTERRUPTOR SEGURIDAD 2P 60A NEMA 3R","Otro",5,5250.2,"4053294000003584816"],
["QO115","INTERRUPTOR TERMOMAGNETICO 1PX15A QO115","Otro",25,149.05,"4053294000002578986"],
["QOU115","INTERRUPTOR TERMOMAGNETICO 1PX15A QOU115","Otro",3,1166.1,"4053294000002579005"],
["QO120","INTERRUPTOR TERMOMAGNETICO 1PX20A QO120","Otro",18,152.06,"4053294000002579043"],
["QO130","INTERRUPTOR TERMOMAGNETICO 1PX30A QO130","Otro",4,200.67,"4053294000002579062"],
["QO140","INTERRUPTOR TERMOMAGNETICO 1PX40A QO140","Otro",1,180.0,"4053294000002579081"],
["QO150","INTERRUPTOR TERMOMAGNETICO 1PX50A QO150","Otro",2,180.0,"4053294000002579100"],
["QO160","INTERRUPTOR TERMOMAGNETICO 1PX60A QO160","Otro",2,180.0,"4053294000002579119"],
["QO170","INTERRUPTOR TERMOMAGNETICO 1PX70A QO170","Otro",1,180.0,"4053294000002579138"],
["HDL26100","INTERRUPTOR TERMOMAGNETICO 2PX100A HDL26100","Otro",7,5365.35,"4053294000022676448"],
["QO2100","INTERRUPTOR TERMOMAGNETICO 2PX100A QO2100","Otro",10,1300.08,"4053294000002579157"],
["QO2125","INTERRUPTOR TERMOMAGNETICO 2PX125A QO2125","Otro",4,2936.99,"4053294000002579176"],
["JDL26150","INTERRUPTOR TERMOMAGNETICO 2PX150A JDL26150","Otro",1,15330.2,"4053294000026778154"],
["QO215","INTERRUPTOR TERMOMAGNETICO 2PX15A QO215","Otro",25,437.99,"4053294000002579195"],
["JDL26200","INTERRUPTOR TERMOMAGNETICO 2PX200A JDL26200","Otro",8,14347.77,"4053294000006907051"],
["QO220","INTERRUPTOR TERMOMAGNETICO 2PX20A QO220","Otro",3,563.85,"4053294000014988230"],
["QO230","INTERRUPTOR TERMOMAGNETICO 2PX30A QO230","Otro",7,471.28,"4053294000002579214"],
["QO240","INTERRUPTOR TERMOMAGNETICO 2PX40A QO240","Otro",7,398.26,"4053294000002579233"],
["QOU240","INTERRUPTOR TERMOMAGNETICO 2PX40A QOU240","Otro",3,539.0,"4053294000003744757"],
["QO250","INTERRUPTOR TERMOMAGNETICO 2PX50A QO250","Otro",7,398.83,"4053294000002579252"],
["QO260","INTERRUPTOR TERMOMAGNETICO 2PX60A QO260","Otro",44,441.44,"4053294000002579271"],
["QOU260","INTERRUPTOR TERMOMAGNETICO 2PX60A QOU260","Otro",8,1787.61,"4053294000002579290"],
["QO270","INTERRUPTOR TERMOMAGNETICO 2PX70A QO270","Otro",3,1143.52,"4053294000002579309"],
["QOU270","INTERRUPTOR TERMOMAGNETICO 2PX70A QOU270","Otro",3,1787.61,"4053294000002579328"],
["HDL26080","INTERRUPTOR TERMOMAGNETICO 2PX80A HDL26080","Otro",6,6011.92,"4053294000022676501"],
["QO280","INTERRUPTOR TERMOMAGNETICO 2PX80A QO280","Otro",15,899.32,"4053294000003584873"],
["HDL36100","INTERRUPTOR TERMOMAGNETICO 3PX100A HDL36100","Otro",6,6047.55,"4053294000022309167"],
["QO3100","INTERRUPTOR TERMOMAGNETICO 3PX100A QO3100","Otro",12,1821.64,"4053294000002579347"],
["HDL36125","INTERRUPTOR TERMOMAGNETICO 3PX125A HDL36125","Otro",19,8838.71,"4053294000006449276"],
["JDL36150","INTERRUPTOR TERMOMAGNETICO 3PX150A JDL36150","Otro",21,14955.34,"4053294000005688546"],
["HDL36015","INTERRUPTOR TERMOMAGNETICO 3PX15A HDL36015","Otro",1,6200.0,"4053294000016943570"],
["QO315","INTERRUPTOR TERMOMAGNETICO 3PX15A QO315","Otro",19,1241.38,"4053294000002579366"],
["JDL36175","INTERRUPTOR TERMOMAGNETICO 3PX175A JDL36175","Otro",2,13653.11,"4053294000017685439"],
["JDL36200","INTERRUPTOR TERMOMAGNETICO 3PX200A JDL36200","Otro",81,13773.17,"4053294000003585025"],
["QOU320","INTERRUPTOR TERMOMAGNETICO 3PX20A QOU320","Otro",1,1989.41,"4053294000002579385"],
["JDA36225","INTERRUPTOR TERMOMAGNETICO 3PX225A JDA36225","Otro",2,13694.04,"4053294000014450041"],
["JDL36225","INTERRUPTOR TERMOMAGNETICO 3PX225A JDL36225","Otro",16,13856.97,"4053294000002579404"],
["JDA36250","INTERRUPTOR TERMOMAGNETICO 3PX250A JDA36250","Otro",1,16073.66,"4053294000004306025"],
["JDL36250","INTERRUPTOR TERMOMAGNETICO 3PX250A JDL36250","Otro",2,21808.53,"4053294000003831180"],
["LA36300","INTERRUPTOR TERMOMAGNETICO 3PX300A LA36300","Otro",1,30388.5,"4053294000003584892"],
["LAL36300","INTERRUPTOR TERMOMAGNETICO 3PX300A LAL36300","Otro",7,20383.52,"4053294000003584911"],
["QO330","INTERRUPTOR TERMOMAGNETICO 3PX30A QO330","Otro",3,1155.6,"4053294000002579423"],
["LAL36350","INTERRUPTOR TERMOMAGNETICO 3PX350A LAL36350","Otro",8,18747.85,"4053294000022534345"],
["LAL36400","INTERRUPTOR TERMOMAGNETICO 3PX400A LAL36400","Otro",6,20125.5,"4053294000003584930"],
["QO340","INTERRUPTOR TERMOMAGNETICO 3PX40A QO340","Otro",8,1309.35,"4053294000002579442"],
["QO350","INTERRUPTOR TERMOMAGNETICO 3PX50A QO350","Otro",3,1401.08,"4053294000002579461"],
["HDL36060","INTERRUPTOR TERMOMAGNETICO 3PX60A HDL36060","Otro",1,8455.46,"4053294000002579499"],
["QO360","INTERRUPTOR TERMOMAGNETICO 3PX60A QO360","Otro",33,1379.25,"4053294000002579480"],
["QOU360","INTERRUPTOR TERMOMAGNETICO 3PX60A QOU360","Otro",6,8000.0,"4053294000004599929"],
["QO370","INTERRUPTOR TERMOMAGNETICO 3PX70A QO370","Otro",2,1854.13,"4053294000003584968"],
["QOU380","INTERRUPTOR TERMOMAGNETICO 3PX80A QOU380","Otro",1,11665.0,"4053294000003584987"],
["QO390","INTERRUPTOR TERMOMAGNETICO 3PX90A QO390","Otro",2,4131.78,"4053294000003585006"],
["BTD3X16","INTERRUPTOR TERMOMAGNETICO BTDIN 3PX16A","Otro",0,0,"4053294000003744946"],
["IFT230","INTERRUPTOR TERMOMAGNETICO FALLO A TIERRA 2P","Otro",2,2604.91,"4053294000002579518"],
["HL115","INTERRUPTOR TERMOMAGNETICO HOMELINE 1PX15A","Otro",1,274.55,"4053294000002579537"],
["HL130","INTERRUPTOR TERMOMAGNETICO HOMELINE 1PX30A","Otro",0,0,"4053294000002579556"],
["HL2100","INTERRUPTOR TERMOMAGNETICO HOMELINE 2PX100A","Otro",1,772.76,"4053294000002579575"],
["HL215","INTERRUPTOR TERMOMAGNETICO HOMELINE 2PX15A","Otro",0,0,"4053294000002579594"],
["HL230","INTERRUPTOR TERMOMAGNETICO HOMELINE 2PX30A","Otro",1,514.76,"4053294000002579613"],
["HL240","INTERRUPTOR TERMOMAGNETICO HOMELINE 2PX40A","Otro",1,341.87,"4053294000002579632"],
["HL250","INTERRUPTOR TERMOMAGNETICO HOMELINE 2PX50A","Otro",1,341.87,"4053294000002579651"],
["HL260","INTERRUPTOR TERMOMAGNETICO HOMELINE 2PX60A","Otro",1,399.16,"4053294000002579670"],
["HL270","INTERRUPTOR TERMOMAGNETICO HOMELINE 2PX70A","Otro",1,399.16,"4053294000002579689"],
["QOB130","INTERRUPTOR TERMOMAGNETICO QOB 1PX30A","Otro",1,151.2,"4053294000015597126"],
["QOB220","INTERRUPTOR TERMOMAGNETICO QOB 2PX20A","Otro",1,567.32,"4053294000015597167"],
["QOB230","INTERRUPTOR TERMOMAGNETICO QOB 2PX30A","Otro",1,529.62,"4053294000015597087"],
["QOB240","INTERRUPTOR TERMOMAGNETICO QOB 2PX40A","Otro",1,618.29,"4053294000002579708"],
["QOB250","INTERRUPTOR TERMOMAGNETICO QOB 2PX50A","Otro",1,618.29,"4053294000002579727"],
["QOB260","INTERRUPTOR TERMOMAGNETICO QOB 2PX60A","Otro",0,0,"4053294000002579746"],
["QOB315","INTERRUPTOR TERMOMAGNETICO QOB 3PX15A","Otro",1,618.29,"4053294000004152001"],
["QP2125","INTERRUPTOR TERMOMAGNETICO QP 2PX125A","Otro",1,593.48,"4053294000015161903"],
["QP280","INTERRUPTOR TERMOMAGNETICO QP 2PX80A","Otro",1,570.77,"4053294000014943033"],
["RD116","INTERRUPTOR TERMOMAGNETICO RIEL DIN 1PX16A","Otro",134,146.19,"4053294000003585044"],
["RD2100","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX100A","Otro",30,1291.45,"4053294000003585063"],
["RD216","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX16A","Otro",31,349.53,"4053294000005263637"],
["RD220","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX20A A","Otro",37,448.3,"4053294000002579784"],
["RD232","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX32A","Otro",4,464.46,"4053294000020154341"],
["RD240","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX40A","Otro",18,1966.88,"4053294000003585082"],
["RD250","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX50A S","Otro",0,0,"4053294000002579803"],
["RD263ABB","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX63A A","Otro",104,492.49,"4053294000002579822"],
["RD263SIE","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX63A S","Otro",1,458.9,"4053294000002579860"],
["RD280","INTERRUPTOR TERMOMAGNETICO RIEL DIN 2PX80A","Otro",37,1144.53,"4053294000006520372"],
["RD3100","INTERRUPTOR TERMOMAGNETICO RIEL DIN 3PX100A","Otro",26,1485.45,"4053294000003585101"],
["RD316","INTERRUPTOR TERMOMAGNETICO RIEL DIN 3PX16A","Otro",15,518.12,"4053294000003585120"],
["RD320","INTERRUPTOR TERMOMAGNETICO RIEL DIN 3PX20A","Otro",3,655.67,"4053294000002579879"],
["RD332","INTERRUPTOR TERMOMAGNETICO RIEL DIN 3PX32A","Otro",5,619.7,"4053294000022810883"],
["RD363","INTERRUPTOR TERMOMAGNETICO RIEL DIN 3PX63A","Otro",16,757.6,"4053294000004020445"],
["RD380","INTERRUPTOR TERMOMAGNETICO RIEL DIN 3PX80A","Otro",9,1919.57,"4053294000003981143"],
["CBI115","INTERRUPTOR TERMOMAGNETICO RIEL DIN CBI 1PX1","Otro",17,53.22,"4053294000002579898"],
["CBI220","INTERRUPTOR TERMOMAGNETICO RIEL DIN CBI 2PX2","Otro",3,339.28,"4053294000002579917"],
["TQO2120","INTERRUPTOR TERMOMAGNETICO TANDEM QO 2X1PX20","Otro",4,1179.29,"4053294000002579936"],
["DSUN8K","INVERSOR DEYE SUN-8K-SG01LP1-US","Inversor",1,40483.8,"4053294000002579955"],
["PRIMO10","INVERSOR FRONIUS PRIMO 10.0-1 208-240","Inversor",16,32959.11,"4053294000003585139"],
["PRIMO11","INVERSOR FRONIUS PRIMO 11.4-1 208-240","Inversor",3,40458.03,"4053294000003585177"],
["PRIMO12","INVERSOR FRONIUS PRIMO 12.5-1 208-240","Inversor",3,41680.34,"4053294000004817001"],
["PRIMO15","INVERSOR FRONIUS PRIMO 15.0-1 208-240","Inversor",7,34524.47,"4053294000003585196"],
["PRIMO38","INVERSOR FRONIUS PRIMO 3.8-1 208-240","Inversor",1,17271.01,"4053294000004729345"],
["PRIMO5","INVERSOR FRONIUS PRIMO 5.0-1 208-240","Inversor",1,18020.0,"4053294000002579993"],
["PRIMO6","INVERSOR FRONIUS PRIMO 6.0-1 208-240","Inversor",4,21603.47,"4053294000002749314"],
["PRIMO8","INVERSOR FRONIUS PRIMO 8.2-1 208-240","Inversor",6,27156.31,"4053294000002580012"],
["SYMO10","INVERSOR FRONIUS SYMO 10.0-3 208-240","Inversor",4,45459.39,"4053294000003585215"],
["SYMO12","INVERSOR FRONIUS SYMO 12.0-3 208-240","Inversor",3,49701.81,"4053294000003585234"],
["SYMO15L","INVERSOR FRONIUS SYMO 15.0-3 208-240 LITE","Inversor",37,38704.93,"4053294000003585253"],
["SYMO10AL","INVERSOR FRONIUS SYMO ADVANCED 10.0-3 208-24","Inversor",2,1.0,"4053294000003585272"],
["SYMO12L","INVERSOR FRONIUS SYMO ADVANCED 12.0-3 208-24","Inversor",5,35163.82,"4053294000002580050"],
["SYMO24L","INVERSOR FRONIUS SYMO ADVANCED 24.0-3 480 LI","Inversor",5,46199.19,"4053294000015850931"],
["865684821","INVERSOR HIBRIDO CONEXT XW PRO 6.8KW 120-240","Inversor",4,47078.1,"4053294000002580069"],
["VFXR3648A01","INVERSOR HIBRIDO OUTBACK 3600W 48V VFXR3648A","Inversor",8,29048.01,"4053294000005914478"],
["HS5KTL","INVERSOR HUAWEI SUN2000-5KTL-L 1","Inversor",1,1.0,"4053294000020553990"],
["GS8048A-01","INVERSOR RADIAN OUTBACK 8KW","Inversor",3,53640.44,"4053294000002580088"],
["SARK12K","INVERSOR SOL-ARK 12K","Inversor",20,66042.29,"4053294000002580107"],
["SARK15K","INVERSOR SOL-ARK 15K","Inversor",57,91296.96,"4053294000003585310"],
["SARK18K","INVERSOR SOL-ARK 18K","Inversor",5,145900.04,"4053294000022437443"],
["SARK30K","INVERSOR SOL-ARK 30K","Inversor",79,161985.14,"4053294000003585329"],
["SARK60K","INVERSOR SOL-ARK 60K","Inversor",1,255954.5,"4053294000003799723"],
["SARK8K","INVERSOR SOL-ARK 8K 2P-L","Inversor",1,53192.48,"4053294000002580126"],
["S5GC30K","INVERSOR SOLIS 30K","Inversor",1,41759.39,"4053294000029926132"],
["3P30KLV","INVERSOR SOLIS 30K 3P30KLV","Inversor",2,134883.15,"4053294000030261548"],
["135540","JALADOR VILEDA","Otro",0,0,"4053294000013644383"],
["J6TERMABB","JUEGO DE 6 TERMINALES ABB PARA CABLE 1SDA067","Otro",4,976.3,"4053294000003585348"],
["4000135","JUEGO DE ABRAZADERAS TRANSVERSALES 4000135","Otro",59,48.2,"4053294000016879604"],
["4000006H","JUEGO DE TERMINALES DE TIERRA EVEREST HEXAGO","Otro",47,70.83,"4053294000016879563"],
["JTCC51634GE","JUEGO DE TORNILLERIA 5/16 X 3/4 PARA CHAROLA","Otro",110,5.0,"4053294000017840247"],
["JB05396","JUNTA BOMBA DE AGUA DULCE WEST","Otro",1,499.0,"4053294000004573291"],
["GM74199","JUNTA DE ESCAPE KOHLER GM74199","Otro",1,1117.2,"4053294000005663307"],
["KCPC4HV","KIT CABLE DE PODER PYTES CAL 4 AWG HV48100P ","Otro",10,2288.66,"4053294000020895596"],
["BILXLVA","KIT DE ACCESORIO PARA GABINETE A BILX LV","Otro",1,52775.45,"4053294000019390187"],
["BILXLVC","KIT DE ACCESORIO PARA GABINETE C BILX LV","Otro",18,25588.95,"4053294000002580145"],
["BPRACK","KIT DE APILAMIENTO PARA GABINETE BIHI","Otro",1,31613.43,"4053294000002580164"],
["NSREAK1","KIT DE AUDITORIA ENERGETICA NSR-EAK-1","Otro",2,36755.91,"4053294000004232058"],
["PRO305W4","KIT DE CABLES PARA BUJIA CARTEK PRO305W4","Otro",1,1093.97,"4053294000019728031"],
["OG8854","KIT DE CABLES PARA BUJIA GENERAC OG8854","Otro",1,2850.0,"4053294000019489355"],
["GM82981S","KIT DE CARBONES KOHLER GM82981-S","Otro",5,629.85,"4053294000015524070"],
["NSRCK001NA","KIT DE CONECTIVIDAD 3G/LTE + ANTENA MIMO NSR","Otro",0,0,"4053294000004232039"],
["865121501","KIT DE DISYUNTOR DE 2P 60A 120/240VCA PARA P","Otro",9,2296.7,"4053294000002580183"],
["865131501","KIT DE DISYUNTOR DE 3P 60A 120/208VCA PARA P","Otro",6,3547.73,"4053294000002580202"],
["N250MJ","KIT DE INSTALACION PARA TABLERO NF 250A INTE","Otro",0,0,"4053294000016868120"],
["GM118706","KIT DE MANTENIMIENTO GENERADOR KOHLER GM1187","Otro",9,2115.15,"4053294000023100427"],
["GM62346","KIT DE MANTENIMIENTO GENERADOR KOHLER GM6234","Otro",5,2283.17,"4053294000005063453"],
["GM62347","KIT DE MANTENIMIENTO GENERADOR KOHLER GM6234","Otro",14,2445.94,"4053294000005063424"],
["GM62348","KIT DE MANTENIMIENTO GENERADOR KOHLER GM6234","Otro",1,3062.9,"4053294000005663336"],
["GM90366","KIT DE MANTENIMIENTO GENERADOR KOHLER GM9036","Otro",1,2187.0,"4053294000005663813"],
["GM93396","KIT DE MANTENIMIENTO GENERADOR KOHLER GM9339","Otro",2,2533.95,"4053294000021175551"],
["GUAMKIT13","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",3,748.96,"4053294000017516693"],
["KMG1316K","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",0,0,"4053294000004830292"],
["GUAMKIT19","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",2,786.48,"4053294000006078059"],
["G0059840","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",2,3575.33,"4053294000026885483"],
["GUAMKIT36","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",0,0,"4053294000005004185"],
["KMGG045K","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",1,2134.52,"4053294000002580221"],
["RG04524QN","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",1,1705.38,"4053294000006078082"],
["GUAMKIT48","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",4,2566.36,"4053294000005004206"],
["GUAMKIT60","KIT DE MANTENIMIENTO PARA GENERADOR GENERAC ","Otro",1,1830.3,"4053294000018839408"],
["KMGG14KW","KIT DE MANTENIMIENTO PARA GENERADOR GUARDIAN","Otro",2,537.54,"4053294000002580259"],
["KMGGK15R","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER 1","Otro",1,1901.45,"4053294000003744424"],
["KMGK20RE","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER 2","Otro",5,12526.98,"4053294000002580278"],
["KMGK25R","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER 2","Otro",1,2964.12,"4053294000002580297"],
["KMGK30RE","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER 3","Otro",1,26557.55,"4053294000025264914"],
["KMGK30R","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER 3","Otro",2,2191.47,"4053294000002580316"],
["KMG38RCL","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER 3","Otro",2,2555.33,"4053294000004521071"],
["KMGGK60","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER K","Otro",1,7905.0,"4053294000003744461"],
["KMGKKG40","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER K","Otro",2,2535.83,"4053294000002580240"],
["KMGGKG60","KIT DE MANTENIMIENTO PARA GENERADOR KOHLER K","Otro",1,4104.82,"4053294000003744387"],
["GSACGEN0","KIT DE PROTECCION PARA GENERADOR RADIAN GS-A","Otro",1,2975.0,"4053294000002580335"],
["GM114537","KIT DE RADIO INALAMBRICO GM114537","Otro",1,6160.0,"4053294000022330014"],
["GM114539","KIT DE RADIO INALAMBRICO GM114539-KP1-QS","Otro",0,0,"4053294000016276326"],
["KZAE2","KIT DE ZAPATA PARA ANCLAJE DE ESTRUCTURA","Otro",2324,82.5,"4053294000014620539"],
["NQMB4LA","KIT PARA INTERRUPTOR PRINCIPAL NQMB4LA","Otro",1,1500.0,"4053294000003585386"],
["NQMB2HJ","KIT PARA TABLERO NQ SQUARE D NQMB2HJ","Otro",1,2230.2,"4053294000003585405"],
["H7093","LAMPARA DE SEGURIDAD ESTROBOSCOPICA","Otro",12,1100.0,"4053294000029774303"],
["POLUX30","LAMPARA SOLAR MODULO POLUX 30","Otro",1,10488.32,"4053294000002580392"],
["POLUX40","LAMPARA SOLAR MODULO POLUX 40","Otro",1,12630.66,"4053294000002580411"],
["POLUX60","LAMPARA SOLAR MODULO POLUX 60","Otro",1,17427.21,"4053294000002580430"],
["POLUX80","LAMPARA SOLAR MODULO POLUX 80","Otro",1,24315.27,"4053294000002580449"],
["LARGUERO","LARGUERO PARA ESTRUCTURA","Otro",199,1.0,"4053294000003950670"],
["USB680","LECTOR ESCRITOR USB PARA MEMORIAS","Otro",0,0,"4053294000005035514"],
["LIJ00120","LIJA 120","Otro",337,8.4,"4053294000002580468"],
["LIJ01200","LIJA 1200","Otro",2,8.0,"4053294000003807473"],
["LIJ00240","LIJA 240","Otro",12,9.12,"4053294000003807436"],
["LIJCOBRE","LIJA PARA COBRE","Otro",95,8.31,"4053294000005552290"],
["76068","LIMPIADOR PARA GENERADOR CUMMINS 13GSBA 0187","Otro",1,1421.0,"4053294000022226345"],
["LLRM4034","LLAVE ROSCA MANGUERA HIDRAULICO CED40 3/4","Otro",17,75.62,"4053294000025444940"],
["LAMP0662","LOTE DE ACCESORIOS DE ANCLAJE A MADERA DE PE","Otro",1,1300.0,"4053294000025768003"],
["LPBJ","LP-BJ ARNES DE ATERRIZAJE","Otro",2,34.0,"4053294000003744868"],
["LPECCLIP","LP-EC CLIP DE ATERRIZAJE","Otro",14465,12.57,"4053294000002580487"],
["LUBMWD40","LUBRICANTE MULTIUSOS WD-40","Otro",97,135.4,"4053294000002580506"],
["LUBJC001","LUBRICANTE PARA JALAR CABLE LITRO","Otro",305,186.11,"4053294000002580529"],
["MALLA","MALLA HEXAGONAL 23X13","Otro",0,0,"4053294000006012806"],
["MS0180","MALLA SOMBRA NEGRA 1.80 MTS ANCHO","Otro",20,105.0,"4053294000017270694"],
["H024274","MANERAL PARA RODILLO GRANDE 9 H024274","Otro",0,0,"4053294000003586392"],
["TTTCA106","MANGA TERMOFIT CAL 1/0 AWG","Otro",3,345.0,"4053294000029153239"],
["TTTCA010","MANGA TERMOFIT CAL 10 AWG","Otro",6,161.35,"4053294000002580550"],
["TMTC2000","MANGA TERMOFIT CAL 2","Otro",4,413.4,"4053294000003586316"],
["TMTC4000","MANGA TERMOFIT CAL 4 - 10 AWG","Otro",27,154.74,"4053294000002580569"],
["TTTC4500","MANGA TERMOFIT CAL 4 - 500 AWG","Otro",10,489.78,"4053294000004960172"],
["TTTCA040","MANGA TERMOFIT CAL 4/0 AWG","Otro",23.2,582.29,"4053294000002580588"],
["TTTC612","MANGA TERMOFIT CAL 6 - 12 AWG","Otro",15,303.52,"4053294000002580607"],
["TTTC6250","MANGA TERMOFIT CAL 6 - 250 KCM","Otro",82,244.76,"4053294000002580626"],
["TTTC63/0","MANGA TERMOFIT CAL 6 - 3/0 AWG","Otro",31,210.88,"4053294000002580645"],
["INS01","MANOMETRO 032OZ INSTRUTEK","Otro",31,464.8,"4053294000003585426"],
["CMS05","MANOMETRO PARA GAS CMS MOD 51100/4","Otro",21,216.89,"4053294000003585445"],
["CMS06","MANOMETRO PARA GAS CMS MOD 51100/7 CMS06","Otro",12,220.75,"4053294000003585464"],
["MATESTX","MATERIALES DE ESTRUCTURA TOPX LOTE","Otro",1,5200.0,"4053294000014843921"],
["BLU564036","MEDIDOR DE FLUJO 2 20-120 BLU-56-4036","Otro",2,1567.91,"4053294000002580664"],
["FMR11100","MEMBRANA REFORZADA PARA IMPERMEABILIZANTE 1.","Otro",13,1311.08,"4053294000020685482"],
["MRI10MTS","MEMBRANA REFORZADA PARA IMPERMEABILIZANTE 10","Otro",78,123.75,"4053294000002580683"],
["MRI100MTS","MEMBRANA REFORZADA PARA IMPERMEABILIZANTE 10","Otro",2,2875.0,"4053294000005687113"],
["MSD064","MEMORIA MICROSD 64GB","Otro",1,257.76,"4053294000026041493"],
["MCGK80W","MICROFILTRO DE COMBUSTIBLE PARA GENERADOR KI","Otro",0,0,"4053294000023566551"],
["MIIQ7","MICROINVERSOR ENPHASE IQ7+","Inversor",3,1550.91,"4053294000002580721"],
["MIIQ7AM","MICROINVERSOR ENPHASE IQ7AM","Inversor",10,1550.91,"4053294000005801252"],
["MIIQ8P3P72EUS","MICROINVERSOR ENPHASE IQ8P-3P-72-E-US","Inversor",42,1994.43,"4053294000022468065"],
["MIIQ8P722US","MICROINVERSOR ENPHASE IQ8P-72-2-US","Inversor",42,2165.65,"4053294000003585483"],
["RE00002","MINI RODILLO REPUESTO ESPONJA 4","Otro",116,27.37,"4053294000006989737"],
["ENIQ0000","MONITOR DE ENERGIA ENPHASE ENVOY IQ ENV-IQ-A","Otro",7,5132.54,"4053294000002580759"],
["ENIQAM3P","MONITOR DE ENERGIA ENPHASE ENVOY IQ ENV2-IQC","Otro",3,4897.04,"4053294000022468124"],
["WNDWRMB","MONITOR DE ENERGIA MODBUS WATTNODE WND-WR-MB","Otro",6,5780.0,"4053294000002580778"],
["MON00001","MONITOR FUNDIDO 1","Otro",1440,11.98,"4053294000002580797"],
["MON00112","MONITOR FUNDIDO 1 1/2","Otro",2437,15.65,"4053294000002580816"],
["MON00114","MONITOR FUNDIDO 1 1/4","Otro",1739,16.38,"4053294000002580835"],
["MON00012","MONITOR FUNDIDO 1/2","Otro",96,3.32,"4053294000002580854"],
["MON00002","MONITOR FUNDIDO 2","Otro",2883,28.12,"4053294000002580873"],
["MON00212","MONITOR FUNDIDO 2 1/2","Otro",258,50.38,"4053294000002580892"],
["MON00003","MONITOR FUNDIDO 3","Otro",261,118.25,"4053294000002580911"],
["MON00034","MONITOR FUNDIDO 3/4","Otro",692,4.93,"4053294000002580930"],
["MON00004","MONITOR FUNDIDO 4","Otro",75,84.47,"4053294000003800007"],
["MMEEF","MORTERMAX ENJARRE EXTRAFINO 25KG","Otro",106,174.42,"4053294000024930032"],
["MMMGF100","MORTERMAX MANUAL GRUESO F100 25KG","Otro",160,100.0,"4053294000027170326"],
["MMPGF100","MORTERMAX PROYECTABLE GRUESO F100 25KG","Otro",1600,155.94,"4053294000024930001"],
["MPACK233A","MPACK 233A RENON","Otro",5,808037.39,"4053294000022947574"],
["MBRELV5K","MUESTRA BATERIA EXTREME LV RENON 5.12KWH","Batería",3,2771.46,"4053294000025520232"],
["MTMC300","MUESTRA UNIDAD DE CONTROL BATERIA RENON EXTR","Otro",1,1847.64,"4053294000025520263"],
["MBREP16K","MUESTRA XCELLENT PLUS RENON 16KWH","Batería",1,1847.64,"4053294000025520199"],
["NE01X004","NIPLE ENROSCADO 1 X 4","Otro",0,0,"4053294000003800081"],
["NE12X004","NIPLE ENROSCADO 1/2 X 4","Otro",0,0,"4053294000002580949"],
["NE14X001","NIPLE ENROSCADO 1/4 X 1","Otro",0,0,"4053294000002580968"],
["NE14X002","NIPLE ENROSCADO 1/4 X 2","Otro",114,27.03,"4053294000002580987"],
["NE14X003","NIPLE ENROSCADO 1/4 X 3","Otro",3,15.85,"4053294000003800044"],
["NE14X004","NIPLE ENROSCADO 1/4 X 4","Otro",144,61.03,"4053294000002581006"],
["NE34X004","NIPLE ENROSCADO 3/4 X 4","Otro",0,0,"4053294000002581025"],
["NG14X003","NIPLE GALVANIZADO 1/4 X 3","Otro",0,0,"4053294000002581044"],
["S37445","OPRESOR INSERTO DE TUERCA TERMINAL","Otro",3,302.47,"4053294000006903411"],
["THDDN4X8","PANEL DE CEMENTO DUROCK 1/2X4X8","Panel",64,1116.15,"4053294000021792201"],
["PCG0000","PANEL DE CONTROL GENERAC","Panel",1,8764.01,"4053294000002581082"],
["865101401","PANEL DE DISTRIBUCION DE ENERGIA CONEXT XW+","Panel",6,11632.25,"4053294000002581101"],
["GDMPLR4X8","PANEL DE YESO LIGTH REY 1/2X4X8","Panel",184,248.13,"4053294000008195001"],
["PPP04011","PANEL PREFABRICADO PANELECO 4 CALIBRE 11","Panel",24,30654.91,"4053294000023237275"],
["PSC445W","PANEL SOLAR CANADIANSOLAR 445W","Panel",7,1.0,"4053294000020573023"],
["DHN400W","PANEL SOLAR DHN‐54R20 400W CAFE","Panel",10,1757.79,"4053294000022844108"],
["PSJK385","PANEL SOLAR JINKO 385W","Panel",33,1.0,"4053294000022198190"],
["PSL330","PANEL SOLAR LUXEN 330W","Panel",2,2019.6,"4053294000006685726"],
["PRS560","PANEL SOLAR RENESOLA 560W","Panel",1,1.0,"4053294000028426016"],
["PSS430W","PANEL SOLAR SILFAB PRIME 430W","Panel",23,3164.73,"4053294000015316143"],
["PSW250W","PANEL SOLAR SOLARWORLD SW 250W","Panel",23,1.0,"4053294000015555444"],
["PSM3375","PANEL SOLAR SUNPOWER MAX3 375W","Panel",45,3751.9,"4053294000002581158"],
["PSM3400","PANEL SOLAR SUNPOWER MAX3 400W","Panel",33,2208.46,"4053294000002581177"],
["PSM3415","PANEL SOLAR SUNPOWER MAX3 415W","Panel",553,3207.76,"4053294000002581196"],
["PSM6450","PANEL SOLAR SUNPOWER MAX6 450W","Panel",0,0,"4053294000002581234"],
["PSM6460","PANEL SOLAR SUNPOWER MAX6 460W","Panel",3,5161.2,"4053294000002581253"],
["PSM6475","PANEL SOLAR SUNPOWER MAX6 475W","Panel",806,4073.46,"4053294000002581272"],
["PSPF405","PANEL SOLAR SUNPOWER PERFORMANCE 405W","Panel",784,733.11,"4053294000003551001"],
["PSPF495","PANEL SOLAR SUNPOWER PERFORMANCE 495W","Panel",0,0,"4053294000004463659"],
["PSPF500","PANEL SOLAR SUNPOWER PERFORMANCE 500W","Panel",104,745.25,"4053294000003586541"],
["PSPF540","PANEL SOLAR SUNPOWER PERFORMANCE 540W","Panel",0,0,"4053294000002581291"],
["PSPF535","PANEL SOLAR SUNPOWER PERFORMANCE P6 535W","Panel",240,1354.89,"4053294000015769226"],
["PSP7450","PANEL SOLAR SUNPOWER PERFORMANCE P7 450W","Panel",2380,1183.13,"4053294000014384033"],
["PSP7455","PANEL SOLAR SUNPOWER PERFORMANCE P7 455W","Panel",504,808.61,"4053294000025585006"],
["PSP7460","PANEL SOLAR SUNPOWER PERFORMANCE P7 460W","Panel",360,817.4,"4053294000025585059"],
["PSX0470","PANEL SOLAR SUNPOWER X21 470W","Panel",200,2689.03,"4053294000015045281"],
["PSX0485","PANEL SOLAR SUNPOWER X22 485W","Panel",1355,3100.76,"4053294000003585521"],
["PTBG485","PANEL SOLAR TCL BIFACIAL 197-54P 485W HSM-BE","Panel",936,1182.82,"4053294000031058834"],
["PTBG530","PANEL SOLAR TCL BIFACIAL G10LD-60P 530W HSM-","Panel",794,1461.1,"4053294000022049013"],
["PTBG535","PANEL SOLAR TCL BIFACIAL G11RA-60P 535W HSM-","Panel",792,1386.81,"4053294000021820430"],
["MATE3S","PANTALLA Y CONTROLADOR DE SISTEMA MATE3S","Otro",11,7425.25,"4053294000002581310"],
["MATE3SL","PANTALLA Y CONTROLADOR DE SISTEMA MATE3SL","Otro",2,5806.18,"4053294000002581329"],
["PB40HHG","PAR DE BARRAS COLECTORAS PARA CABLE 4/0 A BA","Otro",81,787.05,"4053294000002581348"],
["PASPSOLD","PASTA PARA SOLDAR","Otro",35,31.92,"4053294000002581367"],
["PETH0000","PEGAMENTO AZUL TUBERIA HIDRAULICA","Otro",18,252.07,"4053294000002581407"],
["PEGGS000","PEGAMENTO GRIS PARA PVC LITRO","Otro",194,315.95,"4053294000002581388"],
["STRETCH","PELICULA PLASTICA STRETCH VITA FILM 17.5X450","Otro",0,0,"4053294000013674225"],
["US4X2","PERFIL UNICANAL SOLIDO 4X2X3 CAL 16","Otro",0,0,"4053294000003585540"],
["PIJA10X2","PIJA PARA LAMINA 10 X 2","Otro",24703,0.64,"4053294000002581428"],
["PIJAM10X112","PIJA PARA MADERA 10 X 1 1/2","Otro",2151,0.38,"4053294000003921034"],
["PIJAM10X2","PIJA PARA MADERA 10 X 2","Otro",50,0.52,"4053294000003799931"],
["PP12X312","PIJA PARA PERGOLA 1/2 X 3 1/2","Otro",257,23.0,"4053294000002581447"],
["PP12X005","PIJA PARA PERGOLA 1/2 X 5","Otro",97,23.0,"4053294000002581466"],
["PB140002","PIJA PUNTA DE BROCA #14 DE 2","Otro",1590,1.12,"4053294000007420001"],
["PB800001","PIJA PUNTA DE BROCA #8 DE 1","Otro",3893,-33.52,"4053294000002581485"],
["PB800112","PIJA PUNTA DE BROCA #8 DE 1 1/2","Otro",2699,4.49,"4053294000003586335"],
["PB800012","PIJA PUNTA DE BROCA #8 DE 1/2","Otro",5367,4.59,"4053294000002581504"],
["PB800034","PIJA PUNTA DE BROCA #8 DE 3/4","Otro",4021,-0.35,"4053294000002581523"],
["PINAHLT1","PINTURA AZUL HOLANDES LITRO","Otro",4,262.07,"4053294000002581546"],
["PINB0001","PINTURA BERMELLON LITRO","Otro",4,262.07,"4053294000002581565"],
["PINBLLT1","PINTURA BLANCA BRILLANTE LITRO","Otro",253,273.59,"4053294000002581584"],
["SW7003","PINTURA BLANCA MATE EXTRA KEM-TONE SW-7003 G","Otro",1,632.41,"4053294000029609286"],
["SW7004","PINTURA BLANCA MATE EXTRA KEM-TONE SW-7004","Otro",1,2777.24,"4053294000030371369"],
["SW7005","PINTURA BLANCA MATE EXTRA KEM-TONE SW-7005 G","Otro",1,632.41,"4053294000029609301"],
["SW7552","PINTURA BLANCA MATE EXTRA KEM-TONE SW-7552","Otro",1,3004.14,"4053294000025290163"],
["SW7636","PINTURA BLANCA MATE EXTRA KEM-TONE SW-7636","Otro",1,3004.14,"4053294000025290194"],
["PBMP100","PINTURA BLANCA MATE PRO-1000 PLUS GALON","Otro",0,0,"4053294000017398764"],
["PINESALT","PINTURA ESMALTE AMARILLO CROMO LITRO","Otro",40,266.78,"4053294000002581603"],
["0403382","PINTURA NEGRA MATE GALON 0403382","Otro",0,0,"4053294000007187601"],
["PINVTLT1","PINTURA VINIMEX TOTAL ANTIVIRAL LITRO 750011","Otro",4,180.34,"4053294000019763211"],
["SPARE107","PLACA DE CA OUTBACK SPARE 107","Otro",4,3087.2,"4053294000002581622"],
["TR122A","PLACA TERMINAL 12 PULGADAS PERALTE 4 TR-122A","Otro",2,256.9,"4053294000017840165"],
["P5X5C14","POLIN 5X5 C-14","Otro",14,684.0,"4053294000006989804"],
["PGG8KW","PORTACARBONES PARA GENERAC 8KW MODELO 6439","Otro",2,170.0,"4053294000024510029"],
["PF201000","PORTAFUSIBLE 20A 1000VDC","Otro",24,165.0,"4053294000013296386"],
["PF218315","PORTAFUSIBLE 20A 1000VDC 8X31.5MM","Otro",30,61.0,"4053294000021356263"],
["PF251000","PORTAFUSIBLE 25A 1000VDC","Otro",20,105.0,"4053294000017013001"],
["PF301000","PORTAFUSIBLE 30A 1000VDC","Otro",74,120.55,"4053294000002581641"],
["PF30600","PORTAFUSIBLE 30A 600VDC","Otro",2,603.16,"4053294000002581660"],
["ELTP151020","POSTE GALVANIZADO 15/8X10 CAL 20","Otro",609,168.27,"4053294000008195030"],
["PRMBLLT1","PRIMARIO BLANCO LITRO","Otro",243,223.6,"4053294000002581698"],
["PFAGK80W","PRIMARIO PARA FILTRO DE AIRE PARA GENERADOR ","Otro",1,1706.24,"4053294000023566613"],
["0490418","PRIMARIO PIMEX P HERRERO GRIS","Otro",4,141.17,"4053294000006989716"],
["PRMPVCLT1","PRIMARIO PVC LITRO","Otro",0,0,"4053294000003799970"],
["0200300","PRO MIL PLUS INTERIOR BLANCO CUBETA","Otro",5,2073.92,"4053294000007187572"],
["PTR311C18","PTR 3X11 C-18","Otro",3,584.89,"4053294000006989825"],
["MRPCT2014","PUNTA CON TOPE 1/4X1 PULG","Otro",12,54.18,"4053294000008195146"],
["PT000038","PUNTA PARA TALADRO 3/8","Otro",5,18.2,"4053294000007420022"],
["MRPP22","PUNTA PHILLIPS NO 2X2","Otro",14,22.44,"4053294000008195175"],
["PP14X002","PUNTA POOL 1/4 X 2","Otro",19,26.71,"4053294000002581717"],
["PP14X214","PUNTA POOL 1/4 X 2 1/4","Otro",1,49.5,"4053294000002581736"],
["BPERACK20","RACK BPE 2.0","Otro",2,39278.84,"4053294000013583445"],
["BPERACK","RACK BPE HI","Otro",17,128279.22,"4053294000002581774"],
["RK3BPV5","RACK PARA 3 BATERIAS PYTES 5.12KWH V5 V-BOX-","Otro",14,6977.27,"4053294000006372104"],
["MC100","RACK PARA BATERIA HOMEGRID 4.8KWH HG-MC100-2","Otro",6,24802.19,"4053294000002581793"],
["BPELXCA","RACK PARA BATERIAS BPE LX CABINET A","Otro",2,179300.13,"4053294000013583484"],
["BPELXCB","RACK PARA BATERIAS BPE LX CABINET B","Otro",14,119913.32,"4053294000002581812"],
["BPELXCC","RACK PARA BATERIAS BPE LX CABINET C","Otro",12,198757.56,"4053294000002581831"],
["BPEMXCC","RACK PARA BATERIAS BPE MX CABINET C","Otro",8,252914.61,"4053294000003787236"],
["RKBP5KHV","RACK PARA BATERIAS PYTES 5.12KWH HV","Otro",24,18932.92,"4053294000004881114"],
["RKBP5KV5","RACK PARA BATERIAS PYTES 5.12KWH V5","Otro",38,16106.54,"4053294000004573642"],
["RKBR5KHV","RACK PARA BATERIAS RENON ECUBE 5.12KWH HV","Otro",50,43275.13,"4053294000020063660"],
["RAFPOLIP","RAFIA DE POLIPROPINELO CAL 2","Otro",286,89.65,"4053294000002581850"],
["RBG01A12","REDUCCION BUCHING GALV 1 A 1/2","Otro",44,22.73,"4053294000002582002"],
["RBG01A34","REDUCCION BUCHING GALV 1 A 3/4","Otro",24,20.43,"4053294000002582021"],
["RBG1123A","REDUCCION BUCHING LATON 1 1/2 A 3/4","Otro",0,0,"4053294000002581869"],
["RBC10114","REDUCCION BUCHING LATON 1 A 1 1/4","Otro",0,0,"4053294000002581888"],
["RBC10012","REDUCCION BUCHING LATON 1 A 1/2","Otro",19,53.93,"4053294000002581907"],
["RBG12A14","REDUCCION BUCHING LATON 1/2 A  1/4","Otro",1,24.65,"4053294000002581926"],
["RBC34012","REDUCCION BUCHING LATON 3/4 A 1/2","Otro",1,1.0,"4053294000002581964"],
["RBC34014","REDUCCION BUCHING LATON 3/4 A 1/4","Otro",133,49.91,"4053294000002581983"],
["RC112A01","REDUCCION COBRE DE 1 1/2 A 1","Otro",2,61.92,"4053294000002582040"],
["RC112A34","REDUCCION COBRE DE 1 1/2 A 3/4","Otro",0,0,"4053294000002582059"],
["RC114A01","REDUCCION COBRE DE 1 1/4 A 1","Otro",18,78.53,"4053294000002582078"],
["RC114A12","REDUCCION COBRE DE 1 1/4 A 1/2","Otro",4,37.16,"4053294000002582097"],
["RC114A34","REDUCCION COBRE DE 1 1/4 A 3/4","Otro",4,37.16,"4053294000005834198"],
["RC001A12","REDUCCION COBRE DE 1 A 1/2","Otro",41,21.44,"4053294000002582116"],
["RC001A34","REDUCCION COBRE DE 1 A 3/4","Otro",103,31.58,"4053294000002582135"],
["RC034A12","REDUCCION COBRE DE 3/4 A 1/2","Otro",81,17.6,"4053294000002582154"],
["R1090","REDUCTOR 1090 XILOL LITRO","Otro",4,82.86,"4053294000021962321"],
["SPARE111","REEMPLAZO DE PLACA FET 48V OUTBACK SPARE 111","Otro",3,7834.79,"4053294000002582192"],
["SPARE216","REEMPLAZO DE PLACA FUENTE DE ALIMENTACION OU","Otro",2,2511.75,"4053294000002582211"],
["GM119052","REFACCION PARA GENERADOR KOHLER CABLE PARA B","Otro",1,220.0,"4053294000004069569"],
["GM102377","REFACCION PARA GENERADOR KOHLER GM102377","Otro",1,6317.88,"4053294000003744572"],
["GM105049","REFACCION PARA GENERADOR KOHLER GM105049","Otro",1,6317.88,"4053294000003744535"],
["GM105071","REFACCION PARA GENERADOR KOHLER GM105071","Otro",2,2706.23,"4053294000002582230"],
["GM52727","REFACCION PARA GENERADOR KOHLER RADIADOR GM5","Otro",1,612.72,"4053294000004069527"],
["GC103372","REFACCION PARA GENERADOR KOHLER ROTOR GC1033","Otro",1,1786.1,"4053294000004069588"],
["GC103373","REFACCION PARA GENERADOR KOHLER ROTOR GC1033","Otro",1,2226.19,"4053294000004069607"],
["GM38753","REFACCION PARA GENERADOR KOHLER SINCRONIZACI","Otro",1,31.96,"4053294000004069546"],
["RPC404040","REGISTRO DE CONCRETO PREFABRICADO 40X40X40 C","Otro",25,813.51,"4053294000003824877"],
["RPC506080","REGISTRO DE CONCRETO PREFABRICADO 50X60X80 C","Otro",1,2500.0,"4053294000003824953"],
["RDTR2020","REGISTRO DE TABLAROCA 20X20","Otro",4,3276.62,"4053294000027386328"],
["RDTR5015","REGISTRO DE TABLAROCA 50X15","Otro",8,3855.25,"4053294000027386359"],
["REGCUB10","REGISTRO ELECTRICO TIPO CUBETA DE 10","Otro",26,346.92,"4053294000002582249"],
["REGCUB06","REGISTRO ELECTRICO TIPO CUBETA DE 6","Otro",4,128.59,"4053294000004368123"],
["REGCUB12","REGISTRO ELECTRICO TIPO RECTANGULAR DE 12","Otro",2,814.66,"4053294000004368142"],
["REK12124","REGISTRO KRALOY 12X12X4","Otro",149,1290.68,"4053294000002582270"],
["REK12126","REGISTRO KRALOY 12X12X6","Otro",23,1306.8,"4053294000002582289"],
["REK04044","REGISTRO KRALOY 4X4X4","Otro",337,318.48,"4053294000002582308"],
["REK04046","REGISTRO KRALOY 4X4X6","Otro",7,375.05,"4053294000002582327"],
["REK06064","REGISTRO KRALOY 6X6X4","Otro",688,455.99,"4053294000002582346"],
["REK06066","REGISTRO KRALOY 6X6X6","Otro",53,459.34,"4053294000002582365"],
["REK08084","REGISTRO KRALOY 8X8X4","Otro",469,869.89,"4053294000002582384"],
["REK08087","REGISTRO KRALOY 8X8X7","Otro",53,1148.1,"4053294000002582422"],
["RME10104","REGISTRO METALICO 10X10X4 EXTERIOR","Otro",2,711.04,"4053294000002582441"],
["RMI101004","REGISTRO METALICO 10X10X4 INTERIOR","Otro",12,402.87,"4053294000002582460"],
["RMI12124","REGISTRO METALICO 12X12X4 INTERIOR","Otro",8,562.9,"4053294000002582479"],
["RMI16166","REGISTRO METALICO 16X16X6 INTERIOR","Otro",2,987.42,"4053294000002582517"],
["RME18184","REGISTRO METALICO 18X18X4 EXTERIOR","Otro",1,1134.0,"4053294000002582536"],
["RMI04044","REGISTRO METALICO 4X4X4 INTERIOR","Otro",31,132.81,"4053294000002582555"],
["RME06064","REGISTRO METALICO 6X6X4 EXTERIOR","Otro",5,241.54,"4053294000002582574"],
["RMI06064","REGISTRO METALICO 6X6X4 INTERIOR","Otro",20,202.65,"4053294000002582593"],
["RMI06066","REGISTRO METALICO 6X6X6 INTERIOR","Otro",7,499.48,"4053294000002582612"],
["RME08084","REGISTRO METALICO 8X8X4 EXTERIOR","Otro",3,310.79,"4053294000002582631"],
["RMI08084","REGISTRO METALICO 8X8X4 INTERIOR","Otro",16,294.22,"4053294000002582650"],
["RMI08086","REGISTRO METALICO 8X8X6 INTERIOR","Otro",2,388.79,"4053294000004312192"],
["CMS04","REGULADOR AP 1757 DE 1/2X1/2 CMS04","Otro",10,1232.78,"4053294000003585637"],
["0F639","REGULADOR AUTOMATICO 2.4L 36KW 0F639","Otro",1,7894.0,"4053294000029352150"],
["CMS10","REGULADOR CMS 080 ALTA PRESION 1/4 X 1/4","Otro",21,623.2,"4053294000003585656"],
["LM500","REGULADOR DE ACEITE PARA GENERADOR GENERAC L","Otro",1,14000.0,"4053294000029015006"],
["FM80150","REGULADOR DE CARGA FM80-150VDC","Otro",12,7552.63,"4053294000002582669"],
["LV5503","REGULADOR DE GAS BAJA PRESION  REGO LV5503 B","Otro",16,2143.06,"4053294000003585675"],
["NLRM101120","REGULADOR DE VOLTAJE INDUSTRIAL 1F 10KVA 185","Otro",1,34560.0,"4053294000014384084"],
["NLRM80220","REGULADOR DE VOLTAJE INDUSTRIAL 3F 80KVA 185","Otro",1,198900.0,"4053294000004412451"],
["CMS02","REGULADOR LOBO B/P ALTO CONSUMO 3/4X1","Otro",20,534.46,"4053294000003585694"],
["NB1500","REGULADOR NO BREAK 1500VA 6 CONTACTOS","Otro",1,3025.0,"4053294000017047052"],
["RNBK5416R","REGULADOR NO BREAK 5416R KOBLENZ 540VA 8 CON","Otro",3,1241.58,"4053294000007287223"],
["RNNB1500","REGULADOR NO BREAK NB-1500 STEREN 1500VA 6 C","Otro",5,2577.59,"4053294000026514223"],
["RELSA8K","RELAY PARA SOL-ARK 8K","Otro",1,1600.0,"4053294000003744794"],
["70618400","RELE DE MONITOREO DE FASES FINDER 70.61.8.40","Otro",1,1600.0,"4053294000006043063"],
["SEL751","RELE DE PROTECCION DE ALIMENTADOR SEL-751","Otro",2,42840.0,"4053294000002582688"],
["RRAB555DC","RELE RETARDO DE AUTOBLOQUEO 555DC 5V 12V 24V","Otro",10,131.43,"4053294000014399359"],
["AL6581","RELE SISTEMA DE CONTROL DE PISCINA JANDY 658","Otro",6,2758.62,"4053294000004775710"],
["CRM110AC4L","RELEVADOR ALIMENTACION 110 VCA CR-M110AC4L","Otro",2,157.0,"4053294000005135561"],
["CRU024DC3L","RELEVADOR INTERFASE 24 VCD 10A CR-U024DC3L","Otro",2,254.0,"4053294000028798352"],
["CRP012DC2","RELEVADOR PCB ALIMENTACION 12 VCD CR-P012DC2","Otro",2,82.0,"4053294000003997005"],
["COM8400","REPETIDOR WIFI 6 STEREN 90M 2.4GHZ AX1500","Otro",3,775.0,"4053294000026041336"],
["COM816","REPETIDOR WIFI STEREN 30M 300MBPS","Otro",2,300.87,"4053294000026041283"],
["COM8300","REPETIDOR WIFI STEREN 40M 2.4GHZ AC1200","Otro",2,430.17,"4053294000026041389"],
["116289","REPUESTO MICROFIBRA 2 EN 1 REFILL","Otro",0,0,"4053294000013644410"],
["RES120OSM","RESISTENCIA 1WATT 120 OHMS PARA SMART METER","Otro",79,3.0,"4053294000003585715"],
["RIELDIN0","RIEL DIN 1.8 MTS","Otro",75,153.95,"4053294000002582707"],
["EX53841","RODILLO CHICO 4 ESPONJA CON MANERAL PARA SUP","Otro",147,44.03,"4053294000003586354"],
["H963063","RODILLO GRANDE 9 DE FELPA PARA SUPERFICE RUG","Otro",22,34.62,"4053294000003586373"],
["RLPVC000","ROLLO DE LIJA PARA PVC","Otro",1,22.5,"4053294000002582726"],
["RPKT3055","ROLLO DE PAPEL VERDE 8MTS DE ANCHO X 54 MTS ","Otro",41,65.04,"4053294000003586164"],
["PP275365","ROLLO DE PLASTICO PROTECTOR 2.75X3.65 MTS","Otro",579,49.97,"4053294000003586145"],
["PPN00000","ROLLO DE PLASTICO PROTECTOR NEGRO 6X30 MTS","Otro",112,54.78,"4053294000003586069"],
["RGG8KW","ROTOR PARA GENERADOR GENERAC 8KW MODELO 6439","Otro",1,7566.0,"4053294000024473998"],
["GM88344","ROTOR PARA GENERADOR KHOLER GM88344-1","Otro",1,28994.75,"4053294000005647132"],
["COM890","ROUTER STEREN WI-FI 6 AX3000","Otro",1,939.66,"4053294000024318280"],
["DECOM5TP","ROUTER TP-LINK ETHERNET BANDA DUAL DECO M5","Otro",104,929.44,"4053294000002582745"],
["B71WJ0013","SELLADOR PARA EXTERIORES 5X1","Otro",2,2170.09,"4053294000025290132"],
["FSELLCUB","SELLADOR PARA IMPERMEABILIZANTE CUBETA 19 LT","Otro",7,946.83,"4053294000020685420"],
["SCNA1255","SENSOR DE CORRIENTE DE NUCLEO ABIERTO 100-25","Otro",6,6159.3,"4053294000027213309"],
["100R200","SENSOR DE CORRIENTE DE NUCLEO DIVIDIDO ACUCT","Otro",2,1513.0,"4053294000003744983"],
["200R400","SENSOR DE CORRIENTE DE NUCLEO DIVIDIDO ACUCT","Otro",12,1580.51,"4053294000002582764"],
["200R600","SENSOR DE CORRIENTE DE NUCLEO DIVIDIDO ACUCT","Otro",6,1783.03,"4053294000002582783"],
["3147R1000","SENSOR DE CORRIENTE DE NUCLEO DIVIDIDO ACUCT","Otro",34,1666.85,"4053294000002582821"],
["5170R2000","SENSOR DE CORRIENTE DE NUCLEO DIVIDIDO ACUCT","Otro",3,5865.0,"4053294000002582859"],
["SOG18077","SENSOR DE OXIGENO HEGO 4.5L GENERAC 10000018","Otro",1,2989.0,"4053294000020237271"],
["STE00000","SENSOR DE TEMPERATURA ECOKAL","Otro",1,168.3,"4053294000002582878"],
["STE09D02","SENSOR DE TEMPERATURA SUCCION ECOKAL 012-009","Otro",1,138.55,"4053294000002582897"],
["002599","SET DE CABLES PARA BUJIA GENERAC","Otro",1,2500.0,"4053294000025270032"],
["SIKAFB1A","SIKA FLEX 1A BLANCO USA CARTUCHO 0.408KG","Otro",2087,226.79,"4053294000002582916"],
["SMA9104X","SISTEMA DE MONITOREO ACCUENERGY 9104X-II-333","Otro",4,23630.0,"4053294000003585734"],
["SMA9104MV","SISTEMA DE MONITOREO ACCUENERGY 9104X-IIR-MV","Otro",2,21267.0,"4053294000003585772"],
["NAMAKA","SISTEMA DE MONITOREO BIHI-COMM-BOX","Otro",1,30430.0,"4053294000003585791"],
["M4015064","SISTEMA DE MONITOREO EGAUGE 4015-064","Otro",5,10288.98,"4053294000002582935"],
["FNDC0000","SISTEMA DE MONITOREO OUTBACK FN-DC","Otro",1,4165.0,"4053294000002582954"],
["SOLEN050","SOLDADURA ESTAÑO 50X50","Otro",34,259.07,"4053294000003586240"],
["SOLEN955","SOLDADURA ESTAÑO 95-5","Otro",34,570.41,"4053294000003586259"],
["SOE6013","SOLDADURA LINCOLN E6013","Otro",2,69.63,"4053294000006989846"],
["SOL6VDCG","SOLENOIDE 6VDC MOLEX GENERAC","Otro",1,804.61,"4053294000002583011"],
["SRESTR00","SOLERA REFUERZO PARA ESTRUCTURA","Otro",1587,-21.8,"4053294000002583030"],
["SMBP3.8","SOPORTE DE MONTAJE PARA BATERIA SIMPLIPHI B-","Otro",15,7149.18,"4053294000002583049"],
["FWCCB","SOPORTE DE MONTAJE PARA CONTROLADOR UNICO FW","Otro",1,430.78,"4053294000002583068"],
["FWCCB2","SOPORTE DE MONTAJE PARA CONTROLADOR UNICO FW","Otro",4,830.45,"4053294000002583087"],
["FWCCB2T","SOPORTE DE MONTAJE PARA DOS CONTROLADORES FW","Otro",5,1211.76,"4053294000002583106"],
["GC88231","STATOR PARA GENERADOR KHOLER GC88231-1","Otro",1,30529.48,"4053294000005647153"],
["NLSP501120","SUPRESOR DE PICOS 1F 50KA MONOFASICO NLSP-50","Otro",1,2996.0,"4053294000016804542"],
["NLSP502220","SUPRESOR DE PICOS 2F 50KA MONOFASICO NLSP-50","Otro",1,3488.0,"4053294000017427664"],
["SP2P120","SUPRESOR DE PICOS 2P 120","Otro",3,1187.62,"4053294000002583125"],
["SPC600","SUPRESOR DE PICOS CLAM 600VDC","Otro",15,730.0,"4053294000002583144"],
["SPC275","SUPRESOR DE PICOS CLAMPER 275VAC","Otro",10,331.5,"4053294000002583163"],
["QO2175SB","SUPRESOR DE PICOS T2 TIPO QO 22KA 1F 3H 120/","Otro",1,2150.0,"4053294000004247827"],
["QO120SB","SUPRESOR DE PICOS TIPO QO,T2,22KA,1F,2H,120V","Otro",3,1900.0,"4053294000004881165"],
["SDRED05E","SWITCH DE RED DE 5 PUERTOS","Otro",4,206.04,"4053294000027770195"],
["SDRED08E","SWITCH DE RED DE 8 PUERTOS","Otro",84,286.98,"4053294000002583182"],
["EDS205","SWITCH MOXA 5 PUERTOS EDS-2005-EL","Otro",4,2083.41,"4053294000014064571"],
["M3SS410B","SWITCH PULSADOR M3SS4-10B","Otro",5,290.0,"4053294000006043014"],
["TCOB0001","T COBRE DE 1","Otro",17,63.84,"4053294000002583201"],
["TCOB0112","T COBRE DE 1 1/2","Otro",0,0,"4053294000002583220"],
["TCOB0114","T COBRE DE 1 1/4","Otro",2,156.52,"4053294000002583239"],
["TCOB0012","T COBRE DE 1/2","Otro",56,26.0,"4053294000002583258"],
["TCOB0034","T COBRE DE 3/4","Otro",48,24.57,"4053294000002583277"],
["THC40002","T HIDRAULICO CED40 2","Otro",50,28.58,"4053294000002583296"],
["THC40034","T HIDRAULICO CED40 3/4","Otro",49,6.45,"4053294000025453002"],
["TH12128P4","T HORIZONTAL DE 12 TIPO Z RADIO 8 TH-1212-8-","Otro",8,686.04,"4053294000024969268"],
["TRD00034","T RECTA DURMAN 3/4","Otro",8,191.47,"4053294000002583315"],
["TE300LTS","TANQUE ESTACIONARIO MODE 300 LTS","Otro",2,7157.74,"4053294000006989606"],
["GASMP000","TANQUE GAS MAP","Otro",38,179.81,"4053294000002583334"],
["QOC16UF","TAPA CENTRO DE CARGA 12C EMPOTRAR QOC16UF","Otro",11,1126.65,"4053294000002583353"],
["QOC24UF","TAPA CENTRO DE CARGA 24C EMPOTRAR QOC24UF","Otro",5,631.89,"4053294000002583391"],
["QOC30UF","TAPA CENTRO DE CARGA 30C EMPOTRAR QOC30UF","Otro",5,854.74,"4053294000003744498"],
["QOC42UF","TAPA CENTRO DE CARGA 42C EMPOTRAR QOC42UF","Otro",1,936.07,"4053294000005647208"],
["TDC00002","TAPA CONTACTO DOBLE 5325 OCHO","Otro",0,0,"4053294000002583412"],
["TDC00001","TAPA CONTACTO DOBLE 5325W CUADRADO","Otro",230,16.98,"4053294000002583431"],
["TDCUA4X4","TAPA DE DUCTO CUADRADO 4X4","Otro",17,88.0,"4053294000002583450"],
["TDCUA6X6","TAPA DE DUCTO CUADRADO 6X6","Otro",221,154.05,"4053294000002583469"],
["TDCUA8X8","TAPA DE DUCTO CUADRADO 8X8","Otro",2,421.55,"4053294000029697371"],
["QDTERM10","TAPA DE TERMINACION PARA CABLE ENHPASE QD-TE","Otro",1,196.44,"4053294000028076481"],
["TESPQOFP","TAPA ESPACIADORA PARA CENTRO DE CARGA QOFP","Otro",34,43.81,"4053294000002583488"],
["COVERV5","TAPA PARA RACK PYTES V5 V-BOX-IC","Otro",1,412.15,"4053294000012823490"],
["TRC404040","TAPA REGISTRO DE CONCRETO PREFABRICADO 40X40","Otro",16,166.92,"4053294000003824916"],
["TRC506080","TAPA REGISTRO DE CONCRETO PREFABRICADO 50X60","Otro",1,800.0,"4053294000003824990"],
["QDSEAL10","TAPA SELLADORA PARA CONECTOR ENPHASE QD-SEAL","Otro",1,60.63,"4053294000028076506"],
["SMTTS4OPT","TAPA TS4 TIGO PARA OPTIMIZACION POR PANEL SM","Panel",0,0,"4053294000002583526"],
["TR04603","TAPON DE RADIADOR 16LB G046627","Otro",1,450.0,"4053294000004573249"],
["TH000002","TAPON PVC HIDRAULICO CED40 2","Otro",3,9.08,"4053294000002583583"],
["TEXTZ038","TAQUETE EXPANSIVO TIPO Z 3/8","Otro",5533,-2.77,"4053294000002583602"],
["TMP0014","TAQUETE MARIPOSA 1/4","Otro",27,24.0,"4053294000002583621"],
["TQPB0038","TAQUETE PLASTICO BLANCO 3/8","Otro",23255,0.63,"4053294000002583640"],
["VFX3648TAC","TARJETA AC PARA INVERSOR VFX3648 T AC","Otro",1,2805.0,"4053294000002583659"],
["NSRAB001XX","TARJETA ADAPTADORA NSR-AB001-XX","Otro",86,1050.79,"4053294000004472076"],
["472734","TARJETA CON TABLERO PARA BOMBA DE CALOR PUR-","Otro",2,7850.0,"4053294000022198636"],
["SWDMUS10","TARJETA DE COMUNICACION SPEEDWIRE/WEBCONNECT","Otro",3,2527.56,"4053294000002583678"],
["VFX3648TC","TARJETA DE CONTROL PARA INVERSOR VFX3648 T C","Otro",3,1766.3,"4053294000002583697"],
["VFX3648TFX","TARJETA FET FX48V PARA INVERSOR VFX3648 T FX","Otro",1,5440.0,"4053294000002583716"],
["500131","TARJETA FRONIUS ECOFIL15US","Otro",1,4900.0,"4053294000029643053"],
["TH12R082A","TEE 12 PULGADAS RADIO 08 TH-12R082A","Otro",1,1008.68,"4053294000017840001"],
["TLIQUID","TEFLON LIQUIDO 233ML","Otro",22,126.13,"4053294000005663184"],
["TEMP310","TEMPORIZADOR INDUSTRIAL DIGITAL 4 EVENTOS","Otro",1,688.79,"4053294000006499390"],
["L11200AB","TERMINAL AC BUSS BAR L1 1200A-B","Otro",33,2041.4,"4053294000002583735"],
["CIQ6","TERMINAL CAP IQ6","Otro",0,0,"4053294000003745168"],
["SGB4414","TERMINAL DE CONEXION A TIERRA DE ALUMINIO SG","Otro",12,18.0,"4053294000002583754"],
["34857","TERMINAL ESPADA AMARILLA CAL 12-10","Otro",337,3.03,"4053294000004444314"],
["26741","TERMINAL ESPADA AZUL CAL 16-14","Otro",277,3.61,"4053294000004444287"],
["TFCAL1614","TERMINAL FERRULE CAL 16-14","Otro",10,12.0,"4053294000003807362"],
["TH1210","TERMINAL HEMBRA CAL 12-10","Otro",24,10.0,"4053294000022554055"],
["TH2218","TERMINAL HEMBRA CAL 22-18","Otro",136,1.38,"4053294000005790385"],
["TM1210","TERMINAL MACHO CAL 12-10","Otro",106,5.0,"4053294000005790434"],
["TM1614","TERMINAL MACHO CAL 16-14","Otro",51,10.0,"4053294000022554086"],
["TO141210","TERMINAL OJILLO 1/4 AMARILLA CAL 12-10","Otro",355,3.25,"4053294000005790234"],
["TO3161210","TERMINAL OJILLO 3/16 AMARILLA CAL 12-10","Otro",24,5.0,"4053294000005790336"],
["TO381210","TERMINAL OJILLO 3/8 AMARILLA CAL 12-10","Otro",125,5.78,"4053294000005790283"],
["TTC10","TERMINAL TUBULAR CAL 10","Otro",100,5.0,"4053294000005790483"],
["TTC2","TERMINAL TUBULAR CAL 2","Otro",50,5.0,"4053294000005790581"],
["TTC6","TERMINAL TUBULAR CAL 6","Otro",98,5.0,"4053294000005790532"],
["TZELA414","TERMINAL ZAPATA ELECTRICA  ABIERTA 4-14 AWG","Otro",4122,29.51,"4053294000002583830"],
["TG02482","TERMOSTATO GENERAC 0G49690203","Otro",1,2100.0,"4053294000004573270"],
["THINNER1","THINNER LITRO","Otro",244,48.49,"4053294000002583851"],
["TMTBT06114","TORNIBROCA TEK NO6X1/14","Otro",22250,0.31,"4053294000008195088"],
["TMTLT812","TORNILATH 8X1/2","Otro",20250,0.27,"4053294000008195117"],
["T516X112","TORNILLO 5/16 X 1 1/2","Otro",4276,275.78,"4053294000002583872"],
["T516X114","TORNILLO 5/16 X 1 1/4","Otro",443,7.57,"4053294000002583891"],
["T516X212","TORNILLO 5/16 X 2 1/2","Otro",1448,8.34,"4053294000002583910"],
["T516X214","TORNILLO 5/16 X 2 1/4","Otro",1491,16.64,"4053294000002583929"],
["T516X234","TORNILLO 5/16 X 2 3/4","Otro",1186,-10.2,"4053294000002583948"],
["T516X034","TORNILLO 5/16 X 3/4","Otro",22148,-3.11,"4053294000002583967"],
["T516X004","TORNILLO 5/16 X 4","Otro",2938,43.43,"4053294000002583986"],
["THI7161","TORNILLO HEX INOX 7/16 X 1","Otro",93,15.52,"4053294000028076141"],
["TIM520MM","TORNILLO INOX M5 X 20 MM (A-270)","Otro",4121,-0.29,"4053294000002584005"],
["TRZMX1249144","TRAMO RECTO CHAROLA TIPO ESCALERA 12 3.66MTS","Otro",7,2088.5,"4053294000016841409"],
["TR1209P4","TRAMO RECTO DE CHAROLA DE 24 DE ANCHO TR-120","Otro",31,1644.04,"4053294000024969163"],
["1250250","TRANSFORMADOR DE CORRIENTE ACCU-CT ACTL-1250","Otro",4,999.6,"4053294000002584691"],
["1250400","TRANSFORMADOR DE CORRIENTE ACCU-CT ACTL-1250","Otro",12,1245.75,"4053294000002584710"],
["CT200SEI","TRANSFORMADOR DE CORRIENTE CT-200 SPLIT ENVO","Otro",23,362.64,"4053294000002584729"],
["CT200A","TRANSFORMADOR DE CORRIENTE CT-200A","Otro",0,0,"4053294000003745205"],
["ECS36400","TRANSFORMADOR DE CORRIENTE CT-400A ECS36-400","Otro",32,1348.71,"4053294000014710203"],
["ECS36600","TRANSFORMADOR DE CORRIENTE CT-400A ECS36-600","Otro",3,1448.09,"4053294000015397555"],
["TC160602","TRANSFORMADOR DE CORRIENTE CTK160602-300A/15","Otro",3,1428.0,"4053294000004573118"],
["TC160702","TRANSFORMADOR DE CORRIENTE CTK160702-300A/5A","Otro",18,1123.71,"4053294000004847892"],
["ECS20200","TRANSFORMADOR DE CORRIENTE ECS20-200 TC","Otro",16,880.24,"4053294000002584653"],
["ECS20300","TRANSFORMADOR DE CORRIENTE ECS20-300 TC","Otro",27,923.95,"4053294000007067720"],
["CT600SPLIT","TRANSFORMADOR DE CORRIENTE ENPHASE CT-600-SP","Otro",7,2705.76,"4053294000028076406"],
["FSM100","TRANSFORMADOR DE CORRIENTE FRONIUS CT V 100A","Otro",13,682.79,"4053294000002584767"],
["FSM250","TRANSFORMADOR DE CORRIENTE FRONIUS CT V 250A","Otro",15,901.69,"4053294000002584786"],
["TC016100","TRANSFORMADOR DE CORRIENTE JD-SCT-016-100","Otro",7,559.05,"4053294000002584805"],
["TC024100","TRANSFORMADOR DE CORRIENTE JD-SCT-024-100","Otro",15,419.74,"4053294000002584824"],
["TC024200","TRANSFORMADOR DE CORRIENTE JD-SCT-024-200","Otro",4,953.7,"4053294000002749295"],
["TC036400","TRANSFORMADOR DE CORRIENTE JD-SCT-036-400","Otro",4,2491.5,"4053294000003586002"],
["CTS124R200","TRANSFORMADOR DE CORRIENTE NSR 200A/100MV CT","Otro",4,256.44,"4053294000004232077"],
["CTS136R500","TRANSFORMADOR DE CORRIENTE NSR 500A/100MV CT","Otro",4,256.44,"4053294000004232096"],
["T3FL150N3R","TRANSFORMADOR TRIFASICO TIPO SECO LAYMON 150","Otro",1,143843.0,"4053294000003745475"],
["TRAVESA\u00d1O","TRAVESAÑO PARA ESTRUCTURA","Otro",286,113.49,"4053294000003967500"],
["TTC00001","TUBO COBRE 1","Otro",53,2058.4,"4053294000002584026"],
["TTC00114","TUBO COBRE 1 1/4","Otro",7,1291.6,"4053294000002584045"],
["TTC00012","TUBO COBRE 1/2","Otro",55,801.29,"4053294000002584064"],
["TTC00034","TUBO COBRE 3/4","Otro",109,952.56,"4053294000002584083"],
["GM78094","TUBO DE ESCAPE FLEXIBLE KOHLER GM78094","Otro",1,10546.73,"4053294000005663278"],
["TDPPE001","TUBO DURMAN PE AL PE 1","Otro",40,71.51,"4053294000021367275"],
["TDPPE034","TUBO DURMAN PE AL PE 3/4","Otro",63,43.14,"4053294000002584881"],
["TTGPD001","TUBO GALV PARED DELGADA 1","Otro",89,166.79,"4053294000002584102"],
["TTGPD112","TUBO GALV PARED DELGADA 1 1/2","Otro",72,246.58,"4053294000002584121"],
["TTGPD114","TUBO GALV PARED DELGADA 1 1/4","Otro",88,211.33,"4053294000002584140"],
["TTGPD012","TUBO GALV PARED DELGADA 1/2","Otro",12,85.11,"4053294000002584159"],
["TTGPD002","TUBO GALV PARED DELGADA 2","Otro",128,358.86,"4053294000002584178"],
["TTGPD003","TUBO GALV PARED DELGADA 3","Otro",4,788.3,"4053294000002584197"],
["TTGPD034","TUBO GALV PARED DELGADA 3/4","Otro",77,102.76,"4053294000002584216"],
["TTGPG001","TUBO GALV PARED GRUESA 1","Otro",98,275.06,"4053294000002584235"],
["TTGPG112","TUBO GALV PARED GRUESA 1 1/2","Otro",253,322.61,"4053294000002584254"],
["TTGPG114","TUBO GALV PARED GRUESA 1 1/4","Otro",122,381.88,"4053294000002584273"],
["TTGPG012","TUBO GALV PARED GRUESA 1/2","Otro",16,147.15,"4053294000002584292"],
["TTGPG002","TUBO GALV PARED GRUESA 2","Otro",302,593.52,"4053294000002584311"],
["TTGPG212","TUBO GALV PARED GRUESA 2 1/2","Otro",11,6.0,"4053294000002584330"],
["TTGPG034","TUBO GALV PARED GRUESA 3/4","Otro",93,156.29,"4053294000002584349"],
["TTLSA001","TUBO LIQUID TIGHT SIN ALMA DE ACERO 1","Otro",641,58.77,"4053294000002584900"],
["TTLSA112","TUBO LIQUID TIGHT SIN ALMA DE ACERO 1 1/2","Otro",1156,125.34,"4053294000002584919"],
["TTLSA114","TUBO LIQUID TIGHT SIN ALMA DE ACERO 1 1/4","Otro",1183,80.39,"4053294000002584938"],
["TTLSA002","TUBO LIQUID TIGHT SIN ALMA DE ACERO 2","Otro",1442,194.71,"4053294000002584957"],
["TTLSA034","TUBO LIQUID TIGHT SIN ALMA DE ACERO 3/4","Otro",490,42.63,"4053294000002584976"],
["TTPVC803","TUBO PVC CED80 4","Otro",1,1210.33,"4053294000002584368"],
["TTPVC001","TUBO PVC ELECTRICO CED40 1","Otro",434,57.91,"4053294000002584387"],
["TTPVC112","TUBO PVC ELECTRICO CED40 1 1/2","Otro",467,92.77,"4053294000002584406"],
["TTPVC114","TUBO PVC ELECTRICO CED40 1 1/4","Otro",242,79.0,"4053294000002584425"],
["TTPVC012","TUBO PVC ELECTRICO CED40 1/2","Otro",24,27.35,"4053294000002584444"],
["TTPVC002","TUBO PVC ELECTRICO CED40 2","Otro",924,132.64,"4053294000002584463"],
["TTPVC212","TUBO PVC ELECTRICO CED40 2 1/2","Otro",89,211.89,"4053294000002584482"],
["TTPVC003","TUBO PVC ELECTRICO CED40 3","Otro",231,284.06,"4053294000002584501"],
["TTPVC034","TUBO PVC ELECTRICO CED40 3/4","Otro",195,39.17,"4053294000002584520"],
["TTPVC004","TUBO PVC ELECTRICO CED40 4","Otro",311,367.88,"4053294000002584539"],
["TTPH4002","TUBO PVC HIDRAULICO CED40 2","Otro",58,151.64,"4053294000005338989"],
["TTPH4034","TUBO PVC HIDRAULICO CED40 3/4","Otro",153,25.86,"4053294000025453033"],
["TUERCA038","TUERCA 3/8","Otro",13688,4.33,"4053294000002585054"],
["TUERCA516","TUERCA 5/16","Otro",30755,-3.94,"4053294000002585073"],
["TBINOXM5","TUERCA BRIDA INOX M5 (A-270)","Otro",4215,-0.64,"4053294000002585092"],
["THI716","TUERCA HEX INOX 7/16","Otro",93,12.93,"4053294000028076186"],
["TIP00000","TUERCA IZQUIERDA PARA PIG TAIL","Otro",24,23.21,"4053294000002585111"],
["TUNIC001","TUERCA UNION DE COBRE 1","Otro",25,92.5,"4053294000002585132"],
["TUNIC112","TUERCA UNION DE COBRE 1 1/2","Otro",2,357.69,"4053294000003807325"],
["TUNIC114","TUERCA UNION DE COBRE 1 1/4","Otro",4,232.75,"4053294000002585151"],
["TUNIC012","TUERCA UNION DE COBRE 1/2","Otro",25,23.0,"4053294000002585170"],
["TUNIC034","TUERCA UNION DE COBRE 3/4","Otro",60,77.1,"4053294000002585189"],
["TUNIP002","TUERCA UNION DE PVC 2","Otro",95,115.99,"4053294000005717941"],
["TTUNL4X2","UNICANAL LISO 4X2","Otro",33,107.48,"4053294000002584558"],
["TTUNL4X4","UNICANAL LISO 4X4","Otro",5,207.81,"4053294000002584577"],
["TTUNP4X2","UNICANAL PERFORADO 4X2","Otro",271,135.85,"4053294000002584596"],
["TTUNP4X4","UNICANAL PERFORADO 4X4","Otro",22,197.27,"4053294000002584615"],
["MC050","UNIDAD DE CONTROL BATERIA RENON EXTREME HV 3","Otro",116,10048.5,"4053294000018094713"],
["MC300","UNIDAD DE CONTROL BATERIA RENON EXTREME LV 3","Otro",55,11297.06,"4053294000018094631"],
["HVBCU","UNIDAD DE CONTROL DE BATERIA PYTES 200V-870V","Otro",24,15943.51,"4053294000004881085"],
["UDCES000","UNION DOBLE CANAL PARA ESTRUCTURA","Otro",218,10.94,"4053294000002585208"],
["UDSES000","UNION DOBLE SOLERA PARA ESTRUCTURA","Otro",184,42.67,"4053294000002585227"],
["NSRCANUSB","USB CAN NSR-CAN-USB","Otro",4,4063.97,"4053294000006874007"],
["VC000002","VALVULA CHECK 2","Otro",0,0,"4053294000002585246"],
["VCRHC402","VALVULA CHECK ROSCABLE HIDRAULICO CED40 2","Otro",15,762.92,"4053294000002585284"],
["VID00034","VALVULA DE INSERCION 3/4 DURMAN","Otro",6,106.17,"4053294000003586202"],
["VPPC4002","VALVULA DE PASO PVC CED40 2","Otro",47,108.59,"4053294000002585303"],
["VPR1X14G","VALVULA DE PASO ROSCABLE DE 1 X 1/4 GIRO","Otro",3,219.99,"4053294000002585322"],
["VPR34X14G","VALVULA DE PASO ROSCABLE DE 3/4 X 1/4 GIRO","Otro",3,172.5,"4053294000002585341"],
["VPS1X14G","VALVULA DE PASO SOLDABLE DE 1 X 1/4 GIRO","Otro",21,237.45,"4053294000002585360"],
["VPS34X14G","VALVULA DE PASO SOLDABLE DE 3/4 X 1/4 GIRO","Otro",41,159.91,"4053294000002585379"],
["VEHC4034","VALVULA ESFERICA HIDRAULICO CED40 3/4","Otro",24,52.98,"4053294000025444909"],
["TV000038","VARILLA 3/8","Otro",15,137.93,"4053294000002584634"],
["TARCO038","VARILLA CORRUGADA 3/8","Otro",424,128.47,"4053294000005801335"],
["VARTIERR","VARILLA DE TIERRA FISICA 1 MT","Otro",34,90.33,"4053294000002585398"],
["VAR583M","VARILLA DE TIERRA FISICA 5/8 3 MT","Otro",16,259.14,"4053294000022811089"],
["VE12X091","VARILLA ENROSCADA 1/2 X 91 CMS","Otro",15,49.69,"4053294000002585417"],
["VE38X091","VARILLA ENROSCADA 3/8 X 91 CMS","Otro",436,19.24,"4053294000002585436"],
["VEI12X91","VARILLA ENROSCADA INOX 1/2 X 91 CMS","Otro",45,133.0,"4053294000018269384"],
["VEi38X91","VARILLA ENROSCADA INOX 3/8 X 91 CMS","Otro",485,91.47,"4053294000018269415"],
["VE3115RL","VENTILADOR AXIAL 3115RL-04W-B50-ERX FRONIUS","Otro",5,357.0,"4053294000003745242"],
["SPARE002","VENTILADOR DE REPUESTO OUTBACK SPARE 002","Otro",1,491.81,"4053294000002585455"],
["VGMN3AHF","VENTILADOR GABINETE METALICO NEMA 3R FILTRO ","Otro",1,7343.37,"4053294000027213278"],
["VENFM80","VENTILADOR PARA FM80","Otro",3,409.02,"4053294000002585474"],
["VOLTEADOR","VOLTEADOR 11X5 DE ALUMINIO","Otro",0,0,"4053294000006012835"],
["WCC20000","WALLBOX CARGADOR COMMANDER 2 22KW/5M/T2/4G/B","Otro",1,17408.0,"4053294000002585493"],
["DONGLE","WIFI ETHERNET DONGLE SOL-ARK","Otro",4,2500.0,"4053294000015221565"],
["YESO40K","YESO 40KG","Otro",4,189.74,"4053294000005801405"],
["ZMADE500L","ZAPATA MECANICA BIMETALICA ESC 3P CAL 500 TI","Otro",6,750.0,"4053294000002585531"],
["ZAEST200","ZAPATA PARA ANCLAJE DE ESTRUCTURA DOS OJILLO","Otro",1596,31.5,"4053294000002585550"],
["ZAEST100","ZAPATA PARA ANCLAJE DE ESTRUCTURA UN OJILLOS","Otro",391,31.32,"4053294000002585569"],
["ZP120000","ZAPATA PARA PERGOLA UN OJILLO 1/2","Otro",283,30.21,"4053294000002585607"],
["ZC101012","ZAPATA PONCHABLE CAL 1/0 AWG OJILLO 1/2","Otro",4,95.0,"4053294000003807399"],
["ZC100138","ZAPATA PONCHABLE CAL 1/0 AWG OJILLO 3/8","Otro",27,87.51,"4053294000002585626"],
["ZC101038","ZAPATA PONCHABLE CAL 1/0 AWG OJILLO 3/8","Otro",4,95.0,"4053294000005749466"],
["ZC02B112","ZAPATA PONCHABLE CAL 2 AWG BIMETALICA OJILLO","Otro",0,0,"4053294000005749579"],
["ZC220012","ZAPATA PONCHABLE CAL 2 AWG DOS OJILLO 1/2","Otro",16,75.0,"4053294000002585645"],
["ZC210012","ZAPATA PONCHABLE CAL 2 AWG OJILLO 1/2","Otro",42,165.0,"4053294000002585664"],
["ZC210014","ZAPATA PONCHABLE CAL 2 AWG OJILLO 1/4","Otro",0,0,"4053294000002585683"],
["ZC210038","ZAPATA PONCHABLE CAL 2 AWG OJILLO 3/8","Otro",84,78.15,"4053294000002585702"],
["ZC210516","ZAPATA PONCHABLE CAL 2 AWG OJILLO 5/16","Otro",34,75.0,"4053294000002585721"],
["ZPC20212","ZAPATA PONCHABLE CAL 2/0 AWG DOS OJILLO 1/2","Otro",13,85.0,"4053294000002585740"],
["ZC201038","ZAPATA PONCHABLE CAL 2/0 AWG DOS OJILLO 3/8","Otro",39,143.66,"4053294000002585759"],
["ZPC20138","ZAPATA PONCHABLE CAL 2/0 AWG OJILLO 3/8","Otro",76,109.08,"4053294000002585778"],
["ZC250112","ZAPATA PONCHABLE CAL 250 OJILLO 1/2","Otro",17,133.66,"4053294000002585797"],
["ZC301012","ZAPATA PONCHABLE CAL 3/0 AWG OJILLO 1/2","Otro",18,120.95,"4053294000002585816"],
["ZC300238","ZAPATA PONCHABLE CAL 300 AWG DOS OJILLO 3/8","Otro",19,210.08,"4053294000006984030"],
["ZC300112","ZAPATA PONCHABLE CAL 300 OJILLO 1/2","Otro",28,226.93,"4053294000002585835"],
["ZC350B12","ZAPATA PONCHABLE CAL 350 BIMETALICA OJILLO 1","Otro",16,121.44,"4053294000002585854"],
["ZC350112","ZAPATA PONCHABLE CAL 350 OJILLO 1/2","Otro",45,48.0,"4053294000002585873"],
["ZC04B114","ZAPATA PONCHABLE CAL 4 AWG BIMETALICA OJILLO","Otro",32,106.26,"4053294000005749384"],
["ZC04B138","ZAPATA PONCHABLE CAL 4 AWG BIMETALICA OJILLO","Otro",70,99.0,"4053294000005749425"],
["ZC410038","ZAPATA PONCHABLE CAL 4 AWG OJILLO 3/8","Otro",367,55.59,"4053294000002585892"],
["ZC40B138","ZAPATA PONCHABLE CAL 4/0 AWG BIMETALICA OJIL","Otro",6,98.1,"4053294000002585911"],
["ZP402012","ZAPATA PONCHABLE CAL 4/0 AWG DOS OJILLO 1/2","Otro",29,25.0,"4053294000002585930"],
["ZC401012","ZAPATA PONCHABLE CAL 4/0 AWG OJILLO 1/2","Otro",67,153.67,"4053294000005749538"],
["ZC401038","ZAPATA PONCHABLE CAL 4/0 AWG OJILLO 3/8","Otro",827,166.17,"4053294000002585949"],
["ZC4/0516","ZAPATA PONCHABLE CAL 4/0 AWG OJILLO 5/16","Otro",0,0,"4053294000002585968"],
["ZC500012","ZAPATA PONCHABLE CAL 500 OJILLO 1/2","Otro",33,463.77,"4053294000026690223"],
["ZC500038","ZAPATA PONCHABLE CAL 500 OJILLO 3/8","Otro",7,325.22,"4053294000024975112"],
["ZC06B114","ZAPATA PONCHABLE CAL 6 AWG BIMETALICA OJILLO","Otro",12,22.4,"4053294000005749302"],
["ZC06B138","ZAPATA PONCHABLE CAL 6 AWG BIMETALICA OJILLO","Otro",8,106.26,"4053294000002585987"],
["ZC610014","ZAPATA PONCHABLE CAL 6 AWG OJILLO 1/4","Otro",182,48.64,"4053294000002586006"],
["ZC610038","ZAPATA PONCHABLE CAL 6 AWG OJILLO 3/8","Otro",104,44.15,"4053294000002586025"],
["ZC610516","ZAPATA PONCHABLE CAL 6 AWG OJILLO 5/16","Otro",163,53.09,"4053294000002586044"],
["ZC08B114","ZAPATA PONCHABLE CAL 8 AWG BIMETALICA OJILLO","Otro",0,0,"4053294000005749343"],
["ZC810014","ZAPATA PONCHABLE CAL 8 AWG OJILLO 1/4","Otro",175,117.42,"4053294000002586063"],
["ZC810038","ZAPATA PONCHABLE CAL 8 AWG OJILLO 3/8","Otro",75,96.08,"4053294000002586082"]
];
const SEED_CATALOGO = Object.fromEntries(CAT_ROWS.map(([sku,d,c,e,v,i]) => [sku, { descripcion: d, categoria: c, existencia: e, costoVigente: v, itemId: i }]));

const SEED_FLETES = [
  { id: uid(), tramo: "Flete internacional origen → San Diego", proveedor: "Según proveedor", tarifa: 0, moneda: "USD", incrementable: true },
  { id: uid(), tramo: "Cruce San Diego → Tijuana", proveedor: "Agencia Perezgrovas", tarifa: 648, moneda: "USD", incrementable: true },
  { id: uid(), tramo: "Flete Tijuana → Los Cabos", proveedor: "Transportista terrestre", tarifa: 20000, moneda: "MXN", incrementable: false },
];

const CONCEPTOS_FIJOS = [
  { concepto: "DTA", metodo: "valor", moneda: "MXN", capitaliza: true, proveedor: "SAT (vía agente)" },
  { concepto: "IGI", metodo: "manual", moneda: "MXN", capitaliza: true, proveedor: "SAT (vía agente)" },
  { concepto: "Prevalidación", metodo: "valor", moneda: "MXN", capitaliza: true, proveedor: "SAT (vía agente)" },
  { concepto: "Honorarios + servicios agente", metodo: "valor", moneda: "MXN", capitaliza: true, proveedor: "Agencia Perezgrovas" },
  { concepto: "Cuenta de Gastos Americana (ICC)", metodo: "valor", moneda: "MXN", capitaliza: true, proveedor: "Agencia Perezgrovas" },
  { concepto: "IVA de importación", metodo: "valor", moneda: "MXN", capitaliza: false, proveedor: "SAT (vía agente)" },
];

const METODOS = { valor: "Por valor FOB", peso: "Por peso", cantidad: "Por cantidad", iguales: "Partes iguales", manual: "Manual por partida" };
const ESTADOS_DOC = { estimado: "Estimado", cotizacion: "Cotización", final: "Factura final" };
const CATS = ["Panel", "Inversor", "Batería", "Otro"];
const UMBRAL = 0.03;

/* Saldos reales tomados del modelo de flujo (13-jul-2026) */
// IDS FIJOS, NO uid().  [7-nov-2026]
//
// `iso3-cuentas` nunca se ha guardado en la base: la app cae en esta semilla en
// CADA carga, y `uid()` le daba un id nuevo a cada cuenta cada vez. Una
// operación guardada hoy quedaba huérfana mañana —su `cuentaId` ya no existía—
// y el saldo de esa cuenta dejaba de contarla, en silencio. Con ids fijos el
// movimiento sigue apuntando a la misma cuenta aunque nadie guarde el catálogo.
//
// `ultimos` son los últimos dígitos de la cuenta, los que imprime el
// comprobante del banco («Mifel MXN ****1360»). Es con lo que el campo smart
// de egresos adivina de dónde salió el pago. Se editan en Tesorería → Resumen.
const SEED_CUENTAS = [
  { id: "banregio-mxn", nombre: "Banregio", moneda: "MXN", saldo: 154237.98, ultimos: "" },
  { id: "banregio-usd", nombre: "Banregio", moneda: "USD", saldo: 68802.06, ultimos: "" },
  { id: "mifel-mxn", nombre: "Mifel", moneda: "MXN", saldo: 702928.75, ultimos: "1360" },
  { id: "mifel-usd", nombre: "Mifel", moneda: "USD", saldo: 1217.68, ultimos: "" },
  { id: "bbva-mxn", nombre: "BBVA", moneda: "MXN", saldo: 419917.12, ultimos: "" },
  { id: "bbva-usd", nombre: "BBVA", moneda: "USD", saldo: 115019.88, ultimos: "" },
  { id: "caja-mxn", nombre: "Caja", moneda: "MXN", saldo: 36159.0, ultimos: "" },
  { id: "caja-usd", nombre: "Caja", moneda: "USD", saldo: 1222.0, ultimos: "" },
];

/* ---------------------------------------------------------------------------
   COMO SE ESCRIBE EL NOMBRE DE UNA CUENTA  [7-nov-2026]

   Fran: «el movimiento pusimos la cuenta BBVA Dólares USD pero la cuenta en
   Zoho se llama BBVA Dólares».

   No eran dos cuentas: era una sola con la moneda pegada atrás. La app
   escribía `nombre + " " + moneda`, y como Zoho ya la llama «BBVA Dólares»,
   en pantalla salía «BBVA Dólares USD» y parecía otra. Eso hace dudar de a
   qué cuenta se registró un pago, que es lo último que uno quiere dudar.

   El nombre sale TAL CUAL de Zoho, sin añadirle nada. El primer intento le
   pegaba la moneda cuando el nombre no la decía, y volvió a pasar lo mismo por
   el otro lado: salía «BBVA Prestamo 009666387611 · MXN» y en Zoho esa cuenta
   se llama «BBVA Prestamo 009666387611» a secas.

   Fran: «así no sale en Zoho, que sea idéntico PARA EVITAR FALLOS». Y tiene
   razón: quien escoge una cuenta está buscando en pantalla el nombre que vio
   en Zoho. Cualquier adorno —aunque sea correcto— obliga a traducir, y
   traducir es donde se escoge la cuenta equivocada.

   La moneda no se pierde: la tabla de cuentas tiene su columna, y el campo del
   importe dice MONTO (USD) o MONTO (MXN) según la cuenta escogida.
--------------------------------------------------------------------------- */
const rotuloCuenta = (c) => String(c?.nombre || "").trim();

// DE QUÉ CUENTA SALIÓ EL PAGO.  [7-nov-2026]
// Fran: «el comprobante de pago dice qué banco y la terminación de la cuenta
// origen». Primero se compara la terminación, que es exacta; si la cuenta no
// la tiene capturada, se cae al nombre del banco con la moneda. Si ni así,
// NO se adivina: se pide que la escojan a mano.
// Palabras que no distinguen a un banco de otro. Sin quitarlas, «Banca Mifel
// Pesos» y «Banca Mifel Dólares» empatan con cualquier cosa que diga BANCA.
const RUIDO_BANCO = new Set(["BANCA", "BANCO", "PESOS", "DOLARES", "MXN", "USD", "SA", "CV", "DE",
  "CUENTA", "EFECTIVO", "INVERSION", "FONDO", "FONDOS", "CHICA", "TARJETA", "CREDITO", "DEBITO"]);
const señas = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
  .split(/[^A-Z0-9]+/).filter((t) => t.length > 2 && !RUIDO_BANCO.has(t));

const cuentaDelPago = (pago, cuentas) => {
  const fin = String(pago?.cuentaOrigen || "").replace(/\D/g, "").slice(-4);
  if (fin) {
    const c = (cuentas || []).find((x) => String(x.ultimos || "").replace(/\D/g, "").slice(-4) === fin);
    if (c) return { cuenta: c, como: `terminación ${fin}` };
  }
  // Las señas del banco del comprobante contra las del nombre de la cuenta, en
  // los dos sentidos: el comprobante dice «Mifel» y Zoho «Banca Mifel Pesos».
  const delBanco = señas(pago?.bancoOrigen);
  const mon = String(pago?.moneda || "MXN").toUpperCase();
  if (delBanco.length) {
    const candidatas = (cuentas || []).filter((x) => señas(x.nombre).some((t) => delBanco.includes(t)));
    const mismaMoneda = candidatas.filter((x) => String(x.moneda || "").toUpperCase() === mon);
    // Entre varias de la misma moneda gana la del nombre más corto: «Banca
    // Mifel Pesos» antes que «Banca Mifel Dólares Inversion».
    const elegida = [...mismaMoneda].sort((a, b) => String(a.nombre).length - String(b.nombre).length)[0];
    if (elegida) return { cuenta: elegida, como: `banco y moneda (${elegida.nombre})` };
    if (candidatas.length === 1) return { cuenta: candidatas[0], como: `banco (${candidatas[0].nombre})` };
  }
  return null;
};

// EL CATALOGO DEL LIBRO DE BANCOS.  [7-nov-2026]
// Fran: «agrega el siguiente catálogo de movimientos... esos los vamos a usar
// para generar el libro de bancos del Excel de Jesús, que es el que calcula el
// estimado de impuestos».
//
// Va TAL CUAL viene del Excel, con sus abreviaturas y su guión al final. No se
// "mejora" ni se traduce: el punto es que la app y la hoja de Jesús hablen el
// mismo idioma. Cambiar «DEP. GARANTIA» por «Depósito en garantía» rompería el
// cruce y nadie se daria cuenta hasta cerrar el mes.
//
// OJO: esto NO es el `tipo` de la operación. El `tipo` (ingreso, egreso,
// traspaso, cambio) es la mecánica: decide si el saldo sube, baja o se mueve
// entre cuentas. Este catálogo es la CLASIFICACIÓN contable, y por eso incluye
// INGRESO, EGRESO y TRASPASO como valores genéricos para cuando no hay algo
// más específico. Son dos columnas distintas en la hoja y aquí también.
const TIPO_BANCOS = [
  "INGRESO", "EGRESO", "TRASPASO", "X COMPROBAR", "DEP. GARANTIA", "DEVOLUCION",
  "NO DEDUCIBLES", "PRESTAMO", "NOMINA", "IMPUESTOS", "IVA IMPORTACION", "DTA",
  "IGI", "PREVALIDACION", "INCREMENTABLES IMPO", "HONORARIOS IMPO", "FINIQUITO",
  "REEMBOLSOS", "NOTA CREDITO", "SERV EXTRANJERO", "EXTRANJERO JR",
  "MATERIAL X IMPORTAR", "MATERIAL IMPORTADO", "GASOLINA", "VIATICOS",
  "CAJA CHICA", "FONACOT", "FLETE EXTRANJERO", "-",
];

// CÓMO SE LLAMA CADA FORMA DE PAGO **EN ZOHO**.  [7-nov-2026]
//
// Fran: «te inventaste un método de pago que se llama banktransfer y ya
// teníamos uno que se llama Bank Transfer; hay que usar los que están dados de
// alta en Zoho».
//
// Zoho acepta cualquier cadena en `payment_mode` y da de alta un modo nuevo si
// no la reconoce. Por eso mandar "banktransfer" creó un gemelo del "Bank
// Transfer" que ya existía. Dos modos que significan lo mismo ensucian los
// reportes y nadie los vuelve a juntar.
//
// Los de los pagos de CLIENTES en esta organización están en español del SAT
// ("Transferencia electrónica de fondos", "Cheque nominativo", "Efectivo",
// "Tarjeta de crédito"); el de proveedores que Fran vio se llama "Bank
// Transfer". Lo que no esté confirmado cae en el más seguro y la pantalla
// SIEMPRE enseña la cadena exacta que se va a mandar, para corregirla aquí en
// vez de descubrirla en el reporte del mes.
const MODO_ZOHO = {
  "TRANSFERENCIA": "Bank Transfer",
  "DISPERSION": "Bank Transfer",
  "CARGO AUT.": "Bank Transfer",
  "CAMBIO DIVISA": "Bank Transfer",
  "EFECTIVO": "Efectivo",
  "DEP. EFECTIVO": "Efectivo",
  "CHEQUE": "Cheque nominativo",
  "TARJ. CREDITO": "Tarjeta de crédito",
  "TARJ. DEBITO": "Bank Transfer",
  "NOTA CREDITO": "Bank Transfer",
};
const modoZohoDe = (fp) => MODO_ZOHO[String(fp || "").toUpperCase()] || "Bank Transfer";

// LO QUE NUNCA VA A TRAER FACTURA.  [7-nov-2026]
//
// Fran: «las comisiones bancarias no generan factura, por lo que no debe
// escribir PENDIENTE; se registra como gasto en Zoho y se pone de referencia
// el folio del ingreso que generó la comisión».
//
// PENDIENTE significa «viene una factura y hay que amarrarla». Ponérselo a un
// cargo bancario deja un pendiente que nadie va a poder cerrar nunca, y a los
// tres meses la lista de pendientes es puro ruido que ya nadie revisa.
//
// El banco no factura sus comisiones ni sus intereses: los cobra. Por eso
// estos conceptos van derecho a gasto, y su referencia no es un folio fiscal
// sino el FOLIO DEL MOVIMIENTO QUE LOS GENERÓ — el depósito que cobró la
// comisión. Así el cargo queda amarrado a su causa y se puede auditar.
const SIN_CFDI = /COMISION|COMISIONES|BANCARIA|TASAS BANCARIAS|INTERES|CARGOS DE TARJETA|CAMBIO DIVISA|PERDIDAS DE CAMBIO|GANANCIAS O PERDIDAS/;
const noLleva  = (concepto) => SIN_CFDI.test(String(concepto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase());

const FORMAS_PAGO = [
  "CHEQUE", "EFECTIVO", "TRANSFERENCIA", "TARJ. CREDITO", "TARJ. DEBITO",
  "DISPERSION", "DEP. EFECTIVO", "CARGO AUT.", "NOTA CREDITO", "CAMBIO DIVISA",
];

// Los de antes. Se quedan porque hay movimientos viejos guardados con estos
// valores y la pantalla los tiene que seguir pudiendo mostrar.
const CAT_INGRESO = ["Anticipo", "Aviso de embarque", "Finiquito", "Pago parcial", "Servicio / PS", "Reembolso", "Otro"];
const CAT_EGRESO = ["Proveedor nacional", "Proveedor local (Cabo)", "Importación", "Renta (fijo)", "Nómina", "IMSS / impuestos", "Préstamo / crédito", "Comisiones", "Gasolina", "Logística", "Gasto interno", "Otro"];
const TIPOS_OP = { ingreso: "Ingreso", egreso: "Egreso", traspaso: "Traspaso entre cuentas", cambio: "Cambio de divisas" };


/* =============================== APP =============================== */

class ErrorBoundary extends Component {
  constructor(p) { super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (this.state.error)
      return (
        <div style={{ padding: 20, fontFamily: "monospace", background: "#fef2f2", color: "#991b1b", minHeight: "100vh" }}>
          <p style={{ fontWeight: 700, marginBottom: 8 }}>Se cayó la app. Manda esta captura:</p>
          {/* El mensaje va PRIMERO y aparte: en Firefox `stack` no lo incluye, y
              sin el mensaje una captura de pantalla no dice que fallo. */}
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 13, fontWeight: 700, marginBottom: 10 }}>{String(this.state.error?.message || this.state.error)}</pre>
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{String(this.state.error?.stack || "")}</pre>
        </div>
      );
    return this.props.children;
  }
}

// El export por defecto NO es App: es esta envoltura con el ErrorBoundary.
// Lo que Root.jsx manda entra por AQUI, y si no se reenvia, App lo recibe
// vacio. Asi estuvo: `perfil` llegaba undefined siempre, la pestana de
// Usuarios nunca aparecia, y como no era un error sino un prop faltante, no
// se quejaba nada. Cualquier prop nuevo que mande Root tiene que pasar por
// estas dos lineas.
export default function AdminImportaciones({ perfil, correo }) {
  return (
    <ErrorBoundary>
      <App perfil={perfil} correo={correo} />
    </ErrorBoundary>
  );
}

// Que pestanas ve cada rol. Un rol que NO este en esta tabla ve todas, que es
// como se comporto la app hasta hoy: agregar un rol aqui es quitar, nunca dar.
//
// OJO: esconder una pestana es comodidad, no permiso. Mientras adm_kv siga sin
// RLS, cualquier cuenta con sesion puede leer los mismos datos desde la consola
// del navegador. El permiso de verdad es el RLS; esto es la puerta, no la
// cerradura.
const PESTANAS_POR_ROL = {
  cobranza: ["proyectos"],
};

// Roles que NO escriben. No es un capricho: a un rol restringido el RLS le
// niega blobs, y un blob negado llega indistinguible de uno vacio. Si la app
// despues guarda lo que tiene en memoria, escribe la semilla encima del dato
// bueno. Pasa de verdad con el analisis de cada obra: sin catalogo de costos,
// el costo cae al precio de venta, el margen sale ~0, y se guarda.
// Leer de menos es una molestia; escribir de menos borra trabajo de otros.
const SOLO_LECTURA = new Set(["cobranza"]);

function App({ perfil, correo }) {
  const [vista, setVista] = useState("proyectos");
  const pestanasDelRol = PESTANAS_POR_ROL[perfil?.role] || null;
  // La pestana de Usuarios NO la gobierna el rol, la gobierna admin_accesos.
  // Si la gobernara el rol, ponerse un rol restringido borraria la pantalla
  // desde donde se cambian los roles — y el unico super se quedaria encerrado,
  // sin nadie que pudiera devolverselo desde la app.
  // Avisos tampoco la gobierna PESTANAS_POR_ROL: es direccion y administracion,
  // decision de Fran el 17-dic-2026. No se colgo de `admin_accesos` porque ese
  // es el candado de las CUENTAS, y quien administra cuentas no es
  // necesariamente quien decide a quien le llegan los correos de material.
  const puedeVer = (k) =>
    k === "ayuda" ? true  // [23-dic-2026] la ayuda la ve todo el mundo
      : k === "usuarios" ? !!perfil?.admin_accesos
      : k === "avisos" ? ["direccion", "administracion"].includes(perfil?.role)
      : !pestanasDelRol || pestanasDelRol.includes(k);
  // Si `vista` quedara en una pantalla no permitida (un estado viejo, un
  // cambio de rol en caliente), cae a proyectos en vez de pintarla.
  const vistaSegura = puedeVer(vista) ? vista : "proyectos";
  // Puente MRP → Proyectos: el MRP conoce el NÚMERO de la OV (SO-01088), no su
  // id interno. Se guarda aquí, se cambia de pestaña, y Proyectos lo resuelve
  // contra su lista y abre la ficha.
  const [irOV, setIrOV] = useState(null);
  const [catalogo, setCatalogo] = useState(null);
  const [fletes, setFletes] = useState(null);
  const [pedimentos, setPedimentos] = useState(null);
  const [cuentas, setCuentas] = useState(null);
  const [operaciones, setOperaciones] = useState(null);
  const [tcFix, setTcFix] = useState(null);
  const [proyData, setProyData] = useState(null);   // datos propios por proyecto: contratado override + pagos manuales
  const [aviso, setAviso] = useState(null);
  const [dark, setDark] = useState(false);

  // Modo oscuro: la clase 'dark' en <html> y la persistencia (por dispositivo) las maneja
  // un script en index.html (window.__isoTheme). Aquí solo reflejamos/alternamos.
  useEffect(() => { setDark(document.documentElement.classList.contains("dark")); }, []);
  const toggleDark = () => {
    let on;
    if (window.__isoTheme) { on = window.__isoTheme.toggle(); }
    else { const el = document.documentElement; el.classList.toggle("dark"); on = el.classList.contains("dark"); }
    setDark(on);
  };
  // Cierra la sesión de Supabase. Root escucha onAuthStateChange y regresa solo al Login.
  const cerrarSesion = async () => {
    try { await supabase.auth.signOut(); } catch (e) { setAviso({ t: "err", m: "No se pudo cerrar sesión: " + (e?.message || e) }); }
  };

  /* ---- carga inicial + semilla (blindada contra datos viejos) ---- */
  useEffect(() => {
    (async () => {
      const load = async (k, seed) => {
        try {
          const r = await window.storage?.get(k);
          if (!r?.value) return seed;
          const parsed = JSON.parse(r.value);
          if (Array.isArray(seed) && !Array.isArray(parsed)) return seed;
          if (seed && typeof seed === "object" && !Array.isArray(seed) && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))) return seed;
          return parsed;
        } catch {
          return seed;
        }
      };
      setCatalogo(await load("iso3-catalogo", SEED_CATALOGO));
      setFletes(await load("iso3-fletes", SEED_FLETES));
      setPedimentos(await load("iso3-pedimentos", []));
      // LAS CUENTAS SON LAS DE ZOHO.  [7-nov-2026]
      //
      // Fran: «ahí deberían salir las cuentas que el resumen sí jala de Zoho,
      // así se asocia». Tiene razón y mata un problema entero: hasta hoy la app
      // tenía su propio catálogo de ocho cuentas inventadas —«Mifel MXN»— que
      // había que amarrar a mano con las de Zoho —«Banca Mifel Pesos»—. Dos
      // listas que no se llaman igual y que alguien tiene que mantener a la par
      // no es un catálogo, es una fuente de errores con dos nombres.
      //
      // Ahora la cuenta que escoges ES la de Zoho: su `id` es el
      // `paid_through_account_id` contra el que se registra el pago. No hay
      // nada que asociar.
      //
      // De la app solo sobrevive `ultimos` (la terminación que imprime el
      // comprobante del banco), que Zoho no tiene y sirve para reconocer de
      // dónde salió un pago. Se guarda en `iso3-cuentas` por id de Zoho y se
      // pega encima. Si el caché de Zoho todavía no existe, se usa la semilla
      // vieja para no dejar la pantalla sin cuentas.
      const extra = await load("iso3-cuentas", []);
      const porId = new Map((Array.isArray(extra) ? extra : []).map((c) => [String(c.id), c]));
      let bancos = [];
      try {
        const rb = await window.storage?.get(BANCOS_KEY);
        const vb = rb?.value ? JSON.parse(rb.value) : null;
        bancos = (vb?.cuentas || []).filter((b) => b.activa !== false);
      } catch { /* sin caché de Zoho se cae a la semilla */ }
      setCuentas(bancos.length
        ? bancos.map((b) => ({
            id: String(b.id), nombre: b.nombre, moneda: b.moneda,
            // El saldo que reporta Zoho es la base. Encima se suma SOLO lo que
            // Zoho todavía no tiene: lo que ya se registró allá no se vuelve a
            // restar. Ver `yaEnZoho` y el cálculo de `saldos` en Tesorería.
            saldoZoho: +b.saldo || 0, saldo: +b.saldo || 0, tipo: b.tipo || "bank",
            // La cuenta de Zoho es ella misma: ya no hay dos catálogos.
            zohoAccountId: String(b.id),
            ultimos: porId.get(String(b.id))?.ultimos || "",
            clave: porId.get(String(b.id))?.clave || "",
          }))
        : (Array.isArray(extra) && extra.length ? extra : SEED_CUENTAS));
      setOperaciones(await load("iso3-operaciones", []));
      setTcFix(await load("iso3-tcfix", 17.5));
      setProyData(await load("iso3-proyectos", {}));
    })();
  }, []);

  const soloLectura = SOLO_LECTURA.has(perfil?.role);
  const persist = useCallback(async (k, v) => {
    // Ver arriba: un rol de solo lectura no escribe, ni siquiera "sin querer".
    if (SOLO_LECTURA.has(perfil?.role)) return;
    try {
      await window.storage?.set(k, JSON.stringify(v));
    } catch {
      setAviso({ t: "err", m: "No se pudo guardar. Revisa tu conexión e intenta de nuevo." });
    }
  }, [perfil?.role]);

  const saveCatalogo = (c) => { setCatalogo(c); persist("iso3-catalogo", c); };
  const saveFletes = (f) => { setFletes(f); persist("iso3-fletes", f); };
  const savePedimentos = (p) => { setPedimentos(p); persist("iso3-pedimentos", p); };
  const saveCuentas = (c) => { setCuentas(c); persist("iso3-cuentas", c); };
  const saveOperaciones = (o) => { setOperaciones(o); persist("iso3-operaciones", o); };
  const saveTcFix = (t) => { setTcFix(t); persist("iso3-tcfix", t); };
  const saveProyData = (d) => { setProyData(d); persist("iso3-proyectos", d); };

  if (!catalogo || !fletes || !pedimentos || !cuentas || !operaciones || tcFix == null || !proyData)
    return <div className="min-h-screen bg-stone-100 flex items-center justify-center"><p className="font-mono text-sm text-stone-500">Cargando…</p></div>;

  const pendientes = Object.values(catalogo).filter((a) => a.promedioPendiente != null).length;

  return (
    /* EL ENCABEZADO SE QUEDA PEGADO ARRIBA.  [7-nov-2026]
       Fran: «congélame el banner del menú para que siempre esté visible».

       Dos detalles que lo hacen funcionar y que no son obvios:

       · `overflowX` va en **clip**, no en hidden. `overflow-x: hidden` convierte
         al div en contenedor de scroll, y entonces el `sticky` de adentro se
         pega a ESE contenedor —que mide lo que mide el contenido— en vez de a
         la ventana: el encabezado se iría hacia arriba igual. `clip` recorta lo
         que se desborda sin volverse contenedor de scroll, que es lo que se
         quería desde el principio.
       · `z-40` para que los menús y tablas pasen por debajo, pero los diálogos
         de confirmación (z-50) sigan por encima.

       Los encabezados pegados de las tablas no estorban: cada uno vive dentro
       de su propia caja con scroll, así que su `top-0` es el borde de la caja,
       no el de la ventana. */
    <div className="min-h-screen bg-stone-100 text-stone-900" style={{ overflowX: "clip" }}>
      <header className="sticky top-0 z-40 bg-gradient-to-r from-emerald-900 via-emerald-800 to-emerald-600 text-white shadow-md">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <img src={LEAF_WHITE} alt="Innovación Solar" className="h-8 w-auto" />
            <div>
              <h1 className="text-base font-semibold tracking-tight">AdminAppISO</h1>
              <p className="text-[10px] font-mono tracking-[0.2em] text-emerald-200">INNOVACIÓN SOLAR</p>
              {/* Que version esta viva. Sin esto, "ya se desplego?" solo se
                  puede contestar adivinando. */}
              {/* Version viva + con que cuenta estas dentro. Lo segundo es
                  lo que nos falto media manana: la pestana de Usuarios depende
                  de la sesion, no del correo que uno cree traer. */}
              {/* [17-dic-2026] Buzón #1 y #2 (Fran): «que abajo del logo diga solo la versión y
                  la fecha». El nombre de la entrega y la cuenta pasan al tooltip. */}
              <p className="text-[9px] font-mono text-emerald-300/70" title={`${RELEASE} · build ${__BUILD__}${correo ? ` · ${correo}` : " · sin sesion"}`}>
                {"v "}{verBuild}
              </p>
            </div>
          </div>
          {/* El buscador con IA: arriba y siempre visible, para preguntar desde
              cualquier pantalla sin perder donde estabas. */}
          <Preguntar />

          <nav className="flex flex-wrap items-center justify-end gap-1 w-full sm:w-auto">
            {[["proyectos", "Proyectos", 0], ["articulos", "Costos", pendientes], ["importaciones", "Importaciones", 0], ["tesoreria", "Tesorería", 0], ["flujo", "Flujo", 0], ["inventario", "Inventario", 0], ["mrp", "MRP", 0], ["limpieza", "Limpieza", 0], ["mas", "Más", 0], ["ayuda", "Ayuda", 0],
              // La pestana solo aparece para quien administra accesos. Esconderla
              // es comodidad, no permiso: quien impide es la Edge Function.
              // Igual que Usuarios: esconderla es comodidad, no permiso.
              // Quien impide es la Edge Function `avisos`.
              ["avisos", "Avisos", 0],
              ...(perfil?.admin_accesos ? [["usuarios", "Usuarios", 0]] : [])].filter(([k]) => puedeVer(k)).map(([k, t, badge]) => (
              <button key={k} onClick={() => setVista(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors relative inline-flex items-center ${vistaSegura === k ? "bg-white text-emerald-800 shadow" : "text-emerald-50 hover:bg-white/15"}`}>
                {t}
                {badge > 0 && <span className="ml-1.5 px-1.5 py-0.5 text-[9px] rounded-full bg-amber-400 text-emerald-900 font-bold">{badge}</span>}
              </button>
            ))}
            <button onClick={recargarVersion} title="Recargar la pagina para traer la ultima version desplegada"
              className="ml-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/30 text-emerald-50 text-xs font-medium hover:bg-white/15 transition-colors">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" /></svg>
              Recargar
            </button>
            <button onClick={toggleDark} title="Cambiar tema"
              className="ml-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/30 text-emerald-50 text-xs font-medium hover:bg-white/15 transition-colors">
              <span className="text-sm leading-none">{dark ? "☀️" : "🌙"}</span>{dark ? "Claro" : "Oscuro"}
            </button>
            <Buzon />
            <button onClick={cerrarSesion} title="Cerrar sesión"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/30 text-emerald-50 text-xs font-medium hover:bg-white/15 transition-colors">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
              Salir
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-5">
        {/* Que el modo se vea. Un boton que no guarda y no avisa parece una falla. */}
        {soloLectura && (
          <div className="mb-4 px-3 py-2 rounded text-xs border bg-stone-100 border-stone-300 text-stone-600">
            Solo lectura: tu cuenta puede consultar, no modificar. Cualquier cambio que escribas aquí no se guarda.
          </div>
        )}
        {aviso && (
          <div className={`mb-4 px-3 py-2 rounded text-sm border ${aviso.t === "ok" ? "bg-teal-50 border-teal-300 text-teal-900" : "bg-red-50 border-red-300 text-red-900"}`}>
            {aviso.m}<button onClick={() => setAviso(null)} className="float-right text-xs underline">cerrar</button>
          </div>
        )}
        {vistaSegura === "articulos" && <Articulos catalogo={catalogo} saveCatalogo={saveCatalogo} setAviso={setAviso} />}
        {vistaSegura === "proyectos" && <Proyectos {...{ proyData, saveProyData, setAviso, catalogo, tcFix, irOV, setIrOV, rol: perfil?.role || null, puedeAjustar: !!perfil?.puede_ajustar }} />}
        {vistaSegura === "importaciones" && <Importaciones {...{ pedimentos, savePedimentos, catalogo, saveCatalogo, fletes, saveFletes, setAviso }} />}
        {vistaSegura === "inventario" && <Inventario catalogo={catalogo} saveCatalogo={saveCatalogo} setAviso={setAviso} correo={correo} />}
        {vistaSegura === "mrp" && <MrpCompras setAviso={setAviso} tcFix={tcFix} />}
        {vistaSegura === "flujo" && <Flujo {...{ operaciones, cuentas, tcFix, proyData }} />}
        {vistaSegura === "tesoreria" && <Tesoreria {...{ cuentas, saveCuentas, operaciones, saveOperaciones, tcFix, saveTcFix, pedimentos, setAviso }} />}
        {vistaSegura === "limpieza" && <LimpiezaSO setAviso={setAviso} />}
        {vistaSegura === "usuarios" && perfil?.admin_accesos && <Usuarios setAviso={setAviso} />}
        {vistaSegura === "avisos" && puedeVer("avisos") && <Avisos setAviso={setAviso} />}
        {vistaSegura === "ayuda" && <Ayuda puedeVer={puedeVer} />}
        {vistaSegura === "mas" && <Mas {...{ catalogo, fletes, pedimentos, cuentas, operaciones, tcFix, perfil, saveCatalogo, saveFletes, savePedimentos, saveCuentas, saveOperaciones, saveTcFix, setAviso }} />}
      </main>
    </div>
  );
}

/* ===================== TAB 1 · ARTÍCULOS ===================== */
function Articulos({ catalogo, saveCatalogo, setAviso }) {
  const [abierto, setAbierto] = useState(null);
  // LAS COMPRAS NACIONALES VIVEN AQUI, NO EN IMPORTACIONES. [21-nov-2026]
  //
  // Fran: «quizas no deba salir eso en importaciones sino en costos». Tiene
  // razon: el costo de un SKU se decide en esta pantalla —aqui esta el vigente,
  // el pendiente, la diferencia contra Zoho y el boton que escribe—, y tener
  // las compras nacionales en otra pestaña partia la misma pregunta en dos y
  // obligaba a brincar para aprobar. Ahora cada renglon se abre y enseña TODO
  // lo que alguna vez dijo cuanto cuesta esa cosa: lo que entro por pedimento
  // y lo que se compro aqui, cada bloque con su promedio y su propio boton.
  const [nac, setNac] = useState(null);
  const [traendoNac, setTraendoNac] = useState(false);
  const [busca, setBusca] = useState("");
  const [verTodos, setVerTodos] = useState(false);
  // IMPORTADO Y NACIONAL SON DOS COSAS. [21-nov-2026]
  //
  // Fran: «separa lo que es importado de lo comprado nacional». No es lo mismo
  // un costo que salio de un pedimento —FOB, fletes, IGI, agente— que uno que
  // salio de una orden de compra aqui, y mezclarlos en una sola lista hace que
  // no se pueda ver ni cual es cual ni cuanto se paga de mas por traerlo.
  const [origen, setOrigen] = useState("todos"); // todos | importado | nacional
  const [sincronizando, setSincronizando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [faltantes, setFaltantes] = useState(0);

  const leerNac = async () => {
    try {
      const r = await window.storage?.get("iso3-costos-nacionales");
      setNac(r?.value ? JSON.parse(r.value) : null);
    } catch { setNac(null); }
  };
  useEffect(() => { leerNac(); }, []);
  const comprasNac = nac?.compras || {};
  const traerNac = async () => {
    if (typeof window.sincronizar !== "function") return setAviso({ t: "err", m: "Esta versión no puede sincronizar. Recarga la página." });
    setTraendoNac(true);
    try { await window.sincronizar("costos-nacionales"); await leerNac(); setAviso({ t: "ok", m: "Compras nacionales actualizadas." }); }
    catch (e) { setAviso({ t: "err", m: "No se pudo traer: " + (e?.message || e) }); }
    setTraendoNac(false);
  };
  // Promedio ponderado por piezas, igual que el de importaciones. Y las
  // unidades, porque un promedio que mezcla "Pieza" con "Metro" no compara lo
  // mismo y eso no se ve en el numero.
  const promedioNac = (lista) => {
    const pzas = (lista || []).reduce((a, c) => a + (+c.q || 0), 0);
    const val = (lista || []).reduce((a, c) => a + (+c.q || 0) * (+c.u || 0), 0);
    return { pzas, val, prom: pzas ? val / pzas : 0, unidades: [...new Set((lista || []).map((c) => (c.un || "").trim()).filter(Boolean))] };
  };
  const proponerNac = (sku, prom) => {
    const a = catalogo[sku];
    if (!a) return;
    if (a.promedioPendiente != null && Math.abs((+a.promedioPendiente || 0) - prom) > 0.01) {
      return setAviso({ t: "err", m: `${sku} ya tiene un costo pendiente de $${mx(+a.promedioPendiente)} sin enviar. Resuélvelo antes de proponer otro.` });
    }
    saveCatalogo({ ...catalogo, [sku]: { ...a, promedioPendiente: prom, origenPendiente: "nacional" } });
    setAviso({ t: "ok", m: `${sku}: $${mx(prom)} queda pendiente. Revísalo y mándalo a Zoho con "Enviar a Zoho".` });
  };

  // Cuantos SKU de Zoho todavia no existen aqui. El catalogo de la app se sembro
  // una sola vez desde una lista escrita en el codigo, asi que todo lo dado de
  // alta en Zoho despues de esa siembra era invisible: no aparecia al capturar
  // una importacion y la partida se quedaba sin SKU. El cron de las 5:00 ya baja
  // el catalogo completo cada noche; esto solo lo conecta.
  useEffect(() => {
    (async () => {
      try {
        const r = await window.storage?.get("iso3-catalogo-zoho");
        if (!r?.value) return;
        const z = JSON.parse(r.value);
        setFaltantes(Object.keys(z.items || {}).filter((sku) => !catalogo[String(sku).toUpperCase()]).length);
      } catch {}
    })();
  }, [catalogo]);

  // Que SKU tienen aqui un costo distinto al de Zoho.
  //
  // Hace falta porque durante un tiempo el boton decia "enviado a Zoho" sin
  // enviar nada: se quedaron articulos con el promedio aplicado aqui y el costo
  // viejo alla, sin marca de pendiente. Comparar es la unica forma de
  // encontrarlos; la app ya no sabe cuales fueron.
  const [zohoRates, setZohoRates] = useState(null);   // { fecha, rates }

  useEffect(() => {
    (async () => {
      try {
        const r = await window.storage?.get("iso3-catalogo-zoho");
        if (!r?.value) return;
        const z = JSON.parse(r.value);
        const rates = {};
        for (const [sku, x] of Object.entries(z.items || {})) rates[String(sku).toUpperCase()] = +x.rate || 0;
        setZohoRates({ fecha: z.fecha || null, rates });
      } catch {}
    })();
  }, [catalogo]);



  const sincronizarCatalogo = async () => {
    setSincronizando(true);
    try {
      const r = await window.storage?.get("iso3-catalogo-zoho");
      if (!r?.value) { setAviso({ t: "err", m: "Todavia no hay catalogo de Zoho descargado. Corre de madrugada." }); return; }
      const z = JSON.parse(r.value);

      // La existencia sale del inventario fisico si esta; no del contable.
      let fisico = {};
      try {
        const rf = await window.storage?.get("iso3-inventario-fisico");
        if (rf?.value) fisico = JSON.parse(rf.value).items || {};
      } catch {}

      const c = { ...catalogo };
      // Fran, 20-nov: «que diga los que son nuevos». El boton anunciaba un
      // numero y el aviso otro: 99 articulos nuevos y, callado, 1,073 costos
      // reescritos con los de Zoho. Ahora el aviso nombra los nuevos y dice
      // las tres cosas que hace.
      const nuevosSkus = [];
      let nuevos = 0, marcados = 0, adoptados = 0;
      for (const [skuRaw, x] of Object.entries(z.items || {})) {
        const sku = String(skuRaw).toUpperCase();
        const prev = c[sku];
        if (!prev) {
          c[sku] = {
            descripcion: x.desc || sku,
            categoria: adivinaCategoria(x.desc || ""),
            existencia: +(fisico[sku]?.aMano || 0),
            costoVigente: +x.rate || 0,
            itemId: x.itemId,
            bajaZoho: !x.activo,
          };
          nuevos++;
          nuevosSkus.push(sku);
        } else {
          // QUIEN MANDA EN EL COSTO (14-oct-2026)
          // Zoho es la fuente de verdad. La app conserva el costo SOLO de los
          // SKUs que ella misma costeo -los que traen historia, promedio
          // pendiente o un envio previo-, y esos viajan a Zoho con el boton de
          // empujar cuando se cierra una importacion. Todo lo demas adopta lo
          // que diga Zoho.
          //
          // Aqui decia que no se tocaba el costo "porque la escritura de vuelta
          // todavia no existe". Si existe: es update_item_cost, en empujar(),
          // en este mismo archivo. Mientras ese comentario siguio vigente, 1,070
          // SKUs de semilla que nadie habia costeado aqui quedaron congelados en
          // un costo viejo, y con ese costo se estaba costeando cada proyecto.
          const upd = { ...prev };
          let cambio = false;
          if (!upd.itemId && x.itemId) { upd.itemId = x.itemId; cambio = true; }
          if (!!upd.bajaZoho !== !x.activo) { upd.bajaZoho = !x.activo; cambio = true; marcados++; }

          // Se mira `prev`, no `upd`: lo que importa es si la app llego a
          // costear este SKU alguna vez, no lo que acabamos de completar.
          const loCosteoLaApp = (prev.historia?.length || 0) > 0 || prev.promedioPendiente != null || !!prev.ultimoEnvio;
          const suyo = +x.rate || 0;
          if (!loCosteoLaApp && suyo > 0 && Math.abs((+prev.costoVigente || 0) - suyo) > 0.01) {
            upd.costoVigente = suyo;
            cambio = true;
            adoptados++;
          }
          if (cambio) c[sku] = upd;
        }
      }
      if (!nuevos && !marcados && !adoptados) { setAviso({ t: "ok", m: "El catalogo ya estaba al dia." }); return; }
      saveCatalogo(c);
      const partes = [];
      if (nuevos) {
        const lista = nuevosSkus.slice(0, 25).join(", ");
        partes.push(`${nuevos} artículo${nuevos === 1 ? "" : "s"} nuevo${nuevos === 1 ? "" : "s"} (${lista}${nuevos > 25 ? ` y ${nuevos - 25} más` : ""})`);
      }
      if (adoptados) partes.push(`${adoptados} costo${adoptados === 1 ? "" : "s"} que adoptó el de Zoho (SKU que esta app nunca ha costeado)`);
      if (marcados) partes.push(`${marcados} marcado${marcados === 1 ? "" : "s"} de baja`);
      setAviso({ t: "ok", m: `${partes.join(" · ")}.${nuevos ? " Revisa su categoría." : ""}` });
    } catch (e) {
      setAviso({ t: "err", m: "No se pudo sincronizar: " + (e?.message || e) });
    } finally { setSincronizando(false); }
  };

  const todos = Object.entries(catalogo).sort((a, b) => a[0].localeCompare(b[0]));
  const conPendiente = todos.filter(([, a]) => a.promedioPendiente != null);
  const esDeApp = (a) => (a.historia?.length || 0) > 0 || a.promedioPendiente != null;

  // Solo los que la app toco: un SKU que nadie ha costeado aqui no tiene por que
  // empujarse a Zoho, aunque los numeros difieran por redondeo del catalogo.
  const divergentes = useMemo(() => {
    if (!zohoRates) return [];
    return todos.filter(([sku, a]) => {
      if (!esDeApp(a) && !a.ultimoEnvio) return false;
      if (a.promedioPendiente != null) return false;      // ese va por el otro boton
      const mio = +a.costoVigente || 0;
      const suyo = +zohoRates.rates[sku];
      if (!(mio > 0) || suyo === undefined) return false;
      return Math.abs(mio - suyo) > 0.01;
    });
  }, [todos, zohoRates]);

  const empujarDivergentes = () => empujar(divergentes.map(([sku, a]) => [sku, a, +a.costoVigente]));

  const q = busca.trim().toLowerCase();
  const rows = todos.filter(([sku, a]) => {
    // Un SKU que solo se compra nacional tambien tiene costo medido aqui: antes
    // el filtro «solo importacion» lo escondia para siempre. [21-nov-2026]
    const impo = (a.historia?.length || 0) > 0;
    const naci = (comprasNac[sku]?.length || 0) > 0;
    if (origen === "importado" && !impo) return false;
    if (origen === "nacional" && !naci) return false;
    if (!verTodos && !esDeApp(a) && !naci) return false;
    if (!q) return true;
    return sku.toLowerCase().includes(q) || (a.descripcion || "").toLowerCase().includes(q);
  });

  // Empuja a Zoho y SOLO marca como enviado lo que Zoho confirmo. Antes esto
  // movia el numero en la app y anunciaba "enviado a Zoho" sin mandar nada: la
  // app y la contabilidad se separaban en silencio, que es peor que no tener el
  // boton. Lo que falle se queda pendiente, a la vista, para reintentarlo.
  const empujar = async (lista) => {
    if (!lista.length) return;
    if (typeof window.zohoEscribir !== "function") {
      setAviso({ t: "err", m: "Esta version no puede escribir en Zoho. Recarga la pagina." });
      return;
    }
    setEnviando(true);
    try {
      const items = lista.map(([sku, a, costo]) => ({ sku, itemId: a.itemId, costo: +(costo != null ? costo : a.promedioPendiente) }));
      const r = await window.zohoEscribir({ action: "update_item_cost", items });
      const res = r?.resultados || [];
      const c = { ...catalogo };
      let n = 0;
      for (const x of res) {
        if (!x.ok) continue;
        const a = c[x.sku];
        if (!a) continue;
        c[x.sku] = { ...a, costoVigente: +x.costo, promedioPendiente: null, ultimoEnvio: { fecha: hoy(), costo: +x.costo } };
        n++;
      }
      if (n) saveCatalogo(c);
      // Zoho confirmo estos costos, asi que ya sabemos que hay alla. Sin esto,
      // la comparacion sigue usando el catalogo que bajo el cron a las 5:00 y el
      // boton seguiria pidiendo empujar algo que ya se empujo.
      //
      // Y SE GUARDA, NO SOLO EN PANTALLA.  [20-nov-2026]
      //
      // Esto parchaba `zohoRates` en memoria y nada mas. El renglon guardado
      // —`iso3-catalogo-zoho`, que baja el cron a las 5:00— seguia con los
      // valores viejos, asi que al recargar la pagina el boton volvia a pedir
      // los mismos. Fran, 20-nov: «empujamos estos pero sigue saliendo empujar
      // 7, no se reseteo al picarle». Si se reseteo; se desreseteaba al
      // recargar.
      if (n) {
        setZohoRates((z) => {
          const rates = { ...(z?.rates || {}) };
          for (const x of res) if (x.ok) rates[x.sku] = +x.costo;
          return { fecha: z?.fecha || null, rates };
        });
        // El mismo parche sobre el guardado, para que sobreviva a la recarga.
        (async () => {
          try {
            const r = await window.storage?.get("iso3-catalogo-zoho");
            if (!r?.value) return;
            const z = JSON.parse(r.value);
            const items = { ...(z.items || {}) };
            for (const x of res) if (x.ok && items[x.sku]) items[x.sku] = { ...items[x.sku], rate: +x.costo };
            await window.storage?.set("iso3-catalogo-zoho", JSON.stringify({ ...z, items }));
          } catch { /* si no se pudo, el cron de las 5:00 lo corrige solo */ }
        })();
      }
      const fallos = res.filter((x) => !x.ok);
      if (fallos.length) {
        setAviso({
          t: n ? "err" : "err",
          m: `${n} actualizado${n === 1 ? "" : "s"} en Zoho. ${fallos.length} no se pudo: ` +
             fallos.slice(0, 3).map((f) => `${f.sku} (${f.error})`).join(" · ") + (fallos.length > 3 ? " …" : ""),
        });
      } else {
        setAviso({ t: "ok", m: `${n} articulo${n === 1 ? "" : "s"} actualizado${n === 1 ? "" : "s"} en Zoho.` });
      }
    } catch (e) {
      // Nada se marca como enviado: si no sabemos que llego, no llego.
      setAviso({ t: "err", m: "No se pudo escribir en Zoho: " + (e?.message || e) });
    } finally { setEnviando(false); }
  };

  const enviarUno = (sku) => {
    const a = catalogo[sku];
    if (a?.promedioPendiente == null) return;
    empujar([[sku, a]]);
  };

  const enviarTodos = () => empujar(conPendiente);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Catálogo de costos</h2>
          <p className="text-xs text-stone-500">El costo vigente es el que está en Zoho. El nuevo promedio se calcula al cerrar importaciones y se envía cuando tú lo apruebas.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={sincronizarCatalogo} disabled={sincronizando}
            className={`px-3 py-2 text-xs font-medium rounded border disabled:opacity-40 ${faltantes ? "bg-amber-600 text-white border-amber-600 hover:bg-amber-700" : "border-stone-300 text-stone-600 hover:bg-stone-50"}`}>
            {sincronizando ? "Sincronizando…" : faltantes ? `Traer ${faltantes} artículo${faltantes === 1 ? "" : "s"} nuevo${faltantes === 1 ? "" : "s"} de Zoho` : "Sincronizar con Zoho"}
          </button>
          <button onClick={traerNac} disabled={traendoNac}
            title={nac?.fecha ? `Compras nacionales al ${nac.fecha}${nac.faltanPorLeer > 0 ? ` · faltan ${mx0(nac.faltanPorLeer)} OC por leer` : ""}` : "Trae de Zoho las compras nacionales de los últimos 12 meses"}
            className="px-3 py-2 border border-stone-300 text-stone-600 text-xs font-medium rounded hover:bg-stone-50 disabled:opacity-40">
            {traendoNac ? "Trayendo…" : "↻ Compras nacionales"}
          </button>
          {divergentes.length > 0 && (
            <button onClick={empujarDivergentes} disabled={enviando}
              title={`Comparado contra el catálogo de Zoho del ${zohoRates?.fecha || "—"}`}
              className="px-3 py-2 bg-amber-600 text-white text-xs font-medium rounded hover:bg-amber-700 disabled:opacity-40">
              {enviando ? "Escribiendo en Zoho…" : `Empujar ${divergentes.length} costo${divergentes.length > 1 ? "s" : ""} que Zoho no tiene`}
            </button>
          )}
          {conPendiente.length > 0 && (
            <button onClick={enviarTodos} disabled={enviando}
              className="px-3 py-2 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800 disabled:opacity-40">
              {enviando ? "Escribiendo en Zoho…" : `Actualizar ${conPendiente.length} promedio${conPendiente.length > 1 ? "s" : ""} en Zoho`}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar SKU o artículo…"
          className="flex-1 min-w-[180px] px-3 py-2 text-sm bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600" />
        <button onClick={() => setVerTodos((v) => !v)}
          className={`px-3 py-2 text-xs font-medium rounded border ${verTodos ? "bg-emerald-700 text-white border-stone-900" : "bg-white text-stone-600 border-stone-300"}`}>
          {verTodos ? "Viendo todos" : "Solo costeados aquí"}
        </button>
        <div className="flex rounded border border-stone-300 overflow-hidden">
          {[["todos", "Todos"], ["importado", "Importados"], ["nacional", "Nacionales"]].map(([k, t]) => (
            <button key={k} onClick={() => setOrigen(k)}
              className={`px-3 py-2 text-xs font-medium ${origen === k ? "bg-stone-800 text-white" : "bg-white text-stone-600 hover:bg-stone-50"}`}>{t}</button>
          ))}
        </div>
        {rows.length > 200 && <span className="text-[11px] font-mono text-stone-500 w-full">Mostrando 200 de {rows.length} — usa el buscador para filtrar.</span>}
      </div>

      <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-stone-50 border-b border-stone-200">
            <tr className="text-[10px] uppercase tracking-widest text-stone-500">
              <th className="text-left px-3 py-2">SKU</th>
              <th className="text-left px-3 py-2">Artículo</th>
              <th className="text-right px-3 py-2">Exist.</th>
              <th className="text-right px-3 py-2 bg-teal-50">Promedio (Zoho)</th>
              <th className="text-left px-3 py-2">Origen</th>
              <th className="text-right px-3 py-2">Import. · última</th>
              <th className="text-right px-3 py-2 text-stone-400">anterior</th>
              <th className="text-right px-3 py-2">Nacional · última</th>
              <th className="text-right px-3 py-2 text-stone-400">anterior</th>
              <th className="text-right px-3 py-2 bg-amber-50">Nuevo promedio</th>
              <th className="text-right px-3 py-2">Δ</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={12} className="px-3 py-8 text-center text-sm text-stone-500">
                {verTodos ? "Ningún artículo coincide con la búsqueda." : "Aún no has costeado artículos por la app. Activa \"Solo importación → Viendo todos\" para ver el catálogo completo."}
              </td></tr>
            )}
            {rows.slice(0, 200).map(([sku, a]) => {
              const pend = a.promedioPendiente != null;
              const delta = pend ? a.promedioPendiente - a.costoVigente : 0;
              const open = abierto === sku;
              // LAS ANTERIORES, SIN TENER QUE ABRIR CADA RENGLON. [21-nov-2026]
              // Fran: «agrega columnas para ver las anteriores». Un costo solo
              // dice algo contra el de antes: 2,441 no es caro ni barato hasta
              // que se ve que el anterior fue 2,071.
              const hist = a.historia || [];
              const ult = hist.length ? hist[hist.length - 1] : null;
              const penult = hist.length > 1 ? hist[hist.length - 2] : null;
              const nacLista = comprasNac[sku] || [];          // ya viene de la mas nueva a la mas vieja
              const nacUlt = nacLista[0] || null;
              const nacPrev = nacLista[1] || null;
              const esImp = hist.length > 0, esNac = nacLista.length > 0;
              return (
                <Fragment key={sku}>
                  <tr className={`border-b border-stone-100 ${pend ? "bg-amber-50/40" : ""}`}>
                    <td className="px-3 py-2 font-mono text-xs font-semibold">{sku}</td>
                    <td className="px-3 py-2 text-stone-600 text-xs">{a.descripcion}</td>
                    <td className="px-3 py-2 text-right font-mono text-xs">{a.existencia ?? "—"}</td>
                    <td className="px-3 py-2 text-right font-mono bg-teal-50/50 font-semibold">${mx(a.costoVigente)}</td>
                    <td className="px-3 py-2">
                      {esImp && <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-100 text-sky-800">Importado</span>}
                      {esImp && esNac && <span className="text-[10px] text-stone-400 mx-1">+</span>}
                      {esNac && <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-100 text-emerald-800">Nacional</span>}
                      {!esImp && !esNac && <span className="text-[10px] text-stone-400">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs" title={ult ? `${ult.fecha} · ped. ${ult.pedimento}` : ""}>
                      {ult ? <>${mx(ult.unitCost)}<span className="block text-[10px] text-stone-400">{ult.fecha}</span></> : <span className="text-stone-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-stone-400" title={penult ? `${penult.fecha} · ped. ${penult.pedimento}` : ""}>
                      {penult ? <>${mx(penult.unitCost)}<span className="block text-[10px]">{penult.fecha}</span></> : <span className="text-stone-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs" title={nacUlt ? `${nacUlt.fecha || ""} · ${nacUlt.po} · ${nacUlt.prov || ""}` : ""}>
                      {nacUlt ? <>${mx(nacUlt.u)}<span className="block text-[10px] text-stone-400">{nacUlt.f}</span></> : <span className="text-stone-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-stone-400" title={nacPrev ? `${nacPrev.f} · ${nacPrev.po} · ${nacPrev.prov || ""}` : ""}>
                      {nacPrev ? <>${mx(nacPrev.u)}<span className="block text-[10px]">{nacPrev.f}</span></> : <span className="text-stone-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono bg-amber-50/60 font-semibold text-amber-800">{pend ? `$${mx(a.promedioPendiente)}` : "—"}</td>
                    <td className={`px-3 py-2 text-right font-mono text-xs ${delta > 0 ? "text-red-600" : delta < 0 ? "text-teal-700" : "text-stone-400"}`}>
                      {pend ? `${delta > 0 ? "+" : ""}${(delta / a.costoVigente * 100).toFixed(1)}%` : ""}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {(a.historia?.length || comprasNac[sku]?.length) ? <button onClick={() => setAbierto(open ? null : sku)} className="px-2 py-1 text-[11px] text-stone-500 hover:text-stone-800">{open ? "▾ costos" : "▸ costos"}</button> : null}
                      {pend && <button onClick={() => enviarUno(sku)} className="px-2 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50 rounded">Enviar a Zoho</button>}
                    </td>
                  </tr>
                  {open && (
                    <tr className="bg-stone-50/60">
                      <td colSpan={12} className="px-3 py-3">
                        <p className="text-[10px] uppercase tracking-widest text-stone-500 mb-2">Histórico de importaciones · {sku}</p>
                        {a.historia?.length ? (
                          <table className="w-full text-xs font-mono">
                            <thead><tr className="text-[10px] text-stone-400 uppercase"><th className="text-left py-1">Fecha</th><th className="text-left">Pedimento</th><th className="text-right">Pzas</th><th className="text-right">Costo landed</th><th className="text-right">Promedio resultante</th><th className="text-left pl-3">Estado</th></tr></thead>
                            <tbody>
                              {a.historia.map((h, i) => (
                                <tr key={i} className="border-t border-stone-200">
                                  <td className="py-1">{h.fecha}</td><td>{h.pedimento}</td>
                                  <td className="text-right">{h.qty}</td><td className="text-right">${mx(h.unitCost)}</td>
                                  <td className="text-right font-semibold">${mx(h.avgResult)}</td>
                                  <td className="pl-3 font-sans text-stone-500">{ESTADOS_DOC[h.estado] || h.estado}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : <p className="text-xs text-stone-400">Sin importaciones registradas en la app todavía. El costo vigente proviene de Zoho.</p>}
                        {(() => {
                          const lista = comprasNac[sku] || [];
                          if (!lista.length) return null;
                          const { pzas, prom, unidades } = promedioNac(lista);
                          return (
                            <div className="mt-4">
                              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                                <p className="text-[10px] uppercase tracking-widest text-stone-500">Compras nacionales · últimos {nac?.meses || 12} meses</p>
                                <p className="text-xs font-mono">
                                  <span className="text-stone-500">{mx0(pzas)} pz · </span>
                                  <span className="font-semibold">${mx(prom)}</span>
                                  {Math.abs(prom - (+a.costoVigente || 0)) > 0.01 && (
                                    <button onClick={() => proponerNac(sku, prom)} className="ml-3 font-sans font-medium text-teal-700 hover:underline">proponer este costo</button>
                                  )}
                                </p>
                              </div>
                              {unidades.length > 1 && (
                                <p className="mb-2 text-[11px] bg-amber-50 border border-amber-300 rounded p-2 text-amber-900">
                                  ⚠ Estas compras vienen en <strong>{unidades.join(", ")}</strong>. Un promedio que mezcla unidades no compara lo mismo — revisa la unidad en Books antes de proponer este costo.
                                </p>
                              )}
                              <table className="w-full text-xs font-mono">
                                <thead><tr className="text-[10px] text-stone-400 uppercase"><th className="text-left py-1">Fecha</th><th className="text-left">OC</th><th className="text-left font-sans">Proveedor</th><th className="text-right">Cant.</th><th className="text-right">Precio</th><th className="text-right">vs. anterior</th></tr></thead>
                                <tbody>
                                  {lista.map((cn, i) => {
                                    // La lista viene de la mas nueva a la mas vieja, asi que la
                                    // compra anterior en el tiempo es la de ABAJO.
                                    const antes = lista[i + 1];
                                    const d = antes && +antes.u ? ((+cn.u || 0) - (+antes.u || 0)) / (+antes.u || 1) : null;
                                    return (
                                    <tr key={i} className="border-t border-stone-200">
                                      <td className="py-1">{cn.f}</td>
                                      <td>{cn.po}</td>
                                      <td className="font-sans text-stone-500 truncate max-w-[14rem]">{cn.prov}</td>
                                      <td className="text-right">{mx0(cn.q)} {cn.un || "pz"}</td>
                                      <td className="text-right font-semibold">${mx(cn.u)}</td>
                                      <td className={`text-right ${d == null ? "text-stone-300" : Math.abs(d) > 0.15 ? "text-red-600 font-semibold" : "text-stone-400"}`}>
                                        {d == null ? "—" : `${d > 0 ? "+" : ""}${(d * 100).toFixed(1)}%`}
                                      </td>
                                    </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          );
                        })()}
                        {a.ultimoEnvio && <p className="mt-3 text-[11px] text-stone-500">Último envío a Zoho: {a.ultimoEnvio.fecha} · ${mx(a.ultimoEnvio.costo)}</p>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ===================== TAB 2 · IMPORTACIONES ===================== */
/* ---------- Dashboard de Proyectos (lee OV de Zoho, pagos propios + manuales, PDF bilingüe) ---------- */
function encuentraInstalacion(so) {
  const lis = so.line_items || [];
  const inst = lis.find((l) => /suministro\s*e?\s*instalaci/i.test((l.name || "") + " " + (l.description || "")) || /^(inst|suminst|servinst)/i.test(l.sku || ""));
  return inst || lis[0] || null;
}

function PagoBadge({ status }) {
  const map = { paid: ["Pagado", "bg-teal-100 text-teal-800"], partially_paid: ["Parcial", "bg-amber-100 text-amber-800"], unpaid: ["Sin pago", "bg-stone-200 text-stone-600"] };
  const [t, c] = map[status] || ["—", "bg-stone-100 text-stone-500"];
  return <span className={`px-2 py-0.5 text-[10px] rounded font-medium ${c}`}>{t}</span>;
}

function Proyectos({ proyData, saveProyData, setAviso, catalogo, tcFix, irOV, setIrOV, rol, puedeAjustar }) {
  // Arranca en el año en curso. Con "todos" el resumen sumaba los 1,068
  // proyectos desde 2023 y el número no respondía a ninguna pregunta útil.
  const [anio, setAnio] = useState(String(new Date().getFullYear()));
  const [modo, setModo] = useState("lista");
  const [sos, setSos] = useState(null);
  const [fechaRefresh, setFechaRefresh] = useState("");
  const [cargando, setCargando] = useState(false);
  const [busca, setBusca] = useState("");
  const [fact, setFact] = useState({}); // saldo real por OV: { "SO-00279": {total, balance, n} } — viene de las facturas
  const [pagos, setPagos] = useState({});         // OV -> pagos recibidos, de Zoho
  const [pagosSinOV, setPagosSinOV] = useState([]); // pagos que tocan varias obras o ninguna
  const [pctSel, setPctSel] = useState("todos");    // filtro por % pagado
  const [soloShip, setSoloShip] = useState(false);  // solo a quienes toca cobrarles el embarque
  const [orden, setOrden] = useState("cal");         // como se ordena la lista
  const [envio, setEnvio] = useState(null);         // OV -> material suyo que viene en camino
  const [pagosErr, setPagosErr] = useState("");     // por qué no se pudieron leer los pagos
  const [filtros, setFiltros] = useState([]); // chips activos, combinables: abierto/cerrado (estado) + porcobrar/pagado (pago)
  const toggleFiltro = (k) => setFiltros((f) => (f.includes(k) ? f.filter((x) => x !== k) : [...f, k]));
  const noConn = typeof window.zohoBooks !== "function";
  const refrescando = useRef(false); // candado: evita refrescos dobles (StrictMode / doble clic)

  // Refresca de Zoho y guarda en la app (cache). Trae 200 por página para hacer
  // POCAS llamadas (así Zoho no bloquea por "demasiadas solicitudes").
  const refrescar = async () => {
    if (noConn) { setAviso({ t: "err", m: "La conexión a Zoho Books no está disponible en esta versión." }); return; }
    if (refrescando.current) return; // ya hay un refresco en curso
    refrescando.current = true;
    setCargando(true);
    try {
      let all = [], page = 1, more = true;
      while (more && page <= 15) {
        const d = await window.zohoBooks({ action: "list_sales_orders", params: { per_page: "200", page: String(page), filter_by: "Status.All", sort_column: "date", sort_order: "D" } });
        all.push(...(d.salesorders || []));
        more = d.page_context?.has_more_page;
        page++;
      }
      // guarda solo los campos que la lista necesita (para no inflar el cache)
      const slim = all.map((s) => ({ salesorder_id: s.salesorder_id, salesorder_number: s.salesorder_number, reference_number: s.reference_number, customer_name: s.customer_name, company_name: s.company_name, date: s.date, total: s.total, bcy_total: s.bcy_total, currency_code: s.currency_code, balance: s.balance, paid_status: s.paid_status, order_status: s.order_status, invoiced_status: s.invoiced_status, source: s.source, cf_contrato_usd: s.cf_contrato_usd, cf_contrato_mxn: s.cf_contrato_mxn }));
      // Facturas: el saldo REAL se paga contra la factura, no contra la OV. Las jalamos
      // en bloque y las agrupamos por número de OV (la factura trae reference_number = "SO-00279").
      let allInv = [], pi = 1, moreI = true;
      while (moreI && pi <= 20) {
        const di = await window.zohoBooks({ action: "list_invoices", params: { per_page: "200", page: String(pi), filter_by: "Status.All", sort_column: "date", sort_order: "D" } });
        allInv.push(...(di.invoices || []));
        moreI = di.page_context?.has_more_page;
        pi++;
      }
      const factMap = {};
      for (const f of allInv) {
        const k = (f.reference_number || "").trim();
        if (!k) continue; // sin OV de referencia no se puede cruzar
        if (f.status === "void") continue; // facturas canceladas no cuentan
        // Por moneda: antes se sumaba `f.total` de todas las facturas sin mirar
        // la divisa, así que una factura en pesos y otra en dólares se sumaban
        // como si fueran la misma unidad.
        const cur = String(f.currency_code || "MXN").toUpperCase();
        if (!factMap[k]) factMap[k] = { n: 0 };
        if (!factMap[k][cur]) factMap[k][cur] = { t: 0, b: 0 };
        factMap[k][cur].t += (+f.total || 0);
        factMap[k][cur].b += (+f.balance || 0);
        factMap[k].n++;
        // Antigüedad de la deuda: la fecha de la factura MÁS VIEJA que sigue
        // con saldo. Es lo que decide a quién hay que llamar primero — no el
        // monto. Una deuda chica de hace ocho meses es peor señal que una
        // grande de la semana pasada.
        if ((+f.balance || 0) > 0.005) {
          const fd = String(f.date || "").slice(0, 10);
          const fv = String(f.due_date || "").slice(0, 10);
          if (fd && (!factMap[k].fdoc || fd < factMap[k].fdoc)) factMap[k].fdoc = fd;
          if (fv && (!factMap[k].venc || fv < factMap[k].venc)) factMap[k].venc = fv;
        }
      }
      // ── Pagos recibidos ────────────────────────────────────────────────
      // Hasta hoy los pagos se capturaban A MANO en la app. Por eso CHILENO RE 1
      // salía debiendo los $348,341 completos cuando Pogue ya había transferido
      // $150,147: el pago existía en Zoho y la app no lo veía.
      // Cada pago dice a qué FACTURA se aplicó; la factura dice a qué OV
      // (reference_number). Con esos dos saltos se llega al proyecto.
      const invToSo = {};
      for (const f of allInv) {
        const n = String(f.invoice_number || "").trim();
        const so = String(f.reference_number || "").trim();
        if (n && so && f.status !== "void") invToSo[n] = so;
      }

      // Los pagos van en su PROPIA burbuja: si esta llamada falla —el token sin
      // el scope de customerpayments, por ejemplo— la pantalla de proyectos se
      // queda sin pagos, pero NO se cae. Un dato de menos no puede valer una
      // pantalla en blanco: es la misma lección que nos dejó hoy el feed de
      // IS-PMT cayéndose por una columna que no existía.
      let allPay = [], errPagos = "";
      try {
        let pp = 1, moreP = true;
        while (moreP && pp <= 20) {
          const dp = await window.zohoBooks({ action: "list_customer_payments", params: { per_page: "200", page: String(pp), sort_column: "date" } });
          allPay.push(...(dp.customerpayments || []));
          moreP = dp.page_context?.has_more_page;
          pp++;
        }
      } catch (e) {
        errPagos = String(e?.message || e);
        allPay = [];
      }

      const pagoMap = {};      // OV -> { USD, MXN, n, lista[] }
      const pagosSinOV = [];   // no se pudieron amarrar a una sola obra
      for (const p of allPay) {
        const monto = +p.amount || 0;
        if (!monto) continue;
        // La moneda no viene como campo: bcy_amount es el mismo monto en pesos.
        // Si coinciden, el pago fue en MXN; si no, en la divisa de la factura.
        const cur = Math.abs((+p.bcy_amount || 0) - monto) < 0.01 ? "MXN" : "USD";
        const reg = {
          num: p.payment_number || "", fecha: p.date || "", monto, cur,
          bcy: +p.bcy_amount || 0,   // [17-dic] el monto en PESOS: contratos separados lo necesita
          modo: p.payment_mode || "", cuenta: p.account_name || "", cliente: p.customer_name || "",
        };
        const nums = String(p.invoice_numbers || "").split(",").map((x) => x.trim()).filter(Boolean);
        const ovs = [...new Set(nums.map((n) => invToSo[n]).filter(Boolean))];
        // Un pago repartido entre obras distintas NO se adivina: se aparta y se
        // muestra. Prorratearlo daría un cobrado que se ve exacto y no lo es.
        if (ovs.length !== 1) { pagosSinOV.push({ ...reg, facturas: nums.join(" / ") }); continue; }
        const ov = ovs[0];
        if (!pagoMap[ov]) pagoMap[ov] = { USD: 0, MXN: 0, n: 0, lista: [] };
        pagoMap[ov][cur] += monto; pagoMap[ov].n++; pagoMap[ov].lista.push(reg);
      }
      for (const ov of Object.keys(pagoMap)) pagoMap[ov].lista.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));

      const fecha = hoy();
      setSos(slim); setFact(factMap); setPagos(pagoMap); setPagosSinOV(pagosSinOV); setFechaRefresh(fecha);
      try { await window.storage?.set("iso3-proyectos-cache", JSON.stringify({ fecha, sos: slim, fact: factMap, pagos: pagoMap, pagosSinOV })); } catch {}
      // Lista plana de pagos, en su propio blob: Tesorería la lee sin tener que
      // pasar por la pantalla de Proyectos ni volver a pegarle a Zoho.
      try {
        const planos = allPay.map((p) => {
          const monto = +p.amount || 0;
          const nums = String(p.invoice_numbers || "").split(",").map((x) => x.trim()).filter(Boolean);
          const ovs = [...new Set(nums.map((n) => invToSo[n]).filter(Boolean))];
          return {
            num: p.payment_number || "", fecha: p.date || "", monto,
            cur: Math.abs((+p.bcy_amount || 0) - monto) < 0.01 ? "MXN" : "USD",
            modo: p.payment_mode || "", cuenta: p.account_name || "",
            cliente: p.customer_name || "", ov: ovs.length === 1 ? ovs[0] : "",
          };
        }).filter((p) => p.monto);
        await window.storage?.set("iso3-pagos-zoho", JSON.stringify({ fecha, pagos: planos }));
      } catch {}
      setPagosErr(errPagos);
      if (errPagos) setAviso({ t: "err", m: `${slim.length} proyectos y ${allInv.length} facturas sí se leyeron, pero los PAGOS no: ${errPagos}` });
      else setAviso({ t: "ok", m: `${slim.length} proyectos · ${allInv.length} facturas · ${allPay.length} pagos de Zoho.` });
    } catch (e) { setAviso({ t: "err", m: "No se pudieron leer los proyectos: " + (e.message || e) }); }
    refrescando.current = false;
    setCargando(false);
  };

  useEffect(() => {
    (async () => {
      let cache = null;
      try { const r = await window.storage?.get("iso3-proyectos-cache"); if (r?.value) cache = JSON.parse(r.value); } catch {}
      if (cache?.sos) { setSos(cache.sos); setFact(cache.fact || {}); setPagos(cache.pagos || {}); setPagosSinOV(cache.pagosSinOV || []); setFechaRefresh(cache.fecha || ""); }
      // Refresco automático 1 vez al día (o si no hay cache)
      if ((!cache?.sos || cache.fecha !== hoy()) && !noConn) refrescar();
    })();
  }, []);

  // Calendario de obra (IS-PMT): qué proyectos están calendarizados y para cuándo.
  // Se cruza con las OV de Zoho por `zoho_so_id`.
  const [calById, setCalById] = useState({});
  const [feedErr, setFeedErr] = useState(null);
  // Catálogo de hitos de IS-PMT: los nombres los manda el feed para que no
  // vivan escritos a mano en tres apps. Si no llega, hitos.js los cubre.
  const [feedHitos, setFeedHitos] = useState(null);
  const [soloCal, setSoloCal] = useState(false);   // chip: ver solo calendarizados
  const [cobF, setCobF] = useState("todos");      // cubo de antigüedad en Cobranza
  const [cobEt, setCobEt] = useState("todos");    // [18-nov] etapa de cobro en Cobranza: embarque (<70%) / finiquito (>=70%)
  const [cobCal, setCobCal] = useState(false);    // [18-nov] solo calendarizados — se SUMA a los demas filtros
  const [cobTipo, setCobTipo] = useState("todos"); // [18-nov] todos / obra (normales) / pv (postventa)
  const [cobOrd, setCobOrd] = useState({ k: "edad", dir: "desc" }); // [18-nov] orden por columna, clic = invierte
  const [cobEnv, setCobEnv] = useState(null);     // [18-nov] estado del boton «Reportar lo que se ve»: null | "enviando" | {ok, m}

  // Llegó una OV desde el MRP: se resuelve el número contra la lista y se abre.
  // Si todavía no cargan los proyectos, el efecto vuelve a correr cuando carguen.
  useEffect(() => {
    if (!irOV || !sos?.length) return;
    const n = String(irOV).trim().toUpperCase();
    const s = sos.find((x) => String(x.salesorder_number || "").trim().toUpperCase() === n);
    if (s) setModo("so:" + s.salesorder_id);
    else setAviso({ t: "err", m: `No encontré la orden de venta ${irOV} en la lista de proyectos.` });
    setIrOV?.(null);
  }, [irOV, sos]);
  useEffect(() => {
    if (typeof window.mrpFeed !== "function") return;
    (async () => {
      try {
        const d = await window.mrpFeed();
        const m = {};
        for (const p of d.proyectos || []) {
          // Se cruza por `zoho_so_id`, y además por el número de OV: si ese id
          // viniera vacío en alguna obra, el número (SO-01127) la rescata.
          if (p.zoho_so_id) m[String(p.zoho_so_id)] = p;
          if (p.ov) m["ov:" + String(p.ov).trim().toUpperCase()] = p;
        }
        setCalById(m); setFeedHitos(Array.isArray(d.hitos) ? d.hitos : null); setFeedErr(null);
      } catch (e) {
        // Antes esto se tragaba el error y la lista se veía "normal": sin
        // morados y sin orden, idéntica a un día en que nada está
        // calendarizado. Falta de datos y ausencia de obra no pueden verse igual.
        setFeedErr(String(e?.message || e));
      }
    })();
  }, []);
  // Calendarizado = con fecha de obra de hoy en adelante. Una obra cuya fecha
  // ya pasó no va arriba ni lleva contorno: o ya se instaló, o nadie la cerró.
  // Resuelve una OV de Zoho al proyecto de IS-PMT. Por id, y si no, por número
  // de OV. Una sola función para que la lista y la ficha nunca discrepen.
  const feedDe = (s) => (s ? (calById[String(s.salesorder_id)] || calById["ov:" + String(s.salesorder_number || "").trim().toUpperCase()] || null) : null);
  /* LISTO PARA INSTALAR. [11-nov-2026] Igual que el morado de CALENDARIZADO
     pero en verde, y con otra fuente: el morado lo pone el calendario de obra
     y éste lo pone ingeniería al firmar «Entrega a instalación» en ISO
     Engineering. Viaja por el feed de IS-PMT, que ya es la tubería a esta app.

     Se mira `listo_para_instalar` y no `bom_listo`: entre cerrar el BOM y
     entregar faltan la revisión interna y la aprobación del cliente. Hoy la
     diferencia es una obra. */
  const listoDe = (s) => { const p = feedDe(s); return p?.listo_para_instalar ? p : null; };
  const calDe = (s) => {
    const p = feedDe(s);
    return p && esCalendarizado(p) && p.fecha_instalacion && p.fecha_instalacion >= hoy() ? p : null;
  };
  // Primero los calendarizados, por fecha de obra ascendente. El resto después.
  const ordenCal = (a, b) => {
    const A = calDe(a), B = calDe(b);
    if (A && !B) return -1;
    if (!A && B) return 1;
    if (A && B) return String(A.fecha_instalacion || "9999").localeCompare(String(B.fecha_instalacion || "9999"));
    return 0;
  };
  // ESTE useEffect VA ARRIBA DEL RETURN AL DETALLE, no abajo.
  // Estaba despues de `if (modo.startsWith("so:")) return <ProyectoDetalle/>` y
  // tiraba la app con React #300 ("rendered fewer hooks than expected"): al
  // entrar a un proyecto el componente salia antes y este hook no corria, asi
  // que React veia menos hooks que en el render anterior. Los hooks no pueden
  // quedar atras de ningun return condicional.
  // Qué material apartado para cada obra viene en camino.
  //
  // LA LIGA ES POR SKU, NO POR ORDEN DE COMPRA. Una OC de Zoho no dice para qué
  // proyecto es: lo que sí sabemos es qué SKU están apartados para cada OV
  // (comprometido-ov) y qué SKU traen piezas pendientes de recibir con su fecha
  // (oc-cache). Cruzarlos da una SEÑAL, no un hecho — si dos obras apartaron el
  // mismo SKU, las dos se marcan aunque el embarque sea para una. Por eso esto
  // no afirma que haya que cobrar: señala a quién revisarle el contrato.
  useEffect(() => {
    (async () => {
      try {
        const leer = async (k) => { const r = await window.storage?.get(k); return r?.value ? JSON.parse(r.value) : null; };
        const [comp, oc] = await Promise.all([leer("iso3-comprometido-ov"), leer("iso3-mrp-oc-cache-v2")]);
        const porSku = comp?.porSku || {};
        const lotes = oc?.lotes || {};
        const porOv = {};
        for (const [sku, info] of Object.entries(porSku)) {
          const ls = lotes[sku];
          if (!ls || !ls.length) continue;
          for (const o of (info?.ovs || [])) {
            const ov = String(o.ov || "").trim();
            if (!ov) continue;
            const e = (porOv[ov] = porOv[ov] || { skus: [], ocs: [], eta: null });
            if (!e.skus.includes(sku)) e.skus.push(sku);
            for (const l of ls) {
              if (l.oc && !e.ocs.includes(l.oc)) e.ocs.push(l.oc);
              if (l.eta && (!e.eta || l.eta < e.eta)) e.eta = l.eta;   // la más próxima
            }
          }
        }
        setEnvio({ porOv, corte: oc?.transitoFecha || null });
      } catch {
        setEnvio({ porOv: {}, corte: null });   // sin señales, pero la pantalla sigue
      }
    })();
  }, []);

  // CONTRATADO: lo manda `contratado-anio`, no esta pantalla.
  //
  // Aqui se calculaba solo, y de dos maneras, las dos mal (10-oct-2026):
  //   - Con factura se usaba el total de LA FACTURA. Una obra facturada a
  //     medias quedaba valuada en lo facturado, no en lo contratado.
  //   - Sin factura, total de la OV x 1.16 si `source = api`. Esa regla nacio
  //     cuando Quote Creator mandaba las ordenes sin IVA; hoy ya las manda con
  //     IVA, asi que el x1.16 lo cobraba dos veces: +536,428 USD en obra 2026.
  // Y de fondo, el contratado no se puede sacar del encabezado: el link viejo
  // de Innobyte le restaba al concepto 1 el valor de los materiales que no
  // salian en cero, y el subtotal es el unico lugar donde quedo intacto. El
  // listado de Zoho no devuelve `sub_total`, asi que la cifra se lee del blob
  // que deja el Edge Function, que si lo leyo orden por orden.
  //
  // Quien no este en el blob cae al calculo viejo, para que un ano sin barrer
  // siga pintando algo; `contratadoDe` dice de donde salio cada numero.
  const [contratados, setContratados] = useState({});   // OV -> contratado con IVA
  /* ARRIBA DEL `return <ProyectoDetalle/>` DE ESTE MISMO COMPONENTE.  [13-nov-2026]
     Estaba declarado junto a `proponerCobros`, que vive bastante más abajo —y más
     abajo que el return que abre un proyecto—. En la lista corrían todos los
     hooks; al abrir un proyecto se tomaba ese return y corría UNO MENOS, que es
     literalmente el error #300 de React: «se renderizaron menos hooks de los
     esperados». La app se caía al entrar a cualquier proyecto.

     Es la segunda vez en dos días: el 11-nov pasó lo mismo en ProyectoDetalle.
     La regla, para no repetirla: un hook va arriba de TODOS los `return` de su
     componente, no junto a la función que lo usa. */
  const [proponiendo, setProponiendo] = useState(false);
  useEffect(() => {
    // Los anios se derivan de `sos` y NO de `anios`, que se declara despues del
    // return condicional de abajo y aqui todavia esta en zona muerta.
    // En Cobranza se cargan TODOS los años aunque la lista esté en uno solo.
    // Esa pantalla enseña deuda de cualquier año, y sin su blob el contratado
    // de un proyecto de 2024 caería al cálculo viejo: el saldo saldría bien
    // —ese viene de la factura— y la columna de junto, mal.  [10-nov-2026]
    const years = (anio === "todos" || modo === "cobranza")
      ? [...new Set((sos || []).map((x) => (x.date || "").slice(0, 4)).filter(Boolean))]
      : [anio];
    if (!years.length) return;
    (async () => {
      const faltan = years.filter((y) => !contratados[`@${y}`]);
      if (!faltan.length) return;
      const add = {};
      for (const y of faltan) {
        add[`@${y}`] = true;                              // marca de ano ya intentado
        try {
          const r = await window.storage?.get(`iso3-contratado-${y}`);
          const blob = r?.value ? JSON.parse(r.value) : null;
          for (const [ov, v] of Object.entries(blob?.porOv || {})) {
            // Mismo criterio que la funcion: una venta tiene total positivo; lo
            // demas esta depurado y vale cero.
            add[ov] = (+v?.totalOrden || 0) >= 0.5 ? Math.round((+v.subtotalOrden || 0) * 1.16 * 100) / 100 : 0;
          }
        } catch { /* sin blob, se queda el calculo viejo */ }
      }
      setContratados((m) => ({ ...m, ...add }));
    })();
  }, [anio, sos, modo]);

  if (modo.startsWith("so:")) {
    const soSel = (sos || []).find((x) => String(x.salesorder_id) === String(modo.slice(3))) || null;
    return <ProyectoDetalle {...{ soId: modo.slice(3), proyData, saveProyData, setAviso, onBack: () => setModo("lista"), catalogo, feedProy: feedDe(soSel), feedErr, feedHitos, rol, puedeAjustar,
      pagosOV: soSel ? pagos[soSel.salesorder_number] : null, tcFix }} />;
  }

  const q = busca.trim().toLowerCase();
  const estadoSel = filtros.filter((x) => x === "abierto" || x === "cerrado");
  const pagoSel = filtros.filter((x) => x === "porcobrar" || x === "pagado");
  // Las órdenes anuladas o canceladas no son negocio: no se contratan, no se
  // cobran y no se deben. Las facturas canceladas ya se excluían; las OV no.
  const CANCELADAS = new Set(["void", "cancelled", "canceled"]);
  const rows = (sos || []).filter((s) => {
    if (CANCELADAS.has(String(s.status || "").toLowerCase()) || CANCELADAS.has(String(s.order_status || "").toLowerCase())) return false;
    if (anio !== "todos" && (s.date || "").slice(0, 4) !== anio) return false;                 // filtro por año
    if (estadoSel.length) { const cerrado = s.order_status === "closed"; if (!((estadoSel.includes("cerrado") && cerrado) || (estadoSel.includes("abierto") && !cerrado))) return false; }
    if (pagoSel.length) { const pagado = s.paid_status === "paid"; if (!((pagoSel.includes("pagado") && pagado) || (pagoSel.includes("porcobrar") && !pagado))) return false; }
    return !q || (s.salesorder_number || "").toLowerCase().includes(q) || (s.reference_number || "").toLowerCase().includes(q) || (s.customer_name || "").toLowerCase().includes(q) || (s.company_name || "").toLowerCase().includes(q);
  });
  /*  LA COBRANZA NO SE FILTRA POR AÑO.  [10-nov-2026]

      Fran, buscando Cabo del Sol: «claramente deben pero no salen». Tenía
      razón y el problema era más grande que la búsqueda.

      `rows` viene recortado por año, estado y pago, y la pantalla de Cobranza
      se armaba de ahí. Como el año arranca en el actual, Constanza abría
      Cobranza cada mañana viendo SOLO las órdenes levantadas este año — y la
      deuda que hay que cobrar es justamente la vieja.

      Medido ese día: INV-SO-00388, CABO DEL SOL 14, Gran Vision Design,
      47,049.46 USD de saldo, VENCIDA HACE 582 DÍAS. La orden es de abril-2025,
      así que con el año en 2026 no aparecía nunca. Y no era la única:
      SO-00057, SO-00117, SO-00206 y SO-00271 están igual. En toda la base, las
      25 facturas con más saldo suman ~48.5 M MXN y la más vieja es de
      abril-2024.

      Una deuda no tiene año de orden de venta: tiene saldo hoy y días de
      vencida. Por eso Cobranza se arma de su propia base —todas las órdenes
      que no están canceladas— y los chips de la lista no la tocan.

      LA BÚSQUEDA SÍ APLICA, PERO CON SU CAJA A LA VISTA. Heredarla en silencio
      sería el mismo error en chico: alguien busca un cliente en Proyectos,
      entra a Cobranza y ve una lista recortada sin saber por qué. Dentro de
      Cobranza la caja se pinta con lo que trae, así que el recorte se ve. */
  const baseCobranza = (sos || []).filter((s) => {
    if (CANCELADAS.has(String(s.status || "").toLowerCase()) || CANCELADAS.has(String(s.order_status || "").toLowerCase())) return false;
    return !q || (s.salesorder_number || "").toLowerCase().includes(q) || (s.reference_number || "").toLowerCase().includes(q) || (s.customer_name || "").toLowerCase().includes(q) || (s.company_name || "").toLowerCase().includes(q);
  });

  const filtrando = filtros.length > 0 || !!q || anio !== "todos";
  // BUSCAS ALGO QUE SI EXISTE Y EL FILTRO LO ESCONDE.
  //
  // El ano arranca en el actual, asi que cualquier obra de un ano anterior se
  // busca y contesta "0 proyectos" aunque este ahi. Paso dos dias seguidos con
  // CHILENO GE 12 (SO-00734, de dic-2025): el dato perfecto en el cache y la
  // pantalla en blanco. Un buscador que calla cuando SI encontro algo entrena a
  // desconfiar de la app.
  //
  // Se busca en TODAS las OV vivas, ignorando ano y chips, y se ofrece abrirla
  // de un clic. No se cambian los filtros por su cuenta: quien busca sigue
  // mandando, solo deja de estar a ciegas.
  const escondidas = (!rows.length && q)
    ? (sos || []).filter((s) => {
        if (CANCELADAS.has(String(s.status || "").toLowerCase())) return false;
        if (CANCELADAS.has(String(s.order_status || "").toLowerCase())) return false;
        return (s.salesorder_number || "").toLowerCase().includes(q)
            || (s.reference_number || "").toLowerCase().includes(q)
            || (s.customer_name || "").toLowerCase().includes(q)
            || (s.company_name || "").toLowerCase().includes(q);
      }).slice(0, 8)
    : [];
  const anios = Array.from(new Set((sos || []).map((s) => (s.date || "").slice(0, 4)).filter(Boolean))).sort().reverse();
  // Las OV creadas por API (QUOTE CREATOR) llegan SIN IVA; les sumamos 16% solo para mostrar el valor con IVA.
  const ivaF = (s) => (String(s.source || "").toLowerCase() === "api" ? 1.16 : 1);
  // Valores REALES por OV. El saldo verdadero se paga contra la FACTURA (no contra la OV),
  // por eso cruzamos por número de OV. Si hay factura, mandan sus montos (ya traen IVA y el
  // saldo real). Si NO hay factura, usamos la OV y le sumamos 16% cuando venga de API sin IVA.
  // Devuelve { total, balance, cur } de las facturas de esa OV.
  const facOf = (s) => {
    const f = fact[s.salesorder_number];
    if (!f || !f.n) return null;
    // Caché con el formato viejo (un solo total, sin moneda): se asume la de la OV.
    if (f.total != null) return { total: +f.total || 0, balance: +f.balance || 0, cur: String(s.currency_code || "MXN").toUpperCase() };
    const buckets = Object.entries(f).filter(([, v]) => v && typeof v === "object");
    if (!buckets.length) return null;
    buckets.sort((a, b) => (b[1].t || 0) - (a[1].t || 0));
    const [cur, v] = buckets[0];
    return { total: +v.t || 0, balance: +v.b || 0, cur };
  };
  // Moneda en la que se reporta el proyecto: la de sus facturas si las hay,
  // porque son el documento con el que se cobra; si no, la de la OV.
  // [17-dic-2026] Contratos separados USD + MXN: ver contratoSeparado(). Se lee tcFix y no `tc`
  // porque `tc` se declara mas abajo y estas funciones se llaman antes.
  const sepDe = (s) => contratoSeparado(proyData[s.salesorder_id], pagos[s.salesorder_number], +tcFix || 0,
    contratados[s.salesorder_number] !== undefined ? contratados[s.salesorder_number] : (+s.total || 0) * ivaF(s), s);
  const curOf = (s) => { if (sepDe(s)) return "USD"; const f = facOf(s); return f ? f.cur : String(s.currency_code || "MXN").toUpperCase(); };
  // Postventa: el cliente literal "POSTVENTA" cubre 121 de 123 casos; los otros
  // dos se le facturaron al cliente real pero traen POSTVENTA en el nombre.
  const esPostventa = (s) => {
    const c = String(s.customer_name || s.company_name || "").trim().toUpperCase();
    return c === "POSTVENTA" || /POSTVENTA/.test(String(s.reference_number || "").toUpperCase());
  };
  // De donde salio el contratado de esta OV: "fn" del blob de contratado-anio,
  // "est" del calculo viejo. Sirve para decirlo en pantalla en vez de esconderlo.
  const contratadoDe = (s) => (contratados[s.salesorder_number] !== undefined ? "fn" : "est");
  const totDoc = (s) => {                                                        // contratado (moneda de la OV)
    const sp = sepDe(s); if (sp) return sp.totalEq;                              // [17-dic] USD + MXN al TC del dia
    const c = contratados[s.salesorder_number];
    if (c !== undefined) return c;
    return (+s.total || 0) * ivaF(s);
  };
  const balDoc = (s) => { const f = facOf(s); return f ? f.balance : (+s.balance || 0) * ivaF(s); };  // saldo Zoho (moneda de la OV)
  const manualOf = (s) => (proyData[s.salesorder_id]?.pagos || []).reduce((a, b) => a + (+b.monto || 0), 0);

  /* ── PROPONER LOS COBROS DE TODAS LAS OBRAS DE UNA VEZ ──────────────────
     [11-nov-2026] Fran: «el calendario de IS-PMT para ver cuándo termina lo
     calendarizado y ahí proponer el pago del finiquito. Y los proyectos que
     tienen un porcentaje de anticipo menor al 60%, proponer un 30% de pago en
     una fecha próxima y que diga estimado».

     Con 99 obras, ir ficha por ficha no se hace nunca. Esto recorre todas y
     deja la propuesta escrita; el equipo corrige y confirma.

     TRES REGLAS QUE NO SE NEGOCIAN
     1. No pisa lo que ya existe. Una obra con cobros capturados se salta
        entera: el trabajo del equipo le gana a mi propuesta siempre.
     2. Nada de lo que propongo suma. Nace `sugerido`, y suma cuando una
        persona lo confirma.
     3. Lo que no tiene de dónde colgar una fecha nace SIN fecha y se queda en
        FALTA INFORMACIÓN, con su monto a la vista. Nunca se inventa un mes
        para que el renglón se vea completo. */
  const proponerCobros = async () => {
    if (proponiendo) return;
    setProponiendo(true);
    try {
      // Las ETAs se leen una sola vez para las 99 obras, no una por obra.
      let lotes = null, porSku = null;
      try {
        const [rOc, rComp] = await Promise.all([
          window.storage?.get("iso3-mrp-oc-cache-v2"),
          window.storage?.get("iso3-comprometido-ov"),
        ]);
        const oc = JSON.parse(typeof rOc === "string" ? rOc : rOc?.value || "null");
        const comp = JSON.parse(typeof rComp === "string" ? rComp : rComp?.value || "null");
        lotes = oc?.lotes || null;
        porSku = comp?.porSku || null;
      } catch { /* sin OC: el ship notification nace sin fecha, y se ve */ }

      // OV -> última llegada de equipo. Se arma de una pasada sobre el
      // comprometido, en vez de recorrerlo entero por cada obra.
      const etaPorOv = new Map();
      if (lotes && porSku) {
        for (const [sku, v] of Object.entries(porSku)) {
          let ult = null;
          for (const l of (lotes[sku] || [])) {
            const e = String(l?.eta || "").slice(0, 10);
            if (/^\d{4}-\d{2}-\d{2}$/.test(e) && (!ult || e > ult)) ult = e;
          }
          if (!ult) continue;
          for (const o of (v?.ovs || [])) {
            const ov = String(o.ov || "").trim().toUpperCase();
            if (!ov) continue;
            if (!etaPorOv.has(ov) || etaPorOv.get(ov) < ult) etaPorOv.set(ov, ult);
          }
        }
      }

      const d = { ...proyData };
      let tocadas = 0, saltadas = 0, renglones = 0, sinFecha = 0;

      for (const s of baseCobranza) {
        const id = s.salesorder_id;
        const falta = balNeto(s);
        if (!(falta > 0.5)) continue;
        if ((d[id]?.cobros || []).length) { saltadas++; continue; }

        const ov = String(s.salesorder_number || "").trim().toUpperCase();
        const feed = feedDe(s);
        const pct = pctPagado(s);
        const base = { ov, proyecto: s.reference_number || s.customer_name || ov, moneda: curOf(s) };
        const nuevos = [];

        // El 30% solo para quien lleva menos del 60% cobrado. Arriba de eso el
        // escalón del embarque ya se cobró y proponerlo de nuevo manda a
        // cobranza a pedir dinero que ya entró.
        if (pct !== null && pct < 60) {
          const eta = etaPorOv.get(ov) || "";
          const ship = Math.min(falta, Math.round(totDoc(s) * 0.3));
          if (ship > 0) {
            nuevos.push({
              id: uid(), ...base, etiqueta: "Ship notification (estimado)", monto: ship,
              fecha: eta, estado: "sugerido",
              porque: eta ? `llega equipo de esta obra el ${eta}` : "no se encontró equipo en camino de esta obra",
            });
            if (!eta) sinFecha++;
          }
        }

        const yaPuesto = nuevos.reduce((a, c) => a + c.monto, 0);
        const fin = Math.max(0, falta - yaPuesto);
        if (fin > 0) {
          // La fecha de ENTREGA, no la de instalación: el finiquito se cobra
          // cuando la obra se entrega, y la instalación es el principio del
          // último tramo. `fecha_fin_calendario` lo manda IS-PMT desde hoy.
          const entrega = feed?.fecha_fin_calendario || "";
          nuevos.push({
            id: uid(), ...base, etiqueta: "Finiquito (estimado)", monto: fin,
            fecha: entrega, estado: "sugerido",
            porque: entrega ? `la obra termina el ${entrega} según IS-PMT` : "esta obra no está calendarizada en IS-PMT",
          });
          if (!entrega) sinFecha++;
        }

        if (nuevos.length) {
          d[id] = { ...(d[id] || {}), cobros: nuevos };
          tocadas++; renglones += nuevos.length;
        }
      }

      if (!tocadas) {
        setAviso({ t: "ok", m: saltadas ? `Nada que proponer: las ${saltadas} obras con saldo ya tienen cobros capturados.` : "Nada que proponer: no hay obras con saldo." });
        return;
      }
      saveProyData(d);
      setAviso({
        t: "ok",
        m: `${renglones} cobro(s) propuestos en ${tocadas} obra(s)` +
           (saltadas ? ` · ${saltadas} ya tenían captura y no se tocaron` : "") +
           (sinFecha ? ` · ${sinFecha} sin fecha: quedan en FALTA INFORMACIÓN y no suman` : "") +
           ". Todos nacen como estimados: no suman hasta que alguien los confirme.",
      });
    } finally { setProponiendo(false); }
  };
  // Por cobrar real.
  //
  // El saldo de una FACTURA en Zoho ya viene neto de los pagos registrados allá
  // — el de Pogue, por ejemplo, bajó de 300,294 a 150,147 solo. Si encima le
  // restáramos los pagos capturados a mano en esta app, un pago que exista en
  // los dos lados se descontaría DOS VECES y el por cobrar saldría de menos.
  // Por eso la captura manual solo se resta cuando NO hay factura: ahí el saldo
  // sale de la orden de venta, que no refleja ningún pago.
  // Cobrado de verdad: lo que las facturas de Zoho ya recibieron mas lo
  // tecleado aqui. Un pago capturado a mano que TAMBIEN exista en Zoho se
  // contaria dos veces; hoy no hay ninguno (0 de 50 proyectos con datos
  // propios), por eso se suma derecho, pero es lo primero que hay que mirar si
  // alguna vez el cobrado sale de mas.
  const cobradoDe = (s) => {
    const sp = sepDe(s); if (sp) return sp.cobEq;
    const f = facOf(s);
    return (f ? Math.max(0, (+f.total || 0) - (+f.balance || 0)) : 0) + manualOf(s);
  };
  // MEDIR CONTRA EL CONTRATO Y NO CONTRA LA FACTURA (16-oct-2026)
  //
  // Por omision el saldo sale de la factura de Zoho, y eso falla cuando la OV
  // se facturo de menos. El caso que lo destapo: SO-00403 PALMILLA 514, 228,675
  // USD contratados, UNA factura de 172,524.24 ya pagada y por lo tanto saldo
  // de factura CERO. La app la daba por liquidada al 100% con 56,150.76 que
  // nunca se facturaron ni se cobraron.
  //
  // Con `medirVsContrato` prendido en los datos del proyecto, el saldo pasa a
  // ser contratado - cobrado. Se prende UNO POR UNO a proposito: hay 191
  // ordenes en el mismo caso, y la diferencia no siempre es dinero por cobrar
  // -puede estar facturada en COMPAQ, que no se habla con Zoho-. Prenderlo en
  // bloque mandaria a cobranza a perseguir dinero que ya entro.
  const vsContrato = (s) => !!proyData[s.salesorder_id]?.medirVsContrato;
  const balNeto = (s) => {
    const sp = sepDe(s); if (sp) return sp.saldoEq;
    if (vsContrato(s)) return Math.max(0, totDoc(s) - cobradoDe(s));
    const f = facOf(s);
    return f ? Math.max(0, balDoc(s)) : Math.max(0, balDoc(s) - manualOf(s));
  };
  // Pagos recibidos de Zoho para esa OV (los de verdad, no los tecleados).
  const pagosDe = (s) => pagos[s.salesorder_number] || null;
  // Resumen: MXN base (con IVA) y USD al TC de hoy
  const tc = +tcFix || 0;
  // % pagado. Sale de totDoc y balNeto, las MISMAS funciones que pintan el
  // renglón: una fórmula propia acabaría diciendo un número distinto al "por
  // cobrar" de al lado, y nadie sabría a cuál creerle.
  //
  // El 100% se ata al SALDO, no al redondeo. Con 500 de saldo sobre 100,000 el
  // redondeo decía 100% y ese proyecto caía en el filtro "Liquidado": quien
  // busca liquidados estaría viendo deudores. Ahora 100 significa que no debe
  // nada (mismo umbral de 0.50 que ya usa el contador de los que deben), y
  // mientras deba algo el techo es 99.
  const pctPagado = (s) => {
    const t = totDoc(s);
    if (!(t > 0)) return null;
    if (balNeto(s) <= 0.5) return 100;
    return Math.max(0, Math.min(99, Math.floor(((t - balNeto(s)) / t) * 100)));
  };
  const RANGOS = {
    sinpago: (p) => p !== null && p <= 0,
    medio:   (p) => p !== null && p > 0 && p <= 50,
    avance:  (p) => p !== null && p > 50 && p < 90,
    casi:    (p) => p !== null && p >= 90 && p < 100,
    liquidado: (p) => p !== null && p >= 100,
    /* [18-nov-2026] Fran. El esquema es 60/30/10: con menos de 70% falta el EMBARQUE (aviso de
       envio, el 30%); con 70% o mas solo falta el FINIQUITO (10%). Se cruzan con los otros rangos
       a proposito: son la lectura por etapa de cobro, no por tramo de porcentaje. */
    bajo70:  (p) => p !== null && p < 70,
    sobre70: (p) => p !== null && p >= 70 && p < 100,
  };
  const pasaPct = (s) => pctSel === "todos" || (RANGOS[pctSel] || (() => true))(pctPagado(s));

  // Las tres señales que Fran definió. Cualquiera cuenta; se muestran todas
  // para que quien cobra vea en qué se apoya, no un sí/no sin sustento.
  const senales = (s) => {
    const e = envio?.porOv?.[s.salesorder_number] || null;
    const c = calDe(s);
    const out = [];
    if (e?.ocs?.length) out.push(`material en OC (${e.ocs.slice(0, 3).join(", ")}${e.ocs.length > 3 ? "…" : ""})`);
    if (e?.eta) out.push(`llegada estimada ${e.eta}`);
    if (c) out.push(`obra calendarizada ${c.fecha_instalacion}`);
    return out;
  };
  // Toca revisarle el embarque: pagó la mitad o menos y YA hay algo en marcha.
  // El monto no se calcula a propósito — varía por contrato.
  /* [18-nov-2026] Umbral 50% -> 70%. Con el 60% de anticipo del contrato estandar, el cliente que
     ya dio su anticipo quedaba FUERA de este filtro, justo cuando toca cobrarle el embarque. */
  const tocaShip = (s) => { const p = pctPagado(s); return p !== null && p < 70 && senales(s).length > 0; };

  const nCal = rows.reduce((a, s) => a + (calDe(s) ? 1 : 0), 0);   // calendarizados dentro de lo filtrado
  const nShip = rows.reduce((a, s) => a + (tocaShip(s) ? 1 : 0), 0);
  // Como se ordena la lista. "cal" es el orden de siempre — calendarizados
  // primero por fecha de obra — y sigue siendo el default: es con el que la
  // gente ya lee esta pantalla. Los demas son para buscar algo concreto.
  const ORDENES = {
    cal:      { txt: "Calendarizados primero", cmp: ordenCal },
    fechaDes: { txt: "Fecha ↓ (recientes)",    cmp: (a, b) => String(b.date || "").localeCompare(String(a.date || "")) },
    fechaAsc: { txt: "Fecha ↑ (antiguas)",     cmp: (a, b) => String(a.date || "").localeCompare(String(b.date || "")) },
    ovDes:    { txt: "OV ↓ (mayor a menor)",   cmp: (a, b) => String(b.salesorder_number || "").localeCompare(String(a.salesorder_number || ""), undefined, { numeric: true }) },
    ovAsc:    { txt: "OV ↑ (menor a mayor)",   cmp: (a, b) => String(a.salesorder_number || "").localeCompare(String(b.salesorder_number || ""), undefined, { numeric: true }) },
  };
  const visibles = [...rows].filter((s) => (!soloCal || calDe(s)) && (!soloShip || tocaShip(s)) && pasaPct(s))
    .sort((ORDENES[orden] || ORDENES.cal).cmp);

  // Exportar LO QUE SE VE: los mismos renglones, en el mismo orden, con las
  // mismas cifras que pinta la pantalla. Se arma con las mismas funciones
  // (totDoc, pctPagado, balNeto) a proposito: un export con formula propia
  // acabaria diciendo un numero distinto al de la pantalla y nadie sabria a
  // cual creerle. La moneda va en su columna porque la lista mezcla USD y MXN
  // y sumar las dos juntas no significa nada.
  const exportar = () => {
    const col = [
      "OV", "Proyecto", "Cliente", "Fecha OV", "Moneda", "Contratado", "Pagado %",
      "Por cobrar", "Pago manual", "Tiene factura", "Estado OV", "Estado de pago",
      "Calendarizado", "Cobrar embarque", "Por que",
    ];
    // Se reusa csvCell, el mismo escapador que ya usan los otros exports de la
    // app, en vez de escribir otro aqui.
    const num = (n) => (isFinite(n) ? (+n).toFixed(2) : "");
    const filas = visibles.map((s) => {
      const c = calDe(s), p = pctPagado(s), ship = tocaShip(s);
      return [
        s.salesorder_number || "", s.reference_number || "", s.customer_name || "", s.date || "",
        curOf(s), num(totDoc(s)), p === null ? "" : p, num(balNeto(s)), num(manualOf(s)),
        facOf(s) ? "si" : "no", s.order_status === "closed" ? "cerrado" : "abierto",
        s.paid_status || "", c ? c.fecha_instalacion : "", ship ? "si" : "no",
        ship ? senales(s).join(" · ") : "",
      ].map(csvCell).join(",");
    });
    // El BOM es lo que hace que Excel respete los acentos.
    const csv = "\uFEFF" + [col.map(csvCell).join(","), ...filas].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    a.download = `proyectos-${new Date().toISOString().slice(0, 10)}.csv`;
    // Sin revokeObjectURL: en Safari revocar justo despues del click cancela la
    // descarga. Es lo mismo que hace el export del MRP, que ya funciona.
    a.click();
  };
  // Sobre `baseCobranza`, no sobre `rows`: el número del botón tiene que ser
  // el mismo que se va a encontrar adentro. Contar sobre la lista filtrada
  // decía «Cobranza (3)» con treinta deudores atrás.
  const nDeben = baseCobranza.reduce((a, s) => a + (balNeto(s) > 0.5 ? 1 : 0), 0);



  // ── Cobranza ────────────────────────────────────────────────────────────
  // Quién debe, cuánto y desde cuándo, en una pantalla. Antes había que abrir
  // proyecto por proyecto: Constanza hace esto todos los días para cobrarle a
  // los clientes. Usa los MISMOS cálculos que el resumen (facOf, balNeto), así
  // que no puede discrepar de lo que dice la lista.
  if (modo === "cobranza") {
    const hoyISO = hoy();
    const dias = (d) => (d ? Math.floor((new Date(hoyISO) - new Date(d)) / 86400000) : null);

    const deudores = baseCobranza
      .map((s) => {
        const f = facOf(s), saldo = balNeto(s);
        return {
          s, saldo, cur: curOf(s), total: totDoc(s), pct: pctPagado(s),
          fdoc: fact[s.salesorder_number]?.fdoc || null,
          venc: fact[s.salesorder_number]?.venc || null,
          conFactura: !!f, pv: esPostventa(s), sep: sepDe(s),
          // Si esta facturada lo dice ZOHO, no la busqueda de facturas. `facOf`
          // cruza por reference_number y falla callado cuando la factura no lo
          // trae; `invoiced_status` es el campo de la orden y no se equivoca.
          fact: String(s.invoiced_status || "").toLowerCase(),
        };
      })
      .filter((d) => d.saldo > 0.5)
      .map((d) => ({ ...d, edad: dias(d.fdoc), atraso: d.venc ? dias(d.venc) : null }))
      .sort((a, b) => (b.edad ?? -1) - (a.edad ?? -1));

    const cubo = (d) => {
      if (d.edad == null) return "sinf";
      if (d.edad <= 30) return "d30";
      if (d.edad <= 60) return "d60";
      if (d.edad <= 90) return "d90";
      return "d90x";
    };
    const CUBOS = [["d30", "0–30 días", "text-stone-600"], ["d60", "31–60", "text-amber-700"],
                   ["d90", "61–90", "text-orange-700"], ["d90x", "más de 90", "text-red-700"],
                   ["sinf", "sin factura", "text-stone-400"]];
    /* [18-nov-2026] Filtros de Cobranza. Cuatro grupos que SE SUMAN (Fran: «sumar filtro, por ejemplo
       calendarizados y POSTVENTA y normales»): etapa de cobro, calendarizados, tipo y antigüedad.
       Etapa: 60/30/10 -> <70% falta el embarque, >=70% falta el finiquito.
       Cada conteo se calcula con los OTROS grupos aplicados: el número del botón es lo que vas a ver. */
    const ETAPAS = [
      ["todos", "Todas", () => true],
      ["emb", "Menos de 70% · embarque", (d) => d.pct != null && d.pct < 70],
      ["fin", "70% o más · finiquito", (d) => d.pct != null && d.pct >= 70],
    ];
    const TIPOS = [
      ["todos", "Todos", () => true],
      ["obra", "Normales", (d) => !d.pv],
      ["pv", "Postventa", (d) => d.pv],
    ];
    const fEt = (ETAPAS.find((e) => e[0] === cobEt) || ETAPAS[0])[2];
    const fTipo = (TIPOS.find((e) => e[0] === cobTipo) || TIPOS[0])[2];
    const fCal = (d) => !cobCal || !!calDe(d.s);
    const fAnt = (d) => cobF === "todos" || cubo(d) === cobF;
    const pasaSin = (sin) => (d) => (sin === "et" || fEt(d)) && (sin === "tipo" || fTipo(d)) && (sin === "cal" || fCal(d)) && (sin === "ant" || fAnt(d));
    const cuenta = (sin, f) => deudores.filter((d) => pasaSin(sin)(d) && f(d)).length;
    // Orden por columna. El dinero se compara en dólares (los pesos al TC del día): ordenar saldos
    // de dos monedas por su número crudo pondría 100,000 MXN arriba de 50,000 USD.
    const usdEq = (n, cur) => (cur === "USD" ? n : (tc > 0 ? n / tc : n));
    const CLAVES = {
      ov:     (d) => String(d.s.salesorder_number || ""),
      cli:    (d) => String(d.s.customer_name || d.s.company_name || "").toLowerCase(),
      total:  (d) => usdEq(d.total, d.cur),
      pct:    (d) => d.pct,
      saldo:  (d) => usdEq(d.saldo, d.cur),
      edad:   (d) => d.edad,
      atraso: (d) => d.atraso,
      obra:   (d) => (calDe(d.s) ? calDe(d.s).fecha_instalacion : null),
    };
    const cmpOrd = (a, b) => {
      const f = CLAVES[cobOrd.k] || CLAVES.edad, x = f(a), y = f(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;            // sin dato siempre al final, en los dos sentidos
      if (y == null) return -1;
      const c = typeof x === "string" ? x.localeCompare(y, undefined, { numeric: true }) : x - y;
      return cobOrd.dir === "asc" ? c : -c;
    };
    const ordenaPor = (k) => setCobOrd((o) => (o.k === k ? { k, dir: o.dir === "asc" ? "desc" : "asc" } : { k, dir: "asc" }));
    const flecha = (k) => (cobOrd.k === k ? (cobOrd.dir === "asc" ? " ▲" : " ▼") : "");
    const vistos = deudores.filter(pasaSin(null)).sort(cmpOrd);
    /* [18-nov-2026] «Reportar lo que se ve»: manda por correo EXACTAMENTE esta tabla — los
       mismos renglones, en el mismo orden, con los filtros escritos arriba del correo.
       Las cifras salen de los mismos campos que pinta la pantalla (d.total, d.pct, d.saldo,
       d.edad), no de una formula aparte. */
    const reportar = async () => {
      if (!vistos.length || cobEnv === "enviando") return;
      const nombreDe = (lista, k) => ((lista.find((e) => e[0] === k) || [])[1] || "");
      const filtrosTxt = [
        cobEt !== "todos" && `Etapa: ${nombreDe(ETAPAS, cobEt)}`,
        cobTipo !== "todos" && `Tipo: ${nombreDe(TIPOS, cobTipo)}`,
        cobCal && "Solo calendarizados",
        cobF !== "todos" && `Antigüedad: ${nombreDe(CUBOS, cobF)}`,
        busca && `Búsqueda: «${busca}»`,
        `Orden: ${({ ov: "OV", cli: "Cliente", total: "Contratado", pct: "Pagado", saldo: "Por cobrar", edad: "Antigüedad", atraso: "Vencida" })[cobOrd.k] || cobOrd.k} ${cobOrd.dir === "asc" ? "de menor a mayor" : "de mayor a menor"}`,
      ].filter(Boolean).join(" · ");
      const sum = (c) => vistos.filter((d) => d.cur === c).reduce((a, d) => a + d.saldo, 0);
      const totalesTxt = [sum("USD") > 0.5 && `$${mx0(sum("USD"))} USD`, sum("MXN") > 0.5 && `$${mx0(sum("MXN"))} MXN`].filter(Boolean).join(" y ") + " por cobrar";
      const filas = vistos.map((d) => {
        const c = calDe(d.s);
        return [
          d.s.salesorder_number + (d.pv ? " · POSTVENTA" : ""),
          d.s.reference_number || "—",
          d.s.customer_name || d.s.company_name || "—",
          `$${mx0(d.total)} ${d.cur}`,
          d.pct == null ? "—" : `${d.pct}%`,
          `$${mx0(d.saldo)} ${d.cur}`,
          d.edad == null ? "sin factura" : `${d.edad} d`,
          d.atraso == null ? "—" : d.atraso > 0 ? `${d.atraso} d` : "al corriente",
          c ? c.fecha_instalacion : "—",
        ];
      });
      setCobEnv("enviando");
      try {
        const r = await window.reporteCobranza({
          filtros: filtrosTxt, totales: totalesTxt,
          columnas: ["OV", "Proyecto", "Cliente", "Contratado", "Pagado", "Por cobrar", "Antig.", "Vencida", "Obra"],
          filas,
        });
        setCobEnv({ ok: true, m: `Enviado a ${(r.to || []).length || "la lista de cobranza"}${(r.to || []).length ? " personas: " + r.to.join(", ") : ""}` });
      } catch (e) {
        setCobEnv({ ok: false, m: String(e?.message || e) });
      }
    };
    const chip = (on, color = "emerald") => `px-2.5 py-1 text-xs rounded-full border transition-colors ${on
      ? (color === "violet" ? "bg-violet-600 text-white border-violet-600" : color === "sky" ? "bg-sky-600 text-white border-sky-600" : "bg-emerald-600 text-white border-emerald-600")
      : (color === "violet" ? "bg-white text-violet-700 border-violet-300 hover:border-violet-500" : color === "sky" ? "bg-white text-sky-700 border-sky-300 hover:border-sky-500" : "bg-white text-stone-600 border-stone-300 hover:border-emerald-400")}`;
    const sumaUSD = (l) => l.reduce((a, d) => a + (d.cur === "USD" ? d.saldo : (tc > 0 ? d.saldo / tc : 0)), 0);

    return (
      <div className="space-y-3">
        <div className="panel-iso rounded-lg p-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-emerald-100">Cobranza · todos los años</p>
              <p className="text-2xl font-bold font-mono leading-tight">${mx0(sumaUSD(deudores))} <span className="text-sm font-normal text-emerald-100">USD por cobrar</span></p>
              <p className="text-[11px] text-emerald-100/90">{deudores.length} proyecto{deudores.length === 1 ? "" : "s"} con saldo · ordenados por antigüedad, el más viejo arriba</p>
              {/* Se dice en voz alta: esta pantalla NO hereda los chips ni el
                  año de Proyectos. Antes sí, y por eso escondía la deuda
                  vieja, que es justo la que hay que cobrar. */}
              <p className="text-[11px] text-emerald-100/80">Sin filtros de año ni de estado: aquí sale todo lo que tiene saldo, venga de donde venga.</p>
            </div>
            <button onClick={() => setModo("lista")} className="px-2.5 py-1 text-[11px] rounded bg-white/15 hover:bg-white/25 border border-white/25">← Volver a proyectos</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-3">
            {CUBOS.map(([k, t]) => {
              const l = deudores.filter((d) => cubo(d) === k);   // la tarjeta resumen sigue siendo de TODO lo que se debe
              return (
                <div key={k} className={`rounded-lg px-2.5 py-2 ${k === "d90x" ? "bg-red-500/30 ring-1 ring-red-200/50" : "bg-white/10"}`}>
                  <p className="text-[10px] uppercase tracking-widest text-emerald-100">{t}</p>
                  <p className="text-sm font-bold font-mono">${mx0(sumaUSD(l))}</p>
                  <p className="text-[10px] font-mono text-emerald-100/80">{l.length} proy.</p>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-emerald-100/80 mt-2">
            La antigüedad se cuenta desde la <b>factura más vieja que sigue con saldo</b>, no desde la orden de venta. El saldo es el de Zoho, neto de los pagos ya registrados allá.
          </p>
        </div>

        {/* La búsqueda vive aquí con su contenido a la vista: si alguien dejó
            algo escrito en Proyectos, se ve que la lista está recortada en vez
            de preguntarse dónde quedó un deudor. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <input value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar cliente, OV o proyecto…"
            className="px-3 py-1.5 text-xs border border-stone-300 rounded-full w-64 focus:outline-none focus:border-emerald-500" />
          {busca && <button onClick={() => setBusca("")} className="px-2 py-1 text-[11px] text-stone-400 hover:text-stone-700 underline">quitar la búsqueda</button>}
          <button onClick={() => { if (window.confirm(`¿Mandar por correo los ${vistos.length} proyectos que estás viendo, en este orden, a la lista de cobranza (Constanza, Jesús, client.care y Fran)?`)) reportar(); }}
            disabled={!vistos.length || cobEnv === "enviando"}
            title="Manda por isonotifies esta misma tabla, con los filtros y el orden que tienes puestos"
            className={`ml-auto px-3 py-1.5 text-xs font-medium rounded-full border bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800 ${(!vistos.length || cobEnv === "enviando") ? "opacity-40 cursor-not-allowed" : ""}`}>
            {cobEnv === "enviando" ? "Enviando…" : `✉ Reportar lo que se ve (${vistos.length})`}
          </button>
        </div>
        {cobEnv && cobEnv !== "enviando" && (
          <p className={`text-[11px] rounded px-2.5 py-1.5 border ${cobEnv.ok ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-red-50 border-red-200 text-red-700"}`}>
            {cobEnv.ok ? "✓ " : "✗ "}{cobEnv.m}
            <button onClick={() => setCobEnv(null)} className="ml-2 underline opacity-70">cerrar</button>
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-stone-400 mr-1">Etapa:</span>
          {ETAPAS.map(([k, t, f]) => (
            <button key={k} onClick={() => setCobEt(k)} className={chip(cobEt === k)}>{t} ({cuenta("et", f)})</button>
          ))}
          <span className="text-[11px] text-stone-400 ml-2 mr-1">Tipo:</span>
          {TIPOS.map(([k, t, f]) => (
            <button key={k} onClick={() => setCobTipo(k)} className={chip(cobTipo === k, k === "pv" ? "sky" : "emerald")}>{t} ({cuenta("tipo", f)})</button>
          ))}
          <button onClick={() => !feedErr && setCobCal((v) => !v)} disabled={!!feedErr}
            title={feedErr ? "Sin feed de IS-PMT no se sabe qué está calendarizado" : "Se suma a los demás filtros: solo obras calendarizadas de hoy en adelante"}
            className={`${chip(cobCal, "violet")} ml-2 ${feedErr ? "opacity-40 cursor-not-allowed" : ""}`}>
            Calendarizados{feedErr ? "" : ` (${cuenta("cal", (d) => !!calDe(d.s))})`}
          </button>
          {(cobEt !== "todos" || cobTipo !== "todos" || cobCal || cobF !== "todos") && (
            <button onClick={() => { setCobEt("todos"); setCobTipo("todos"); setCobCal(false); setCobF("todos"); }}
              className="px-2 py-1 text-[11px] text-stone-400 hover:text-stone-700 underline">limpiar</button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-stone-400 mr-1">Antigüedad:</span>
          {[["todos", "Todas"], ...CUBOS.map(([k, t]) => [k, t])].map(([k, t]) => (
            <button key={k} onClick={() => setCobF(k)}
              className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${cobF === k ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-stone-600 border-stone-300 hover:border-emerald-400"}`}>
              {t} ({cuenta("ant", k === "todos" ? () => true : (d) => cubo(d) === k)})
            </button>
          ))}
        </div>

        <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-stone-50 border-b border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500">
              {[["ov", "OV · proyecto", "left"], ["cli", "Cliente", "left"], ["total", "Contratado", "right"], ["pct", "Pagado", "right"],
                ["saldo", "Por cobrar", "right"], ["edad", "Antigüedad", "right"], ["atraso", "Vencida", "right"]].map(([k, t, al]) => (
                <th key={k} onClick={() => ordenaPor(k)} title="Clic para ordenar; otro clic invierte"
                  className={`text-${al} px-3 py-2 cursor-pointer select-none hover:text-emerald-700 ${cobOrd.k === k ? "text-emerald-700" : ""}`}>{t}{flecha(k)}</th>
              ))}
            </tr></thead>
            <tbody>
              {vistos.map((d) => (
                <tr key={d.s.salesorder_id} onClick={() => setModo("so:" + d.s.salesorder_id)}
                    className="border-b border-stone-100 cursor-pointer hover:bg-stone-50">
                  <td className="px-3 py-2">
                    <span className="font-mono text-xs font-semibold">{d.s.salesorder_number}</span>
                    {d.pv && <span className="ml-1 text-[9px] px-1 py-0.5 rounded bg-sky-100 text-sky-800 font-semibold">POSTVENTA</span>}
                    {d.sep && <span className="ml-1 text-[9px] px-1 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold"
                      title={`USD: por cobrar $${mx0(d.sep.saldoUSD)} · MXN: por cobrar $${mx0(d.sep.saldoMXN)}`}>USD+MXN</span>}
                    {/* Lo que no se facturo no se puede cobrar, y era lo unico
                        que esta tabla no decia: la antiguedad salia "sin
                        factura" en gris, que se lee como dato faltante y no
                        como el pendiente que es. */}
                    {d.fact !== "invoiced" && (
                      <span className={`ml-1 text-[9px] px-1 py-0.5 rounded font-semibold ${d.fact === "partially_invoiced" ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-700"}`}>
                        {d.fact === "partially_invoiced" ? "FACT. PARCIAL" : "SIN FACTURAR"}
                      </span>
                    )}
                    <span className="block text-xs text-stone-600">{d.s.reference_number || "—"}</span>
                    {calDe(d.s) && <span className="block text-[10px] text-violet-700">obra calendarizada {calDe(d.s).fecha_instalacion}</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-stone-600">{d.s.customer_name || d.s.company_name || "—"}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs text-stone-500">${mx0(d.total)} <span className="text-[9px] text-stone-400">{d.cur}</span></td>
                  {/* Mismo pctPagado() que la lista de proyectos: dos formulas
                      para el mismo porcentaje acaban diciendo numeros distintos
                      y nadie sabe a cual creerle. */}
                  <td className={`px-3 py-2 text-right font-mono text-xs ${d.pct == null ? "text-stone-300" : d.pct >= 100 ? "text-emerald-700 font-semibold" : d.pct <= 0 ? "text-red-700 font-semibold" : "text-stone-600"}`}>
                    {d.pct == null ? "—" : `${d.pct}%`}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">${mx0(d.saldo)} <span className="text-[9px] text-stone-400">{d.cur}</span></td>
                  <td className={`px-3 py-2 text-right font-mono text-xs ${d.edad == null ? "text-stone-300" : d.edad > 90 ? "text-red-700 font-bold" : d.edad > 60 ? "text-orange-700 font-semibold" : d.edad > 30 ? "text-amber-700" : "text-stone-500"}`}>
                    {d.edad == null ? "sin factura" : `${d.edad} d`}
                    {d.fdoc && <span className="block text-[9px] text-stone-400 font-normal">desde {d.fdoc}</span>}
                  </td>
                  <td className={`px-3 py-2 text-right font-mono text-xs ${d.atraso != null && d.atraso > 0 ? "text-red-700 font-semibold" : "text-stone-300"}`}>
                    {d.atraso == null ? "—" : d.atraso > 0 ? `${d.atraso} d` : "al corriente"}
                  </td>
                </tr>
              ))}
              {!vistos.length && <tr><td colSpan="7" className="px-3 py-6 text-center text-sm text-stone-400">Nada con esos filtros.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-stone-400">Dale clic a cualquier renglón para abrir el proyecto y sacar su estado de cuenta.</p>
      </div>
    );
  }


  // ── Resumen ────────────────────────────────────────────────────────────
  // Cada proyecto cuenta en SU moneda. El combinado convierte los pesos a
  // dólares al TC del día; nunca se suman montos de distinta divisa en crudo.
  /* [17-dic-2026] Fran: «cuando se activa la casilla de contratos separados, toda la vista de ese
     proyecto, incluso el resumen de arriba, debe decir tanto en pesos y tanto en dolares; para
     poder sacar de un cliente cuanto se ha facturado, cobrado y lo que nos debe».
     Un proyecto con contrato separado aporta su parte USD a USD y su parte MXN a MXN, cada una en
     su moneda real (no el combinado). Cuenta como UN proyecto, del lado USD, y se dice cuantos son
     mixtos. `fact` = lo facturado en Zoho, en la moneda de sus facturas. */
  const sumar = (lista) => {
    const a = { USD: { contr: 0, cobr: 0, pend: 0, fact: 0, n: 0 }, MXN: { contr: 0, cobr: 0, pend: 0, fact: 0, n: 0 }, mixtos: 0 };
    for (const s of lista) {
      const f = facOf(s);
      if (f) a[f.cur === "USD" ? "USD" : "MXN"].fact += +f.total || 0;
      const sp = sepDe(s);
      if (sp) {
        a.USD.contr += sp.cUSD; a.USD.pend += sp.saldoUSD; a.USD.cobr += Math.max(0, sp.cUSD - sp.saldoUSD);
        a.MXN.contr += sp.cMXN; a.MXN.pend += sp.saldoMXN; a.MXN.cobr += Math.max(0, sp.cMXN - sp.saldoMXN);
        a.USD.n++; a.mixtos++;
        continue;
      }
      const cur = curOf(s) === "USD" ? "USD" : "MXN";
      const t = totDoc(s), b = balNeto(s);
      a[cur].contr += t; a[cur].pend += b; a[cur].cobr += (t - b); a[cur].n++;
    }
    return a;
  };
  // Cuantas OV del corte traen el contratado de `contratado-anio` y cuantas
  // siguen con el calculo viejo. Un total mezclado que no dice que lo es
  // invita a cuadrarlo contra otro tablero y a no poder.
  const estimadas = rows.filter((s) => contratadoDe(s) === "est").length;
  // Total combinado en dólares. Sin TC no se inventa un número: se devuelve null.
  const combUSD = (a, campo) => (tc > 0 ? a.USD[campo] + a.MXN[campo] / tc : null);

  const rowsPV = rows.filter(esPostventa);
  const rowsObra = rows.filter((s) => !esPostventa(s));
  const T = sumar(rows), Tpv = sumar(rowsPV), Tob = sumar(rowsObra);
  // Utilidad prom. y compras/materiales: de los proyectos que ya se abrieron (tienen análisis guardado)
  const anal = rows.map((s) => proyData[s.salesorder_id]?.analisis).filter(Boolean);
  const gastoMatMXN = anal.reduce((a, x) => a + (+x.gastoMXN || 0), 0);
  // UTILIDAD PROM. - reglas de Fran, 11-oct-2026.
  //
  // Marcaba 340,137.2%. No era un error de formula: `margen = utilidad /
  // ingreso` revienta cuando el ingreso es ~0 y el costo no, y una sola orden
  // de prueba -TEST-00918, ingreso 0 y gasto 1,530, margen 15,303,800%- se
  // llevaba 340,084 de esos 340,137. Un promedio que un solo renglon puede
  // mover seis ordenes de magnitud no es un promedio.
  //
  // Tres filtros, y cada uno quita una clase distinta de basura:
  //   1. Solo folios SO-. Las TEST- no son ventas. Mismo criterio mecanico que
  //      uso Quote Creator en su sync, en vez de una lista de folios.
  //   2. Solo CERRADOS. Un proyecto a medias tiene el ingreso completo contra
  //      el costo de lo que lleva gastado: su margen se ve bien porque todavia
  //      no gasta, no porque sea bueno.
  //   3. Ingreso > 0. Es la guardia del denominador; sin ella vuelve el 15 M%.
  //
  // Lo que sigue sin estar: LA MANO DE OBRA. Se captura a mano (dias x costo
  // por dia) y esta en 0 de 45 proyectos, asi que este numero es un margen
  // ANTES de cuadrilla y la tarjeta lo dice. Se cierra con la conexion a
  // ISO HR, no aqui.
  const esVenta = (s) => String(s.salesorder_number || "").toUpperCase().startsWith("SO-");
  const cerrada = (s) => String(s.order_status || "").toLowerCase() === "closed";
  const analMargen = rows
    .filter((s) => esVenta(s) && cerrada(s))
    .map((s) => proyData[s.salesorder_id]?.analisis)
    .filter((x) => x && (+x.ingresoMXN || 0) >= 1);
  // Ponderado por ingreso, no media simple: con media simple un proyecto de
  // 5,000 pesos pesa igual que uno de 3 millones.
  const ingTot = analMargen.reduce((a, x) => a + (+x.ingresoMXN || 0), 0);
  const margenProm = ingTot > 0
    ? (analMargen.reduce((a, x) => a + (+x.utilMXN || 0), 0) / ingTot) * 100
    : null;

  return (
    <div className="space-y-4">
      <div className="panel-iso rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="text-[10px] uppercase tracking-widest text-emerald-100">Resumen de proyectos{filtrando ? " (filtrados)" : ""} · {rows.length}</p>
          {/* Un tablero que pinta $0 cuando quiere decir "no encontre nada" se lee
              como falla de datos. Pasa seguido al buscar una obra de otro ano. */}
          {!rows.length && (
            <p className="text-[11px] text-amber-200 font-medium">
              Ningún proyecto con estos filtros — los ceros de abajo no son el dato, son el filtro.
            </p>
          )}
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-emerald-100">Año:</span>
            <select value={anio} onChange={(e) => setAnio(e.target.value)} className="px-2 py-1 rounded bg-white/15 border border-white/25 text-white text-xs focus:outline-none">
              <option value="todos" className="text-stone-800">Todos</option>
              {anios.map((y) => <option key={y} value={y} className="text-stone-800">{y}</option>)}
            </select>
          </div>
        </div>
        {/* Una tarjeta por número. Arriba el combinado en dólares (es la única
            cifra comparable entre proyectos); abajo cada moneda con su monto
            real, sin convertir. */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {[
            ["Contratado (con IVA)", "contr"],
            ["Facturado en Zoho", "fact"],
            ["Cobrado", "cobr"],
            ["Por cobrar", "pend"],
          ].map(([rotulo, campo]) => (
            <div key={campo} className="bg-white/10 rounded-lg px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-widest text-emerald-100">{rotulo}</p>
              <p className="text-xl font-bold font-mono leading-tight">
                {combUSD(T, campo) == null ? "—" : `$${mx0(combUSD(T, campo))}`}
                <span className="text-xs font-normal text-emerald-100"> USD</span>
              </p>
              <div className="mt-1 space-y-0.5 text-[11px] font-mono text-emerald-100/90">
                <p>${mx0(T.USD[campo])} <span className="text-emerald-200/70">USD</span> · {T.USD.n} proy.</p>
                <p>${mx0(T.MXN[campo])} <span className="text-emerald-200/70">MXN</span> · {T.MXN.n} proy.</p>
                {T.mixtos > 0 && campo === "contr" ? <p className="text-indigo-200 font-sans">{T.mixtos} con contrato USD + MXN: cada parte va en su moneda</p> : null}
                {campo === "contr" && estimadas > 0 ? (
                  <p className="text-amber-200 font-sans not-italic" title="El contratado de esas OV no viene de contratado-anio; se estima con el total del encabezado y puede quedar corto.">
                    {estimadas} estimada{estimadas === 1 ? "" : "s"}: ese año no está barrido
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </div>

        {/* Obra vs postventa: postventa se factura igual que una obra, así que
            sin separarlo no hay forma de saber cuánto vendió ese equipo. */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
          <div className="bg-white/10 rounded-lg px-3 py-2">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Obra · contratado</p>
            <p className="text-sm font-bold font-mono">{combUSD(Tob, "contr") == null ? "—" : `$${mx0(combUSD(Tob, "contr"))}`}<span className="text-[10px] font-normal text-emerald-100"> USD</span></p>
            <p className="text-[10px] font-mono text-emerald-100/80">{rowsObra.length} proyecto{rowsObra.length === 1 ? "" : "s"}</p>
          </div>
          <div className="bg-white/10 rounded-lg px-3 py-2">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Postventa · contratado</p>
            <p className="text-sm font-bold font-mono">{combUSD(Tpv, "contr") == null ? "—" : `$${mx0(combUSD(Tpv, "contr"))}`}<span className="text-[10px] font-normal text-emerald-100"> USD</span></p>
            <p className="text-[10px] font-mono text-emerald-100/80">{rowsPV.length} proyecto{rowsPV.length === 1 ? "" : "s"} · por cobrar {combUSD(Tpv, "pend") == null ? "—" : `$${mx0(combUSD(Tpv, "pend"))}`}</p>
          </div>
          {/* Utilidad y compras de material SON costo. Cobranza ve lo que se
              contrato y lo que falta por cobrar, no el margen. */}
          {rol !== "cobranza" && (
            <div className="bg-white/10 rounded-lg px-3 py-2">
              <p className="text-[10px] uppercase tracking-widest text-emerald-100">Utilidad prom. <span className="normal-case tracking-normal text-emerald-200/80">· antes de mano de obra</span></p>
              <p className="text-sm font-bold font-mono">{margenProm == null ? "—" : margenProm.toFixed(1) + "%"}</p>
              <p className="text-[10px] font-mono text-emerald-100/80">
                {analMargen.length ? `${analMargen.length} proy. cerrado${analMargen.length === 1 ? "" : "s"}` : "sin proyectos cerrados con análisis"} · ponderado por ingreso
              </p>
              <p className="text-[10px] font-mono text-emerald-100/80">Compras/mat.: ${mx0(gastoMatMXN)} · {anal.length} proy. abierto{anal.length === 1 ? "" : "s"}</p>
            </div>
          )}
        </div>

        <p className="text-[10px] text-emerald-100/80 mt-2">
          {anio === "todos" ? "Todos los años" : `Año ${anio}`} · sin órdenes canceladas · montos con IVA · el combinado convierte MXN a USD al TC {tc || "—"}{fechaRefresh ? ` · datos al ${fechaRefresh}` : ""}.
          {" "}Compras/materiales solo de los proyectos ya abiertos (se llenan al entrar a cada uno), no del total.
          {" "}La utilidad prom. sale solo de los proyectos CERRADOS con análisis e ingreso, ponderada por ingreso, y
          {" "}<b>no incluye mano de obra</b>: hoy se captura a mano y está en cero en todos. Pendiente la conexión con ISO HR.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-sm font-semibold">Proyectos</h2><p className="text-xs text-stone-500">Órdenes de venta de Zoho (se refrescan solas 1 vez al día){fechaRefresh ? ` · última: ${fechaRefresh}` : ""}.</p></div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setModo("cobranza")} className="px-3 py-1.5 border border-emerald-700 text-emerald-800 text-xs font-medium rounded hover:bg-emerald-50">
            Cobranza{nDeben > 0 ? ` (${nDeben})` : ""}
          </button>
          <button onClick={proponerCobros} disabled={proponiendo}
            title="Recorre todas las obras con saldo: finiquito contra el fin de obra de IS-PMT, y 30% de embarque para las que llevan menos del 60% cobrado. No toca las que ya tienen captura."
            className={`px-3 py-1.5 text-xs font-medium rounded border ${proponiendo ? "border-stone-200 text-stone-400 cursor-wait" : "border-violet-600 text-violet-700 hover:bg-violet-50"}`}>
            {proponiendo ? "Proponiendo…" : "⟡ Proponer cobros"}
          </button>
          <button onClick={refrescar} disabled={cargando} className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800 disabled:opacity-40">{cargando ? "Actualizando…" : "↻ Actualizar de Zoho"}</button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-stone-400 mr-1">Filtrar:</span>
        {[["abierto", "Abiertos"], ["cerrado", "Cerrados"], ["porcobrar", "Por cobrar"], ["pagado", "Pagados"]].map(([k, t]) => {
          const on = filtros.includes(k);
          return (
            <button key={k} onClick={() => toggleFiltro(k)}
              className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${on ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-stone-600 border-stone-300 hover:border-emerald-400"}`}>
              {t}
            </button>
          );
        })}
        {/* Calendarizado no sale de Zoho sino del feed de IS-PMT, por eso va
            aparte y en morado: es el mismo código de color del contorno. */}
        <button onClick={() => setSoloCal((v) => !v)} disabled={!!feedErr}
          title={feedErr ? "Sin feed de IS-PMT no se sabe qué está calendarizado" : "Solo las obras calendarizadas en App Instalaciones, de hoy en adelante"}
          className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${soloCal ? "bg-violet-600 text-white border-violet-600" : "bg-white text-violet-700 border-violet-300 hover:border-violet-500"} ${feedErr ? "opacity-40 cursor-not-allowed" : ""}`}>
          Calendarizados{!feedErr && nCal > 0 ? ` (${nCal})` : ""}
        </button>
        {/* % pagado: va de selector y no de pildoras porque son cinco rangos
            excluyentes, no banderas que se combinen. */}
        <select value={pctSel} onChange={(e) => setPctSel(e.target.value)}
          title="Filtrar por cuánto ha pagado el cliente"
          className="px-2 py-1 text-xs rounded-full border bg-white text-stone-600 border-stone-300 hover:border-emerald-400">
          <option value="todos">Pago: cualquiera</option>
          <option value="sinpago">Sin pago (0%)</option>
          <option value="medio">Hasta 50%</option>
          <option value="avance">51–89%</option>
          <option value="casi">90–99%</option>
          <option value="liquidado">Liquidado (100%)</option>
          <option value="bajo70">Menos de 70% · falta embarque</option>
          <option value="sobre70">70% o más · falta finiquito</option>
        </select>
        {/* Embarque: pagó la mitad o menos y ya hay material en camino o fecha
            de obra. Es una señal para revisar el contrato, no un monto. */}
        <button onClick={() => setSoloShip((v) => !v)} disabled={!envio}
          title={!envio ? "Cargando material en camino…" : "Pagaron menos de 70% y ya tienen material en camino u obra calendarizada: revisar si toca cobrar el embarque"}
          className={`px-2.5 py-1 text-xs rounded-full border transition-colors ${soloShip ? "bg-amber-600 text-white border-amber-600" : "bg-white text-amber-700 border-amber-300 hover:border-amber-500"} ${!envio ? "opacity-40 cursor-not-allowed" : ""}`}>
          Cobrar embarque{envio && nShip > 0 ? ` (${nShip})` : ""}
        </button>
        <select value={orden} onChange={(e) => setOrden(e.target.value)}
          title="Cómo se ordena la lista"
          className="px-2 py-1 text-xs rounded-full border bg-white text-stone-600 border-stone-300 hover:border-emerald-400">
          {Object.entries(ORDENES).map(([k, v]) => <option key={k} value={k}>{v.txt}</option>)}
        </select>
        {/* Baja lo que se ve, no todo: si filtraste, el archivo trae lo filtrado. */}
        <button onClick={exportar} disabled={!visibles.length}
          title={`Bajar a Excel los ${visibles.length} proyectos de esta vista, en este orden`}
          className={`px-2.5 py-1 text-xs rounded-full border transition-colors bg-white text-emerald-700 border-emerald-300 hover:border-emerald-500 ${!visibles.length ? "opacity-40 cursor-not-allowed" : ""}`}>
          ⬇ Exportar ({visibles.length})
        </button>
        {(filtros.length > 0 || soloCal || soloShip || pctSel !== "todos" || orden !== "cal") && <button onClick={() => { setFiltros([]); setSoloCal(false); setSoloShip(false); setPctSel("todos"); setOrden("cal"); }} className="px-2 py-1 text-[11px] text-stone-400 hover:text-stone-700 underline">limpiar</button>}
      </div>
      {pagosErr && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
          <p className="text-xs font-semibold text-amber-900">Los proyectos y facturas están al día, pero los pagos no se pudieron leer.</p>
          <p className="text-[11px] text-amber-800 mt-0.5">
            El cobrado y el por cobrar siguen saliendo del saldo de las facturas, que es correcto. Lo que falta es el detalle de cada pago
            —fecha, vía, a qué cuenta entró— y la pantalla de Ingresos en Tesorería.
          </p>
          <p className="text-[10px] font-mono text-amber-700 mt-1 break-all">{pagosErr}</p>
          <p className="text-[10px] text-amber-700 mt-1">
            Si dice <b>not authorized</b>, al token de Zoho le falta el permiso <code className="font-mono">ZohoBooks.customerpayments.READ</code>.
          </p>
        </div>
      )}

      {pagosSinOV.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
          <p className="text-xs font-semibold text-amber-900">
            {pagosSinOV.length} pago{pagosSinOV.length === 1 ? "" : "s"} de Zoho sin obra identificable · ${mx0(pagosSinOV.reduce((a, p) => a + p.monto, 0))}
          </p>
          <p className="text-[11px] text-amber-800 mt-0.5">
            Son pagos aplicados a facturas que no apuntan a una sola orden de venta, o que reparten el monto entre varias obras.
            No se reparten a ojo: un cobrado prorrateado se ve exacto y no lo es.
          </p>
          <details className="mt-1">
            <summary className="text-[11px] text-amber-700 cursor-pointer">ver cuáles</summary>
            <div className="mt-1 max-h-40 overflow-y-auto">
              {pagosSinOV.slice(0, 60).map((p, i) => (
                <p key={i} className="text-[10px] font-mono text-amber-800">
                  {p.fecha} · {p.num} · {p.cliente} · ${mx0(p.monto)} {p.cur} · {p.facturas || "sin factura"}
                </p>
              ))}
            </div>
          </details>
        </div>
      )}

      {/* Un feed caído se veía exactamente igual que "nada calendarizado":
          sin morados y sin orden. Ahora lo dice. */}
      {feedErr && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
          <p className="text-xs font-semibold text-amber-900">Sin calendario de obra: no se pudo leer IS-PMT.</p>
          <p className="text-[11px] text-amber-800 mt-0.5">Ningún proyecto va a salir en morado, y no es que no haya calendarizados — es que no sabemos cuáles son.</p>
          <p className="text-[10px] font-mono text-amber-700 mt-1 break-all">{feedErr}</p>
        </div>
      )}
      <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por proyecto, OV o cliente…" className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded" />
      {escondidas.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg px-3 py-2.5">
          <p className="text-[11px] text-amber-900 font-medium">
            No hay nada con los filtros de arriba, pero {escondidas.length === 1 ? "esta orden coincide" : `estas ${escondidas.length} órdenes coinciden`} fuera de ellos:
          </p>
          <div className="mt-1.5 space-y-1">
            {escondidas.map((s) => (
              <button key={s.salesorder_id} onClick={() => setModo("so:" + s.salesorder_id)}
                      className="w-full text-left flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2 py-1 rounded hover:bg-amber-100">
                <span className="font-mono text-xs font-semibold text-amber-900">{s.salesorder_number}</span>
                <span className="text-xs text-amber-900">{s.reference_number || s.customer_name || "—"}</span>
                <span className="text-[10px] font-mono text-amber-700">
                  {(s.date || "").slice(0, 4)} · {s.order_status === "closed" ? "cerrada" : "abierta"}
                </span>
                <span className="text-[10px] text-amber-800 underline ml-auto">abrir →</span>
              </button>
            ))}
          </div>
          <button onClick={() => { setAnio("todos"); setFiltros([]); }}
                  className="mt-1.5 text-[11px] text-amber-800 underline">
            o quitar año y filtros para verlas en la lista
          </button>
        </div>
      )}
      {sos === null ? (
        <div className="bg-white border border-stone-200 rounded-lg p-10 text-center text-sm text-stone-500">{cargando ? "Leyendo proyectos de Zoho…" : "Dale ↻ Actualizar de Zoho para traer los proyectos."}</div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-stone-400">
              {visibles.length === rows.length
                ? `${rows.length} proyecto${rows.length === 1 ? "" : "s"}`
                : `${visibles.length} de ${rows.length} proyecto${rows.length === 1 ? "" : "s"}`}
            </p>
            <p className="text-[11px] text-stone-500 flex items-center gap-1.5">
              <span className="inline-block w-4 h-3 rounded-sm border border-violet-500 ring-1 ring-violet-300" />
              morado = <b className="font-semibold text-violet-700">calendarizado</b> en App Instalaciones
            </p>
          </div>
          {visibles.map((s) => {
            const pagadoManual = manualOf(s);
            const conFactura = !!facOf(s);
            const cal = calDe(s);   // calendarizado en IS-PMT
            const pct = pctPagado(s);
            const listo = listoDe(s);
            const ship = tocaShip(s);
            const porQue = ship ? senales(s) : [];
            return (
              <button key={s.salesorder_id} onClick={() => setModo("so:" + s.salesorder_id)}
                style={listo ? { borderColor: "#84cc16", boxShadow: "0 0 0 2px #ccff0066" } : undefined}
                className={`relative w-full bg-white rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left border-2 ${
                  listo ? "hover:brightness-95"
                  : cal ? "border-violet-500 ring-1 ring-violet-300 hover:border-violet-700"
                  : "border-stone-200 hover:border-stone-400"}`}>
                {cal && (
                  <span className="absolute -top-2 right-3 px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-bold tracking-widest leading-none">
                    CALENDARIZADO
                  </span>
                )}
                {listo && (
                  <span title={`Ingeniería la entregó a instalación${listo.listo_at ? " el " + String(listo.listo_at).slice(0, 10) : ""}`}
                    className="absolute -top-2 left-3 px-1.5 py-0.5 rounded bg-white text-[9px] font-extrabold tracking-widest leading-none border-2"
                    style={{ color: "#4d7c0f", borderColor: "#84cc16" }}>
                    LISTO PARA INSTALAR
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-semibold">{s.salesorder_number}</span>
                    <PagoBadge status={s.paid_status} />
                    {cal && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-800 font-medium">obra {cal.fecha_instalacion}</span>}
                    {/* El motivo viaja en el title: una marca sin su razón
                        obliga a abrir el proyecto para saber por qué está ahí. */}
                    {ship && (
                      <span title={"Revisar si toca cobrar el embarque — " + porQue.join(" · ")}
                        className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-medium border border-amber-300">
                        ⚑ embarque
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-stone-700 truncate max-w-[380px]">{s.reference_number || s.customer_name}</p>
                  <p className="text-[11px] text-stone-400">{s.customer_name} · {s.date}</p>
                </div>
                <div className="text-right font-mono text-xs">
                  <p className="text-stone-500">Total <span className="text-stone-800 font-semibold">${mx0(totDoc(s))}</span> <span className="text-[9px] text-stone-400">{curOf(s)}</span>
                    {sepDe(s) ? <span className="ml-1 text-[9px] px-1 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold font-sans">USD+MXN</span> : null}</p>
                  {sepDe(s) ? (
                    <p className="text-[10px] text-indigo-700">debe ${mx0(sepDe(s).saldoUSD)} USD · ${mx0(sepDe(s).saldoMXN)} MXN</p>
                  ) : null}
                  <p className="text-stone-500">
                    Pagado <span className={`font-semibold ${pct === null ? "text-stone-400" : pct >= 100 ? "text-teal-700" : pct <= 50 ? "text-amber-700" : "text-stone-800"}`}>{pct === null ? "—" : pct + "%"}</span>
                  </p>
                  {/* En rojo solo cuando debe: un cero en rojo entrena a no
                      ver el rojo.  [11-nov-2026] */}
                  <p className={balNeto(s) > 0.5 ? "text-red-700" : "text-stone-400"}>
                    Por cobrar <span className={`font-semibold ${balNeto(s) > 0.5 ? "text-red-700" : "text-emerald-700"}`}>${mx0(balNeto(s))}</span>
                    {conFactura ? <span className="text-[9px] text-emerald-600"> · factura</span> : null}{pagadoManual ? ` · +$${mx0(pagadoManual)} manual` : ""}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}


// ───────────────────────────────────────────────────────────────────────────
// Renglón de material editable (SKU + cantidad requerida).
//
// Escribe en `project_materials` de IS-PMT, NO en la orden de compra. El BOM
// nace en Quote Creator → project_materials → orden de venta de Zoho; la OC es
// un documento de compras que no alimenta materiales. Si Jesús corrigiera la
// OC, el error seguiría vivo en la obra y en la OV del cliente.
//
// Viaja por la Edge Function `mrp-write`: el token de escritura no puede vivir
// en el navegador y el `actor` de la bitácora se saca del JWT de la sesión.
//
// Sin `id` no se puede editar: ese material no existe como partida en IS-PMT
// (es provisional, leído de la orden de venta).
function FilaMaterial({ m, projectId, onGuardado }) {
  const [abierto, setAbierto] = useState(false);
  const [sku, setSku] = useState(m.sku || "");
  const [cant, setCant] = useState(String(m.requerido ?? ""));
  const [nota, setNota] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [errCodigo, setErrCodigo] = useState(null);

  const editable = !!(m.id && projectId);
  const baja = m.skuActivo === false;
  // Corregido después del último envío a la orden de venta: el cliente todavía
  // ve el valor viejo. Mandar a la OV es manual en IS-PMT y no tiene calendario,
  // así que esto puede quedarse semanas sin que nadie se entere.
  const pendienteOV = !!(m.lockedAt && (!m.soEnviadoAt || m.lockedAt > m.soEnviadoAt));
  const nSku = (sku || "").trim().toUpperCase();
  const nCant = Number(cant);
  const cambioSku = nSku !== (m.sku || "").trim().toUpperCase();
  const cambioCant = Number.isFinite(nCant) && nCant !== Number(m.requerido);
  const hayCambio = cambioSku || cambioCant;

  const abrir = () => {
    if (!editable) return;
    setSku(m.sku || ""); setCant(String(m.requerido ?? "")); setNota(""); setErr(""); setErrCodigo(null);
    setAbierto((v) => !v);
  };

  const guardar = async () => {
    if (!hayCambio || busy) return;
    if (cambioCant && (!Number.isFinite(nCant) || nCant < 0)) { setErr("La cantidad no es un número válido."); return; }
    setBusy(true); setErr(""); setErrCodigo(null);
    try {
      const cambio = { projectId, materialId: m.id };
      if (cambioSku) cambio.sku = nSku;
      if (cambioCant) cambio.cant_disenada = nCant;
      if (nota.trim()) cambio.nota = nota.trim();
      const r = await window.mrpEditar(cambio);
      // Se pinta lo que IS-PMT confirma que quedó guardado, no lo que se tecleó:
      // ellos normalizan el SKU y pueden rechazar una parte del cambio.
      const g = r?.material || {};
      onGuardado(m.id, {
        sku: g.sku !== undefined ? g.sku : (cambioSku ? nSku : m.sku),
        requerido: g.cant_disenada !== undefined ? Number(g.cant_disenada) : (cambioCant ? nCant : m.requerido),
        skuActivo: g.sku_activo !== undefined ? g.sku_activo : m.skuActivo,
        skuLocked: g.sku_locked !== undefined ? g.sku_locked : (cambioSku ? true : m.skuLocked),
        cantLocked: g.cant_locked !== undefined ? g.cant_locked : (cambioCant ? true : m.cantLocked),
        lockedAt: g.locked_at || new Date().toISOString(),
      });
      setAbierto(false);
    } catch (e) {
      setErr(String(e?.message || e));
      setErrCodigo(e?.codigo || null);
    } finally { setBusy(false); }
  };

  return (
    <>
      <tr className={`border-b border-stone-50 ${editable ? "cursor-pointer hover:bg-stone-50" : ""}`} onClick={abrir}>
        <td className="py-1 font-mono font-semibold w-[118px] align-top">
          <span className={baja ? "line-through text-red-700" : ""}>{m.sku || "—"}</span>
          {(m.skuLocked || m.cantLocked) && <span title="Editado a mano: una re-sincronización del BOM no lo pisa" className="ml-1 text-stone-400">🔒</span>}
        </td>
        <td className="py-1 text-stone-600 align-top">
          {m.descripcion}
          {baja && <span className="ml-1 text-[9px] px-1 py-0.5 rounded bg-red-100 text-red-700 font-semibold align-middle">BAJA EN ZOHO</span>}
          {pendienteOV && <span title="Corregido después del último envío a la orden de venta. Mandar a la OV es manual en IS-PMT." className="ml-1 text-[9px] px-1 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold align-middle">PENDIENTE DE MANDAR A LA OV</span>}
          {m.provisional && <span className="ml-1 text-[9px] px-1 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold align-middle">DE LA OV</span>}
        </td>
        <td className="py-1 text-right font-mono w-[70px] align-top">{nfMrp.format(m.requerido)}</td>
        <td className="py-1 text-right font-mono text-stone-400 w-[92px] align-top">{m.entregado > 0 ? `${nfMrp.format(m.entregado)} entreg.` : ""}</td>
        <td className="py-1 text-right w-[22px] align-top text-stone-300">{editable ? (abierto ? "▾" : "✎") : ""}</td>
      </tr>
      {abierto && (
        <tr className="bg-stone-50 border-b border-stone-100">
          <td colSpan={5} className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="block text-[9px] uppercase tracking-widest text-stone-400">SKU</span>
                <input value={sku} onChange={(e) => setSku(e.target.value)}
                  className="border border-stone-300 rounded px-2 py-1 text-xs font-mono w-[140px] uppercase" />
              </label>
              <label className="block">
                <span className="block text-[9px] uppercase tracking-widest text-stone-400">Requerido</span>
                <input value={cant} onChange={(e) => setCant(e.target.value)} inputMode="decimal"
                  className="border border-stone-300 rounded px-2 py-1 text-xs font-mono w-[90px] text-right" />
              </label>
              <label className="block flex-1 min-w-[160px]">
                <span className="block text-[9px] uppercase tracking-widest text-stone-400">Motivo (opcional, va a la bitácora)</span>
                <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="p. ej. SKU viejo dado de baja"
                  className="border border-stone-300 rounded px-2 py-1 text-xs w-full" />
              </label>
              <button onClick={guardar} disabled={!hayCambio || busy}
                className="px-3 py-1.5 rounded text-xs font-medium bg-stone-900 text-white disabled:bg-stone-300">
                {busy ? "Guardando…" : "Guardar"}
              </button>
              <button onClick={() => setAbierto(false)} className="px-2 py-1.5 rounded text-xs text-stone-500">Cancelar</button>
            </div>
            <p className="mt-1.5 text-[10px] text-stone-500">
              Se guarda en la lista de materiales del proyecto en IS-PMT, y de ahí se propaga a la orden de venta. Queda firmado con tu correo.
            </p>
            {err && (
              <div className="mt-1">
                <p className="text-[11px] text-red-700 font-medium">{err}</p>
                {/* El texto de IS-PMT ya está redactado para Jesús; el `codigo`
                    es lo estable y es lo que decide qué ofrecerle hacer. */}
                {errCodigo === "sku_de_baja" && <p className="text-[10px] text-stone-600 mt-0.5">Ese código existe pero está dado de baja en Zoho. Busca el vigente — suele ser el mismo con INOX (p. ej. APL00038 → APLI0038).</p>}
                {errCodigo === "sku_no_existe" && <p className="text-[10px] text-stone-600 mt-0.5">Ese código no existe en Zoho. Revisa que no falte o sobre un dígito.</p>}
                {errCodigo === "obra_terminada" && <p className="text-[10px] text-stone-600 mt-0.5">La obra ya está cerrada en IS-PMT. Si de verdad hay que corregirla, se reabre allá primero.</p>}
                {errCodigo === "partida_quitada" && <p className="text-[10px] text-stone-600 mt-0.5">Esa partida ya no está en la lista del proyecto. Recarga para ver la versión vigente.</p>}
                {errCodigo === "nada_que_cambiar" && <p className="text-[10px] text-stone-600 mt-0.5">No cambió ningún valor. La nota sola no se registra: viaja junto con el cambio.</p>}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function ProyectoDetalle({ soId, proyData, saveProyData, setAviso, onBack, catalogo, feedProy, feedErr, feedHitos, rol, puedeAjustar, pagosOV, tcFix }) {
  // Cobranza ve las secciones 1 a 3 — contratado, pagos y el reporte de estado
  // de cuenta. La 4 (materiales por hito) y la 5 (control presupuestal) traen
  // costo, utilidad y margen: no se pintan.
  const verCostos = rol !== "cobranza";
  // materialId -> valores ya guardados en IS-PMT en esta sesión
  const [matEdit, setMatEdit] = useState({});
  const [so, setSo] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [lang, setLang] = useState("en");
  const [nuevoPago, setNuevoPago] = useState({ fecha: hoy(), monto: "", forma: "Transferencia", ref: "", moneda: "USD" });
  const [nuevoCosto, setNuevoCosto] = useState({ fecha: hoy(), tipo: "Flete", concepto: "", monto: "" });
  const [verEntrega, setVerEntrega] = useState(false);
  // Ajuste por cierre de proyecto. `recarga` vuelve a leer la OV de Zoho
  // despues de escribir: la pantalla tiene que mostrar lo que quedo en Zoho,
  // no lo que creemos que escribimos.
  const [ajuste, setAjuste] = useState({ importe: "", motivo: "", tambienFactura: true });
  const [ajPrevio, setAjPrevio] = useState(null);
  const [ajBusy, setAjBusy] = useState("");
  // Reestructurar: material a $0 y el precio al concepto.  [10-nov-2026]
  const [estr, setEstr] = useState({ importe: "", nombre: "SUMINISTRO E INSTALACION", motivo: "" });
  // Capturado en dolares: la orden esta en pesos pero el cliente pago en USD.
  const [estrUsd, setEstrUsd] = useState({ usd: "", tc: "", conIva: true });
  const [estrPrevio, setEstrPrevio] = useState(null);
  const [estrBusy, setEstrBusy] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [docCargando, setDocCargando] = useState("");
  // Arriba de los dos `return` de carga a propósito: un hook declarado después
  // de un return condicional se monta unas veces sí y otras no, y React tira la
  // pantalla con «Rendered more hooks than during the previous render».
  const [sugiriendo, setSugiriendo] = useState(false);
  // Abre (o descarga) un archivo de Zoho (contrato/adjunto o PDF de factura/OV) vía la Edge Function.
  const abrirDoc = async (payload, nombre, descargar) => {
    if (typeof window.zohoBooks !== "function") { setAviso({ t: "err", m: "La conexión a Zoho no está disponible en esta versión." }); return; }
    setDocCargando(nombre + (descargar ? "·d" : "·v"));
    try {
      const d = await window.zohoBooks(payload);
      if (!d || !d.base64) throw new Error("el archivo llegó vacío");
      const bytes = Uint8Array.from(atob(d.base64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: d.contentType || "application/pdf" });
      const url = URL.createObjectURL(blob);
      if (descargar) { const a = document.createElement("a"); a.href = url; a.download = nombre || "documento"; document.body.appendChild(a); a.click(); a.remove(); }
      else { window.open(url, "_blank"); }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { setAviso({ t: "err", m: "No se pudo abrir el archivo: " + (e.message || e) }); }
    setDocCargando("");
  };

  useEffect(() => {
    (async () => {
      try {
        const d = await window.zohoBooks({ action: "get_sales_order", params: { salesorder_id: soId } });
        setSo(d.salesorder || null);
      } catch (e) { setAviso({ t: "err", m: "No se pudo leer el proyecto: " + (e.message || e) }); }
      setCargando(false);
    })();
  }, [soId, recarga]);

  // Guarda un mini-análisis (gasto en materiales + utilidad + margen, en MXN) cuando el proyecto carga,
  // para que el resumen de arriba pueda sumar/promediar sin volver a leer cada proyecto.
  useEffect(() => {
    if (!so) return;
    // Sin acceso al catalogo de costos este calculo da basura (el costo cae al
    // precio de venta y el margen sale ~0) y ademas se guardaria. No se corre.
    if (!verCostos) return;
    const d = proyData[soId] || {};
    const esI = (l) => (l.line_item_type === "service" || l.product_type === "service") || (l.sku || "").toUpperCase().startsWith("INST") || /suministro\s*e?\s*instalaci/i.test((l.name || "") + " " + (l.description || ""));
    const tc = +so.exchange_rate || 1; // MXN por unidad de la moneda de la OV
    const cuMXN = (l) => { const cv = (catalogo && catalogo[l.sku]) ? +catalogo[l.sku].costoVigente : NaN; return isFinite(cv) && cv > 0 ? cv : (+l.rate || 0) * tc; };
    const goods = (so.line_items || []).filter((l) => !esI(l));
    const ordenMXN = goods.reduce((a, l) => a + (+l.quantity || 0) * cuMXN(l), 0);
    const gastoMXN = goods.reduce((a, l) => a + (+l.quantity_delivered || 0) * cuMXN(l), 0); // materiales/equipo entregado
    const manualMXN = (d.costos || []).reduce((a, b) => a + (+b.monto || 0), 0) * tc;
    const obraMXN = ((+((d.obra || {}).dias) || 0) * (+((d.obra || {}).costoDia) || 0)) * tc;
    const ingresoMXN = +so.bcy_sub_total || (+so.sub_total || 0) * tc;
    const utilMXN = ingresoMXN - ordenMXN - manualMXN - obraMXN;
    const marg = ingresoMXN ? Math.round((utilMXN / ingresoMXN) * 1000) / 10 : 0;
    const a = { margen: marg, gastoMXN: Math.round(gastoMXN), ordenMXN: Math.round(ordenMXN), utilMXN: Math.round(utilMXN), ingresoMXN: Math.round(ingresoMXN), fecha: hoy() };
    const prev = d.analisis;
    if (!prev || prev.margen !== a.margen || prev.gastoMXN !== a.gastoMXN || prev.utilMXN !== a.utilMXN) {
      saveProyData({ ...proyData, [soId]: { ...d, analisis: a } });
    }
  }, [so]);

  const inp = "w-full px-2 py-1.5 text-sm bg-white border border-stone-300 rounded";
  if (cargando) return <div className="p-10 text-center text-sm text-stone-500">Leyendo proyecto de Zoho…</div>;
  if (!so) return <div className="space-y-3"><button onClick={onBack} className="text-xs text-stone-500">← Volver</button><p className="text-sm text-stone-500">No se pudo cargar el proyecto.</p></div>;

  const datos = proyData[soId] || {};
  const inst = encuentraInstalacion(so);
  // Datos de contacto del cliente, tal como vienen de Zoho
  const cp = (so.contact_person_details && so.contact_person_details[0]) || {};
  const cliente = {
    nombre: so.customer_name || "",
    empresa: so.company_name && so.company_name !== so.customer_name ? so.company_name : "",
    contacto: [cp.first_name, cp.last_name].filter(Boolean).join(" "),
    tel: cp.phone || cp.mobile || (so.billing_address && so.billing_address.phone) || "",
    email: cp.email || so.email || "",
  };
  const cur = so.currency_code || "MXN"; // moneda de la orden (USD / MXN)
  const cerrado = so.order_status === "closed";
  const manual = datos.contratado != null && datos.contratado !== "";
  // Base "sin IVA" por defecto:
  //  - Proyecto CERRADO: Innobyte ajusta la OV para que su total = lo contratado → usamos el total de la OV.
  //  - Proyecto ABIERTO: usamos el renglón "Suministro e instalación" (la OV aún no está ajustada).
  const baseAuto = cerrado ? (+so.sub_total || 0) : (inst ? (+inst.item_total || 0) : (+so.sub_total || 0));
  const contratadoBase = manual ? +datos.contratado : baseAuto;
  // Total con IVA: si el usuario capturó monto, +16%. Si es cerrado sin captura, el total EXACTO de la OV (Zoho).
  const conIva0 = manual ? contratadoBase * 1.16 : (cerrado ? (+so.total || baseAuto * 1.16) : contratadoBase * 1.16);
  // [17-dic-2026] Contratos separados: el contratado es USD + MXN al TC del dia. Ver contratoSeparado().
  const sep = contratoSeparado(datos, pagosOV, +tcFix || 0, conIva0, so);
  const csEf = sepEf(datos, so);   // [18-dic-2026] lo capturado aquí, o lo que trae la OV de Books
  const conIva = sep ? sep.totalEq : conIva0;
  // Cotejo contra el valor de contrato/cotización que capture el usuario
  const contratoRef = datos.contratoRef != null && datos.contratoRef !== "" ? +datos.contratoRef : null;
  /* [17-dic-2026] Con contratos separados el cotejo va contra la OV de Zoho (conIva0), no contra el
     combinado: el combinado convierte los pesos al TC de HOY y la OV los convirtio al TC del dia en
     que se armo. En CHILENO GV 4B salia «diferencia de 1,523.05» que era puro tipo de cambio
     (492,993.36 MXN / 18.50 = 26,648 USD en la OV; / 17.50 = 28,171 hoy). */
  const cotejoDiff = contratoRef != null ? (sep ? conIva0 : conIva) - contratoRef : null;
  const pagosZoho = (so.payments || []).map((p) => ({ fecha: p.date, monto: +p.amount || 0, forma: p.payment_mode, ref: p.reference_number || "", cuenta: p.account_name || "", origen: "Zoho" }));
  const pagosManual = (datos.pagos || []).map((p) => ({ ...p, monto: +p.monto || 0, origen: "Manual" }));
  const pagos = [...pagosZoho, ...pagosManual].sort((a, b) => ((a.fecha || "") < (b.fecha || "") ? -1 : 1));
  const totalPagado = pagos.reduce((a, b) => a + b.monto, 0);
  // Cobranza real: se rige por las FACTURAS (lo que el cliente debe), no por el total de la OV.
  // En Zoho a veces la factura difiere de la OV (p. ej. la OV se depuró después de facturar).
  const facturas = so.invoices || [];
  const facturado = facturas.reduce((a, i) => a + (+i.total || 0), 0);
  const saldoFact = facturas.reduce((a, i) => a + (+i.balance || 0), 0);
  const hayFactura = facturas.length > 0 && facturado > 0;
  // MEDIR CONTRA EL CONTRATO (16-oct-2026)
  // Mismo interruptor que en la lista (`balNeto`), porque la ficha trae su
  // PROPIA formula y por eso no se arreglo sola: aqui el saldo tambien salia
  // de la factura. SO-00403 tiene 228,675 contratados, una factura de
  // 172,524.24 ya pagada, y saldoFact = 0. Por eso decia que no debian nada.
  //
  // El cobrado NO se toma de `totalPagado`: eso depende de que la OV traiga
  // `payments`, y una factura pagada no siempre los cuelga de la orden. Se
  // deriva de las facturas -lo facturado menos lo que sigue debiendose- mas lo
  // capturado a mano, que es lo mismo que hace cobradoDe() en la lista.
  const vsContrato = !!datos.medirVsContrato;
  const cobradoVsContrato = sep ? sep.cobEq : hayFactura
    ? Math.max(0, facturado - saldoFact) + pagosManual.reduce((a, b) => a + b.monto, 0)
    : totalPagado;
  // El estado de cuenta tiene que ir con el contrato tambien: si se cobra sobre
  // 228,675, mostrar 172,524.24 como monto dejaria un documento que no cuadra
  // solo (facturado = pagado y aun asi hay saldo).
  const montoConIva = (sep || vsContrato || !hayFactura) ? conIva : facturado;
  const porPagar = sep ? sep.saldoEq : vsContrato
    ? Math.max(0, conIva - cobradoVsContrato)
    : (hayFactura ? saldoFact : (conIva - totalPagado));
  const difFacturaContrato = hayFactura ? facturado - conIva : 0;   // diferencia factura vs OV (informativa)
  // Mismo umbral de 0.50 y mismo techo de 99 que `pctPagado` en la lista: dos
  // formulas distintas para el mismo porcentaje acaban diciendo numeros
  // distintos en dos pantallas y nadie sabe a cual creerle.
  const debe = porPagar > 0.5;
  const pctFicha = conIva > 0 ? (debe ? Math.max(0, Math.min(99, Math.floor((cobradoVsContrato / conIva) * 100))) : 100) : null;

  // Ajuste por cierre de proyecto ────────────────────────────────────────
  // El importe va NETO. Zoho le suma el impuesto del renglon igual que a los
  // demas conceptos, y hereda el del INST de ESTA orden: hay ordenes con el
  // INST exento y material gravado, asi que suponer 16% aqui la descuadra.
  // Negativo baja lo contratado, positivo lo sube.
  const ajImporte = +String(ajuste.importe).replace(/,/g, "") || 0;
  const ajustesPrevios = (so.line_items || []).filter((l) => String(l.sku || "").toUpperCase() === "AJUSTE");
  const pedirAjuste = async (aplicar) => {
    if (!ajImporte) { setAviso({ t: "err", m: "El importe del ajuste no puede ser cero." }); return; }
    if (ajuste.motivo.trim().length < 5) { setAviso({ t: "err", m: "Escribe el motivo: queda pegado al renglon en Zoho para siempre." }); return; }
    if (typeof window.soAjuste !== "function") { setAviso({ t: "err", m: "Esta version de la app no trae el modulo de ajustes." }); return; }
    setAjBusy(aplicar ? "aplicar" : "calcular");
    try {
      const d = await window.soAjuste({ soId, importe: ajImporte, motivo: ajuste.motivo.trim(), tambienFactura: ajuste.tambienFactura, dryRun: !aplicar });
      if (!aplicar) setAjPrevio(d);
      else {
        const f = d.factura || {};
        setAjPrevio(null);
        setAjuste({ importe: "", motivo: "", tambienFactura: true });
        setAviso(d.ok
          ? { t: "ok", m: `Ajuste aplicado. OV ${d.orden?.numero}: $${mx0(d.orden?.totalAntes)} → $${mx0(d.orden?.totalQuedo)}` + (f.hecho ? ` · factura ${f.numero} actualizada` : f.por ? ` · la factura no se toco (${f.por})` : "") }
          : { t: "err", m: `El ajuste quedo a medias: ${(f.mal || []).join(" · ") || "revisa la orden en Zoho"}` });
        setRecarga((n) => n + 1);
      }
    } catch (e) { setAviso({ t: "err", m: `No se pudo ${aplicar ? "aplicar" : "calcular"} el ajuste: ` + (e.message || e) }); }
    setAjBusy("");
  };

  /*  REESTRUCTURAR LA ORDEN, DESDE LA APP.  [10-nov-2026]

      Fran: «no lo podemos hacer sin el JS, no quiero tener que hacerlo por la
      terminal del navegador». Tenía razón y el regaño era justo: una operación
      que se pide pegando JavaScript en una consola no existe para nadie más
      que para quien sabe pegarlo.

      Qué arregla. Las órdenes heredadas de Innobyte traen el precio repartido
      en el MATERIAL en vez de en el concepto de suministro e instalación. En
      SO-00186 son 94 renglones con importe que suman 162,684.80 y ningún
      concepto. Eso cuenta el material dos veces —como costo y como venta— y
      envenena el contratado, la utilidad, el flujo y el KPI del cotizador.

      Las CANTIDADES no se tocan, solo el precio: el material ya salió del
      almacén y Zoho ya lo descontó. Bajar cantidades rompería paquetes y
      envíos; bajar el precio no mueve una sola pieza. Y los renglones AJUSTE
      se van, porque existían para tapar justo esto.

      Se calcula antes de escribir, igual que el ajuste: nadie debería aprobar
      algo que todavía no se le enseñó. */
  const matConPrecio = (so.line_items || []).filter((l) => {
    const sku = String(l.sku || "").toUpperCase();
    if (sku === "AJUSTE" || sku === "INST") return false;
    if (/SUMINISTRO\s+E?\s*INSTALACI/i.test(String(l.name || ""))) return false;
    return (+l.rate || 0) > 0;
  });
  const estrImporte = +String(estr.importe).replace(/,/g, "") || 0;
  const pedirEstructura = async (aplicar) => {
    if (estrImporte <= 0) { setAviso({ t: "err", m: "El importe del concepto tiene que ser mayor que cero." }); return; }
    if (estr.motivo.trim().length < 5) { setAviso({ t: "err", m: "Escribe el motivo: queda pegado al renglon en Zoho para siempre." }); return; }
    if (typeof window.soEstructura !== "function") { setAviso({ t: "err", m: "Esta version de la app no trae el modulo de estructura. Recarga la pagina." }); return; }
    setEstrBusy(aplicar ? "aplicar" : "calcular");
    try {
      const d = await window.soEstructura({
        soId, importeInst: estrImporte,
        nombreInst: estr.nombre.trim() || "SUMINISTRO E INSTALACION",
        motivo: estr.motivo.trim(), dryRun: !aplicar,
      });
      if (!aplicar) setEstrPrevio(d);
      else {
        setEstrPrevio(null);
        setEstr({ importe: "", nombre: "SUMINISTRO E INSTALACION", motivo: "" });
        setAviso(d.ok
          ? { t: "ok", m: `Orden reestructurada. ${d.orden?.numero}: $${mx0(d.orden?.totalAntes)} → $${mx0(d.resultado?.totalDespues)} · ${d.resultado?.materialEnCero} renglon(es) de material en cero` }
          : { t: "err", m: `Quedo a medias: ${(d.resultado?.problemas || []).join(" · ") || "revisa la orden en Zoho"}` });
        setRecarga((n) => n + 1);
      }
    } catch (e) { setAviso({ t: "err", m: `No se pudo ${aplicar ? "aplicar" : "calcular"}: ` + (e.message || e) }); }
    setEstrBusy("");
  };

  const setDatos = (patch) => saveProyData({ ...proyData, [soId]: { ...datos, ...patch } });
  const agregarPago = () => {
    if (!(+nuevoPago.monto > 0)) return;
    setDatos({ pagos: [...(datos.pagos || []), { id: uid(), ...nuevoPago, monto: +nuevoPago.monto }] });
    setNuevoPago({ fecha: hoy(), monto: "", forma: "Transferencia", ref: "" });
  };
  const quitarPago = (id) => setDatos({ pagos: (datos.pagos || []).filter((p) => p.id !== id) });

  /* ── COBROS PROGRAMADOS ─────────────────────────────────────────────────
     [11-nov-2026] Fran: «confío más en los importes que están dados de alta en
     cada proyecto de la app… pedirle al equipo que ingrese cuándo van a pagar…
     lo que no tengamos ponerle FALTA INFORMACIÓN y que no sume».

     Por qué no sale de las facturas de Zoho: porque no se les cree. La base es
     el contratado de ESTA ficha, que es el número que el equipo mantiene.

     Por qué hay un estado «sugerido»: con 99 obras, pedir captura en blanco es
     garantizar que no se haga. Así que el renglón llega propuesto y alguien lo
     confirma con un clic. Un sugerido se ve distinto y NO SUMA: una fecha que
     yo inventé y nadie miró no puede mover el flujo de la empresa.

     El finiquito cuelga de la fecha de instalación de IS-PMT. El ship
     notification cuelga de la última llegada del equipo de esta obra, que se
     saca cruzando las órdenes de compra con lo apartado. Si falta cualquiera
     de las dos, el renglón nace sin fecha y se queda en FALTA INFORMACIÓN —
     visible, con su monto, y fuera de todos los totales. */
  const cobros = datos.cobros || [];
  const setCobros = (lista) => setDatos({ cobros: lista });

  // Solo lo CONFIRMADO suma. Es la regla entera, en una línea.
  const programado = cobros.filter((c) => c.estado === "confirmado" && c.fecha)
    .reduce((a, c) => a + (+c.monto || 0), 0);
  const sinProgramar = Math.max(0, conIva - cobradoVsContrato - programado);

  const tocaCobro = (id, campo, valor) =>
    setCobros(cobros.map((c) => (c.id === id ? { ...c, [campo]: valor } : c)));

  // Confirmar exige fecha: un cobro confirmado sin fecha entraría al flujo sin
  // saber en qué mes, que es justo lo que no queremos.
  const confirmarCobro = (id) => {
    const c = cobros.find((x) => x.id === id);
    if (!c?.fecha) { setAviso({ t: "err", m: "Ponle fecha antes de confirmarlo: sin fecha no puede entrar al flujo." }); return; }
    tocaCobro(id, "estado", "confirmado");
  };

  // La última llegada del equipo de esta obra. Se leen los dos blobs aquí y no
  // al abrir la ficha porque juntos pesan 365 KB: nadie debe pagar esa carga
  // por abrir un proyecto a ver otra cosa.
  const ultimaEtaDeLaObra = async () => {
    try {
      const [rOc, rComp] = await Promise.all([
        window.storage?.get("iso3-mrp-oc-cache-v2"),
        window.storage?.get("iso3-comprometido-ov"),
      ]);
      const oc = typeof rOc === "string" ? JSON.parse(rOc) : rOc;
      const comp = typeof rComp === "string" ? JSON.parse(rComp) : rComp;
      const ov = String(so.salesorder_number || "").trim().toUpperCase();
      if (!ov || !oc?.lotes || !comp?.porSku) return null;
      const mios = new Set(
        Object.entries(comp.porSku)
          .filter(([, v]) => (v?.ovs || []).some((o) => String(o.ov || "").trim().toUpperCase() === ov))
          .map(([sku]) => sku),
      );
      let ult = null;
      for (const sku of mios) {
        for (const l of (oc.lotes[sku] || [])) {
          const e = String(l?.eta || "").slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(e) && (!ult || e > ult)) ult = e;
        }
      }
      return ult;
    } catch { return null; }
  };

  const sugerirCobros = async () => {
    if (sugiriendo) return;
    setSugiriendo(true);
    try {
      const falta = Math.max(0, conIva - cobradoVsContrato);
      if (falta <= 0) { setAviso({ t: "ok", m: "Esta obra ya está cobrada al 100%: no hay nada que programar." }); return; }
      const eta = await ultimaEtaDeLaObra();
      const inst = feedProy?.fecha_instalacion || "";
      // 30% del CONTRATO para el ship notification, como lo describió Fran, y
      // nunca más de lo que falta. El resto es finiquito.
      const ship = Math.min(falta, Math.round(conIva * 0.3));
      const fin = Math.max(0, falta - ship);
      const nuevos = [];
      if (ship > 0) nuevos.push({ id: uid(), etiqueta: "Ship notification", monto: ship, fecha: eta || "", estado: "sugerido", porque: eta ? `última llegada de equipo de esta obra (${eta})` : "no se encontró equipo en camino de esta obra" });
      if (fin > 0) nuevos.push({ id: uid(), etiqueta: "Finiquito", monto: fin, fecha: inst || "", estado: "sugerido", porque: inst ? `instalación en IS-PMT (${inst})` : "esta obra no tiene fecha de instalación en IS-PMT" });
      setCobros([...cobros, ...nuevos]);
      setAviso({ t: "ok", m: `${nuevos.length} cobro(s) sugerido(s). Revísalos y confírmalos: mientras estén sugeridos no suman.` });
    } finally { setSugiriendo(false); }
  };

  // ---- Control presupuestal: equipo/materiales (Zoho) + costos manuales + mano de obra → utilidad ----
  // Equipo y materiales que se entregan desde almacén al proyecto (renglones de la OV, a costo).
  // Excluimos el renglón de servicio "Suministro e instalación".
  const esInst = (l) => (l.line_item_type === "service" || l.product_type === "service") || (l.sku || "").toUpperCase().startsWith("INST") || /suministro\s*e?\s*instalaci/i.test((l.name || "") + " " + (l.description || ""));
  const goodsLines = (so.line_items || []).filter((l) => !esInst(l));
  // Costo unitario = COSTO PROMEDIO del SKU en el catálogo (MXN) convertido a la moneda de la OV.
  // Si el SKU no está en el catálogo, respaldo = precio de la OV (ya en su moneda).
  const tcOV = +so.exchange_rate || 1;      // MXN por unidad de la moneda de la OV (1 si la OV es MXN)
  const cat = catalogo || {};
  const costoUnit = (l) => {
    const cv = cat[l.sku] ? +cat[l.sku].costoVigente : NaN;
    return isFinite(cv) && cv > 0 ? cv / tcOV : (+l.rate || 0);
  };
  const skusConCosto = goodsLines.filter((l) => cat[l.sku] && +cat[l.sku].costoVigente > 0).length;
  const ordenadoGoods = goodsLines.reduce((a, l) => a + (+l.quantity || 0) * costoUnit(l), 0);              // todo lo que ampara la OV
  const entregadoGoods = goodsLines.reduce((a, l) => a + (+l.quantity_delivered || 0) * costoUnit(l), 0);   // surtido de almacén a la fecha
  const pendienteGoods = ordenadoGoods - entregadoGoods;
  const avanceEntrega = ordenadoGoods ? (entregadoGoods / ordenadoGoods) * 100 : 0;
  const costos = (datos.costos || []).map((c) => ({ ...c, monto: +c.monto || 0 }));                   // otros costos manuales (fletes, viáticos…)
  const manualCostos = costos.reduce((a, b) => a + b.monto, 0);
  // Subtotal por tipo. Siete renglones de viaticos de 7,500 no se suman de
  // cabeza, y el unico numero que habia era el total mezclado con fletes y
  // herramienta. Se arma en el orden en que aparecen, no alfabetico: asi el
  // tipo que mas renglones tiene queda arriba.
  const costosPorTipo = costos.reduce((m, c) => {
    const t = c.tipo || "Otro";
    m[t] = (m[t] || 0) + c.monto;
    return m;
  }, {});
  const tiposCosto = Object.entries(costosPorTipo).sort((a, b) => b[1] - a[1]);
  const obra = datos.obra || { dias: "", costoDia: "" };
  const costoObra = (+obra.dias || 0) * (+obra.costoDia || 0);
  const ingresoBase = +so.sub_total || contratadoBase;                                                // ingreso del proyecto SIN IVA
  const totalCostos = ordenadoGoods + manualCostos + costoObra;                                       // costo total estimado
  const utilidad = ingresoBase - totalCostos;
  const margen = ingresoBase ? (utilidad / ingresoBase) * 100 : 0;
  const agregarCosto = () => {
    if (!(+nuevoCosto.monto > 0)) return;
    setDatos({ costos: [...(datos.costos || []), { id: uid(), ...nuevoCosto, monto: +nuevoCosto.monto }] });
    setNuevoCosto({ fecha: hoy(), tipo: "Flete", concepto: "", monto: "" });
  };
  const quitarCosto = (id) => setDatos({ costos: (datos.costos || []).filter((c) => c.id !== id) });
  const setObra = (patch) => setDatos({ obra: { ...obra, ...patch } });

  const generarPDF = () => {
    const es = lang === "es";
    const L = es
      ? { t: "Estado de Pagos del Proyecto", reportDate: "Fecha del reporte", currency: "Moneda", salesEng: "Ingeniero de ventas", billing: "Datos de facturación", proj: "Proyecto", client: "Cliente", ov: "Orden de venta", date: "Fecha OV", subiva: "Sin IVA", iva: "IVA 16%", total: "Total con IVA", contr: "Contratado (Suministro e instalación)", pays: "Pagos aplicados", paid: "Total pagado", due: "Total por pagar", credit: "Saldo a favor", inclIva: "(incl. IVA 16%)", amount: "Monto", pmode: "Forma", account: "Cuenta", pref: "Referencia", confirmed: "Fecha de alta", facturado: "Facturado (con IVA)", none: "Sin pagos registrados", gen: "Generando PDF…", ready: "Listo — revisa tus Descargas. Ya puedes cerrar esta ventana." }
      : { t: "Project Payment Status", reportDate: "Report date", currency: "Currency", salesEng: "Sales engineer", billing: "Billing details", proj: "Project", client: "Client", ov: "Sales order", date: "SO date", subiva: "Before tax", iva: "VAT 16%", total: "Total with tax", contr: "Contracted (Supply & installation)", pays: "Payments applied", paid: "Total paid", due: "Total due", credit: "Credit balance", inclIva: "(incl. 16% VAT)", amount: "Amount", pmode: "Method", account: "Account", pref: "Reference", confirmed: "Confirmed date", facturado: "Invoiced (with tax)", none: "No payments recorded", gen: "Generating PDF…", ready: "Done — check your Downloads. You can close this window." };
    const EMP = { nombre: "INNOVACIÓN SOLAR", dir: "KM 3.5 Carretera CSL–SJC, Cabo San Lucas, B.C.S. 23454, México", tel: "+52 624 105 94 78", web: "www.innovacionsolar.com" };
    const fmt = (n) => "$" + (isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00");
    const esc = (s) => String(s || "").replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]));
    const confirmedDate = (pagos.length ? pagos[0].fecha : "") || so.date || "";
    const salesEng = so.salesperson_name || "";
    const rfc = so.tax_reg_no || "";
    const bill = so.billing_address || {};
    const billAddr = [bill.address, bill.street2, bill.city, bill.state, bill.zip, bill.country].filter(Boolean).join(", ");
    // Pagos: quitamos "Origen" y mostramos la cuenta/banco a la que entró (account_name de Zoho)
    const filas = pagos.length ? pagos.map((p) => `<tr><td>${esc(p.fecha)}</td><td style="text-align:right">${fmt(p.monto)}</td><td>${esc(p.forma)}</td><td>${esc(p.cuenta || "")}</td><td>${esc(p.ref)}</td></tr>`).join("") : `<tr><td colspan="5" style="text-align:center;color:#888">${L.none}</td></tr>`;
    const cliMeta = [cliente.contacto, cliente.tel, cliente.email].filter(Boolean).map(esc).join(" &nbsp;·&nbsp; ");
    const cliBlock = (cliente.nombre || cliMeta)
      ? `<div class="cli"><span class="cli-name">${esc(cliente.nombre)}${cliente.empresa ? " · " + esc(cliente.empresa) : ""}</span>${cliMeta ? `<span class="cli-meta">${cliMeta}</span>` : ""}</div>`
      : "";
    const billBlock = (rfc || billAddr) ? `<div class="bill"><b>${L.billing}:</b> ${esc(so.customer_name)}${rfc ? " · RFC " + esc(rfc) : ""}${billAddr ? " · " + esc(billAddr) : ""}</div>` : "";
    const projName = (so.reference_number || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    const filename = `${L.t} - ${so.salesorder_number}${projName ? " - " + projName : ""}.pdf`;
    const inclPaid = `<span style="font-weight:400;font-size:10px;color:#6b7280"> ${L.inclIva}</span>`;
    const inclDue = `<span style="font-weight:400;font-size:10px"> ${L.inclIva}</span>`;
    const contenido = `
<div class="head"><img src="${LOGO_ISO}" alt="Innovación Solar"/><div class="co"><b>${EMP.nombre}</b><br>${EMP.dir}<br>${L.phone}: ${EMP.tel} · ${EMP.web}</div></div>
<h1>${L.t}</h1><p class="sub">${L.reportDate}: ${hoy()}</p>
<div class="row"><div><p class="k">${L.proj}</p><p class="v">${esc(so.reference_number) || "—"}</p></div><div><p class="k">${L.ov}</p><p class="v">${esc(so.salesorder_number)}</p></div><div><p class="k">${L.date}</p><p class="v">${esc(so.date) || "—"}</p></div><div><p class="k">${L.currency}</p><p class="v">${esc(cur)}</p></div>${salesEng ? `<div><p class="k">${L.salesEng}</p><p class="v">${esc(salesEng)}</p></div>` : ""}</div>
${cliBlock}
${billBlock}
<div class="box"><div style="display:flex;justify-content:space-between;align-items:baseline"><p class="k" style="margin-top:0">${L.contr}</p><p class="k" style="margin-top:0">${L.confirmed}: <span style="color:#1a1d21;font-weight:600">${esc(confirmedDate) || "—"}</span></p></div><table><tr><td>${L.subiva}</td><td style="text-align:right">${fmt(contratadoBase)}</td></tr><tr><td>${L.iva}</td><td style="text-align:right">${fmt(conIva - contratadoBase)}</td></tr><tr><td class="tot">${L.total}</td><td style="text-align:right" class="tot">${fmt(conIva)}</td></tr></table></div>
<p class="k">${L.pays}</p><table><thead><tr><th>${L.date}</th><th style="text-align:right">${L.amount}</th><th>${L.pmode}</th><th>${L.account}</th><th>${L.pref}</th></tr></thead><tbody>${filas}</tbody></table>
${hayFactura && Math.abs(difFacturaContrato) > 1 ? `<div class="box" style="display:flex;justify-content:space-between"><span class="tot">${L.facturado}</span><span class="tot">${fmt(facturado)} ${cur}</span></div>` : ""}
<div class="box paidbox" style="display:flex;justify-content:space-between"><span class="tot">${L.paid}${inclPaid}</span><span class="tot">${fmt(totalPagado)} ${cur}</span></div>
${porPagar >= 0
  ? `<div class="box duebox" style="display:flex;justify-content:space-between"><span class="tot due">${L.due}${inclDue}</span><span class="tot due">${fmt(porPagar)} ${cur}</span></div>`
  : `<div class="box paidbox" style="display:flex;justify-content:space-between"><span class="tot" style="color:#047857">${L.credit}${inclPaid}</span><span class="tot" style="color:#047857">${fmt(-porPagar)} ${cur}</span></div>`}
<div class="foot">${EMP.nombre} · ${EMP.dir} · ${L.phone}: ${EMP.tel} · ${EMP.web}</div>`;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(filename)}</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"><\/script>
<style>
      body{font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1a1d21;background:#eef1f0;margin:0;padding:18px}
      #report{max-width:720px;margin:0 auto;background:#fff;padding:26px 30px;border-radius:8px}
      .head{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:3px solid #047857;padding-bottom:12px}
      .head img{height:42px}
      .co{text-align:right;font-size:10px;color:#6b7280;line-height:1.5}
      .co b{color:#047857;font-size:12px;letter-spacing:.03em}
      h1{font-size:19px;color:#065f46;margin:18px 0 2px}
      .sub{color:#6b7280;font-size:11px;margin:0 0 8px}
      .k{color:#6b7280;font-size:10px;text-transform:uppercase;letter-spacing:.05em;margin:10px 0 2px}
      .v{font-size:14px;font-weight:600}
      .row{display:flex;gap:28px;flex-wrap:wrap}
      .box{background:#f6faf8;border:1px solid #e3efe9;border-radius:10px;padding:12px 16px;margin:12px 0}
      table{width:100%;border-collapse:collapse;font-size:13px;margin-top:4px}
      th,td{padding:6px 8px;border-bottom:1px solid #eee;text-align:left}
      th{font-size:10px;text-transform:uppercase;color:#6b7280}
      .tot{font-size:15px;font-weight:700}
      .paidbox{background:#ecfdf5;border-color:#a7f3d0}
      .duebox{background:#fef2f2;border-color:#fecaca}.due{color:#b91c1c}
      .foot{margin-top:22px;border-top:1px solid #eee;padding-top:10px;font-size:10px;color:#9aa2ab;text-align:center;line-height:1.6}
      .cli{margin:6px 0 2px;font-size:11px}
      .cli-name{font-weight:600;font-size:12px;color:#1a1d21}
      .cli-meta{color:#6b7280;margin-left:10px}
      .bill{font-size:11px;color:#4b5563;margin:2px 0 4px}
      #status{max-width:720px;margin:10px auto 0;text-align:center;color:#6b7280;font-size:12px}
      @media print{ #status{display:none} @page{margin:12mm} body{background:#fff;padding:0} #report{box-shadow:none} }
</style></head><body>
<div id="report">${contenido}</div>
<p id="status">${L.gen}</p>
<script>
      window.addEventListener('load', function () {
        var el = document.getElementById('report'), s = document.getElementById('status');
        var opt = { margin: [10, 10, 12, 10], filename: ${JSON.stringify(filename)}, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'] } };
        if (window.html2pdf) {
          window.html2pdf().set(opt).from(el).save().then(function () { s.textContent = ${JSON.stringify(L.ready)}; }).catch(function () { window.print(); });
        } else { setTimeout(function () { window.print(); }, 400); }
      });
<\/script>
</body></html>`;
    const w = window.open("", "_blank", "width=880,height=1000");
    if (!w) { setAviso({ t: "err", m: "El navegador bloqueó la ventana. Permite pop-ups para generar el PDF." }); return; }
    w.document.write(html); w.document.close(); w.focus();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div><h2 className="text-sm font-semibold font-mono">{so.salesorder_number}</h2><p className="text-xs text-stone-500">{so.reference_number} · {so.customer_name}</p></div>
        <button onClick={onBack} className="text-xs text-stone-500 hover:text-stone-800">← Volver</button>
      </div>

      {/* [11-nov-2026] Fran: «agrega dentro de cada proyecto y en el dashboard
          de proyectos % cobrado y $ por cobrar en rojo».

          El porcentaje usa la MISMA formula que la lista: cobrado sobre
          contratado, y el 100% atado al saldo y no al redondeo, para que un
          proyecto con 500 pesos de saldo no diga «liquidado» en una pantalla y
          «debe» en la otra.

          El rojo se prende solo cuando de verdad debe. Un cero en rojo entrena
          a no ver el rojo. */}
      <div className="bg-white border border-stone-200 rounded-lg px-4 py-3 flex flex-wrap items-end gap-x-8 gap-y-3">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-stone-400">Contratado</p>
          <p className="text-lg font-semibold font-mono tabular-nums">${mx0(conIva)} <span className="text-[10px] font-normal text-stone-400">{cur}</span></p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-widest text-stone-400">Cobrado</p>
          <p className={`text-lg font-semibold font-mono tabular-nums ${pctFicha === null ? "text-stone-400" : pctFicha >= 100 ? "text-emerald-700" : pctFicha <= 50 ? "text-amber-700" : "text-stone-800"}`}>
            {pctFicha === null ? "—" : pctFicha + "%"}
          </p>
          <p className="text-[10px] text-stone-400 font-mono">${mx0(cobradoVsContrato)}</p>
        </div>
        <div>
          <p className={`text-[10px] uppercase tracking-widest ${debe ? "text-red-700 font-semibold" : "text-stone-400"}`}>Por cobrar</p>
          <p className={`text-lg font-semibold font-mono tabular-nums ${debe ? "text-red-700" : "text-emerald-700"}`}>
            ${mx0(porPagar)}
          </p>
          {!debe && <p className="text-[10px] text-emerald-700">liquidado</p>}
        </div>
        {/* La barra repite el dato en forma, no en numero: de reojo se ve si la
            obra va cobrada o no sin leer el porcentaje. */}
        <div className="flex-1 min-w-[160px]">
          <div className="h-2 rounded-full bg-stone-200 overflow-hidden">
            <div className={`h-full ${pctFicha >= 100 ? "bg-emerald-600" : pctFicha <= 50 ? "bg-amber-500" : "bg-stone-700"}`}
                 style={{ width: `${Math.max(0, Math.min(100, pctFicha || 0))}%` }} />
          </div>
          <p className="mt-1 text-[10px] text-stone-400">
            {vsContrato ? "Medido contra el contrato" : "Medido contra las facturas"}
            {sinProgramar > 0 ? ` · $${mx0(sinProgramar)} sin fecha de cobro` : ""}
          </p>
        </div>
      </div>

      <div className="bg-white border border-stone-200 rounded-lg px-4 py-3 flex flex-wrap gap-x-8 gap-y-2">
        <div><p className="text-[10px] uppercase tracking-widest text-stone-400">Cliente</p><p className="text-sm font-medium">{cliente.nombre || "—"}{cliente.empresa ? <span className="text-stone-400"> · {cliente.empresa}</span> : null}</p></div>
        {cliente.contacto && <div><p className="text-[10px] uppercase tracking-widest text-stone-400">Contacto</p><p className="text-sm font-medium">{cliente.contacto}</p></div>}
        {cliente.tel && <div><p className="text-[10px] uppercase tracking-widest text-stone-400">Teléfono</p><p className="text-sm font-medium">{cliente.tel}</p></div>}
        {cliente.email && <div><p className="text-[10px] uppercase tracking-widest text-stone-400">Correo</p><p className="text-sm font-medium">{cliente.email}</p></div>}
        <div><p className="text-[10px] uppercase tracking-widest text-stone-400">Orden de venta</p><p className="text-sm font-medium font-mono">{so.salesorder_number}</p></div>
        <div><p className="text-[10px] uppercase tracking-widest text-stone-400">Moneda</p><p className="text-sm font-medium">{cur}</p></div>
      </div>

      <div className="bg-white border border-stone-200 rounded-lg p-4">
        <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-2">Documentos y facturas</p>
        <div className="space-y-1">
          {(so.documents && so.documents.length ? so.documents : (so.has_attachment ? [{ file_name: so.attachment_name || "Adjunto", document_id: "" }] : [])).map((doc, i) => {
            const nm = doc.file_name || "Adjunto";
            return (
              <div key={"doc" + i} className="flex items-center justify-between gap-2 py-1 border-b border-stone-100 last:border-0">
                <div className="min-w-0"><p className="text-sm text-stone-700 truncate">📎 {nm}</p>{doc.file_size_formatted ? <p className="text-[10px] text-stone-400">{doc.file_size_formatted}{doc.uploaded_by ? ` · ${doc.uploaded_by}` : ""}</p> : null}</div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => abrirDoc({ action: "get_so_attachment", params: { salesorder_id: so.salesorder_id, document_id: doc.document_id } }, nm, false)} disabled={docCargando === nm + "·v"} className="px-2.5 py-1 text-xs rounded border border-stone-300 hover:border-emerald-400 disabled:opacity-40">{docCargando === nm + "·v" ? "…" : "Ver"}</button>
                  <button onClick={() => abrirDoc({ action: "get_so_attachment", params: { salesorder_id: so.salesorder_id, document_id: doc.document_id } }, nm, true)} disabled={docCargando === nm + "·d"} className="px-2.5 py-1 text-xs rounded bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40">{docCargando === nm + "·d" ? "…" : "Descargar"}</button>
                </div>
              </div>
            );
          })}
          {(so.invoices || []).map((inv, i) => {
            const nm = (inv.invoice_number || "Factura") + ".pdf";
            return (
              <div key={"inv" + i} className="flex items-center justify-between gap-2 py-1 border-b border-stone-100 last:border-0">
                <div className="min-w-0"><p className="text-sm text-stone-700">🧾 {inv.invoice_number}</p><p className="text-[10px] text-stone-400">${mx(+inv.total || 0)} · saldo ${mx(+inv.balance || 0)}</p></div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => abrirDoc({ action: "get_invoice_pdf", params: { invoice_id: inv.invoice_id } }, nm, false)} disabled={docCargando === nm + "·v"} className="px-2.5 py-1 text-xs rounded border border-stone-300 hover:border-emerald-400 disabled:opacity-40">{docCargando === nm + "·v" ? "…" : "Ver PDF"}</button>
                  <button onClick={() => abrirDoc({ action: "get_invoice_pdf", params: { invoice_id: inv.invoice_id } }, nm, true)} disabled={docCargando === nm + "·d"} className="px-2.5 py-1 text-xs rounded bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40">{docCargando === nm + "·d" ? "…" : "Descargar"}</button>
                </div>
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-2 py-1">
            <p className="text-sm text-stone-700">📋 Orden de venta (PDF)</p>
            <div className="flex gap-1 shrink-0">
              <button onClick={() => abrirDoc({ action: "get_so_pdf", params: { salesorder_id: so.salesorder_id } }, so.salesorder_number + ".pdf", false)} disabled={docCargando === so.salesorder_number + ".pdf·v"} className="px-2.5 py-1 text-xs rounded border border-stone-300 hover:border-emerald-400 disabled:opacity-40">{docCargando === so.salesorder_number + ".pdf·v" ? "…" : "Ver"}</button>
              <button onClick={() => abrirDoc({ action: "get_so_pdf", params: { salesorder_id: so.salesorder_id } }, so.salesorder_number + ".pdf", true)} disabled={docCargando === so.salesorder_number + ".pdf·d"} className="px-2.5 py-1 text-xs rounded bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40">{docCargando === so.salesorder_number + ".pdf·d" ? "…" : "Descargar"}</button>
            </div>
          </div>
          {(!so.documents || !so.documents.length) && !so.has_attachment && !(so.invoices || []).length ? <p className="text-xs text-stone-400 pt-1">Sin contratos ni facturas adjuntos en Zoho (puedes ver la OV en PDF arriba).</p> : null}
        </div>
      </div>

      <Section n="1" t="Contratado" r={<span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${cerrado ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{cerrado ? "Cerrado" : "Abierto"}</span>}>
        <div className="p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field l="Sin IVA (editable)"><input type="number" step="0.01" className={inp + " font-mono"} value={manual ? datos.contratado : baseAuto} onChange={(e) => setDatos({ contratado: e.target.value })} /></Field>
          <Field l="IVA 16%"><input className={inp + " font-mono bg-stone-50"} value={mx(conIva - contratadoBase)} readOnly /></Field>
          <Field l="Con IVA"><input className={inp + " font-mono bg-stone-50 font-semibold"} value={mx(conIva)} readOnly /></Field>
          <Field l="Base usada"><input className={inp + " text-stone-500"} value={cerrado ? "Total de la OV (cerrado)" : (inst?.name || "Suministro e instalación")} readOnly /></Field>
        </div>
        <div className="px-4 pb-2 grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
          <Field l="Total OV en Zoho (con IVA)"><input className={inp + " font-mono bg-stone-50 text-stone-500"} value={mx(+so.total || 0)} readOnly /></Field>
          <Field l="Contrato / cotización (con IVA)"><input type="number" step="0.01" className={inp + " font-mono"} placeholder="captura el contrato" value={datos.contratoRef != null ? datos.contratoRef : ""} onChange={(e) => setDatos({ contratoRef: e.target.value })} /></Field>
          <div className="md:col-span-2">
            {contratoRef == null ? (
              <p className="text-[11px] text-stone-400">Captura el valor del contrato o cotización para cotejarlo contra lo contratado.</p>
            ) : Math.abs(cotejoDiff) < 1 ? (
              <span className="inline-block text-[11px] px-2.5 py-1 rounded bg-emerald-50 text-emerald-800 font-medium">✓ Coincide con el contrato</span>
            ) : (
              <span className="inline-block text-[11px] px-2.5 py-1 rounded bg-red-50 text-red-700 font-medium">⚠ Diferencia de ${mx(Math.abs(cotejoDiff))} {cotejoDiff > 0 ? "(contratado mayor que contrato)" : "(contratado menor que contrato)"}</span>
            )}
          </div>
        </div>
        <div className="px-4 pb-3">
          <label className="inline-flex items-start gap-2 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={!!datos.medirVsContrato}
                   onChange={(e) => setDatos({ medirVsContrato: e.target.checked })} />
            <span className="text-[11px] text-stone-600 leading-snug">
              <b>Medir el saldo contra el contrato, no contra la factura.</b> Prende esto cuando la OV se
              factur&oacute; de menos: el por cobrar pasa a ser <i>contratado &minus; cobrado</i> en vez del saldo de
              la factura, que sale en cero cuando la &uacute;nica factura ya se pag&oacute;. Antes de prenderlo,
              confirma en COMPAQ que la diferencia no est&eacute; facturada all&aacute;.
            </span>
          </label>
        </div>
        {/* [17-dic-2026] Contratos separados USD + MXN */}
        <div className="px-4 pb-3">
          <label className="inline-flex items-start gap-2 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={!!csEf?.on}
                   onChange={(e) => setDatos({ contratoSep: { ...(csEf || {}), deBooks: undefined, on: e.target.checked } })} />
            <span className="text-[11px] text-stone-600 leading-snug">
              <b>Contratos separados: una parte en USD y otra en MXN.</b> Por ejemplo equipos en dólares y mano de obra
              en pesos (Chileno GV). Cada moneda se mide contra su contrato: los pagos que entraron a cuentas en
              pesos cuentan como pesos, aunque Zoho los haya aplicado a la factura en dólares.
            </span>
          </label>
          {csEf?.on && csEf.deBooks && (
            <p className="mt-1 text-[10px] text-sky-700">Tomado de la orden de venta en Books (campos Contrato USD / Contrato MXN). Si lo cambias aquí, manda lo de aquí.</p>
          )}
          {csEf?.on && (
            <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
              <Field l="Contrato USD (con IVA)"><input type="number" step="0.01" className={inp + " font-mono"} placeholder="equipos"
                value={csEf?.usd ?? ""} onChange={(e) => setDatos({ contratoSep: { ...csEf, deBooks: undefined, usd: e.target.value === "" ? "" : +e.target.value } })} /></Field>
              <Field l="Contrato MXN (con IVA)"><input type="number" step="0.01" className={inp + " font-mono"} placeholder="mano de obra"
                value={csEf?.mxn ?? ""} onChange={(e) => setDatos({ contratoSep: { ...csEf, deBooks: undefined, mxn: e.target.value === "" ? "" : +e.target.value } })} /></Field>
              {sep && (
                <div className="md:col-span-2 text-[11px] font-mono leading-relaxed">
                  <div>USD · contratado ${mx0(sep.cUSD)} · cobrado ${mx0(sep.cobUSD)} · <b className={sep.saldoUSD > 0.5 ? "text-amber-700" : "text-emerald-700"}>por cobrar ${mx0(sep.saldoUSD)}</b></div>
                  <div>MXN · contratado ${mx0(sep.cMXN)} · cobrado ${mx0(sep.cobMXN)} · <b className={sep.saldoMXN > 0.5 ? "text-amber-700" : "text-emerald-700"}>por cobrar ${mx0(sep.saldoMXN)}</b></div>
                  <div className="text-stone-400">Combinado al TC {sep.tcDelContrato ? "del contrato" : "de hoy"} {(sep.tcUsado || 0).toFixed(2)}: ${mx0(sep.totalEq)} USD · {sep.pct == null ? "—" : sep.pct + "%"} pagado</div>
                  {sep.sinTc && <div className="text-red-700">Sin tipo de cambio del día: la parte en pesos no entra al combinado.</div>}
                  {sep.sinPesos > 0 && <div className="text-amber-700">{sep.sinPesos} pago(s) en pesos vienen sin su monto en pesos: en la lista de Proyectos dale «↻ Actualizar de Zoho» (no «Recargar», que solo recarga la página).</div>}
                </div>
              )}
            </div>
          )}
        </div>
        <p className="px-4 pb-3 text-[11px] text-stone-400">{cerrado ? "Proyecto cerrado: se usa el total de la orden de venta (Innobyte lo ajusta al cerrar para que la OV = lo contratado)." : "Proyecto abierto: se usa el renglón \"Suministro e instalación\". Ajústalo si tu contrato dice otra cosa."} Puedes sobrescribir el monto sin IVA cuando lo necesites.</p>
      </Section>

      {/* Ajuste por cierre de proyecto. Entra como RENGLON nuevo, no como
          edicion de los renglones que ya estan: bajarle la cantidad a un
          renglon ya surtido arregla el importe y rompe el almacen, porque Zoho
          ya descontó esas piezas. El campo nativo de ajuste de Zoho no sirve
          en Mexico ("Agregue los cargos como articulo").
          Solo lo ve quien tiene profiles.puede_ajustar, y el permiso lo vuelve
          a revisar la Edge Function: esconder el boton no es seguridad. */}
      {puedeAjustar && matConPrecio.length > 0 && (
        <Section n="1c" t="Estructura de la orden" r={`${matConPrecio.length} renglon(es) de material con precio`}>
          <div className="p-4 space-y-3">
            <p className="text-[11px] text-stone-600 bg-amber-50 border border-amber-200 rounded px-2.5 py-2">
              Esta orden trae el precio repartido en el <b>material</b> ({matConPrecio.length} renglones por
              ${mx0(matConPrecio.reduce((a, l) => a + (+l.item_total || 0), 0))}) en vez de en el concepto de
              suministro e instalación. Así el material se cuenta dos veces —como costo y como venta— y
              descuadra lo contratado, la utilidad y el flujo. Esto lo pasa todo al concepto y deja el
              material en $0. <b>Las cantidades no se tocan</b>: el material ya salió del almacén.
            </p>

            {/* LA ORDEN ESTA EN PESOS Y EL CLIENTE PUDO PAGAR EN DOLARES.
                Pasó en SO-00186: pago de 12,091 USD contra una orden en MXN
                dada de alta a un TC de 15.61 cuando el dólar valía 19. Pedir
                aquí el importe ya convertido es pedir que alguien haga la
                división a mano, y ahí es donde entra el error. */}
            <div className="border border-stone-200 rounded-lg p-3 space-y-2">
              <p className="text-[10px] uppercase tracking-widest text-stone-400">¿El cliente pagó en dólares? Conviértelo aquí</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
                <div><Lbl>Pagó (USD)</Lbl><input type="number" step="0.01" className={inp + " font-mono"} placeholder="12091.00" value={estrUsd.usd} onChange={(e) => setEstrUsd({ ...estrUsd, usd: e.target.value })} /></div>
                <div><Lbl>Tipo de cambio</Lbl><input type="number" step="0.0001" className={inp + " font-mono"} placeholder="19.0000" value={estrUsd.tc} onChange={(e) => setEstrUsd({ ...estrUsd, tc: e.target.value })} /></div>
                <label className="flex items-center gap-1.5 text-[11px] text-stone-600 pb-2">
                  <input type="checkbox" checked={estrUsd.conIva} onChange={(e) => setEstrUsd({ ...estrUsd, conIva: e.target.checked })} />
                  Ese pago ya trae IVA
                </label>
                <button
                  onClick={() => {
                    const u = +String(estrUsd.usd).replace(/,/g, "") || 0;
                    const t = +String(estrUsd.tc).replace(/,/g, "") || 0;
                    if (!u || !t) { setAviso({ t: "err", m: "Captura los dólares y el tipo de cambio." }); return; }
                    const mxn = u * t;
                    setEstr({ ...estr, importe: String(Math.round((estrUsd.conIva ? mxn / 1.16 : mxn) * 100) / 100) });
                    setEstrPrevio(null);
                  }}
                  className="px-3 py-2 text-xs rounded border border-stone-300 hover:border-emerald-400">Pasar a pesos</button>
              </div>
              {(+estrUsd.usd > 0 && +estrUsd.tc > 0) ? (
                <p className="text-[11px] text-stone-500 font-mono">
                  {mx(+estrUsd.usd)} USD × {estrUsd.tc} = ${mx(+estrUsd.usd * +estrUsd.tc)} MXN
                  {estrUsd.conIva ? ` · sin IVA: $${mx(+estrUsd.usd * +estrUsd.tc / 1.16)}` : ` · con IVA: $${mx(+estrUsd.usd * +estrUsd.tc * 1.16)}`}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
              <div><Lbl>Importe del concepto, sin IVA</Lbl><input type="number" step="0.01" className={inp + " font-mono"} placeholder="198042.24" value={estr.importe} onChange={(e) => { setEstr({ ...estr, importe: e.target.value }); setEstrPrevio(null); }} /></div>
              <div><Lbl>Nombre del concepto</Lbl><input className={inp} placeholder="SUMINISTRO E INSTALACION DE GENERADOR" value={estr.nombre} onChange={(e) => { setEstr({ ...estr, nombre: e.target.value }); setEstrPrevio(null); }} /></div>
              <div><Lbl>Motivo — queda escrito en Zoho</Lbl><input className={inp} placeholder="Orden heredada: el precio estaba en el material" value={estr.motivo} onChange={(e) => { setEstr({ ...estr, motivo: e.target.value }); setEstrPrevio(null); }} /></div>
            </div>

            {estrPrevio?.orden ? (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                <p className="text-xs text-amber-900">Así quedaría <b className="font-mono">{estrPrevio.orden.numero}</b>:</p>
                <p className="text-sm font-mono font-semibold text-amber-900">${mx(estrPrevio.orden.totalAntes)} → ${mx(estrPrevio.orden.totalEsperado)} {so.currency_code}</p>
                <p className="text-[11px] text-amber-800">
                  {estrPrevio.orden.materialConPrecio} renglón(es) de material pasan a $0 (hoy suman ${mx(estrPrevio.orden.sumaMaterial)}) ·
                  el concepto queda en ${mx(estrPrevio.importeInst)} · impuesto {estrPrevio.orden.impuesto}.
                </p>
                {(estrPrevio.orden.ajustesQueSeVan || []).length ? (
                  <p className="text-[11px] text-red-700">
                    Se borran {estrPrevio.orden.ajustesQueSeVan.length} renglón(es) de AJUSTE: {estrPrevio.orden.ajustesQueSeVan.map((a) => "$" + mx(a.importe)).join(", ")}.
                  </p>
                ) : null}
                {(estrPrevio.facturas || []).length ? (
                  <p className="text-[11px] text-amber-800">
                    La factura {estrPrevio.facturas[0].num} ({estrPrevio.facturas[0].estado}, ${mx(estrPrevio.facturas[0].total)}) <b>NO se toca</b>: se corrige aparte.
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1" />
              <button onClick={() => pedirEstructura(false)} disabled={!!estrBusy} className="px-3 py-2 text-xs rounded border border-stone-300 hover:border-emerald-400 disabled:opacity-40">{estrBusy === "calcular" ? "Calculando…" : "Calcular"}</button>
              <button onClick={() => pedirEstructura(true)} disabled={!!estrBusy || !estrPrevio} className="px-4 py-2 bg-red-700 text-white text-xs font-semibold rounded hover:bg-red-800 disabled:opacity-40">{estrBusy === "aplicar" ? "Aplicando…" : "Aplicar en Zoho"}</button>
            </div>
          </div>
        </Section>
      )}

      {puedeAjustar && (
        <Section n="1b" t="Ajuste por cierre de proyecto" r={ajustesPrevios.length ? `${ajustesPrevios.length} ajuste${ajustesPrevios.length > 1 ? "s" : ""} · $${mx0(ajustesPrevios.reduce((a, l) => a + (+l.item_total || 0), 0))}` : null}>
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Total OV en Zoho</p><p className="text-sm font-semibold font-mono">${mx0(+so.total || 0)}</p></div>
              <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Facturado</p><p className="text-sm font-semibold font-mono">${mx0(facturado)}</p>{facturas.length !== 1 ? <p className="text-[10px] text-stone-400">{facturas.length ? facturas.length + " facturas" : "sin factura"}</p> : null}</div>
              <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Cobrado</p><p className="text-sm font-semibold font-mono">${mx0(totalPagado)}</p></div>
              <div className={`rounded-lg p-3 ${vsContrato ? "bg-amber-50" : "bg-stone-50"}`}><p className={`text-[10px] uppercase tracking-widest ${vsContrato ? "text-amber-700" : "text-stone-400"}`}>Por cobrar</p><p className="text-sm font-semibold font-mono">${mx0(porPagar)}</p>{vsContrato ? <p className="text-[10px] text-amber-700">vs. contrato</p> : null}</div>
            </div>
            {sep ? (
              <p className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2.5 py-1.5">
                Contratos separados: <b>USD</b> por cobrar ${mx0(sep.saldoUSD)} de ${mx0(sep.cUSD)} · <b>MXN</b> por cobrar
                ${mx0(sep.saldoMXN)} de ${mx0(sep.cMXN)}. Los ${mx0(conIva)} USD de arriba son los dos contratos sumados con los
                pesos al TC {sep.tcDelContrato ? "del contrato" : "de hoy"} ({(sep.tcUsado || 0).toFixed(2)}){sep.tcDelContrato ? ", el mismo con el que se armó la orden de venta" : ""}.
                Lo que cuenta para cobrar es el saldo de cada moneda.
              </p>
            ) : vsContrato && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                Este proyecto se mide <b>contra el contrato</b>, no contra la factura: ${mx0(conIva)} contratados
                menos ${mx0(cobradoVsContrato)} cobrados. El saldo de las facturas de Zoho es ${mx0(saldoFact)},
                o sea que faltan ${mx0(Math.max(0, conIva - facturado))} por facturar.
              </p>
            )}

            {ajustesPrevios.length ? (
              <div className="border border-stone-200 rounded-lg divide-y divide-stone-100">
                {ajustesPrevios.map((l, i) => (
                  <div key={i} className="flex items-start justify-between gap-3 px-3 py-2">
                    <p className="text-[11px] text-stone-500 min-w-0 break-words">{l.description || "(sin motivo)"}</p>
                    <span className={`text-xs font-mono shrink-0 ${(+l.item_total || 0) < 0 ? "text-red-700" : "text-emerald-700"}`}>${mx(+l.item_total || 0)}</span>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
              <div><Lbl>Importe sin IVA — negativo para bajar</Lbl><input type="number" step="0.01" className={inp + " font-mono"} placeholder="-1850.00" value={ajuste.importe} onChange={(e) => { setAjuste({ ...ajuste, importe: e.target.value }); setAjPrevio(null); }} /></div>
              <div className="md:col-span-2"><Lbl>Motivo — queda escrito en Zoho</Lbl><input className={inp} placeholder="No se instalaron 4 paneles" value={ajuste.motivo} onChange={(e) => { setAjuste({ ...ajuste, motivo: e.target.value }); setAjPrevio(null); }} /></div>
            </div>

            {ajPrevio?.orden ? (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
                <p className="text-xs text-amber-900">Así quedaría la orden <b className="font-mono">{ajPrevio.orden.numero}</b>:</p>
                <p className="text-sm font-mono font-semibold text-amber-900">${mx(ajPrevio.orden.totalAntes)} → ${mx(ajPrevio.orden.totalEsperado)} {so.currency_code}</p>
                <p className="text-[11px] text-amber-800">Impuesto del ajuste: {ajPrevio.orden.impuesto}. Es un renglón nuevo; los {ajPrevio.orden.renglones} que ya están no se tocan.</p>
                {(ajPrevio.factura || []).length === 1
                  ? (ajuste.tambienFactura
                    ? <p className="text-[11px] text-amber-800">La factura {ajPrevio.factura[0].num} pasa de ${mx(ajPrevio.factura[0].total)} con saldo ${mx(ajPrevio.factura[0].saldo)}, y se ajusta igual.</p>
                    : <p className="text-[11px] text-amber-800">La factura {ajPrevio.factura[0].num} NO se toca: el "por cobrar" de la app sale del saldo de la factura, así que no se va a mover.</p>)
                  : (ajPrevio.factura || []).length > 1
                    ? <p className="text-[11px] text-red-700">La orden tiene {ajPrevio.factura.length} facturas ({ajPrevio.factura.map((f) => f.num).join(", ")}): se ajusta solo la OV y la factura la corriges a mano en Zoho.</p>
                    : <p className="text-[11px] text-amber-800">Sin factura: solo se ajusta la orden de venta.</p>}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-stone-600">
                <input type="checkbox" checked={ajuste.tambienFactura && facturas.length === 1} disabled={facturas.length !== 1} onChange={(e) => { setAjuste({ ...ajuste, tambienFactura: e.target.checked }); setAjPrevio(null); }} />
                También la factura
              </label>
              <div className="flex-1" />
              <button onClick={() => pedirAjuste(false)} disabled={!!ajBusy} className="px-3 py-2 text-xs rounded border border-stone-300 hover:border-emerald-400 disabled:opacity-40">{ajBusy === "calcular" ? "Calculando…" : "Calcular"}</button>
              <button onClick={() => pedirAjuste(true)} disabled={!!ajBusy || !ajPrevio} className="px-4 py-2 bg-red-700 text-white text-xs font-semibold rounded hover:bg-red-800 disabled:opacity-40">{ajBusy === "aplicar" ? "Aplicando…" : "Aplicar en Zoho"}</button>
            </div>

            <p className="text-[11px] text-stone-400">Entra como renglón "AJUSTE POR CIERRE DE PROYECTO" con tu motivo, la fecha y tu nombre. Primero Calcular, luego Aplicar: el botón de aplicar no se enciende sin haber visto el cálculo.{!cerrado ? " Ojo: esta orden todavía está abierta; el ajuste normalmente va al cerrar." : ""}</p>
          </div>
        </Section>
      )}

      <Section n="2" t="Pagos aplicados" r={`$${mx0(totalPagado)}`}>
        <div className="overflow-x-auto"><table className="w-full text-xs min-w-[560px]">
          <thead className="bg-stone-50 border-y border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500"><th className="text-left px-3 py-2">Fecha</th><th className="text-right px-3 py-2">Monto</th><th className="text-left px-3 py-2">Forma</th><th className="text-left px-3 py-2">Referencia</th><th className="text-left px-3 py-2">Origen</th><th></th></tr></thead>
          <tbody>{pagos.length === 0 ? <tr><td colSpan="6" className="text-center text-stone-400 py-4">Sin pagos aún.</td></tr> : pagos.map((p, i) => (
            <tr key={p.id || i} className="border-b border-stone-100"><td className="px-3 py-1.5">{p.fecha}</td><td className="px-3 py-1.5 text-right font-mono">${mx(p.monto)}</td><td className="px-3 py-1.5">{p.forma}{p.cuenta ? ` · ${p.cuenta}` : ""}</td><td className="px-3 py-1.5">{p.ref}</td><td className="px-3 py-1.5"><span className={`text-[10px] px-1.5 py-0.5 rounded ${p.origen === "Zoho" ? "bg-blue-50 text-blue-700" : "bg-teal-50 text-teal-700"}`}>{p.origen}</span></td><td className="px-2">{p.origen === "Manual" && <button onClick={() => quitarPago(p.id)} className="text-stone-400 hover:text-red-600">×</button>}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="p-3 border-t border-stone-200 grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
          <div><Lbl>Fecha</Lbl><input type="date" className={inp} value={nuevoPago.fecha} onChange={(e) => setNuevoPago({ ...nuevoPago, fecha: e.target.value })} /></div>
          <div><Lbl>Monto</Lbl><input type="number" step="0.01" className={inp + " font-mono"} value={nuevoPago.monto} onChange={(e) => setNuevoPago({ ...nuevoPago, monto: e.target.value })} /></div>
          <div><Lbl>Forma</Lbl><input className={inp} value={nuevoPago.forma} onChange={(e) => setNuevoPago({ ...nuevoPago, forma: e.target.value })} /></div>
          <div><Lbl>Referencia</Lbl><input className={inp} value={nuevoPago.ref} onChange={(e) => setNuevoPago({ ...nuevoPago, ref: e.target.value })} /></div>
          {csEf?.on && (
            <div><Lbl>Moneda</Lbl><select className={inp} value={nuevoPago.moneda || "USD"} onChange={(e) => setNuevoPago({ ...nuevoPago, moneda: e.target.value })}>
              <option value="USD">USD</option><option value="MXN">MXN</option></select></div>
          )}
          <button onClick={agregarPago} className="px-3 py-2 bg-teal-700 text-white text-xs font-medium rounded hover:bg-teal-800">+ Agregar pago</button>
        </div>
        <p className="px-3 pb-3 text-[10px] text-stone-400">Los pagos "Zoho" se leen de la orden de venta; los "Manual" los agregas tú y se guardan en la app.</p>
      </Section>

      <Section n="2b" t="Cobros programados" r={programado ? `$${mx0(programado)} programado` : (sinProgramar ? "sin programar" : "")}>
        <div className="p-3 space-y-2">
          <p className="text-[11px] text-stone-500">
            Sobre el contratado de esta ficha (<b>${mx0(conIva)}</b> con IVA), no sobre las facturas.
            Ya cobrado: <b>${mx0(cobradoVsContrato)}</b>.
          </p>

          {cobros.length === 0 && (
            <p className="text-[11px] text-stone-400">Todavía no hay cobros programados para esta obra.</p>
          )}

          {cobros.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[560px]">
                <thead className="bg-stone-50 border-y border-stone-200">
                  <tr className="text-[10px] uppercase tracking-widest text-stone-500">
                    <th className="text-left px-2 py-1.5">Concepto</th>
                    <th className="text-right px-2 py-1.5">Monto</th>
                    <th className="text-left px-2 py-1.5">Fecha esperada</th>
                    <th className="text-left px-2 py-1.5">Estado</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cobros.map((c) => {
                    const sug = c.estado !== "confirmado";
                    return (
                      <tr key={c.id} className={`border-b border-stone-100 ${sug ? "bg-stone-50/60" : ""}`}>
                        <td className="px-2 py-1.5">
                          <input className={inp} value={c.etiqueta || ""} onChange={(e) => tocaCobro(c.id, "etiqueta", e.target.value)} />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input type="number" step="0.01" className={inp + " font-mono text-right"} value={c.monto ?? ""} onChange={(e) => tocaCobro(c.id, "monto", e.target.value)} />
                        </td>
                        <td className="px-2 py-1.5">
                          <input type="date" className={inp} value={c.fecha || ""} onChange={(e) => tocaCobro(c.id, "fecha", e.target.value)} />
                        </td>
                        <td className="px-2 py-1.5">
                          {!c.fecha ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-medium">⚠ FALTA INFORMACIÓN</span>
                          ) : sug ? (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-200 text-stone-600" title={c.porque || ""}>⟡ sugerido · no suma</span>
                          ) : (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">✓ confirmado</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 whitespace-nowrap text-right">
                          {sug && c.fecha && (
                            <button onClick={() => confirmarCobro(c.id)} className="text-[11px] px-2 py-0.5 border border-emerald-600 text-emerald-700 rounded hover:bg-emerald-50 mr-1">Confirmar</button>
                          )}
                          <button onClick={() => setCobros(cobros.filter((x) => x.id !== c.id))} className="text-stone-400 hover:text-red-600">×</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* El dinero que nadie fechó. Se dice su monto y se dice que no suma:
              un pendiente escondido en un promedio se vuelve una sorpresa. */}
          {sinProgramar > 0 && (
            <div className="px-2.5 py-2 rounded text-[11px] border bg-amber-50 border-amber-300 text-amber-900">
              <b>${mx0(sinProgramar)} sin programar.</b> No entra al flujo hasta que alguien le ponga fecha y lo confirme.
              {!feedProy?.fecha_instalacion && " Esta obra tampoco tiene fecha de instalación en IS-PMT."}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button onClick={sugerirCobros} disabled={sugiriendo}
              title="Propone el ship notification contra la última llegada de equipo de esta obra, y el finiquito contra su fecha de instalación"
              className={`px-3 py-1.5 text-xs font-medium rounded border ${sugiriendo ? "border-stone-200 text-stone-400 cursor-wait" : "border-teal-600 text-teal-700 hover:bg-teal-50"}`}>
              {sugiriendo ? "Buscando fechas…" : "Sugerir fechas"}
            </button>
            <button onClick={() => setCobros([...cobros, { id: uid(), etiqueta: "", monto: "", fecha: "", estado: "confirmado" }])}
              className="px-3 py-1.5 bg-teal-700 text-white text-xs font-medium rounded hover:bg-teal-800">+ Agregar cobro</button>
          </div>

          <p className="text-[10px] text-stone-400">
            Lo sugerido lo propuse yo y no suma hasta que alguien lo confirma. Lo cobrado no se captura aquí: sale de los pagos.
          </p>
        </div>
      </Section>

      <Section n="3" t="Resumen y reporte">
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">{hayFactura ? "Facturado con IVA" : "Contratado con IVA"}</p><p className="text-sm font-semibold font-mono">${mx0(montoConIva)}</p>{hayFactura && Math.abs(difFacturaContrato) > 1 ? <p className="text-[10px] text-stone-400">OV: ${mx0(conIva)}</p> : null}</div>
            <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Pagos aplicados</p><p className="text-sm font-semibold font-mono">${mx0(totalPagado)}</p></div>
            {porPagar >= 0
              ? <div className="bg-amber-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-amber-700">Total por pagar</p><p className="text-sm font-semibold font-mono text-amber-800">${mx0(porPagar)}</p></div>
              : <div className="bg-emerald-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-emerald-700">Saldo a favor</p><p className="text-sm font-semibold font-mono text-emerald-800">${mx0(-porPagar)}</p></div>}
            <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Facturas</p><p className="text-sm font-semibold font-mono">{(so.invoices || []).length}</p></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-stone-500">Idioma del PDF:</span>
            <select value={lang} onChange={(e) => setLang(e.target.value)} className="px-2 py-1.5 text-xs border border-stone-300 rounded bg-white"><option value="es">Español</option><option value="en">English</option></select>
            <button onClick={generarPDF} className="px-4 py-2 bg-emerald-700 text-white text-xs font-semibold rounded hover:bg-emerald-800">📄 Generar PDF — Project Payment Status</button>
          </div>
        </div>
      </Section>

      {/* Materiales de la obra, agrupados por hito. Sale del feed de IS-PMT
          (project_materials con milestone_id). La fecha de pedido es
          fecha de obra − lead del hito. */}
      {verCostos && (!feedProy ? (
        <Section n="4" t="Materiales por hito">
          <div className="px-3 py-4">
            {feedErr ? (
              <>
                <p className="text-xs font-semibold text-amber-900">No se pudo leer IS-PMT, así que no sabemos si este proyecto tiene materiales.</p>
                <p className="text-[11px] font-mono text-amber-700 mt-1 break-all">{feedErr}</p>
              </>
            ) : (
              <>
                <p className="text-xs text-stone-600">Esta orden de venta no está ligada a ningún proyecto de IS-PMT.</p>
                <p className="text-[11px] text-stone-500 mt-1">
                  El cruce va por <code className="font-mono">zoho_so_id</code>, y si falta, por el número de OV. Si el proyecto sí existe allá,
                  lo más probable es que no tenga capturada la orden de venta — mientras eso siga así, tampoco va a entrar al MRP aunque se calendarice.
                </p>
              </>
            )}
          </div>
        </Section>
      ) : (
        <Section n="4" t="Materiales por hito"
          r={<span className="flex items-center gap-1.5">
            {feedProy.listo_para_instalar && (
              <span title={`Ingeniería la entregó a instalación${feedProy.listo_at ? " el " + String(feedProy.listo_at).slice(0, 10) : ""}`}
                className="text-[10px] px-2 py-0.5 rounded-full font-extrabold tracking-wider border-2 bg-white"
                style={{ color: "#4d7c0f", borderColor: "#84cc16" }}>
                LISTO PARA INSTALAR
              </span>
            )}
            <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-violet-100 text-violet-800">obra {feedProy.fecha_instalacion || "—"}</span>
          </span>}>
          {(() => {
            // LO QUE LA ORDEN DE VENTA TODAVIA DEBE, leido de la OV misma.
            // cantidad − entregado, solo articulos de inventario (un renglon de
            // servicio no aparta nada). Se incluyen los SKU con 0: un 0 dice
            // «ya se entrego completo», que no es lo mismo que «no esta en la
            // orden», y el MRP tiene que poder distinguirlos.  [6-nov-2026]
            const apartadoOV = {};
            for (const l of (so.line_items || [])) {
              const esInv = String(l.item_type || "") === "inventory" || String(l.product_type || "") === "goods";
              if (!esInv) continue;
              const k = String(l.sku || "").trim().toUpperCase();
              if (!k) continue;
              apartadoOV[k] = (apartadoOV[k] || 0) + Math.max(0, (+l.quantity || 0) - (+l.quantity_delivered || 0));
            }
            // Lo que se acaba de editar se pinta encima del feed, que solo se
            // vuelve a leer al recargar. Sin esto el renglón regresaría al
            // valor viejo justo después de guardarlo.
            const grupos = bomPorHito({
              ...feedProy,
              materiales: (feedProy.materiales || []).map((x) => {
                const e = matEdit[x.id];
                return e ? { ...x, sku: e.sku, cant_disenada: e.requerido, sku_activo: e.skuActivo, sku_locked: e.skuLocked, cant_locked: e.cantLocked, locked_at: e.lockedAt } : x;
              }),
            }, feedHitos, apartadoOV);
            // Lo diseñado que NADIE subió a la orden de venta. No entra al
            // cálculo —la OV manda— pero se enseña, porque si no, el material
            // desaparece sin que nadie sepa que falta un paso.  [6-nov-2026]
            const fuera = sinOrden({
              ...feedProy,
              materiales: (feedProy.materiales || []).map((x) => {
                const e = matEdit[x.id];
                return e ? { ...x, sku: e.sku, cant_disenada: e.requerido, sku_activo: e.skuActivo, sku_locked: e.skuLocked, cant_locked: e.cantLocked, locked_at: e.lockedAt } : x;
              }),
            }, apartadoOV);
            const avisoFuera = fuera.length ? (
              <div className="mx-3 mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3">
                <p className="text-xs font-semibold text-amber-900">
                  {fuera.length} renglón(es) diseñados que la orden de venta no cubre ({nfMrp.format(fuera.reduce((s, l) => s + l.falta, 0))} pzas)
                </p>
                <p className="text-[11px] text-amber-800 mt-0.5">
                  El MRP no los compra: solo compra contra lo que la OV todavía debe.
                  Para que entren, hay que subirlos a la orden desde IS-PMT.
                  Lo que ya se entregó no aparece aquí ni en el MRP — eso no es un hueco.
                </p>
                <div className="mt-2 space-y-0.5">
                  {fuera.slice(0, 12).map((l) => (
                    <div key={l.id} className="text-[11px] text-amber-900">
                      <span className="font-medium">{l.falta}</span> · {l.descripcion}
                      <span className="opacity-60"> · {l.sku || "sin SKU"}</span>
                      <span className="opacity-60"> · {l.estadoOV === "parcial" ? `la orden solo trae ${l.planear} de ${l.requerido}` : "no está en la orden"}</span>
                    </div>
                  ))}
                  {fuera.length > 12 && (
                    <div className="text-[11px] text-amber-700 opacity-80">… y {fuera.length - 12} más</div>
                  )}
                </div>
              </div>
            ) : null;
            // [6-nov-2026] Este mensaje decía que el MRP jala los equipos de la
            // orden de venta como provisional. Dejó de ser cierto el 30-sep,
            // cuando un refactor borró ese respaldo, y siguió cinco semanas
            // prometiendo algo que la app ya no hacía.
            if (!grupos.length) return (
              <>
                <p className="px-3 py-4 text-xs text-stone-400">
                  Esta obra no tiene material dado de alta en la orden de venta, así que el MRP
                  no pide nada para ella. En cuanto ingeniería lo suba a la OV desde IS-PMT,
                  aparece aquí.
                </p>
                {avisoFuera}
              </>
            );
            const hoyISO = hoy();
            return (
              <div className="p-3 space-y-3">
                {avisoFuera}
                {grupos.map((g) => {
                  const tarde = g.fechaCompra && g.fechaCompra < hoyISO;
                  return (
                    <div key={g.hito}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
                        {/* `encabezado`, no `nombre`: esta lista mezcla
                            sistemas, y SOLAR:3 y GEN:3 se llaman los dos
                            "Instalación general". Con `nombre` dos hitos
                            distintos se verían idénticos — el mismo error que la
                            clave compuesta evita en los datos, reaparecido en
                            la pantalla. La etiqueta completa la manda IS-PMT;
                            aquí no se arma a mano. */}
                        <p className="text-[10px] uppercase tracking-widest text-stone-500">
                          <span className="text-violet-700 font-semibold">{g.meta?.encabezado || g.meta?.nombre}</span>
                          {" · "}Hito {g.hito}
                        </p>
                        <p className="text-[10px] font-mono text-stone-500">
                          {nfMrp.format(g.piezas)} pzas{g.disenado !== g.piezas ? <span className="text-stone-400"> de {nfMrp.format(g.disenado)} diseñadas</span> : null} · pedir antes de <b className={tarde ? "text-red-700" : "text-stone-700"}>{g.fechaCompra || "—"}</b>
                          <span className="text-stone-400"> (lead {g.lead} d)</span>
                        </p>
                      </div>
                      <table className="w-full text-xs">
                        <tbody>
                          {g.materiales.map((m, i) => (
                            <FilaMaterial key={m.id || (m.sku || "") + i} m={m} projectId={feedProy.id}
                              onGuardado={(id, v) => { setMatEdit((p) => ({ ...p, [id]: v })); setAviso({ t: "ok", m: `Guardado en IS-PMT: ${v.sku} · ${nfMrp.format(v.requerido)}` }); }} />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </Section>
      ))}

      {verCostos && (
      <Section n="5" t="Control Presupuestal" r={<span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${utilidad >= 0 ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}`}>Utilidad ${mx0(utilidad)} · {margen.toFixed(1)}%</span>}>
        <div className="p-4 space-y-4">
          {/* Ingreso vs costo vs utilidad */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Contratado (sin IVA)</p><p className="text-sm font-semibold font-mono">${mx0(ingresoBase)}</p></div>
            <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Costo total (est.)</p><p className="text-sm font-semibold font-mono">${mx0(totalCostos)}</p></div>
            <div className={`rounded-lg p-3 ${utilidad >= 0 ? "bg-emerald-50" : "bg-red-50"}`}><p className={`text-[10px] uppercase tracking-widest ${utilidad >= 0 ? "text-emerald-700" : "text-red-700"}`}>Utilidad estimada</p><p className={`text-sm font-semibold font-mono ${utilidad >= 0 ? "text-emerald-800" : "text-red-700"}`}>${mx0(utilidad)}</p></div>
            <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Margen</p><p className="text-sm font-semibold font-mono">{margen.toFixed(1)}%</p></div>
          </div>

          {/* Equipo y materiales entregados desde almacén (AUTO, de Zoho) */}
          <div className="border border-stone-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-stone-50 flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase tracking-widest text-stone-500">Equipo y materiales entregados desde almacén · de Zoho, a costo</span>
              <span className="text-[10px] font-mono text-stone-400">{avanceEntrega.toFixed(0)}% entregado</span>
            </div>
            <div className="grid grid-cols-3 divide-x divide-stone-100">
              <div className="p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Ordenado (OV)</p><p className="text-sm font-semibold font-mono">${mx0(ordenadoGoods)}</p></div>
              <div className="p-3"><p className="text-[10px] uppercase tracking-widest text-emerald-700">Entregado a la fecha</p><p className="text-sm font-semibold font-mono text-emerald-800">${mx0(entregadoGoods)}</p></div>
              <div className="p-3"><p className="text-[10px] uppercase tracking-widest text-amber-700">Pendiente por entregar</p><p className="text-sm font-semibold font-mono text-amber-800">${mx0(pendienteGoods)}</p></div>
            </div>
            {goodsLines.length > 0 && (
              <div className="px-3 pt-2 pb-1 border-t border-stone-100">
                <button onClick={() => setVerEntrega((v) => !v)} className="text-xs font-medium text-emerald-700 hover:text-emerald-800">
                  {verEntrega ? "▾ Ocultar detalle de lo entregado" : "▸ Mostrar detalle de lo entregado"}
                </button>
                {verEntrega && (
                  <div className="mt-2 overflow-x-auto border border-stone-200 rounded-lg">
                    <table className="w-full text-xs min-w-[620px]">
                      <thead className="bg-stone-50 border-b border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500">
                        <th className="text-left px-3 py-2">SKU</th><th className="text-left px-3 py-2">Descripción</th><th className="text-right px-3 py-2">Entregado</th><th className="text-right px-3 py-2">Costo unit.</th><th className="text-right px-3 py-2">Subtotal</th>
                      </tr></thead>
                      <tbody>
                        {goodsLines.filter((l) => (+l.quantity_delivered || 0) > 0).length === 0
                          ? <tr><td colSpan="5" className="text-center text-stone-400 py-4">Aún no se ha entregado equipo/material a este proyecto.</td></tr>
                          : goodsLines.filter((l) => (+l.quantity_delivered || 0) > 0).map((l, i) => {
                              const q = +l.quantity_delivered || 0, cu = costoUnit(l), sinCat = !(cat[l.sku] && +cat[l.sku].costoVigente > 0);
                              return (
                                <tr key={l.line_item_id || i} className="border-b border-stone-100">
                                  <td className="px-3 py-1.5 font-mono">{l.sku}</td>
                                  <td className="px-3 py-1.5">{l.name}{sinCat ? <span className="text-amber-600 text-[10px]"> · precio OV</span> : null}</td>
                                  <td className="px-3 py-1.5 text-right font-mono">{q}{(+l.quantity || 0) > q ? <span className="text-stone-400"> / {l.quantity}</span> : null}</td>
                                  <td className="px-3 py-1.5 text-right font-mono">${mx(cu)}</td>
                                  <td className="px-3 py-1.5 text-right font-mono">${mx(q * cu)}</td>
                                </tr>
                              );
                            })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
            <p className="px-3 pb-2 pt-1 text-[11px] text-stone-400">Costo = <b>costo promedio del SKU</b> (de tu módulo de Costos) × cantidad, convertido a la moneda de la OV. {skusConCosto}/{goodsLines.length} SKU con costo en catálogo; los que faltan usan el precio de la OV como respaldo. En proyectos <b>abiertos</b>, "entregado" = lo surtido de almacén hasta hoy; en <b>cerrados</b>, el total depurado. La utilidad estimada usa el <b>ordenado</b>.</p>
          </div>

          {/* Costos y compras del proyecto */}
          <div className="border border-stone-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-stone-50 text-[10px] uppercase tracking-widest text-stone-500">Otros costos (manual) · fletes, viáticos, herramienta, extras — sin IVA</div>
            <div className="overflow-x-auto"><table className="w-full text-xs min-w-[560px]">
              <thead className="bg-stone-50 border-y border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500"><th className="text-left px-3 py-2">Fecha</th><th className="text-left px-3 py-2">Tipo</th><th className="text-left px-3 py-2">Concepto</th><th className="text-right px-3 py-2">Monto</th><th></th></tr></thead>
              <tbody>{costos.length === 0 ? <tr><td colSpan="5" className="text-center text-stone-400 py-4">Sin otros costos. Agrégalos abajo.</td></tr> : costos.map((c) => (
                <tr key={c.id} className="border-b border-stone-100"><td className="px-3 py-1.5">{c.fecha}</td><td className="px-3 py-1.5">{c.tipo}</td><td className="px-3 py-1.5">{c.concepto}</td><td className="px-3 py-1.5 text-right font-mono">${mx(c.monto)}</td><td className="px-2"><button onClick={() => quitarCosto(c.id)} className="text-stone-400 hover:text-red-600">×</button></td></tr>
              ))}
              </tbody>
              {costos.length > 0 && (
                <tfoot className="border-t-2 border-stone-300">
                  {tiposCosto.length > 1 && tiposCosto.map(([t, monto]) => (
                    <tr key={t} className="text-stone-600">
                      <td className="px-3 py-1" colSpan={2}></td>
                      <td className="px-3 py-1 text-right text-[11px]">{t}</td>
                      <td className="px-3 py-1 text-right font-mono">${mx(monto)}</td>
                      <td></td>
                    </tr>
                  ))}
                  <tr className="bg-stone-50 font-semibold">
                    <td className="px-3 py-2" colSpan={2}></td>
                    <td className="px-3 py-2 text-right text-[10px] uppercase tracking-widest text-stone-500">
                      Total · {costos.length} {costos.length === 1 ? "cargo" : "cargos"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-sm">${mx(manualCostos)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              )}
            </table></div>
            <div className="p-3 border-t border-stone-200 grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
              <div><Lbl>Fecha</Lbl><input type="date" className={inp} value={nuevoCosto.fecha} onChange={(e) => setNuevoCosto({ ...nuevoCosto, fecha: e.target.value })} /></div>
              <div><Lbl>Tipo</Lbl><select className={inp} value={nuevoCosto.tipo} onChange={(e) => setNuevoCosto({ ...nuevoCosto, tipo: e.target.value })}>{["Flete", "Viáticos", "Herramienta", "Material extra", "Equipo extra", "Otro"].map((t) => <option key={t}>{t}</option>)}</select></div>
              <div><Lbl>Concepto</Lbl><input className={inp} value={nuevoCosto.concepto} onChange={(e) => setNuevoCosto({ ...nuevoCosto, concepto: e.target.value })} /></div>
              <div><Lbl>Monto (sin IVA)</Lbl><input type="number" step="0.01" className={inp + " font-mono"} value={nuevoCosto.monto} onChange={(e) => setNuevoCosto({ ...nuevoCosto, monto: e.target.value })} /></div>
              <button onClick={agregarCosto} className="px-3 py-2 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800">+ Agregar costo</button>
            </div>
          </div>

          {/* Mano de obra */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
            <div><Lbl>Días totales de mano de obra</Lbl><input type="number" step="1" className={inp + " font-mono"} value={obra.dias} onChange={(e) => setObra({ dias: e.target.value })} /></div>
            <div><Lbl>Costo operativo por día</Lbl><input type="number" step="0.01" className={inp + " font-mono"} value={obra.costoDia} onChange={(e) => setObra({ costoDia: e.target.value })} /></div>
            <div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">Costo mano de obra</p><p className="text-sm font-semibold font-mono">${mx0(costoObra)}</p></div>
          </div>

          <p className="text-[11px] text-stone-400"><b>Utilidad estimada = Contratado (sin IVA) − equipo/materiales (ordenado, de Zoho) − otros costos − mano de obra.</b> El equipo/material se jala automático de la OV; tú capturas los otros costos y la mano de obra. Próximamente: días de obra automáticos desde IS-PMT (días en sitio × costo operativo de personal/supervisión).</p>
        </div>
      </Section>
      )}
    </div>
  );
}

function Importaciones({ pedimentos, savePedimentos, catalogo, saveCatalogo, fletes, saveFletes, setAviso }) {
  const [modo, setModo] = useState("lista"); // lista | nueva | fletes | ped:<id>
  if (modo === "nueva")
    return <NuevaImportacion {...{ fletes, catalogo, pedimentos, onCancel: () => setModo("lista"), onSave: (p) => { savePedimentos([p, ...pedimentos]); setModo("lista"); setAviso({ t: "ok", m: `Pedimento ${p.numero} guardado como provisional.` }); } }} />;
  if (modo.startsWith("editar:")) {
    const pe = pedimentos.find((p) => p.id === modo.slice(7));
    if (pe) return <NuevaImportacion {...{ fletes, catalogo, pedimentos, pedInicial: pe, onCancel: () => setModo("ped:" + pe.id), onSave: (p) => { savePedimentos(pedimentos.map((x) => (x.id === p.id ? p : x))); setModo("ped:" + p.id); setAviso({ t: "ok", m: `Importación ${p.numero} actualizada.` }); } }} />;
  }
  if (modo === "fletes")
    return (
      <div className="space-y-4">
        <button onClick={() => setModo("lista")} className="text-xs text-stone-500 hover:text-stone-800">← Volver a pedimentos</button>
        <Fletes fletes={fletes} saveFletes={saveFletes} />
      </div>
    );

  const ped = modo.startsWith("ped:") ? pedimentos.find((p) => p.id === modo.slice(4)) : null;
  if (ped)
    return <DetallePedimento {...{ ped, catalogo, saveCatalogo, pedimentos, savePedimentos, setAviso, onBack: () => setModo("lista"), onEdit: () => setModo("editar:" + ped.id) }} />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Pedimentos</h2>
        <div className="flex gap-2">
          <button onClick={() => setModo("fletes")} className="px-3 py-2 border border-stone-300 text-stone-600 text-xs font-medium rounded hover:bg-stone-50">Proveedores de flete</button>
          <button onClick={() => setModo("nueva")} className="px-3 py-2 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800">+ Nueva importación</button>
        </div>
      </div>
      {pedimentos.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-lg p-10 text-center text-sm text-stone-500">Aún no hay pedimentos capturados.</div>
      ) : (
        <div className="space-y-2">
          {pedimentos.map((p) => {
            const st = estadoPedimento(p);
            return (
              <button key={p.id} onClick={() => setModo("ped:" + p.id)} className="w-full bg-white border border-stone-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:border-stone-400 text-left">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-semibold">{fmtPedimento(p.numero)}</span>
                  <span className="text-xs text-stone-500">{p.fecha}</span>
                  <EstadoBadge estado={st} />
                </div>
                <span className="font-mono text-xs text-stone-600">{p.partidas.length} partida{p.partidas.length > 1 ? "s" : ""} · TC {p.tc}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function estadoPedimento(p) {
  if (p.cerrado) return "cerrado";
  const inc = p.incrementables.filter((i) => i.monto > 0 || i.metodo === "manual");
  const todosFinal = inc.length > 0 && inc.every((i) => i.estadoDoc === "final");
  if (todosFinal) return "listo";
  const algunoFinal = inc.some((i) => i.estadoDoc === "final" || i.estadoDoc === "cotizacion");
  return algunoFinal ? "conciliacion" : "provisional";
}

function EstadoBadge({ estado }) {
  const map = {
    provisional: ["Provisional", "bg-amber-100 text-amber-800"],
    conciliacion: ["En conciliación", "bg-blue-100 text-blue-800"],
    listo: ["Listo para cerrar", "bg-teal-100 text-teal-800"],
    cerrado: ["Cerrado", "bg-stone-200 text-stone-700"],
  };
  const [t, c] = map[estado] || map.provisional;
  return <span className={`px-2 py-0.5 text-[10px] rounded font-medium ${c}`}>{t}</span>;
}

/* ---------- Motor de prorrateo ---------- */
function prorratear(partidas, incrementables, tc) {
  const ls = partidas.filter((p) => p.sku.trim() && +p.cantidad > 0).map((p) => {
    const cant = +p.cantidad || 0, fobU = +p.fobUnit || 0;
    // `pesoPartida` son los kilos totales de la partida, como los imprime el
    // pedimento. `pesoKg` (unitario) es la forma vieja: se respeta para no
    // descuadrar las importaciones ya capturadas.
    const peso = (+p.pesoPartida || 0) || ((+p.pesoKg || 0) * cant);
    return { ...p, cant, fobMXN: cant * fobU * tc, pesoTotal: peso };
  });
  const totV = ls.reduce((a, b) => a + b.fobMXN, 0), totP = ls.reduce((a, b) => a + b.pesoTotal, 0), totC = ls.reduce((a, b) => a + b.cant, 0);
  const asg = {}; ls.forEach((l) => (asg[l.id] = {}));
  let noCap = 0;
  incrementables.forEach((c) => {
    const bruto = +c.monto || 0;
    if (!bruto && c.metodo !== "manual") return;
    const mMXN = c.moneda === "USD" ? bruto * tc : bruto;
    if (!c.capitaliza) { noCap += mMXN; return; }
    if (c.metodo === "manual") { ls.forEach((l) => { const v = +(c.manual?.[l.id]) || 0; if (v) asg[l.id][c.concepto] = (asg[l.id][c.concepto] || 0) + v; }); return; }
    const base = c.metodo === "valor" ? totV : c.metodo === "peso" ? totP : c.metodo === "cantidad" ? totC : ls.length;
    if (!base) return;
    ls.forEach((l) => {
      const parte = c.metodo === "valor" ? l.fobMXN : c.metodo === "peso" ? l.pesoTotal : c.metodo === "cantidad" ? l.cant : 1;
      const v = (mMXN * parte) / base; if (v) asg[l.id][c.concepto] = (asg[l.id][c.concepto] || 0) + v;
    });
  });
  const lineas = ls.map((l) => {
    const incr = Object.values(asg[l.id]).reduce((a, b) => a + b, 0), total = l.fobMXN + incr;
    return { ...l, asig: asg[l.id], incr, total, unit: l.cant ? total / l.cant : 0 };
  });
  return { lineas, totV, totP, totC, noCap };
}

/* ---------- Nueva importación ---------- */
// Buscador de SKU con autocompletado: filtra por SKU o descripción y muestra SKU · descripción · precio
function SkuPicker({ value, onChange, catalogo, inp }) {
  const [q, setQ] = useState(value || "");
  const [open, setOpen] = useState(false);
  useEffect(() => { setQ(value || ""); }, [value]);
  const ql = q.trim().toLowerCase();
  const matches = ql
    ? Object.entries(catalogo).filter(([sku, a]) => sku.toLowerCase().includes(ql) || (a.descripcion || "").toLowerCase().includes(ql)).slice(0, 15)
    : [];
  return (
    <div className="relative max-w-[420px]">
      <input value={q} onChange={(e) => { const v = e.target.value.toUpperCase(); setQ(v); setOpen(true); onChange(v); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 180)}
        className={inp + " font-mono"} placeholder="Escribe SKU o descripción…" />
      {open && matches.length > 0 && (
        <div className="absolute z-20 mt-1 w-full max-h-60 overflow-y-auto bg-white border border-stone-300 rounded-lg shadow-lg">
          {matches.map(([sku, a]) => (
            <button key={sku} onMouseDown={(e) => { e.preventDefault(); onChange(sku); setQ(sku); setOpen(false); }}
              className="block w-full text-left px-3 py-1.5 hover:bg-teal-50 text-xs border-b border-stone-100 last:border-0">
              <span className="font-mono font-semibold">{sku}</span>
              <span className="text-stone-500"> · {a.descripcion}</span>
              <span className="text-stone-700 font-mono"> · ${mx0(a.costoVigente)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Vista de prorrateo detallado por SKU (formato del Excel del equipo) + exporte CSV
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function ProrrateoDetalle({ pedNumero, lineas, incs, tc, catalogo, setPartidas, proyecto = "MATERIAL PARA PROYECTOS" }) {
  const cols = incs.filter((c) => c.capitaliza && c.concepto).map((c) => c.concepto);
  const abrev = (c) => c.replace(/Flete internacional origen → San Diego/i, "FLETE CA-SD").replace(/Cruce San Diego → Tijuana/i, "CRUCE SD-TJ").replace(/Flete Tijuana → Los Cabos/i, "FLETE TJ-CSL").replace(/Cuenta de Gastos Americana \(ICC\)/i, "OTROS INCREM").replace(/Honorarios \+ servicios agente/i, "HON ADU").replace(/Prevalidación/i, "PRV").replace(/de importación/i, "");
  const rows = lineas.map((l) => {
    const fobUSD = (+l.fobUnit || 0) * l.cant;
    const cslUSD = tc ? l.unit / tc : 0;
    return { l, fobUSD, cslMXN: l.unit, cslUSD, difUSD: cslUSD - (+l.fobUnit || 0), pct: (+l.fobUnit || 0) ? (cslUSD - (+l.fobUnit || 0)) / (+l.fobUnit || 0) : 0 };
  });
  const exportar = () => {
    const head = ["NO. ORDEN", "CANT", "SKU", "ARTICULO", "EXW USD", "FOB USD", "IMPORTE MXN", ...cols.map(abrev), "TOTAL MXN", "COSTO CSL MXN", "COSTO CSL USD", "DIFERENCIA USD", "%", "PROYECTO"];
    const out = [head.map(csvCell).join(",")];
    rows.forEach(({ l, fobUSD, cslMXN, cslUSD, difUSD, pct }) => {
      out.push([l.oc || "", l.cant, l.sku, catalogo[l.sku]?.descripcion || l.desc, (+l.fobUnit || 0).toFixed(2), fobUSD.toFixed(2), l.fobMXN.toFixed(2), ...cols.map((c) => (l.asig[c] || 0).toFixed(2)), l.total.toFixed(2), cslMXN.toFixed(2), cslUSD.toFixed(2), difUSD.toFixed(2), (pct * 100).toFixed(2) + "%", proyecto].map(csvCell).join(","));
    });
    const blob = new Blob(["﻿" + out.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `Prorrateo ${pedNumero || "pedimento"}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  if (!lineas.length) return <p className="p-4 text-xs text-stone-500">Asigna SKU y cantidades a las partidas para ver el prorrateo detallado.</p>;
  const th = "px-2 py-1.5 text-[10px] uppercase tracking-wide text-stone-500 whitespace-nowrap";
  const td = "px-2 py-1 font-mono text-right whitespace-nowrap";
  return (
    <div>
      <div className="flex items-center justify-between px-3 py-2">
        <p className="text-[11px] text-stone-500">Costo landed prorrateado por SKU (por valor FOB). El IVA no capitaliza. Edita la OC de cada renglón.</p>
        <button onClick={exportar} className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800">Exportar CSV</button>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-[1100px] w-full text-xs">
          <thead className="bg-stone-50 border-y border-stone-200"><tr>
            <th className={th + " text-left"}>OC</th><th className={th + " text-right"}>Cant</th><th className={th + " text-left"}>SKU</th><th className={th + " text-left"}>Artículo</th>
            <th className={th + " text-right"}>EXW USD</th><th className={th + " text-right"}>FOB USD</th><th className={th + " text-right"}>Importe MXN</th>
            {cols.map((c) => <th key={c} className={th + " text-right"}>{abrev(c)}</th>)}
            <th className={th + " text-right"}>Total MXN</th><th className={th + " text-right bg-teal-50"}>CSL MXN</th><th className={th + " text-right bg-teal-50"}>CSL USD</th><th className={th + " text-right"}>Dif USD</th><th className={th + " text-right"}>%</th>
          </tr></thead>
          <tbody>
            {rows.map(({ l, fobUSD, cslMXN, cslUSD, difUSD, pct }) => (
              <tr key={l.id} className="border-b border-stone-100">
                <td className="px-2 py-1 w-20"><input value={l.oc || ""} onChange={(e) => setPartidas((s) => s.map((x) => (x.id === l.id ? { ...x, oc: e.target.value } : x)))} className="w-16 px-1 py-0.5 text-xs font-mono border border-stone-200 rounded" placeholder="—" /></td>
                <td className={td}>{l.cant}</td>
                <td className="px-2 py-1 font-mono text-left">{l.sku}</td>
                <td className="px-2 py-1 text-left text-stone-600 max-w-[220px] truncate">{catalogo[l.sku]?.descripcion || l.desc}</td>
                <td className={td}>{mx(+l.fobUnit || 0)}</td>
                <td className={td}>{mx(fobUSD)}</td>
                <td className={td}>{mx0(l.fobMXN)}</td>
                {cols.map((c) => <td key={c} className={td + " text-stone-500"}>{mx0(l.asig[c] || 0)}</td>)}
                <td className={td + " font-semibold"}>{mx0(l.total)}</td>
                <td className={td + " bg-teal-50/50 font-semibold"}>{mx0(cslMXN)}</td>
                <td className={td + " bg-teal-50/50"}>{mx(cslUSD)}</td>
                <td className={td + " text-stone-500"}>{mx(difUSD)}</td>
                <td className={td + " text-stone-500"}>{(pct * 100).toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Llave del borrador de una importacion nueva.
//
// Capturar un pedimento son ocho o diez partidas tecleadas a mano. Perderlas
// porque falta un SKU en el catalogo, porque se recargo la pagina o porque hubo
// que desplegar un arreglo a media captura no es un accidente: es la aplicacion
// castigando a quien la usa. Se guarda solo cada pocos segundos.
//
// Los PDF NO se guardan: son megas de base64 y volver a arrastrarlos cuesta un
// segundo. Lo caro de reponer es lo tecleado, y eso es lo que se respalda; se
// guardan los NOMBRES de los archivos para saber cuales volver a soltar.
// EL NUMERO DE PEDIMENTO: QUINCE DIGITOS, SIEMPRE LOS MISMOS.  [19-nov-2026]
//
// El SAT lo imprime en cuatro bloques —ano, aduana, patente, consecutivo— y
// cada quien lo teclea o lo extrae como le toca. En la base quedaron los cinco
// de las dos formas: «26 40 3965 6004109» con espacios y «264039656002798»
// pegado. Jesus lo noto antes que nadie: «porque algunos vienen pegados y
// otros separados?». Era eso, nada mas — pero no es inocente, porque mientras
// el numero sea una cadena libre, dos capturas del MISMO pedimento no se
// parecen entre si y el duplicado pasa de largo.
//
// Y uno de los cinco trae DIECISIETE digitos (26403965006004655): la
// extraccion le metio dos ceros de mas. Por eso la longitud se avisa pero no
// se bloquea: el numero es lo que diga el papel, y un aviso que impida guardar
// obliga a inventar un numero para poder avanzar.
const digitosPed = (s) => String(s || "").replace(/\D/g, "");
const fmtPedimento = (s) => {
  const d = digitosPed(s);
  return d.length === 15 ? `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 8)} ${d.slice(8)}` : String(s || "").trim();
};
// Dos pedimentos son el mismo si sus digitos coinciden, aunque uno vaya con
// espacios y el otro pegado.
const mismoPedimento = (a, b) => {
  const x = digitosPed(a), y = digitosPed(b);
  return !!x && x === y;
};

/* ---------------------------------------------------------------------------
   UN IGI CAPTURADO CONTRA PARTIDAS QUE YA NO EXISTEN. [20-nov-2026]

   El IGI es el unico incrementable que se captura partida por partida: el
   prorrateo lo lee de `c.manual[idDeLaPartida]`. Si las partidas se rearman
   (se vuelve a desglosar la factura, se borra y se recaptura un renglon), los
   ids cambian y el mapa se queda apuntando a ids muertos.

   Paso en el 6004655: el IGI estaba capturado contra `aud6wr8` y `k7vvoqx`, y
   la partida viva era `q2e3my5`. En la pantalla el IGI se veia capturado y en
   el resumen se veia sumado, pero el prorrateo le asignaba CERO: 1,527.50 por
   panel en vez de 1,731.50. Son 176,253 pesos repartidos en 864 paneles que se
   habrian perdido al cerrar, sin un solo campo en rojo.

   Otra vez lo mismo de siempre: la pantalla se ve igual de llena con el dinero
   anclado que con el dinero huerfano. Esto lo hace visible.
--------------------------------------------------------------------------- */
const manualHuerfano = (c, lineas) => {
  if (!c || c.metodo !== "manual") return { monto: 0, ids: [] };
  const vivos = new Set((lineas || []).map((l) => l.id));
  const ids = Object.keys(c.manual || {}).filter((k) => !vivos.has(k) && (+c.manual[k] || 0) > 0);
  return { monto: ids.reduce((a, k) => a + (+c.manual[k] || 0), 0), ids };
};
// Lo que SI se esta prorrateando de un manual: solo lo anclado a una partida viva.
const manualVivo = (c, lineas) => {
  if (!c || c.metodo !== "manual") return 0;
  const vivos = new Set((lineas || []).map((l) => l.id));
  return Object.entries(c.manual || {}).reduce((a, [k, v]) => a + (vivos.has(k) ? (+v || 0) : 0), 0);
};

/* ---------------------------------------------------------------------------
   PRECIO POR WATT. [20-nov-2026]

   Fran: «agrega al resumen de la importacion el precio por watt tomando el
   precio final del panel entre su potencia». Es el numero con el que se
   compara el mercado — nadie cotiza paneles por pieza.

   La potencia no existe como campo en ningun lado: viene escrita en el nombre
   del articulo («PANEL SOLAR SUNPOWER PERFORMANCE P7 460W») y a veces en la
   descripcion de la factura del proveedor («Monocrystalline module 460W»). De
   ahi se lee. Si no se puede leer, NO se inventa y no sale el renglon: mejor
   que falte el dato que un $/W calculado contra una potencia adivinada.

   El filtro de modulo es a proposito mas estrecho que la categoria "Panel" del
   catalogo, que trae revuelto todo lo que dice "panel": combinadores
   fotovoltaicos, disyuntores de montaje en panel y estructuras para N paneles.
--------------------------------------------------------------------------- */
const ES_MODULO = /panel\s+solar|m[o\u00f3]dulo\s+(?:solar|fotovolt|monocrist)|monocrystalline\s+module|photovoltaic\s+module|pv\s+module|solar\s+panel/i;
const wattsDeTexto = (t) => {
  const m = String(t || "").match(/(\d{3,4})\s*w(?:p|att)?\b/i);
  const w = m ? +m[1] : 0;
  return w >= 100 && w <= 1200 ? w : 0;
};
// textos en orden de confianza: primero el nombre del catalogo, luego el de la factura.
const potenciaModulo = (...textos) => {
  const t = textos.filter(Boolean).join(" \u00b7 ");
  if (!ES_MODULO.test(t)) return 0;
  for (const x of textos) { const w = wattsDeTexto(x); if (w) return w; }
  return 0;
};
const wDeLinea = (l, catalogo) => potenciaModulo(catalogo?.[String(l.sku || "").trim().toUpperCase()]?.descripcion, l.desc, l.sku);

/* ---------------------------------------------------------------------------
   EL PEDIMENTO TRAE SU PROPIO CHECKSUM. [20-nov-2026]

   El IVA de importacion declarado ES el 16% de (equipos FOB en pesos + flete
   internacional + DTA + ICC + IGI). No es una aproximacion: cuadra en los cinco
   pedimentos cerrados con diferencias de 0.01, 0.37, 0.42, 1.43 y 12.52 pesos.

   Eso vuelve al IVA un testigo. Si lo capturado no da el IVA del papel, falta
   (o sobra) base — y la diferencia entre 0.16 dice CUANTO. Asi se comprobo que
   el IGI huerfano del 6003534 si se habia pagado, sin abrir el PDF: el IVA
   declarado pedia 42,354 de base que no estaban en ninguna partida.

   Sirve para lo que el aviso de huerfano no alcanza: cuando el IGI de plano no
   se capturo, no hay nada huerfano que delatarlo. El unico que sabe es el IVA.

   El flete de cruce San Diego-Tijuana NO entra: no es incrementable declarado,
   es flete en territorio ajeno que cobra el agente. Los honorarios y el flete
   nacional tampoco. Se comprobo despejando los cinco.
--------------------------------------------------------------------------- */
const CHK_TASA = 0.16;
const checksumIva = (lineas, incs, tc) => {
  const t = +tc || 0;
  const ls = lineas || [], cs = incs || [];
  const mxn = (c) => {
    if (!c) return 0;
    if (c.metodo === "manual") return manualVivo(c, ls);
    const v = +c.monto || 0;
    return c.moneda === "USD" ? v * t : v;
  };
  const busca = (re) => cs.find((c) => re.test(String(c.concepto || "")));
  const iva = busca(/iva/i);
  const fob = ls.reduce((a, l) => a + (+l.fobUnit || 0) * (+l.cant || 0), 0) * t;
  const declarado = mxn(iva);
  if (!t || !(fob > 0) || !(declarado > 0)) return null;
  const partes = [
    ["equipos (FOB)", fob],
    ["flete internacional", mxn(busca(/internacional/i))],
    ["DTA", mxn(busca(/\bdta\b/i))],
    ["ICC", mxn(busca(/icc|gastos americana/i))],
    ["IGI", mxn(busca(/igi/i))],
  ];
  const base = partes.reduce((a, [, v]) => a + v, 0);
  const esperado = base * CHK_TASA;
  const dif = declarado - esperado;
  // La tolerancia cubre el redondeo del pedimento (el peor de los cinco fue
  // 12.52 pesos sobre un IVA de 55,584) sin tapar un concepto faltante, que
  // nunca es de centavos.
  const tol = Math.max(100, declarado * 0.0025);
  return { base, esperado, declarado, dif, falta: dif / CHK_TASA, cuadra: Math.abs(dif) <= tol, partes };
};

function BandaChecksum({ lineas, incs, tc }) {
  const chk = checksumIva(lineas, incs, tc);
  if (!chk) return null;
  const faltan = chk.falta > 0;
  return (
    <div className={`text-[11px] rounded p-2 border ${chk.cuadra ? "bg-teal-50 border-teal-300 text-teal-900" : "bg-red-50 border-red-300 text-red-800"}`}>
      {chk.cuadra ? (
        <>✓ <strong>El IVA cuadra.</strong> El 16% de ${mx0(chk.base)} (equipos FOB + flete internacional + DTA + ICC + IGI) son ${mx0(chk.esperado)}, y el papel declara ${mx0(chk.declarado)}. Lo capturado concuerda con lo que se pagó en la aduana.</>
      ) : (
        <>⚠ <strong>El IVA no cuadra.</strong> El papel declara <strong>${mx0(chk.declarado)}</strong> y con lo capturado deberían salir ${mx0(chk.esperado)} (16% de ${mx0(chk.base)}).
          {faltan
            ? <> Faltan <strong>${mx0(chk.falta)}</strong> de base por capturar — casi siempre es el <strong>IGI</strong>, o un IGI que quedó huérfano.</>
            : <> Hay <strong>${mx0(-chk.falta)}</strong> de base de más: algo está capturado dos veces o no debería entrar.</>}
          {" "}Revísalo contra el cuadro de liquidación antes de cerrar.</>
      )}
    </div>
  );
}

/* Precio por watt. Mismo cuadro en el resumen de la captura y en el detalle. */
function PrecioPorWatt({ lineas, catalogo, tc }) {
  const mods = (lineas || []).map((l) => ({ l, w: wDeLinea(l, catalogo) })).filter((x) => x.w > 0);
  if (!mods.length) return null;
  const wTot = mods.reduce((a, x) => a + x.w * x.l.cant, 0);
  const mxnMods = mods.reduce((a, x) => a + x.l.total, 0);
  const t = +tc || 0;
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">Precio por watt · aterrizado del módulo entre su potencia</p>
      <p className="text-sm font-semibold font-mono mb-1">{mx(wTot / 1000)} kWp · ${(mxnMods / wTot).toFixed(2)} MXN/W{t ? ` · $${(mxnMods / wTot / t).toFixed(3)} USD/W` : ""}</p>
      <table className="w-full text-xs">
        <thead><tr className="text-[10px] uppercase tracking-widest text-stone-400 text-left"><th className="py-1">SKU</th><th className="text-right">Potencia</th><th className="text-right">Pzas</th><th className="text-right">Landed c/u</th><th className="text-right">$/W MXN</th><th className="text-right">$/W USD</th></tr></thead>
        <tbody>
          {mods.map((x) => (
            <tr key={x.l.id} className="border-b border-stone-100">
              <td className="py-1 font-mono">{x.l.sku}</td>
              <td className="text-right font-mono">{x.w} W</td>
              <td className="text-right font-mono">{mx0(x.l.cant)}</td>
              <td className="text-right font-mono">${mx(x.l.unit)}</td>
              <td className="text-right font-mono font-semibold">${(x.l.unit / x.w).toFixed(2)}</td>
              <td className="text-right font-mono">{t ? "$" + (x.l.unit / x.w / t).toFixed(3) : "—"}</td>
            </tr>
          ))}
          {mods.length > 1 && (
            <tr className="border-t-2 border-stone-200 font-semibold">
              <td className="py-1.5">Promedio del embarque</td>
              <td className="text-right font-mono">{mx0(wTot / 1000)} kWp</td>
              <td className="text-right font-mono">{mx0(mods.reduce((a, x) => a + x.l.cant, 0))}</td>
              <td className="text-right font-mono">—</td>
              <td className="text-right font-mono">${(mxnMods / wTot).toFixed(2)}</td>
              <td className="text-right font-mono">{t ? "$" + (mxnMods / wTot / t).toFixed(3) : "—"}</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="mt-1 text-[10px] text-stone-400">La potencia se lee del nombre del artículo o de la descripción de la factura. Si un módulo no la trae escrita, no aparece aquí.</p>
    </div>
  );
}

const BORRADOR_IMP = "iso3-importacion-borrador";

function NuevaImportacion({ fletes, catalogo, onCancel, onSave, pedInicial, pedimentos = [] }) {
  const editando = !!pedInicial;
  const [ped, setPed] = useState(pedInicial ? { numero: pedInicial.numero || "", fecha: pedInicial.fecha || hoy(), tc: String(pedInicial.tc || ""), proveedorExt: pedInicial.proveedorExt || "", ocZoho: pedInicial.ocZoho || "" } : { numero: "", fecha: hoy(), tc: "", proveedorExt: "", ocZoho: "" });
  const [partidas, setPartidas] = useState(pedInicial?.partidas?.length ? pedInicial.partidas.map((p) => ({ id: uid(), oc: p.oc || "", factura: p.factura || "", sku: p.sku || "", desc: p.desc || "", categoria: p.categoria || "Batería", cantidad: p.cantidad || "", fobUnit: p.fobUnit || "", pesoKg: p.pesoKg || "", pesoPartida: p.pesoPartida || "" })) : [{ id: uid(), oc: "", sku: "", desc: "", categoria: "Batería", cantidad: "", fobUnit: "", pesoPartida: "" }]);
  const [incs, setIncs] = useState(() => pedInicial?.incrementables?.length ? pedInicial.incrementables.map((i) => ({ ...i, id: uid(), manual: i.manual || {} })) : [
    ...fletes.filter((f) => f.incrementable).map((f) => ({ id: uid(), concepto: f.tramo, proveedor: f.proveedor, monto: f.tarifa, moneda: f.moneda, metodo: "valor", capitaliza: true, estadoDoc: f.tarifa ? "estimado" : "estimado", manual: {} })),
    ...CONCEPTOS_FIJOS.map((c) => ({ id: uid(), ...c, monto: "", estadoDoc: "estimado", manual: {} })),
    ...fletes.filter((f) => !f.incrementable).map((f) => ({ id: uid(), concepto: f.tramo, proveedor: f.proveedor, monto: f.tarifa, moneda: f.moneda, metodo: "valor", capitaliza: true, estadoDoc: "estimado", manual: {} })),
  ]);

  // Un solo monton de archivos; pedimento, cotizacion y facturas se derivan de
  // como quedo marcado cada uno. Asi el resto del componente no cambia.
  const [archivos, setArchivos] = useState([]);
  const [borrador, setBorrador] = useState(null);     // borrador encontrado al abrir
  const [restaurado, setRestaurado] = useState(false);
  // LOS NOMBRES DE LOS PDF SOBREVIVEN AL RETOMAR.  [20-nov-2026]
  //
  // El borrador guarda los NOMBRES de los archivos justamente para poder decir
  // cuales volver a soltar —los PDF no se guardan, son megas de base64—. Pero
  // al retomar la pantalla arranca sin archivos, y el primer autoguardado de
  // ahi en adelante pisaba esa lista con una vacia: se borraba solo el dato
  // que servia para recuperarla.
  //
  // Jesus, 19-nov: su borrador del pedimento 6004711 tenia la partida, el FOB,
  // el peso, el IGI y los nueve incrementables... y `archivos: []`. Sin PDF,
  // «Desglosar por factura» queda apagado, ningun renglon recibe su factura,
  // la seccion 2b no existe y guardar le pedia la OC. El aviso de «vuelve a
  // arrastrar» no salia porque la lista ya estaba vacia.
  const [archivosPrevios, setArchivosPrevios] = useState([]);


  const descartarBorrador = () => {
    window.storage?.set(BORRADOR_IMP, JSON.stringify({})).catch(() => {});
    setBorrador(null);
  };
  const pdfPed = useMemo(() => archivos.find((a) => a.tipo === "pedimento")?.b64 || null, [archivos]);
  // TODAS las cotizaciones, no la primera: Perezgrovas manda la de impuestos y
  // la de otros, y cada una trae su parte de los incrementables.
  const pdfCots = useMemo(() => archivos.filter((a) => a.tipo === "cotizacion").map((a) => a.b64), [archivos]);
  const pdfOc = useMemo(() => archivos.find((a) => a.tipo === "oc")?.b64 || null, [archivos]);
  const pdfFacturas = useMemo(() => archivos.filter((a) => a.tipo === "factura").map((a) => a.b64), [archivos]);
  const [extrayendo, setExtrayendo] = useState(false);
  const [errExtrac, setErrExtrac] = useState(null);
  const [extraido, setExtraido] = useState(false);
  const [adjuntos, setAdjuntos] = useState(pedInicial?.adjuntos || []);
  const [empatando, setEmpatando] = useState(false);
  const [dudosos, setDudosos] = useState(null);   // null = modal cerrado; array = abierto
  const [empateMsg, setEmpateMsg] = useState(null);
  const [buscandoOC, setBuscandoOC] = useState(false);
  const [ocMsg, setOcMsg] = useState(null);
  const [guiaEmbarque, setGuiaEmbarque] = useState("");   // no. de contenedor/guía del embarque (identifica esta importación)
  const [pendPOs, setPendPOs] = useState([]);             // OC de Renon pendientes por surtir (para el datalist)
  // Al abrir una captura nueva: si quedo un borrador, se ofrece. No se restaura
  // solo — quien abre "Nueva importacion" puede querer empezar de cero, y
  // pisarle la pantalla con algo de ayer seria peor que preguntarle.
  useEffect(() => {
    if (editando) return;
    (async () => {
      try {
        const r = await window.storage?.get(BORRADOR_IMP);
        if (!r?.value) return;
        const b = JSON.parse(r.value);
        const algo = (b.partidas || []).some((x) => x.sku || x.desc || x.cantidad) || b.ped?.numero;
        if (algo) setBorrador(b);
      } catch {}
    })();
  }, [editando]);

  // Guardado automatico. Se aplaza 1.5 s para no escribir en cada tecla.
  useEffect(() => {
    if (editando) return;
    const algo = partidas.some((x) => x.sku || x.desc || x.cantidad) || ped.numero;
    if (!algo) return;
    const t = setTimeout(() => {
      const v = {
        ts: Date.now(), ped, partidas, incs, guiaEmbarque, adjuntos,
        // Si ahora no hay archivos cargados pero antes los hubo, se conserva la
        // lista anterior: es la unica pista para volver a soltarlos.
        archivos: archivos.length
          ? archivos.map((a) => ({ nombre: a.nombre, tipo: a.tipo }))
          : archivosPrevios,
      };
      window.storage?.set(BORRADOR_IMP, JSON.stringify(v)).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [editando, ped, partidas, incs, guiaEmbarque, adjuntos, archivos, archivosPrevios]);

  const retomarBorrador = () => {
    if (!borrador) return;
    if (borrador.ped) setPed(borrador.ped);
    if (borrador.partidas?.length) setPartidas(borrador.partidas);
    if (borrador.incs?.length) setIncs(borrador.incs);
    if (borrador.guiaEmbarque) setGuiaEmbarque(borrador.guiaEmbarque);
    if (borrador.adjuntos?.length) setAdjuntos(borrador.adjuntos);
    setArchivosPrevios(borrador.archivos || []);
    setRestaurado(true);
    setBorrador(null);
  };

  const tc = +ped.tc || 0;
  const calc = useMemo(() => prorratear(partidas, incs, tc), [partidas, incs, tc]);
  const inp = "w-full px-2 py-1.5 text-sm bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600";
  const upd = (setter) => (id, k, v) => setter((s) => s.map((x) => (x.id === id ? { ...x, [k]: v } : x)));

  const setInc = (match, campo, valor, estadoDoc) =>
    setIncs((s) => s.map((x) => (x.concepto.toLowerCase().includes(match) ? { ...x, [campo]: valor, ...(estadoDoc ? { estadoDoc } : {}) } : x)));
  // Vuelca varios campos a la vez (p. ej. monto + moneda) al renglón que coincide
  const setIncFull = (match, patch, estadoDoc) =>
    setIncs((s) => s.map((x) => (x.concepto.toLowerCase().includes(match) ? { ...x, ...patch, ...(estadoDoc ? { estadoDoc } : {}) } : x)));

  // Asigna un SKU a una partida y jala su categoría del catálogo
  const asignarSku = (partId, sku) => {
    const known = catalogo[sku];
    setPartidas((s) => s.map((x) => (x.id === partId ? { ...x, sku, ...(known ? { categoria: known.categoria, desc: known.descripcion } : {}) } : x)));
  };

  // Empata cada partida contra el catálogo (sincronizado de Books) usando IA.
  // Los de alta confianza (>=0.8) se asignan solos; los dudosos abren el popup.
  const empatarSkus = async () => {
    setEmpateMsg(null);
    const conCant = partidas.filter((p) => +p.cantidad > 0 && (p.desc || "").trim());
    if (!conCant.length) return setErrExtrac("Captura al menos una partida con descripción y cantidad antes de asignar SKUs.");
    const cats = new Set(conCant.map((p) => p.categoria));
    let cands = Object.entries(catalogo).filter(([, a]) => cats.has(a.categoria)).map(([sku, a]) => ({ sku, desc: a.descripcion, costo: Math.round(a.costoVigente || 0) }));
    if (!cands.length) cands = Object.entries(catalogo).map(([sku, a]) => ({ sku, desc: a.descripcion, costo: Math.round(a.costoVigente || 0) }));
    // Si hay demasiados candidatos, deja los más relevantes por palabras clave (tope de tokens)
    if (cands.length > 400) {
      const kw = conCant.map((p) => (p.desc || "").toLowerCase()).join(" ");
      const tokens = [...new Set(kw.split(/[^a-z0-9]+/i).filter((t) => t.length > 3))];
      const score = (d) => tokens.reduce((a, t) => a + ((d || "").toLowerCase().includes(t) ? 1 : 0), 0);
      cands = cands.sort((a, b) => score(b.desc) - score(a.desc)).slice(0, 400);
    }
    setEmpatando(true); setErrExtrac(null);
    try {
      // Costo unitario aprox de cada partida en MXN (FOB × TC) para desempatar por precio
      const lista = conCant.map((p, i) => ({ i, desc: p.desc, cant: +p.cantidad || 0, costoUnitAproxMXN: Math.round((+p.fobUnit || 0) * tc) }));
      const prompt = `Eres experto en catálogos de importación de equipo de energía solar y baterías. Identifica, para cada PARTIDA de un pedimento, el SKU del CATÁLOGO que corresponde al MISMO producto.\n\nTienes:\n(A) PARTIDAS del pedimento (descripción aduanal genérica + costo unitario aproximado en MXN).\n(B) CATÁLOGO con SKU, descripción comercial y su costo (MXN).\n(C) Si vienen adjuntas, las FACTURAS del proveedor (Renon): tráelas como fuente principal — ahí está el modelo/nombre real de cada equipo, que la descripción aduanal no dice. Cruza la factura con la partida por cantidad y precio.\n\nReglas de empate:\n- Fíjate en modelos y capacidades: "XTREME HV", "LV 1.0", "5KW", marcas, etc.\n- Usa el COSTO como desempate: el costoUnitAproxMXN de la partida debe parecerse al costo del SKU del catálogo. Si un candidato tiene un costo muy distinto, baja la confianza.\n- OJO: una partida puede ser un SISTEMA/kit (módulo de control + varias baterías). Si es así y existe un SKU que representa el sistema completo, elígelo; si no, escoge el más cercano y baja la confianza.\n\nResponde SOLO JSON compacto, sin markdown:\n{"asignaciones":[{"i":0,"sku":"","confianza":0,"alternativas":["",""]}]}\n- i = índice de la partida (empieza en 0).\n- sku = el SKU del catálogo más probable, EXACTO como viene. Si ninguno encaja, sku="" y confianza=0.\n- confianza = 0 a 1 (1 = segurísimo).\n- alternativas = hasta 3 SKU candidatos alternos por si el usuario corrige.\nUsa únicamente SKU que existan en el catálogo. Solo el JSON.\n\nPARTIDAS:\n${JSON.stringify(lista)}\n\nCATÁLOGO:\n${JSON.stringify(cands)}`;
      const mContent = pdfFacturas.map((b) => ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: b } }));
      mContent.push({ type: "text", text: prompt });
      const data = await window.aiExtract({ model: "claude-sonnet-5", max_tokens: 3000, messages: [{ role: "user", content: mContent }] });
      if (data && (data.error || data.type === "error")) throw new Error("Anthropic: " + (data.error?.message || JSON.stringify(data.error)));
      const txt = (data.content || []).filter((i) => i.type === "text").map((i) => i.text).join("").replace(/```json|```/g, "").trim();
      if (!txt) throw new Error("la IA no devolvió texto (motivo: " + (data.stop_reason || "desconocido") + ")");
      const res = extraerJSON(txt);
      const asg = Array.isArray(res.asignaciones) ? res.asignaciones : [];
      const pend = []; let autos = 0;
      conCant.forEach((part, i) => {
        const a = asg.find((x) => x.i === i);
        const ok = a && a.sku && catalogo[a.sku];
        if (ok && (a.confianza ?? 0) >= 0.8) { asignarSku(part.id, a.sku); autos++; }
        else pend.push({ id: part.id, desc: part.desc, cantidad: part.cantidad, costoAprox: Math.round((+part.fobUnit || 0) * tc), confianza: a?.confianza ?? 0, alternativas: (a?.alternativas || []).filter((s) => catalogo[s]), chosen: ok ? a.sku : "" });
      });
      if (pend.length) setDudosos(pend);
      setEmpateMsg(`${autos} SKU asignado${autos === 1 ? "" : "s"} automáticamente${pend.length ? ` · ${pend.length} por confirmar` : " · todo listo"}.`);
    } catch (e) {
      setErrExtrac("No se pudieron asignar los SKU automáticamente: " + (e.message || e) + ". Puedes asignarlos a mano.");
    }
    setEmpatando(false);
  };

  // Desglosa las facturas del proveedor en un renglón POR LÍNEA de factura (los kits se
  // abren en sus componentes: batería + módulo de control), cada uno empatado a un SKU.
  // REEMPLAZA la lista de partidas por el desglose a nivel componente.
  const desglosarPorFactura = async () => {
    setEmpateMsg(null);
    if (!pdfFacturas.length) return setErrExtrac("Sube al menos una factura del proveedor (sección de arriba) para desglosar.");
    // Candidatos relevantes: baterías + controles/racks/sistemas Renon
    const rel = (d) => /(renon|ecube|xtreme|xcellent|control|rack|m[oó]dulo|bater)/i.test(d || "");
    const cands = Object.entries(catalogo).filter(([, a]) => a.categoria === "Batería" || rel(a.descripcion)).map(([sku, a]) => ({ sku, desc: a.descripcion, costo: Math.round(a.costoVigente || 0) }));
    setEmpatando(true); setErrExtrac(null);
    try {
      const allLineas = [];
      let guiaDetectada = "";
      for (let k = 0; k < pdfFacturas.length; k++) {
        const prompt = `Lee esta FACTURA (commercial invoice / packing list) del proveedor Renon. Devuelve SOLO JSON compacto, sin markdown:\n{"factura":"","guia":"","lineas":[{"modelo":"","desc":"","cantidad":0,"fobUnitUSD":0,"pesoPartidaKg":0,"sku":"","confianza":0,"alternativas":["",""]}]}\n- factura = el número de factura / "Contract No" de la factura (ej. RN-26012201JFA).\n- guia = el número de contenedor / marca de embarque (columna "Marks&Ctn.No." o similar, ej. EMCUUH3864), si aparece; si no, "".\n- Una línea por CADA renglón de mercancía de la factura (columna Description / Quantity / Unit price). Incluye TODOS los renglones (ej. batería y módulo de control por separado).\n- modelo = OBLIGATORIO: el código de la columna "Mark & No" del renglón, que empieza con R- (ej. R-EM096050-XTH01, R-MC050-XTH01, R-XC016161-H-US, R-EC060LCB02-US). NO uses la descripción genérica ("energy storage system", "lithium ion batteries") como modelo — usa SIEMPRE ese código R-.\n- cantidad = las PCS de ese renglón. fobUnitUSD = Unit price en USD. pesoPartidaKg = N.W.(KG) TOTAL de ese renglón, tal cual viene impreso, sin dividir (0 si no aparece).\n- sku = empata por el código de modelo Y por costo (fobUnitUSD×17.37 debe parecerse al costo del SKU): XTH=batería Extreme HV / XTL=batería Extreme LV / MC…-XTH=control HV / MC…-XTL=control LV / XC016=Xcellent / EC060=ECube 60. Si el costo de un candidato es MUY distinto al fobUnitUSD×17.37, NO lo elijas. Si ninguno encaja, sku="" y confianza=0.\n- confianza = 0 a 1. alternativas = hasta 3 SKU candidatos ordenados por cercanía de costo. Usa solo SKU que existan en el catálogo. Solo el JSON.\n\nCATÁLOGO:\n${JSON.stringify(cands)}`;
        const content = [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfFacturas[k] } }, { type: "text", text: prompt }];
        const data = await window.aiExtract({ model: "claude-sonnet-5", max_tokens: 4000, messages: [{ role: "user", content }] });
        if (data && (data.error || data.type === "error")) throw new Error("Anthropic: " + (data.error?.message || JSON.stringify(data.error)));
        const txt = (data.content || []).filter((i) => i.type === "text").map((i) => i.text).join("").replace(/```json|```/g, "").trim();
        if (!txt) throw new Error("factura " + (k + 1) + ": la IA no devolvió texto (motivo: " + (data.stop_reason || "desconocido") + ")");
        const res = extraerJSON(txt);
        const fact = (res.factura || "").trim() || `Factura ${k + 1}`;
        if (!guiaDetectada && (res.guia || "").trim()) guiaDetectada = (res.guia || "").trim();
        if (Array.isArray(res.lineas)) res.lineas.forEach((l) => allLineas.push({ ...l, _factura: fact }));
      }
      if (guiaDetectada) setGuiaEmbarque(guiaDetectada);
      if (!allLineas.length) throw new Error("no se encontraron renglones en las facturas.");
      const nuevas = allLineas.map((l) => {
        // Empate determinístico por código de modelo Renon; si no, lo que dijo la IA
        const forzado = matchRenonSku(l.modelo, l.desc);
        const skuOk = forzado && catalogo[forzado] ? forzado : (l.sku && catalogo[l.sku] ? l.sku : "");
        const conf = forzado ? 0.96 : (l.confianza ?? 0);
        return { id: uid(), oc: "", factura: l._factura || "", sku: skuOk, desc: catalogo[skuOk]?.descripcion || l.desc || l.modelo || "", categoria: catalogo[skuOk]?.categoria || adivinaCategoria(l.desc || l.modelo || ""), cantidad: l.cantidad || "", fobUnit: l.fobUnitUSD || "", pesoPartida: l.pesoPartidaKg || "", _conf: conf, _alt: (l.alternativas || []).filter((s) => catalogo[s]) };
      });
      setPartidas(nuevas.map(({ _conf, _alt, ...p }) => p));
      const pend = nuevas.filter((p) => !p.sku || (p._conf ?? 0) < 0.8).map((p) => ({ id: p.id, desc: p.desc, cantidad: p.cantidad, costoAprox: Math.round((+p.fobUnit || 0) * tc), confianza: p._conf ?? 0, alternativas: p._alt, chosen: p.sku || "" }));
      if (pend.length) setDudosos(pend);
      setEmpateMsg(`${nuevas.length} renglón${nuevas.length === 1 ? "" : "es"} de factura · ${nuevas.length - pend.length} con SKU · ${pend.length} por confirmar.`);
    } catch (e) {
      setErrExtrac("No se pudo desglosar la factura: " + (e.message || e) + ". Puedes capturar los renglones a mano.");
    }
    setEmpatando(false);
  };

  // Agrupa los renglones por factura (para ligar cada factura a su orden de compra)
  const gruposFactura = useMemo(() => {
    const m = {};
    partidas.forEach((p) => {
      if (!p.factura) return;
      if (!m[p.factura]) m[p.factura] = { factura: p.factura, qty: 0, fobUSD: 0, oc: "", ids: [] };
      m[p.factura].qty += +p.cantidad || 0;
      m[p.factura].fobUSD += (+p.fobUnit || 0) * (+p.cantidad || 0);
      m[p.factura].ids.push(p.id);
      if (p.oc) m[p.factura].oc = p.oc;
    });
    return Object.values(m);
  }, [partidas]);

  const setOcGrupo = (ids, oc) => setPartidas((s) => s.map((x) => (ids.includes(x.id) ? { ...x, oc } : x)));

  // Busca las OC de Renon PENDIENTES POR SURTIR y propone una (estimada) por factura.
  // El admin confirma/cambia a mano — no se fuerza el cuadre, solo se sugiere.
  const buscarOCs = async () => {
    if (!gruposFactura.length) return setOcMsg("Primero desglosa por factura para tener los renglones agrupados.");
    if (typeof window.zohoBooks !== "function") return setOcMsg("La conexión a Books no está disponible en esta versión.");
    setBuscandoOC(true); setOcMsg("Buscando OC de Renon pendientes por surtir…");
    try {
      const data = await window.zohoBooks({ action: "list_purchase_orders", params: { vendor_name_contains: "RENON", filter_by: "Status.All", per_page: "100", sort_column: "date", sort_order: "D" } });
      // Solo las PENDIENTES POR SURTIR (algo por recibir), del proveedor
      const pend = (data.purchaseorders || []).filter((po) => (+po.quantity_yet_to_receive || 0) > 0 || (po.received_status && po.received_status !== "received")).map((po) => ({ id: po.purchaseorder_id, num: po.purchaseorder_number, guia: (po.cf_numero_de_gu_a_frontera || "").toUpperCase() }));
      setPendPOs(pend.map((p) => p.num));
      if (!pend.length) { setOcMsg("No hay OC de Renon pendientes por surtir. Captura la OC a mano."); setBuscandoOC(false); return; }
      // SKU -> cantidad de cada factura
      const grupos = [...gruposFactura].sort((a, b) => b.fobUSD - a.fobUSD);
      const skusGrupo = {};
      grupos.forEach((g) => { const m = {}; partidas.forEach((p) => { if (g.ids.includes(p.id) && p.sku) m[p.sku.toUpperCase()] = (m[p.sku.toUpperCase()] || 0) + (+p.cantidad || 0); }); skusGrupo[g.factura] = m; });
      // Lee los renglones de las OC pendientes (cache), para pre-sugerir por SKU/guía
      const detalle = {};
      const lineasDe = async (po) => { if (detalle[po.id]) return detalle[po.id]; try { const d = await window.zohoBooks({ action: "get_purchase_order", params: { purchaseorder_id: po.id } }); detalle[po.id] = (d.purchaseorder?.line_items || []).map((li) => ({ sku: (li.sku || "").toUpperCase(), qty: +li.quantity || 0 })); } catch (_) { detalle[po.id] = []; } return detalle[po.id]; };
      const gg = (guiaEmbarque || "").toUpperCase();
      const usadas = new Set(); let sugeridas = 0;
      for (const g of grupos) {
        const m = skusGrupo[g.factura]; const skus = Object.keys(m);
        if (!skus.length) continue;
        let best = null, bestScore = 0;
        for (const po of pend.filter((x) => !usadas.has(x.num))) {
          const items = await lineasDe(po);
          let score = 0;
          // surtido parcial: basta que el SKU esté en la OC con cantidad ordenada >= la de la factura
          skus.forEach((sku) => { const it = items.find((x) => x.sku === sku); if (it) score += (m[sku] <= it.qty ? 2 : 1); });
          if (skus.every((sku) => items.some((x) => x.sku === sku))) score += 5; // la OC contiene TODOS los equipos de la factura
          if (gg && po.guia && po.guia.includes(gg)) score += 10;               // misma guía/contenedor = esta importación
          if (score > bestScore) { bestScore = score; best = po; }
        }
        if (best && bestScore >= 2) { usadas.add(best.num); setOcGrupo(g.ids, best.num); sugeridas++; }
      }
      setOcMsg(`${pend.length} OC de Renon pendientes por surtir · ${sugeridas} propuestas (estimadas${gg ? " por guía/equipos" : " por equipos"}). Confírmalas o cámbialas a mano.`);
    } catch (e) {
      setOcMsg("No se pudo leer Books: " + (e.message || e));
    }
    setBuscandoOC(false);
  };

  const extraer = async () => {
    if (!pdfPed) return setErrExtrac("Sube al menos el PDF del pedimento.");
    setExtrayendo(true); setErrExtrac(null);
    try {
      const content = [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfPed } }];
      for (const c of pdfCots) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: c } });
      // La OC es el unico documento que trae el SKU escrito. La factura del
      // proveedor dice "Monocrystalline module 460W"; la OC dice "SKU: PSP7460".
      if (pdfOc) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfOc } });
      content.push({ type: "text", text: PROMPT_EXTRACCION });
      const data = await window.aiExtract({ model: "claude-sonnet-5", max_tokens: 16000, messages: [{ role: "user", content }] });
      if (data && (data.error || data.type === "error")) throw new Error("Anthropic: " + (data.error?.message || JSON.stringify(data.error)));
      const txt = (data.content || []).filter((i) => i.type === "text").map((i) => i.text).join("").replace(/```json|```/g, "").trim();
      if (!txt) throw new Error("la IA no devolvió texto (motivo: " + (data.stop_reason || "desconocido") + ")");
      const p = extraerJSON(txt);

      setPed((old) => ({ ...old, numero: p.numero || old.numero, fecha: p.fecha || old.fecha, tc: p.tc || old.tc, aduana: p.aduana || "", proveedorExt: p.proveedorExt || old.proveedorExt }));

      if (Array.isArray(p.partidas) && p.partidas.length) {
        // Si el pedimento trae UNA sola partida y la UMT no era de peso, el unico
        // peso confiable es el PESO BRUTO del encabezado. Con varias partidas no
        // se reparte a ciegas: se deja vacio y se captura a mano.
        const unaSola = p.partidas.length === 1;
        setPartidas(p.partidas.map((x) => {
          const sk = String(x.sku || "").toUpperCase();
          const enCat = catalogo[sk];
          const peso = x.pesoPartidaKg != null && +x.pesoPartidaKg > 0
            ? x.pesoPartidaKg
            : (unaSola && +p.pesoBrutoKg > 0 ? p.pesoBrutoKg : "");
          return {
            id: uid(),
            oc: p.oc || "",
            sku: enCat ? sk : "",
            // Con SKU asignado manda la descripcion del catalogo: la aduanal
            // ("Monocrystalline module 460W") no es como le llamamos al equipo.
            desc: enCat ? enCat.descripcion : (x.desc || ""),
            categoria: enCat ? enCat.categoria : adivinaCategoria(x.desc),
            cantidad: x.cantidad || "",
            fobUnit: x.fobUnitUSD || "",
            pesoPartida: peso,
            _igi: x.igiMXN || 0,
          };
        }));
      }

      // Volcar incrementables leídos a sus renglones (el flete internacional y el ICC del pedimento SIEMPRE son pesos)
      if (p.fleteInternacionalMXN != null) setIncFull("internacional", { monto: p.fleteInternacionalMXN, moneda: "MXN" }, "final");
      // EL CRUCE NO SIEMPRE VIENE EN DOLARES.  [20-nov-2026]
      //
      // El campo se llamaba `cruceSDTJusd` y se volcaba SIEMPRE como USD. La
      // cotizacion de Perezgrovas trae dos columnas —Dlls y Pesos— y ese
      // renglon cambia de columna segun la importacion. En la 6004711 vino en
      // pesos, asi que o no se jalaba nada (lo que paso) o, peor, se jalaba el
      // importe en pesos y se guardaba como dolares: multiplicado por el tipo
      // de cambio, diecinueve veces el costo real, sin que nada avisara.
      //
      // Ahora la moneda la dice el documento. Fran, 20-nov: «el flete de cruce
      // San Diego Tijuana no lo jalo en automatico... la partida viene en
      // pesos».
      if (p.cruceSDTJmxn != null && +p.cruceSDTJmxn > 0) setIncFull("cruce", { monto: p.cruceSDTJmxn, moneda: "MXN" }, "final");
      else if (p.cruceSDTJusd != null && +p.cruceSDTJusd > 0) setIncFull("cruce", { monto: p.cruceSDTJusd, moneda: "USD" }, "final");
      if (p.dtaMXN != null) setInc("dta", "monto", p.dtaMXN, "final");
      if (p.prvMXN != null) setInc("prevalidación", "monto", p.prvMXN, "final");
      if (p.ivaMXN != null) setInc("iva", "monto", p.ivaMXN, "final");
      // El ICC tambien cambia de columna. Mismo caso que el cruce: la cotizacion
      // de la 6004711 lo trae como $4,865 en pesos y 254.50 en dolares, y el
      // campo se volcaba siempre como MXN.
      if (p.iccMXN != null && +p.iccMXN > 0) setIncFull("icc", { monto: p.iccMXN, moneda: "MXN" }, "final");
      else if (p.iccUsd != null && +p.iccUsd > 0) setIncFull("icc", { monto: p.iccUsd, moneda: "USD" }, "final");
      if (p.honorariosMXN != null) setInc("honorarios", "monto", p.honorariosMXN, p.honorariosMXN ? "cotizacion" : "estimado");

      // IGI manual por partida (se asigna tras recrear partidas)
      if (Array.isArray(p.partidas)) {
        setTimeout(() => {
          setPartidas((parts) => {
            setIncs((s) => s.map((x) => {
              if (!x.concepto.toLowerCase().includes("igi")) return x;
              const manual = {};
              parts.forEach((pt) => { if (pt._igi) manual[pt.id] = pt._igi; });
              return { ...x, manual, estadoDoc: "final" };
            }));
            return parts;
          });
        }, 0);
      }

      // LO QUE NO SE PUDO LEER SE DICE.  [20-nov-2026]
      //
      // Honorarios, cruce San Diego-Tijuana e ICC salen de la cotizacion de
      // Perezgrovas; DTA, IVA, prevalidacion e IGI salen del pedimento. Si la
      // cotizacion no se leyo, esos tres se quedan en cero y la pantalla se ve
      // igual de terminada que si hubieran llegado: no hay nada que distinga
      // «vale cero» de «no se pudo leer».
      //
      // Fran, 20-nov: primero el cruce, despues los honorarios. Los dos de la
      // cotizacion, los dos en silencio. Lo que faltaba no era el dato: era el
      // aviso.
      const deCotiz = [
        ["honorarios + servicios del agente", p.honorariosMXN],
        ["cruce San Diego → Tijuana", (p.cruceSDTJmxn ?? p.cruceSDTJusd)],
        ["cuenta de gastos americana (ICC)", (p.iccMXN ?? p.iccUsd)],
      ].filter(([, v]) => !(+v > 0)).map(([n]) => n);
      // LA COTIZACION SE LEE EN PESOS. SI LLEGA EN DOLARES, SE DICE. [20-nov-2026]
      //
      // Fran: «todo de la cotizacion debe leer la columna de pesos». El renglon
      // trae las dos columnas, Dlls y Pesos, y casi siempre las dos llenas, asi
      // que un importe que llega en dolares significa una de dos: ese renglon de
      // verdad no traia pesos, o se leyo la columna equivocada. Las dos se ven
      // IGUAL en pantalla —un numero y un selector que dice USD— y la segunda
      // multiplica el costo por el tipo de cambio. Paso en el 6004880 con el
      // cruce.
      const enDolares = [
        ["cruce San Diego → Tijuana", p.cruceSDTJmxn, p.cruceSDTJusd],
        ["cuenta de gastos americana (ICC)", p.iccMXN, p.iccUsd],
      ].filter(([, mxn, usd]) => !(+mxn > 0) && +usd > 0).map(([n]) => n);

      const avisos = [];
      if (!pdfCots.length) {
        avisos.push("No subiste la cotización de Perezgrovas, así que honorarios, cruce San Diego–Tijuana e ICC se quedan en cero — súbela y vuelve a extraer, o captúralos a mano.");
      } else if (deCotiz.length) {
        avisos.push("Se leyó " + (pdfCots.length === 1 ? "la cotización" : "las " + pdfCots.length + " cotizaciones") + ", pero de ahí no salió: " + deCotiz.join(", ") + ". Revísalo contra el papel y captúralo a mano si hace falta.");
      }
      if (enDolares.length) {
        avisos.push("OJO: " + enDolares.join(" y ") + " llegó en DÓLARES. De la cotización se lee la columna de PESOS — si ese renglón sí trae pesos en el papel, corrige el importe y la moneda a mano antes de seguir, porque guardado en dólares se multiplica por el tipo de cambio.");
      }
      if (avisos.length) setErrExtrac("Se leyó el pedimento. " + avisos.join(" · "));

      setExtraido(true);
    } catch (e) {
      setErrExtrac("No se pudo leer el PDF automáticamente: " + (e.message || e) + ". Puedes capturar a mano abajo.");
    }
    setExtrayendo(false);
  };

  // ── NO SE CARGA DOS VECES EL MISMO PEDIMENTO.  [19-nov-2026] ───────────
  //
  // El 6002798 de Renon esta capturado DOS VECES, y las dos copias no dicen lo
  // mismo: una trae PO-02618/02645/02646/02653/02660 —que en Zoho son de GCM y
  // de Diseno Eolico, de julio— y la otra PO-0215/2053/2054/2055, que son las
  // de Renon del 15-ene con un cero perdido. Las mismas cinco facturas Renon en
  // las dos, asi que es el mismo embarque capturado dos veces.
  //
  // Nadie lo noto porque la lista los enseña iguales y el numero se comparaba
  // —cuando se comparaba— como texto: «26 40 3965 6002798» y «264039656002798»
  // son cadenas distintas. Se compara por digitos.
  //
  // El aviso sale EN CUANTO se teclea el numero, no al guardar: capturar diez
  // partidas para que al final te digan que ya estaba es la peor forma de
  // avisarlo.
  const yaExiste = useMemo(
    () => (pedimentos || []).find((x) => x.id !== pedInicial?.id && mismoPedimento(x.numero, ped.numero)) || null,
    [pedimentos, pedInicial?.id, ped.numero]);
  const nDigitos = digitosPed(ped.numero).length;
  const largoRaro = nDigitos > 0 && nDigitos !== 15;

  // OCs que amparan la importación (únicas, de todos los renglones)
  // LA CAPTURA SIN FACTURA TAMBIEN TIENE QUE PODER GUARDARSE. [21-nov-2026]
  //
  // Fran: «se debe guardar al picarle». El boton de Auto-asignar esta puesto
  // para el caso en que no hay facturas del proveedor —solo el pedimento— y
  // ofrecia un camino sin salida: asignaba los SKU y despues Guardar seguia
  // apagado, porque la unica OC que se miraba era la de cada renglon y esas
  // solo las llena el desglose por factura.
  //
  // Un pedimento sin facturas trae UNA orden de compra, no una por factura.
  // Ese campo ya existia en el estado (`ocZoho`) desde la primera version, pero
  // no estaba en la pantalla: se guardaba siempre vacio. Ahora se captura junto
  // al aviso que estorba, y cuenta como OC que ampara.
  const ocsAmparan = [...new Set([...partidas.map((p) => p.oc), ped.ocZoho].map((x) => (x || "").trim()).filter(Boolean))];
  // Falta OC si hay facturas agrupadas sin OC, o si no hay ninguna OC capturada
  const faltanOC = gruposFactura.length ? gruposFactura.some((g) => !(g.oc || "").trim()) : ocsAmparan.length === 0;

  const guardar = () => {
    if (!ped.numero.trim() || !tc || !calc.lineas.length || faltanOC) return;
    if (yaExiste) return;   // el boton ya esta apagado; esto es el cinturon
    // Guardado en firme: el borrador ya cumplio su trabajo.
    if (!editando) window.storage?.set(BORRADOR_IMP, JSON.stringify({})).catch(() => {});
    // El numero se guarda SIEMPRE en la forma del SAT, venga como venga.
    onSave({ id: pedInicial?.id || uid(), ...ped, numero: fmtPedimento(ped.numero), ocsAmparan, tc, partidas, incrementables: incs.map((i) => ({ ...i, monto: +i.monto || 0 })), adjuntos, cerrado: false, provisional: calc.lineas.map((l) => ({ sku: l.sku, qty: l.cant, unit: l.unit })) });
  };

  // Embarque mixto solo importa si HAY IGI que capturar (categorías con IGI distinto)
  const hayIGI = incs.some((c) => /igi/i.test(c.concepto) && ((+c.monto || 0) > 0 || Object.values(c.manual || {}).some((v) => +v > 0)));
  const mixto = hayIGI && new Set(calc.lineas.map((l) => l.categoria)).size > 1;

  return (
    <div className="space-y-4">
      {dudosos && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setDudosos(null)}>
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold mb-1">Confirma los SKU dudosos</h3>
            <p className="text-xs text-stone-500 mb-4">La app asignó sola los que tuvo claros. Estos necesitan tu confirmación — revisa o corrige el SKU de cada uno. Escribe para buscar en tu catálogo.</p>
            <div className="space-y-3">
              {dudosos.map((d, idx) => (
                <div key={d.id} className="border border-stone-200 rounded-lg p-3">
                  <p className="text-[10px] uppercase tracking-widest text-stone-400">Partida · confianza IA {Math.round((d.confianza || 0) * 100)}%</p>
                  <p className="text-sm mb-1">{d.desc}</p>
                  <p className="text-[11px] text-stone-500 mb-2">Cantidad: <span className="font-mono">{d.cantidad || "—"}</span> · Costo aprox. unitario: <span className="font-mono">${mx0(d.costoAprox)}</span> MXN</p>
                  <div className="flex items-start gap-2 flex-wrap">
                    <SkuPicker value={d.chosen} onChange={(v) => setDudosos((s) => s.map((x, j) => (j === idx ? { ...x, chosen: v } : x)))} catalogo={catalogo} inp={inp} />
                    {d.chosen && !catalogo[d.chosen] && <span className="text-[11px] text-red-600 mt-2">SKU no está en el catálogo</span>}
                  </div>
                  {d.alternativas.length > 0 && (
                    <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] uppercase tracking-widest text-stone-400">Sugerencias:</span>
                      {d.alternativas.map((s) => (
                        <button key={s} onClick={() => setDudosos((st) => st.map((x, j) => (j === idx ? { ...x, chosen: s } : x)))} className={`px-2 py-0.5 text-[11px] rounded border ${d.chosen === s ? "bg-teal-700 text-white border-teal-700" : "border-stone-300 text-stone-600 hover:bg-stone-50"}`}>{s}{catalogo[s] ? ` · $${mx0(catalogo[s].costoVigente)}` : ""}</button>
                      ))}
                    </div>
                  )}
                  {!d.chosen && <p className="mt-1 text-[11px] text-amber-700">La IA no encontró un SKU claro. Búscalo tú.</p>}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setDudosos(null)} className="px-3 py-2 text-xs text-stone-500 hover:text-stone-800">Cancelar</button>
              <button onClick={() => { dudosos.forEach((d) => { if (d.chosen && catalogo[d.chosen]) asignarSku(d.id, d.chosen); }); setDudosos(null); }} className="px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800">Aplicar SKUs</button>
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{editando ? "Editar importación" : "Nueva importación"}</h2>
        <button onClick={onCancel} className="text-xs text-stone-500 hover:text-stone-800">← Volver</button>
      </div>

      <Section n="0" t="Cargar PDFs (llenado automático)">
        <div className="p-4 space-y-3">
          <div className="text-xs text-stone-600 bg-teal-50/60 border border-teal-200 rounded-lg p-3 space-y-1.5">
            <p className="font-semibold text-teal-800">Cómo capturar esta importación</p>
            <p><span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-700 text-white text-[10px] font-bold mr-1.5">1</span>Arrastra el pedimento, la cotización y las facturas de un jalón; revisa que cada uno haya quedado bien clasificado.</p>
            <p><span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-700 text-white text-[10px] font-bold mr-1.5">2</span>Presiona <strong>“Extraer artículos del pedimento”</strong> y luego <strong>“🧩 Desglosar por factura”</strong>.</p>
            <p><span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-teal-700 text-white text-[10px] font-bold mr-1.5">3</span>En <strong>Órdenes de compra</strong> dale <strong>“Auto‑buscar OC”</strong>, confírmala y edita que la OC sea la correcta. <em>¡Confiamos en ti!</em> 🙌</p>
          </div>
          {borrador && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[220px]">
                <p className="text-xs font-semibold text-amber-900">Quedo una captura sin terminar</p>
                <p className="text-[11px] text-amber-800">
                  {borrador.ped?.numero ? `Pedimento ${borrador.ped.numero}` : "Sin numero de pedimento"}
                  {" \u00b7 "}{(borrador.partidas || []).length} partida{(borrador.partidas || []).length === 1 ? "" : "s"}
                  {borrador.ts ? ` \u00b7 ${new Date(borrador.ts).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
                </p>
                {borrador.archivos?.length > 0 && (
                  <p className="text-[10px] text-amber-700 mt-0.5">Vuelve a arrastrar: {borrador.archivos.map((a) => a.nombre).join(", ")}</p>
                )}
              </div>
              <button onClick={retomarBorrador} className="px-3 py-1.5 bg-amber-700 text-white text-xs font-medium rounded hover:bg-amber-800">Retomar</button>
              <button onClick={descartarBorrador} className="px-3 py-1.5 border border-amber-400 text-amber-800 text-xs font-medium rounded hover:bg-amber-100">Empezar de cero</button>
            </div>
          )}
          {restaurado && (() => {
            // Los que todavia no vuelve a soltar. El aviso se queda hasta que
            // esten todos: desaparece cuando ya no hace falta, no antes.
            const faltan = archivosPrevios.filter((a) => !archivos.some((x) => x.nombre === a.nombre));
            return faltan.length ? (
              <div className="rounded-lg border border-teal-300 bg-teal-50 px-3 py-2">
                <p className="text-[11px] font-semibold text-teal-900">Captura recuperada. Falta volver a arrastrar {faltan.length === 1 ? "este PDF" : "estos PDF"}:</p>
                <p className="text-[11px] text-teal-800 font-mono mt-0.5">{faltan.map((a) => a.nombre).join(" · ")}</p>
                <p className="text-[10px] text-teal-700 mt-0.5">Los PDF no se guardan en el borrador. Sin ellos no se puede desglosar por factura, y sin eso no hay dónde capturar la OC.</p>
              </div>
            ) : (
              <p className="text-[11px] text-teal-700">Captura recuperada.</p>
            );
          })()}
          <ZonaPDFs archivos={archivos} setArchivos={setArchivos} onCambio={() => setErrExtrac(null)} />
          <p className="text-[10px] text-stone-400">Las facturas del proveedor (Renon) traen el modelo real de cada equipo — sirven para que la app empate mejor los SKU.</p>
          <div className="flex items-center gap-3">
            <button onClick={extraer} disabled={!pdfPed || extrayendo}
              title={pdfPed ? "" : "Marca uno de los archivos como Pedimento en la lista de arriba"}
              className="px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded hover:bg-teal-800 disabled:opacity-40">
              {extrayendo ? "Leyendo PDF…" : "Extraer artículos del pedimento"}
            </button>
            {!pdfPed && <span className="text-xs text-amber-700">Marca cuál de los archivos es el <strong>Pedimento</strong> para poder extraer.</span>}
            {extraido && !errExtrac && <span className="text-xs text-teal-700">✓ Datos extraídos. Revísalos abajo antes de guardar.</span>}
          </div>
          {errExtrac && <div className="px-3 py-2 rounded text-xs bg-amber-50 border border-amber-300 text-amber-900">{errExtrac}</div>}
          {extraido && <div className="px-3 py-2 rounded text-xs bg-blue-50 border border-blue-200 text-blue-900">⚠ La lectura automática puede tener errores, sobre todo en pedimentos de varias hojas. <strong>Verifica cada partida, el IGI y los montos</strong> contra el PDF antes de guardar.</div>}
        </div>
      </Section>

      <Section n="1" t="Pedimento">
        <div className="p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
          <Field l="Número">
            {/* Al salir del campo el numero se acomoda solo en los cuatro
                bloques del SAT. La extraccion lo saca pegado y quien captura lo
                venia separando a mano; no hace falta, pero sin verlo no hay
                forma de saberlo. Se acomoda al SALIR y no en cada tecla, que
                pelearia con quien esta escribiendo. */}
            <input className={inp + " font-mono"} value={ped.numero}
              onChange={(e) => setPed({ ...ped, numero: e.target.value })}
              onBlur={(e) => { const f = fmtPedimento(e.target.value); if (f !== e.target.value) setPed((x) => ({ ...x, numero: f })); }}
              placeholder="26 40 3965 …" />
            {yaExiste && (
              <p className="mt-1 text-[11px] text-red-700 leading-snug">
                Este pedimento <b>ya está cargado</b> ({fmtPedimento(yaExiste.numero)} · {yaExiste.fecha} · {yaExiste.partidas?.length || 0} partida{(yaExiste.partidas?.length || 0) === 1 ? "" : "s"}).
                No se puede guardar otra vez: ábrelo y edítalo desde la lista.
              </p>
            )}
            {!yaExiste && largoRaro && (
              <p className="mt-1 text-[11px] text-amber-700 leading-snug">
                Van {nDigitos} dígitos; un pedimento trae 15 (año, aduana, patente, consecutivo). Revísalo contra el papel.
              </p>
            )}
          </Field>
          <Field l="Fecha de pago"><input type="date" className={inp} value={ped.fecha} onChange={(e) => setPed({ ...ped, fecha: e.target.value })} /></Field>
          <Field l="Tipo de cambio"><input type="number" step="0.0001" className={inp + " font-mono"} value={ped.tc} onChange={(e) => setPed({ ...ped, tc: e.target.value })} placeholder="17.4030" /></Field>
          <Field l="OC(s) en Zoho que amparan"><input className={inp + " font-mono bg-stone-50 text-stone-600"} value={ocsAmparan.join(", ")} readOnly placeholder="Salen de la sección 2b, una por factura" /></Field>
        </div>
      </Section>

      <Section n="2" t="Mercancía — valor FOB" r={`FOB $${mx0(calc.totV)} · ${mx0(calc.totP)} kg`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px]">
            <thead className="bg-stone-50 border-y border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500">
              <th className="text-left px-2 py-2">SKU</th><th className="text-left px-2 py-2">Desc. en pedimento</th><th className="text-left px-2 py-2">Desc. en Books</th><th className="text-left px-2 py-2">Tipo</th>
              <th className="text-right px-2 py-2">Cant.</th><th className="text-right px-2 py-2">FOB u. USD</th><th className="text-right px-2 py-2">Peso kg<span className="block text-[9px] font-normal text-stone-400 normal-case">de la partida</span></th><th></th>
            </tr></thead>
            <tbody>
              {partidas.map((p) => (
                <tr key={p.id} className="border-b border-stone-100">
                  <td className="px-2 py-1.5 w-32">
                    <input list="skus" className={inp + " font-mono"} value={p.sku} onChange={(e) => { const v = e.target.value.toUpperCase(); const known = catalogo[v]; upd(setPartidas)(p.id, "sku", v); if (known) { upd(setPartidas)(p.id, "categoria", known.categoria); upd(setPartidas)(p.id, "desc", known.descripcion); } }} />
                  </td>
                  <td className="px-2 py-1.5"><input className={inp} value={p.desc} onChange={(e) => upd(setPartidas)(p.id, "desc", e.target.value)} /></td>
                  <td className="px-2 py-1.5 text-xs text-stone-500 max-w-[200px] truncate">{catalogo[p.sku]?.descripcion || <span className="text-stone-300">—</span>}</td>
                  <td className="px-2 py-1.5 w-28"><select className={inp} value={p.categoria} onChange={(e) => upd(setPartidas)(p.id, "categoria", e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></td>
                  <td className="px-2 py-1.5 w-20"><input type="number" className={inp + " font-mono text-right"} value={p.cantidad} onChange={(e) => upd(setPartidas)(p.id, "cantidad", e.target.value)} /></td>
                  <td className="px-2 py-1.5 w-28"><input type="number" step="0.01" className={inp + " font-mono text-right"} value={p.fobUnit} onChange={(e) => upd(setPartidas)(p.id, "fobUnit", e.target.value)} /></td>
                  <td className="px-2 py-1.5 w-28">
                    <input type="number" step="0.01" className={inp + " font-mono text-right"}
                      value={p.pesoPartida ?? ""} onChange={(e) => upd(setPartidas)(p.id, "pesoPartida", e.target.value)} />
                    {/* El unitario se muestra derivado: es lo que se compara contra
                        la ficha del equipo, pero lo que se teclea es lo del papel. */}
                    {+p.pesoPartida > 0 && +p.cantidad > 0 && (
                      <p className="text-[9px] text-stone-400 text-right mt-0.5 font-mono">{(+p.pesoPartida / +p.cantidad).toFixed(2)} kg c/u</p>
                    )}
                  </td>
                  <td className="px-2 w-8"><button onClick={() => setPartidas((s) => (s.length > 1 ? s.filter((x) => x.id !== p.id) : s))} className="text-stone-400 hover:text-red-600 text-lg">×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id="skus">{Object.keys(catalogo).map((s) => <option key={s} value={s} />)}</datalist>
        </div>
        <div className="p-4 space-y-2 border-t border-stone-200 bg-stone-50/60">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={desglosarPorFactura} disabled={empatando || !pdfFacturas.length}
              className="px-5 py-2.5 bg-teal-700 text-white text-sm font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-40 shadow-sm"
              title={pdfFacturas.length ? "Flujo normal: abre los kits en sus componentes usando las facturas" : "Sube facturas del proveedor arriba para habilitar"}>
              {empatando ? "Procesando…" : "🧩 Desglosar por factura"}<span className="ml-1 text-teal-100 font-normal text-xs">· recomendado</span>
            </button>
            <button onClick={empatarSkus} disabled={empatando}
              className="px-4 py-2.5 border border-stone-300 text-stone-700 text-sm font-medium rounded-lg hover:bg-white disabled:opacity-40">
              {empatando ? "Procesando…" : "🎯 Auto-asignar SKUs"}
            </button>
            <button onClick={() => setPartidas((s) => [...s, { id: uid(), oc: "", sku: "", desc: "", categoria: "Batería", cantidad: "", fobUnit: "", pesoPartida: "" }])} className="text-xs font-medium text-stone-500 hover:text-stone-800">+ Agregar partida manual</button>
          </div>
          <p className="text-[11px] text-stone-500">Con facturas cargadas, usa <b>Desglosar por factura</b> (es el flujo normal: separa baterías y controles de cada sistema). <b>Auto‑asignar</b> es solo para captura sin factura.</p>
          {empateMsg && <p className="text-[11px] text-teal-700 font-medium">{empateMsg}</p>}
        </div>
      </Section>

      {gruposFactura.length > 0 && (
        <Section n="2b" t="Órdenes de compra (Books)" r={`${gruposFactura.length} factura${gruposFactura.length > 1 ? "s" : ""}`}>
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3 justify-between">
              <div className="text-[11px] text-stone-500">
                Pedimento <b className="font-mono text-stone-700">{ped.numero || "—"}</b> · {ped.fecha || "—"} · TC <b className="font-mono text-stone-700">{tc || "—"}</b> · {gruposFactura.length} factura{gruposFactura.length > 1 ? "s" : ""}
              </div>
              <button onClick={buscarOCs} disabled={buscandoOC} className="px-4 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-40">{buscandoOC ? "Buscando…" : "🔎 Auto-buscar OC en Books"}</button>
            </div>
            {ocMsg && <p className="text-[11px] text-stone-600">{ocMsg}</p>}
            <div className="divide-y divide-stone-100 border border-stone-200 rounded-lg">
              {gruposFactura.map((g) => (
                <div key={g.factura} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="text-xs">
                    <span className="font-mono font-semibold">{g.factura}</span>
                    <span className="ml-3 text-stone-500">{g.qty} pzas · ${mx0(g.fobUSD)} USD</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] uppercase tracking-widest text-stone-400">OC</span>
                    <input list="pendpos" value={g.oc} onChange={(e) => setOcGrupo(g.ids, e.target.value.toUpperCase())} placeholder="PO-…" className={inp + " font-mono max-w-[180px]"} />
                  </div>
                </div>
              ))}
              <datalist id="pendpos">{pendPOs.map((n) => <option key={n} value={n} />)}</datalist>
            </div>
            <p className="text-[10px] text-stone-400">El botón trae las OC de Renon <strong>pendientes por surtir</strong> y propone una por factura (estimada, por equipos/guía). <strong>Confírmala o cámbiala a mano</strong> — al escribir en el campo aparecen las OC pendientes para elegir. Se copia a todos los SKU de esa factura.</p>
          </div>
        </Section>
      )}

      {mixto && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg px-4 py-3 text-xs text-amber-900">
          ⚠ Embarque mixto (categorías con IGI distinto). Captura el IGI <strong>manual por partida</strong> tal como viene en el cuadro de liquidación del pedimento — no lo prorratees por valor.
        </div>
      )}

      <Section n="3" t="Incrementables" r={`Capitaliza $${mx0(calc.lineas.reduce((a, b) => a + b.incr, 0))}`}>
        <div className="divide-y divide-stone-100">
          {incs.map((c) => (
            <div key={c.id} className="p-3 grid grid-cols-2 md:grid-cols-12 gap-2 items-end">
              <div className="md:col-span-3"><Lbl>Concepto</Lbl><input className={inp} value={c.concepto} onChange={(e) => upd(setIncs)(c.id, "concepto", e.target.value)} /></div>
              <div className="md:col-span-2"><Lbl>Proveedor</Lbl><input className={inp} value={c.proveedor} onChange={(e) => upd(setIncs)(c.id, "proveedor", e.target.value)} /></div>
              <div className="md:col-span-2"><Lbl>Importe</Lbl><div className="flex gap-1">
                <input type="number" step="0.01" disabled={c.metodo === "manual"} className={inp + " font-mono text-right disabled:bg-stone-100"} value={c.metodo === "manual" ? "" : c.monto} onChange={(e) => upd(setIncs)(c.id, "monto", e.target.value)} />
                <select className={inp + " w-14 font-mono"} value={c.moneda} onChange={(e) => upd(setIncs)(c.id, "moneda", e.target.value)}><option>MXN</option><option>USD</option></select>
              </div></div>
              <div className="md:col-span-2"><Lbl>Prorrateo</Lbl><select className={inp} value={c.metodo} onChange={(e) => upd(setIncs)(c.id, "metodo", e.target.value)}>{Object.entries(METODOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div className="md:col-span-2"><Lbl>Documento</Lbl><select className={inp} value={c.estadoDoc} onChange={(e) => upd(setIncs)(c.id, "estadoDoc", e.target.value)}>{Object.entries(ESTADOS_DOC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
              <div className="md:col-span-1">
                <Lbl>Costo</Lbl>
                <button onClick={() => upd(setIncs)(c.id, "capitaliza", !c.capitaliza)}
                  className={`w-full px-1 py-1.5 text-[11px] font-medium rounded border ${c.capitaliza ? "bg-teal-50 border-teal-400 text-teal-800" : "bg-stone-100 border-stone-300 text-stone-500"}`}>
                  {c.capitaliza ? "Sí" : "No"}
                </button>
              </div>
              {c.extra && (
                <div className="md:col-span-12 flex items-center gap-3 -mt-1">
                  <label className="text-[11px] text-teal-700 cursor-pointer">
                    📎 Adjuntar cotización/factura
                    <input type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upd(setIncs)(c.id, "adjunto", f.name); }} />
                  </label>
                  {c.adjunto && <span className="text-[11px] font-mono text-stone-500">{c.adjunto}</span>}
                  <button onClick={() => setIncs((s) => s.filter((x) => x.id !== c.id))} className="text-[11px] text-stone-400 hover:text-red-600 ml-auto">quitar concepto</button>
                </div>
              )}
              {c.metodo === "manual" && calc.lineas.length > 0 && (
                <div className="md:col-span-12 pl-2 border-l-2 border-amber-400 mt-1">
                  <p className="text-[10px] uppercase tracking-widest text-stone-500 mb-1">IGI por partida (del cuadro de liquidación)</p>
                  {(() => {
                    const h = manualHuerfano(c, calc.lineas);
                    if (!h.monto) return null;
                    const vivos = new Set(calc.lineas.map((l) => l.id));
                    return (
                      <div className="mb-2 text-[11px] bg-red-50 border border-red-300 rounded p-2 text-red-800">
                        ⚠ <strong>${mx(h.monto)}</strong> de {c.concepto || "este concepto"} quedaron <strong>huérfanos</strong>: están capturados contra {h.ids.length} partida(s) que ya no existen (se volvieron a armar las partidas), así que <strong>no se están prorrateando</strong> — valen cero en el costo. Vuelve a capturarlos en los campos de abajo.
                        <button onClick={() => setIncs((s) => s.map((x) => (x.id === c.id ? { ...x, manual: Object.fromEntries(Object.entries(x.manual || {}).filter(([k]) => vivos.has(k))) } : x)))}
                          className="ml-2 underline font-medium">quitar lo huérfano</button>
                      </div>
                    );
                  })()}
                  <div className="flex flex-wrap gap-2">
                    {calc.lineas.map((l) => (
                      <div key={l.id} className="w-36"><span className="block text-[11px] font-mono text-stone-500 truncate">{l.sku}</span>
                        <input type="number" step="0.01" className={inp + " font-mono text-right"} value={c.manual?.[l.id] || ""} onChange={(e) => setIncs((s) => s.map((x) => (x.id === c.id ? { ...x, manual: { ...x.manual, [l.id]: e.target.value } } : x)))} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="px-3 pt-3">
          <BandaChecksum lineas={calc.lineas} incs={incs} tc={tc} />
        </div>
        <div className="px-3 py-3 border-t border-stone-200 flex flex-wrap items-center gap-4">
          <button onClick={() => setIncs((s) => [...s, { id: uid(), concepto: "", proveedor: "", monto: "", moneda: "MXN", metodo: "valor", capitaliza: true, estadoDoc: "estimado", manual: {}, extra: true, adjunto: "" }])}
            className="text-xs font-medium text-teal-700">+ Agregar costo extra (maniobra, flete adicional, otro)</button>
          {calc.noCap > 0 && <span className="text-[11px] font-mono text-stone-500">Fuera del costo (IVA acreditable): ${mx0(calc.noCap)}</span>}
        </div>
      </Section>

      <Section n="3b" t="Adjuntos de la importación" r="Cotizaciones, facturas, packing list, etc.">
        <div className="p-4">
          <label className="inline-block px-3 py-2 bg-emerald-700 text-white text-xs font-medium rounded cursor-pointer hover:bg-emerald-800">
            + Adjuntar archivo
            <input type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setAdjuntos((a) => [...a, f.name]); e.target.value = ""; } }} />
          </label>
          {adjuntos.length > 0 && (
            <ul className="mt-3 space-y-1">
              {adjuntos.map((nombre, i) => (
                <li key={i} className="flex items-center justify-between text-xs font-mono text-stone-600 border-b border-stone-100 py-1">
                  <span>📎 {nombre}</span>
                  <button onClick={() => setAdjuntos((a) => a.filter((_, j) => j !== i))} className="text-stone-400 hover:text-red-600">quitar</button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-stone-400">Se guarda el nombre del archivo como referencia. El adjunto físico va en Zoho, ligado al bill del proveedor.</p>
        </div>
      </Section>

      <Section n="4" t="Costo unitario provisional">
        {calc.lineas.length === 0 ? <p className="p-6 text-sm text-stone-500">Captura partidas para ver el costo.</p> : (
          <div className="divide-y divide-stone-100">
            {calc.lineas.map((l) => {
              const vig = catalogo[l.sku]?.costoVigente;
              return (
                <div key={l.id} className="p-4 flex flex-wrap items-baseline justify-between gap-2">
                  <div><span className="font-mono text-sm font-semibold">{l.sku}</span><span className="ml-2 text-xs text-stone-500">{catalogo[l.sku]?.descripcion || l.desc}</span></div>
                  <div className="text-right font-mono text-xs text-stone-500">
                    {vig != null && <span className="mr-4">Zoho hoy ${mx(vig)}</span>}
                    <span className="text-sm font-semibold text-amber-700">landed ${mx(l.unit)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="p-4 border-t border-stone-200 flex gap-2">
          <button onClick={guardar} disabled={!ped.numero.trim() || !tc || !calc.lineas.length || faltanOC || !!yaExiste} className="px-4 py-2 bg-emerald-700 text-white text-sm font-medium rounded hover:bg-emerald-800 disabled:opacity-40">{editando ? "Guardar cambios" : "Guardar como provisional"}</button>
          <button onClick={onCancel} className="px-4 py-2 border border-stone-300 text-sm rounded">Cancelar</button>
          {/* EL AVISO TIENE QUE MANDAR A ALGO QUE ESTE EN PANTALLA.  [20-nov-2026]
              Decia «captura la OC de cada factura (seccion 2b)» siempre — pero
              la 2b solo existe si hay facturas cargadas, y sin facturas no hay
              donde poner la OC ni forma de cumplirlo. Jesus, 19-nov: «no puedo
              avanzar, no me aparece la seccion 2b». No le faltaba encontrarla:
              no estaba. Cada factura es una OC de Books —`docs/costeo-
              importaciones.md`— asi que lo que falta en ese caso son las
              facturas, y eso es lo que se dice. */}
          {faltanOC && (gruposFactura.length
            ? <span className="text-xs text-amber-700">⚠ Falta la OC de cada factura. Captúralas en la <strong>sección 2b</strong>, abajo de Mercancía.</span>
            : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-amber-700">⚠ Falta la <strong>OC de Books</strong>. Lo normal es subir las <strong>facturas del proveedor</strong> en el paso 1 y presionar <strong>🧩 Desglosar por factura</strong>, porque cada factura lleva su OC y esa liga es la que cuesta la importación. Si esta importación va con una sola orden, captúrala aquí:</span>
                <input value={ped.ocZoho || ""} onChange={(e) => setPed((o) => ({ ...o, ocZoho: e.target.value }))}
                  placeholder="PO-02601"
                  className="px-2 py-1 text-sm font-mono bg-white border border-amber-400 rounded w-36 focus:outline-none focus:ring-2 focus:ring-amber-500" />
              </div>
            ))}
        </div>
      </Section>

      <Section n="5" t="Prorrateo detallado (vista equipo)" r="Costo landed por SKU · exportable">
        <ProrrateoDetalle pedNumero={ped.numero} lineas={calc.lineas} incs={incs} tc={tc} catalogo={catalogo} setPartidas={setPartidas} />
      </Section>

      <Section n="6" t="Resumen de la importación" r="Totales de lo gastado">
        {(() => {
          const fobUSD = calc.lineas.reduce((a, l) => a + (+l.fobUnit || 0) * l.cant, 0);
          // Suma lo ANCLADO, no lo capturado: si el resumen suma un IGI huerfano,
          // el total cuadra en pantalla y el costo por pieza sale bajo. [20-nov-2026]
          const incsRes = incs.map((c) => ({ concepto: c.concepto, mxn: c.metodo === "manual" ? manualVivo(c, calc.lineas) : (c.moneda === "USD" ? (+c.monto || 0) * tc : (+c.monto || 0)), cap: c.capitaliza })).filter((x) => x.mxn > 0);
          const huerfanos = incs.map((c) => ({ concepto: c.concepto, ...manualHuerfano(c, calc.lineas) })).filter((x) => x.monto > 0);
          const mods = calc.lineas.map((l) => ({ l, w: wDeLinea(l, catalogo) })).filter((x) => x.w > 0);
          const wTot = mods.reduce((a, x) => a + x.w * x.l.cant, 0);
          const mxnMods = mods.reduce((a, x) => a + x.l.total, 0);
          const capMXN = incsRes.filter((x) => x.cap).reduce((a, b) => a + b.mxn, 0);
          const noCapMXN = incsRes.filter((x) => !x.cap).reduce((a, b) => a + b.mxn, 0);
          const landed = calc.lineas.reduce((a, l) => a + l.total, 0);
          const kpi = (t, v) => (<div className="bg-stone-50 rounded-lg p-3"><p className="text-[10px] uppercase tracking-widest text-stone-400">{t}</p><p className="text-sm font-semibold font-mono mt-0.5">{v}</p></div>);
          return (
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {kpi("Artículos (pzas)", mx0(calc.totC))}
                {kpi("Renglones / SKU", calc.lineas.length)}
                {kpi("Equipos FOB (USD)", "$" + mx0(fobUSD))}
                {kpi("Equipos FOB (MXN)", "$" + mx0(calc.totV))}
                {kpi("Incrementables (capitalizan)", "$" + mx0(capMXN))}
                {kpi("IVA acreditable", "$" + mx0(noCapMXN))}
                {kpi("Costo landed total (MXN)", "$" + mx0(landed))}
                {kpi("Costo landed total (USD)", tc ? "$" + mx0(landed / tc) : "—")}
                {kpi("OC que amparan", ocsAmparan.length || "—")}
                {wTot > 0 && kpi("Potencia importada (kWp)", mx(wTot / 1000))}
                {wTot > 0 && kpi("Panel · costo por watt", "$" + (mxnMods / wTot).toFixed(2) + " MXN" + (tc ? " · $" + (mxnMods / wTot / tc).toFixed(3) + " USD" : ""))}
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">Desglose de lo gastado (MXN)</p>
                <table className="w-full text-xs">
                  <tbody>
                    <tr className="border-b border-stone-100"><td className="py-1">Equipos (FOB)</td><td className="text-right font-mono">${mx0(calc.totV)}</td><td className="pl-3 text-stone-400">equipos</td></tr>
                    {incsRes.map((x) => (<tr key={x.concepto} className="border-b border-stone-100"><td className="py-1">{x.concepto}</td><td className="text-right font-mono">${mx0(x.mxn)}</td><td className="pl-3 text-stone-400">{x.cap ? "capitaliza" : "acreditable"}</td></tr>))}
                    <tr className="border-t-2 border-stone-200 font-semibold"><td className="py-1.5">Costo landed total (equipos + capitalizables)</td><td className="text-right font-mono">${mx0(landed)}</td><td className="pl-3 text-stone-400">MXN{tc ? ` · $${mx0(landed / tc)} USD` : ""}</td></tr>
                    <tr className="font-semibold"><td className="py-1">Desembolso total (landed + IVA)</td><td className="text-right font-mono">${mx0(landed + noCapMXN)}</td><td className="pl-3 text-stone-400">MXN{tc ? ` · $${mx0((landed + noCapMXN) / tc)} USD` : ""}</td></tr>
                  </tbody>
                </table>
                {ocsAmparan.length > 0 && <p className="mt-2 text-[11px] text-stone-500">OC que amparan: <span className="font-mono">{ocsAmparan.join(", ")}</span></p>}
                {huerfanos.length > 0 && (
                  <p className="mt-2 text-[11px] bg-red-50 border border-red-300 rounded p-2 text-red-800">
                    ⚠ Además hay <strong>${mx(huerfanos.reduce((a, b) => a + b.monto, 0))}</strong> capturados en {huerfanos.map((x) => x.concepto || "manual").join(", ")} que <strong>no están en estos totales</strong> porque quedaron anclados a partidas que ya no existen. Arriba, en Incrementables, dice cuáles.
                  </p>
                )}
              </div>
              <PrecioPorWatt lineas={calc.lineas} catalogo={catalogo} tc={tc} />
              <BandaChecksum lineas={calc.lineas} incs={incs} tc={tc} />
            </div>
          );
        })()}
      </Section>
    </div>
  );
}

/* ---------- Detalle / cierre de pedimento ---------- */
function DetallePedimento({ ped, catalogo, saveCatalogo, pedimentos, savePedimentos, setAviso, onBack, onEdit }) {
  const st = estadoPedimento(ped);
  const [confirmandoEdit, setConfirmandoEdit] = useState(false);
  const [confirmandoCerrar, setConfirmandoCerrar] = useState(false);
  const calc = useMemo(() => prorratear(ped.partidas, ped.incrementables, ped.tc), [ped]);

  const setEstadoDoc = (incId, val) => {
    const nuevo = { ...ped, incrementables: ped.incrementables.map((i) => (i.id === incId ? { ...i, estadoDoc: val } : i)) };
    savePedimentos(pedimentos.map((p) => (p.id === ped.id ? nuevo : p)));
  };
  const setMonto = (incId, val) => {
    const nuevo = { ...ped, incrementables: ped.incrementables.map((i) => (i.id === incId ? { ...i, monto: +val || 0 } : i)) };
    savePedimentos(pedimentos.map((p) => (p.id === ped.id ? nuevo : p)));
  };

  const cerrar = () => {
    const c = { ...catalogo };
    const alertas = [];
    // UN PEDIMENTO NO SE CIERRA DOS VECES.  [20-nov-2026]
    //
    // El 6002798 estaba cargado dos veces y se cerro dos veces, asi que cada
    // SKU del contenedor Renon quedo con su movimiento repetido en la historia:
    // 72 baterias contadas 144, el ECUBE60 contado CUATRO veces. Eso inflo las
    // existencias y metio el mismo costo al promedio tantas veces como se
    // cerro. `docs/costeo-importaciones.md` ya lo traia anotado como pendiente.
    //
    // El candado de carga duplicada (19-nov) evita que vuelva a entrar dos
    // veces; esto evita que un mismo pedimento sume dos veces aunque ya este
    // adentro.
    const yaCerrado = Object.values(c).some((a) => (a?.historia || []).some(
      (h) => digitosPed(h.pedimento) && digitosPed(h.pedimento) === digitosPed(ped.numero)));
    if (yaCerrado) {
      setAviso({ t: "err", m: `El pedimento ${fmtPedimento(ped.numero)} ya está en la historia de costos: cerrarlo otra vez contaría su material dos veces. No se hizo nada.` });
      return;
    }
    // Dinero capturado contra partidas muertas: avisar antes de que el cierre
    // lo entierre en el promedio. [20-nov-2026]
    (ped.incrementables || []).forEach((i) => {
      const h = manualHuerfano(i, calc.lineas);
      if (h.monto > 0) alertas.push(`${i.concepto || "manual"}: $${mx(h.monto)} quedaron HUÉRFANOS (anclados a partidas que ya no existen) y NO se prorratearon — el costo salió más bajo de lo real`);
    });
    calc.lineas.forEach((l) => {
      const sku = l.sku.trim().toUpperCase();
      const a = c[sku] || { descripcion: l.desc, categoria: l.categoria, existencia: 0, costoVigente: l.unit, historia: [] };
      const prov = ped.provisional?.find((x) => x.sku === l.sku)?.unit;
      if (prov != null && Math.abs(l.unit - prov) / (prov || 1) > UMBRAL) alertas.push(`${sku}: real difiere ${((l.unit - prov) / prov * 100).toFixed(1)}% del provisional`);
      const exist = a.existencia || 0;

      // ── LA PRIMERA IMPORTACION MEDIDA FIJA; LAS SIGUIENTES PROMEDIAN ──────
      //
      // Decision de Fran, 20-nov-2026: «que lo empiece a promediar no en lo
      // historico que esta en Zoho anterior, sino a partir de los movimientos
      // y costos» que la app si midio.
      //
      // Hasta hoy el promedio se encadenaba sobre `costoVigente`, que para un
      // SKU que la app nunca habia costeado es un numero HEREDADO: lo que
      // alguien capturo a mano en Zoho, o la semilla del catalogo. Mezclarlo
      // con un aterrizado medido no da un promedio, da un numero sin dueño.
      //
      // Paso tal cual con SARK12K: Zoho traia 93,000 estimados a mano, la
      // semilla del catalogo traia 66,042, y el aterrizado medido de la
      // importacion 6004711 fue 77,850.54. Se promedio contra los 66,042 y
      // salio 68,403.94 — ni el estimado, ni la medicion, ni nada que alguien
      // pudiera defender. Son 25 piezas de inventario.
      //
      // Es la misma regla que Fran ya habia aplicado en octubre con los paneles
      // PSP7460 (`docs/costeo-importaciones.md`, seccion 7): el costo previo
      // era un FOB viejo capturado a mano, y promediarlo «habria metido
      // basura». Ahora es regla, no decision caso por caso.
      //
      // `yaMedido` mira la HISTORIA, no el costo: lo que importa es si esta app
      // llego a costear este SKU con documentos alguna vez.
      // ── EL PROMEDIO SE ARMA SOLO CON LO MEDIDO. [20-nov-2026] ─────────────
      //
      // Fran: «el error es considerar la existencia + lo que estamos
      // importando».
      //
      // Hasta hoy el promedio ponderaba con `existencia`, que NO es un
      // inventario: es una foto de Zoho del 31-jul-2026 escrita a mano en la
      // semilla del catalogo, mas cada pedimento cerrado desde entonces. No le
      // resta una venta, no le suma una compra nacional y nunca le vuelve a
      // preguntar a Zoho. Ponderar un costo con ese numero es ponderar con un
      // contador, no con piezas.
      //
      // Pasó con PTBG485: la OC era de 936 paneles que entraron en dos
      // embarques, 144 (ped. 6004840) y 792 (ped. 6004712). La app los sumo
      // ENCIMA de los 936 que ya traia y ponderó con 1,080 piezas a las que
      // ademas les habia estampado el costo del embarque chico. Salio 2,284.88
      // cuando los 936 paneles costaron 1,992,274 — 2,128.50 cada uno.
      //
      // Ahora: promedio = Σ(piezas medidas × landed) / Σ(piezas medidas),
      // sobre la historia de importaciones de ESTA app, incluida la que se esta
      // cerrando. Tres cosas se arreglan solas:
      //   · el resultado amarra con el dinero que salio del banco;
      //   · da lo mismo el ORDEN en que se cierren los pedimentos (antes, cerrar
      //     el 4712 primero daba 2,100.06 y al reves 2,284.88);
      //   · una existencia equivocada —inflada, vieja o contada dos veces— ya no
      //     puede mover el costo.
      //
      // Lo que se deja atras: las piezas que la app nunca midio adoptan el
      // promedio medido. Hoy tampoco tenian costo propio — tenian el que les
      // estampo la primera medicion, que es peor: el de UN solo embarque.
      const medidos = [
        ...(a.historia || []).filter((h) => (+h.qty || 0) > 0 && (+h.unitCost || 0) > 0),
        { qty: l.cant, unitCost: l.unit },
      ];
      const qtyMedida = medidos.reduce((x, h) => x + (+h.qty || 0), 0);
      const valMedido = medidos.reduce((x, h) => x + (+h.qty || 0) * (+h.unitCost || 0), 0);
      const nuevoProm = qtyMedida ? valMedido / qtyMedida : l.unit;
      const yaMedido = (a.historia || []).length > 0;
      if (!yaMedido && Math.abs(l.unit - (+a.costoVigente || 0)) > 0.01) {
        alertas.push(`${sku}: primera importación medida — se fija en $${mx(l.unit)} y se deja de usar el costo heredado de $${mx(+a.costoVigente || 0)}`);
      }
      if (exist > qtyMedida) {
        alertas.push(`${sku}: el promedio se armó con las ${mx0(qtyMedida)} piezas que esta app ha medido; la existencia dice ${mx0(exist)} y esa diferencia ya no afecta el costo`);
      }
      // ── EL CIERRE YA NO LE SUMA PIEZAS A LA EXISTENCIA. [20-nov-2026] ─────
      //
      // Fran: «quitar la suma de la existencia + lo que estamos importando».
      //
      // El material se recibe en Zoho cuando llega al almacen; el pedimento se
      // costea despues. Sumarle aqui las piezas del pedimento las cuenta DOS
      // VECES: una cuando Zoho las recibio y otra cuando se cierra el costo.
      // Eso fue lo que inflo al PTBG485 a 1,872 cuando la OC era de 936.
      //
      // Reparto de trabajo, y queda asi: **Zoho cuenta piezas, esta app mide
      // costos**. El cierre ya no toca `existencia` — y como el promedio
      // tampoco la usa, un numero viejo en ese campo ya no puede ensuciar nada.
      c[sku] = {
        ...a,
        promedioPendiente: nuevoProm,
        // Queda escrito desde cuando la app costea este SKU: a partir de aqui
        // el promedio se construye solo con mediciones.
        ...(yaMedido ? {} : { costeaDesde: ped.fecha }),
        historia: [...(a.historia || []), {
          fecha: ped.fecha, pedimento: ped.numero, qty: l.cant, unitCost: l.unit,
          avgResult: nuevoProm, estado: "final",
          // Con que se armo el promedio, para poder rehacerlo sin adivinar.
          baseQty: qtyMedida, baseVal: Math.round(valMedido * 100) / 100,
          ...(yaMedido ? {} : { fija: true, heredado: +a.costoVigente || 0 }),
        }],
      };
    });
    saveCatalogo(c);
    savePedimentos(pedimentos.map((p) => (p.id === ped.id ? { ...ped, cerrado: true } : p)));
    setAviso({ t: alertas.length ? "err" : "ok", m: alertas.length ? `Cerrado con avisos: ${alertas.join(" · ")}. Revisa antes de enviar a Zoho.` : `Pedimento ${ped.numero} cerrado. Nuevos promedios listos en Artículos para enviar a Zoho.` });
    onBack();
  };

  const inp = "px-2 py-1 text-sm bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3"><h2 className="text-sm font-semibold font-mono">{ped.numero}</h2><EstadoBadge estado={st} /></div>
        <div className="flex items-center gap-2">
          {!ped.cerrado && onEdit && (confirmandoEdit ? (
            <span className="flex items-center gap-1.5 text-xs">
              <span className="text-amber-700 font-medium">¿Seguro que quieres editar?</span>
              <button onClick={onEdit} className="px-2 py-1 bg-amber-600 text-white rounded font-medium hover:bg-amber-700">Sí, editar</button>
              <button onClick={() => setConfirmandoEdit(false)} className="px-2 py-1 border border-stone-300 rounded hover:bg-stone-50">No</button>
            </span>
          ) : (
            <button onClick={() => setConfirmandoEdit(true)} className="px-3 py-1.5 border border-stone-300 text-stone-700 text-xs font-medium rounded hover:bg-stone-50">✏️ Editar</button>
          ))}
          <button onClick={onBack} className="text-xs text-stone-500 hover:text-stone-800">← Volver</button>
        </div>
      </div>

      <Section n="·" t="Facturas de incrementables">
        <p className="px-4 pt-3 text-xs text-stone-500">Conforme llegan las facturas reales, cambia cada renglón de Estimado a Factura final. El pedimento se cierra cuando todo está en factura final.</p>
        <div className="divide-y divide-stone-100 mt-2">
          {ped.incrementables.filter((i) => i.capitaliza).map((i) => (
            <div key={i.id} className="px-4 py-2 flex flex-wrap items-center justify-between gap-2">
              <div><span className="text-sm">{i.concepto}</span><span className="ml-2 text-[11px] text-stone-400">{i.proveedor}</span></div>
              <div className="flex items-center gap-2">
                {i.metodo !== "manual" && <input type="number" disabled={ped.cerrado} value={i.monto || ""} onChange={(e) => setMonto(i.id, e.target.value)} className={inp + " w-28 font-mono text-right"} />}
                <span className="text-[10px] font-mono text-stone-400 w-8">{i.moneda}</span>
                <select disabled={ped.cerrado} value={i.estadoDoc} onChange={(e) => setEstadoDoc(i.id, e.target.value)} className={inp + ` ${i.estadoDoc === "final" ? "text-teal-700" : "text-amber-700"}`}>
                  {Object.entries(ESTADOS_DOC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section n="·" t="Resumen" r="Precio por watt y revisión contra el IVA del papel">
        <div className="p-4 space-y-3">
          <PrecioPorWatt lineas={calc.lineas} catalogo={catalogo} tc={ped.tc} />
          <BandaChecksum lineas={calc.lineas} incs={ped.incrementables} tc={ped.tc} />
          {(() => {
            const h = (ped.incrementables || []).map((i) => ({ c: i.concepto, ...manualHuerfano(i, calc.lineas) })).filter((x) => x.monto > 0);
            if (!h.length) return null;
            return (
              <p className="text-[11px] bg-red-50 border border-red-300 rounded p-2 text-red-800">
                ⚠ <strong>${mx(h.reduce((a, b) => a + b.monto, 0))}</strong> de {h.map((x) => x.c || "manual").join(", ")} quedaron <strong>huérfanos</strong>: anclados a partidas que ya no existen, así que no entraron al costo{ped.cerrado ? " con el que se cerró" : ""}.
              </p>
            );
          })()}
        </div>
      </Section>

      <Section n="·" t="Costo landed actual">
        <div className="divide-y divide-stone-100">
          {calc.lineas.map((l) => {
            const prov = ped.provisional?.find((x) => x.sku === l.sku)?.unit;
            const d = prov != null ? (l.unit - prov) / prov : 0;
            const w = wDeLinea(l, catalogo);
            return (
              <div key={l.id} className="px-4 py-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span><span className="font-mono font-semibold">{l.sku}</span><span className="ml-2 text-xs text-stone-500">{l.desc}</span></span>
                <span className="font-mono text-xs text-stone-500">
                  {prov != null && <span className="mr-3">prov ${mx(prov)}</span>}
                  <span className="text-sm font-semibold text-amber-700">${mx(l.unit)}</span>
                  {w > 0 && <span className="ml-2 text-emerald-700">${(l.unit / w).toFixed(2)}/W{ped.tc ? ` · $${(l.unit / w / ped.tc).toFixed(3)} USD/W` : ""}</span>}
                  {prov != null && Math.abs(d) > 0.0001 && <span className={`ml-2 ${Math.abs(d) > UMBRAL ? "text-red-600" : "text-stone-400"}`}>{d > 0 ? "+" : ""}{(d * 100).toFixed(1)}%</span>}
                </span>
              </div>
            );
          })}
        </div>
        {!ped.cerrado && (
          <div className="p-4 border-t border-stone-200">
            {st === "listo" ? (
              confirmandoCerrar ? (
                <div className="space-y-2">
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded p-2">⚠ <strong>¡AGUAS!</strong> Al cerrar se calcula el nuevo promedio landed de cada SKU y se actualizan los costos del catálogo. <strong>No se deshace fácil.</strong> Ciérralo solo si los montos ya son finales y estás seguro.</p>
                  <div className="flex gap-2">
                    <button onClick={cerrar} className="px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded hover:bg-teal-800">Sí, cerrar y calcular</button>
                    <button onClick={() => setConfirmandoCerrar(false)} className="px-4 py-2 border border-stone-300 text-sm rounded hover:bg-stone-50">Cancelar</button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setConfirmandoCerrar(true)} className="px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded hover:bg-teal-800">Cerrar y calcular nuevo promedio</button>
              )
            ) : (
              <p className="text-xs text-stone-500">Faltan facturas finales. Marca todos los incrementables como <strong>Factura final</strong> para poder cerrar.</p>
            )}
          </div>
        )}
        {ped.cerrado && <div className="p-4 border-t border-stone-200 text-xs text-teal-700">Pedimento cerrado. Los nuevos promedios están en la pestaña Artículos, listos para enviar a Zoho.</div>}
      </Section>
    </div>
  );
}

/* ===================== TAB 3 · FLETES ===================== */
function Fletes({ fletes, saveFletes }) {
  const upd = (id, k, v) => saveFletes(fletes.map((f) => (f.id === id ? { ...f, [k]: v } : f)));
  const inp = "px-2 py-1.5 text-sm bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600";
  return (
    <div className="space-y-4">
      <div><h2 className="text-sm font-semibold">Catálogo de fletes</h2><p className="text-xs text-stone-500">Tarifas fijas editables. Cada nueva importación las toma como estimado inicial; las importaciones ya cerradas no cambian.</p></div>
      <div className="bg-white border border-stone-200 rounded-lg divide-y divide-stone-100">
        {fletes.map((f) => (
          <div key={f.id} className="p-3 grid grid-cols-2 md:grid-cols-12 gap-2 items-end">
            <div className="md:col-span-4"><Lbl>Tramo</Lbl><input className={inp + " w-full"} value={f.tramo} onChange={(e) => upd(f.id, "tramo", e.target.value)} /></div>
            <div className="md:col-span-3"><Lbl>Proveedor</Lbl><input className={inp + " w-full"} value={f.proveedor} onChange={(e) => upd(f.id, "proveedor", e.target.value)} /></div>
            <div className="md:col-span-2"><Lbl>Tarifa fija</Lbl><input type="number" step="0.01" className={inp + " w-full font-mono text-right"} value={f.tarifa} onChange={(e) => upd(f.id, "tarifa", +e.target.value || 0)} /></div>
            <div className="md:col-span-1"><Lbl>Mon.</Lbl><select className={inp + " w-full font-mono"} value={f.moneda} onChange={(e) => upd(f.id, "moneda", e.target.value)}><option>MXN</option><option>USD</option></select></div>
            <div className="md:col-span-2"><Lbl>En pedimento</Lbl><button onClick={() => upd(f.id, "incrementable", !f.incrementable)} className={`w-full px-2 py-1.5 text-xs font-medium rounded border ${f.incrementable ? "bg-teal-50 border-teal-400 text-teal-800" : "bg-stone-100 border-stone-300 text-stone-500"}`}>{f.incrementable ? "Sí declara" : "No declara"}</button></div>
          </div>
        ))}
      </div>
      <button onClick={() => saveFletes([...fletes, { id: uid(), tramo: "", proveedor: "", tarifa: 0, moneda: "MXN", incrementable: false }])} className="text-xs font-medium text-teal-700">+ Agregar tramo</button>
    </div>
  );
}

const nfMrp = new Intl.NumberFormat("es-MX");
const INV_FISICO_KEY = "iso3-inventario-fisico";

/* ---------------------------------------------------------------------------
   EL REPORTE DE INVENTARIO SE CONGELA, IGUAL QUE EL LIBRO DE BANCOS. [9-nov-2026]

   Fran: «lo que exportó Jesús para octubre lo descargó, reportó y ya quedó,
   pero no quedó en la app». Ese es el problema entero. El reporte se arma al
   vuelo con el inventario físico de hoy y lo comprometido de hoy: mañana da
   otro número, y el de octubre ya no existe en ningún lado más que en el CSV
   que alguien bajó.

   Un número que salió de la empresa tiene que poder reconstruirse tal cual se
   mandó. Por eso al cerrar el mes se guarda la FOTO: los renglones, el corte,
   el criterio y quién lo congeló. De ahí en adelante ese mes no se recalcula,
   se consulta —y se vuelve a bajar idéntico si el contador lo pide—.

   Se congela con botón, no solo. Lo decidió Fran: el mes queda cerrado cuando
   alguien dice que ya se reportó, no el día 1 a medianoche, porque el corte
   con el que se reportó no siempre es el último día del mes.
--------------------------------------------------------------------------- */
const INV_CIERRE_PREF = "iso3-inv-cierre-";

const bajarTexto = (texto, nombre, tipo) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([texto], { type: tipo }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

/* El CSV del contador. Vive aquí, y no dentro de la pantalla, porque lo usan
   los dos: el reporte vivo y un mes ya congelado. Tener la plantilla escrita
   dos veces es la forma segura de que el archivo que se vuelve a bajar en
   marzo no sea el que se mandó en noviembre. */
const csvReporteInv = (p) => {
  const r2 = (n) => Math.round((+n || 0) * 100) / 100;
  const col = ["SKU", "Descripcion", "Cantidad", "Costo unitario", "Valor al costo", "Precio de venta", "Valor a la venta"];
  const cuerpo = (p.filas || []).slice()
    .sort((x, y) => y.cant * y.costo - x.cant * x.costo)
    .map((f) => [f.sku, f.desc, f.cant, r2(f.costo), r2(f.cant * f.costo),
                 f.venta == null ? "" : r2(f.venta),
                 f.venta == null ? "" : r2(f.cant * f.venta)].map(csvCell).join(","));
  return "\uFEFF" + [
    "Reporte de inventario - Innovacion Solar",
    `Corte,${p.fechaFisico}`,
    `Criterio,"Existencia fisica de los almacenes propios (ALMACEN CENTRAL y ALMACEN LOGISTICO) que NO esta comprometida a ninguna obra. No incluye RMA, devolucion, desecho, Semi-OK, laboratorio, coordinacion ni almacenes de importacion. El material apartado a un proyecto no se incluye."`,
    `Costo,"Costo de adquisicion del catalogo de Importaciones (promedio ponderado). El precio de venta sale del campo rate de Zoho."`,
    ...(p.politica?.skus
      ? [`Excluidos por politica,"${p.politica.skus} SKU de uso continuo (cable a granel, que se consume en varias obras a la vez) por ${r2(p.politica.valor)} al costo. No se declaran como existencia libre."`]
      : []),
    ...(p.ajustes?.forzados || p.ajustes?.quitados
      ? [`Ajustes manuales,"${p.ajustes.forzados} SKU incluidos a mano pese a estar comprometidos; ${p.ajustes.quitados} quitados del criterio automatico."`]
      : []),
    ...(p.congeladoEl ? [`Mes cerrado,"${p.ym} - congelado el ${String(p.congeladoEl).slice(0, 10)}${p.congeladoPor ? " por " + p.congeladoPor : ""}"`] : []),
    `SKU,${p.tot.skus}`,
    `Piezas,${p.tot.piezas}`,
    `VALOR TOTAL AL COSTO,${r2(p.tot.valor)}`,
    `Valor a precio de venta,${r2(p.tot.valorVenta)}`,
    ...(p.tot.sinVenta ? [`SKU sin precio de venta en Zoho,${p.tot.sinVenta}`] : []),
    "",
    col.map(csvCell).join(","),
    ...cuerpo,
  ].join("\r\n");
};

// Un renglón de CSV con comillas. Pequeño a propósito: el archivo lo generamos
// nosotros, no es un parser de propósito general.
const celdasCsv = (linea) => {
  const out = []; let act = "", dentro = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (dentro) {
      if (c === '"' && linea[i + 1] === '"') { act += '"'; i++; }
      else if (c === '"') dentro = false;
      else act += c;
    } else if (c === '"') dentro = true;
    else if (c === ",") { out.push(act); act = ""; }
    else act += c;
  }
  out.push(act);
  return out;
};

/* Leer un reporte viejo —el CSV que ya se mandó al contador— y devolverlo como
   paquete para congelarlo en su mes. El archivo se guarda tal cual junto con la
   foto: cuando alguien lo vuelva a bajar, baja el que se mandó, no uno nuevo. */
async function leerCsvReporteInv(file) {
  const txt = (await file.text()).replace(/^\uFEFF/, "");
  const lineas = txt.split(/\r?\n/);
  let fechaFisico = "", iCab = -1;
  for (let i = 0; i < lineas.length; i++) {
    const c = celdasCsv(lineas[i]);
    if (c[0] === "Corte" && c[1]) fechaFisico = c[1].trim();
    if (c[0] === "SKU" && /^descripci/i.test(String(c[1] || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) { iCab = i; break; }
  }
  if (iCab < 0) throw new Error("No parece un reporte de inventario: no encontré el renglón de encabezados «SKU, Descripcion…».");
  const num = (v) => { const x = Number(String(v ?? "").replace(/[^0-9.\-]/g, "")); return isFinite(x) ? x : 0; };
  const filas = [];
  for (let i = iCab + 1; i < lineas.length; i++) {
    if (!lineas[i].trim()) continue;
    const c = celdasCsv(lineas[i]);
    if (!c[0]) continue;
    filas.push({ sku: c[0].trim(), desc: String(c[1] || "").trim(), cant: num(c[2]), costo: num(c[3]),
                 venta: String(c[5] || "").trim() === "" ? null : num(c[5]) });
  }
  if (!filas.length) throw new Error("El archivo trae encabezados pero ningún renglón.");
  const tot = {
    skus: filas.length,
    piezas: filas.reduce((t, f) => t + f.cant, 0),
    valor: filas.reduce((t, f) => t + f.cant * f.costo, 0),
    valorVenta: filas.reduce((t, f) => t + (f.venta != null ? f.cant * f.venta : 0), 0),
    sinVenta: filas.filter((f) => f.venta == null).length,
  };
  return { fechaFisico: fechaFisico || "—", fechaComp: "—", filas, tot, csv: txt, origen: "csv" };
}
const ESTATUS_MRP = new Set(["calendarizado", "postventa"]);
const esCalendarizado = (p) => ESTATUS_MRP.has(String(p?.status || "").toLowerCase());
const LOTE_GET_ITEM = 6;   // llamadas en paralelo; subirlo arriesga el rate-limit de Zoho

// Pasada 1 (~10 llamadas): a mano fisico de todo el catalogo.
async function leerAManoFisico(catalogo, onProg) {
  const out = {};
  let page = 1, more = true;
  while (more && page <= 30) {
    onProg?.(`Leyendo articulos... (pag. ${page})`);
    // Status.All, no solo Active: un SKU dado de baja que sigue en un BOM viejo
    // manda a comprar algo que ya no existe, y como no aparecía en el catálogo
    // el MRP lo veía con stock 0 y no había forma de distinguir "no hay" de
    // "ese código ya murió". Ej. real: APL00038 (baja, 0 pzas) vs APLI0038
    // (vigente, 1,429 pzas en almacén).
    const d = await window.zohoBooks({ action: "list_items", params: { per_page: "200", page: String(page), filter_by: "Status.All" } });
    for (const it of (d.items || [])) {
      const sku = String(it.sku || "").toUpperCase();
      if (!sku) continue;
      const cv = catalogo?.[it.sku] ? +catalogo[it.sku].costoVigente : NaN;
      out[sku] = {
        itemId: it.item_id,
        desc: it.name || sku,
        // FISICO a mano. NO stock_on_hand: ese es el contable y en esta operacion
        // difiere muchisimo (ej. BREHV5KW: 784 contable vs 269 fisico).
        activo: String(it.status || "").toLowerCase() === "active",
        aMano: Math.max(0, +it.actual_available_stock || 0),
        comprometido: null,   // null = todavia no se consulto. Nunca 0.
        disponible: null,
        cost: isFinite(cv) && cv > 0 ? cv : (+it.purchase_rate || 0),
      };
    }
    more = d.page_context?.has_more_page; page++;
  }
  return out;
}

// Pasada 2 (1 llamada por SKU, en lotes paralelos): comprometidas y disponible.
// SOLO LOS ALMACENES PROPIOS (18-oct-2026, a peticion de los contadores;
// ampliado el 3-nov-2026 cuando se dio de alta Almacen Logistico).
//
// Zoho tiene once almacenes: RMA -lo que se devuelve al proveedor por
// garantia-, Devolucion, Desecho, Semi-OK, Laboratorio, Coordinacion y dos de
// importacion. El total global los suma todos. SARK30K: 16 globales contra 7
// en Central; los otros nueve son garantias por devolver y laboratorio, que ni
// son vendibles ni son lo que pide el contador.
//
// Esta funcion YA pedia get_item por SKU, que es lo unico que trae
// `warehouses[]`, pero tomaba el global de esa misma respuesta. El Edge
// Function `inventario-sync` escribe el MISMO blob con la misma lista, asi que
// el archivo quedaba con dos definiciones y mandaba quien escribiera al final:
// apretar "Actualizar" en la pantalla le metia al reporte del contador el
// material de RMA y laboratorio, en silencio.
// Los almacenes que SON nuestro inventario disponible. Era solo Central hasta
// que el 3-nov-2026 se dio de alta "Almacen Logistico" y los 864 paneles del
// pedimento 6004655 aterrizaron ahi: 1.5 M que esta pantalla no veia.
// Es una lista a proposito; agregar uno es una coma, no un cambio de logica.
const ALMACENES_NUESTROS = ["4053294000001024003", "4053294000001520157"];

async function completarComprometido(items, orden, onProg) {
  // Se pregunta por los activos Y por los de baja que traigan existencia: un
  // SKU muerto con piezas en algun almacen sigue siendo dinero, y sin
  // preguntar no hay forma de saber si esas piezas estan en Central.
  const skus = orden.filter((s) => items[s]?.itemId && (items[s]?.activo !== false || (+items[s]?.aMano || 0) > 0));
  const preguntados = new Set(skus);
  let hechos = 0;
  for (let i = 0; i < skus.length; i += LOTE_GET_ITEM) {
    const lote = skus.slice(i, i + LOTE_GET_ITEM);
    await Promise.all(lote.map(async (sku) => {
      try {
        const d = await window.zohoBooks({ action: "get_item", params: { item_id: items[sku].itemId } });
        const it = d.item || {};
        const alms = (it.warehouses || []).filter((w) => ALMACENES_NUESTROS.includes(String(w.warehouse_id)));
        // El "a mano" se CORRIGE aqui: el de la pasada barata es el global,
        // porque el listado de Zoho no desglosa por almacen.
        if (alms.length) items[sku].aMano = alms.reduce((a, w) => a + Math.max(0, +w.warehouse_actual_available_stock || 0), 0);
        const comp = alms.length
          ? alms.reduce((a, w) => a + Math.max(0, +w.warehouse_actual_committed_stock || 0), 0)
          : Math.max(0, +it.actual_committed_stock || 0);
        items[sku].comprometido = comp;
        // OJO: el disponible PUEDE SER NEGATIVO (comprometido de mas). No envolver
        // en Math.max(0, ...): ese negativo es justo la senal util de la pantalla.
        items[sku].disponible = alms.some((w) => w.warehouse_actual_available_for_sale_stock != null)
          ? alms.reduce((a, w) => a + (+w.warehouse_actual_available_for_sale_stock || 0), 0)
          : (items[sku].aMano - comp);
      } catch { /* si un SKU falla queda en null y la tabla muestra "-" */ }
    }));
    hechos += lote.length;
    onProg?.(`Comprometidas: ${hechos}/${skus.length}`, { ...items });
  }
  // A lo que no se pregunto no se le conoce el Central, y el global NO sirve de
  // sustituto: es justo lo que inflaba el reporte. Se deja en cero, que es lo
  // unico afirmable de un SKU que ya venia sin existencia global.
  for (const sku of Object.keys(items)) {
    if (preguntados.has(sku)) continue;
    items[sku].aMano = 0;
    items[sku].comprometido = 0;
    items[sku].disponible = 0;
  }
  return items;
}

/* MRP fechado: "qué se necesita en obra y cuándo", agrupado por fecha de
   instalación y dentro por hito. Es la vista que pidió Fran: no por fecha de
   compra, sino por cuándo se necesita según el calendario. */
/* Buscar un SKU en TODOS los proyectos del feed, estén o no calendarizados.
   A diferencia del resto del MRP, aquí no se filtra por estatus ni por fecha:
   la pregunta es "¿dónde se usa esto?", no "¿qué compro?". */
// Los SKU que nunca entran al reporte del contador. Se guarda la lista de los
// APAGADOS y no la de los buenos: un SKU nuevo entra al reporte solo, y de un
// lado el error es reportar de mas -se corrige- y del otro es declarar menos
// inventario del que hay, que es el error que no se ve.
const REPFUERA_KEY = "iso3-inv-reporte-fuera";

function Inventario({ catalogo, saveCatalogo, setAviso, correo }) {
  const [busca, setBusca] = useState("");
  const q = busca.trim().toLowerCase();
  // ---- Existencias FISICAS netas de la empresa, como las reporta Zoho. Cache + refresco diario. ----
  const [fis, setFis] = useState(null);              // { [SKU]: {itemId, desc, aMano, comprometido, disponible, cost} }
  const [fisFecha, setFisFecha] = useState("");
  const [fisProg, setFisProg] = useState("");
  const fisRef = useRef(false);
  const [soloMrp, setSoloMrp] = useState(false);      // filtrar: solo SKU en proyectos activos
  const [mrpSkus, setMrpSkus] = useState({});         // sku(may) -> [{ov,name}] de proyectos activos del feed IS-PMT
  const noConn = typeof window.zohoBooks !== "function";

  const refrescarFisico = async () => {
    if (noConn || fisRef.current) return;
    fisRef.current = true;
    try {
      // 1) A mano de todo el catalogo: la tabla ya sirve en segundos.
      const base = await leerAManoFisico(catalogo, setFisProg);
      setFis({ ...base }); setFisFecha(hoy());
      // Se guarda YA, con el a mano. La segunda pasada son ~2,200 llamadas y si
      // alguien cierra la pestaña antes de que termine, el blob nunca se escribía
      // y el MRP se quedaba sin stock. Mejor guardar dos veces que ninguna.
      // NO se guarda todavia: en este punto `base` solo trae el "a mano" y los
      // comprometidos vienen vacios. Guardarlo aqui pisaba el blob que dejo el
      // cron de madrugada con 2,307 nulos — le borraba el trabajo a la sincronia
      // a quien nada mas abriera la pestana.
      // 2) Los caros primero: mayor valor = mayor consecuencia si esta mal.
      const orden = Object.keys(base).sort((a, b) => (base[b].aMano * base[b].cost) - (base[a].aMano * base[a].cost));
      await completarComprometido(base, orden, (txt, parcial) => { setFisProg(txt); setFis(parcial); });
      const fecha = hoy();
      setFis({ ...base }); setFisFecha(fecha);
      // Misma regla que la sincronia de madrugada: un inventario con huecos es
      // peor que uno viejo. Un comprometido en blanco se lee como "no hay nada
      // apartado", y eso hace vender material que ya tiene duenno.
      try {
        const vals = Object.values(base);
        const huecos = vals.filter((x) => x?.comprometido == null).length;
        if (vals.length && huecos / vals.length > 0.02) {
          setAviso({ t: "err", m: `Zoho no contestó por ${huecos} de ${vals.length} artículos. Se conserva el inventario anterior en vez de guardarlo con huecos.` });
        } else {
          await window.storage?.set(INV_FISICO_KEY, JSON.stringify({ fecha, items: base }));
        }
      } catch {}
      setAviso({ t: "ok", m: `Inventario fisico actualizado: ${Object.keys(base).length} SKU.` });
    } catch (e) {
      setAviso({ t: "err", m: "No se pudo leer el inventario de Zoho: " + (e.message || e) });
    }
    fisRef.current = false; setFisProg("");
  };

  useEffect(() => {
    (async () => {
      let c = null;
      try { const r = await window.storage?.get(INV_FISICO_KEY); if (r?.value) c = JSON.parse(r.value); } catch {}
      if (c?.items) { setFis(c.items); setFisFecha(c.fecha || ""); }
      if ((!c || c.fecha !== hoy()) && !noConn) refrescarFisico();
    })();
  }, []);

  // Proyectos activos del feed IS-PMT: qué SKU aparece en qué obra (para la columna MRP).
  useEffect(() => {
    if (typeof window.mrpFeed !== "function") return;
    (async () => {
      try {
        const d = await window.mrpFeed();
        const m = {};
        for (const p of d.proyectos || []) for (const mat of p.materiales || []) {
          if (!mat.sku) continue;
          const k = String(mat.sku).toUpperCase();
          (m[k] = m[k] || []).push({ ov: p.ov, name: p.name });
        }
        setMrpSkus(m);
      } catch { /* si el feed no está, la columna MRP queda vacía */ }
    })();
  }, []);

  const mrpDe = (sku) => mrpSkus[String(sku).toUpperCase()] || null;
  const filas = fis ? Object.entries(fis)
    .filter(([sku, x]) => !q || sku.toLowerCase().includes(q) || (x.desc || "").toLowerCase().includes(q))
    .filter(([sku]) => !soloMrp || mrpDe(sku))
    .filter(([, x]) => (x.aMano || 0) > 0 || (x.comprometido || 0) > 0)
    .map(([sku, x]) => [sku, x, (x.aMano || 0) * (x.cost || 0)])
    .sort((a, b) => b[2] - a[2]) : [];

  // EL COMPROMETIDO VIENE DE LAS ORDENES DE VENTA, NO DE ZOHO POR ARTICULO
  // El campo `comprometido` que trae cada articulo de Zoho se llena con ~2,200
  // llamadas y casi siempre esta a medias ("faltan N SKU por consultar"), asi
  // que un inventario contable calculado con el saldria inflado: lo que no se
  // consulto cuenta como cero apartado. `iso3-comprometido-ov` lo arma el cron
  // de una vez, con TODAS las ordenes vivas, calendarizadas o no.
  const [compOv, setCompOv] = useState(null);
  // El precio de VENTA sale de `rate` de Zoho, que es su campo de venta.
  // Medido el 18-oct sobre los 2,326 SKU: solo 5 traen venta distinta a compra,
  // porque aqui se captura el mismo numero en los dos campos. La columna sirve
  // igual, pero contra el COSTO del catalogo de Importaciones -que si es el de
  // adquisicion-: ahi la diferencia es el margen de verdad.
  const [catZoho, setCatZoho] = useState(null);
  // LOS QUE NO SE REPORTAN NUNCA, POR POLITICA.
  // Cable a granel: se corta y se consume en varias obras a la vez, todo el
  // tiempo. La pieza que esta en el carrete hoy ya tiene dueno aunque ninguna
  // orden de venta la aparte, asi que declararla como existencia libre infla el
  // reporte del contador. Arrancan APAGADOS; se pueden prender para una corrida
  // y el reporte dice cuanto se quedo fuera. Vive en la base, compartido.
  const [noReporta, setNoReporta] = useState(() => new Set());
  //
  // VA AQUI ARRIBA A PROPOSITO, no abajo con el resto del estado del reporte:
  // `armarFilas` y `contable` lo leen, y en JS un `const` declarado despues de
  // donde se usa truena con "Cannot access before initialization". Paso en
  // produccion el 20-oct y tumbo la pantalla completa de Inventario. El linter
  // no lo vio porque `no-undef` busca variables que no existen, no variables
  // que existen mas abajo.
  useEffect(() => {
    (async () => {
      try {
        const r = await window.storage?.get("iso3-comprometido-ov");
        if (r?.value) setCompOv(JSON.parse(r.value));
      } catch { /* sin esto la tarjeta contable se queda en "—", no miente */ }
      try {
        const r = await window.storage?.get(REPFUERA_KEY);
        if (r?.value) setNoReporta(new Set((JSON.parse(r.value)?.skus || []).map((x) => String(x).trim().toUpperCase())));
      } catch { /* sin la lista, el reporte sale completo: de mas, nunca de menos */ }
      try {
        const r = await window.storage?.get("iso3-catalogo-zoho");
        if (r?.value) setCatZoho(JSON.parse(r.value));
      } catch { /* sin venta la columna sale en "—", no en cero */ }
    })();
  }, []);

  // UNA SOLA CUENTA PARA LA TARJETA Y PARA EL REPORTE.
  // Estaban escritas dos veces con la misma formula, y el dia que una cambio
  // la otra no: la tarjeta decia 846 SKU y el reporte 836. Un numero que el
  // contador ve en pantalla y otro en el archivo es peor que no tener ninguno.
  //
  // Inventario del contador: a mano menos TODO lo comprometido en obras
  // activas, calendarizadas o no. Cada SKU se pisa en cero -si debe mas de lo
  // que hay no aporta, y tampoco resta- y los que quedan sin nada libre se
  // cuentan aparte en vez de desaparecer.
  const armarFilas = (porSku) => {
    const ventaDe = (sku) => {
      const v = +catZoho?.items?.[sku]?.venta;
      return isFinite(v) && v > 0 ? v : null;   // null, no cero: "no se sabe" no es "vale cero"
    };
    const filas = [], fuera = [];
    let comprometidas = 0;
    for (const [sku, a] of Object.entries(fis || {})) {
      const aMano = +a?.aMano || 0;
      const ovs = porSku?.[sku]?.ovs || [];
      const comprometido = ovs.reduce((t, o) => t + (+o.cant || 0), 0);
      comprometidas += comprometido;
      const libre = aMano - comprometido;
      const costo = +a?.cost || 0;
      // `cant` es con cuanto se reportaria ese SKU si entra. Para los que
      // tienen libre, el libre. Para los que no, el A MANO completo: incluir
      // uno a mano es decir "esto en realidad si es nuestro", y entonces
      // cuenta todo lo que hay fisicamente, no un sobrante que es negativo.
      if (libre > 0) {
        filas.push({ sku, desc: a?.desc || sku, aMano, comprometido, costo, venta: ventaDe(sku), libre, cant: libre, valor: libre * costo });
      } else if (comprometido > 0 || aMano !== 0) {
        fuera.push({
          sku, desc: a?.desc || sku, aMano, comprometido, costo, venta: ventaDe(sku),
          libre, cant: aMano, valor: aMano * costo,
          falta: comprometido - aMano,
          ovs: ovs.map((o) => `${o.ov}${o.proyecto ? " " + o.proyecto : ""} (${o.cant})`).join(" · "),
        });
      }
    }
    filas.sort((x, y) => y.valor - x.valor);
    fuera.sort((x, y) => y.falta * y.costo - x.falta * x.costo);
    return { filas, fuera, comprometidas };
  };

  const contable = (() => {
    if (!fis || !compOv?.porSku) return null;
    const { filas, fuera, comprometidas } = armarFilas(compOv.porSku);
    // La tarjeta respeta la MISMA politica que el reporte: el cable de uso
    // continuo no se declara. Si la pantalla dijera 6.2 y el archivo 5.5,
    // alguien va a mandar el numero equivocado.
    const entran = filas.filter((f) => !noReporta.has(String(f.sku).toUpperCase()));
    const politica = filas.length - entran.length;
    return {
      skus: entran.length,
      piezas: entran.reduce((t, f) => t + f.cant, 0),
      valor: entran.reduce((t, f) => t + f.valor, 0),
      politica,
      valorPolitica: filas.filter((f) => noReporta.has(String(f.sku).toUpperCase())).reduce((t, f) => t + f.valor, 0),
      fuera: fuera.length, comprometidas, fecha: compOv.fecha || "—",
    };
  })();

  const tot = fis ? Object.values(fis).reduce((a, x) => ({
    valor: a.valor + (x.aMano || 0) * (x.cost || 0),
    aMano: a.aMano + (x.aMano || 0),
    comp: a.comp + (x.comprometido || 0),
    neg: a.neg + (x.disponible != null && x.disponible < 0 ? 1 : 0),
    pend: a.pend + (x.comprometido == null ? 1 : 0),
  }), { valor: 0, aMano: 0, comp: 0, neg: 0, pend: 0 }) : null;

  const numCell = (v) => v == null
    ? <span className="text-stone-300">—</span>
    : <span className="font-mono">{v}</span>;

  // ── REPORTE 1: INVENTARIO PARA LOS CONTADORES ──────────────────────────
  //
  // Reporta UNA sola cosa: lo que tenemos a mano y no esta comprometido en
  // ninguna obra. El material apartado a un proyecto ya tiene duenno aunque
  // siga en la bodega, este la obra calendarizada o no, asi que no es
  // inventario propio y no aparece. El comprometido tampoco se reporta: se usa
  // para restar y se queda fuera del entregable.
  //
  // DE DONDE SALE EL COMPROMETIDO
  // De `iso3-comprometido-ov` y no del campo que Zoho trae por articulo. Se
  // compararon las dos el 16-oct-2026: coinciden en 504 de 534 SKU y en los
  // otros 30 la de ordenes de venta es MAYOR, nunca menor.
  //
  // LOS NEGATIVOS NO ENTRAN
  // Un SKU con mas comprometido que existencia no se reporta en cero ni en
  // negativo: no se reporta. No hay nada libre que declarar, y un inventario
  // negativo no es una cifra contable -es material por comprar-. Se cuentan
  // aparte, en pantalla, nada mas para que no desaparezcan en silencio.
  const [rep, setRep] = useState(null);
  const [repCargando, setRepCargando] = useState(false);
  const [orden, setOrden] = useState({ campo: "valor", dir: -1 });
  const [repQ, setRepQ] = useState("");   // buscador del reporte
  // Que SKU entran al reporte. Arranca con los que tienen existencia libre y
  // de ahi se mueve a mano: el criterio automatico acierta en la mayoria, pero
  // quien sabe si una pieza apartada en realidad ya es nuestra es el que
  // camina el almacen, no la formula.
  const [incluidos, setIncluidos] = useState(() => new Set());

  /* ---- El cierre del mes: la foto de lo que se reportó ---- */
  const [cierreYm, setCierreYm] = useState(() => mesDe(hoy()));
  const [cierre, setCierre] = useState(undefined);      // undefined = cargando, null = no hay
  const [recargaC, setRecargaC] = useState(0);
  const [congelarYm, setCongelarYm] = useState("");
  const [subiendoRep, setSubiendoRep] = useState(null); // { trabajando, err }

  useEffect(() => {
    let vivo = true;
    setCierre(undefined);
    (async () => {
      let v = null;
      try { const r = await window.storage?.get(INV_CIERRE_PREF + cierreYm); if (r?.value) v = JSON.parse(r.value); } catch { }
      if (vivo) setCierre(v);
    })();
    return () => { vivo = false; };
  }, [cierreYm, recargaC]);

  const guardarCierre = async (ym, paq) => {
    await window.storage?.set(INV_CIERRE_PREF + ym, JSON.stringify({ ...paq, ym }));
    setCierreYm(ym);
    setRecargaC((n) => n + 1);
  };

  // Congelar lo que está en pantalla. Se guardan los renglones tal como
  // quedaron las casillas, no el criterio: si alguien incluyó a mano un SKU
  // comprometido, eso fue lo que se reportó y eso es lo que tiene que quedar.
  const congelar = async () => {
    if (!rep || !selTot.skus) return;
    const ym = congelarYm || mesDe(rep.fechaFisico) || mesDe(hoy());
    try {
      const previo = await window.storage?.get(INV_CIERRE_PREF + ym);
      if (previo?.value && !window.confirm(`${nombreMes(ym)} ya tiene un cierre congelado. ¿Lo reemplazas con este?`)) return;
    } catch { }
    try {
      await guardarCierre(ym, {
        origen: "app",
        fechaFisico: rep.fechaFisico, fechaComp: rep.fechaComp,
        congeladoEl: new Date().toISOString(), congeladoPor: correo || "",
        filas: seleccion.map((f) => ({ sku: f.sku, desc: f.desc, cant: f.cant, costo: f.costo, venta: f.venta ?? null })),
        tot: { skus: selTot.skus, piezas: selTot.piezas, valor: selTot.valor, valorVenta: selTot.valorVenta, sinVenta: selTot.sinVenta },
        politica: { skus: porPolitica.length, valor: valPolitica },
        ajustes: { forzados: selTot.forzados, quitados: selTot.quitados },
      });
      setAviso({ t: "ok", m: `Inventario de ${nombreMes(ym)} congelado: ${selTot.skus} SKU por $${mx0(selTot.valor)}.` });
    } catch (e) { setAviso({ t: "err", m: `No se pudo congelar: ${e?.message || e}` }); }
  };

  const descongelar = async () => {
    if (!cierre || !window.confirm(`Descongelar ${nombreMes(cierreYm)} borra la foto de lo que se reportó. ¿Seguro?`)) return;
    try {
      await window.storage?.set(INV_CIERRE_PREF + cierreYm, "");
      setRecargaC((n) => n + 1);
      setAviso({ t: "ok", m: `${nombreMes(cierreYm)} descongelado.` });
    } catch (e) { setAviso({ t: "err", m: `No se pudo descongelar: ${e?.message || e}` }); }
  };

  // Lo que se mandó se vuelve a bajar idéntico: si el mes se cargó desde el CSV
  // viejo, se entrega ESE archivo, no uno regenerado.
  const bajarCierre = () => {
    if (!cierre) return;
    bajarTexto(cierre.csv || csvReporteInv(cierre), `inventario-${cierre.ym}.csv`, "text/csv;charset=utf-8;");
  };

  const subirReporteViejo = async (file) => {
    if (!file) return;
    setSubiendoRep({ trabajando: true });
    try {
      const paq = await leerCsvReporteInv(file);
      const ym = mesDe(paq.fechaFisico) || cierreYm;
      const previo = await window.storage?.get(INV_CIERRE_PREF + ym);
      if (previo?.value && !window.confirm(`${nombreMes(ym)} ya tiene un cierre congelado. ¿Lo reemplazas con el del archivo?`)) { setSubiendoRep(null); return; }
      await guardarCierre(ym, { ...paq, congeladoEl: new Date().toISOString(), congeladoPor: correo || "" });
      setSubiendoRep(null);
      setAviso({ t: "ok", m: `${nombreMes(ym)} congelado desde el archivo: ${paq.tot.skus} SKU por $${mx0(paq.tot.valor)}.` });
    } catch (e) { setSubiendoRep({ err: e?.message || String(e) }); }
  };

  const armarReporte = async () => {
    if (!fis) { setAviso({ t: "err", m: "Primero actualiza el inventario fisico." }); return; }
    setRepCargando(true);
    try {
      let comp = compOv;
      if (!comp?.porSku) {
        try { const r = await window.storage?.get("iso3-comprometido-ov"); if (r?.value) comp = JSON.parse(r.value); } catch {}
      }
      // Sin comprometido el reporte diria que TODO el almacen es nuestro, que
      // es justo el error que este reporte existe para no cometer.
      if (!comp?.porSku) {
        setAviso({ t: "err", m: "No se pudo leer el comprometido por orden de venta. Sin eso el reporte diria que todo el almacen es nuestro." });
        return;
      }
      // La MISMA cuenta que pinta la tarjeta del panel. Ver armarFilas: tener
      // la formula escrita dos veces fue lo que hizo que una dijera 846 SKU y
      // la otra 836.
      const { filas, fuera } = armarFilas(comp.porSku || {});
      setRep({
        fechaFisico: fisFecha || "—",
        fechaComp: comp.fecha || "—",
        filas, fuera,
        sinNada: fuera.filter((f) => f.aMano === 0).length,
      });
      // La seleccion arranca en el criterio automatico. Los renglones NO se
      // mueven de tabla al marcarlos: si brincaran de lista en cada clic seria
      // imposible repasar 1,149 SKU sin perder el lugar.
      setIncluidos(new Set(filas.filter((f) => !noReporta.has(String(f.sku).toUpperCase())).map((f) => f.sku)));
    } finally { setRepCargando(false); }
  };

  // Lo que hoy se reportaria, segun las casillas. Se recalcula en cada render
  // a proposito: el numero grande y el CSV tienen que salir de la MISMA cuenta
  // que las casillas, no de una foto tomada al armar el reporte.
  const seleccion = rep
    ? [...rep.filas, ...rep.fuera].filter((f) => incluidos.has(f.sku))
    : [];
  const selTot = {
    skus: seleccion.length,
    piezas: seleccion.reduce((t, f) => t + f.cant, 0),
    valor: seleccion.reduce((t, f) => t + f.cant * f.costo, 0),
    // A precio de venta. Los SKU sin venta conocida NO se suman como cero: se
    // cuentan aparte, para que el total no se lea mas chico de lo que es.
    valorVenta: seleccion.reduce((t, f) => t + (f.venta != null ? f.cant * f.venta : 0), 0),
    sinVenta: seleccion.filter((f) => f.venta == null).length,
    forzados: rep ? rep.fuera.filter((f) => incluidos.has(f.sku)).length : 0,
    quitados: rep ? rep.filas.filter((f) => !incluidos.has(f.sku) && !noReporta.has(String(f.sku).toUpperCase())).length : 0,
  };
  // Lo que la politica deja fuera, en pesos. Va en pantalla y en el archivo:
  // bajarle 700 mil al reporte del contador sin decir cuanto ni por que es
  // justo lo que despues nadie puede explicar.
  const porPolitica = rep ? rep.filas.filter((f) => noReporta.has(String(f.sku).toUpperCase()) && !incluidos.has(f.sku)) : [];
  const valPolitica = porPolitica.reduce((t, f) => t + f.cant * f.costo, 0);

  // Guardar la seleccion de HOY como la de siempre. Explicito a proposito: si
  // cada clic escribiera en la base, una revision a media manana le cambiaria
  // el criterio al reporte del mes que viene sin que nadie lo decidiera.
  const guardarPolitica = async () => {
    if (!rep) return;
    const n = new Set(rep.filas.filter((f) => !incluidos.has(f.sku)).map((f) => String(f.sku).toUpperCase()));
    setNoReporta(n);
    try {
      await window.storage?.set(REPFUERA_KEY, JSON.stringify({ fecha: hoy(), skus: [...n].sort() }));
      setAviso({ t: "ok", m: `${mx0(n.size)} SKU quedan apagados por omisión en el reporte, desde la próxima vez.` });
    } catch (e) { setAviso({ t: "err", m: `No se pudo guardar: ${e?.message || e}` }); }
  };

  // Ordenar la tabla. El valor de mayor a menor es el orden util -se quitan
  // cosas de arriba hacia abajo-, pero a veces hace falta buscar por SKU.
  const ordenar = (campo) => setOrden((o) => ({ campo, dir: o.campo === campo ? -o.dir : -1 }));
  const aplicarOrden = (rows) => {
    const { campo, dir } = orden;
    const val = (f) => (campo === "sku" ? String(f.sku) : campo === "desc" ? String(f.desc)
      : campo === "valor" ? f.cant * f.costo : campo === "cant" ? f.cant
      : campo === "costo" ? f.costo : campo === "venta" ? (f.venta ?? -1)
      : campo === "aMano" ? f.aMano : f.comprometido);
    return rows.slice().sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "string" ? x.localeCompare(y, "es") : x - y) * dir;
    });
  };

  const toggleSku = (sku) => setIncluidos((prev) => {
    const n = new Set(prev);
    if (n.has(sku)) n.delete(sku); else n.add(sku);
    return n;
  });
  const marcarTodos = (lista, on) => setIncluidos((prev) => {
    const n = new Set(prev);
    for (const f of lista) { if (on) n.add(f.sku); else n.delete(f.sku); }
    return n;
  });

  const tablaSel = (titulo, sub, rowsRaw, extra = null) => {
    // El buscador filtra lo que se VE. El conteo de marcados sigue siendo
    // sobre el total: si dijera "3 de 5" mientras hay 818 seleccionados, el
    // numero de arriba y el de abajo se contradicen.
    const qq = repQ.trim().toUpperCase();
    const rows = aplicarOrden(qq
      ? rowsRaw.filter((f) => String(f.sku).toUpperCase().includes(qq) || String(f.desc).toUpperCase().includes(qq))
      : rowsRaw);
    const nSel = rowsRaw.filter((f) => incluidos.has(f.sku)).length;
    // Encabezado que ordena. La flecha dice por cual y hacia donde: una tabla
    // que se reordena sin decir por que columna se lee como si cambiaran los
    // datos.
    const th = (campo, txt, der = true) => (
      <th className={`${der ? "text-right" : "text-left"} cursor-pointer select-none hover:text-stone-800`}
        onClick={() => ordenar(campo)} title="Clic para ordenar">
        {txt}{orden.campo === campo && <span className="ml-0.5 text-emerald-700">{orden.dir < 0 ? "▼" : "▲"}</span>}
      </th>
    );
    return (
      <div className="mt-3 border border-stone-200 rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-stone-200 bg-stone-50">
          <div className="min-w-0">
            <p className="text-xs font-semibold">
              {titulo} · {nSel} de {rowsRaw.length}
              {qq && <span className="ml-1 font-normal text-emerald-700">· {rows.length} con «{repQ.trim()}»</span>}
            </p>
            <p className="text-[11px] text-stone-500">{sub}</p>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <button onClick={() => marcarTodos(rows, true)} title={qq ? "Solo los que está mostrando el buscador" : ""}
              className="px-2 py-1 text-[11px] rounded border border-stone-300 bg-white hover:bg-stone-50">Todos{qq && " los filtrados"}</button>
            <button onClick={() => marcarTodos(rows, false)} title={qq ? "Solo los que está mostrando el buscador" : ""}
              className="px-2 py-1 text-[11px] rounded border border-stone-300 bg-white hover:bg-stone-50">Ninguno{qq && " de los filtrados"}</button>
            {extra}
          </div>
        </div>
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-[11px] font-mono min-w-[840px]">
            <thead className="sticky top-0 bg-white shadow-[0_1px_0_#e7e5e4]">
              <tr className="text-stone-500 text-left">
                <th className="px-3 py-1.5 w-8"></th>
                {th("sku", "SKU", false)}{th("desc", "Descripción", false)}
                {th("aMano", "A mano")}
                {th("comprometido", "Comprom.")}
                {th("cant", "Reporta")}
                {th("costo", "Costo u.")}
                {th("venta", "Venta u.")}
                <th className={`text-right pr-3 cursor-pointer select-none hover:text-stone-800`}
                  onClick={() => ordenar("valor")} title="Clic para ordenar">
                  Valor{orden.campo === "valor" && <span className="ml-0.5 text-emerald-700">{orden.dir < 0 ? "▼" : "▲"}</span>}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const on = incluidos.has(f.sku);
                return (
                  <tr key={f.sku} title={f.ovs || "Sin obras que lo comprometan"}
                      className={`border-t border-stone-100 ${on ? "" : "opacity-40"}`}>
                    <td className="px-3 py-1">
                      <input type="checkbox" checked={on} onChange={() => toggleSku(f.sku)} />
                    </td>
                    <td className="font-semibold">
                      {f.sku}
                      {noReporta.has(String(f.sku).toUpperCase()) && (
                        <span className="ml-1 px-1 rounded bg-stone-200 text-stone-600 text-[8px] font-bold align-middle font-sans"
                          title="Apagado por omisión: material de uso continuo en varias obras a la vez.">FIJO</span>
                      )}
                    </td>
                    <td className="font-sans text-stone-600">{String(f.desc).slice(0, 40)}</td>
                    <td className="text-right">{mx0(f.aMano)}</td>
                    <td className="text-right">{mx0(f.comprometido)}</td>
                    <td className={`text-right font-bold ${f.libre > 0 ? "" : "text-amber-700"}`}>{mx0(f.cant)}</td>
                    <td className="text-right text-stone-600">${mx0(f.costo)}</td>
                    <td className="text-right text-stone-600">{f.venta == null ? "—" : `$${mx0(f.venta)}`}</td>
                    <td className="text-right pr-3">${mx0(f.cant * f.costo)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const bajarReporte = () => {
    if (!rep) return;
    bajarTexto(csvReporteInv({
      fechaFisico: rep.fechaFisico, filas: seleccion,
      tot: { skus: selTot.skus, piezas: selTot.piezas, valor: selTot.valor, valorVenta: selTot.valorVenta, sinVenta: selTot.sinVenta },
      politica: { skus: porPolitica.length, valor: valPolitica },
      ajustes: { forzados: selTot.forzados, quitados: selTot.quitados },
    }), `inventario-${hoy()}.csv`, "text/csv;charset=utf-8;");
  };

  // Archivo SEPARADO, y a proposito. Esto es papel de trabajo interno: que obra
  // aparta que pieza. Mezclarlo con el del contador es lo que convierte un
  // reporte en una discusion.
  const bajarNoEntran = () => {
    if (!rep?.fuera?.length) return;
    const r2 = (n) => Math.round((+n || 0) * 100) / 100;
    const col = ["SKU", "Descripcion", "A mano", "Comprometido", "Faltante", "Costo unitario", "Obras que lo comprometen"];
    const cuerpo = rep.fuera.map((f) =>
      [f.sku, f.desc, f.aMano, f.comprometido, f.falta, r2(f.costo), f.ovs].map(csvCell).join(","));
    const csv = "\uFEFF" + [
      "SKU sin existencia libre - papel de trabajo interno (NO es el reporte de contabilidad)",
      `Corte,${rep.fechaFisico}`,
      `Comprometido al,${rep.fechaComp}`,
      `SKU,${rep.fuera.length}`,
      `De esos, sin nada en almacen,${rep.sinNada}`,
      "",
      col.map(csvCell).join(","),
      ...cuerpo,
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    a.download = `sin-existencia-libre-${hoy()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <div className="panel-iso rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Valor del inventario físico · toda la empresa</p>
            <p className="text-2xl font-bold font-mono leading-tight">{tot == null ? "—" : `$${mx0(tot.valor)}`} <span className="text-sm font-normal text-emerald-100">MXN</span></p>
          </div>
          <div className="text-right">
            <p className="text-xs text-emerald-100">{fisProg || (fisFecha ? `al ${fisFecha}` : "sin datos")}</p>
            <div className="mt-1 flex flex-wrap gap-1.5 justify-end">
              <button onClick={refrescarFisico} disabled={!!fisProg || noConn} className="px-2.5 py-1 text-[11px] rounded bg-white/15 hover:bg-white/25 border border-white/25 disabled:opacity-40">↻ Actualizar</button>
              <button onClick={armarReporte} disabled={!fis || repCargando} title="Lo que tenemos a mano menos lo comprometido en obras, con el inventario de hoy"
                      className="px-2.5 py-1 text-[11px] rounded bg-white/15 hover:bg-white/25 border border-white/25 disabled:opacity-40">
                {repCargando ? "Armando…" : "Armar reporte de hoy"}
              </button>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="rounded-lg p-2.5 bg-white/20 ring-1 ring-white/40">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">A mano</p>
            <p className="text-sm font-bold font-mono leading-tight">{tot == null ? "—" : `$${mx0(tot.valor)}`}</p>
            <p className="text-[10px] text-emerald-100/90">{tot == null ? "" : `${mx0(tot.aMano)} pzas`}</p>
          </div>
          <div className="rounded-lg p-2.5 bg-white/10">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Comprometidas en obras</p>
            <p className="text-sm font-bold font-mono leading-tight">{contable == null ? "—" : `${mx0(contable.comprometidas)} pzas`}</p>
            <p className="text-[10px] text-emerald-100/90">{contable == null ? "sin datos de órdenes" : `de ${compOv?.ordenes ?? "—"} órdenes vivas`}</p>
          </div>
          {/* LA TARJETA CONTABLE. Es lo que se le reporta al contador: lo que
              esta en el almacen y no tiene duenno. El resto de este panel es
              operativo -sirve para surtir-, esta es la unica cifra que sale de
              la empresa. */}
          <div className="rounded-lg p-2.5 bg-white/20 ring-1 ring-white/40 col-span-2 lg:col-span-1">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Inventario real para contadores</p>
            <p className="text-sm font-bold font-mono leading-tight">{contable == null ? "—" : `$${mx0(contable.valor)}`}</p>
            <p className="text-[10px] text-emerald-100/90">
              {contable == null ? "falta el comprometido por orden" : `${contable.skus} SKU · ${mx0(contable.piezas)} pzas`}
            </p>
            {contable?.politica > 0 && (
              <p className="text-[10px] text-emerald-100/70" title="Cable a granel de uso continuo. Misma política que el reporte.">
                sin {contable.politica} SKU de uso continuo (${mx0(contable.valorPolitica)})
              </p>
            )}
          </div>
          <div className={`rounded-lg p-2.5 ${contable && contable.fuera > 0 ? "bg-red-500/30 ring-1 ring-red-200/60" : "bg-white/10"}`}>
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Sin existencia libre</p>
            <p className="text-sm font-bold font-mono leading-tight">{contable == null ? "—" : `${contable.fuera} SKU`}</p>
            <p className="text-[10px] text-emerald-50">{contable == null ? "" : "no entran al reporte"}</p>
          </div>
        </div>
        <p className="text-[10px] text-emerald-100/80 mt-2">
          <b>A mano</b>: existencias físicas del <b>Almacén Central</b>, como las reporta Zoho. No incluye RMA,
          devolución, desecho, Semi-OK, laboratorio, coordinación ni los almacenes de importación.
          <b> Inventario real para contadores</b>: lo que queda al restar todo lo comprometido en obras activas, estén
          calendarizadas o no{contable ? ` (órdenes al ${contable.fecha})` : ""} — es la cifra que va al contador,
          con cada SKU pisado en cero y sin el material de uso continuo. Es exactamente el mismo número que el reporte.
        </p>
      </div>

      {/* ---- Los reportes de inventario, mes por mes ---- */}
      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="px-3 pt-2.5 pb-1">
          <p className="text-[10px] uppercase tracking-widest font-semibold text-stone-600">Reportes de inventario</p>
          <p className="text-[11px] text-stone-500">Lo que se le reportó al contador, mes por mes. Un mes congelado no se recalcula: se consulta y se vuelve a bajar igual.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-y border-stone-200 bg-stone-50">
          <button onClick={() => setCierreYm(mesSiguiente(cierreYm, -1))}
            className="px-2 py-1 rounded border border-stone-300 text-stone-600 hover:bg-white">←</button>
          <span className="text-sm font-semibold capitalize min-w-[9rem] text-center">{nombreMes(cierreYm)}</span>
          <button onClick={() => setCierreYm(mesSiguiente(cierreYm, 1))}
            className="px-2 py-1 rounded border border-stone-300 text-stone-600 hover:bg-white">→</button>
          {cierre === undefined
            ? <span className="text-[11px] text-stone-400">buscando…</span>
            : cierre
              ? <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-semibold">❄ Congelado</span>
              : <span className="text-[11px] text-stone-400">sin cierre</span>}
          <div className="ml-auto flex flex-wrap gap-1.5">
            {cierre && (
              <>
                <button onClick={bajarCierre}
                  title={cierre.csv ? "El archivo tal cual se cargó" : "Mismo formato que se mandó al contador"}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-emerald-700 text-white hover:bg-emerald-800">⬇ CSV como se reportó</button>
                <button onClick={descongelar}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-stone-300 hover:bg-white">Descongelar</button>
              </>
            )}
            <label title="Carga un reporte viejo desde el CSV que ya se mandó al contador. Queda congelado en el mes de su fecha de corte."
              className="px-3 py-1.5 text-xs font-medium rounded border border-emerald-700 text-emerald-800 bg-white hover:bg-emerald-50 cursor-pointer">
              <input type="file" accept=".csv" className="hidden"
                onChange={(e) => { subirReporteViejo(e.target.files?.[0]); e.target.value = ""; }} />
              {subiendoRep?.trabajando ? "Leyendo…" : "⤒ Subir reporte viejo"}
            </label>
          </div>
        </div>

        {subiendoRep?.err && (
          <p className="px-3 py-2 text-sm bg-amber-50 border-b border-amber-300 text-amber-900">{subiendoRep.err}</p>
        )}

        {cierre === null && (
          <p className="px-3 py-4 text-sm text-stone-500">
            {nombreMes(cierreYm)} no tiene cierre. Arma el reporte arriba y dale <b>❄ Congelar el mes</b>, o sube el
            CSV que ya se mandó al contador.
          </p>
        )}

        {cierre && (
          <div className="p-3">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-emerald-700">Valor reportado al costo</p>
                <p className="text-xl font-bold font-mono text-emerald-800">${mx0(cierre.tot.valor)}</p>
              </div>
              <p className="text-[11px] text-stone-600">
                {cierre.tot.skus} SKU · {mx0(cierre.tot.piezas)} piezas · a precio de venta ${mx0(cierre.tot.valorVenta)}
                {cierre.politica?.skus > 0 && <> · sin {cierre.politica.skus} SKU de uso continuo (${mx0(cierre.politica.valor)})</>}
                {(cierre.ajustes?.forzados > 0 || cierre.ajustes?.quitados > 0) &&
                  <> · {cierre.ajustes.forzados} incluidos y {cierre.ajustes.quitados} quitados a mano</>}
              </p>
            </div>
            <p className="mt-1 text-[11px] text-stone-500">
              Corte al {cierre.fechaFisico}{cierre.fechaComp && cierre.fechaComp !== "—" ? ` · órdenes al ${cierre.fechaComp}` : ""} ·
              congelado el {String(cierre.congeladoEl || "").slice(0, 10)}{cierre.congeladoPor ? ` por ${cierre.congeladoPor}` : ""}
              {cierre.origen === "csv" && " · cargado del CSV que se mandó"}
            </p>
            <div className="mt-2 max-h-72 overflow-auto border border-stone-200 rounded">
              <table className="w-full text-[11px] font-mono min-w-[560px]">
                <thead className="sticky top-0 bg-white shadow-[0_1px_0_#e7e5e4] text-stone-500 text-left">
                  <tr><th className="px-3 py-1.5">SKU</th><th>Descripción</th>
                    <th className="text-right">Cant.</th><th className="text-right">Costo u.</th><th className="text-right pr-3">Valor</th></tr>
                </thead>
                <tbody>
                  {(cierre.filas || []).slice().sort((a, b) => b.cant * b.costo - a.cant * a.costo).map((f) => (
                    <tr key={f.sku} className="border-t border-stone-100">
                      <td className="px-3 py-1 font-semibold">{f.sku}</td>
                      <td className="font-sans text-stone-600">{String(f.desc).slice(0, 40)}</td>
                      <td className="text-right">{mx0(f.cant)}</td>
                      <td className="text-right text-stone-600">${mx0(f.costo)}</td>
                      <td className="text-right pr-3">${mx0(f.cant * f.costo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {rep && (
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Reporte de hoy · todavía sin congelar</h3>
              <p className="text-[11px] text-stone-500">Corte al {rep.fechaFisico} · órdenes al {rep.fechaComp} · se recalcula con cada cambio hasta que lo congeles</p>
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              <input value={repQ} onChange={(e) => setRepQ(e.target.value)} placeholder="Buscar SKU o descripción…"
                className="px-2 py-1.5 border border-stone-300 rounded text-xs w-52" />
              <button onClick={bajarReporte} disabled={!selTot.skus}
                      className="px-3 py-1.5 text-xs font-medium rounded bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40">⬇ Descargar CSV</button>
              {/* Congelar el mes: el corte no siempre cae el último día, así
                  que el mes se escoge. Por omisión, el del corte. */}
              <input type="month" value={congelarYm || mesDe(rep.fechaFisico) || mesDe(hoy())}
                onChange={(e) => setCongelarYm(e.target.value)}
                title="En qué mes queda guardado este reporte"
                className="px-2 py-1.5 border border-stone-300 rounded text-xs font-mono" />
              <button onClick={congelar} disabled={!selTot.skus}
                title="Guarda la foto de lo que se reportó: los renglones, el corte y el criterio. Ese mes deja de recalcularse."
                className="px-3 py-1.5 text-xs font-medium rounded bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-40">❄ Congelar el mes</button>
              <button onClick={guardarPolitica}
                title="Lo que esté desmarcado ahora arranca apagado la próxima vez que se arme el reporte, para todo el equipo"
                className="px-3 py-1.5 text-xs font-medium rounded border border-stone-300 hover:bg-stone-50">Guardar como la de siempre</button>
              <button onClick={() => setRep(null)} className="px-3 py-1.5 text-xs font-medium rounded border border-stone-300">Cerrar</button>
            </div>
          </div>

          <div className="mt-3 rounded-lg p-3 bg-emerald-50 ring-1 ring-emerald-200">
            <p className="text-[10px] uppercase tracking-widest text-emerald-700">Valor del inventario propio</p>
            <p className="text-xl font-bold font-mono text-emerald-800">${mx0(selTot.valor)}</p>
            <p className="text-sm font-mono text-emerald-900/70">a precio de venta ${mx0(selTot.valorVenta)}</p>
            <p className="text-[11px] text-emerald-800/80 mt-0.5">
              {selTot.skus} SKU · {mx0(selTot.piezas)} piezas
              {selTot.sinVenta > 0 && ` · ${selTot.sinVenta} sin precio de venta`}
              {selTot.forzados > 0 && ` · ${selTot.forzados} incluidos a mano`}
              {selTot.quitados > 0 && ` · ${selTot.quitados} quitados a mano`}
            </p>
          </div>

          {porPolitica.length > 0 && (
            <p className="mt-2 text-[11px] text-stone-700 bg-stone-100 border border-stone-300 rounded px-2.5 py-1.5">
              <b>{porPolitica.length} SKU</b> no entran por política de uso continuo — cable a granel que se consume en
              varias obras a la vez. Son <b>${mx0(valPolitica)}</b> que NO se están reportando. Van marcados
              <span className="mx-1 px-1 rounded bg-stone-200 text-stone-600 text-[8px] font-bold">FIJO</span>
              y se pueden prender uno por uno; el CSV lo dice en su encabezado.
            </p>
          )}

          {(selTot.forzados > 0 || selTot.quitados > 0) && (
            <p className="mt-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
              Este reporte ya no es el criterio automático: lo moviste a mano. El CSV lo dice en su encabezado,
              para que dentro de tres meses se sepa por qué no cuadra con el cálculo.
            </p>
          )}

          {tablaSel(
            "Entran al reporte",
            "Tienen existencia libre: lo que hay en almacén alcanza y sobra después de lo comprometido. Desmarca uno para sacarlo.",
            rep.filas)}

          {tablaSel(
            "No entran al reporte",
            `Sin existencia libre. ${rep.sinNada} no tienen nada en almacén —material por comprar— y los otros ${rep.fuera.length - rep.sinNada} sí tienen algo pero deben más. Marca uno para incluirlo con todo lo que hay a mano.`,
            rep.fuera,
            <button onClick={bajarNoEntran} className="px-2.5 py-1 text-[11px] font-medium rounded border border-stone-300 bg-white hover:bg-stone-50">⬇ CSV de trabajo</button>)}

          <p className="text-[11px] text-stone-400 mt-3">
            Criterio: existencia física menos lo comprometido en órdenes de venta ({rep.fechaComp}), estén las obras
            calendarizadas o no. Pasa el cursor sobre un renglón para ver qué obras lo comprometen. El comprometido
            se usa para restar; no va en el archivo del contador.
          </p>
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold">Inventario</h2>
        <p className="text-xs text-stone-500">Almacén Central · a mano, comprometidas y disponible para venta, de Zoho.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar SKU o artículo…"
          className="flex-1 min-w-[200px] px-3 py-2 text-sm bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600" />
        <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 whitespace-nowrap cursor-pointer"><input type="checkbox" checked={soloMrp} onChange={(e) => setSoloMrp(e.target.checked)} /> Solo en proyectos activos</label>
      </div>

      {fisProg && <div className="px-3 py-2 rounded text-sm border bg-sky-50 border-sky-300 text-sky-900">{fisProg}</div>}

      {fis == null ? (
        <div className="bg-white border border-stone-200 rounded-lg p-10 text-center text-sm text-stone-500">{fisProg ? "Leyendo inventario de Zoho…" : "Dale ↻ Actualizar para traer el inventario de Zoho."}</div>
      ) : (
        <>
          <p className="text-[11px] font-mono text-stone-500">{filas.length} SKU · ordenado por valor{filas.length > 500 ? " · mostrando 500 (usa el buscador para el resto)" : ""}.</p>
          <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm" style={{ minWidth: 860 }}>
              <thead className="bg-stone-50 border-b border-stone-200">
                <tr className="text-[10px] uppercase tracking-widest text-stone-500">
                  <th className="text-left px-3 py-2">SKU</th>
                  <th className="text-left px-3 py-2">Artículo</th>
                  <th className="text-center px-2 py-2 whitespace-nowrap">MRP</th>
                  <th className="text-right px-3 py-2 whitespace-nowrap">A mano</th>
                  <th className="text-right px-3 py-2 whitespace-nowrap">Comprometidas</th>
                  <th className="text-right px-3 py-2 whitespace-nowrap">Disponible</th>
                  <th className="text-right px-3 py-2">Costo</th>
                  <th className="text-right px-3 py-2">Valor</th>
                </tr>
              </thead>
              <tbody>
                {filas.slice(0, 500).map(([sku, x, val]) => {
                  const proj = mrpDe(sku);
                  const ovs = proj ? [...new Set(proj.map((p) => p.ov || p.name).filter(Boolean))] : [];
                  const neg = x.disponible != null && x.disponible < 0;
                  return (
                    <tr key={sku} className={`border-b border-stone-100 ${neg ? "bg-red-50" : ""}`}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">{sku}</td>
                      <td className="px-3 py-2 text-stone-600 text-xs">{x.desc}</td>
                      <td className="px-2 py-2 text-center">{proj ? <span title={`En obra: ${ovs.join(", ")}`} className="inline-block px-1.5 py-0.5 rounded bg-violet-600 text-white text-[10px] font-bold">{ovs.length || proj.length}</span> : <span className="text-stone-300">—</span>}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-stone-800">{x.aMano}</td>
                      <td className="px-3 py-2 text-right text-stone-600">{numCell(x.comprometido)}</td>
                      <td className={`px-3 py-2 text-right ${neg ? "text-red-700 font-bold font-mono" : "text-stone-800"}`}>{numCell(x.disponible)}</td>
                      <td className="px-3 py-2 text-right font-mono text-stone-500">${mx(x.cost || 0)}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">${mx0(val)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-stone-400">“—” significa que ese dato todavía no se ha consultado en Zoho, no que sea cero. Un <b className="text-red-700">disponible negativo</b> es material comprometido de más.</p>
        </>
      )}
    </div>
  );
}

/* Sonido sintético tipo escáner */
function clank() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = "square"; o.frequency.setValueAtTime(220, ac.currentTime); o.frequency.exponentialRampToValueAtTime(90, ac.currentTime + 0.1);
    g.gain.setValueAtTime(0.25, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.13);
    o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.13);
  } catch { /* silencio si no hay audio */ }
}

function LimpiezaSO({ setAviso }) {
  const [sku, setSku] = useState("");
  const [operacion, setOperacion] = useState("quitar");
  const [sustituto, setSustituto] = useState("");

  const [indice, setIndice] = useState(null);       // [{id, numero, cliente, ...}]
  const [buscando, setBuscando] = useState(false);
  const [progreso, setProgreso] = useState({ hechas: 0, total: 0, encontradas: 0 });
  const [terminado, setTerminado] = useState(false);
  const [hallazgos, setHallazgos] = useState([]);
  const [fallas, setFallas] = useState([]);
  const [marcados, setMarcados] = useState(() => new Set());
  const [aplicando, setAplicando] = useState(false);
  const [bitacora, setBitacora] = useState([]);
  const corrida = useRef(0);                         // invalida búsquedas viejas

  // Cambiar el SKU o la operación borra la vista previa: los montos de la
  // pantalla se calcularon con los valores anteriores y dejarlos ahí invita a
  // aplicar algo que ya no corresponde.
  const limpiarVista = () => {
    corrida.current++;
    setHallazgos([]); setFallas([]); setTerminado(false); setBitacora([]);
    setMarcados(new Set());
    setProgreso({ hechas: 0, total: 0, encontradas: 0 });
    setBuscando(false);
  };

  const llamar = async (payload) => {
    if (typeof window.soLimpieza !== "function") throw new Error("Esta versión no tiene la limpieza. Recarga la página.");
    return window.soLimpieza(payload);
  };

  const revisar = async () => {
    const s = sku.trim().toUpperCase();
    if (!s) return setAviso({ t: "err", m: "Escribe el SKU que hay que limpiar." });
    if (operacion === "sustituir" && !sustituto.trim()) return setAviso({ t: "err", m: "Escribe el SKU que va a sustituirlo." });

    limpiarVista();
    const mia = corrida.current;
    setBuscando(true);
    try {
      let lista = indice;
      if (!lista) {
        const d = await llamar({ accion: "indice" });
        lista = d?.ordenes || [];
        setIndice(lista);
      }
      if (corrida.current !== mia) return;
      setProgreso({ hechas: 0, total: lista.length, encontradas: 0 });

      const encontradas = [];
      for (let i = 0; i < lista.length; i += 12) {
        if (corrida.current !== mia) return;
        const tramo = lista.slice(i, i + 12);
        const d = await llamar({
          accion: "revisar", sku: s, ids: tramo.map((o) => o.id),
          ...(operacion === "sustituir" ? { sustituto: sustituto.trim().toUpperCase() } : {}),
        });
        if (corrida.current !== mia) return;
        if (d?.error) throw new Error(d.error);
        const nuevos = d?.hallazgos || [];
        encontradas.push(...nuevos);
        setHallazgos((h) => [...h, ...nuevos]);
        if (d?.fallas?.length) setFallas((f) => [...f, ...d.fallas]);
        // Vienen marcadas solas las que NO mueven el monto. Lo que mueve dinero
        // se marca a mano, a propósito.
        setMarcados((m) => {
          const n = new Set(m);
          for (const h of nuevos) if (h.sePuede && (operacion === "sustituir" || h.deltaQuitar === 0)) n.add(h.linea.lineId);
          return n;
        });
        setProgreso({ hechas: Math.min(i + 12, lista.length), total: lista.length, encontradas: encontradas.length });
      }
      if (corrida.current === mia) setTerminado(true);
    } catch (e) {
      setAviso({ t: "err", m: "No se pudo revisar: " + (e?.message || e) });
    } finally {
      if (corrida.current === mia) setBuscando(false);
    }
  };

  const elegidos = hallazgos.filter((h) => marcados.has(h.linea.lineId) && h.sePuede);
  const dineroEnJuego = elegidos.reduce((a, h) => a + (operacion === "quitar" ? h.deltaQuitar : 0), 0);

  const aplicar = async () => {
    if (!elegidos.length) return;
    const msg = operacion === "quitar"
      ? `Se va a quitar ${sku.trim().toUpperCase()} de ${elegidos.length} orden(es)` + (dineroEnJuego !== 0 ? `, moviendo $${mx(Math.abs(dineroEnJuego))} del total.` : ", sin mover ningún monto.")
      : `Se va a sustituir ${sku.trim().toUpperCase()} por ${sustituto.trim().toUpperCase()} en ${elegidos.length} orden(es), conservando cantidad y precio.`;
    if (!window.confirm(msg + "\n\n¿Continuar?")) return;

    setAplicando(true);
    setBitacora([]);
    try {
      for (const h of elegidos) {
        try {
          const d = await llamar({
            accion: "aplicar", soId: h.soId, numero: h.numero, sku: sku.trim().toUpperCase(),
            lineId: h.linea.lineId, operacion,
            ...(operacion === "sustituir" ? { sustituto: sustituto.trim().toUpperCase() } : {}),
            aceptoPrecio: operacion === "quitar" && h.deltaQuitar !== 0,
          });
          setBitacora((b) => [...b, {
            numero: h.numero, ok: !!d?.ok,
            texto: d?.ok ? `${d.partidas_antes} → ${d.partidas_despues} partidas` : (d?.error || "no se pudo"),
          }]);
        } catch (e) {
          setBitacora((b) => [...b, { numero: h.numero, ok: false, texto: String(e?.message || e) }]);
        }
        // Un respiro entre órdenes: las ráfagas son lo que hace que Zoho corte.
        await new Promise((r) => setTimeout(r, 1500));
      }
      // Lo que quedó en Zoho cambió: la vista previa ya no vale.
      setIndice(null);
      setAviso({ t: "ok", m: "Corrida terminada. Revisa la bitácora de abajo." });
    } finally { setAplicando(false); }
  };

  const nOk = bitacora.filter((b) => b.ok).length;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Limpieza de órdenes de venta</h2>
        <p className="text-xs text-stone-500">Quita un SKU de varias órdenes de Zoho, o lo sustituye por otro. Siempre muestra antes de escribir.</p>
      </div>

      <div className="text-xs text-stone-600 bg-amber-50/70 border border-amber-200 rounded-lg p-3 space-y-1">
        <p className="font-semibold text-amber-900">Esto escribe en la contabilidad</p>
        <p>Las órdenes se leen de <strong>Zoho</strong>, no de los proyectos de la app: una obra cerrada aquí puede tener su orden abierta allá, y hay órdenes que la app no tiene amarradas a ningún proyecto.</p>
        <p>Un renglón que ya se facturó, empacó o surtió <strong>no se puede tocar desde aquí</strong> — eso se cancela en Zoho, a mano.</p>
      </div>

      <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">Operación</p>
            <div className="flex gap-1">
              {[["quitar", "Quitar"], ["sustituir", "Sustituir por otro"]].map(([k, t]) => (
                <button key={k} onClick={() => { setOperacion(k); limpiarVista(); }}
                  className={`px-3 py-1.5 text-xs font-medium rounded border ${operacion === k ? "bg-teal-700 text-white border-teal-700" : "border-stone-300 text-stone-600 hover:bg-stone-50"}`}>{t}</button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">SKU a limpiar</p>
            <input value={sku} onChange={(e) => { setSku(e.target.value.toUpperCase()); limpiarVista(); }}
              placeholder="NDR12024" className="px-2 py-1.5 border border-stone-300 rounded text-xs font-mono w-40" />
          </div>
          {operacion === "sustituir" && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">SKU nuevo</p>
              <input value={sustituto} onChange={(e) => { setSustituto(e.target.value.toUpperCase()); limpiarVista(); }}
                placeholder="EDR15024" className="px-2 py-1.5 border border-stone-300 rounded text-xs font-mono w-40" />
            </div>
          )}
          <button onClick={revisar} disabled={buscando || aplicando}
            className="px-4 py-2 bg-teal-700 text-white text-xs font-medium rounded hover:bg-teal-800 disabled:opacity-40">
            {buscando ? "Revisando…" : "Revisar órdenes"}
          </button>
        </div>

        {(buscando || progreso.total > 0) && (
          <p className="text-xs text-stone-600">
            Revisadas <b>{progreso.hechas}</b> de <b>{progreso.total}</b> · <b>{progreso.encontradas}</b> encontrada{progreso.encontradas === 1 ? "" : "s"}
            {buscando ? ", sigue buscando…" : ""}
          </p>
        )}

        {/* La tarjeta de "no aparece" SOLO sale cuando la búsqueda terminó. Con
            12 de 91 revisadas ya decía que el SKU no estaba, y se leía igualito
            que una respuesta. No estaba: estaba en 11 órdenes. */}
        {terminado && !hallazgos.length && (
          <p className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded p-3">
            <b>{sku}</b> no aparece en ninguna de las {progreso.total} órdenes abiertas. No hay nada que limpiar.
          </p>
        )}

        {fallas.length > 0 && (
          <p className="text-[11px] text-amber-700">{fallas.length} orden(es) no se pudieron leer y quedaron fuera de la revisión.</p>
        )}
      </div>

      {hallazgos.length > 0 && (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-stone-50 text-[10px] uppercase tracking-widest text-stone-400">
              <tr>
                <th className="px-2 py-2 w-8"></th>
                <th className="text-left px-2 py-2">OV · cliente</th>
                <th className="text-left px-2 py-2">Renglón</th>
                <th className="text-right px-2 py-2">Cant.</th>
                <th className="text-right px-2 py-2">Precio</th>
                <th className="text-right px-2 py-2">Δ monto</th>
              </tr>
            </thead>
            <tbody>
              {/* Lo bloqueado se muestra EN GRIS con su motivo, no se esconde:
                  esconderlo hace que el total de la pantalla no cuadre con lo
                  que la gente ve en Zoho. */}
              {hallazgos.map((h) => {
                const delta = operacion === "quitar" ? h.deltaQuitar : 0;
                const marcado = marcados.has(h.linea.lineId);
                return (
                  <tr key={h.linea.lineId} className={`border-t border-stone-100 ${h.sePuede ? "" : "bg-stone-50 text-stone-400"}`}>
                    <td className="px-2 py-1.5 align-top">
                      <input type="checkbox" disabled={!h.sePuede || aplicando} checked={marcado}
                        onChange={(e) => setMarcados((m) => { const n = new Set(m); e.target.checked ? n.add(h.linea.lineId) : n.delete(h.linea.lineId); return n; })} />
                    </td>
                    <td className="px-2 py-1.5 align-top">
                      <span className="font-mono font-semibold">{h.numero}</span>
                      <span className="block text-[11px] text-stone-500">{h.cliente}</span>
                      <span className="block text-[10px] text-stone-400">{h.partidas} partidas · {h.estado}</span>
                      {h.frenos.map((f, i) => <span key={i} className="block text-[10px] text-red-600 mt-0.5">🚫 {f}</span>)}
                      {h.avisos.map((a, i) => <span key={i} className="block text-[10px] text-amber-700 mt-0.5">⚠ {a}</span>)}
                    </td>
                    <td className="px-2 py-1.5 align-top">{h.linea.descripcion}</td>
                    <td className="px-2 py-1.5 text-right font-mono align-top">{h.linea.cantidad}</td>
                    <td className="px-2 py-1.5 text-right font-mono align-top">${mx(h.linea.precio)}</td>
                    <td className={`px-2 py-1.5 text-right font-mono align-top ${delta !== 0 ? "text-red-600 font-semibold" : "text-stone-400"}`}>
                      {delta !== 0 ? `$${mx(delta)}` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="px-3 py-2.5 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-stone-600">
              <b>{elegidos.length}</b> marcada{elegidos.length === 1 ? "" : "s"} de {hallazgos.length}
              {dineroEnJuego !== 0 && <span className="text-red-600 font-semibold"> · mueve ${mx(Math.abs(dineroEnJuego))} del total</span>}
            </p>
            <button onClick={aplicar} disabled={!elegidos.length || aplicando || buscando}
              className="px-4 py-2 bg-red-700 text-white text-xs font-medium rounded hover:bg-red-800 disabled:opacity-40">
              {aplicando ? "Aplicando…" : `Aplicar a ${elegidos.length} orden${elegidos.length === 1 ? "" : "es"}`}
            </button>
          </div>
        </div>
      )}

      {bitacora.length > 0 && (
        <div className="bg-white border border-stone-200 rounded-lg p-3">
          <p className="text-xs font-semibold mb-2">Bitácora · {nOk} de {bitacora.length} aplicadas</p>
          <ul className="space-y-0.5">
            {bitacora.map((b, i) => (
              <li key={i} className="text-[11px] font-mono">
                <span className={b.ok ? "text-teal-700" : "text-red-600"}>{b.ok ? "✓" : "✗"}</span>{" "}
                <span className="font-semibold">{b.numero}</span> · <span className={b.ok ? "text-stone-600" : "text-red-600"}>{b.texto}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[10px] text-stone-400">Queda registro permanente en la base, con tu correo y la fecha.</p>
        </div>
      )}
    </div>
  );
}

/* ---------- MRP de compras (formato Jesús) ----------
   Réplica de la hoja que compras usaba en Excel, con los mismos nombres de
   columna y la misma fórmula, conectada a Zoho:

     STOCK FINAL = BACK ORDER + STOCK AL DIA − POR SURTIR

   NO FILTRA NADA por omisión: salen los ~2,300 SKU del catálogo completo. La
   decisión de compra se toma mirando el total, no una selección que alguien
   hizo antes. Los filtros existen, pero hay que prenderlos a mano y la pantalla
   dice cuántos renglones está escondiendo.

   DE DÓNDE SALE CADA COLUMNA
     BACK ORDER   · pedido y no recibido (OC abiertas de Zoho)
     POR SURTIR   · apartado en órdenes de venta abiertas
     STOCK AL DIA · existencia física en el Almacén Central
     MESES        · el MISMO POR SURTIR, repartido por la fecha de instalación
     QTY          · decisión de compras. Nada la pisa.
     ●            · lo que IS-PMT pide para obra, que puede no estar en la OV */

const MESES_ES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const mesClave = (f) => String(f || "").slice(0, 7);
const mesTitulo = (k) => (k === "SIN" ? "SIN FECHA" : `${MESES_ES[+k.slice(5, 7) - 1]} ${k.slice(2, 4)}`);
const mesAhora = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const QTY_KEY = "iso3-mrp-qty";
// Los SKU que compras sacó del MRP a mano: servicios, viáticos, consumibles de
// oficina, artículos dados de baja. No son material de obra y ensuciaban los
// ~2,300 renglones. Vive en la base, compartido: si Jesús saca uno, lo ve todo
// el equipo. Se guarda la lista de los EXCLUIDOS y no la de los buenos, para
// que un SKU nuevo entre al MRP por omisión — un artículo de más molesta; uno
// que no se ve, para la obra.
const FUERA_KEY = "iso3-mrp-fuera";
// Los meses que el equipo dejó prendidos. Se guarda la lista de los PRENDIDOS,
// no la de los apagados: así un mes nuevo que entra al horizonte arranca
// apagado en vez de aparecer solo y ensuciar la vista.
const MESES_KEY = "iso3-mrp-meses";
const ALTO = 30;          // alto fijo de renglón, para el scroll virtual
const COLCHON = 12;       // renglones de más arriba y abajo del área visible

function MrpCompras({ setAviso, tcFix }) {
  const [cargando, setCargando] = useState(true);
  const [err, setErr] = useState(null);
  const [cat, setCat] = useState(null);
  const [inv, setInv] = useState(null);
  const [oc, setOc] = useState(null);
  const [comp, setComp] = useState(null);
  const [pmt, setPmt] = useState({});        // sku -> obras que lo piden en IS-PMT
  const [fechaOv, setFechaOv] = useState({});
  const [qty, setQty] = useState({});
  const [busca, setBusca] = useState("");
  const [mesesOff, setMesesOff] = useState(() => new Set());
  const [soloFalta, setSoloFalta] = useState(false);
  // Un solo control con tres estados, en vez de dos casillas que puestas una
  // al lado de la otra se leían como el mismo filtro repetido.
  const [soloConFecha, setSoloConFecha] = useState(false);  // solo lo que alguna obra calendarizada tiene apartado
  const [soloDiscrepa, setSoloDiscrepa] = useState(false);
  const [mesesGuardados, setMesesGuardados] = useState(null);
  const [ocultaBaja, setOcultaBaja] = useState(false);
  const [sel, setSel] = useState(() => new Set());
  const [fuera, setFuera] = useState(() => new Set());   // SKU que no son material de obra
  const [verFuera, setVerFuera] = useState(false);       // ver JUSTO esos, para revisarlos
  const [sincro, setSincro] = useState(null);            // qué se está trayendo de Zoho
  const [detalle, setDetalle] = useState(null);   // sku cuyo desglose de obra está abierto
  // El MRP al revés: por obra en vez de por material.  [10-nov-2026]
  const [porObraOn, setPorObraOn] = useState(false);
  const [obraAbierta, setObraAbierta] = useState(null);
  const [periodo, setPeriodo] = useState("");
  /* [11-nov-2026] Fran: «ahí cosas se encimaron, pon un BOTÓN prender y apagar
     ver precios». Duplicar cada mes metió el doble de columnas y la tabla se
     encimó sola. El dinero sigue siendo útil, pero no todo el tiempo: la
     pregunta «¿cuántas piezas?» y la pregunta «¿cuánto cuesta?» no se hacen
     juntas. Apagado por default para que la pantalla abra como siempre
     abrió. */
  const [verPrecios, setVerPrecios] = useState(false);
  /*  MXN O USD, PORQUE HAY DOS VALUACIONES CIRCULANDO.  [11-nov-2026]

      El costo de Zoho Books es `purchase_rate` y la organizacion opera en
      pesos, asi que todo lo que calcula esta pantalla YA es MXN. Pero el
      reporte de MRP que circula por correo esta en USD --246,865 USD el
      8-nov-- y comparar las dos cifras obliga a dividir a mano entre 18 y
      pico. Dos numeros para la misma cosa, cada quien con su conversion, es
      como empiezan las juntas donde nadie sabe a cual creerle.

      El interruptor usa el TC fix de Banxico que ya vive en Tesoreria: una
      sola fuente para el tipo de cambio en toda la app. Si no hay TC
      capturado, USD se apaga en vez de inventar uno. */
  const [usd, setUsd] = useState(false);
  const [scroll, setScroll] = useState(0);
  const cajaRef = useRef(null);
  const yaInicie = useRef(false);

  // Lee los blobs que dejaron las sincronías. Se usa al abrir la pantalla y
  // otra vez cuando alguien le da a Actualizar: el botón no sirve de nada si
  // trae datos nuevos a Supabase y la pantalla sigue pintando los viejos.
  const cargarBlobs = async () => {
    const leer = async (k) => { const r = await window.storage?.get(k); return r?.value ? JSON.parse(r.value) : null; };
    const [c, i, o, cm, blobQty, bf] = await Promise.all([
      leer("iso3-catalogo-zoho"), leer("iso3-inventario-fisico"),
      leer("iso3-mrp-oc-cache-v2"), leer("iso3-comprometido-ov"), leer(QTY_KEY), leer(FUERA_KEY),
    ]);
    setCat(c); setInv(i); setOc(o); setComp(cm); setQty(blobQty?.qty || {});
    setFuera(new Set((bf?.skus || []).map((x) => String(x).trim().toUpperCase())));
    try { const mg = await leer(MESES_KEY); if (Array.isArray(mg?.on)) setMesesGuardados(mg.on); } catch {}
  };

  useEffect(() => {
    (async () => {
      try {
        await cargarBlobs();
        // IS-PMT: fechas de instalación y qué material pide cada obra. Si el feed
        // no contesta, la tabla sigue sirviendo — los meses caen en SIN FECHA.
        try {
          const f = await window.mrpFeed?.();
          const fo = {}, porSku = {};
          for (const p of (f?.proyectos || [])) {
            const ov = String(p.ov || "").trim().toUpperCase();
            if (ov) fo[ov] = p.fecha_instalacion || null;
            for (const m of (p.materiales || [])) {
              const sku = String(m.sku || "").trim().toUpperCase();
              if (!sku) continue;
              const pide = +(m.cant_disenada ?? m.qty ?? 0) || 0;
              const entregado = +(m.cant_entregada || 0);
              if (pide <= 0) continue;
              (porSku[sku] = porSku[sku] || []).push({
                proyecto: p.name || "(sin nombre)", ov, fecha: p.fecha_instalacion || null,
                // La sección se guarda porque la regla de lead la necesita: la
                // tornillería de ESTRUCTURA tarda 20 días y la misma tuerca
                // comprada local tarda 10.
                seccion: m.seccion || null,
                descripcion: m.descripcion || "",
                pide, entregado, falta: Math.max(0, pide - entregado),
              });
            }
          }
          setFechaOv(fo); setPmt(porSku);
        } catch { /* sin feed, la tabla sigue */ }
      } catch (e) { setErr(String(e?.message || e)); }
      finally { setCargando(false); }
    })();
  }, []);

  // Sacar o regresar SKU del MRP. Se escribe la lista completa y no un diff:
  // es un blob compartido y lo que no puede pasar es que quede a medias.
  const cambiarFuera = async (skus, sacar) => {
    const n = new Set(fuera);
    for (const x of skus) { if (sacar) n.add(x); else n.delete(x); }
    setFuera(n); setSel(new Set());
    try {
      await window.storage?.set(FUERA_KEY, JSON.stringify({ fecha: hoy(), skus: [...n].sort() }));
      setAviso({ t: "ok", m: `${mx0(skus.length)} SKU ${sacar ? "fuera del" : "de regreso al"} MRP. Son ${mx0(n.size)} en total.` });
    } catch (e) { setAviso({ t: "err", m: `No se pudo guardar la lista: ${e?.message || e}` }); }
  };

  // Traer de Zoho AHORA. Las sincronías de madrugada siguen siendo las que
  // mandan; esto existe porque un SKU creado a media mañana, o una orden de
  // venta levantada hace un rato, no se ven hasta el día siguiente.
  // El inventario físico NO entra: son ~2,300 llamadas a Zoho, pega contra el
  // tope diario de la organización y no se puede pedir a botonazos.
  const actualizar = async () => {
    if (typeof window.sincronizar !== "function") {
      setAviso({ t: "err", m: "Esta versión de la app todavía no trae el botón. Recarga la página." }); return;
    }
    // UN PASO QUE FALLA YA NO TIRA LOS DEMÁS.  [7-nov-2026]
    //
    // Jesús dio de alta unos SKU en Zoho, le picó aquí y no aparecieron hasta
    // el día siguiente. En el log: `catalogo-sync` SÍ corrió y SÍ escribió el
    // catálogo (6.1 s, 200). El que se cayó fue `comprometido-sync`, que tarda
    // ~137 s porque lee orden por orden, y desde el navegador no alcanza. Como
    // el `for` hacía `return` en el primer error, `cargarBlobs()` nunca corría:
    // el catálogo nuevo ya estaba en la base y la pantalla seguía con el viejo.
    //
    // Dos cambios: los apartados van AL FINAL (son los únicos lentos, y así lo
    // rápido ya quedó releído antes de que se caigan), y un fallo se apunta
    // pero no cancela — siempre se vuelve a leer al terminar.
    const pasos = [["catalogo-sync", "catálogo"], ["oc-sync", "órdenes de compra"], ["comprometido-sync", "apartados"]];
    const fallaron = [];
    for (const [fn, que] of pasos) {
      setSincro(que);
      try { await window.sincronizar(fn); }
      catch (e) { fallaron.push(`${que}: ${e?.message || e}`); }
    }
    setSincro("leyendo");
    try { await cargarBlobs(); }
    catch (e) { setSincro(null); setAviso({ t: "err", m: `Se trajo de Zoho pero no se pudo releer: ${e?.message || e}` }); return; }
    setSincro(null);
    setAviso(fallaron.length
      ? { t: "err", m: `Se actualizó lo que sí se pudo traer; la pantalla ya lo tiene. No se pudo con ${fallaron.join(" · ")}. Los apartados tardan unos dos minutos y a veces no aguantan desde el navegador: el cron de las 5:15 los trae completos.` }
      : { t: "ok", m: "Catálogo, órdenes de compra y apartados al día. El inventario físico sigue siendo el de la madrugada." });
  };

  const guardarQty = (sku, v) => {
    setQty((prev) => {
      const n = { ...prev };
      if (v === "" || +v === 0) delete n[sku]; else n[sku] = +v;
      window.storage?.set(QTY_KEY, JSON.stringify({ qty: n })).catch(() => {});
      return n;
    });
  };

  const { filas, meses, totPorMes } = useMemo(() => {
    if (!cat) return { filas: [], meses: [], totPorMes: {} };
    const transito = oc?.transito || {};
    const provDe = oc?.proveedor || {};
    const items = inv?.items || {};
    const porSku = comp?.porSku || {};
    const setMeses = new Set();

    const filas = Object.entries(cat.items || {}).map(([skuRaw, x]) => {
      const sku = String(skuRaw).toUpperCase();
      const c = porSku[sku];
      const porSurtir = c ? c.total : 0;
      const porMes = {};
      for (const o of (c?.ovs || [])) {
        const f = fechaOv[String(o.ov).trim().toUpperCase()];
        const k = f ? mesClave(f) : "SIN";
        porMes[k] = (porMes[k] || 0) + o.cant;
        setMeses.add(k);
      }
      const backOrder = +transito[sku] || 0;
      const stock = +(items[sku]?.aMano ?? 0);
      const dz = items[sku]?.dispZoho;
      const costo = +(items[sku]?.cost || 0);
      // Los lotes en camino con su fecha estimada a almacén. La más próxima es
      // la que decide si alcanza o hay que pedir más.
      const lotes = (oc?.lotes?.[sku] || []).slice().sort((a, b) => String(a.eta || "9999").localeCompare(String(b.eta || "9999")));
      const eta = lotes.find((l) => l.eta)?.eta || null;
      const nuestroSinTransito = stock - porSurtir;
      // IS-PMT ya NO aporta cantidades.  [6-nov-2026]
      // Fran: «se quita entonces PIDE OBRA, porque solo vemos Zoho». Las
      // cantidades salen todas de la orden de venta (POR SURTIR = pedido menos
      // entregado). De IS-PMT se conserva una sola cosa, que Zoho no tiene y
      // nadie más puede dar: LA FECHA DE INSTALACIÓN de la obra. Cantidades de
      // Zoho, calendario de IS-PMT.
      const obras = pmt[sku] || [];

      // El desglose por obra sale de UNA fuente: lo apartado en la orden de
      // venta de Zoho. La obra solo presta su fecha de instalación.
      const porOv = {};
      const meter = (llave, base) => (porOv[llave] = porOv[llave] || { ov: "", proyecto: "", fecha: null, apartado: 0, ...base });
      for (const o of (c?.ovs || [])) {
        const k = String(o.ov || "").trim().toUpperCase() || `P:${o.proyecto}`;
        const e = meter(k, { ov: o.ov || "", proyecto: o.proyecto || "" });
        e.apartado += o.cant;
        if (!e.fecha) e.fecha = fechaOv[String(o.ov || "").trim().toUpperCase()] || null;
      }
      // La fecha de instalación de IS-PMT, pegada por número de OV. Solo eso:
      // si IS-PMT conoce una obra que la orden no tiene apartada, no se agrega
      // un renglón — ese material no se compra.
      for (const o of obras) {
        const k = String(o.ov || "").trim().toUpperCase();
        const e = k && porOv[k];
        if (!e) continue;
        if (!e.fecha) e.fecha = o.fecha || null;
        if (!e.proyecto) e.proyecto = o.proyecto || "";
      }
      const lineas = Object.values(porOv).filter((o) => o.apartado > 0).sort((a, b) =>
        String(a.fecha || "9999").localeCompare(String(b.fecha || "9999")) || String(a.ov).localeCompare(String(b.ov)));

      // CUÁNDO HAY QUE PEDIRLO.
      // El lead sale del MATERIAL (src/hitos.js), no del hito: una batería
      // RENON son 150 días esté en el hito que esté. La fecha límite se mide
      // contra la obra calendarizada MÁS PRÓXIMA que todavía lo necesita — no
      // contra la más lejana, porque la que manda es la primera que se queda
      // parada esperando.
      const paraLead = {
        sku, descripcion: obras.find((o) => o.descripcion)?.descripcion || x.desc || sku,
        seccion: obras.find((o) => o.seccion)?.seccion || null,
      };
      const lead = leadDe(paraLead);
      // La obra más próxima que TODAVÍA LO TIENE APARTADO en su orden. Antes se
      // medía contra `o.falta` de IS-PMT; eso hacía que una obra con el material
      // ya entregado siguiera jalando la fecha límite hacia atrás.
      const obrasPendientes = lineas.filter((o) => o.apartado > 0 && o.fecha).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
      const obraProxima = obrasPendientes[0] || null;
      const pedirAntes = obraProxima ? fechaPedido(obraProxima.fecha, lead) : null;
      return {
        sku, desc: x.desc || sku, activo: x.activo !== false,
        prov: provDe[sku] || "", costo, lotes, eta,
        backOrder, porSurtir, stock,
        stockFinal: backOrder + stock - porSurtir,
        dispZoho: dz ?? null,
        discrepa: dz != null && Math.abs(+dz - nuestroSinTransito) > 0.01,
        obras, lineas,
        lead, leadPorque: porqueLead(paraLead), pedirAntes,
        obraProxima: obraProxima ? obraProxima.proyecto : null,
        instalaProxima: obraProxima ? obraProxima.fecha : null,
        // Calendarizado = al menos una orden que lo tiene apartado ya trae
        // fecha de instalación.
        calendarizado: lineas.some((o) => o.apartado > 0 && !!o.fecha),
        porMes,
      };
    }).sort((a, b) => a.desc.localeCompare(b.desc, "es"));

    // Horizonte fijo: los meses con material apartado, más 12 hacia adelante.
    const hoyD = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(hoyD.getFullYear(), hoyD.getMonth() + i, 1);
      setMeses.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    }
    const totPorMes = {};
    for (const f of filas) for (const [k, v] of Object.entries(f.porMes)) totPorMes[k] = (totPorMes[k] || 0) + v;
    const meses = [...setMeses].filter((k) => k !== "SIN").sort();
    if (setMeses.has("SIN")) meses.push("SIN");
    return { filas, meses, totPorMes };
  }, [cat, inv, oc, comp, fechaOv, pmt]);

  /*  EL MRP AL REVÉS: POR OBRA.  [10-nov-2026]

      Fran: «sería bueno tener un segundo MRP que enseñe las obras y los
      materiales, por fechas los materiales de cada una de las obras, o sea
      al revés».

      POR QUÉ HACE FALTA. El MRP de arriba contesta «¿cuánto cable 4/0 hay que
      comprar?» sumando todas las obras. Es la pregunta de compras y está bien
      hecha. Pero esconde la de operación: «¿esta obra se puede surtir?». Una
      obra a la que le faltan tres piezas de tres materiales distintos está
      repartida en tres renglones perdidos entre cientos, y no para la obra
      hasta que alguien lo nota.

      Eso fue justo lo que pasó con CHILENO GE 13: 167 renglones pidiendo
      material con fecha de instalación vencida hace 51 días, invisible en la
      vista por material, obvia en cuanto se voltea.

      LAS CANTIDADES SON LAS MISMAS, Y A PROPÓSITO. Sale todo de `comp.porSku`
      —lo apartado en la orden de venta de Zoho— igual que la tabla de arriba.
      Si esta pantalla calculara por su cuenta, en una semana habría dos MRP
      que no coinciden y nadie sabría a cuál creerle. De IS-PMT se toma solo la
      fecha de instalación, que es lo único que Zoho no tiene.

      EL INVENTARIO SE REPARTE POR FECHA, NO SE CUENTA DOS VECES. El almacén es
      uno solo y las obras compiten por él: si hay 100 m de cable y tres obras
      piden 60 cada una, no es cierto que las tres estén cubiertas. Se recorren
      las obras de la más próxima a la más lejana y cada una va consumiendo lo
      que queda —primero el físico, luego lo que viene en orden de compra— y lo
      que ya no alcanza es compra de verdad. Es el mismo criterio con el que
      almacén surte: el que instala primero se lleva el material. */
  const tc = +tcFix || 0;
  /* Un solo lugar convierte y formatea: si cada columna lo hiciera por su
     cuenta, la primera que se olvide del TC miente sin que se note. */
  const dinero = (mxn) => {
    const n = +mxn || 0;
    if (!n) return "";
    return usd && tc > 0 ? "$" + mx0(n / tc) : "$" + mx0(n);
  };

  const obras = useMemo(() => {
    if (!cat || !comp) return [];
    const items = inv?.items || {};
    const transito = oc?.transito || {};
    const porSku = comp?.porSku || {};
    const catIt = cat.items || {};

    // 1. Voltear: de SKU -> obras, a obra -> materiales.
    const map = new Map();
    for (const [skuRaw, c] of Object.entries(porSku)) {
      const sku = String(skuRaw).toUpperCase();
      for (const o of (c?.ovs || [])) {
        const ov = String(o.ov || "").trim().toUpperCase();
        const llave = ov || `P:${o.proyecto || "?"}`;
        let e = map.get(llave);
        if (!e) { e = { ov: o.ov || "", proyecto: o.proyecto || "", fecha: null, mats: [] }; map.set(llave, e); }
        if (!e.proyecto && o.proyecto) e.proyecto = o.proyecto;
        const cant = +o.cant || 0;
        if (cant > 0) e.mats.push({ sku, desc: (catIt[sku]?.desc) || sku, falta: cant });
      }
    }
    // La fecha de instalación la pone IS-PMT; si no la conoce, la obra va al final.
    for (const e of map.values()) {
      const k = String(e.ov || "").trim().toUpperCase();
      e.fecha = fechaOv[k] || null;
      if (!e.proyecto) {
        const hit = Object.values(pmt).flat().find((o) => String(o.ov || "").trim().toUpperCase() === k);
        if (hit) e.proyecto = hit.proyecto || "";
      }
    }

    // 2. De la más próxima a la más lejana, repartiendo el almacén.
    const lista = [...map.values()].sort((a, b) =>
      String(a.fecha || "9999-99-99").localeCompare(String(b.fecha || "9999-99-99"))
      || String(a.ov).localeCompare(String(b.ov)));

    const libreStock = {}, libreOc = {};
    const hoyISO = hoy();
    for (const e of lista) {
      let nFalta = 0, nCubierto = 0, totFalta = 0, totComprar = 0, costoComprar = 0;
      let valFaltaT = 0, valAlmacenT = 0, valOcT = 0;
      for (const m of e.mats) {
        if (libreStock[m.sku] === undefined) libreStock[m.sku] = Math.max(0, +(items[m.sku]?.aMano ?? 0) || 0);
        if (libreOc[m.sku]    === undefined) libreOc[m.sku]    = Math.max(0, +transito[m.sku] || 0);
        m.enAlmacen = Math.min(m.falta, libreStock[m.sku]);
        libreStock[m.sku] -= m.enAlmacen;
        const resto = m.falta - m.enAlmacen;
        m.enOc = Math.min(resto, libreOc[m.sku]);
        libreOc[m.sku] -= m.enOc;
        m.porComprar = Math.max(0, resto - m.enOc);
        m.costo = +(items[m.sku]?.cost || 0);
        /* [10-nov-2026] Fran: «en cada una de las columnas se despliega también
           el costo del SKU usando el precio que está en Zoho Books». El costo
           sale de `inv.items[sku].cost`, que es el de Books: el mismo con el
           que la tabla de arriba valúa la compra sugerida. */
        m.valFalta = m.falta * m.costo;
        m.valAlmacen = m.enAlmacen * m.costo;
        m.valOc = m.enOc * m.costo;
        m.valComprar = m.porComprar * m.costo;
        totFalta += m.falta; totComprar += m.porComprar;
        costoComprar += m.valComprar;
        valFaltaT += m.valFalta; valAlmacenT += m.valAlmacen; valOcT += m.valOc;
        if (m.porComprar > 0) nFalta++; else nCubierto++;
      }
      e.mats.sort((a, b) => (b.porComprar - a.porComprar) || String(a.sku).localeCompare(String(b.sku)));
      e.nMat = e.mats.length; e.nFalta = nFalta; e.nCubierto = nCubierto;
      e.totFalta = totFalta; e.totComprar = totComprar; e.costoComprar = costoComprar;
      e.valFalta = valFaltaT; e.valAlmacen = valAlmacenT; e.valOc = valOcT;
      e.completa = nFalta === 0;
      e.vencida = !!e.fecha && e.fecha < hoyISO;
      e.dias = e.fecha ? Math.round((new Date(e.fecha + "T12:00:00Z") - new Date(hoyISO + "T12:00:00Z")) / 86400000) : null;
    }
    return lista;
  }, [cat, inv, oc, comp, fechaOv, pmt]);

  useEffect(() => {
    if (yaInicie.current || !meses.length || cargando) return;
    yaInicie.current = true;
    if (mesesGuardados) {
      // Se respeta lo que el equipo dejó prendido la última vez.
      const on = new Set(mesesGuardados);
      setMesesOff(new Set(meses.filter((m) => !on.has(m))));
      return;
    }
    // Primera vez: arrancan apagados los vacíos y los ya pasados.
    const ahora = mesAhora();
    setMesesOff(new Set(meses.filter((m) => !(totPorMes[m] > 0) || (m !== "SIN" && m < ahora))));
  }, [meses, totPorMes, mesesGuardados, cargando]);

  // Cada cambio se guarda: qué meses se están mirando es parte de cómo el
  // equipo está trabajando esta semana, no algo que deba rearmarse cada vez.
  const alternaMes = (m) => setMesesOff((st) => {
    const n = new Set(st);
    n.has(m) ? n.delete(m) : n.add(m);
    if (yaInicie.current) window.storage?.set(MESES_KEY, JSON.stringify({ on: meses.filter((x) => !n.has(x)) })).catch(() => {});
    return n;
  });

  const mesesVisibles = meses.filter((m) => !mesesOff.has(m));

  // EL CANDADO DE LA LISTA DE EXCLUIDOS.
  // Un excluido que una obra pide, o que está apartado en una orden de venta,
  // SALE de todos modos y marcado. La lista es para quitar ruido, no para tapar
  // material que alguien necesita: APL00038 estaba dado de baja, nadie lo veía,
  // y tenía 393 piezas apartadas en 16 obras. Esconderlo habría dejado a esas
  // 16 sin arandela y sin aviso.
  const reclamado = (f) => f.porSurtir > 0;
  const esFuera = (f) => fuera.has(f.sku) && !reclamado(f);
  const colado = (f) => fuera.has(f.sku) && reclamado(f);

  const q = busca.trim().toUpperCase();
  const vistas = useMemo(() => filas.filter((f) => {
    // Los que compras sacó del MRP no se mezclan nunca con los buenos: o estás
    // viendo el MRP, o estás revisando la lista de excluidos.
    if (esFuera(f) !== verFuera) return false;
    if (q && !(f.sku.includes(q) || f.desc.toUpperCase().includes(q) || f.prov.toUpperCase().includes(q))) return false;
    if (soloFalta && f.stockFinal >= 0) return false;
    if (soloConFecha && !f.calendarizado) return false;
    if (soloDiscrepa && !f.discrepa) return false;
    if (ocultaBaja && !f.activo) return false;
    return true;
  }), [filas, q, soloFalta, soloConFecha, soloDiscrepa, ocultaBaja, qty, fuera, verFuera]);

  // La lista de excluidos puede traer SKU que ya no están en el catálogo; lo
  // que cuenta aquí es cuántos de los de HOY está escondiendo.
  const nFuera = useMemo(() => filas.filter((f) => fuera.has(f.sku) && !(f.porSurtir > 0)).length, [filas, fuera]);
  // Los que están en la lista pero alguna obra los reclama. Si esto no es cero,
  // hay SKU muerto vivo en las órdenes de venta y hay que corregir el SKU, no
  // esconderlo.
  const nColados = useMemo(() => filas.filter((f) => fuera.has(f.sku) && f.porSurtir > 0).length, [filas, fuera]);
  const universo = verFuera ? nFuera : filas.length - nFuera;
  const escondidos = universo - vistas.length;
  const totQty = useMemo(() => vistas.reduce((a, f) => a + (+qty[f.sku] || 0), 0), [vistas, qty]);
  const nDiscrepan = useMemo(() => filas.filter((f) => f.discrepa).length, [filas]);
  // Vencido = la fecha límite para pedirlo ya pasó y la obra lo sigue
  // necesitando. Es la cuenta que de verdad urge en esta pantalla.
  const nVencidos = useMemo(() => vistas.filter((f) => f.pedirAntes && f.pedirAntes < hoy() && f.stockFinal < 0).length, [vistas]);

  // Scroll virtual de verdad: se pintan solo los renglones que caen en la
  // ventana visible. Antes se pintaban 90 y el resto era hueco — la tabla decía
  // 2,307 y al bajar no había nada.
  const alto = cajaRef.current?.clientHeight || 560;
  const primero = Math.max(0, Math.floor(scroll / ALTO) - COLCHON);
  const ultimo = Math.min(vistas.length, primero + Math.ceil(alto / ALTO) + COLCHON * 2);
  const enPantalla = vistas.slice(primero, ultimo);

  // El renglón desplegado ocupa alto extra. Se descuenta de los espaciadores
  // para que el scroll no se desfase al abrirlo.
  const idxAbierto = detalle ? vistas.findIndex((f) => f.sku === detalle) : -1;
  const altoDet = idxAbierto >= 0 ? 30 + Math.max(1, vistas[idxAbierto]?.lineas.length || 0) * 20 : 0;

  const tot = (campo) => vistas.reduce((a, f) => a + (f[campo] || 0), 0);
  /*  LA MISMA TABLA, AGRUPADA POR OBRA.  [11-nov-2026]

      Fran, corrigiendo mi primer intento: «tiene que tener el mismo formato
      que el otro MRP, igual como está, nada más que viene la lista del
      proyecto, se despliegan los materiales y se ve igual por meses… no es
      dentro, las columnas de los meses se quedan igual, solo viene nombre de
      la obra con viñeta y sus materiales, y enfrente se ve las fechas que los
      solicitan».

      Mi primera versión le inventó columnas propias --falta, en almacén, en
      OC, por comprar-- y eso la convirtió en otra pantalla. No es otra
      pantalla: es ESTA, agrupada distinto. Las columnas no se tocan, los
      totales tampoco, y el reparto por mes es el mismo. Lo único que cambia es
      que los renglones se juntan bajo su obra.

      Un SKU que piden tres obras aparece bajo las tres, con la cantidad que
      cada una tiene apartada. Las columnas globales del SKU --back order,
      stock, stock final-- se repiten porque son del material, no de la obra:
      el almacén es uno solo. */
  /* [11-nov-2026] Fran: «veo que está considerando cosas que ya se compraron,
     por ejemplo los paneles de LARENA ya están en almacén o pagados, y los
     MPACK, y de MARAVILLA 12 y 13 también».

     Tenía razón en lo que veía y la pantalla tenía la culpa. POR SURTIR es lo
     APARTADO en la orden de venta, que incluye lo que ya está en el almacén y
     lo que ya viene en una orden de compra pagada. LARENA salía con 4.4 M
     cuando lo que de verdad falta comprar son 123 mil: sus MPACK (2.4 M) ya
     están en OC y sus Fronius ya están en el almacén.

     El reparto ya estaba calculado en `obras` --quien instala primero se lleva
     el material-- y no se estaba usando. Aquí se cruza con los renglones para
     que cada obra diga qué parte ya está cubierta y qué parte falta de verdad.

     Las columnas NO cambian de significado: siguen siendo lo apartado, igual
     que en la vista por material. Lo que se agrega es el desglose, porque
     cambiar lo que mide una columna según la vista es peor que no tenerlo. */
  const cobertura = useMemo(() => {
    const m = new Map();
    for (const e of obras) {
      const llave = String(e.ov || "").trim().toUpperCase() || `P:${e.proyecto || "?"}`;
      const porSku = new Map();
      for (const x of e.mats) porSku.set(String(x.sku).toUpperCase(), x);
      m.set(llave, { porSku, valAlmacen: e.valAlmacen, valOc: e.valOc, costoComprar: e.costoComprar, nFalta: e.nFalta, completa: e.completa });
    }
    return m;
  }, [obras]);

  const grupos = useMemo(() => {
    if (!porObraOn) return [];
    const g = new Map();
    for (const f of vistas) {
      for (const l of (f.lineas || [])) {
        const llave = String(l.ov || "").trim().toUpperCase() || `P:${l.proyecto || "?"}`;
        let e = g.get(llave);
        if (!e) { e = { ov: l.ov || "", proyecto: l.proyecto || "", fecha: l.fecha || null, mats: [], total: 0 }; g.set(llave, e); }
        if (!e.fecha && l.fecha) e.fecha = l.fecha;
        if (!e.proyecto && l.proyecto) e.proyecto = l.proyecto;
        e.mats.push({ f, cant: l.apartado });
        e.total += l.apartado;
      }
    }
    const lista = [...g.values()];
    for (const e of lista) {
      e.mats.sort((a, b) => b.cant - a.cant || String(a.f.sku).localeCompare(String(b.f.sku)));
      e.mes = e.fecha ? mesClave(e.fecha) : "SIN";
      e.valor = e.mats.reduce((a, m) => a + m.cant * (+m.f.costo || 0), 0);
      e.cob = cobertura.get(e.ov ? String(e.ov).trim().toUpperCase() : `P:${e.proyecto || "?"}`) || null;
    }
    return lista.sort((a, b) =>
      String(a.fecha || "9999-99-99").localeCompare(String(b.fecha || "9999-99-99"))
      || String(a.ov).localeCompare(String(b.ov)));
  }, [porObraOn, vistas, cobertura]);

  /* [11-nov-2026] Fran: «en el MRP por obra agrega enfrente la fecha de
     instalación, el periodo calendarizado, para también poder filtrar».
     La fecha deja de ser una nota chica junto al nombre y se va a la columna
     ámbar: en el renglón de la OBRA dice cuándo instala, en sus MATERIALES
     dice cuándo hay que pedirlos. Es la misma pregunta vista de los dos lados
     y por eso comparten columna.

     El filtro mira el mes de INSTALACIÓN de la obra, no el mes en que cae su
     material. Una obra que instala en diciembre y pide material en noviembre
     sigue siendo una obra de diciembre: si se filtrara por el material, esa
     obra desaparecería de diciembre, que es justo cuando hay que verla. */
  const periodos = useMemo(() => {
    const ms = new Map();
    let venc = 0, sinf = 0;
    for (const e of grupos) {
      if (!e.fecha) { sinf++; continue; }
      if (e.fecha < hoy()) venc++;
      ms.set(e.mes, (ms.get(e.mes) || 0) + 1);
    }
    return { meses: [...ms.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))), venc, sinf };
  }, [grupos]);

  const gruposVista = useMemo(() => {
    if (!periodo) return grupos;
    if (periodo === "VENCIDAS") return grupos.filter((e) => e.fecha && e.fecha < hoy());
    if (periodo === "SIN") return grupos.filter((e) => !e.fecha);
    return grupos.filter((e) => e.mes === periodo);
  }, [grupos, periodo]);

  /* [11-nov-2026] Fran: «faltó ajustar bien las columnas en por obra».
     La tabla repartía el ancho según lo que cada columna traía adentro, y en el
     modo por obra casi todas vienen vacías: una obra no tiene back order ni
     stock, y su total cae en UN mes y deja los demás en blanco. Una columna sin
     nada se encoge a nada, el encabezado y el cuerpo dejan de coincidir y se
     ven corridos.

     Con `table-layout: fixed` y un `<colgroup>` el ancho lo fija la columna y
     no su contenido, así que encabezado, totales y renglones caen siempre en la
     misma vertical, tenga o no datos. `minWidth` es la suma: cuando no cabe, el
     contenedor hace scroll en vez de apretar las columnas hasta encimarlas. */
  const anchos = useMemo(() => {
    const a = [28, 34, 84, 230, 72, 72, 74, 74, 56, 86];
    for (let i = 0; i < mesesVisibles.length; i++) { a.push(70); if (verPrecios) a.push(96); }
    return a;
  }, [mesesVisibles.length, verPrecios]);
  const anchoTabla = anchos.reduce((s, n) => s + n, 0);

  const totMes = (m) => vistas.reduce((a, f) => a + (f.porMes[m] || 0), 0);
  /* [11-nov-2026] Fran: «sería bueno en el MRP por material también poder ver
     los valores en $ MXP de lo que representa… agregar una columna después de
     cada mes con el valor en $».
     El costo es el de Zoho Books (`purchase_rate`, o el costo vigente del
     catálogo) y la organización factura en pesos, así que esto ya es MXN: no
     se convierte nada. La columna contesta lo que la de piezas no puede —
     3,372 piezas en diciembre no dicen si son tornillos o baterías. */
  const totMesMxn = (m) => vistas.reduce((a, f) => a + (f.porMes[m] || 0) * (+f.costo || 0), 0);

  const alterna = (sku) => setSel((s) => { const n = new Set(s); n.has(sku) ? n.delete(sku) : n.add(sku); return n; });
  const marcarVistos = () => setSel(new Set(vistas.map((f) => f.sku)));
  const seleccionados = vistas.filter((f) => sel.has(f.sku));

  const bajar = (nombre, cab, filasCsv) => {
    const csv = [cab, ...filasCsv].map((r) => r.map(csvCell).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = nombre; a.click();
  };

  //
  // OTROS MESES existe porque los meses apagados NO salen en el archivo, y sin
  // esa columna el renglón no cuadra: POR SURTIR decía 272 y los meses sumaban
  // 115 sin que nada explicara el hueco. Con ella, POR SURTIR = suma de los
  // meses + otros meses, siempre.
  const exportar = () => bajar(`MRP_${hoy()}.csv`,
    ["SKU", "DESCRIPCION", "PROVEEDOR", "BACK ORDER", "POR SURTIR", "STOCK AL DIA", "STOCK FINAL", "QTY", "PEDIR ANTES DE", "DIAS DE ENTREGA", "DISPONIBLE SEGUN ZOHO",
     ...mesesVisibles.map((m) => `${mesTitulo(m)} (APARTADO)`), "OTROS MESES"],
    vistas.map((f) => {
      const enVista = mesesVisibles.reduce((a, m) => a + (f.porMes[m] || 0), 0);
      return [f.sku, f.desc, f.prov, f.backOrder, f.porSurtir, f.stock, f.stockFinal,
        qty[f.sku] ?? "", f.pedirAntes || "", f.lead, f.dispZoho ?? "",
        ...mesesVisibles.map((m) => f.porMes[m] || 0), f.porSurtir - enVista];
    }));

  // Orden de compra: solo lo marcado, agrupado por proveedor. La cantidad es la
  // de QTY; si no la capturó, el faltante. Nunca se inventa un número cuando no
  // falta nada — esos renglones salen en blanco para que los llene a mano.
  // ── Solicitud de cotización ───────────────────────────────────────────────
  // Este documento SALE DE LA EMPRESA: se le manda a varios proveedores para
  // que cada uno ponga su precio. Por eso lleva SOLO lo que el proveedor
  // necesita para cotizar — código, concepto y cantidad — y nada de lo nuestro.
  //
  // Lo que se quitó a propósito, y por qué:
  //   · PROVEEDOR      mandarle a uno la cotización con el nombre de otro
  //                    impreso delata con quién lo estamos comparando.
  //   · STOCK, EN CAMINO, APARTADO, FALTA
  //                    le dicen al proveedor qué tan urgidos estamos y cuánto
  //                    inventario tenemos. Eso es posición de negociación, y se
  //                    la estábamos regalando en cada envío.
  const partidasCotizacion = () => [...seleccionados]
    .sort((a, b) => a.desc.localeCompare(b.desc, "es"))
    .map((f) => ({ sku: f.sku, desc: f.desc, cant: +(qty[f.sku] ?? (f.stockFinal < 0 ? -f.stockFinal : 0)) || 0 }))
    .filter((x) => x.cant > 0);

  const folioCot = () => {
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, "0");
    return `COT-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
  };

  // El documento con membrete, listo para mandarse. Mismo patrón que el estado
  // de pagos del proyecto: se abre en ventana aparte y se guarda como PDF.
  const exportarCotizacion = () => {
    const items = partidasCotizacion();
    if (!items.length) { setAviso({ t: "err", m: "Ningún artículo marcado tiene cantidad. Captura QTY o marca algo que falte." }); return; }
    const folio = folioCot();
    const ahora = new Date();
    const fechaLarga = ahora.toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" });
    const horaCorta = ahora.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
    const esc = (v) => String(v ?? "").replace(/[<>&]/g, (x) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[x]));
    const EMP = { nombre: "INNOVACIÓN SOLAR", dir: "KM 3.5 Carretera CSL–SJC, Cabo San Lucas, B.C.S. 23454, México", tel: "+52 624 105 94 78", web: "www.innovacionsolar.com" };
    const filas = items.map((x, i) => `<tr><td class="n">${i + 1}</td><td class="sku">${esc(x.sku)}</td><td>${esc(x.desc)}</td><td class="c">${x.cant}</td><td class="c">PZA</td><td class="llenar"></td><td class="llenar"></td></tr>`).join("");
    const nombrePDF = `Solicitud de cotizacion ${folio}.pdf`;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(nombrePDF)}</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"><\/script>
<style>
  body{font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1a1d21;background:#eef1f0;margin:0;padding:18px}
  #doc{max-width:760px;margin:0 auto;background:#fff;padding:26px 30px;border-radius:8px}
  .head{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:3px solid #047857;padding-bottom:12px}
  .head img{height:42px}
  .co{text-align:right;font-size:10px;color:#6b7280;line-height:1.5}
  .co b{color:#047857;font-size:12px;letter-spacing:.03em}
  h1{font-size:19px;color:#065f46;margin:18px 0 2px}
  .sub{color:#6b7280;font-size:11px;margin:0 0 14px}
  .meta{display:flex;gap:26px;flex-wrap:wrap;background:#f6faf8;border:1px solid #e3efe9;border-radius:10px;padding:10px 16px;margin-bottom:14px}
  .k{color:#6b7280;font-size:9px;text-transform:uppercase;letter-spacing:.06em;margin:0 0 2px}
  .v{font-size:13px;font-weight:600;margin:0}
  .para{border:1px solid #e5e7eb;border-radius:10px;padding:10px 16px;margin-bottom:14px;font-size:11px;color:#4b5563}
  .linea{display:inline-block;border-bottom:1px solid #9aa2ab;min-width:200px;margin-left:6px}
  table{width:100%;border-collapse:collapse;font-size:12px}
  th{font-size:9px;text-transform:uppercase;letter-spacing:.05em;color:#fff;background:#047857;padding:7px 8px;text-align:left}
  td{padding:6px 8px;border-bottom:1px solid #eee}
  .n{color:#9aa2ab;width:26px;text-align:right}
  .sku{font-family:ui-monospace,Menlo,monospace;font-weight:600;white-space:nowrap}
  .c{text-align:center;white-space:nowrap}
  .llenar{background:#fffdf5;border-bottom:1px solid #e8dcc0;width:96px}
  .nota{margin-top:16px;font-size:10px;color:#6b7280;line-height:1.7}
  .foot{margin-top:20px;border-top:1px solid #eee;padding-top:10px;font-size:10px;color:#9aa2ab;text-align:center;line-height:1.6}
  #status{max-width:760px;margin:10px auto 0;text-align:center;color:#6b7280;font-size:12px}
  @media print{ #status{display:none} @page{margin:12mm} body{background:#fff;padding:0} #doc{border-radius:0} }
</style></head><body>
<div id="doc">
  <div class="head"><img src="${LOGO_ISO}" alt="Innovación Solar"/><div class="co"><b>${EMP.nombre}</b><br>${EMP.dir}<br>Tel: ${EMP.tel} · ${EMP.web}</div></div>
  <h1>Solicitud de cotización</h1>
  <p class="sub">Agradeceremos su mejor precio y tiempo de entrega para las siguientes partidas.</p>
  <div class="meta">
    <div><p class="k">Folio</p><p class="v">${esc(folio)}</p></div>
    <div><p class="k">Fecha</p><p class="v">${fechaLarga}</p></div>
    <div><p class="k">Hora</p><p class="v">${horaCorta} h</p></div>
    <div><p class="k">Partidas</p><p class="v">${items.length}</p></div>
  </div>
  <div class="para">Proveedor:<span class="linea"></span> &nbsp;&nbsp; Atención:<span class="linea"></span></div>
  <table>
    <thead><tr><th></th><th>Código</th><th>Concepto</th><th style="text-align:center">Cant.</th><th style="text-align:center">Unidad</th><th style="text-align:center">Precio unitario</th><th style="text-align:center">Entrega (días)</th></tr></thead>
    <tbody>${filas}</tbody>
  </table>
  <p class="nota">
    Favor de indicar precio unitario, moneda, tiempo de entrega y vigencia de la cotización.<br>
    Precios antes de IVA. Entrega en ${EMP.dir}, salvo que se indique otra cosa.<br>
    Cualquier duda sobre las especificaciones, con gusto la aclaramos antes de que coticen.
  </p>
  <div class="foot">${EMP.nombre} · ${EMP.dir} · Tel: ${EMP.tel} · ${EMP.web}</div>
</div>
<p id="status">Generando el PDF…</p>
<script>
  window.addEventListener('load', function () {
    var s = document.getElementById('status'), el = document.getElementById('doc');
    if (window.html2pdf) {
      var opt = { margin: 10, filename: ${JSON.stringify(nombrePDF)}, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: 'letter', orientation: 'portrait' } };
      window.html2pdf().set(opt).from(el).save().then(function () { s.textContent = 'Listo — revisa tus Descargas. Ya puedes cerrar esta ventana.'; }).catch(function () { window.print(); });
    } else { setTimeout(function () { window.print(); }, 400); }
  });
<\/script></body></html>`;
    const w = window.open("", "_blank", "width=880,height=1000");
    if (!w) { setAviso({ t: "err", m: "El navegador bloqueó la ventana. Permite las ventanas emergentes de este sitio." }); return; }
    w.document.write(html); w.document.close();
    setAviso({ t: "ok", m: `Solicitud ${folio} con ${items.length} partida(s). Mándasela a todos los proveedores que quieras comparar.` });
  };

  // El mismo contenido en CSV, para el proveedor que prefiere devolverlo lleno
  // en Excel en vez de escribir sobre el PDF.
  const exportarCotizacionCSV = () => {
    const items = partidasCotizacion();
    if (!items.length) { setAviso({ t: "err", m: "Ningún artículo marcado tiene cantidad. Captura QTY o marca algo que falte." }); return; }
    const folio = folioCot();
    bajar(`${folio}.csv`,
      ["#", "CODIGO", "CONCEPTO", "CANTIDAD", "UNIDAD", "PRECIO UNITARIO", "MONEDA", "ENTREGA (DIAS)", "VIGENCIA"],
      items.map((x, i) => [i + 1, x.sku, x.desc, x.cant, "PZA", "", "", "", ""]));
    setAviso({ t: "ok", m: `${folio}.csv — ${items.length} partida(s), con las columnas de precio vacías para que el proveedor las llene.` });
  };

  // Formato de importación de órdenes de compra de Zoho Books: un renglón por
  // partida y el mismo número de orden para todas las del mismo proveedor, que
  // es lo que Zoho usa para agruparlas. Se sube tal cual en
  // Compras › Órdenes de compra › Importar. El número es un borrador: Zoho lo
  // renumera al aceptarlo.
  const exportarZoho = () => {
    if (!seleccionados.length) return;
    const SIN_PROV = "(SIN PROVEEDOR)";
    const porProv = {};
    for (const f of [...seleccionados].sort((a, b) => a.desc.localeCompare(b.desc, "es"))) {
      const k = f.prov || SIN_PROV;
      (porProv[k] = porProv[k] || []).push(f);
    }
    const hoyISO = hoy();
    const filasCsv = [];
    let n = 0;
    for (const [prov, arts] of Object.entries(porProv)) {
      n++;
      const folio = `MRP-${hoyISO.replace(/-/g, "")}-${n}`;
      for (const f of arts) {
        const cant = +(qty[f.sku] ?? (f.stockFinal < 0 ? -f.stockFinal : 0)) || 0;
        if (cant <= 0) continue;
        filasCsv.push([folio, hoyISO, "", prov === SIN_PROV ? "" : prov, "MXN", f.desc, f.sku, f.desc,
          cant, f.costo || "", f.costo ? +(cant * f.costo).toFixed(2) : "",
          `Generado del MRP ${hoyISO} · stock ${f.stock}, en camino ${f.backOrder}, apartado ${f.porSurtir}`]);
      }
    }
    if (!filasCsv.length) { setAviso({ t: "err", m: "Ningún artículo marcado tiene cantidad. Captura QTY o marca algo que falte." }); return; }
    bajar(`OC_Zoho_${hoyISO}.csv`,
      ["Purchase Order Number", "Purchase Order Date", "Expected Delivery Date", "Vendor Name", "Currency Code",
       "Item Name", "SKU", "Item Desc", "Quantity Ordered", "Item Price", "Item Total", "Notes"],
      filasCsv);
    setAviso({ t: "ok", m: `${filasCsv.length} partida(s) en ${n} orden(es) de compra, listas para importar en Zoho Books.` });
  };

  if (cargando) return <p className="text-xs text-stone-500">Cargando el MRP…</p>;
  if (err) return <p className="text-xs text-red-600">No se pudo cargar: {err}</p>;

  const faltaAlgo = !cat || !inv || !comp;
  const chip = (on, set, txt, n) => (
    <button onClick={() => set(!on)}
      className={`px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${on ? "bg-stone-800 text-white border-stone-800" : "border-stone-300 text-stone-600 hover:bg-stone-50"}`}>
      {txt}{n != null && <span className="ml-1 opacity-70">{mx0(n)}</span>}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-gradient-to-r from-teal-800 to-emerald-700 text-white px-4 py-3">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-teal-200">Planeación de requerimientos de material</p>
            <h2 className="text-lg font-semibold leading-tight">MRP · Compras y abastecimiento</h2>
          </div>
          <div className="flex items-center gap-2">
            {/* [10-nov-2026] Las dos caras del mismo dato. La de material
                contesta «¿cuánto compro?»; la de obra, «¿esta obra se puede
                surtir?». Son interruptor y no dos pantallas porque es la misma
                medición: separarlas invita a que se desincronicen. */}
            <div className="flex rounded-lg overflow-hidden border border-teal-500/60 text-[11px]">
              <button onClick={() => setPorObraOn(false)}
                className={`px-2.5 py-1 font-medium ${!porObraOn ? "bg-white text-teal-800" : "text-teal-100 hover:bg-teal-700/50"}`}>Por material</button>
              <button onClick={() => setPorObraOn(true)}
                className={`px-2.5 py-1 font-medium ${porObraOn ? "bg-white text-teal-800" : "text-teal-100 hover:bg-teal-700/50"}`}>Por obra</button>
            </div>
            {porObraOn && (
              <select value={periodo} onChange={(e) => setPeriodo(e.target.value)}
                title="Filtra las obras por el periodo en que están calendarizadas"
                className="rounded-lg border border-teal-500/60 bg-teal-800/40 px-2 py-1 text-[11px] text-white">
                <option value="">Todos los periodos ({grupos.length})</option>
                {periodos.venc > 0 && <option value="VENCIDAS">Vencidas ({periodos.venc})</option>}
                {periodos.meses.map(([m, n]) => (
                  <option key={m} value={m}>{mesTitulo(m)} ({n})</option>
                ))}
                {periodos.sinf > 0 && <option value="SIN">Sin fecha ({periodos.sinf})</option>}
              </select>
            )}
            <button onClick={() => setVerPrecios(!verPrecios)}
              title="Muestra u oculta la columna de dinero que va después de cada mes"
              className={`px-2.5 py-1 rounded-lg border border-teal-500/60 text-[11px] font-medium ${
                verPrecios ? "bg-white text-teal-800" : "text-teal-100 hover:bg-teal-700/50"}`}>
              {verPrecios ? "Precios ●" : "Precios ○"}
            </button>
            {/* El correo del MRP va en USD y la app calcula en pesos. Sin esto,
                comparar las dos cifras obliga a dividir a mano.  [11-nov-2026] */}
            {verPrecios && (
            <div className="flex rounded-lg overflow-hidden border border-teal-500/60 text-[11px]">
              <button onClick={() => setUsd(false)}
                className={`px-2.5 py-1 font-medium ${!usd ? "bg-white text-teal-800" : "text-teal-100 hover:bg-teal-700/50"}`}>MXN</button>
              <button onClick={() => setUsd(true)} disabled={!(+tcFix > 0)}
                title={+tcFix > 0 ? `Al TC fix ${tcFix}` : "Captura el TC fix en Tesorería para ver en dólares"}
                className={`px-2.5 py-1 font-medium ${usd ? "bg-white text-teal-800" : "text-teal-100 hover:bg-teal-700/50"} ${!(+tcFix > 0) ? "opacity-40 cursor-not-allowed" : ""}`}>USD</button>
            </div>
            )}
            <p className="text-[11px] text-teal-100 font-mono">
              {porObraOn
                ? `${mx0(gruposVista.length)} obra(s)${periodo ? ` de ${mx0(grupos.length)}` : ""}`
                : `${mx0(filas.length)} SKU`} · corte {inv?.fecha || cat?.fecha || "—"}
              {usd && +tcFix > 0 ? ` · TC ${tcFix}` : ""}
            </p>
          </div>
        </div>
        <p className="text-[11px] text-teal-50 mt-1.5 max-w-3xl">
          El catálogo completo de Zoho contra lo que ya está apartado en órdenes de venta, lo que viene en camino
          y lo que piden las obras de IS-PMT. Una sola pantalla para decidir, SKU por SKU, qué hay que comprar y cuándo.
        </p>
        <details className="mt-2 group">
          <summary className="text-[11px] text-teal-200 cursor-pointer hover:text-white select-none marker:content-none">
            <span className="underline underline-offset-2">Cómo se lee esta pantalla</span>
          </summary>
          <div className="mt-2 grid gap-x-6 gap-y-1 text-[11px] text-teal-50 sm:grid-cols-2">
            <p><b className="text-white">BACK ORDER</b> — piezas en órdenes de compra abiertas que todavía no llegan. Debajo, la fecha estimada del lote más próximo.</p>
            <p><b className="text-white">POR SURTIR</b> — lo apartado en órdenes de venta abiertas de Zoho, del almacén central: lo pedido menos lo entregado.</p>
            <p><b className="text-white">STOCK AL DÍA</b> — existencia física en Almacén Central según Zoho, sin descontar apartados.</p>
            <p><b className="text-white">STOCK FINAL</b> — back order + stock al día − por surtir. En rojo cuando da negativo: eso es lo que falta comprar.</p>
            <p><b className="text-white">QTY</b> — la cantidad que tú decides pedir. Se escribe a mano, se guarda y alimenta la orden de compra.</p>
            <p><b className="text-white">Columnas por mes</b> — el mismo material <b>apartado</b>, repartido por la fecha de instalación que trae el calendario de IS-PMT. Los meses se prenden y apagan; lo que no está calendarizado cae en «sin fecha».</p>
            <p className="sm:col-span-2"><b className="text-white">Una sola fuente</b> — las cantidades salen todas de la orden de venta de Zoho: pedido menos entregado. Lo que ya se entregó desaparece de POR SURTIR y del MRP. De IS-PMT se usa una sola cosa, la que Zoho no tiene: la <b>fecha de instalación</b> de cada obra.
              Clic en cualquier renglón abre el desglose: qué órdenes lo tienen apartado, de qué obra y para cuándo.</p>
            <p className="sm:col-span-2 text-teal-200">Todo se actualiza solo de madrugada: catálogo 5:00, órdenes de compra 5:10, apartados 5:15, calendario de IS-PMT 5:30, inventario 5:40. Nada se captura a mano. <b className="text-white">Actualizar de Zoho</b> trae catálogo, apartados y órdenes de compra en el momento — para un SKU recién creado o una orden levantada hace un rato. El inventario físico no entra ahí: ése solo corre de madrugada.</p>
          </div>
        </details>
      </div>


      {faltaAlgo && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-300 rounded p-2">
          Falta alguna sincronía de la madrugada: {[!cat && "catálogo", !inv && "inventario", !comp && "comprometido"].filter(Boolean).join(", ")}. Esas columnas salen en cero.
        </p>
      )}
      {nColados > 0 && !verFuera && (
        <p className="text-xs text-amber-900 bg-amber-100 border border-amber-400 rounded p-2">
          <b>{mx0(nColados)}</b> artículo(s) de la lista «fuera del MRP» siguen saliendo porque una obra los pide o están
          apartados en una orden de venta. Van marcados <b className="text-amber-700">FUERA</b> en el renglón. No se esconden
          a propósito: si el SKU está dado de baja, hay que cambiarlo en la orden de venta, no taparlo.
        </p>
      )}
      {nDiscrepan > 0 && (
        <button onClick={() => setSoloDiscrepa(!soloDiscrepa)}
          className={`w-full text-left text-xs rounded p-2 border ${soloDiscrepa ? "bg-amber-100 border-amber-500 text-amber-900" : "bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100"}`}>
          <b>{mx0(nDiscrepan)}</b> artículo(s) donde nuestro cálculo no coincide con el disponible que reporta Zoho.{" "}
          <span className="underline">{soloDiscrepa ? "Ver todos otra vez" : "Ver solo esos"}</span>
        </button>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input value={busca} onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar SKU, descripción o proveedor…" className="px-2 py-1.5 border border-stone-300 rounded text-xs w-64" />
        {chip(soloFalta, setSoloFalta, "Solo faltantes")}
        {chip(soloConFecha, setSoloConFecha, "Solo obras con fecha")}
        {chip(ocultaBaja, setOcultaBaja, "Ocultar dados de baja")}
        <span className="text-xs text-stone-500">
          {mx0(vistas.length)} de {mx0(universo)} SKU
          {escondidos > 0 && <span className="text-amber-700"> · {mx0(escondidos)} escondidos por filtros</span>}
        </span>
        <button onClick={actualizar} disabled={!!sincro}
          title="Trae de Zoho el catálogo, las órdenes de compra y lo apartado en órdenes de venta, en ese orden. Si algo falla, lo demás se guarda igual. El inventario físico no: ése corre de madrugada."
          className={`px-3 py-1.5 text-xs font-medium rounded border ${sincro
            ? "border-stone-200 text-stone-400 cursor-wait" : "bg-teal-700 text-white border-teal-700 hover:bg-teal-800"}`}>
          {sincro ? `Trayendo ${sincro}…` : "Actualizar de Zoho"}
        </button>
        <button onClick={exportar} className="px-3 py-1.5 border border-stone-300 text-stone-600 text-xs font-medium rounded hover:bg-stone-50">Exportar tabla</button>
        {/* No es un filtro: cambia la tabla por la lista de lo que alguien marco
            como «no es material de obra». Hoy son 242 y ninguno trae material
            apartado, asi que es mantenimiento, no operacion diaria. Entre los
            filtros parecia uno mas.  [11-nov-2026] */}
        {(nFuera > 0 || verFuera) && (
          <button onClick={() => { setVerFuera(!verFuera); setSel(new Set()); }}
            title="Artículos que no son material de obra: servicios, viáticos, consumibles, dados de baja. Esta lista se mantiene a mano."
            className={`px-2.5 py-1.5 text-[11px] font-medium rounded border whitespace-nowrap ${
              verFuera ? "bg-amber-600 text-white border-amber-600" : "border-amber-400 text-amber-700 hover:bg-amber-50"}`}>
            {verFuera ? "← Volver al MRP" : `Fuera del MRP ${mx0(nFuera)}`}
          </button>
        )}
      </div>

      <p className="text-[10px] text-stone-400">
        Catálogo {cat?.fecha || "—"} · inventario {inv?.fecha || "—"} · OC {oc?.fecha || "—"} · comprometido {comp?.fecha || "—"}
      </p>

      {meses.length > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-[10px] uppercase tracking-widest text-stone-400 shrink-0">Meses</span>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 flex-nowrap">
            {meses.map((m) => {
              const prendido = !mesesOff.has(m);
              const vacio = !(totPorMes[m] > 0);
              const pasado = m !== "SIN" && m < mesAhora();
              return (
                <button key={m} onClick={() => alternaMes(m)}
                  title={vacio ? "Sin material apartado todavía" : `${mx0(totPorMes[m])} piezas`}
                  className={`shrink-0 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                    prendido ? (pasado ? "bg-red-700 text-white border-red-700" : "bg-teal-700 text-white border-teal-700")
                             : `border-stone-300 ${vacio ? "text-stone-300" : "text-stone-400 line-through"}`}`}>
                  {mesTitulo(m)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-teal-50 border border-teal-300 rounded-lg px-3 py-2">
          <span className="text-xs text-teal-900"><b>{mx0(sel.size)}</b> artículo(s) marcados</span>
          <button onClick={exportarZoho} className="px-3 py-1.5 bg-teal-700 text-white text-xs font-medium rounded hover:bg-teal-800"
            title="CSV con las columnas de importación de órdenes de compra de Zoho Books, una orden por proveedor">
            Orden de compra · formato Zoho
          </button>
          <button onClick={exportarCotizacion} className="px-3 py-1.5 border border-teal-600 text-teal-800 text-xs font-medium rounded hover:bg-teal-100"
            title="Documento con membrete, folio y fecha, listo para mandarle a varios proveedores. Sin proveedor ni existencias: eso no sale de la empresa.">
            Exportar para cotizar
          </button>
          <button onClick={exportarCotizacionCSV} className="text-[11px] text-teal-700 hover:underline"
            title="Las mismas partidas en CSV, con las columnas de precio vacías">
            · CSV para llenar
          </button>
          <button onClick={() => cambiarFuera(seleccionados.map((f) => f.sku), !verFuera)}
            title={verFuera ? "Vuelven a contar como material de obra" : "Dejan de salir en el MRP: servicios, viáticos, consumibles"}
            className="px-3 py-1.5 border border-amber-500 text-amber-800 text-xs font-medium rounded hover:bg-amber-50">
            {verFuera ? "Regresar al MRP" : "Sacar del MRP"}
          </button>
          <button onClick={() => setSel(new Set())} className="text-[11px] text-teal-700 hover:underline">quitar marcas</button>
        </div>
      )}

      <div ref={cajaRef} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
        className="bg-white border border-stone-200 rounded-lg overflow-auto" style={{ maxHeight: "65vh" }}>
        <table className="text-[11px]" style={{ borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed", width: "100%", minWidth: anchoTabla }}>
          <colgroup>{anchos.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <thead className="bg-stone-100 text-[9px] uppercase tracking-wider text-stone-500 sticky top-0 z-10">
            <tr>
              <th className="px-1 py-2 w-8"><input type="checkbox" checked={sel.size > 0 && sel.size >= vistas.length} onChange={(e) => (e.target.checked ? marcarVistos() : setSel(new Set()))} /></th>
              <th className="text-right px-1 py-2 w-10">#</th>
              <th className="text-left px-2 py-2">SKU</th>
              <th className="text-left px-2 py-2">DESCRIPCION</th>
              <th className="text-right px-2 py-2">BACK ORDER</th>
              <th className="text-right px-2 py-2" title="Apartado en órdenes de venta abiertas de Zoho. Es lo que reparten las columnas por mes.">POR SURTIR</th>
              <th className="text-right px-2 py-2">STOCK AL DIA</th>
              <th className="text-right px-2 py-2 bg-stone-200">STOCK FINAL</th>
              <th className="text-right px-2 py-2">QTY</th>
              <th className="text-right px-2 py-2 bg-amber-50 text-amber-800 whitespace-nowrap"
                  title={porObraOn
                    ? "En el renglón de la obra: la fecha en que instala. En sus materiales: la fecha límite para pedirlos (instalación menos tiempo de entrega)."
                    : "Fecha de instalación de la obra más próxima que lo necesita, menos el tiempo de entrega del material"}>
                {porObraOn ? "INSTALA / PEDIR" : "PEDIR ANTES DE"}
              </th>
              {mesesVisibles.map((m) => (
                <Fragment key={m}>
                  <th className="text-right px-2 py-2 bg-teal-50 text-teal-800">{mesTitulo(m)}</th>
                  {verPrecios && <th className="text-right px-2 py-2 bg-teal-100/70 text-teal-900" title="Lo que vale lo apartado de ese mes, al costo de Zoho Books">{usd ? "$ USD" : "$ MXN"}</th>}
                </Fragment>
              ))}
            </tr>
            <tr className="bg-stone-50 text-stone-700">
              <td className="px-1 py-1.5" colSpan={4}><span className="text-[10px] font-semibold">TOTALES</span></td>
              <td className="px-2 py-1.5 text-right font-mono">{mx0(tot("backOrder"))}</td>
              <td className="px-2 py-1.5 text-right font-mono">{mx0(tot("porSurtir"))}</td>
              <td className="px-2 py-1.5 text-right font-mono">{mx0(tot("stock"))}</td>
              <td className="px-2 py-1.5 text-right font-mono bg-stone-200">{mx0(tot("stockFinal"))}</td>
              <td className="px-2 py-1.5 text-right font-mono text-teal-800">{totQty ? mx0(totQty) : ""}</td>
              <td className="px-2 py-1.5 text-right font-mono bg-amber-50 text-[10px] text-red-700">{nVencidos ? `${mx0(nVencidos)} vencid${nVencidos === 1 ? "o" : "os"}` : ""}</td>
              {mesesVisibles.map((m) => (
                <Fragment key={m}>
                  <td className="px-2 py-1.5 text-right font-mono bg-teal-50">{mx0(totMes(m))}</td>
                  {verPrecios && <td className="px-2 py-1.5 text-right font-mono bg-teal-100/70 text-teal-900">{dinero(totMesMxn(m))}</td>}
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>

            {/* ─── AGRUPADO POR OBRA. Mismas columnas, otros renglones. ─── */}
            {porObraOn && gruposVista.map((e) => {
              const llave = e.ov || e.proyecto;
              const abierta = obraAbierta === llave;
              const vencida = e.fecha && e.fecha < hoy();
              return (
                <Fragment key={llave}>
                  <tr onClick={() => setObraAbierta(abierta ? null : llave)}
                      className={`cursor-pointer border-t border-stone-200 ${vencida ? "bg-red-50 hover:bg-red-100" : "bg-stone-50 hover:bg-stone-100"}`}>
                    <td className="px-1 text-center text-stone-400">{abierta ? "▼" : "▶"}</td>
                    <td className="px-1 text-right font-mono text-stone-400">{e.mats.length}</td>
                    <td className="px-2 font-mono text-[10px] text-stone-500">{e.ov || "—"}</td>
                    <td className="px-2 font-semibold">{e.proyecto || "(sin nombre)"}
                      {vencida && <span className="ml-2 font-normal text-[10px] text-red-700 font-bold">VENCIDA</span>}
                      {e.fecha && <span className="ml-2 font-normal text-[10px] text-stone-400">{mesTitulo(e.mes)}</span>}
                      {/* Lo apartado NO es lo que hay que comprar. Aquí se parte
                          en tres para que no se lea como una compra pendiente. */}
                      {e.cob && (
                        <span className="ml-2 font-normal text-[10px] whitespace-nowrap">
                          {e.cob.valAlmacen > 0 && <span className="text-emerald-700" title="Ya está en el almacén, repartido por fecha de instalación">● {dinero(e.cob.valAlmacen)} en almacén</span>}
                          {e.cob.valOc > 0 && <span className="text-sky-700 ml-1.5" title="Ya está comprado: viene en una orden de compra">● {dinero(e.cob.valOc)} en OC</span>}
                          {e.cob.costoComprar > 0
                            ? <span className="text-red-700 font-bold ml-1.5" title={`${e.cob.nFalta} material(es) sin cubrir`}>● {dinero(e.cob.costoComprar)} por comprar</span>
                            : <span className="text-emerald-700 font-bold ml-1.5">✓ nada por comprar</span>}
                        </span>
                      )}
                    </td>
                    <td /><td className="px-2 text-right font-mono font-semibold">{mx0(e.total)}</td>
                    <td /><td className="bg-stone-200" /><td />
                    <td className={`px-2 text-right font-mono bg-amber-50 whitespace-nowrap text-[10px] font-semibold ${vencida ? "text-red-700" : "text-amber-900"}`}
                        title={e.fecha ? `Instala el ${e.fecha}` : "Esta obra no tiene fecha de instalación en IS-PMT"}>
                      {e.fecha ? e.fecha.slice(5) : "sin fecha"}
                    </td>
                    {mesesVisibles.map((m) => (
                      <Fragment key={m}>
                        <td className="px-2 text-right font-mono bg-teal-50 font-semibold">{m === e.mes ? mx0(e.total) : ""}</td>
                        {verPrecios && <td className="px-2 text-right font-mono bg-teal-100/70 text-teal-900 font-semibold">{m === e.mes ? dinero(e.valor) : ""}</td>}
                      </Fragment>
                    ))}
                  </tr>
                  {abierta && e.mats.map(({ f, cant }) => (
                    <tr key={llave + "|" + f.sku} className="border-t border-stone-100 bg-white">
                      <td />
                      <td />
                      <td className="px-2 font-mono text-[10px]">{f.sku}</td>
                      <td className="px-2 pl-6 text-stone-600">
                        {(() => {
                          const c = e.cob?.porSku.get(String(f.sku).toUpperCase());
                          if (!c) return null;
                          const t = c.porComprar > 0
                            ? `Faltan ${mx0(c.porComprar)} por comprar · ${mx0(c.enAlmacen)} en almacén · ${mx0(c.enOc)} en OC`
                            : (c.enOc > 0 ? `Cubierto: ${mx0(c.enAlmacen)} en almacén y ${mx0(c.enOc)} ya comprados` : "Cubierto con lo que hay en almacén");
                          const color = c.porComprar > 0 ? "text-red-600" : c.enOc > 0 ? "text-sky-600" : "text-emerald-600";
                          return <span className={`mr-1.5 ${color}`} title={t}>●</span>;
                        })()}
                        {f.desc}
                      </td>
                      <td className="px-2 text-right font-mono text-sky-700">{f.backOrder || ""}</td>
                      <td className="px-2 text-right font-mono">{mx0(cant)}</td>
                      <td className="px-2 text-right font-mono">{f.stock || ""}</td>
                      <td className={`px-2 text-right font-mono bg-stone-100 ${f.stockFinal < 0 ? "text-red-700 font-semibold" : ""}`}>{mx0(f.stockFinal)}</td>
                      <td className="px-2 text-right font-mono text-teal-800">{qty[f.sku] || ""}</td>
                      <td className={`px-2 text-right font-mono bg-amber-50 text-[10px] ${f.pedirAntes && f.pedirAntes < hoy() ? "text-red-700 font-semibold" : "text-amber-800"}`}>
                        {f.pedirAntes ? f.pedirAntes.slice(5) : ""}
                      </td>
                      {mesesVisibles.map((m) => (
                        <Fragment key={m}>
                          <td className="px-2 text-right font-mono bg-teal-50/40">{m === e.mes ? mx0(cant) : ""}</td>
                          {verPrecios && <td className="px-2 text-right font-mono bg-teal-100/40 text-teal-900">{m === e.mes ? dinero(cant * (+f.costo || 0)) : ""}</td>}
                        </Fragment>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
            {!porObraOn && primero > 0 && <tr style={{ height: primero * ALTO + (idxAbierto >= 0 && idxAbierto < primero ? altoDet : 0) }}><td colSpan={10 + mesesVisibles.length * (verPrecios ? 2 : 1)} /></tr>}
            {!porObraOn && enPantalla.map((f, i) => (
              <Fragment key={f.sku}>
              {/* Recuadro morado: lo que IS-PMT pide para obra. Continuo si la
                  obra está calendarizada, punteado si no tiene fecha. Va como
                  `outline` porque la tabla usa borderCollapse separate y un
                  borde en el <tr> no se pinta. */}
              <tr style={{ height: ALTO, outline: f.obras.length ? `2px ${f.calendarizado ? "solid" : "dashed"} ${detalle === f.sku ? "#7e22ce" : "#c084fc"}` : "none", outlineOffset: "-2px" }}
                onClick={(e) => { if (!["INPUT", "BUTTON"].includes(e.target.tagName)) setDetalle(detalle === f.sku ? null : f.sku); }}
                title={f.obras.length ? `${f.obras.length} obra(s) de IS-PMT lo piden${f.calendarizado ? "" : ", ninguna calendarizada"} · clic para el desglose` : "Clic para ver en qué obras está"}
                className={`border-t border-stone-100 cursor-pointer ${
                  detalle === f.sku ? "bg-purple-50" : sel.has(f.sku) ? "bg-teal-50/70" : "hover:bg-stone-50"}`}>
                <td className="px-1"><input type="checkbox" checked={sel.has(f.sku)} onChange={() => alterna(f.sku)} /></td>
                <td className="px-1 text-right font-mono text-[10px] text-stone-400">{mx0(primero + i + 1)}</td>
                <td className="px-2 whitespace-nowrap">
                  <span className={`font-mono font-semibold ${f.activo ? "" : "text-stone-400 line-through"}`}
                    title={f.activo ? "" : "Dado de baja en Zoho"}>{f.sku}</span>
                  {colado(f) && (
                    <span className="ml-1 px-1 rounded bg-amber-200 text-amber-900 text-[8px] font-bold align-middle"
                      title="Está en la lista de fuera del MRP, pero una obra lo pide o está apartado en una orden de venta. Por eso sigue saliendo.">
                      FUERA
                    </span>
                  )}
                </td>
                <td className="px-2 text-stone-600 max-w-xs truncate" title={f.desc}>{f.desc}</td>
                <td className="px-2 text-right font-mono"
                  title={f.lotes.length ? f.lotes.map((l) => `${l.oc}: ${l.qty} pza${l.eta ? ` · llega ${l.eta}` : " · sin fecha"}`).join("\n") : ""}>
                  {f.backOrder || ""}
                  {/* La fecha más próxima, debajo del número: un back order sin
                      fecha no sirve para decidir. */}
                  {f.eta && <span className="block text-[9px] text-stone-400 font-normal">{f.eta.slice(5)}</span>}
                </td>
                <td className="px-2 text-right font-mono">{f.porSurtir || ""}</td>
                <td className="px-2 text-right font-mono">{f.stock || ""}</td>
                <td className={`px-2 text-right font-mono font-semibold bg-stone-50 ${f.stockFinal < 0 ? "text-red-600" : ""}`}>
                  {f.discrepa && <span className="text-amber-600 mr-1" title={`Zoho reporta ${f.dispZoho} disponible; nosotros ${f.stock - f.porSurtir}. Sin contar el back order.`}>▲</span>}
                  {f.stockFinal}
                </td>
                <td className="px-2">
                  {/* El faltante va en gris como sugerencia, no como valor:
                      cuánto pedir es criterio de compras. */}
                  <input type="number" value={qty[f.sku] ?? ""} onChange={(e) => guardarQty(f.sku, e.target.value)}
                    placeholder={f.stockFinal < 0 ? String(-f.stockFinal) : ""}
                    className="w-16 px-1 py-0.5 border border-stone-200 rounded text-right font-mono text-[11px] placeholder:text-stone-300" />
                </td>
                {/* Sin obra calendarizada no hay contra qué medir: se muestra
                    el tiempo de entrega para que igual sirva al decidir. */}
                <td className={`px-2 text-right font-mono bg-amber-50/50 whitespace-nowrap ${f.pedirAntes && f.pedirAntes < hoy() ? "text-red-700 font-semibold" : "text-stone-600"}`}
                  title={`${f.lead} días de entrega (${f.leadPorque})` + (f.obraProxima ? ` · la obra más próxima que lo pide es ${f.obraProxima}, instala ${f.instalaProxima}` : " · ninguna obra calendarizada lo pide todavía")}>
                  {f.pedirAntes
                    ? <>{f.pedirAntes.slice(5)}{f.pedirAntes < hoy() && <span className="block text-[9px] font-normal">vencido</span>}</>
                    : <span className="text-stone-300">{f.lead}d</span>}
                </td>
                {mesesVisibles.map((m) => {
                  const q = f.porMes[m] || 0, v = q * (+f.costo || 0);
                  return (
                    <Fragment key={m}>
                      <td className="px-2 text-right font-mono bg-teal-50/40">{q || ""}</td>
                      {verPrecios && <td className="px-2 text-right font-mono bg-teal-100/40 text-teal-900">{dinero(v)}</td>}
                    </Fragment>
                  );
                })}
              </tr>
              {detalle === f.sku && (
                <tr style={{ outline: "2px solid #7e22ce", outlineOffset: "-2px" }} className="bg-purple-50">
                  <td colSpan={10 + mesesVisibles.length * (verPrecios ? 2 : 1)} className="px-3 py-2">
                    {f.lineas.length === 0 ? (
                      <p className="text-[11px] text-stone-500">{f.sku} no está apartado en ninguna orden de venta abierta.</p>
                    ) : (
                      <table className="w-full text-[11px]">
                        <thead className="text-[9px] uppercase tracking-wider text-purple-500">
                          <tr>
                            <th className="text-left py-0.5">OV</th><th className="text-left">Proyecto</th><th className="text-left">Instala</th>
                            <th className="text-right">Apartado en Zoho</th>
                          </tr>
                        </thead>
                        <tbody>
                          {f.lineas.map((o, k) => {
                            return (
                              <tr key={k} className="border-t border-purple-100">
                                <td className="py-0.5 font-mono text-purple-700">{o.ov || "—"}</td>
                                <td className="text-purple-900">{o.proyecto || "(sin proyecto)"}</td>
                                <td className={o.fecha ? "text-purple-700" : "text-stone-400"}>{o.fecha || "sin calendarizar"}</td>
                                <td className="text-right font-mono">{o.apartado || ""}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
            {!porObraOn && ultimo < vistas.length && <tr style={{ height: (vistas.length - ultimo) * ALTO + (idxAbierto >= ultimo ? altoDet : 0) }}><td colSpan={10 + mesesVisibles.length * (verPrecios ? 2 : 1)} /></tr>}
          </tbody>
        </table>
      </div>

      <p className="text-[10px] text-stone-400">
        STOCK FINAL = BACK ORDER + STOCK AL DIA − POR SURTIR. La columna QTY es tuya: se guarda sola y nadie la pisa.
        El <span className="text-purple-600">●</span> marca lo que IS-PMT pide para obra; haz clic para ver en qué proyecto.
      </p>
    </div>
  );
}

function Mas(props) {
  return (
    <div className="space-y-5">
      <Respaldo {...props} />
      <GuiaSeries />
      <Roadmap />
    </div>
  );
}

function Respaldo({ catalogo, fletes, pedimentos, cuentas, operaciones, tcFix, perfil,
                    saveCatalogo, saveFletes, savePedimentos, saveCuentas, saveOperaciones, saveTcFix, setAviso }) {
  // IMPORTAR ESCRIBE EN adm_kv, Y adm_kv ES DE TODOS.
  // El texto de esta tarjeta decia "la app guarda todo en este dispositivo".
  // Eso quedo de cuando esto era un artefacto con localStorage; hoy
  // storageShim.js guarda en Supabase y su propio comentario dice
  // "Compartido entre todos los usuarios". Por eso un respaldo viejo importado
  // no restauraba "lo tuyo": le regresaba a la empresa entera el catalogo de
  // costos de la fecha del archivo, de un clic en el selector, sin confirmar y
  // sin deshacer. `pend` es el respaldo ya leido pero TODAVIA no aplicado:
  // primero se ve que se gana y que se pierde.
  const [pend, setPend] = useState(null);
  const admin = !!perfil?.admin_accesos;

  const cuantos = (v) =>
    Array.isArray(v) ? v.length : (v && typeof v === "object") ? Object.keys(v).length : null;

  const exportar = () => {
    const data = { _app: "AdminAppISO", _version: 1, _fecha: new Date().toISOString(), catalogo, fletes, pedimentos, cuentas, operaciones, tcFix };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = `AdminAppISO-respaldo-${hoy()}.json`;
    a.click();
    setAviso({ t: "ok", m: "Respaldo descargado. Guardalo FUERA de Supabase." });
  };

  // Leer no aplica nada. Solo arma el comparativo para que la confirmacion
  // diga numeros y no un "estas seguro?" que nadie lee.
  const leer = async (file) => {
    if (!file) return;
    try {
      const d = extraerJSON(await file.text());
      if (!d || typeof d !== "object" || d._app !== "AdminAppISO") {
        setAviso({ t: "err", m: "Ese archivo no es un respaldo de AdminAppISO." });
        return;
      }
      setPend({
        d,
        fecha: String(d._fecha || "").slice(0, 10) || "sin fecha",
        cmp: [
          ["Articulos", cuantos(d.catalogo), cuantos(catalogo)],
          ["Fletes", cuantos(d.fletes), cuantos(fletes)],
          ["Pedimentos", cuantos(d.pedimentos), cuantos(pedimentos)],
          ["Cuentas", cuantos(d.cuentas), cuantos(cuentas)],
          ["Operaciones", cuantos(d.operaciones), cuantos(operaciones)],
        ].filter(([, enArchivo]) => enArchivo != null),
      });
    } catch {
      setAviso({ t: "err", m: "Archivo de respaldo invalido." });
    }
  };

  const aplicar = () => {
    const d = pend.d;
    if (d.catalogo) saveCatalogo(d.catalogo);
    if (d.fletes) saveFletes(d.fletes);
    if (d.pedimentos) savePedimentos(d.pedimentos);
    if (d.cuentas) saveCuentas(d.cuentas);
    if (d.operaciones) saveOperaciones(d.operaciones);
    if (d.tcFix != null) saveTcFix(d.tcFix);
    const f = pend.fecha;
    setPend(null);
    setAviso({ t: "ok", m: `Respaldo del ${f} aplicado. El cambio lo ven todos los usuarios.` });
  };

  const pierde = pend ? pend.cmp.filter(([, a, b]) => a < b) : [];

  return (
    <div className="bg-white border border-stone-200 rounded-lg p-4">
      <h3 className="text-sm font-semibold">Respaldo de datos</h3>
      <p className="text-xs text-stone-500 mt-1">
        Estos datos viven en Supabase y son los mismos para todos los usuarios, no en este dispositivo.
        Lo que exportas es justo lo que <b>no</b> esta en Zoho: catalogo de costos, fletes, pedimentos,
        cuentas, operaciones y el TC fijo. Guarda el archivo fuera de Supabase: un respaldo que vive
        dentro de lo que respalda no es respaldo.
      </p>

      {!pend && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={exportar} className="px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800">&#11015; Exportar respaldo</button>
          {admin ? (
            <label className="px-4 py-2 border border-stone-300 text-xs font-medium rounded cursor-pointer">&#11014; Importar respaldo
              <input type="file" accept="application/json" className="hidden"
                     onChange={(e) => { leer(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          ) : (
            <span className="px-4 py-2 border border-stone-200 text-xs text-stone-400 rounded"
                  title="Importar reemplaza los datos de todos los usuarios, por eso queda con quien administra accesos">
              &#11014; Importar &middot; solo admin
            </span>
          )}
        </div>
      )}

      {pend && (
        <div className="mt-3 border border-amber-300 bg-amber-50 rounded p-3">
          <p className="text-xs font-semibold text-amber-900">
            Vas a reemplazar los datos de <u>todos los usuarios</u> con el respaldo del {pend.fecha}.
          </p>
          <table className="mt-2 text-[11px] font-mono w-full max-w-md">
            <tbody>
              {pend.cmp.map(([t, enArchivo, vivo]) => (
                <tr key={t} className={enArchivo < vivo ? "text-red-700 font-bold" : "text-stone-600"}>
                  <td className="py-0.5">{t}</td>
                  <td className="text-right py-0.5">{vivo} ahora</td>
                  <td className="text-right py-0.5">&rarr; {enArchivo}</td>
                  <td className="text-right py-0.5">{enArchivo < vivo ? `pierdes ${vivo - enArchivo}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {pierde.length > 0 && (
            <p className="mt-2 text-[11px] text-red-700">
              Ese archivo trae menos registros que lo que hay vivo. Lo que no venga en el se borra, para todos, y no hay deshacer.
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button onClick={() => setPend(null)} className="px-3 py-1.5 border border-stone-300 bg-white text-xs font-medium rounded">Cancelar</button>
            <button onClick={aplicar} className="px-3 py-1.5 bg-red-600 text-white text-xs font-medium rounded hover:bg-red-700">Si, reemplazar para todos</button>
          </div>
        </div>
      )}

      <p className="mt-2 text-[11px] font-mono text-stone-400">{Object.keys(catalogo).length} articulos &middot; {pedimentos.length} pedimentos &middot; {operaciones.length} operaciones &middot; {cuentas.length} cuentas</p>
    </div>
  );
}

function GuiaSeries() {
  const [open, setOpen] = useState(false);
  const pasos = [
    { t: "1. Confirmar el plan de Zoho", d: "El rastreo por n\u00famero de serie requiere plan Professional o superior en Zoho Inventory. Verif\u00edcalo antes de empezar." },
    { t: "2. Activar el rastreo en modo f\u00edsico", d: "Configuraci\u00f3n (\u2699) \u2192 Preferencias \u2192 Art\u00edculos \u2192 Advanced Inventory Tracking \u2192 activar Serial Number Tracking. Elige el modo BASADO EN F\u00cdSICO (\u201cTrack in packages, purchase receives and return receipts\u201d), no el basado en factura. Ese modo permite capturar la serie al recibir y al empacar." },
    { t: "3. Probar con UN solo art\u00edculo", d: "Antes de tocar todo el cat\u00e1logo: elige un SKU serializable con poco stock (ej. un inversor), act\u00edvale Track Serial Number y captura las series de su existencia actual. Confirma si Zoho te deja capturarlas en el momento o si exige poner la existencia en cero primero. Anota c\u00f3mo se comporta antes de hacerlo masivo." },
    { t: "4. Definir qu\u00e9 se serializa", d: "Solo equipos de garant\u00eda: bater\u00edas, inversores y controles. La torniller\u00eda y el material menor NO se serializan; se quedan por cantidad. Un art\u00edculo puede ser serie o lote, no ambos." },
    { t: "5. Respaldar las series del stock actual", d: "Zoho pedir\u00e1 la serie de cada pieza que ya tienes en almac\u00e9n. Usa los archivos de series de Renon/TCL para cargarlas (misma funci\u00f3n de Cargar archivo de series de la Recepci\u00f3n). As\u00ed reconstruyes las series del inventario existente sin capturar una por una." },
    { t: "6. Operar de aqu\u00ed en adelante", d: "Recepci\u00f3n: cargas el archivo de series del embarque y entran con serie. Entrega: al armar el paquete en Zoho (modo f\u00edsico), seleccionas o escaneas las series que salen contra la orden de venta y marcas entregado. Ah\u00ed el costo landed se vuelve COGS del proyecto y la serie queda ligada a la obra." },
  ];
  return (
    <div className="bg-white border border-stone-200 rounded-lg">
      <button onClick={() => setOpen(!open)} className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-stone-50">
        <div>
          <h3 className="text-sm font-semibold">Gu\u00eda: activar n\u00fameros de serie en Zoho</h3>
          <p className="text-xs text-stone-500">Procedimiento paso a paso para almac\u00e9n y administraci\u00f3n.</p>
        </div>
        <span className="text-stone-400 text-xs">{open ? "\u25be" : "\u25b8"}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-stone-100 pt-3">
          {pasos.map((p, i) => (
            <div key={i}>
              <p className="text-xs font-semibold text-stone-800">{p.t}</p>
              <p className="text-xs text-stone-600 leading-relaxed">{p.d}</p>
            </div>
          ))}
          <div className="px-3 py-2 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
            Cambiar el modo de rastreo es delicado una vez que hay transacciones. Prueba con un art\u00edculo antes de aplicarlo a todo el cat\u00e1logo, y conf\u00edrmalo con tu contadora.
          </div>
        </div>
      )}
    </div>
  );
}

function Roadmap() {
  const modulos = [
    { n: "Inventario", est: "En construcción", d: "Recepción de importaciones a almacén, conteo físico, alertas de stock bajo y captura de números de serie de baterías e inversores." },
    { n: "Compras / Órdenes", est: "Próximo", d: "Generar OC en Zoho (importación y nacional), adjuntar invoice del proveedor, capturar series o anexar Excel de series al recibir." },
    { n: "Proyectos / Presupuesto", est: "Próximo", d: "Costo real por proyecto: equipo + material + mano de obra. Rastrea qué piezas (y de qué importación) se asignaron a cada obra para el control presupuestal." },
    { n: "Proveedores", est: "Idea", d: "Catálogo de proveedores nacionales y extranjeros con su procedencia, para autocompletar bills y órdenes y no teclear datos cada vez." },
    { n: "Tablero", est: "Idea", d: "Resumen para dirección: costo promedio por línea, variación de landed por embarque, KPIs de importación (China vs USA vs nacional)." },
  ];
  const color = { "En construcción": "bg-amber-100 text-amber-800", "Próximo": "bg-blue-100 text-blue-800", "Idea": "bg-stone-200 text-stone-600" };
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Módulos por venir</h2>
        <p className="text-xs text-stone-500">Ruta para que AdminAppISO cubra más procesos y automatice Zoho. Los vamos activando uno por uno.</p>
      </div>
      <div className="space-y-2">
        {modulos.map((m) => (
          <div key={m.n} className="bg-white border border-stone-200 rounded-lg p-4">
            <div className="flex items-center gap-2 mb-1">
              <h3 className="text-sm font-semibold">{m.n}</h3>
              <span className={`px-2 py-0.5 text-[10px] rounded font-medium ${color[m.est]}`}>{m.est}</span>
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">{m.d}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ===================== MÓDULO · TESORERÍA / OPERACIÓN DIARIA ===================== */
const enUSD = (monto, moneda, tc) => (moneda === "USD" ? monto : (tc ? monto / tc : 0));
/* ---------- Flujo de efectivo semanal ---------- */
//
// Las 52 semanas del año: saldo inicial, entradas, salidas, traspasos y saldo
// final, en pesos y en dólares por separado.
//
// POR QUÉ EL SALDO SE CAMINA HACIA ATRÁS
// De Zoho sabemos el saldo de HOY, no el de cada viernes del año. Así que la
// semana en curso se ancla en el saldo real de los bancos y de ahí se camina
// hacia atrás: saldoInicial = saldoFinal − entradas + salidas − traspasos, y el
// inicial de una semana es el final de la anterior. El único saldo medido es el
// de hoy; los demás son derivados y la pantalla lo dice. Fingir que el de marzo
// salió del banco sería inventar.
//
// POR QUÉ LOS TRASPASOS VAN EN SU PROPIO RENGLÓN
// Decisión de Fran (19-oct): el cambio de divisas no es flujo. Pero si se
// borran, saldo inicial + entradas − salidas deja de dar el saldo final y la
// tabla no cuadra contra el banco. Se marcan y se enseñan aparte.
//
// POR QUÉ LOS DÓLARES NO SE MEZCLAN
// Más de la mitad del efectivo está en dólares. Convertir todo a un solo tipo
// de cambio esconde la exposición cambiaria, que es justo lo que se quiere ver.
// El consolidado existe, pero como una vista más, no como la vista.
//
// LO QUE ESTA PANTALLA NO HACE TODAVÍA
// Pronosticar. Las semanas futuras salen vacías a propósito hasta que entren
// los dos motores (recurrente y proyectos). Una línea plana hacia el futuro se
// leería como "no va a pasar nada", que es peor que no dibujar nada.

// Validada con el script de la guía de visualización en claro y en oscuro.
// Emerald contra ámbar reprobaba la separación para daltonismo (ΔE 7.9, abajo
// del piso de 8), así que las entradas van en azul y no en el verde de la
// marca. El saldo es tinta, no un cuarto color: es la línea que se lee.
const FLUJO_COLOR = {
  claro:  { entradas: "#0369a1", salidas: "#d97706", traspasos: "#7c3aed", saldo: "#1c1917", grid: "#e7e5e4" },
  oscuro: { entradas: "#0284c7", salidas: "#d97706", traspasos: "#8b5cf6", saldo: "#f5f5f4", grid: "#44403c" },
};

const lunesDeISO = (iso) => {
  const d = new Date(String(iso).slice(0, 10) + "T00:00:00Z");
  if (isNaN(+d)) return null;
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const diaCorto = (iso) => {
  const d = new Date(iso + "T00:00:00Z");
  return `${d.getUTCDate()} ${["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"][d.getUTCMonth()]}`;
};

/* DE DÓNDE SALE ESTA PANTALLA  [9-nov-2026]

   Salía de los cachés de Zoho: las entradas de `iso3-pagos-zoho` —1,263 pagos
   de clientes— y las salidas de `iso3-gastos-zoho`, que guarda la bitácora de
   lo que la app registró allá y tenía TRES renglones. Encima leía
   `gastos.gastos` y el blob se llama `registros`, así que las salidas eran
   cero SIEMPRE y el aviso de «faltan egresos» nunca aparecía porque el blob sí
   existía. Un flujo con ingresos y sin egresos no está desactualizado: está
   mal, y se lee peor que no tener la pantalla.

   Ahora sale de los MOVIMIENTOS, que son lo que pasó por el banco: los dos
   lados, con su TIPO, ya cuadrados contra el libro de Jesús. Cubre las cuentas
   del libro y los meses cargados; un mes sin libro se dice, no se pinta en
   cero. Fran, 9-nov: «conforme subamos los libros de bancos anteriores se van
   poblando».

   OJO CON LOS TRASPASOS: al importar el libro, las dos patas de un traspaso
   entran como movimientos normales —una sale, otra entra— con TIPO TRASPASO o
   CAMBIO DE DIVISAS. Contarlas como entrada y salida inflaría noviembre en
   2.1 millones de ingresos que nunca existieron. Van a su propio renglón. */
function Flujo({ operaciones, cuentas, tcFix, proyData }) {
  const [moneda, setMoneda] = useState("MXN");       // MXN · USD · CONS
  const [dark, setDark] = useState(false);
  /* [11-nov-2026] El gasto operativo se mide desde la app, no desde la consola.
     Fran: «la corrida de la consola no la podemos omitir o meter de otra
     manera». Lo mismo que pasó el 10-nov con `libro-cotejo`: si para usar algo
     hay que abrir las herramientas del navegador, nadie lo usa, y acaba
     corriendo solo cuando yo estoy aquí.

     Esto NO reemplaza al libro de bancos ni lo escribe. Mide aparte, contra
     Zoho, para poder restar un operativo real mientras los meses viejos del
     libro siguen sin cargarse. */
  const [gastos, setGastos] = useState(null);
  const [midiendo, setMidiendo] = useState(false);
  const [errMedir, setErrMedir] = useState("");

  useEffect(() => { setDark(document.documentElement.classList.contains("dark")); }, []);

  useEffect(() => {
    (async () => {
      try {
        const r = await window.storage?.get("iso3-flujo-gastos");
        const crudo = typeof r === "string" ? r : r?.value;
        if (crudo) setGastos(typeof crudo === "string" ? JSON.parse(crudo) : crudo);
      } catch { /* sin medición previa: el bloque lo dice y ofrece correrla */ }
    })();
  }, []);

  const medirBanco = async () => {
    if (midiendo) return;
    setMidiendo(true); setErrMedir("");
    try {
      const r = await window.sincronizar("flujo-gastos", { meses: 12 });
      if (r?.ok === false) throw new Error(r.error || "No se pudo medir.");
      setGastos(r);
    } catch (e) {
      setErrMedir(String(e?.message || e));
    } finally { setMidiendo(false); }
  };

  const C = dark ? FLUJO_COLOR.oscuro : FLUJO_COLOR.claro;
  const anio = new Date().getFullYear();
  const tc = +tcFix || 18.43;

  // Las 52 semanas del año, por la fecha de su lunes.
  const semanas = useMemo(() => {
    const out = [];
    let d = new Date(Date.UTC(anio, 0, 1));
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    for (let i = 0; i < 53; i++) {
      const iso = d.toISOString().slice(0, 10);
      if (+iso.slice(0, 4) > anio) break;
      out.push(iso);
      d.setUTCDate(d.getUTCDate() + 7);
    }
    return out;
  }, [anio]);

  const semanaHoy = lunesDeISO(new Date().toISOString());

  /* ── LO QUE SE ESPERA COBRAR ────────────────────────────────────────────
     [11-nov-2026] Esta pantalla se armaba solo con el libro de bancos, que es
     historia: dinero que ya se movió. Por eso Fran capturó cobros y el flujo
     seguía sin verlos — no es que no sumaran, es que nadie los traía aquí.

     Vienen de la ficha de cada proyecto. Confirmados y estimados van en
     renglones SEPARADOS y no se suman en uno solo: mezclarlos daría un número
     más grande y menos cierto, y el día que no entre un estimado nadie sabría
     cuánto de la caída era real. Lo que no tiene fecha no cae en ningún mes y
     se dice aparte, con su monto. */
  const cobrosEsperados = useMemo(() => {
    const meses = [];
    const hoy = new Date();
    for (let i = 0; i < 8; i++) {
      const d = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + i, 1));
      meses.push(d.toISOString().slice(0, 7));
    }
    const conf = {}, est = {};
    let sinFecha = 0, nSinFecha = 0, nObras = 0, viejos = 0;
    const obras = new Set();

    for (const d of Object.values(proyData || {})) {
      for (const c of (d?.cobros || [])) {
        // Un cobro en USD vale 18 veces más de lo que dice. Sin el TC fix no
        // se convierte a ojo: se cuenta como sin fecha y se avisa.
        const usd = String(c.moneda || "MXN").toUpperCase() === "USD";
        const mxn = (+c.monto || 0) * (usd ? (+tcFix || 0) : 1);
        if (!(mxn > 0)) continue;
        const confirmado = c.estado === "confirmado";
        const m = String(c.fecha || "").slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(m)) { sinFecha += mxn; nSinFecha++; continue; }
        if (c.ov) obras.add(c.ov);
        // Un cobro con fecha ya pasada no se empuja al mes que viene: se dice
        // que está vencido, que es información distinta.
        if (m < meses[0]) { viejos += mxn; continue; }
        if (!meses.includes(m)) continue;
        const destino = confirmado ? conf : est;
        destino[m] = (destino[m] || 0) + mxn;
      }
    }
    nObras = obras.size;
    const hay = Object.keys(conf).length || Object.keys(est).length || sinFecha > 0 || viejos > 0;
    return { meses, conf, est, sinFecha, nSinFecha, nObras, viejos, hay };
  }, [proyData, tcFix]);

  // Saldo de hoy por moneda. Solo cuentas activas: una cuenta dada de baja con
  // saldo residual no es dinero con el que se pueda pagar nómina.
  /* El ancla del saldo son LAS MISMAS CUENTAS que describen los movimientos.

     Si se anclara en el efectivo de toda la empresa —cajas chicas, fondos sin
     depositar— pero se caminara hacia atrás con movimientos que solo cubren
     los cinco bancos del libro, cada peso que entró o salió de una caja
     chica ensuciaría todos los saldos anteriores sin que nada lo diga. Mejor
     un número más chico y exacto que uno completo y torcido. Se dice en
     pantalla cuántas cuentas lo forman. */
  const cuentasDelFlujo = useMemo(() => {
    const con = new Set((operaciones || []).map((o) => String(o.cuentaId)));
    const c1 = (cuentas || []).filter((c) => con.has(String(c.id)));
    return c1.length ? c1 : (cuentas || []).filter((c) => (c.tipo || "bank") !== "credit_card");
  }, [cuentas, operaciones]);

  const saldoHoy = useMemo(() => {
    const s = { MXN: 0, USD: 0 };
    for (const c of cuentasDelFlujo) {
      if ((c.tipo || "bank") === "credit_card") continue;      // un préstamo no es caja
      const m = String(c.moneda || "MXN").toUpperCase();
      if (s[m] != null) s[m] += +(c.saldoZoho ?? c.saldo) || 0;
    }
    return s;
  }, [cuentasDelFlujo]);

  // Entradas y salidas por semana y moneda.
  // Mover dinero entre cuentas propias no es flujo. Al importar el libro, las
  // patas de un traspaso llegan como ingreso y egreso sueltos, así que el TIPO
  // es lo único que las delata.
  const esTraspaso = (o) =>
    o.tipo === "traspaso" || o.tipo === "cambio" ||
    /TRASPASO|CAMBIO DE DIVISA/.test(String(o.categoria || "").toUpperCase());

  const porCuenta = useMemo(() => new Map((cuentas || []).map((c) => [String(c.id), c])), [cuentas]);

  const movs = useMemo(() => {
    const m = {};
    const slot = (sem) => (m[sem] = m[sem] || { entMXN: 0, entUSD: 0, salMXN: 0, salUSD: 0, traMXN: 0, traUSD: 0, n: 0 });
    for (const o of operaciones || []) {
      if (o.estatus === "planeado") continue;                  // todavía no pasó por el banco
      const sem = lunesDeISO(o.fecha); if (!sem) continue;
      const c = porCuenta.get(String(o.cuentaId));
      const usd = String(o.moneda || c?.moneda || "MXN").toUpperCase() === "USD";
      const v = Math.abs(+o.monto || 0);
      const s = slot(sem); s.n++;
      if (esTraspaso(o)) {
        // Con signo: las dos patas de un traspaso son movimientos distintos y
        // dentro de una misma moneda se cancelan. Un cambio de divisas no: le
        // mete pesos de verdad a la caja en pesos. El saldo se camina con este
        // número, así que en valor absoluto la tabla no cuadraría contra el banco.
        const d = o.tipo === "egreso" ? -v : v;
        if (usd) s.traUSD += d; else s.traMXN += d;
      }
      else if (o.tipo === "egreso") { if (usd) s.salUSD += v; else s.salMXN += v; }
      else { if (usd) s.entUSD += v; else s.entMXN += v; }
    }
    return m;
  }, [operaciones, porCuenta]);

  // Los meses del año, que es como se lee el negocio. Un mes sin un solo
  // movimiento es un mes cuyo libro no se ha subido: va en «—», no en cero.
  const meses = useMemo(() => {
    const cur = moneda === "USD" ? "USD" : "MXN";
    const base = [];
    for (let i = 0; i < 12; i++) base.push({ ym: `${anio}-${String(i + 1).padStart(2, "0")}`, ent: 0, sal: 0, tra: 0, n: 0, ini: null, fin: null });
    for (const o of operaciones || []) {
      if (o.estatus === "planeado") continue;
      const k = mesDe(o.fecha); if (!k || !k.startsWith(String(anio))) continue;
      const f = base[+k.slice(5, 7) - 1]; if (!f) continue;
      const c = porCuenta.get(String(o.cuentaId));
      const usd = String(o.moneda || c?.moneda || "MXN").toUpperCase() === "USD";
      let v = Math.abs(+o.monto || 0);
      if (moneda === "CONS") v = usd ? v * tc : v;
      else if ((cur === "USD") !== usd) continue;              // la otra moneda no entra
      f.n++;
      if (esTraspaso(o)) f.tra += (o.tipo === "egreso" ? -v : v);
      else if (o.tipo === "egreso") f.sal += v; else f.ent += v;
    }
    const ancla = moneda === "CONS" ? saldoHoy.MXN + saldoHoy.USD * tc : saldoHoy[cur];
    const iHoy = new Date().getMonth();
    const primero = base.findIndex((f) => f.n > 0);
    if (primero >= 0 && iHoy >= primero) {
      base[iHoy].fin = ancla;
      base[iHoy].ini = ancla - base[iHoy].ent + base[iHoy].sal - base[iHoy].tra;
      for (let i = iHoy - 1; i >= primero; i--) {
        base[i].fin = base[i + 1].ini;
        base[i].ini = base[i].fin - base[i].ent + base[i].sal - base[i].tra;
      }
    }
    return base;
  }, [operaciones, porCuenta, moneda, tc, saldoHoy, anio]);

  // La caminata hacia atrás desde el saldo real de hoy.
  const filas = useMemo(() => {
    const cur = moneda === "USD" ? "USD" : "MXN";
    const vacio = { ent: 0, sal: 0, tra: 0 };
    const de = (sem) => {
      const s = movs[sem] || vacio;
      if (moneda === "CONS") return { ent: (s.entMXN || 0) + (s.entUSD || 0) * tc, sal: (s.salMXN || 0) + (s.salUSD || 0) * tc, tra: (s.traMXN || 0) + (s.traUSD || 0) * tc };
      return cur === "USD" ? { ent: s.entUSD || 0, sal: s.salUSD || 0, tra: s.traUSD || 0 }
                           : { ent: s.entMXN || 0, sal: s.salMXN || 0, tra: s.traMXN || 0 };
    };
    const ancla = moneda === "CONS" ? saldoHoy.MXN + saldoHoy.USD * tc : saldoHoy[cur];

    const out = semanas.map((sem) => ({ sem, ...de(sem), n: movs[sem]?.n || 0, ini: null, fin: null, futura: sem > semanaHoy }));
    const iHoy = out.findIndex((f) => f.sem === semanaHoy);
    if (iHoy < 0) return out;

    // La semana en curso cierra en el saldo medido.
    out[iHoy].fin = ancla;
    out[iHoy].ini = ancla - out[iHoy].ent + out[iHoy].sal - out[iHoy].tra;
    for (let i = iHoy - 1; i >= 0; i--) {
      out[i].fin = out[i + 1].ini;
      out[i].ini = out[i].fin - out[i].ent + out[i].sal - out[i].tra;
    }
    return out;
  }, [semanas, movs, saldoHoy, moneda, tc, semanaHoy]);

  // El valle: la semana más baja. Un año que cierra en positivo puede tocar
  // fondo en marzo, y ésa es la semana que quiebra.
  const valle = useMemo(() => {
    const conDato = filas.filter((f) => f.fin != null && !f.futura);
    if (!conDato.length) return null;
    return conDato.reduce((a, b) => (b.fin < a.fin ? b : a));
  }, [filas]);

  const simbolo = moneda === "USD" ? "USD" : "MXN";
  // Los meses sin libro cargado no se dibujan: una línea plana desde enero se
  // lee como «no pasó nada», que es justo lo contrario de «no lo sabemos».
  const iPrimera = filas.findIndex((f) => f.n > 0);
  const mesesSinLibro = meses.filter((m) => m.n === 0 && +m.ym.slice(5, 7) <= new Date().getMonth() + 1);

  /* -------- gráfica -------- */
  const W = 1040, H = 230, P = { t: 14, r: 10, b: 20, l: 64 };
  const conDato = filas.filter((f, i) => !f.futura && (iPrimera < 0 || i >= iPrimera));
  const maxBarra = Math.max(1, ...conDato.map((f) => Math.max(f.ent, f.sal, Math.abs(f.tra))));
  const finitos = conDato.map((f) => f.fin).filter((v) => v != null);
  const sMin = Math.min(0, ...finitos), sMax = Math.max(0, ...finitos);
  const anchoCol = (W - P.l - P.r) / Math.max(1, conDato.length);
  const anchoBarra = Math.max(2, Math.min(9, anchoCol * 0.34));
  const yBase = H - P.b - 54;                                   // eje cero de las barras
  const hBarra = (v) => (v / maxBarra) * (yBase - P.t);
  const yLinea = (v) => {
    const rango = sMax - sMin || 1;
    return H - P.b - ((v - sMin) / rango) * 46;
  };
  const x = (i) => P.l + anchoCol * (i + 0.5);
  const lineaSaldo = conDato.filter((f) => f.fin != null).map((f, i, arr) => `${i ? "L" : "M"}${x(conDato.indexOf(f))},${yLinea(f.fin)}`).join(" ");

  return (
    <section className="space-y-4">
      {/* El valle primero: es el número con el que se decide. */}
      <div className="rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-stone-500 font-semibold">Semana más baja del año</p>
            {/* De dónde sale. Tesorería tiene su propio flujo, armado con
                movimientos capturados a mano; éste no se captura, se lee.
                Dos pantallas que dicen "flujo" y no coinciden erosionan la
                confianza en las dos, así que cada una dice su fuente. */}
            <p className="text-[10px] text-stone-400">Armado con los movimientos del libro de bancos · saldo de hoy leído de Zoho</p>
            {valle ? (
              <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: valle.fin < 0 ? C.salidas : undefined }}>
                ${mx0(valle.fin)} <span className="text-sm font-normal text-stone-500">{simbolo} · semana del {diaCorto(valle.sem)}</span>
              </p>
            ) : <p className="mt-1 text-sm text-stone-500">Sin datos suficientes todavía.</p>}
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-widest text-stone-500 font-semibold">Saldo hoy</p>
              <p className="text-sm font-mono">${mx0(saldoHoy.MXN)} MXN</p>
              <p className="text-sm font-mono">{mx0(saldoHoy.USD)} USD</p>
              <p className="text-[10px] text-stone-400" title={cuentasDelFlujo.map((c) => c.nombre).join(" · ")}>
                {cuentasDelFlujo.length} cuenta(s) del libro
              </p>
            </div>
            <div className="flex rounded border border-stone-300 dark:border-stone-600 overflow-hidden text-xs">
              {[["MXN", "Pesos"], ["USD", "Dólares"], ["CONS", `Consolidado @${tc}`]].map(([k, t]) => (
                <button key={k} onClick={() => setMoneda(k)}
                  className={`px-2.5 py-1 ${moneda === k ? "bg-stone-800 text-white dark:bg-stone-200 dark:text-stone-900" : "text-stone-600 dark:text-stone-300"}`}>{t}</button>
              ))}
            </div>

          </div>
        </div>
      </div>

      {/* Un cero que no se explica se lee como un cero real. */}
      {mesesSinLibro.length > 0 && (
        <div className="px-3 py-2 rounded text-xs border bg-amber-50 border-amber-300 text-amber-900">
          <b>Faltan {mesesSinLibro.length} mes(es) por cargar:</b> {mesesSinLibro.map((m) => nombreMes(m.ym).split(" ")[0]).join(", ")}.
          Van en «—», no en cero: todavía no sabemos qué pasó ahí. Súbelos con <b>⤒ Subir Libro de Bancos Antiguo</b> en
          Tesorería → Movimientos y esta pantalla se puebla sola.
        </div>
      )}

      {cobrosEsperados.hay && (
        <div className="rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 overflow-x-auto">
          <div className="px-3 pt-2.5 pb-1 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[10px] uppercase tracking-widest font-semibold text-stone-600 dark:text-stone-300">Cobros esperados de las obras</p>
            <p className="text-[10px] text-stone-400">
              De la ficha de cada proyecto · {cobrosEsperados.nObras} obra(s){+tcFix > 0 ? ` · USD al TC ${tcFix}` : " · sin TC fix: los cobros en dólares no se convierten"}
            </p>
          </div>
          <table className="text-[11px] font-mono border-collapse w-full">
            <thead>
              <tr className="border-y border-stone-200 dark:border-stone-700">
                <th className="sticky left-0 z-10 bg-stone-100 dark:bg-stone-800 px-3 py-2 text-left font-sans font-semibold">Cobros</th>
                {cobrosEsperados.meses.map((m) => (
                  <th key={m} className="px-3 py-2 text-right font-sans font-semibold whitespace-nowrap">{nombreMes(m)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-stone-100 dark:border-stone-800">
                <td className="sticky left-0 z-10 bg-white dark:bg-stone-900 px-3 py-1.5 font-sans whitespace-nowrap">
                  <span className="inline-block w-2 h-2 rounded-sm bg-emerald-600 mr-1.5" />Confirmados
                </td>
                {cobrosEsperados.meses.map((m) => (
                  <td key={m} className="px-3 py-1.5 text-right tabular-nums">{cobrosEsperados.conf[m] ? mx0(cobrosEsperados.conf[m]) : <span className="text-stone-300">—</span>}</td>
                ))}
              </tr>
              <tr className="border-b border-stone-100 dark:border-stone-800">
                <td className="sticky left-0 z-10 bg-white dark:bg-stone-900 px-3 py-1.5 font-sans whitespace-nowrap">
                  <span className="inline-block w-2 h-2 rounded-sm bg-stone-400 mr-1.5" />Estimados <span className="text-[9px] text-stone-400">· sin confirmar</span>
                </td>
                {cobrosEsperados.meses.map((m) => (
                  <td key={m} className="px-3 py-1.5 text-right tabular-nums text-stone-500 italic">{cobrosEsperados.est[m] ? mx0(cobrosEsperados.est[m]) : <span className="text-stone-300 not-italic">—</span>}</td>
                ))}
              </tr>
            </tbody>
          </table>

          <div className="px-3 py-2 space-y-1.5">
            {cobrosEsperados.sinFecha > 0 && (
              <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-300 rounded px-2.5 py-1.5">
                <b>⚠ FALTA INFORMACIÓN: ${mx0(cobrosEsperados.sinFecha)}</b> en {cobrosEsperados.nSinFecha} cobro(s) sin fecha.
                No caen en ningún mes y no suman. Son obras sin fecha de entrega en IS-PMT o sin equipo en camino
                del que colgar el embarque: ponles fecha en su proyecto y aparecen aquí solas.
              </p>
            )}
            {cobrosEsperados.viejos > 0 && (
              <p className="text-[11px] text-red-800 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                <b>${mx0(cobrosEsperados.viejos)} con fecha ya pasada.</b> No se empujan al mes que viene: o ya entraron
                y falta registrarlos, o hay que volver a fecharlos.
              </p>
            )}
            <p className="text-[10px] text-stone-400">
              Los estimados los propuso la app y van en su propio renglón: nunca se suman con los confirmados, porque
              un total más grande y menos cierto no sirve para decidir. Se confirman en la ficha de cada proyecto.
            </p>
          </div>
        </div>
      )}

      {/* LO QUE SE VA CADA MES, MEDIDO CONTRA EL BANCO.
          Separado del libro a propósito: el libro es lo que capturó el equipo
          y este bloque es lo que dice Zoho. Cuando no coinciden, la diferencia
          es el dato, no el error. */}
      <div className="rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-widest font-semibold text-stone-600 dark:text-stone-300">Gasto mensual medido del banco</p>
            <p className="text-[10px] text-stone-400">
              {gastos?.mesesCompletos?.length
                ? `Promedio de ${gastos.mesesCompletos.length} mes(es) completo(s) · ${mx0(gastos.movimientos || 0)} movimientos · corte ${gastos.fecha}`
                : "Todavía no se ha medido. Son doce meses de todas las cuentas; tarda un poco."}
            </p>
          </div>
          <button onClick={medirBanco} disabled={midiendo}
            title="Lee doce meses de movimientos bancarios de Zoho y los separa en operativo, nómina, impuestos, aduana, préstamos y pagos a proveedor"
            className={`px-3 py-1.5 text-xs font-medium rounded border ${midiendo
              ? "border-stone-200 text-stone-400 cursor-wait"
              : "bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800"}`}>
            {midiendo ? "Midiendo…" : gastos ? "Volver a medir" : "Medir del banco"}
          </button>
        </div>

        {errMedir && <p className="mt-2 text-[11px] text-red-700 bg-red-50 border border-red-200 rounded p-2">{errMedir}</p>}

        {gastos?.promedioMensual && (
          <>
            <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
              {[
                ["operativo", "Operativo", "El gasto de todos los días"],
                ["nomina", "Nómina", "Sueldos, finiquitos, IMSS"],
                ["impuestos", "Impuestos", "SAT, ISR, IVA"],
                ["aduana", "Aduana", "IGI, IVA de importación, DTA, honorarios"],
                ["prestamo", "Préstamos", "Amortizaciones e intereses"],
              ].map(([k, t, ayuda]) => (
                <div key={k} className="rounded border border-stone-200 dark:border-stone-700 p-2" title={ayuda}>
                  <p className="text-[10px] uppercase tracking-wider text-stone-500">{t}</p>
                  <p className="text-sm font-mono tabular-nums">${mx0(gastos.promedioMensual[k] || 0)}</p>
                  <p className="text-[9px] text-stone-400">al mes</p>
                </div>
              ))}
            </div>

            {/* Lo que NO se suma, dicho aquí para que nadie lo sume después. */}
            <p className="mt-2 text-[10px] text-stone-500">
              Fuera del total: <b>pagos a proveedor</b> ${mx0(gastos.promedioMensual.proveedores || 0)} al mes — ese dinero ya
              está contado en las órdenes de compra del MRP, y sumarlo aquí contaría dos veces el mismo material.
              Los traspasos entre cuentas propias tampoco cuentan: el dinero no sale de casa.
            </p>

            {gastos.promedioMensual.sinClasificar > 0 && (
              <p className="mt-1.5 text-[11px] text-amber-900 bg-amber-50 border border-amber-300 rounded p-2">
                <b>${mx0(gastos.promedioMensual.sinClasificar)} al mes sin clasificar.</b> No se reparten a ojo ni se meten
                al operativo: un operativo inflado hace creer que falta dinero que no falta. Abajo están los movimientos
                para decidir a dónde van.
              </p>
            )}

            {gastos.dudosos?.length > 0 && (
              <details className="mt-2">
                <summary className="text-[11px] text-stone-500 cursor-pointer">Ver {gastos.dudosos.length} movimiento(s) sin clasificar</summary>
                <table className="mt-1.5 text-[10px] font-mono w-full">
                  <tbody>
                    {gastos.dudosos.map((d, i) => (
                      <tr key={i} className="border-b border-stone-100 dark:border-stone-800">
                        <td className="py-0.5 pr-2 text-stone-500">{d.fecha}</td>
                        <td className="py-0.5 pr-2 text-right tabular-nums">${mx0(d.mxn)}</td>
                        <td className="py-0.5 pr-2 text-stone-400">{d.tipo}</td>
                        <td className="py-0.5 text-stone-600 dark:text-stone-300">{d.texto}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </>
        )}
      </div>

      {/* EL AÑO POR MESES. Es como se lee el negocio y como se declara; las
          semanas de abajo son el detalle de cuándo pegó. */}
      <div className="rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 overflow-x-auto">
        <div className="px-3 pt-2.5 pb-1">
          <p className="text-[10px] uppercase tracking-widest font-semibold text-stone-600 dark:text-stone-300">El año por meses · {anio}</p>
        </div>
        <table className="text-[11px] font-mono border-collapse w-full">
          <thead>
            <tr className="bg-stone-100 dark:bg-stone-800">
              <th className="sticky left-0 z-10 bg-stone-100 dark:bg-stone-800 px-3 py-2 text-left font-sans font-semibold">Mes</th>
              {meses.map((m) => (
                <th key={m.ym} className={`px-2 py-2 text-right whitespace-nowrap capitalize ${+m.ym.slice(5, 7) === new Date().getMonth() + 1 ? "bg-stone-200 dark:bg-stone-700" : ""}`}>
                  {nombreMes(m.ym).slice(0, 3)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[
              ["Saldo inicial", (m) => m.ini, null],
              ["Entradas", (m) => (m.n ? m.ent : null), C.entradas],
              ["Salidas", (m) => (m.n ? m.sal : null), C.salidas],
              ["Traspasos", (m) => (m.n ? m.tra : null), C.traspasos],
              ["Neto del mes", (m) => (m.n ? m.ent - m.sal : null), null],
              ["Saldo final", (m) => m.fin, null],
            ].map(([t, get, color], ri) => (
              <tr key={t} className={`border-t border-stone-200 dark:border-stone-700 ${ri === 5 ? "font-semibold bg-stone-50 dark:bg-stone-800/50" : ""}`}>
                <td className="sticky left-0 z-10 bg-white dark:bg-stone-900 px-3 py-1.5 font-sans whitespace-nowrap">
                  {color && <span className="inline-block h-2 w-2 rounded-sm mr-1.5 align-middle" style={{ background: color }} />}{t}
                </td>
                {meses.map((m) => {
                  const v = get(m);
                  return (
                    <td key={m.ym} title={m.n ? `${m.n} movimiento(s)` : "Sin libro cargado"}
                        className={`px-2 py-1.5 text-right tabular-nums ${v != null && v < 0 ? "text-red-600" : ""} ${m.n ? "" : "text-stone-300 dark:text-stone-600"}`}>
                      {v == null ? "—" : mx0(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Barras: entradas arriba, salidas abajo. La línea es el saldo final, que
          es lo que se decide; las barras explican por qué se mueve. */}
      <div className="rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3 overflow-x-auto">
        <div className="flex items-center gap-4 mb-2 text-[11px] text-stone-600 dark:text-stone-300">
          {[["entradas", "Entradas"], ["salidas", "Salidas"], ["traspasos", "Traspasos"]].map(([k, t]) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: C[k] }} />{t}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4" style={{ background: C.saldo }} />Saldo final
          </span>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ minWidth: 640 }} role="img"
             aria-label="Entradas, salidas y saldo final por semana">
          <line x1={P.l} y1={yBase} x2={W - P.r} y2={yBase} stroke={C.grid} strokeWidth="1" />
          {conDato.map((f, i) => (
            <g key={f.sem}>
              {f.ent > 0 && <rect x={x(i) - anchoBarra - 1} y={yBase - hBarra(f.ent)} width={anchoBarra} height={hBarra(f.ent)} rx="2" fill={C.entradas} />}
              {f.sal > 0 && <rect x={x(i) + 1} y={yBase} width={anchoBarra} height={hBarra(f.sal)} rx="2" fill={C.salidas} />}
              {f.tra !== 0 && <rect x={x(i) + 1} y={yBase + hBarra(f.sal)} width={anchoBarra} height={Math.max(1, hBarra(Math.abs(f.tra)))} rx="2" fill={C.traspasos} opacity="0.75" />}
              <title>{`Semana del ${diaCorto(f.sem)}\nEntradas $${mx0(f.ent)}\nSalidas $${mx0(f.sal)}\nTraspasos $${mx0(f.tra)}\nSaldo final $${mx0(f.fin)}`}</title>
            </g>
          ))}
          {lineaSaldo && <path d={lineaSaldo} fill="none" stroke={C.saldo} strokeWidth="2" strokeLinejoin="round" />}
          {valle && <circle cx={x(conDato.indexOf(valle))} cy={yLinea(valle.fin)} r="4" fill={C.saldo} stroke={dark ? "#1c1917" : "#fff"} strokeWidth="2" />}
        </svg>
      </div>

      {/* La tabla: semanas en columnas, como el formato que se pidió. */}
      <div className="rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 overflow-x-auto">
        <table className="text-[11px] font-mono border-collapse">
          <thead>
            <tr className="bg-stone-100 dark:bg-stone-800">
              <th className="sticky left-0 z-10 bg-stone-100 dark:bg-stone-800 px-3 py-2 text-left font-sans font-semibold">Semana</th>
              {conDato.map((f) => (
                <th key={f.sem} className={`px-2 py-2 text-right whitespace-nowrap ${f.sem === semanaHoy ? "bg-stone-200 dark:bg-stone-700" : ""}`}>{diaCorto(f.sem)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[
              ["Saldo inicial", (f) => f.ini, null],
              ["Entradas", (f) => f.ent, C.entradas],
              ["Salidas", (f) => f.sal, C.salidas],
              ["Traspasos", (f) => f.tra, C.traspasos],
              ["Saldo final", (f) => f.fin, null],
            ].map(([t, get, color], ri) => (
              <tr key={t} className={`border-t border-stone-200 dark:border-stone-700 ${ri === 4 ? "font-semibold bg-stone-50 dark:bg-stone-800/50" : ""}`}>
                <td className="sticky left-0 z-10 bg-white dark:bg-stone-900 px-3 py-1.5 font-sans whitespace-nowrap">
                  {color && <span className="inline-block h-2 w-2 rounded-sm mr-1.5 align-middle" style={{ background: color }} />}{t}
                </td>
                {conDato.map((f) => {
                  const v = get(f);
                  return <td key={f.sem} className={`px-2 py-1.5 text-right tabular-nums ${v != null && v < 0 ? "text-red-600" : ""} ${f.sem === semanaHoy ? "bg-stone-100 dark:bg-stone-800" : ""}`}>{v == null ? "—" : mx0(v)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-stone-500 leading-relaxed">
        El único saldo medido es el de hoy, que sale de los bancos de Zoho. Los de las semanas anteriores se
        derivan caminando hacia atrás desde ése, así que arrastran cualquier movimiento que no esté capturado en
        Zoho. Los traspasos —cambio de divisa y ajustes contables— se muestran aparte y no cuentan como salida,
        por acuerdo del 19-oct. Las semanas futuras van vacías hasta que entre el pronóstico, y los meses sin
        libro cargado van en «—»: la semana en que se suban aparecen solas. El mes en curso cierra en el saldo de
        hoy, no a fin de mes.
      </p>
    </section>
  );
}

const CATALOGOS_KEY = "iso3-zoho-catalogos";

/* ---------------------------------------------------------------------------
   LOS PROVEEDORES DE ZOHO, BIEN TRAIDOS  [7-nov-2026]

   Dos cosas estaban mal en como se pedian:

   1. `contact_type: "vendor"` NO FILTRA. Zoho lo acepta y devuelve clientes
      igual —de 200 contactos, 107 eran clientes— y encima le pone
      `vendor_name` a todos, asi que parecian proveedores. La lista del campo
      PROVEEDOR venia medio llena de clientes, y el id de un cliente puesto
      como `vendor_id` de un gasto Zoho lo rechaza. Se filtra aqui por
      `contact_type`, que si viene bien en cada contacto.

   2. Se pedia UNA pagina de 200 y `has_more_page` venia en true: los
      proveedores de mas abajo del alfabeto no aparecian en la lista. Ahora se
      recorren las paginas hasta que Zoho diga que ya no hay mas, con tope de
      ocho (1,600 contactos) para que un catalogo enorme no deje la pantalla
      colgada. Esto se baja UNA vez al dia.
--------------------------------------------------------------------------- */
async function traerProveedores() {
  const out = [];
  try {
    for (let page = 1; page <= 8; page++) {
      const r = await window.zohoBooks({ action: "list_contacts", params: { filter_by: "Status.Active", per_page: "200", page: String(page) } });
      for (const x of (r?.contacts || [])) {
        if (x.contact_type !== "vendor") continue;
        const nombre = x.vendor_name || x.contact_name;
        if (nombre) out.push({ id: String(x.contact_id), nombre });
      }
      if (!r?.page_context?.has_more_page) break;
    }
  } catch { /* lo que se alcanzo a traer sirve; el campo acepta texto libre */ }
  return out;
}

// Para comparar lo que alguien escribio contra el nombre de Zoho sin que un
// acento, un punto o una mayuscula lo tiren.
const claveProv = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/* ---------------------------------------------------------------------------
   LIBRO DE BANCOS — UN DOCUMENTO POR MES  [7-nov-2026]

   Fran: «armemos la pantalla dentro de Tesorería de libro de bancos» · «este es
   un doc por mes, cuando termina el mes se guarda y el primero se hace uno
   nuevo».

   Es la hoja de Jesús, calculada desde los movimientos en vez de capturada.
   Las fórmulas se sacaron de su archivo celda por celda, no de suposiciones
   (ver claude/libro-de-bancos-formulas-de-jesus-7nov2026.md). Todo el Estimado
   sale del Concentrado con la misma agrupación TIPO × BANCO × MONEDA; lo único
   que se teclea es el TC del mes y las dos tablas de abajo, igual que hoy.

   POR QUÉ EL MES SE CIERRA Y SE CONGELA: con el mes abierto los bloques se
   recalculan solos cada vez que entra un movimiento, que es lo que uno quiere
   mientras el mes corre. Pero una vez que el impuesto se declaró, un movimiento
   corregido en diciembre no puede cambiar el número de noviembre. Al cerrar se
   guarda una FOTO de los bloques y de ahí en adelante la pantalla enseña la
   foto, no el cálculo. Reabrir vuelve a calcular, y dice quién y cuándo.
--------------------------------------------------------------------------- */
const LIBRO_PREF = "iso3-libro-";
const IVA_TASA = 1.16;

// Los seis renglones fijos de cada bloque, en el orden de la hoja.
const SEIS = [["BANREGIO", "MXN"], ["BANREGIO", "USD"], ["BBVA", "MXN"], ["BBVA", "USD"], ["MIFEL", "MXN"], ["MIFEL", "USD"]];

/* Los conceptos de importación, cada uno con SU regla. Esto es criterio
   contable de Jesús leído de sus fórmulas, no una convención general:

     todoIva  — el importe completo es IVA (el IVA de importación lo es)
     desglosa — 16% incluido, se parte en subtotal e IVA
     sinIva   — no lleva IVA (DTA, IGI e incrementables son derechos, no IVA)

     prevalida — como `desglosa`, pero el SUBTOTAL va en la columna TOTAL MXN y
       la de subtotal se deja en «-». Se ve mal y es a propósito: así está en la
       hoja de Jesús y Fran pidió que cuadre tal cual («SI NECESITAMOS QUE CUADRE
       TAL CUAL LO TIENE EL», 9-nov-2026). Las dos hojas tienen que poder
       compararse celda contra celda; si la app «corrige» el acomodo, el gran
       total de TOTAL MXN difiere y parece que la app está mal.
       El IVA no cambia en ningún caso, así que el impuesto sale igual.

   Dato de Jesús que lo confirma: la prevalidación cuesta **383 MXN por evento**,
   IVA incluido. Noviembre trae 3 eventos → 1,149 de total, 990.52 de subtotal y
   158.48 de IVA, que son exactamente los números de su hoja. */
const IMPO = [
  { label: "IVA", tipo: "IVA IMPORTACION", regla: "todoIva" },
  { label: "PREVALIDACION", tipo: "PREVALIDACION", regla: "prevalida" },
  { label: "DTA", tipo: "DTA", regla: "sinIva" },
  { label: "IGI", tipo: "IGI", regla: "sinIva" },
  { label: "INCREMENTABLES", tipo: "INCREMENTABLES IMPO", regla: "sinIva" },
  { label: "HONORARIOS", tipo: "HONORARIOS IMPO", regla: "desglosa" },
];
const BANCOS_IMPO = ["BANREGIO", "MIFEL"];

const mesDe = (f) => String(f || "").slice(0, 7);
const nombreMes = (ym) => {
  const [a, m] = String(ym || "").split("-");
  const M = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  return M[(+m || 1) - 1] ? `${M[(+m || 1) - 1]} ${a}` : ym;
};
const mesSiguiente = (ym, n) => {
  const [a, m] = ym.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const sumif = (rs, tipo, banco, moneda) =>
  rs.reduce((a, r) => (r.tipo === tipo && r.banco === banco && r.moneda === moneda ? a + r.monto : a), 0);

/* ---- los siete bloques ---- */
// Con IVA al 16% incluido: ingresos, egresos, depósitos en garantía, no deducibles.
const bloqueIva = (rs, tipo, tcUsd) => SEIS.map(([banca, moneda]) => {
  const tc = moneda === "USD" ? tcUsd : 1;
  const mon = sumif(rs, tipo, banca, moneda);
  const mxn = tc * mon, sub = mxn / IVA_TASA;
  return { banca, moneda, tc, mon, mxn, sub, iva: mxn - sub };
});

// Traspasos: TC 1 siempre —también en los renglones USD, así está en la hoja— y
// sin IVA. Mover dinero entre cuentas propias no genera impuesto.
const bloqueTraspaso = (rs) => SEIS.map(([banca, moneda]) => {
  const mon = sumif(rs, "TRASPASO", banca, moneda);
  return { banca, moneda, tc: 1, mon, mxn: mon, sub: null, iva: null };
});

const bloqueImpo = (rs) => {
  const out = [];
  for (const banca of BANCOS_IMPO) {
    for (const c of IMPO) {
      const mon = sumif(rs, c.tipo, banca, "MXN");
      if (c.regla === "prevalida") {
        const mxn = mon / IVA_TASA;                 // el subtotal, en la columna del total
        out.push({ banca, moneda: "MXN", concepto: c.label, mon, mxn, sub: null, iva: mon - mxn });
        continue;
      }
      const sub = c.regla === "desglosa" ? mon / IVA_TASA : null;
      const iva = c.regla === "todoIva" ? mon : c.regla === "desglosa" ? mon - sub : null;
      out.push({ banca, moneda: "MXN", concepto: c.label, mon, mxn: mon, sub, iva });
    }
  }
  return out;
};

const bloqueExtranjero = (rs, tcUsd) => SEIS.map(([banca, moneda]) => {
  const tc = moneda === "USD" ? tcUsd : 1;
  const mon = sumif(rs, "SERV EXTRANJERO", banca, moneda);
  const mxn = tc * mon, sub = mxn / IVA_TASA;
  return { banca, moneda, tc, mon, mxn, sub, iva: mxn - sub };
});

const totalDe = (filas) => filas.reduce((t, f) => ({
  mon: t.mon + (f.mon || 0), mxn: t.mxn + (f.mxn || 0),
  sub: t.sub + (f.sub || 0), iva: t.iva + (f.iva || 0),
}), { mon: 0, mxn: 0, sub: 0, iva: 0 });

/* ISR sobre asimilados a salarios en pagos al extranjero: UN TERCIO, no 33%.
   La celda de Jesús se ve como «0.33» porque está formateada a dos decimales,
   pero guarda 0.33333333. Con 0.33 el impuesto de noviembre daba 112,266 en
   vez de 113,431.33 — mil ciento sesenta y cinco pesos de diferencia por leer
   un número redondeado. Se deja editable por pago, como en su hoja, donde cada
   columna tiene su propia celda de porcentaje. */
const RETENCION = 0.33333333;

/* El Estimado completo. `rs` son los renglones del Concentrado del mes —los
   mismos que produce `renglonesLibro`— y `libro` trae el TC y las dos tablas
   capturadas. */
function calcularEstimado(rs, libro) {
  const tc = +libro.tc || 0;
  const b = {
    ingresos: bloqueIva(rs, "INGRESO", tc),
    egresos: bloqueIva(rs, "EGRESO", tc),
    garantia: bloqueIva(rs, "DEP. GARANTIA", tc),
    traspasos: bloqueTraspaso(rs),
    noDeducibles: bloqueIva(rs, "NO DEDUCIBLES", tc),
    importacion: bloqueImpo(rs),
    extranjero: bloqueExtranjero(rs, tc),
  };
  const t = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, totalDe(v)]));

  const ivaTrasladado = t.ingresos.iva;
  const ivaAcreditable = t.egresos.iva + t.importacion.iva;
  const diferencia = ivaTrasladado + ivaAcreditable;      // el acreditable viene negativo

  const isrSalarios = (libro.nomina || []).reduce((a, n) => a + (+n.isr || 0), 0);
  const retenciones = (libro.retenciones || []).map((r) => {
    const asimilado = (+r.dlls || 0) * (+r.tc || 0);
    const pct = r.pct == null || r.pct === "" ? RETENCION : +r.pct;
    const impPagar = asimilado * pct;
    return { ...r, pct, asimilado, impPagar, totalMxn: asimilado + impPagar, totalUsd: (asimilado + impPagar) / (+r.tc || 1) };
  });
  const isrExtranjero = retenciones.reduce((a, r) => a + r.impPagar, 0);

  return {
    bloques: b, totales: t, retenciones,
    impuestos: {
      ivaTrasladado, ivaAcreditable, diferencia,
      isrSalarios, isrExtranjero,
      totalSalarios: isrSalarios + isrExtranjero,
      totalIva: diferencia,
      granTotal: isrSalarios + isrExtranjero + diferencia,
    },
  };
}

/* ---------------------------------------------------------------------------
   EL LIBRO DEL MES, EN EL FORMATO DE JESÚS  [7-nov-2026]

   Fran: «ese libro de bancos debe poderse exportar en Excel en el formato
   idéntico al de Jesús».

   Idéntico quiere decir LAS MISMAS CELDAS, no parecido: sus tres pestañas
   —Estimado, Concentrado y Datos— con cada bloque arrancando donde arranca en
   su archivo. Así puede abrir los dos lado a lado y comparar celda contra
   celda, que es como se gana la confianza en un número de impuestos.

   Mapa del Estimado, tal cual su hoja:
     A1  INGRESOS                 I1  DEPÓSITOS EN GARANTÍA   Q1  GASTOS DE IMPORTACIÓN
     A11 EGRESOS                  I11 TRASPASOS               Q19 SERVICIOS AL EXTRANJERO
     A21 el cálculo de impuestos  I21 NO DEDUCIBLES
     A32 nómina por semana        A42 retenciones al extranjero
--------------------------------------------------------------------------- */
const COLS_CONC = [
  { h: "FECHA", k: "fecha", w: 12 }, { h: "TIPO", k: "tipo", w: 22 },
  { h: "MONEDA", k: "moneda", w: 9 }, { h: "FORMA PAGO", k: "formaPago", w: 17 },
  { h: "BANCO", k: "banco", w: 12 }, { h: "CUENTA", k: "cuenta", w: 24 },
  { h: "MONTO", k: "monto", w: 15 }, { h: "NOMBRE", k: "nombre", w: 40 },
  { h: "OC / OVTA", k: "ocOv", w: 14 }, { h: "FACTURA", k: "factura", w: 18 },
  { h: "COMPLEMENTO", k: "complemento", w: 15 }, { h: "REFERENCIA", k: "referencia", w: 22 },
];

async function exportarLibroMes(ym, E, renglones, libro, cuentas) {
  const ExcelJS = await traerExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "AdminAppISO · Innovación Solar";
  wb.created = new Date();

  const dinero = "#,##0.00;[Red]-#,##0.00";
  const es = wb.addWorksheet("Estimado", { views: [{ state: "frozen", ySplit: 2 }] });
  es.columns = [{ width: 15 }, { width: 9 }, { width: 9 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 3 },
    { width: 15 }, { width: 9 }, { width: 9 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 3 },
    { width: 3 }, { width: 3 }, { width: 15 }, { width: 9 }, { width: 17 }, { width: 15 }, { width: 15 }, { width: 15 }, { width: 15 }];

  const pon = (f, c, v, o = {}) => {
    const cel = es.getCell(f, c);
    cel.value = v;
    if (o.num) { cel.numFmt = dinero; cel.alignment = { horizontal: "right" }; }
    if (o.b) cel.font = { bold: true, size: o.size || 11, color: { argb: o.color || "FF1C1917" } };
    if (o.fill) cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: o.fill } };
    return cel;
  };
  const titulo = (f, c, t) => pon(f, c, t, { b: true, size: 12, color: "FFFFFFFF", fill: VERDE_ISO });
  const encab = (f, c, hs) => hs.forEach((h, i) => pon(f, c + i, h, { b: true, size: 9, fill: VERDE_CLARO }));
  const nada = (v) => (v == null ? "-" : v);

  // Un bloque de seis renglones: banca, moneda, tc, total mon, total mxn, subtotal, iva.
  const bloque = (f0, c0, nombre, filas, total, conTotal = true) => {
    titulo(f0, c0, nombre);
    encab(f0 + 1, c0, ["BANCA", "MONEDA", "TC", "TOTAL MON", "TOTAL MXN", "SUBTOTAL", "IVA"]);
    filas.forEach((x, i) => {
      const f = f0 + 2 + i;
      pon(f, c0, x.banca); pon(f, c0 + 1, x.moneda); pon(f, c0 + 2, x.tc);
      pon(f, c0 + 3, x.mon, { num: true }); pon(f, c0 + 4, x.mxn, { num: true });
      pon(f, c0 + 5, nada(x.sub), { num: x.sub != null }); pon(f, c0 + 6, nada(x.iva), { num: x.iva != null });
    });
    if (!conTotal) return;
    const f = f0 + 2 + filas.length;
    pon(f, c0 + 2, "GRAN TOTAL", { b: true });
    pon(f, c0 + 3, total.mon, { num: true, b: true }); pon(f, c0 + 4, total.mxn, { num: true, b: true });
    pon(f, c0 + 5, total.sub, { num: true, b: true }); pon(f, c0 + 6, total.iva, { num: true, b: true });
  };

  bloque(1, 1, "INGRESOS", E.bloques.ingresos, E.totales.ingresos);
  bloque(11, 1, "EGRESOS", E.bloques.egresos, E.totales.egresos);
  bloque(1, 9, "DEPOSITOS EN GARANTIA", E.bloques.garantia, E.totales.garantia);
  bloque(11, 9, "TRASPASOS ENTRE CUENTAS", E.bloques.traspasos, E.totales.traspasos, false);
  bloque(21, 9, "NO DEDUCIBLES", E.bloques.noDeducibles, E.totales.noDeducibles);

  // Importación: lleva CONCEPTO en vez de TC.
  titulo(1, 17, "GASTOS DE IMPORTACION");
  encab(2, 17, ["BANCA", "MONEDA", "CONCEPTO", "TOTAL MON", "TOTAL MXN", "SUBTOTAL", "IVA"]);
  E.bloques.importacion.forEach((x, i) => {
    const f = 3 + i;
    pon(f, 17, x.banca); pon(f, 18, x.moneda); pon(f, 19, x.concepto);
    pon(f, 20, x.mon, { num: true }); pon(f, 21, x.mxn, { num: true });
    pon(f, 22, nada(x.sub), { num: x.sub != null }); pon(f, 23, nada(x.iva), { num: x.iva != null });
  });
  pon(15, 19, "GRAN TOTAL", { b: true });
  pon(15, 20, E.totales.importacion.mon, { num: true, b: true }); pon(15, 21, E.totales.importacion.mxn, { num: true, b: true });
  pon(15, 22, E.totales.importacion.sub, { num: true, b: true }); pon(15, 23, E.totales.importacion.iva, { num: true, b: true });

  bloque(19, 17, "PAGOS SERVICIOS PROVEEDOR EXTRANJERO", E.bloques.extranjero, E.totales.extranjero);

  // El cálculo de impuestos, en la columna A como en su hoja.
  const I = E.impuestos;
  const linea = (f, t, v, fuerte) => { pon(f, 1, t, { b: !!fuerte }); pon(f, 4, v, { num: true, b: !!fuerte }); };
  linea(21, "TOTAL IVA TRASLADADO", I.ivaTrasladado);
  linea(22, "TOTAL IVA ACREDITABLE", I.ivaAcreditable);
  linea(23, "DIFERENCIA", I.diferencia);
  linea(24, "ISR POR SALARIOS", I.isrSalarios);
  linea(25, "ISR RETENCIONES EXTRANJERO", I.isrExtranjero);
  linea(27, "TOTAL DE IMPUESTOS ESTIMADOS SALARIOS", I.totalSalarios, true);
  linea(28, "TOTAL DE IMPUESTOS ESTIMADOS IVA", I.totalIva, true);
  pon(29, 1, "GRAN TOTAL IMPUESTOS", { b: true, size: 12, color: "FFFFFFFF", fill: VERDE_ISO });
  pon(29, 4, I.granTotal, { num: true, b: true, size: 12, color: "FFFFFFFF", fill: VERDE_ISO });

  // Nómina por semana
  pon(32, 1, "ISR POR SALARIOS", { b: true, color: "FFFFFFFF", fill: VERDE_ISO });
  const hN = ["ISR", "IMSS", "FONACOT", "SAR", "IMP ESTATAL", "RIESGO TRAB", "IMSS EMP", "INFONAVIT", "GUARDERIA", "PMO EMPR", "INFONAVIT EMP", "AJUSTE", "ART174"];
  encab(32, 2, hN);
  const kN = ["isr", "imss", "fonacot", "sar", "impEstatal", "riesgo", "imssEmp", "infonavit", "guarderia", "pmoEmpr", "infonavitEmp", "ajuste", "art174"];
  (libro.nomina || []).forEach((n, i) => {
    pon(33 + i, 1, n.semana || "");
    kN.forEach((k, j) => pon(33 + i, 2 + j, +n[k] || 0, { num: true }));
  });
  const fT = 33 + Math.max((libro.nomina || []).length, 1);
  pon(fT, 1, "TOTALES", { b: true });
  kN.forEach((k, j) => pon(fT, 2 + j, (libro.nomina || []).reduce((a, n) => a + (+n[k] || 0), 0), { num: true, b: true }));

  // Retenciones al extranjero, una columna por pago, como su hoja
  const fR = fT + 2;
  pon(fR, 1, "ISR RETENCIONES EXTRANJERO", { b: true, color: "FFFFFFFF", fill: VERDE_ISO });
  const etiquetas = ["CONCEPTO", "FECHA PAGO", "DLLS PAGADOS", "TC DIA", "ASIMILADO MXN", "% RETENCION", "IMP A PAGAR", "TOTAL MXN", "GRAN TOTAL MXN", "TOTAL USD"];
  etiquetas.forEach((t, i) => pon(fR + 1 + i, 1, t, { b: i === 0 }));
  (E.retenciones || []).forEach((r, j) => {
    const c = 2 + j;
    pon(fR + 1, c, `PAGO ${j + 1}`, { b: true });
    pon(fR + 2, c, r.fecha || "");
    pon(fR + 3, c, +r.dlls || 0, { num: true });
    pon(fR + 4, c, +r.tc || 0);
    pon(fR + 5, c, r.asimilado, { num: true });
    pon(fR + 6, c, r.pct);
    pon(fR + 7, c, r.impPagar, { num: true });
    pon(fR + 8, c, r.totalMxn, { num: true });
    pon(fR + 9, c, r.impPagar, { num: true, b: true });
    pon(fR + 10, c, r.totalUsd, { num: true });
  });

  /* ---- Concentrado: los movimientos del mes, 12 columnas ---- */
  const co = wb.addWorksheet("Concentrado", { views: [{ state: "frozen", ySplit: 1 }] });
  co.columns = COLS_CONC.map((c) => ({ key: c.k, width: c.w }));
  const hr = co.getRow(1);
  COLS_CONC.forEach((c, i) => {
    const cel = hr.getCell(i + 1);
    cel.value = c.h;
    cel.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } };
    cel.alignment = { vertical: "middle", indent: 1 };
  });
  hr.height = 20;
  renglones.forEach((d) => {
    const r = co.addRow(d);
    const cf = r.getCell(1); cf.numFmt = "dd/mm/yyyy"; if (d.fecha) cf.value = new Date(d.fecha + "T12:00:00");
    const cm = r.getCell(7); cm.numFmt = dinero;
    cm.font = { bold: true, color: { argb: d.monto < 0 ? "FFB91C1C" : "FF065F46" } };
  });
  co.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLS_CONC.length } };

  /* ---- Datos: los catálogos de las listas ---- */
  const da = wb.addWorksheet("Datos");
  da.columns = [{ width: 24 }, { width: 10 }, { width: 18 }, { width: 12 }, { width: 24 }];
  ["TIPO", "MONEDA", "FORMA PAGO", "BANCO", "CUENTA"].forEach((h, i) => {
    const cel = da.getCell(1, i + 1);
    cel.value = h; cel.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } };
  });
  const claves = [...new Set((cuentas || []).map((c) => c.clave).filter(Boolean))];
  const cols = [TIPO_BANCOS, ["MXN", "USD"], FORMAS_PAGO, ["BBVA", "BANREGIO", "MIFEL", "-"], [...claves, "-"]];
  cols.forEach((lista, c) => lista.forEach((v, f) => { da.getCell(2 + f, c + 1).value = v; }));

  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = `Libro de Bancos ${nombreMes(ym)}${libro.cerrado ? " (cerrado)" : ""}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------------------------------------------------------------------------
   CARGAR EL CONCENTRADO DE JESÚS  [9-nov-2026]

   Fran: «que de ahora en adelante ya se den en la app». Pero el mes ya corrió:
   al 9 de noviembre Jesús lleva 170 movimientos en su Excel y Tesorería tiene
   uno. Sin el histórico, el libro de bancos de la app no sirve para declarar ni
   se puede comparar contra el suyo.

   Esto lee su pestaña Concentrado y crea un movimiento por renglón, con el
   mismo TIPO que él capturó. El TIPO importa más que el importe: es lo que
   agrupa todo el Estimado, y es justo lo que Zoho no sabe —allá un pago es un
   pago, que sea GASOLINA o DTA vive en su catálogo, no en la contabilidad—.

   SE MARCAN COMO IMPORTADOS Y NO SE REENVÍAN A ZOHO. Compras ya los capturó
   allá; volver a mandarlos duplicaría la contabilidad. Por eso el movimiento
   entra con `origen: "excel"` y las pantallas que escriben en Zoho lo saltan.

   La cuenta se reconoce por la CLAVE del libro —«BM MXN 01600699136»— que es
   para lo que existe esa columna en el Resumen. Un renglón cuya clave no esté
   dada de alta no se inventa: se reporta y se queda fuera.
--------------------------------------------------------------------------- */
const COL_CONC = { fecha: 1, tipo: 2, moneda: 3, formaPago: 4, banco: 5, cuenta: 6, monto: 7, nombre: 8, ocOv: 9, factura: 10, complemento: 11, referencia: 12 };

const txtCelda = (v) => {
  if (v == null) return "";
  if (typeof v === "object" && v.richText) return v.richText.map((t) => t.text).join("");
  if (typeof v === "object" && v.text) return String(v.text);
  return String(v).trim();
};
const fechaCelda = (v) => {
  if (v instanceof Date) {
    /* ExcelJS lee las fechas del archivo como MEDIANOCHE UTC. Leerlas con
       getDate(), que es hora local, le resta un día a todas en Los Cabos
       (UTC−7): los 170 movimientos de noviembre entraron fechados el día
       anterior. Es el mismo error que tenía `hoy()`. Si la hora UTC es
       medianoche clavada, la fecha buena es la UTC. */
    const medianoche = v.getUTCHours() === 0 && v.getUTCMinutes() === 0 && v.getUTCSeconds() === 0;
    const a = medianoche ? v.getUTCFullYear() : v.getFullYear();
    const m = (medianoche ? v.getUTCMonth() : v.getMonth()) + 1;
    const d = medianoche ? v.getUTCDate() : v.getDate();
    return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const t = txtCelda(v);
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : "";
};

/* Las semanas del mes, como las numera Jesús: WW45 es la semana ISO 45 del
   año, Q21 y Q22 las dos quincenas que caen en el mes. Noviembre 2026 da
   WW45…WW49 + Q21 y Q22, que son exactamente los siete renglones de su hoja.
   Se generan solas al abrir un mes nuevo y el nombre se puede editar. */
const semanaISO = (d) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));      // al jueves de su semana
  const ene1 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - ene1) / 86400000 + 1) / 7);
};
const semanasDelMes = (ym) => {
  const [a, m] = String(ym || "").split("-").map(Number);
  if (!a || !m) return [];
  const out = [], d = new Date(Date.UTC(a, m - 1, 1));
  while (d.getUTCMonth() === m - 1) {
    if (d.getUTCDay() === 1) out.push(`WW${semanaISO(d)}`);     // un renglón por lunes
    d.setUTCDate(d.getUTCDate() + 1);
  }
  out.push(`Q${m * 2 - 1}`, `Q${m * 2}`);
  return out.map((semana) => ({ semana }));
};

/* Las dos tablas que NO salen del Concentrado: la nómina por semana y las
   retenciones al extranjero. Viven en la pestaña Estimado del mismo archivo,
   en el mismo acomodo que escribe nuestro exportador, así que subir el libro
   viejo trae también lo que se capturaba a mano. Sin esto el gran total de
   impuestos sale sin el ISR y no cuadra con su hoja. */
const sinAcentos = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
const NOM_COLS = [["ISR", "isr"], ["IMSS", "imss"], ["FONACOT", "fonacot"], ["SAR", "sar"],
  ["IMP ESTATAL", "impEstatal"], ["RIESGO TRAB", "riesgo"], ["IMSS EMP", "imssEmp"],
  ["INFONAVIT", "infonavit"], ["GUARDERIA", "guarderia"], ["PMO EMPR", "pmoEmpr"],
  ["INFONAVIT EMP", "infonavitEmp"], ["AJUSTE", "ajuste"], ["ART174", "art174"]];

function leerEstimado(wb) {
  const ws = wb.getWorksheet("Estimado");
  if (!ws) return null;
  const A = (n) => sinAcentos(txtCelda(ws.getRow(n).getCell(1).value));
  const num = (v) => { const x = Number(txtCelda(v).replace(/[^0-9.\-]/g, "")); return isFinite(x) ? x : 0; };

  let fNom = 0, tc = 0, fin = ws.rowCount || 0;
  const etiq = {};
  for (let n = 1; n <= fin; n++) {
    const a = A(n), b = sinAcentos(txtCelda(ws.getRow(n).getCell(2).value));
    if (!fNom && a === "ISR POR SALARIOS" && b === "ISR") fNom = n;
    if (!tc && b === "USD") { const t = num(ws.getRow(n).getCell(3).value); if (t > 1) tc = t; }
    if (["FECHA PAGO", "DLLS PAGADOS", "TC DIA", "% RETENCION"].includes(a)) etiq[a] = n;
  }

  // Nómina: las columnas se buscan por su encabezado, no por posición.
  const nomina = [];
  if (fNom) {
    const porCol = new Map();
    ws.getRow(fNom).eachCell((c, i) => {
      const h = sinAcentos(txtCelda(c.value));
      const par = NOM_COLS.find(([t]) => t === h);
      if (par && i > 1) porCol.set(i, par[1]);
    });
    for (let n = fNom + 1; n <= fin; n++) {
      const semana = txtCelda(ws.getRow(n).getCell(1).value).trim();
      if (!semana || sinAcentos(semana) === "TOTALES") break;
      const fila = { semana };
      porCol.forEach((k, i) => { const v = ws.getRow(n).getCell(i).value; if (v != null && txtCelda(v) !== "") fila[k] = num(v); });
      nomina.push(fila);
    }
  }

  // Retenciones: una columna por pago, como su hoja. Solo las que traen dólares.
  const retenciones = [];
  if (etiq["DLLS PAGADOS"]) {
    const rD = ws.getRow(etiq["DLLS PAGADOS"]);
    for (let c = 2; c <= Math.max(rD.cellCount, 2); c++) {
      const dlls = num(rD.getCell(c).value);
      if (!dlls) continue;
      retenciones.push({
        fecha: etiq["FECHA PAGO"] ? fechaCelda(ws.getRow(etiq["FECHA PAGO"]).getCell(c).value) : "",
        dlls,
        tc: etiq["TC DIA"] ? num(ws.getRow(etiq["TC DIA"]).getCell(c).value) : 0,
        pct: etiq["% RETENCION"] ? num(ws.getRow(etiq["% RETENCION"]).getCell(c).value) || RETENCION : RETENCION,
      });
    }
  }
  return { nomina, retenciones, tc };
}
const limpia = (x) => { const t = txtCelda(x); return t === "-" ? "" : t; };
const claveIgual = (a, b) => String(a || "").replace(/\s+/g, "").toUpperCase() === String(b || "").replace(/\s+/g, "").toUpperCase();

async function leerConcentrado(file, cuentas, operaciones) {
  const ExcelJS = await traerExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet("Concentrado") || wb.worksheets[0];
  if (!ws) throw new Error("El archivo no trae una pestaña Concentrado.");
  const estimado = leerEstimado(wb);

  /* Un renglón ya cargado se reconoce por fecha + importe + referencia +
     cuenta + signo. La cuenta y el signo van dentro porque un traspaso son dos
     renglones con la MISMA referencia y el mismo importe —uno sale de una
     cuenta y entra en la otra— y los dos tienen que cargarse.

     Y se cuenta, no se marca: el libro trae renglones legítimamente idénticos
     (dos pagos al mismo proveedor, mismo importe, misma referencia, el mismo
     día) y su propio Estimado los suma los dos. Así que se permiten tantas
     copias como ya haya, y a partir de ahí se saltan. Volver a subir el mismo
     archivo no duplica nada, y un renglón repetido de verdad sí entra. */
  const huella = (f, m, r, c, t) => `${f}|${Math.round(Math.abs(m) * 100)}|${String(r || "").trim().toUpperCase()}|${c || ""}|${t}`;
  const yaEstan = new Map();
  const apunta = (h) => yaEstan.set(h, (yaEstan.get(h) || 0) + 1);
  (operaciones || []).forEach((o) => {
    apunta(huella(o.fecha, o.monto, o.referencia, o.cuentaId, o.tipo));
    // Un movimiento capturado en la app guarda como referencia la clave de
    // rastreo del banco; en el libro viejo Jesús anota la referencia corta del
    // comprobante. Son el mismo pago. Se apuntan las dos para que el renglón
    // se reconozca y no entre otra vez.
    const refPago = o.smart?.pago?.referencia;
    if (refPago && String(refPago).trim().toUpperCase() !== String(o.referencia || "").trim().toUpperCase())
      apunta(huella(o.fecha, o.monto, refPago, o.cuentaId, o.tipo));
  });

  const nuevos = [], sinCuenta = new Map(), repetidos = [];
  let vacios = 0;

  ws.eachRow((row, n) => {
    if (n === 1) return;                                   // encabezados
    const g = (k) => row.getCell(COL_CONC[k]).value;
    const fecha = fechaCelda(g("fecha"));
    const monto = Number(txtCelda(g("monto")).replace(/[^0-9.\-]/g, ""));
    if (!fecha || !isFinite(monto) || monto === 0) { vacios++; return; }

    const clave = limpia(g("cuenta")), banco = limpia(g("banco")), moneda = limpia(g("moneda")) || "MXN";
    // Primero por clave del libro, que es única. Si el renglón no la trae, se
    // cae a banco + moneda, que alcanza mientras no haya dos cuentas iguales.
    let c = (cuentas || []).find((x) => clave && claveIgual(x.clave, clave));
    if (c && moneda && c.moneda && c.moneda !== moneda) c = null;   // clave pegada de otro renglón
    if (!c) {
      let cand = (cuentas || []).filter((x) => bancoCorto(x.nombre) === banco.toUpperCase() && x.moneda === moneda);
      // Una cuenta de banco antes que una tarjeta, un préstamo o una caja: un
      // renglón del concentrado es dinero que entró o salió del banco.
      if (cand.length > 1) {
        const bancarias = cand.filter((x) => (x.tipo || "bank") === "bank");
        if (bancarias.length) cand = bancarias;
      }
      // Y entre varias bancarias, la del nombre más corto: «BBVA Dólares»
      // antes que «BBVA Dólares Dep. Garantía», que es otra cosa.
      if (cand.length > 1) {
        const corto = Math.min(...cand.map((x) => String(x.nombre).length));
        cand = cand.filter((x) => String(x.nombre).length === corto);
      }
      if (cand.length === 1) c = cand[0];
    }
    if (!c) { sinCuenta.set(clave || `${banco} ${moneda}`, (sinCuenta.get(clave || `${banco} ${moneda}`) || 0) + 1); return; }

    const h = huella(fecha, monto, limpia(g("referencia")), c.id, monto < 0 ? "egreso" : "ingreso");
    const cuantos = yaEstan.get(h) || 0;
    if (cuantos > 0) { yaEstan.set(h, cuantos - 1); repetidos.push(fecha); return; }

    const comp = limpia(g("complemento"));
    nuevos.push({
      id: uid(),
      // El signo del Concentrado manda: negativo sale, positivo entra.
      tipo: monto < 0 ? "egreso" : "ingreso",
      fecha, cuentaId: c.id, monto: Math.abs(monto), moneda: c.moneda || moneda,
      estatus: "confirmado",
      categoria: limpia(g("tipo")),                        // el TIPO de su catálogo
      formaPago: limpia(g("formaPago")),
      contraparte: limpia(g("nombre")),
      ocOv: limpia(g("ocOv")),
      referencia: limpia(g("referencia")),
      facturaTexto: limpia(g("factura")),
      complemento: comp ? { numero: comp, fecha, importado: true } : null,
      origen: "excel",                                     // no se reenvía a Zoho
      nota: "",
    });
  });

  // El mes del archivo es el de la mayoría de sus renglones: ahí van sus tablas.
  const porMes = new Map();
  [...nuevos, ...repetidos.map((fecha) => ({ fecha }))].forEach((o) => {
    const k = mesDe(o.fecha); if (k) porMes.set(k, (porMes.get(k) || 0) + 1);
  });
  const ym = [...porMes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  return { nuevos, sinCuenta: [...sinCuenta.entries()], repetidos: repetidos.length, vacios, estimado, ym };
}

function SubirConcentrado({ cuentas, operaciones, saveOperaciones, setAviso, alCargarTablas }) {
  const [subiendo, setSubiendo] = useState(null);   // { trabajando, resumen, err }

  /* Sirve para cualquier mes: cada movimiento se va al mes de SU fecha, no al
     que esté abierto en pantalla. Acepta varios archivos para subir el año de
     un jalón. Los movimientos entran marcados como importados —ya viven en
     Zoho— y no se reenvían. */
  /* La nómina y las retenciones no salen del Concentrado: viven en la pestaña
     Estimado. Se guardan en el libro del mes que trae el archivo. Un mes
     congelado no se toca: ya se declaró con esos números. */
  const guardarTablas = async (ym, est) => {
    if (!ym || !est || (!est.nomina.length && !est.retenciones.length)) return false;
    let v = null;
    try { const r = await window.storage?.get(LIBRO_PREF + ym); if (r?.value) v = JSON.parse(r.value); } catch { }
    if (v?.cerrado) return false;
    const next = {
      ...(v || { cerrado: false, cerradoEl: "", foto: null }),
      ym,
      tc: est.tc || v?.tc || 17.5,
      nomina: est.nomina.length ? est.nomina : (v?.nomina || []),
      retenciones: est.retenciones.length ? est.retenciones : (v?.retenciones || []),
    };
    await window.storage?.set(LIBRO_PREF + ym, JSON.stringify(next));
    return true;
  };

  const subirConcentrado = async (files) => {
    const lista = [...(files || [])];
    if (!lista.length) return;
    setSubiendo({ trabajando: true, total: lista.length });
    try {
      // Se acumula sobre la misma lista para que la huella de un renglón ya
      // cargado valga también entre archivos de la misma tanda.
      let acum = operaciones, nuevos = 0, repetidos = 0, vacios = 0, tablas = 0;
      const meses = new Set(), sinCuenta = new Map(), fallas = [];
      for (const f of lista) {
        setSubiendo({ trabajando: true, total: lista.length, archivo: f.name });
        try {
          const r = await leerConcentrado(f, cuentas, acum);
          acum = [...r.nuevos, ...acum];
          nuevos += r.nuevos.length; repetidos += r.repetidos; vacios += r.vacios;
          r.nuevos.forEach((o) => meses.add(mesDe(o.fecha)));
          r.sinCuenta.forEach(([k, n]) => sinCuenta.set(k, (sinCuenta.get(k) || 0) + n));
          if (await guardarTablas(r.ym, r.estimado)) { tablas++; meses.add(r.ym); }
        } catch (e) { fallas.push(`${f.name}: ${e?.message || e}`); }
      }
      const resumen = { nuevos, repetidos, vacios, fallas, tablas, meses: [...meses].sort(), sinCuenta: [...sinCuenta.entries()] };
      // Si el libro del mes está en pantalla, que se entere y se recargue.
      if (tablas) alCargarTablas?.(resumen.meses);
      if (!nuevos) {
        setSubiendo({ resumen, err: repetidos ? "Todos los renglones ya estaban cargados." : (fallas[0] || "No se encontró ningún renglón aprovechable.") });
        if (tablas) setAviso({ t: "ok", m: `Nómina y retenciones cargadas en ${resumen.meses.map(nombreMes).join(", ")}.` });
        return;
      }
      saveOperaciones(acum);
      setSubiendo({ resumen });
      setAviso({ t: "ok", m: `${nuevos} movimiento(s) cargados de ${lista.length} archivo(s).` });
    } catch (e) {
      setSubiendo({ err: e?.message || String(e) });
    }
  };

  return (
    <div className="relative inline-block">
      <label title="Sube el libro de bancos viejo en Excel (pestaña Concentrado). Puedes seleccionar varios meses a la vez: cada movimiento se va al mes de su fecha y entra marcado como ya registrado en Zoho."
        className="inline-block px-3 py-1.5 text-xs font-medium rounded border border-emerald-700 text-emerald-800 bg-white hover:bg-emerald-50 cursor-pointer">
        <input type="file" accept=".xlsx" multiple className="hidden" disabled={!!subiendo?.trabajando}
          onChange={(e) => { subirConcentrado(e.target.files); e.target.value = ""; }} />
        {subiendo?.trabajando ? `Leyendo ${subiendo.archivo || "…"}` : "⤒ Subir Libro de Bancos Antiguo"}
      </label>

      {/* Lo que entró, lo que no, y por qué. Un importador que solo dice
          «listo» esconde justo lo que hay que revisar. */}
      {subiendo && !subiendo.trabajando && (
        <div className={`absolute left-0 mt-2 w-[30rem] max-w-[90vw] z-30 px-3 py-2 rounded border shadow-lg text-sm text-left ${subiendo.err ? "bg-amber-50 border-amber-300 text-amber-900" : "bg-teal-50 border-teal-300 text-teal-900"}`}>
          {subiendo.err && <p>{subiendo.err}</p>}
          {subiendo.resumen && (
            <>
              <p><b>{subiendo.resumen.nuevos}</b> movimiento(s) cargados
                {subiendo.resumen.meses.length > 0 && <> en {subiendo.resumen.meses.map(nombreMes).join(", ")}</>}
                {subiendo.resumen.repetidos > 0 && <> · <b>{subiendo.resumen.repetidos}</b> ya estaban y se saltaron</>}
                {subiendo.resumen.vacios > 0 && <> · {subiendo.resumen.vacios} renglón(es) sin fecha o sin importe</>}</p>
              {subiendo.resumen.tablas > 0 && (
                <p className="mt-1 text-[12px]">Se cargaron también la nómina por semana y las retenciones al extranjero de la pestaña Estimado.</p>
              )}
              {subiendo.resumen.fallas.length > 0 && (
                <p className="mt-1 text-[12px]">No se pudo leer: {subiendo.resumen.fallas.join(" · ")}</p>
              )}
              {subiendo.resumen.sinCuenta.length > 0 && (
                <p className="mt-1 text-[12px]">
                  <b>No se cargaron</b> los renglones de estas cuentas porque su clave no está dada de alta en el Resumen:{" "}
                  {subiendo.resumen.sinCuenta.map(([k, n]) => `${k} (${n})`).join(" · ")}. Captúrala en la columna
                  «Clave en el libro» y vuelve a subir el archivo.
                </p>
              )}
            </>
          )}
          <button onClick={() => setSubiendo(null)} className="mt-1 text-[11px] underline">cerrar</button>
        </div>
      )}
    </div>
  );
}

function LibroBancos({ operaciones, saveOperaciones, cuentas, cta, tcFix, setAviso }) {
  const [ym, setYm] = useState(() => mesDe(hoy()));
  const [libro, setLibro] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [bajando, setBajando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  // Un documento por mes, en su propia llave. Cargar otro mes es cambiar de
  // documento, no filtrar el mismo.
  useEffect(() => {
    let vivo = true;
    setLibro(null);
    (async () => {
      let v = null;
      try { const r = await window.storage?.get(LIBRO_PREF + ym); if (r?.value) v = JSON.parse(r.value); } catch { }
      // Las semanas salen solas; el nombre se edita y se pueden quitar o
      // agregar. El TC arranca del fijo de la app y también se edita.
      if (!v) v = { ym, tc: tcFix || 17.5, nomina: semanasDelMes(ym), retenciones: [], cerrado: false, cerradoEl: "", foto: null };
      else if (!v.cerrado && !(v.nomina || []).length) v = { ...v, nomina: semanasDelMes(ym) };
      if (vivo) setLibro(v);
    })();
    return () => { vivo = false; };
  }, [ym, recarga]);

  const grabar = async (next) => {
    setLibro(next);
    setGuardando(true);
    try { await window.storage?.set(LIBRO_PREF + ym, JSON.stringify(next)); }
    catch { setAviso({ t: "err", m: "No se pudo guardar el libro. Revisa tu conexión." }); }
    setGuardando(false);
  };

  // Los movimientos del mes, convertidos a renglones del Concentrado: los
  // mismos que salen al exportar. Un traspaso son dos renglones.
  const renglones = useMemo(
    () => (operaciones || []).filter((o) => mesDe(o.fecha) === ym).flatMap((o) => renglonesLibro(o, cta)),
    [operaciones, ym, cta]);

  const vivo = useMemo(() => (libro ? calcularEstimado(renglones, libro) : null), [renglones, libro]);
  // Mes cerrado: manda la foto. Mes abierto: manda el cálculo.
  const E = libro?.cerrado && libro?.foto ? libro.foto : vivo;

  if (!libro) return <p className="text-xs text-stone-500">Cargando el libro de {nombreMes(ym)}…</p>;

  const bajar = async () => {
    setBajando(true);
    try { await exportarLibroMes(ym, E, renglones, libro, cuentas); }
    catch (e) { setAviso({ t: "err", m: e?.message || String(e) }); }
    finally { setBajando(false); }
  };

  const cerrar = async () => {
    if (!vivo) return;
    setCerrando(true);
    await grabar({ ...libro, cerrado: true, cerradoEl: new Date().toISOString(), foto: vivo });
    setCerrando(false);
    setAviso({ t: "ok", m: `Libro de ${nombreMes(ym)} congelado. Los movimientos que entren después ya no lo mueven.` });
  };
  const reabrir = async () => {
    await grabar({ ...libro, cerrado: false, cerradoEl: "", foto: null });
    setAviso({ t: "ok", m: `Libro de ${nombreMes(ym)} descongelado: vuelve a calcularse con los movimientos.` });
  };

  const col = (v, neg) => `px-2 py-1 text-right font-mono tabular-nums ${neg && v < 0 ? "text-red-700" : ""}`;
  const n2 = (v) => (v == null ? "—" : mx(v));

  const Bloque = ({ titulo, filas, total, conConcepto }) => (
    <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
      <div className="px-3 py-2 bg-stone-50 border-b border-stone-200">
        <p className="text-[10px] uppercase tracking-widest font-semibold text-stone-600">{titulo}</p>
      </div>
      <table className="w-full text-[11px]">
        <thead className="text-[9px] uppercase tracking-wider text-stone-400">
          <tr>
            <th className="px-2 py-1 text-left">Banca</th><th className="px-2 py-1 text-left">Moneda</th>
            {conConcepto && <th className="px-2 py-1 text-left">Concepto</th>}
            {!conConcepto && <th className="px-2 py-1 text-right">TC</th>}
            <th className="px-2 py-1 text-right">Total mon</th><th className="px-2 py-1 text-right">Total MXN</th>
            <th className="px-2 py-1 text-right">Subtotal</th><th className="px-2 py-1 text-right">IVA</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-t border-stone-100">
              <td className="px-2 py-1">{f.banca}</td><td className="px-2 py-1 text-stone-500">{f.moneda}</td>
              {conConcepto ? <td className="px-2 py-1">{f.concepto}</td> : <td className={col(f.tc)}>{f.tc}</td>}
              <td className={col(f.mon, true)}>{n2(f.mon)}</td><td className={col(f.mxn, true)}>{n2(f.mxn)}</td>
              <td className={col(f.sub, true)}>{n2(f.sub)}</td><td className={col(f.iva, true)}>{n2(f.iva)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-stone-300 bg-stone-50 font-semibold">
            <td className="px-2 py-1" colSpan={conConcepto ? 3 : 3}>Gran total</td>
            <td className={col(total.mon, true)}>{n2(total.mon)}</td><td className={col(total.mxn, true)}>{n2(total.mxn)}</td>
            <td className={col(total.sub, true)}>{n2(total.sub)}</td><td className={col(total.iva, true)}>{n2(total.iva)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  const I = E.impuestos;
  const Ren = ({ k, v, fuerte, rojo }) => (
    <div className={`flex justify-between gap-4 px-3 py-1.5 ${fuerte ? "border-t border-emerald-300 font-semibold" : ""}`}>
      <span className={fuerte ? "text-emerald-900" : "text-stone-600"}>{k}</span>
      <span className={`font-mono tabular-nums ${rojo && v < 0 ? "text-red-700" : fuerte ? "text-emerald-900" : ""}`}>{mx(v)}</span>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Cabecera del documento del mes */}
      <div className="panel-iso rounded-lg p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <button onClick={() => setYm(mesSiguiente(ym, -1))} className="px-2 py-1 rounded bg-white/15 hover:bg-white/25 border border-white/25 text-sm">←</button>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-emerald-100">Libro de bancos</p>
              <p className="text-xl font-bold leading-tight capitalize">{nombreMes(ym)}</p>
            </div>
            <button onClick={() => setYm(mesSiguiente(ym, 1))} className="px-2 py-1 rounded bg-white/15 hover:bg-white/25 border border-white/25 text-sm">→</button>
          </div>
          <div className="flex items-end gap-3">
            <div>
              <label className="block text-[9px] uppercase tracking-widest text-emerald-100">TC del mes</label>
              <div className="flex items-center gap-1">
                <input type="number" step="0.0001" value={libro.tc} disabled={libro.cerrado}
                  title="Se captura a mano. Arranca del TC fijo de la app."
                  onChange={(e) => grabar({ ...libro, tc: +e.target.value || 0 })}
                  className="w-24 px-2 py-1 text-sm font-mono rounded bg-amber-50 border border-amber-300 text-stone-900 disabled:opacity-50" />
                {!libro.cerrado && +tcFix > 0 && +libro.tc !== +tcFix && (
                  <button onClick={() => grabar({ ...libro, tc: +tcFix })}
                    title={`Volver al TC fijo de la app: ${tcFix}`}
                    className="px-1.5 py-1 text-[10px] rounded bg-white/15 hover:bg-white/25 border border-white/25">↺ {tcFix}</button>
                )}
              </div>
            </div>
            <SubirConcentrado {...{ cuentas, operaciones, saveOperaciones, setAviso }}
              alCargarTablas={(ms) => { if (ms.includes(ym)) setRecarga((n) => n + 1); }} />
            <button onClick={bajar} disabled={bajando}
              title="Las tres pestañas en el mismo acomodo que la hoja de Jesús, celda por celda."
              className="px-3 py-1.5 text-xs rounded bg-white/15 hover:bg-white/25 border border-white/25 disabled:opacity-50">
              {bajando ? "Armando…" : "⤓ Excel"}
            </button>
            {libro.cerrado
              ? <button onClick={reabrir} className="px-3 py-1.5 text-xs rounded bg-white/15 hover:bg-white/25 border border-white/25">Descongelar</button>
              : <button onClick={cerrar} disabled={cerrando} className="px-3 py-1.5 text-xs font-medium rounded bg-white text-emerald-800 hover:bg-emerald-50 disabled:opacity-50">{cerrando ? "Congelando…" : "❄ Congelar el mes"}</button>}
          </div>
        </div>
        <p className="text-[11px] text-emerald-100/90 mt-2">
          {libro.cerrado
            ? <>Mes <b>congelado</b> el {String(libro.cerradoEl).slice(0, 10)}. Las cifras son la foto de ese día: los movimientos que entren o se corrijan después ya no lo mueven.</>
            : <>Mes <b>abierto</b>: {renglones.length} renglón{renglones.length === 1 ? "" : "es"} del Concentrado, recalculándose con cada movimiento. Congélalo cuando declares.</>}
          {guardando && <span className="ml-2 text-emerald-200">guardando…</span>}
        </p>
      </div>

      {/* Impuestos: lo que se viene a ver */}
      <div className="bg-emerald-50 border border-emerald-300 rounded-lg overflow-hidden">
        <div className="px-3 py-2 bg-emerald-100 border-b border-emerald-300">
          <p className="text-[10px] uppercase tracking-widest font-semibold text-emerald-900">Impuestos estimados del mes</p>
        </div>
        <div className="text-sm">
          <Ren k="IVA trasladado (de ingresos)" v={I.ivaTrasladado} />
          <Ren k="IVA acreditable (egresos + importación)" v={I.ivaAcreditable} rojo />
          <Ren k="Diferencia de IVA" v={I.diferencia} fuerte />
          <Ren k="ISR por salarios" v={I.isrSalarios} />
          <Ren k="ISR retenciones extranjero" v={I.isrExtranjero} />
          <Ren k="Total impuestos por salarios" v={I.totalSalarios} fuerte />
          <div className="bg-emerald-700 text-white flex justify-between gap-4 px-3 py-2">
            <span className="font-semibold">Gran total de impuestos</span>
            <span className="font-mono tabular-nums text-lg font-bold">${mx(I.granTotal)}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Bloque titulo="Ingresos" filas={E.bloques.ingresos} total={E.totales.ingresos} />
        <Bloque titulo="Egresos" filas={E.bloques.egresos} total={E.totales.egresos} />
        <Bloque titulo="Depósitos en garantía" filas={E.bloques.garantia} total={E.totales.garantia} />
        <Bloque titulo="Traspasos entre cuentas" filas={E.bloques.traspasos} total={E.totales.traspasos} />
        <Bloque titulo="No deducibles" filas={E.bloques.noDeducibles} total={E.totales.noDeducibles} />
        <Bloque titulo="Pagos de servicios a proveedor extranjero" filas={E.bloques.extranjero} total={E.totales.extranjero} />
      </div>
      <Bloque titulo="Gastos de importación" filas={E.bloques.importacion} total={E.totales.importacion} conConcepto />
      <p className="text-[11px] text-stone-500">
        Cada concepto de importación lleva su propia regla, como en la hoja de Jesús: el <b>IVA de importación</b> es todo IVA;
        <b> prevalidación</b> y <b>honorarios</b> se desglosan al 16%; <b>DTA</b>, <b>IGI</b> e <b>incrementables</b> no llevan IVA.
        En <b>prevalidación</b> el subtotal va en la columna del total y la de subtotal queda en «-»: así está en la hoja de
        Jesús y así se replica, para que las dos cuadren celda por celda. La prevalidación cuesta <b>383 MXN por evento</b>,
        IVA incluido.
      </p>

      {!libro.cerrado && <TablasCaptura libro={libro} grabar={grabar} retenciones={E.retenciones} />}
    </div>
  );
}

/* Las dos tablas que NO salen de los bancos y por eso se capturan, igual que
   hoy en el Excel. Solo la columna ISR de la nómina entra al impuesto; las
   demás se llevan para tener el panorama completo de la semana. */
const COLS_NOMINA = [
  ["isr", "ISR"], ["imss", "IMSS"], ["fonacot", "FONACOT"], ["sar", "SAR"], ["impEstatal", "Imp. estatal"],
  ["riesgo", "Riesgo trab."], ["imssEmp", "IMSS emp."], ["infonavit", "INFONAVIT"], ["guarderia", "Guardería"],
  ["pmoEmpr", "PMO empr."], ["infonavitEmp", "INFONAVIT emp."], ["ajuste", "Ajuste"], ["art174", "Art. 174"],
];

function TablasCaptura({ libro, grabar, retenciones }) {
  const nom = libro.nomina || [], ret = libro.retenciones || [];
  const setNom = (l) => grabar({ ...libro, nomina: l });
  const setRet = (l) => grabar({ ...libro, retenciones: l });
  /* Amarillo = se captura a mano. [9-nov-2026, a pedido de Fran]

     En estas dos tablas conviven dos clases de casilla: las que alguien teclea
     —la nómina de la contadora, los dólares del pago al extranjero— y las que
     salen de una cuenta. Si se ven igual, uno acaba tratando de corregir un
     resultado. El amarillo dice dónde sí se puede escribir; lo gris es cálculo
     y cambia solo. Es el mismo código de color de la hoja de Jesús. */
  const inp = "w-full px-1.5 py-1 text-[11px] font-mono text-right bg-amber-50 border border-amber-300 rounded focus:outline-none focus:ring-2 focus:ring-amber-500";
  const calc = "px-2 py-1 text-right font-mono tabular-nums bg-stone-50 text-stone-600";
  const Leyenda = () => (
    <span className="ml-auto flex items-center gap-1.5 text-[10px] text-stone-500">
      <span className="inline-block w-3 h-3 rounded-sm bg-amber-50 border border-amber-300" /> se captura a mano
    </span>
  );
  const totNom = (k) => nom.reduce((a, n) => a + (+n[k] || 0), 0);

  return (
    <div className="space-y-3">
      <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
        <div className="px-3 py-2 bg-stone-50 border-b border-stone-200 flex items-center gap-2">
          <p className="text-[10px] uppercase tracking-widest font-semibold text-stone-600">ISR por salarios</p>
          <span className="text-[11px] text-stone-500">una semana por renglón · solo el ISR entra al impuesto</span>
          <button onClick={() => setNom([...nom, { semana: "", isr: "" }])}
            className="px-2 py-1 text-[11px] rounded border border-stone-300 hover:bg-stone-50">+ Semana</button>
          <Leyenda />
        </div>
        {nom.length === 0
          ? <p className="px-3 py-3 text-xs text-stone-400">Sin semanas capturadas.</p>
          : (
            <table className="w-full text-[11px]">
              <thead className="text-[9px] uppercase tracking-wider text-stone-400">
                <tr><th className="px-2 py-1 text-left">Semana</th>
                  {COLS_NOMINA.map(([k, t]) => <th key={k} className="px-2 py-1 text-right">{t}</th>)}
                  <th className="px-2 py-1"></th></tr>
              </thead>
              <tbody>
                {nom.map((n, i) => (
                  <tr key={i} className="border-t border-stone-100">
                    <td className="px-2 py-1">
                      <input value={n.semana || ""} placeholder="WW45"
                        onChange={(e) => setNom(nom.map((x, j) => (j === i ? { ...x, semana: e.target.value } : x)))}
                        className="w-20 px-1.5 py-1 text-[11px] font-mono bg-amber-50 border border-amber-300 rounded focus:outline-none focus:ring-2 focus:ring-amber-500" />
                    </td>
                    {COLS_NOMINA.map(([k]) => (
                      <td key={k} className="px-1 py-1">
                        <input type="number" step="0.01" value={n[k] ?? ""}
                          onChange={(e) => setNom(nom.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))}
                          className={inp} style={{ minWidth: 76 }} />
                      </td>
                    ))}
                    <td className="px-1 py-1">
                      <button onClick={() => setNom(nom.filter((_, j) => j !== i))} className="text-stone-400 hover:text-red-600">×</button>
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-stone-300 bg-stone-50 font-semibold">
                  <td className="px-2 py-1">Totales</td>
                  {COLS_NOMINA.map(([k]) => <td key={k} className="px-2 py-1 text-right font-mono tabular-nums">{mx(totNom(k))}</td>)}
                  <td></td>
                </tr>
              </tbody>
            </table>
          )}
      </div>

      <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
        <div className="px-3 py-2 bg-stone-50 border-b border-stone-200 flex items-center gap-2">
          <p className="text-[10px] uppercase tracking-widest font-semibold text-stone-600">ISR retenciones al extranjero</p>
          <span className="text-[11px] text-stone-500">dólares × TC del día × un tercio</span>
          <button onClick={() => setRet([...ret, { fecha: hoy(), dlls: "", tc: "", pct: RETENCION }])}
            className="px-2 py-1 text-[11px] rounded border border-stone-300 hover:bg-stone-50">+ Pago</button>
          <Leyenda />
        </div>
        {ret.length === 0
          ? <p className="px-3 py-3 text-xs text-stone-400">Sin pagos capturados.</p>
          : (
            <table className="w-full text-[11px]">
              <thead className="text-[9px] uppercase tracking-wider text-stone-400">
                <tr><th className="px-2 py-1 text-left">Fecha de pago</th><th className="px-2 py-1 text-right">Dólares pagados</th>
                  <th className="px-2 py-1 text-right">TC del día</th><th className="px-2 py-1 text-right">% retención</th><th className="px-2 py-1 text-right">Asimilado MXN</th>
                  <th className="px-2 py-1 text-right">Impuesto a pagar</th><th className="px-2 py-1 text-right">Total MXN</th><th></th></tr>
              </thead>
              <tbody>
                {ret.map((r, i) => {
                  const c = retenciones[i] || {};
                  return (
                    <tr key={i} className="border-t border-stone-100">
                      <td className="px-2 py-1">
                        <input type="date" value={r.fecha || ""}
                          onChange={(e) => setRet(ret.map((x, j) => (j === i ? { ...x, fecha: e.target.value } : x)))}
                          className="px-1.5 py-1 text-[11px] font-mono bg-amber-50 border border-amber-300 rounded focus:outline-none focus:ring-2 focus:ring-amber-500" />
                      </td>
                      <td className="px-1 py-1"><input type="number" step="0.01" value={r.dlls ?? ""}
                        onChange={(e) => setRet(ret.map((x, j) => (j === i ? { ...x, dlls: e.target.value } : x)))} className={inp} /></td>
                      <td className="px-1 py-1"><input type="number" step="0.0001" value={r.tc ?? ""}
                        onChange={(e) => setRet(ret.map((x, j) => (j === i ? { ...x, tc: e.target.value } : x)))} className={inp} /></td>
                      <td className="px-1 py-1"><input type="number" step="0.00000001" value={r.pct ?? RETENCION}
                        title="Un tercio por omisión. La hoja de Jesús lo enseña como 0.33 pero guarda 0.33333333."
                        onChange={(e) => setRet(ret.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} className={inp} /></td>
                      <td className={calc}>{mx(c.asimilado || 0)}</td>
                      <td className={`${calc} font-semibold text-stone-800`}>{mx(c.impPagar || 0)}</td>
                      <td className={calc}>{mx(c.totalMxn || 0)}</td>
                      <td className="px-1 py-1"><button onClick={() => setRet(ret.filter((_, j) => j !== i))} className="text-stone-400 hover:text-red-600">×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
}


const COTEJO_KEY = "iso3-libro-cotejo";

/*  SE SUBIERON MOVIMIENTOS A ZOHO Y NO EN LA APP.  [10-nov-2026]

    Fran: «no quiero agregar nada; si hay diferencias significa que no han
    trabajado en la app y están subiendo movimientos a Zoho y no a la app. Si
    eso pasa, que salga un cuadro que diga: SE SUBIERON MOVIMIENTOS A ZOHO Y NO
    EN LA APP, LA INFORMACIÓN NO ESTÁ ACTUALIZADA».

    Le dije que podíamos hacer un cron que copiara los movimientos de Zoho al
    libro y dijo que no, y tiene razón. Ese cron habría tapado el problema de
    verdad --que el equipo no está capturando aquí-- y lo habría tapado bien:
    la pantalla se vería al día para siempre y nadie volvería a usar la app.
    Lo que hace falta no es rellenar el hueco, es que el hueco se vea.

    QUÉ SE MIDIÓ ESE DÍA. Zoho traía gastos capturados hasta el 9-nov, y se
    capturan al día (los del 2-nov se crearon el 3-nov; los del 9-nov, el
    9-nov). `iso3-operaciones` terminaba el 6-nov y no se había vuelto a
    escribir desde la importación del Excel de Jesús. O sea: sí están
    capturando, pero en Zoho, y la app llevaba tres días atrás.

    EL NÚMERO LO CALCULA `libro-cotejo`, NO ESTA PANTALLA. Dos corridas al día
    (6:20 am y 3:20 pm) comparan las ~28 cuentas de Zoho contra el libro y
    dejan el resultado en `iso3-libro-cotejo`. Aquí solo se pinta: contar
    movimientos desde el navegador serían 50 llamadas a Zoho cada vez que
    alguien abre Tesorería, y ese tope lo comparten esta app, IS-PMT y los
    crons.

    CUANDO ESTÁ AL DÍA TAMBIÉN SE DICE, en una línea delgada. Un vigilante que
    no se ve cuando todo está bien no se distingue de uno que está apagado, y
    el día que de verdad haga falta nadie va a saber si creerle. */
function AvisoCotejo() {
  const [c, setC] = useState(undefined);        // undefined = cargando, null = nunca ha corrido
  const [rev, setRev] = useState(false);
  const [err, setErr] = useState("");

  const leer = async () => {
    try {
      const r = await window.storage?.get(COTEJO_KEY);
      setC(r?.value ? JSON.parse(r.value) : null);
    } catch (e) { setC(null); }
  };
  useEffect(() => { leer(); }, []);

  const revisar = async () => {
    setRev(true); setErr("");
    try { await window.sincronizar("libro-cotejo"); await leer(); }
    catch (e) { setErr(String(e?.message || e)); }
    finally { setRev(false); }
  };

  if (c === undefined) return null;

  const btn = (
    <button onClick={revisar} disabled={rev}
      className="px-2 py-1 text-xs rounded border border-current underline-offset-2 hover:underline disabled:opacity-50">
      {rev ? "revisando Zoho…" : "Volver a revisar"}
    </button>
  );

  if (c === null) return (
    <div className="px-3 py-2 rounded text-xs border border-stone-300 bg-stone-50 text-stone-600 flex items-center gap-3">
      <span>Todavía no se ha cotejado el libro contra Zoho.</span>{btn}
      {err && <span className="text-red-700">{err}</span>}
    </div>
  );

  const r = c.resumen || {};
  const atrasadas = (c.cuentas || []).filter((x) => x.atrasada);

  if (!c.desactualizado) return (
    <div className="px-3 py-2 rounded text-xs border border-teal-300 bg-teal-50 text-teal-900 flex flex-wrap items-center gap-3">
      <span>✓ El libro cuadra con Zoho en {c.ym}: {r.cuentas} cuenta(s) revisadas, ningún movimiento de más en Zoho.</span>
      <span className="text-teal-700">revisado {String(c.generado || "").slice(0, 16).replace("T", " ")}</span>
      {btn}
      {err && <span className="text-red-700">{err}</span>}
    </div>
  );

  return (
    <div className="rounded border-2 border-red-500 bg-red-50 text-red-900 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="font-bold text-sm leading-snug">
          SE SUBIERON MOVIMIENTOS A ZOHO Y NO EN LA APP<br />
          LA INFORMACIÓN NO ESTÁ ACTUALIZADA
        </div>
        {btn}
      </div>
      <div className="text-xs mt-2">
        Zoho tiene <b>{r.movimientosFaltantes}</b> movimiento(s) de {c.ym} que el libro no registra,
        en <b>{r.cuentasAtrasadas}</b> cuenta(s).
        {r.ultimaZoho && <> Último movimiento en Zoho: <b>{r.ultimaZoho}</b>.</>}
        {r.ultimaApp ? <> Último en la app: <b>{r.ultimaApp}</b>.</> : <> La app no tiene ninguno este mes.</>}
        {r.diasDeAtraso > 0 && <> Son <b>{r.diasDeAtraso} día(s)</b> de atraso.</>}
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-left text-red-700 border-b border-red-300">
            <th className="py-1 pr-2">Cuenta</th>
            <th className="py-1 pr-2 text-right">En Zoho</th>
            <th className="py-1 pr-2 text-right">En la app</th>
            <th className="py-1 pr-2 text-right">Faltan</th>
            <th className="py-1">Días sin capturar</th>
          </tr></thead>
          <tbody>
            {atrasadas.map((x) => (
              <tr key={x.id} className="border-b border-red-200">
                <td className="py-1 pr-2">{x.cuenta} <span className="text-red-600">· {x.moneda}</span></td>
                <td className="py-1 pr-2 text-right tabular-nums">{x.zoho.n}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{x.app.n}</td>
                <td className="py-1 pr-2 text-right tabular-nums font-bold">{x.faltanEnApp}</td>
                <td className="py-1">{(x.diasSinCapturar || []).join(" · ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-xs mt-2 text-red-700">
        Esto no se corrige solo a propósito: los movimientos se capturan aquí, en «+ Nueva operación»,
        o se suben con el Excel del mes. Cotejado {String(c.generado || "").slice(0, 16).replace("T", " ")}.
      </div>
      {err && <div className="text-xs mt-1 text-red-700">{err}</div>}
    </div>
  );
}

function Tesoreria({ cuentas, saveCuentas, operaciones, saveOperaciones, tcFix, saveTcFix, pedimentos, setAviso }) {
  const [modo, setModo] = useState("resumen"); // resumen | nueva | movimientos
  const [editando, setEditando] = useState(null);

  // PROVEEDORES Y CUENTAS DE GASTO, DE ZOHO.  [7-nov-2026]
  //
  // Fran: «el campo de proveedor debe jalarlo de Zoho cuando empiezas a
  // escribir» y «el campo concepto... que lo jale de los conceptos precargados
  // del catálogo de cuentas contables».
  //
  // Se bajan UNA vez al día y se guardan en adm_kv. Buscar contra una lista en
  // memoria es instantáneo; pedirle a Zoho en cada tecla sería lento y además
  // se come el tope de llamadas que esta app comparte con IS-PMT y los crons.
  // Los dos campos aceptan texto libre: la lista ayuda a escribir el mismo
  // nombre que ya existe, no impide capturar algo nuevo.
  const [cat, setCat] = useState({ proveedores: [], conceptos: [], impuestos: [] });
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const r = await window.storage?.get(CATALOGOS_KEY);
        const v = r?.value ? JSON.parse(r.value) : null;
        if (v?.proveedores?.length && vivo) setCat(v);
        if (v?.fecha === hoy()) return;              // ya se bajó hoy
        const [pv, cc, ix] = await Promise.all([
          traerProveedores(),
          window.zohoBooks({ action: "list_chart_of_accounts", params: { filter_by: "AccountType.Expense", per_page: "200" } }).catch(() => null),
          window.zohoBooks({ action: "list_taxes", params: { per_page: "100" } }).catch(() => null),
        ]);
        const nuevo = {
          fecha: hoy(),
          proveedores: pv,
          conceptos: (cc?.chartofaccounts || []).filter((x) => x.is_active !== false)
            .map((x) => ({ id: x.account_id, nombre: x.account_name, codigo: x.account_code || "" })).filter((x) => x.nombre),
          impuestos: (ix?.taxes || []).filter((x) => x.is_inactive !== true)
            .map((x) => ({ id: x.tax_id, nombre: x.tax_name, pct: +x.tax_percentage || 0 })),
        };
        if (!nuevo.proveedores.length && !nuevo.conceptos.length) return;  // Zoho no contestó: se queda el caché
        if (vivo) setCat(nuevo);
        try { await window.storage?.set(CATALOGOS_KEY, JSON.stringify(nuevo)); } catch {}
      } catch { /* sin catálogo los campos siguen siendo de texto libre */ }
    })();
    return () => { vivo = false; };
  }, []);

  const cta = (id) => cuentas.find((c) => c.id === id);

  /* -------------------------------------------------------------------------
     REFRESCAR LOS SALDOS DE ZOHO, EN UN SOLO LUGAR  [7-nov-2026]

     Fran: «este movimiento prueba de -30.48 USD no modificó el saldo que
     aparece en tesorería en BBVA Dólares, aun cuando le pusimos actualizar».

     Habia dos copias de los saldos y solo una se refrescaba. El panel de
     arriba («Posicion neta») leia Zoho con su propio boton; la lista de
     cuentas de abajo usaba `cuentas`, que se carga UNA vez al abrir la app y
     ya no se volvia a tocar. Asi que despues de registrar un egreso, el panel
     se podia poner al dia y la lista seguia con el numero de antes, o al
     reves, segun donde mirara uno.

     Ahora el refresco vive aqui: lee Zoho, guarda el cache y pisa `cuentas`
     con los saldos nuevos. Un solo boton pone al dia las dos cosas, y se
     dispara solo en cuanto una operacion se registra o se borra en Zoho, que
     es justo cuando el saldo cambio.

     De la app sobreviven `ultimos` y `clave`, que Zoho no tiene.
  ------------------------------------------------------------------------- */
  const cuentasRef = useRef(cuentas);
  cuentasRef.current = cuentas;

  const refrescarBancos = useCallback(async () => {
    const r = await leerBancosZoho();
    // SOLO CUENTAS ACTIVAS EN ZOHO. Una cuenta dada de baja no se le puede
    // ofrecer a nadie para registrar un pago. El panel de arriba si recibe la
    // lista completa, porque avisa de las que quedaron de baja con saldo.
    const vivas = (r.cuentas || []).filter((b) => b.activa !== false);
    if (vivas.length) {
      const porId = new Map((cuentasRef.current || []).map((c) => [String(c.id), c]));
      saveCuentas(vivas.map((b) => ({
        id: String(b.id), nombre: b.nombre, moneda: b.moneda, tipo: b.tipo || "bank",
        saldoZoho: +b.saldo || 0, saldo: +b.saldo || 0, zohoAccountId: String(b.id),
        ultimos: porId.get(String(b.id))?.ultimos || "",
        clave: porId.get(String(b.id))?.clave || "",
      })));
    }
    return r;
  }, [saveCuentas]);

  /* -------------------------------------------------------------------------
     EL SALDO YA NO CUENTA DOS VECES

     El saldo de cada cuenta es el de Zoho. Las operaciones confirmadas que YA
     se registraron alla (traen pagoEnZoho o gastoEnZoho) estan dentro de ese
     numero: restarlas otra vez bajaba la cuenta el doble. El egreso de 30.48
     dolares se habria visto como 60.96.

     Encima solo se suma lo que Zoho todavia no tiene: lo capturado a mano, lo
     planeado y lo que quedo pendiente de factura sin registrar. Eso es
     informacion util —dinero comprometido que la contabilidad no ve aun— y es
     lo unico que la app puede aportar sobre el saldo de Zoho.
  ------------------------------------------------------------------------- */
  const saldos = useMemo(() => {
    const m = {};
    cuentas.forEach((c) => (m[c.id] = c.saldo || 0));
    operaciones.filter((o) => o.estatus === "confirmado" && !yaEnZoho(o)).forEach((o) => {
      const mo = +o.monto || 0;
      if (o.tipo === "ingreso") m[o.cuentaId] = (m[o.cuentaId] || 0) + mo;
      else if (o.tipo === "egreso") m[o.cuentaId] = (m[o.cuentaId] || 0) - mo;
      else if (o.tipo === "traspaso") { m[o.cuentaId] = (m[o.cuentaId] || 0) - mo; m[o.cuentaDestinoId] = (m[o.cuentaDestinoId] || 0) + mo; }
      else if (o.tipo === "cambio") { m[o.cuentaId] = (m[o.cuentaId] || 0) - mo; m[o.cuentaDestinoId] = (m[o.cuentaDestinoId] || 0) + (+o.montoDestino || 0); }
    });
    return m;
  }, [cuentas, operaciones]);

  // Cuantas operaciones confirmadas no han llegado a Zoho. Es lo que explica
  // la diferencia entre el panel de arriba y la lista de abajo.
  const porRegistrar = operaciones.filter((o) => o.estatus === "confirmado" && !yaEnZoho(o)).length;

  const consolidadoUSD = cuentas.reduce((s, c) => s + enUSD(saldos[c.id] || 0, c.moneda, tcFix), 0);

  if (modo === "nueva")
    return <NuevaOperacion {...{ cuentas, tcFix, cat, operaciones, onCancel: () => setModo("resumen"), onSave: (op) => { saveOperaciones([op, ...operaciones]); setModo("movimientos"); setAviso({ t: "ok", m: `Operación registrada (${TIPOS_OP[op.tipo]}).` }); if (yaEnZoho(op)) refrescarBancos().catch(() => {}); } }} />;

  if (editando)
    return <NuevaOperacion {...{ cuentas, tcFix, cat, operaciones, inicial: editando, onCancel: () => setEditando(null), onSave: (op) => { saveOperaciones(operaciones.map((o) => (o.id === op.id ? op : o))); setEditando(null); setModo("movimientos"); setAviso({ t: "ok", m: "Movimiento actualizado." }); if (yaEnZoho(op)) refrescarBancos().catch(() => {}); } }} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Tesorería</h2>
          <p className="text-xs text-stone-500">Operación diaria y flujo. Cada cuenta en su moneda; el total consolida a USD al TC fix.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setModo("resumen")} className={`px-3 py-2 text-xs font-medium rounded ${modo === "resumen" ? "bg-emerald-700 text-white" : "border border-stone-300 text-stone-600"}`}>Resumen</button>
          <button onClick={() => setModo("flujo")} className={`px-3 py-2 text-xs font-medium rounded ${modo === "flujo" ? "bg-emerald-700 text-white" : "border border-stone-300 text-stone-600"}`}>Flujo semanal</button>
          <button onClick={() => setModo("movimientos")} className={`px-3 py-2 text-xs font-medium rounded ${modo === "movimientos" ? "bg-emerald-700 text-white" : "border border-stone-300 text-stone-600"}`}>Movimientos</button>
          <button onClick={() => setModo("libro")} className={`px-3 py-2 text-xs font-medium rounded ${modo === "libro" ? "bg-emerald-700 text-white" : "border border-stone-300 text-stone-600"}`}>Libro de bancos</button>
          <button onClick={() => setModo("nueva")} className="px-3 py-2 bg-teal-700 text-white text-xs font-medium rounded hover:bg-teal-800">+ Nueva operación</button>
        </div>
      </div>

      {/* Va ARRIBA de las cuatro pestañas, no dentro de una: el aviso dice que
          TODO lo que se ve debajo está incompleto, y eso vale igual para el
          resumen, el flujo, los movimientos y el libro. */}
      <AvisoCotejo />

      {modo === "resumen" && <ResumenTesoreria {...{ cuentas, saveCuentas, saldos, consolidadoUSD, tcFix, saveTcFix, refrescarBancos, porRegistrar }} />}
      {modo === "flujo" && <FlujoSemanal {...{ operaciones, cuentas, saldos, consolidadoUSD, tcFix, cta }} />}
      {modo === "movimientos" && <Movimientos {...{ operaciones, saveOperaciones, cuentas, cta, setAviso, onEditar: setEditando, refrescarBancos }} />}
      {modo === "libro" && <LibroBancos {...{ operaciones, saveOperaciones, cuentas, cta, tcFix, setAviso }} />}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Saldos REALES de tesoreria, leidos de Zoho Books.

   Los saldos que la app traia eran semillas capturadas a mano (fechadas
   13-jul-2026) y no se concilian con nada. Zoho es donde administracion
   captura los movimientos hoy, asi que de ahi salen los numeros buenos.
--------------------------------------------------------------------------- */
const BANCOS_KEY = "iso3-bancos-zoho";

// ¿Esta operacion ya vive en Zoho? Si trae el id del pago o del gasto que se
// creo alla, si. Es la unica prueba que vale: el estatus «confirmado» lo pone
// la app y no dice nada de la contabilidad.
const yaEnZoho = (o) => !!(o?.smart?.pagoEnZoho?.pagoId || o?.smart?.gastoEnZoho?.gastoId);

async function leerBancosZoho() {
  // Status.All y no Active: una cuenta dada de baja con saldo es un cabo suelto
  // contable que conviene ver, aunque no cuente en los totales.
  const d = await window.zohoBooks({ action: "list_bank_accounts", params: { filter_by: "Status.All", per_page: "200" } });
  const cuentas = (d.bankaccounts || []).map((b) => ({
    id: b.account_id,
    nombre: b.account_name,
    moneda: b.currency_code,
    tipo: b.account_type,              // bank | cash | credit_card
    banco: b.bank_name || "",
    saldo: +b.balance || 0,
    activa: b.is_active !== false,
    // Vacío en todas las cuentas: no hay feeds bancarios conectados. Por eso el
    // rótulo dice "según Zoho" y no "saldo bancario" — son cifras capturadas y
    // conciliadas por contabilidad, no lo que el banco reporta hoy.
    feed: b.feeds_last_refresh_date || "",
  }));
  // SELLO CON HORA, NO SOLO CON DIA.  [7-nov-2026]
  // Antes se guardaba `fecha` y la pantalla no volvia a preguntarle a Zoho si
  // el cache era de hoy. Eso significaba que registrar un egreso a las 3:08 y
  // mirar el saldo a las 3:10 enseñaba el numero de antes del egreso, sin
  // ningun aviso de que estaba viejo. Con la hora se puede decir «esto se leyo
  // hace 2 minutos» y refrescar cuando ya tiene rato.
  const fecha = hoy();
  const ts = new Date().toISOString();
  try { await window.storage?.set(BANCOS_KEY, JSON.stringify({ fecha, ts, cuentas })); } catch {}
  return { fecha, ts, cuentas };
}

// ¿El sello ya tiene rato? Sin sello se considera viejo: los caches escritos
// antes de este cambio solo traen el dia.
const rancio = (ts, minutos = 10) => {
  const t = Date.parse(ts || "");
  return !t || (Date.now() - t) > minutos * 60000;
};
const haceRato = (ts) => {
  const t = Date.parse(ts || "");
  if (!t) return "";
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `hace ${h} h` : new Date(t).toLocaleDateString("es-MX");
}


// ───────────────────────────────────────────────────────────────────────────
// Ingresos: los pagos RECIBIDOS, leídos de Zoho.
//
// Cada pago dice a qué factura se aplicó, de qué cliente, a qué cuenta entró y
// por qué vía. Antes esto no existía en ninguna pantalla: lo único que había
// eran pagos tecleados a mano proyecto por proyecto, y por eso el cobrado y el
// por cobrar no cuadraban con Zoho.
//
// Lee el blob que escribe la pestaña Proyectos al actualizar de Zoho. No le
// pega a Zoho por su cuenta: son los mismos datos, no tiene caso pedirlos dos
// veces y gastar cuota de la API.
function IngresosZoho({ tcFix }) {
  const [pagos, setPagos] = useState(null);
  const [fecha, setFecha] = useState("");
  const [meses, setMeses] = useState(6);
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await window.storage?.get("iso3-pagos-zoho");
        if (r?.value) { const c = JSON.parse(r.value); setPagos(c.pagos || []); setFecha(c.fecha || ""); }
        else setPagos([]);
      } catch { setPagos([]); }
    })();
  }, []);

  const desde = useMemo(() => {
    const d = new Date(); d.setMonth(d.getMonth() - (meses - 1)); d.setDate(1);
    return d.toISOString().slice(0, 10);
  }, [meses]);

  const enRango = (pagos || []).filter((p) => p.fecha >= desde);
  const qq = q.trim().toLowerCase();
  const filtrados = enRango.filter((p) => !qq ||
    (p.cliente || "").toLowerCase().includes(qq) || (p.ov || "").toLowerCase().includes(qq) ||
    (p.cuenta || "").toLowerCase().includes(qq) || (p.num || "").toLowerCase().includes(qq));

  // Por mes y por moneda. No se suman divisas distintas: cada una su columna.
  const porMes = useMemo(() => {
    const m = {};
    for (const p of filtrados) {
      const k = String(p.fecha).slice(0, 7);
      if (!m[k]) m[k] = { USD: 0, MXN: 0, n: 0 };
      m[k][p.cur === "USD" ? "USD" : "MXN"] += p.monto; m[k].n++;
    }
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtrados]);

  const totUSD = filtrados.filter((p) => p.cur === "USD").reduce((s, p) => s + p.monto, 0);
  const totMXN = filtrados.filter((p) => p.cur !== "USD").reduce((s, p) => s + p.monto, 0);
  const combUSD = tcFix > 0 ? totUSD + totMXN / tcFix : null;

  if (pagos === null) return null;

  return (
    <div className="space-y-2">
      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="px-3 py-2 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-stone-500 font-semibold">Ingresos · pagos recibidos según Zoho</p>
            <p className="text-[10px] text-stone-400">{fecha ? `datos al ${fecha}` : "sin datos"} · se refrescan al dar ↻ Actualizar de Zoho en Proyectos</p>
          </div>
          <div className="flex items-center gap-1.5">
            {[3, 6, 12].map((n) => (
              <button key={n} onClick={() => setMeses(n)}
                className={`px-2 py-1 text-[11px] rounded-full border ${meses === n ? "bg-emerald-600 text-white border-emerald-600" : "bg-white text-stone-600 border-stone-300 hover:border-emerald-400"}`}>
                {n} meses
              </button>
            ))}
          </div>
        </div>

        {!pagos.length ? (
          <p className="px-3 py-4 text-xs text-stone-500">
            Todavía no hay pagos guardados. Ve a <b>Proyectos</b> y dale <b>↻ Actualizar de Zoho</b> — de ahí salen.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 p-3">
              <div className="bg-emerald-50 rounded-lg px-3 py-2">
                <p className="text-[10px] uppercase tracking-widest text-emerald-700">Cobrado en USD</p>
                <p className="text-base font-bold font-mono text-emerald-900">${mx(totUSD)}</p>
              </div>
              <div className="bg-emerald-50 rounded-lg px-3 py-2">
                <p className="text-[10px] uppercase tracking-widest text-emerald-700">Cobrado en MXN</p>
                <p className="text-base font-bold font-mono text-emerald-900">${mx(totMXN)}</p>
              </div>
              <div className="bg-stone-100 rounded-lg px-3 py-2">
                <p className="text-[10px] uppercase tracking-widest text-stone-500">Combinado</p>
                <p className="text-base font-bold font-mono">{combUSD == null ? "—" : `$${mx(combUSD)}`}<span className="text-[10px] font-normal text-stone-500"> USD</span></p>
                <p className="text-[10px] font-mono text-stone-400">{filtrados.length} pago{filtrados.length === 1 ? "" : "s"}</p>
              </div>
            </div>

            <table className="w-full text-sm">
              <thead className="bg-stone-50 border-y border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500">
                <th className="text-left px-3 py-1.5">Mes</th><th className="text-right px-3 py-1.5">USD</th>
                <th className="text-right px-3 py-1.5">MXN</th><th className="text-right px-3 py-1.5">Pagos</th>
              </tr></thead>
              <tbody>
                {porMes.map(([k, v]) => (
                  <tr key={k} className="border-b border-stone-100">
                    <td className="px-3 py-1.5 font-mono text-xs">{k}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{v.USD ? `$${mx(v.USD)}` : "—"}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{v.MXN ? `$${mx(v.MXN)}` : "—"}</td>
                    <td className="px-3 py-1.5 text-right font-mono text-stone-400">{v.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="p-3 border-t border-stone-200">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por cliente, OV, cuenta o folio de pago…"
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded" />
            </div>
            <div className="max-h-[420px] overflow-y-auto border-t border-stone-100">
              <table className="w-full text-xs">
                <tbody>
                  {filtrados.slice(0, 400).map((p, i) => (
                    <tr key={p.num + i} className="border-b border-stone-50">
                      <td className="px-3 py-1.5 font-mono text-stone-500 whitespace-nowrap">{p.fecha}</td>
                      <td className="px-2 py-1.5 font-mono text-stone-400 whitespace-nowrap">{p.num}</td>
                      <td className="px-2 py-1.5">{p.cliente}</td>
                      <td className="px-2 py-1.5 font-mono text-[10px] text-violet-700 whitespace-nowrap">{p.ov || <span className="text-amber-600">sin obra</span>}</td>
                      <td className="px-2 py-1.5 text-[10px] text-stone-500 whitespace-nowrap">{p.modo}</td>
                      <td className="px-2 py-1.5 text-[10px] text-stone-500 whitespace-nowrap">{p.cuenta}</td>
                      <td className="px-3 py-1.5 text-right font-mono font-semibold whitespace-nowrap">${mx(p.monto)} <span className="text-[9px] text-stone-400">{p.cur}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtrados.length > 400 && <p className="px-3 py-2 text-[10px] text-stone-400">Mostrando los 400 más recientes de {filtrados.length}. Usa el buscador para acotar.</p>}
              {!filtrados.length && <p className="px-3 py-3 text-xs text-stone-400">Nada con ese filtro.</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SaldosZoho({ tcFix, recargar, porRegistrar = 0 }) {
  const [z, setZ] = useState(null);
  const [ts, setTs] = useState("");
  const [cargando, setCargando] = useState(false);
  const [err, setErr] = useState("");
  const ref = useRef(false);
  const noConn = typeof window.zohoBooks !== "function";

  // El refresco lo hace Tesorería: asi la lista de cuentas de abajo queda con
  // los mismos numeros. Antes este boton solo se ponia al dia a si mismo.
  const refrescar = async () => {
    if (noConn || ref.current) return;
    ref.current = true; setCargando(true); setErr("");
    try {
      const r = recargar ? await recargar() : await leerBancosZoho();
      setZ(r.cuentas); setTs(r.ts || "");
    } catch (e) { setErr("No se pudieron leer los saldos de Zoho: " + (e.message || e)); }
    ref.current = false; setCargando(false);
  };

  useEffect(() => {
    (async () => {
      let c = null;
      try { const r = await window.storage?.get(BANCOS_KEY); if (r?.value) c = JSON.parse(r.value); } catch {}
      if (c?.cuentas) { setZ(c.cuentas); setTs(c.ts || ""); }
      // Se vuelve a leer si el cache tiene mas de diez minutos. El candado
      // anterior era por DIA: una vez leido en la mañana, el saldo se quedaba
      // congelado hasta el otro dia aunque se registraran egresos en medio.
      if (rancio(c?.ts) && !noConn) refrescar();
    })();
  }, []);

  // ── Tres bloques que NO se mezclan ───────────────────────────────────────
  // El problema de la versión anterior era enseñar la caja sin los pasivos
  // enfrente: se veía medio millón de dólares disponibles y los 9.7 millones
  // de pesos de préstamos no aparecían por ningún lado.
  const vivas   = (z || []).filter((c) => c.activa);
  const efe     = vivas.filter((c) => c.tipo === "bank" || c.tipo === "cash");
  const efeUSD  = efe.filter((c) => c.moneda === "USD");
  const efeMXN  = efe.filter((c) => c.moneda !== "USD");
  const deuda   = vivas.filter((c) => c.tipo === "credit_card");
  // Cuentas dadas de baja que todavía traen saldo: no cuentan, pero se avisan.
  const zombis  = (z || []).filter((c) => !c.activa && Math.abs(c.saldo) > 0.005);

  const sum      = (l) => l.reduce((s, c) => s + c.saldo, 0);
  const sumUSD   = (l) => l.reduce((s, c) => s + enUSD(c.saldo, c.moneda, tcFix), 0);
  const totEfeUSD = sum(efeUSD), totEfeMXN = sum(efeMXN);
  const cajaUSD   = sumUSD(efe), deudaUSD = sumUSD(deuda);
  const netoUSD   = cajaUSD - deudaUSD;
  const ordena    = (l) => [...l].sort((a, b) => Math.abs(b.saldo) - Math.abs(a.saldo));

  const Bloque = ({ titulo, sub, cuentas, rojo }) => (
    <div className={`bg-white border rounded-lg overflow-hidden ${rojo ? "border-red-300" : "border-stone-200"}`}>
      <div className={`px-3 py-2 border-b flex items-baseline justify-between gap-2 ${rojo ? "bg-red-50 border-red-200" : "bg-stone-50 border-stone-200"}`}>
        <p className={`text-[10px] uppercase tracking-widest font-semibold ${rojo ? "text-red-800" : "text-stone-600"}`}>{titulo}</p>
        <p className={`text-sm font-bold font-mono ${rojo ? "text-red-800" : "text-stone-800"}`}>{sub}</p>
      </div>
      <table className="w-full text-sm">
        <tbody>
          {ordena(cuentas).map((c) => (
            <tr key={c.id} className="border-b border-stone-50 last:border-0">
              <td className="px-3 py-1.5">
                {c.nombre}
                {c.tipo === "cash" && <span className="ml-1 text-[10px] text-stone-400">efectivo</span>}
              </td>
              <td className={`px-3 py-1.5 text-right font-mono whitespace-nowrap ${rojo ? "text-red-700" : ""}`}>
                {mx(c.saldo)} <span className="text-[10px] text-stone-400">{c.moneda}</span>
              </td>
            </tr>
          ))}
          {!cuentas.length && <tr><td className="px-3 py-2 text-xs text-stone-400">Sin cuentas.</td></tr>}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Posición neta arriba: es la única cifra que responde "¿cómo estamos?" */}
      <div className="panel-iso rounded-lg p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Posición neta · caja menos deuda</p>
            <p className="text-2xl font-bold font-mono leading-tight">{z ? `$${mx(netoUSD)}` : "—"} <span className="text-sm font-normal text-emerald-100">USD</span></p>
            <p className="text-[11px] font-mono text-emerald-100/90">caja ${mx(cajaUSD)} − deuda ${mx(deudaUSD)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-emerald-100">
              {cargando ? "Leyendo Zoho…" : (ts ? `leído de Zoho ${haceRato(ts)}` : "sin leer todavía")}
            </p>
            <button onClick={refrescar} disabled={cargando || noConn} className="mt-1 px-2.5 py-1 text-[11px] rounded bg-white/15 hover:bg-white/25 border border-white/25 disabled:opacity-40">↻ Actualizar</button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-3">
          <div className="bg-white/10 rounded-lg px-3 py-2">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Efectivo USD</p>
            <p className="text-base font-bold font-mono">${mx(totEfeUSD)}<span className="text-[10px] font-normal text-emerald-100"> USD</span></p>
            <p className="text-[10px] font-mono text-emerald-100/80">{efeUSD.length} cuenta{efeUSD.length === 1 ? "" : "s"}</p>
          </div>
          <div className="bg-white/10 rounded-lg px-3 py-2">
            <p className="text-[10px] uppercase tracking-widest text-emerald-100">Efectivo MXN</p>
            <p className="text-base font-bold font-mono">${mx(totEfeMXN)}<span className="text-[10px] font-normal text-emerald-100"> MXN</span></p>
            <p className="text-[10px] font-mono text-emerald-100/80">{efeMXN.length} cuenta{efeMXN.length === 1 ? "" : "s"} · ${mx(sumUSD(efeMXN))} USD</p>
          </div>
          <div className="bg-red-500/30 ring-1 ring-red-200/50 rounded-lg px-3 py-2">
            <p className="text-[10px] uppercase tracking-widest text-red-50">Deuda</p>
            <p className="text-base font-bold font-mono">${mx(sum(deuda))}<span className="text-[10px] font-normal text-red-100"> MXN</span></p>
            <p className="text-[10px] font-mono text-red-100/90">{deuda.length} cuenta{deuda.length === 1 ? "" : "s"} · ${mx(deudaUSD)} USD</p>
          </div>
        </div>
        <p className="text-[10px] text-emerald-100/80 mt-2">
          Cifras <b>según Zoho</b>, no saldos de banco: ninguna cuenta tiene feed bancario conectado, así que son los montos que contabilidad capturó y concilió. Pueden traer días de retraso. MXN a USD al TC {tcFix || "—"}.
          {porRegistrar > 0 && <> Hay <b>{porRegistrar}</b> movimiento{porRegistrar === 1 ? "" : "s"} confirmado{porRegistrar === 1 ? "" : "s"} en la app que todavía no se registró en Zoho; {porRegistrar === 1 ? "no está" : "no están"} descontado{porRegistrar === 1 ? "" : "s"} de estas cifras.</>}
        </p>
      </div>

      {err && <div className="px-3 py-2 rounded text-sm border bg-amber-50 border-amber-300 text-amber-900">{err}</div>}

      {zombis.length > 0 && (
        <div className="px-3 py-2 rounded border bg-amber-50 border-amber-300">
          <p className="text-xs font-semibold text-amber-900">{zombis.length} cuenta{zombis.length === 1 ? "" : "s"} dada{zombis.length === 1 ? "" : "s"} de baja con saldo — no cuenta{zombis.length === 1 ? "" : "n"} en los totales.</p>
          <p className="text-[11px] text-amber-800 mt-0.5">
            {zombis.map((c) => `${rotuloCuenta(c)}: ${mx(c.saldo)} ${c.moneda}`).join(" · ")}
          </p>
          <p className="text-[10px] text-amber-700 mt-0.5">Una cuenta cerrada con saldo no se vació antes de darla de baja, o el cierre quedó a medias. Vale la pena que finanzas lo revise.</p>
        </div>
      )}

      {z && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <Bloque titulo="Efectivo USD" sub={`$${mx(totEfeUSD)} USD`} cuentas={efeUSD} />
          <Bloque titulo="Efectivo MXN" sub={`$${mx(totEfeMXN)} MXN`} cuentas={efeMXN} />
          <Bloque titulo="Deuda · préstamos y tarjetas" sub={`$${mx(sum(deuda))} MXN`} cuentas={deuda} rojo />
        </div>
      )}
    </div>
  );
}

function ResumenTesoreria({ cuentas, saveCuentas, saldos, consolidadoUSD, tcFix, saveTcFix, refrescarBancos, porRegistrar = 0 }) {

  return (
    <div className="space-y-4">
      {/* Saldos REALES de Zoho — es el numero bueno */}
      <SaldosZoho tcFix={tcFix} recargar={refrescarBancos} porRegistrar={porRegistrar} />
      <IngresosZoho tcFix={tcFix} />

      {/* Saldo de Zoho MAS lo que la app tiene y Zoho todavia no. Lo que ya se
          registro alla no se vuelve a restar: contaba doble. Aqui tambien viven
          los dos datos que la app guarda por su cuenta, terminacion y clave. */}
      <details className="bg-white border border-stone-200 rounded-lg">
        <summary className="px-3 py-2 text-xs font-medium text-stone-600 cursor-pointer">
          ▸ Cuentas, terminación y clave del libro <span className="font-normal text-stone-400">— saldo de Zoho más lo que aún no se registra allá</span>
        </summary>
        <div className="p-3 pt-0">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <div className="md:col-span-2 bg-emerald-700 text-white rounded-lg p-4 flex items-end justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-stone-400">Disponible consolidado</p>
            <p className="text-2xl font-semibold font-mono">${mx(consolidadoUSD)} <span className="text-sm text-stone-400">USD</span></p>
          </div>
          <p className="text-[11px] text-stone-400 font-mono">{cuentas.length} cuentas</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <Lbl>TC fix (Banxico)</Lbl>
          <input type="number" step="0.0001" value={tcFix} onChange={(e) => saveTcFix(+e.target.value || 0)}
            className="w-full px-2 py-1.5 text-sm font-mono bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600" />
          <p className="mt-1 text-[10px] text-stone-400">Convierte los saldos MXN a USD para el total.</p>
        </div>
      </div>

      {/* Cuentas */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="bg-stone-50 border-b border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500">
            <th className="text-left px-3 py-2">Cuenta</th><th className="text-left px-3 py-2">Moneda</th>
            <th className="text-left px-3 py-2" title="Los últimos dígitos que imprime el comprobante del banco. Con esto el campo smart de egresos reconoce de qué cuenta salió el pago.">Últimos 4</th>
            <th className="text-left px-3 py-2" title="Cómo se llama esta cuenta en el libro de bancos de Jesús (por ejemplo BM MXN 01600699136). Es lo que se escribe en la columna CUENTA al exportar.">Clave en el libro</th>
            <th className="text-right px-3 py-2">Saldo</th><th className="text-right px-3 py-2">USD equiv.</th>
          </tr></thead>
          <tbody>
            {cuentas.map((c) => (
              <tr key={c.id} className="border-b border-stone-100">
                <td className="px-3 py-2 font-medium">{c.nombre}</td>
                <td className="px-3 py-2 font-mono text-xs text-stone-500">{c.moneda}</td>
                <td className="px-3 py-2">
                  <input value={c.ultimos || ""} maxLength={4} placeholder="····"
                    onChange={(e) => saveCuentas(cuentas.map((x) => (x.id === c.id ? { ...x, ultimos: e.target.value.replace(/\D/g, "").slice(0, 4) } : x)))}
                    className="w-16 px-1.5 py-0.5 text-xs font-mono border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600" />
                </td>
                <td className="px-3 py-2">
                  <input value={c.clave || ""} placeholder="BM MXN 016006…"
                    onChange={(e) => saveCuentas(cuentas.map((x) => (x.id === c.id ? { ...x, clave: e.target.value } : x)))}
                    className="w-44 px-1.5 py-0.5 text-xs font-mono border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600" />
                </td>
                <td className="px-3 py-2 text-right font-mono">{mx(saldos[c.id] || 0)}</td>
                <td className="px-3 py-2 text-right font-mono text-stone-500">${mx(enUSD(saldos[c.id] || 0, c.moneda, tcFix))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
        </div>
      </details>
      <p className="text-[11px] text-stone-500">
        Las cuentas son <b>las de Zoho</b>: la que escoges en un movimiento es contra la que se registra el pago
        allá. Ya no hay nada que asociar. <b>Últimos 4</b> es lo único que la app guarda por su cuenta — la
        terminación que imprime el comprobante del banco, con la que el campo smart reconoce de dónde salió un pago.
        <b> Clave en el libro</b> es cómo se llama la cuenta en la hoja de Jesús; es lo que sale en la columna CUENTA al exportar.
      </p>
      <p className="text-xs text-stone-500">La proyección semana a semana está en la pestaña <strong>Flujo semanal</strong> y se calcula sobre la libreta interna, no sobre Zoho.</p>
    </div>
  );
}

/* Flujo semanal estilo Excel: semanas expandibles con filtro por cuenta y rango */
/* Periodos: helpers de agregación temporal */
const inicioPeriodo = (date, nivel) => {
  const d = new Date(date); d.setHours(0, 0, 0, 0);
  if (nivel === "semana") { const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); }
  else if (nivel === "mes") d.setDate(1);
  else if (nivel === "trimestre") { d.setMonth(d.getMonth() - (d.getMonth() % 3), 1); }
  else if (nivel === "año") d.setMonth(0, 1);
  return d;
};
const masPeriodo = (date, nivel, n) => {
  const d = new Date(date);
  if (nivel === "semana") d.setDate(d.getDate() + 7 * n);
  else if (nivel === "mes") d.setMonth(d.getMonth() + n);
  else if (nivel === "trimestre") d.setMonth(d.getMonth() + 3 * n);
  else if (nivel === "año") d.setFullYear(d.getFullYear() + n);
  return d;
};
const etiquetaPeriodo = (date, nivel) => {
  const d = new Date(date);
  if (nivel === "semana") { const fin = masPeriodo(d, "semana", 1); fin.setDate(fin.getDate() - 1); const f = (x) => x.toLocaleDateString("es-MX", { day: "numeric", month: "short" }); return `${f(d)} – ${f(fin)}`; }
  if (nivel === "mes") { const s = d.toLocaleDateString("es-MX", { month: "long", year: "numeric" }); return s.charAt(0).toUpperCase() + s.slice(1); }
  if (nivel === "trimestre") return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;
  return `${d.getFullYear()}`;
};
const VENTANA = { semana: 8, mes: 6, trimestre: 4, año: 3 };

function FlujoSemanal({ operaciones, cuentas, saldos, consolidadoUSD, tcFix, cta }) {
  const [ctaF, setCtaF] = useState("todas");
  const [nivel, setNivel] = useState("semana");
  const [ancla, setAncla] = useState(() => inicioPeriodo(new Date(), "semana").toISOString().slice(0, 10));
  const [abierta, setAbierta] = useState(null);

  const perAccount = ctaF !== "todas";
  const monedaVista = perAccount ? (cta(ctaF)?.moneda || "USD") : "USD";
  const inicio = perAccount ? (saldos[ctaF] || 0) : consolidadoUSD;
  const toVista = (monto, moneda) => (perAccount ? monto : enUSD(monto, moneda, tcFix));

  const cambiarNivel = (nv) => { setNivel(nv); setAncla(inicioPeriodo(new Date(ancla + "T00:00:00"), nv).toISOString().slice(0, 10)); setAbierta(null); };
  const mover = (n) => setAncla(masPeriodo(inicioPeriodo(new Date(ancla + "T00:00:00"), nivel), nivel, n).toISOString().slice(0, 10));
  const hoy = () => setAncla(inicioPeriodo(new Date(), nivel).toISOString().slice(0, 10));

  const movimientos = useMemo(() => {
    const out = [];
    const push = (fecha, dir, monto, o) => out.push({ fecha, dir, monto, o });
    operaciones.filter((o) => o.fecha).forEach((o) => {
      if (o.tipo === "ingreso" && (!perAccount || o.cuentaId === ctaF)) push(o.fecha, "entra", toVista(+o.monto || 0, o.moneda), o);
      else if (o.tipo === "egreso" && (!perAccount || o.cuentaId === ctaF)) push(o.fecha, "sale", toVista(+o.monto || 0, o.moneda), o);
      else if ((o.tipo === "traspaso" || o.tipo === "cambio") && perAccount) {
        if (o.cuentaId === ctaF) push(o.fecha, "sale", toVista(+o.monto || 0, o.moneda), o);
        if (o.cuentaDestinoId === ctaF) { const inM = o.tipo === "cambio" ? (+o.montoDestino || 0) : (+o.monto || 0); push(o.fecha, "entra", toVista(inM, cta(o.cuentaDestinoId)?.moneda), o); }
      }
    });
    return out;
  }, [operaciones, ctaF, perAccount, tcFix]);

  const periodos = useMemo(() => {
    const n = VENTANA[nivel];
    const anclaD = inicioPeriodo(new Date(ancla + "T00:00:00"), nivel);
    const ts = (f) => new Date(f + "T00:00:00").getTime();
    const netConfirmado = movimientos.filter((m) => m.o.estatus === "confirmado").reduce((s, m) => s + (m.dir === "entra" ? m.monto : -m.monto), 0);
    const apertura0 = inicio - netConfirmado;
    let carry = apertura0 + movimientos.filter((m) => ts(m.fecha) < anclaD.getTime()).reduce((s, m) => s + (m.dir === "entra" ? m.monto : -m.monto), 0);
    const res = [];
    for (let i = 0; i < n; i++) {
      const pIni = masPeriodo(anclaD, nivel, i), pFin = masPeriodo(anclaD, nivel, i + 1);
      const items = movimientos.filter((m) => ts(m.fecha) >= pIni.getTime() && ts(m.fecha) < pFin.getTime()).sort((a, b) => a.fecha.localeCompare(b.fecha));
      const apertura = carry; let bal = apertura, min = apertura, entra = 0, sale = 0;
      items.forEach((m) => { if (m.dir === "entra") { bal += m.monto; entra += m.monto; } else { bal -= m.monto; sale += m.monto; } if (bal < min) min = bal; });
      carry = bal;
      res.push({ key: pIni.toISOString().slice(0, 10), label: etiquetaPeriodo(pIni, nivel), entra, sale, cierre: bal, bache: min < 0, items });
    }
    return res;
  }, [movimientos, nivel, ancla, inicio]);

  // Movimientos del periodo visible (confirmados + planeados), según cuenta
  const movsPeriodo = useMemo(() => {
    const anclaD = inicioPeriodo(new Date(ancla + "T00:00:00"), nivel);
    const fin = masPeriodo(anclaD, nivel, VENTANA[nivel]);
    const ts = (f) => new Date(f + "T00:00:00").getTime();
    return operaciones
      .filter((o) => o.fecha && ts(o.fecha) >= anclaD.getTime() && ts(o.fecha) < fin.getTime())
      .filter((o) => !perAccount || o.cuentaId === ctaF || o.cuentaDestinoId === ctaF)
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [operaciones, ctaF, perAccount, nivel, ancla]);

  const sel = "px-2 py-1.5 text-xs bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600";
  const anclaLabel = etiquetaPeriodo(inicioPeriodo(new Date(ancla + "T00:00:00"), nivel), nivel);

  return (
    <div className="space-y-3">
      {/* Barra de navegación */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button onClick={() => mover(-1)} className="w-8 h-8 rounded border border-stone-300 text-stone-600 hover:bg-stone-100">‹</button>
          <span className="px-2 min-w-[130px] text-center text-sm font-medium">{anclaLabel}</span>
          <button onClick={() => mover(1)} className="w-8 h-8 rounded border border-stone-300 text-stone-600 hover:bg-stone-100">›</button>
        </div>
        <div className="flex rounded border border-stone-300 overflow-hidden">
          {[["semana", "Semana"], ["mes", "Mes"], ["trimestre", "Trim."], ["año", "Año"]].map(([k, t]) => (
            <button key={k} onClick={() => cambiarNivel(k)} className={`px-2.5 py-1.5 text-xs font-medium ${nivel === k ? "bg-emerald-700 text-white" : "bg-white text-stone-600 hover:bg-stone-50"}`}>{t}</button>
          ))}
        </div>
        <button onClick={hoy} className="px-2.5 py-1.5 text-xs font-medium rounded border border-stone-300 text-stone-600 hover:bg-stone-50">Hoy</button>
        <select className={sel} value={ctaF} onChange={(e) => setCtaF(e.target.value)}>
          <option value="todas">Todas (USD)</option>
          {cuentas.map((c) => <option key={c.id} value={c.id}>{rotuloCuenta(c)}</option>)}
        </select>
        <span className="text-[11px] font-mono text-stone-500 ml-auto">Inicio ${mx(inicio)} {monedaVista}</span>
      </div>

      <div className="space-y-2">
        {periodos.map((w) => {
          const neg = w.cierre < 0;
          const open = abierta === w.key;
          const alerta = neg || w.bache;
          return (
            <div key={w.key} className={`bg-white border rounded-lg ${alerta ? "border-red-300" : "border-stone-200"}`}>
              <button onClick={() => setAbierta(open ? null : w.key)} className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-stone-50">
                <span className="text-stone-400 text-xs">{open ? "▾" : "▸"}</span>
                <div className="flex-1">
                  <p className="text-sm font-medium">{w.label}</p>
                  <p className="text-[11px] font-mono text-stone-500"><span className="text-teal-700">+${mx(w.entra)}</span> · <span className="text-red-600">−${mx(w.sale)}</span>{w.items.length ? "" : " · sin movimientos"}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-widest text-stone-400">Saldo al cierre</p>
                  <p className={`font-mono font-semibold ${neg ? "text-red-600" : "text-stone-900"}`}>{neg ? "⚠ " : ""}${mx(w.cierre)}</p>
                  {!neg && w.bache && <p className="text-[10px] text-red-600">⚠ bache negativo dentro del periodo</p>}
                </div>
              </button>
              {open && w.items.length > 0 && (
                <div className="border-t border-stone-100 px-4 py-2 divide-y divide-stone-50">
                  {w.items.map((it, i) => (
                    <div key={i} className="flex items-center justify-between py-1.5 text-xs">
                      <span className="text-stone-600">
                        {it.o.tipo === "ingreso" || it.o.tipo === "egreso" ? it.o.contraparte : TIPOS_OP[it.o.tipo]}
                        {it.o.categoria && <span className="text-stone-400"> · {it.o.categoria}</span>}
                        <span className="text-stone-400"> · {it.fecha}</span>
                      </span>
                      <span className={`font-mono ${it.dir === "entra" ? "text-teal-700" : "text-red-600"}`}>{it.dir === "entra" ? "+" : "−"}${mx(it.monto)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-stone-400">Muestra movimientos <strong>confirmados y planeados</strong>, reconstruyendo el saldo semana a semana hasta el disponible actual y proyectando hacia adelante. El aviso ⚠ marca si el saldo baja de cero, aunque el periodo cierre en positivo.</p>

      {/* Movimientos del periodo visible */}
      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="px-4 py-2.5 border-b border-stone-200 flex items-baseline justify-between">
          <h3 className="text-sm font-semibold">Movimientos del periodo</h3>
          <span className="text-[11px] font-mono text-stone-500">{movsPeriodo.length} movimiento{movsPeriodo.length === 1 ? "" : "s"}</span>
        </div>
        {movsPeriodo.length === 0 ? (
          <p className="p-6 text-sm text-stone-500">Sin movimientos en el rango mostrado. Usa las flechas para moverte o registra operaciones con fecha en este periodo.</p>
        ) : (
          <div className="divide-y divide-stone-50">
            {movsPeriodo.map((o) => {
              const c = cta(o.cuentaId), cd = o.cuentaDestinoId ? cta(o.cuentaDestinoId) : null;
              const detalle = o.tipo === "ingreso" || o.tipo === "egreso" ? o.contraparte : `${c?.nombre} ${c?.moneda} → ${cd?.nombre} ${cd?.moneda}`;
              return (
                <div key={o.id} className="px-4 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-stone-700 truncate">
                      {detalle}
                      {o.categoria && <span className="text-stone-400"> · {o.categoria}</span>}
                    </p>
                    <p className="text-[10px] font-mono text-stone-400">{o.fecha} · {rotuloCuenta(c)}{o.referencia ? ` · ${o.referencia}` : ""}</p>
                  </div>
                  <div className="text-right whitespace-nowrap">
                    <span className={`font-mono text-sm ${o.tipo === "ingreso" ? "text-teal-700" : o.tipo === "egreso" ? "text-red-600" : "text-stone-600"}`}>
                      {o.tipo === "ingreso" ? "+" : o.tipo === "egreso" ? "−" : ""}{mx(o.monto)} <span className="text-[10px] text-stone-400">{o.moneda}</span>
                    </span>
                    <span className={`block text-[10px] font-medium ${o.estatus === "confirmado" ? "text-teal-700" : "text-amber-700"}`}>{o.estatus === "confirmado" ? "Confirmado" : "Planeado"}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}


/* ---------------------------------------------------------------------------
   CAMPO SMART DE EGRESOS — Tesorería  [7-nov-2026]

   Fran: «para agregar movimientos quiero que haya un campo smart parecido al de
   las importaciones para que puedan jalar las facturas del proveedor y así
   registrar los egresos, que adjunte también el comprobante de pago».

   CÓMO FUNCIONA
   Se sueltan los PDF de las facturas del proveedor y el comprobante del banco
   (PDF o foto). UNA sola llamada a la IA lee todo junto y devuelve el
   proveedor, cada factura con su folio fiscal e importes, y los datos del
   pago. Con eso se llena el formulario y se buscan en Zoho las facturas de
   proveedor abiertas, para empatarlas.

   POR QUÉ LA SUMA MANDA
   Un pago cubre VARIAS facturas: el caso que originó esto fueron cuatro CFDI
   de Eléctrica Dos Hermanos que suman exactamente los $109,525.11 de un SPEI.
   Si la suma no da el monto del comprobante, algo falta o algo sobra, y
   registrarlo así ensucia la contabilidad sin que nadie se entere. La pantalla
   no deja guardar hasta que cuadre, o hasta que alguien escriba por qué no.

   POR QUÉ EL EMPATE NO SE APLICA SOLO
   Zoho NO guarda el UUID del CFDI en la factura de proveedor: se revisaron los
   campos del módulo y no existe ninguno fiscal. El empate va por número de
   factura y por total, que se parecen pero no son únicos. Y el nombre tampoco
   salva: este proveedor es «ELECTRICA DOS HERMANOS» en el CFDI y «ELECTRICA
   DOS HERMANOS HISTORICA» en Zoho. Cada renglón trae su selector a la vista y
   la persona confirma. La IA propone; nadie aplica nada en automático.

   LO QUE ESTO TODAVÍA NO HACE
   No crea el pago en Zoho. Eso es la etapa C y va en su propia función, con su
   propia revisión: es la primera vez que esta app mueve dinero allá.
--------------------------------------------------------------------------- */
const BUCKET_TES = "tesoreria";

// Sube un archivo al bucket privado y devuelve su ruta. El nombre se limpia:
// Storage no acepta acentos ni espacios.
const subirTes = async (file, carpeta) => {
  const limpio = String(file.name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]/g, "_");
  const ruta = `${carpeta}/${Date.now()}-${limpio}`;
  const { error } = await supabase.storage.from(BUCKET_TES).upload(ruta, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw new Error(`No se pudo subir ${file.name}: ${error.message}`);
  return ruta;
};
const limpiaFolio = (x) => String(x || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// LOS PRIMEROS 8 DEL FOLIO FISCAL.  [7-nov-2026]
// Fran: «el número de factura que se da de alta en Zoho hoy es el folio del
// documento, pero queremos que mejor usemos los primeros 8 dígitos del folio
// fiscal que viene en las facturas de los proveedores».
//
// Es mejor llave que el folio del documento: el UUID lo pone el SAT, es único
// en todo México y no se repite entre proveedores. «CL - 822014» sí se puede
// repetir, y de hecho cada proveedor numera como quiere.
//
// El empate acepta LAS DOS formas a propósito: las facturas viejas de Zoho
// están capturadas con el folio del documento y van a seguir ahí años.
const uuid8 = (u) => String(u || "").replace(/[^0-9A-Za-z]/g, "").slice(0, 8).toUpperCase();

// DOS LLAVES, NO UNA.  [7-nov-2026 · corregido]
//
// En Zoho la factura va capturada con el FOLIO DEL DOCUMENTO, y así se queda:
// es lo que Jesús registra hoy. Pero Fran: «ha pasado otras veces que varios
// folios de factura pueden coincidir entre proveedores», así que el folio solo
// no alcanza para identificar una factura con confianza.
//
// Por eso el empate usa DOS llaves: el folio y los primeros 8 del folio fiscal.
// El UUID lo pone el SAT y es único en todo México; el folio lo numera cada
// proveedor a su gusto. Cuando las dos apuntan al mismo renglón, o cuando el
// folio coincide Y el importe también, el empate es seguro. Cuando solo
// coincide una cosa, se marca y lo revisa una persona.
//
// Una factura de proveedor extranjero no trae folio fiscal —el SAT no la
// timbra—, así que ahí solo queda el folio del proveedor y el importe.
const numZoho = (fa) => limpiaFolio(fa?.folio) || uuid8(fa?.uuid);
const nFolio = (x) => { const n = +x; return isFinite(n) ? n : 0; };

// Qué le puede mandar cada archivo a la IA. Un PDF va como documento; una foto
// del comprobante, como imagen. Lo que no sea ninguno de los dos se queda
// fuera en vez de romper la llamada.
const comoIA = (file, b64) => {
  const t = String(file.type || "").toLowerCase();
  if (t === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } };
  if (/^image\/(png|jpe?g|webp)$/.test(t)) return { type: "image", source: { type: "base64", media_type: t === "image/jpg" ? "image/jpeg" : t, data: b64 } };
  return null;
};

function SmartEgreso({ sm, setSm, aplicar, puedeZoho, faltaZoho, modoZoho, sinFactura, esperaFactura, nPendiente, puedeGasto, faltaGasto, concepto }) {
  const inp = "w-full px-2 py-1.5 text-sm bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600";
  const refFac = useRef(null), refComp = useRef(null);
  const [sobreF, setSobreF] = useState(false), [sobreC, setSobreC] = useState(false);

  // Los archivos SE SUMAN, no se reemplazan. Antes cada `onChange` pisaba la
  // lista entera: quien escogía las facturas de una en una acababa con una
  // sola y la pantalla no decía nada. Se descartan los repetidos por nombre y
  // tamaño, que es como se ve un doble clic en el mismo archivo.
  const sumarFacturas = (lista) => setSm((x) => {
    const pdfs = Array.from(lista || []).filter((fl) => fl.type === "application/pdf" || /\.pdf$/i.test(fl.name));
    const ya = new Set(x.archFacturas.map((a) => a.name + ":" + a.size));
    const nuevos = pdfs.filter((fl) => !ya.has(fl.name + ":" + fl.size));
    const noPdf = Array.from(lista || []).length - pdfs.length;
    return { ...x, archFacturas: [...x.archFacturas, ...nuevos], err: noPdf ? `Se ignoraron ${noPdf} archivo(s) que no son PDF.` : null };
  });
  const sumaFact = sm.facturas.reduce((a, x) => a + nFolio(x.total), 0);
  const montoPago = nFolio(sm.pago?.monto);
  const cuadra = sm.facturas.length > 0 && montoPago > 0 && Math.abs(sumaFact - montoPago) < 0.5;
  // La moneda, escrita. Un «$» a secas en México se lee como peso la mitad de
  // las veces y como dólar la otra mitad, y aquí conviven las dos.
  const mon = String(sm.facturas[0]?.moneda || sm.pago?.moneda || "MXN").toUpperCase();

  const leer = async () => {
    if (!sm.archFacturas.length) return setSm((x) => ({ ...x, err: "Sube al menos una factura del proveedor." }));
    setSm((x) => ({ ...x, leyendo: true, err: null }));
    try {
      const content = [];
      for (const fl of sm.archFacturas) { const b = comoIA(fl, await fileToB64(fl)); if (b) content.push(b); }
      let traeComp = false;
      if (sm.archComprobante) { const b = comoIA(sm.archComprobante, await fileToB64(sm.archComprobante)); if (b) { content.push(b); traeComp = true; } }
      content.push({ type: "text", text: `Eres contador en una empresa mexicana. Te paso ${sm.archFacturas.length} factura(s) CFDI de un proveedor${traeComp ? " y, AL FINAL, el comprobante de una transferencia bancaria que las paga" : ""}.

Extrae los datos tal como vienen, sin inventar y sin redondear. Si un dato no aparece, déjalo en "" o en 0.

Responde SOLO JSON compacto, sin markdown:
{"proveedor":{"nombre":"","rfc":""},
 "facturas":[{"folio":"","uuid":"","fecha":"YYYY-MM-DD","subtotal":0,"iva":0,"total":0,"moneda":"MXN"}],
 "pago":{"fecha":"YYYY-MM-DD","monto":0,"moneda":"MXN","bancoOrigen":"","cuentaOrigen":"","beneficiario":"","bancoDestino":"","cuentaDestino":"","referencia":"","claveRastreo":"","folioBanco":""},
 "concepto":""}

- "folio" es el número de la factura que imprime el proveedor (por ejemplo "CL - 822014"), NO el folio fiscal.
- "uuid" es el folio fiscal del SAT, 36 caracteres. Una factura de proveedor EXTRANJERO no lo trae porque el SAT no la timbra: en ese caso deja uuid en "" y NO inventes nada.
- "fecha" de la factura es la de certificación.
- Una factura por cada PDF de factura. ${traeComp ? "El pago sale del comprobante bancario, no de las facturas." : "No hay comprobante: deja \"pago\" en ceros."}
- "concepto": en dos o tres palabras, QUÉ se compró o contrató, leído de los renglones de la factura (por ejemplo "honorarios contables", "material eléctrico", "renta de bodega", "combustible"). Es para clasificar el gasto en la contabilidad.
- Solo el JSON.` });
      const data = await window.aiExtract({ model: "claude-sonnet-5", max_tokens: 4000, messages: [{ role: "user", content }] });
      if (data && (data.error || data.type === "error")) throw new Error("Anthropic: " + (data.error?.message || JSON.stringify(data.error)));
      const txt = (data.content || []).filter((i) => i.type === "text").map((i) => i.text).join("").replace(/```json|```/g, "").trim();
      const r = extraerJSON(txt);
      const facturas = (Array.isArray(r.facturas) ? r.facturas : []).map((x) => ({
        id: uid(), folio: x.folio || "", uuid: x.uuid || "", fecha: x.fecha || "",
        subtotal: nFolio(x.subtotal), iva: nFolio(x.iva), total: nFolio(x.total),
        moneda: x.moneda || "MXN", billId: "", empatePor: "",
      }));
      const prov = r.proveedor?.nombre || "";
      setSm((x) => ({ ...x, leyendo: false, facturas, proveedor: prov, rfc: r.proveedor?.rfc || "", pago: r.pago || {}, concepto: r.concepto || "", bills: [], provs: [], vendorId: "" }));
      aplicar({ proveedor: prov, pago: r.pago || {}, concepto: r.concepto || "", suma: facturas.reduce((a, y) => a + nFolio(y.total), 0) });
    } catch (e) {
      setSm((x) => ({ ...x, leyendo: false, err: e?.message || String(e) }));
    }
  };

  // Las facturas de proveedor ABIERTAS de ese proveedor en Zoho. Primero se
  // busca el proveedor por nombre (el del CFDI casi nunca es idéntico al de
  // Zoho, así que se usan las dos primeras palabras y se deja escoger).
  const buscarZoho = async (idForzado) => {
    setSm((x) => ({ ...x, buscando: true, errZ: null }));
    try {
      const nom = String(sm.proveedor || "").trim();
      if (!nom && !idForzado) throw new Error("Primero lee las facturas: falta el nombre del proveedor.");
      let provs = sm.provs || [];
      if (!provs.length) {
        const clave = nom.split(/\s+/).slice(0, 2).join(" ");
        const c = await window.zohoBooks({ action: "list_contacts", params: { contact_type: "vendor", search_text: clave, filter_by: "Status.All", per_page: "20" } });
        provs = (c?.contacts || []).map((v) => ({ id: v.contact_id, nombre: v.vendor_name || v.contact_name, porPagar: +v.outstanding_payable_amount || 0 }));
        if (!provs.length) throw new Error(`Zoho no tiene ningún proveedor parecido a «${clave}». Revisa el nombre.`);
      }
      const vendorId = idForzado || sm.vendorId || provs[0].id;
      const b = await window.zohoBooks({ action: "list_bills", params: { vendor_id: vendorId, status: "unpaid", per_page: "200" } });
      const bills = (b?.bills || []).map((x) => ({ id: x.bill_id, numero: x.bill_number || "", fecha: x.date || "", total: +x.total || 0, saldo: +x.balance || 0 }));
      setSm((x) => {
        const facturas = x.facturas.map((fa) => {
          // Orden a propósito: el folio fiscal es único, el folio del documento
          // no, y el total menos todavía —dos facturas del mismo día por el
          // mismo importe existen—. Se empata por lo más seguro primero.
          // Se puntea cada candidata con las tres señales y gana la de más
          // peso. El importe no empata por sí solo —dos facturas del mismo día
          // por el mismo monto existen— pero sí confirma a las otras dos.
          const kFol = limpiaFolio(fa.folio), kUui = uuid8(fa.uuid), tot = nFolio(fa.total);
          const marcadas = bills.map((bb) => {
            const n = limpiaFolio(bb.numero);
            const folio = !!kFol && n === kFol;
            const fiscal = !!kUui && (n === kUui || n.includes(kUui));
            const importe = Math.abs(bb.total - tot) < 1;
            return { bb, folio, fiscal, importe, puntos: (fiscal ? 4 : 0) + (folio ? 2 : 0) + (importe ? 1 : 0) };
          }).filter((c) => c.puntos > 0).sort((a, b) => b.puntos - a.puntos);
          const g = marcadas[0];
          if (!g) return { ...fa, billId: "", empatePor: "", seguro: false, ambiguo: false };
          // Seguro = dos señales de acuerdo, o el folio fiscal, que es único.
          const seguro = g.fiscal || (g.folio && g.importe);
          const como = g.fiscal && g.folio ? "folio y folio fiscal"
            : g.fiscal ? "folio fiscal"
            : g.folio && g.importe ? "folio e importe"
            : g.folio ? "solo el folio, el importe NO coincide"
            : "solo el importe";
          // Dos candidatas con el mismo puntaje = justo el choque de folios que
          // Fran describe. Se avisa en vez de escoger a la suerte.
          const ambiguo = marcadas.length > 1 && marcadas[1].puntos === g.puntos;
          return { ...fa, billId: g.bb.id, empatePor: como, seguro: seguro && !ambiguo, ambiguo };
        });
        return { ...x, provs, vendorId, bills, facturas, buscando: false };
      });
    } catch (e) {
      setSm((x) => ({ ...x, buscando: false, errZ: e?.message || String(e) }));
    }
  };

  const setFac = (id, k, v) => setSm((x) => ({ ...x, facturas: x.facturas.map((f) => (f.id === id ? { ...f, [k]: v, ...(k === "billId" ? { empatePor: "a mano" } : {}) } : f)) }));

  return (
    <div className="bg-violet-50 border border-violet-300 rounded-lg p-3 space-y-3">
      <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-800">Campo smart · facturas y comprobante</p>

      <div className="grid md:grid-cols-2 gap-3">
        <div>
          <div onClick={() => refFac.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setSobreF(true); }}
            onDragLeave={() => setSobreF(false)}
            onDrop={(e) => { e.preventDefault(); setSobreF(false); sumarFacturas(e.dataTransfer.files); }}
            className={`cursor-pointer rounded-lg border-2 border-dashed px-3 py-5 text-center transition-colors ${sobreF ? "border-violet-600 bg-violet-100" : "border-violet-400 bg-white/70 hover:bg-violet-100"}`}>
            <p className="text-xs font-semibold text-violet-800">📄 Facturas del proveedor</p>
            <p className="text-[11px] text-stone-500 mt-0.5">Arrastra los PDF o haz clic. Puedes soltarlos de uno en uno: se van sumando.</p>
            <input ref={refFac} type="file" accept="application/pdf" multiple className="hidden"
              onChange={(e) => { sumarFacturas(e.target.files); e.target.value = ""; }} />
          </div>
          {sm.archFacturas.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {sm.archFacturas.map((a, i) => (
                <span key={a.name + i} className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-white border border-violet-300 rounded text-[10px] font-mono text-stone-600">
                  {a.name} <span className="text-stone-400">{kb(a.size)}</span>
                  <button onClick={() => setSm((x) => ({ ...x, archFacturas: x.archFacturas.filter((_, k) => k !== i) }))}
                    className="text-stone-400 hover:text-red-600" title="Quitar">✕</button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div>
          <div onClick={() => refComp.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setSobreC(true); }}
            onDragLeave={() => setSobreC(false)}
            onDrop={(e) => { e.preventDefault(); setSobreC(false); const f0 = e.dataTransfer.files?.[0]; if (f0) setSm((x) => ({ ...x, archComprobante: f0, err: null })); }}
            className={`cursor-pointer rounded-lg border-2 border-dashed px-3 py-5 text-center transition-colors ${sobreC ? "border-violet-600 bg-violet-100" : "border-violet-400 bg-white/70 hover:bg-violet-100"}`}>
            <p className="text-xs font-semibold text-violet-800">🧾 Comprobante de pago</p>
            <p className="text-[11px] text-stone-500 mt-0.5">PDF o foto de la transferencia. Uno solo.</p>
            <input ref={refComp} type="file" accept="application/pdf,image/*" className="hidden"
              onChange={(e) => { const f0 = e.target.files?.[0]; if (f0) setSm((x) => ({ ...x, archComprobante: f0, err: null })); e.target.value = ""; }} />
          </div>
          {sm.archComprobante && (
            <div className="mt-1">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-white border border-violet-300 rounded text-[10px] font-mono text-stone-600">
                {sm.archComprobante.name} <span className="text-stone-400">{kb(sm.archComprobante.size)}</span>
                <button onClick={() => setSm((x) => ({ ...x, archComprobante: null }))} className="text-stone-400 hover:text-red-600" title="Quitar">✕</button>
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <button onClick={leer} disabled={sm.leyendo || !sm.archFacturas.length}
          className="px-3 py-1.5 bg-violet-700 text-white text-xs font-semibold rounded hover:bg-violet-800 disabled:opacity-40">
          {sm.leyendo ? "Leyendo…" : "✨ Leer y llenar"}
        </button>
        {sm.facturas.length > 0 && (
          <button onClick={() => buscarZoho()} disabled={sm.buscando}
            className="px-3 py-1.5 border border-violet-400 text-violet-800 text-xs font-semibold rounded hover:bg-violet-100 disabled:opacity-40">
            {sm.buscando ? "Buscando en Zoho…" : "Buscar las facturas en Zoho"}
          </button>
        )}
      </div>

      {sinFactura && (
        <>
          {esperaFactura ? (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-300 rounded px-2 py-1.5">
              Sin factura todavía: este movimiento se registra como <b>PENDIENTE {nPendiente}</b>. Cuando llegue la
              factura, se edita el movimiento, se carga aquí y el folio pendiente se reemplaza por el número real.
            </p>
          ) : (
            <p className="text-[11px] text-stone-700 bg-stone-100 border border-stone-300 rounded px-2 py-1.5">
              <b>Esto no va a traer factura.</b> El banco no factura sus comisiones ni sus intereses: los cobra. No se
              marca como pendiente —sería un pendiente que nadie puede cerrar— y en Zoho va directo a gasto, con la
              cuenta contable del concepto. En <b>Referencia</b> va el folio del ingreso que lo generó.
            </p>
          )}
          <label className="flex items-start gap-2 text-[11px] text-stone-600">
            <input type="checkbox" className="mt-0.5" checked={!!sm.noFactura || noLleva(concepto)} disabled={noLleva(concepto)}
              onChange={(e) => setSm((x) => ({ ...x, noFactura: e.target.checked }))} />
            <span>Este movimiento no va a tener factura{noLleva(concepto) ? <span className="text-stone-400"> — el concepto «{concepto}» nunca la trae</span> : null}.</span>
          </label>
          <label className={`flex items-start gap-2 text-[11px] rounded px-2 py-1.5 border ${puedeGasto ? "bg-emerald-50 border-emerald-300 text-emerald-900" : "bg-stone-100 border-stone-300 text-stone-500"}`}>
            <input type="checkbox" className="mt-0.5" disabled={!puedeGasto} checked={!!sm.aGasto && !!puedeGasto}
              onChange={(e) => setSm((x) => ({ ...x, aGasto: e.target.checked }))} />
            <span>
              <b>Registrar el gasto en Zoho</b> con la cuenta contable del concepto.
              {puedeGasto
                ? <span className="block text-[10px] opacity-80">Baja el saldo de la cuenta en Zoho y clasifica el importe. No es un pago a proveedor: no hay factura que aplicar.</span>
                : <span className="block text-[10px] text-amber-700">No se puede todavía: {faltaGasto}.</span>}
            </span>
          </label>
        </>
      )}
      {sm.err && <p className="text-[11px] text-red-700">{sm.err}</p>}
      {sm.errZ && <p className="text-[11px] text-red-700">{sm.errZ}</p>}

      {sm.provs?.length > 1 && (
        <div>
          <Lbl>Proveedor en Zoho</Lbl>
          <select className={inp} value={sm.vendorId} onChange={(e) => buscarZoho(e.target.value)}>
            {sm.provs.map((p) => <option key={p.id} value={p.id}>{p.nombre} — debe ${mx(p.porPagar)}</option>)}
          </select>
        </div>
      )}

      {sm.facturas.length > 0 && (
        <div className="overflow-x-auto">
          <p className="text-[11px] text-violet-900 mb-1">
            <b>{sm.proveedor || "(sin proveedor)"}</b>{sm.rfc ? ` · ${sm.rfc}` : ""}
            {sm.provs?.length === 1 && <span className="text-stone-500"> → en Zoho: {sm.provs[0].nombre}</span>}
          </p>
          <table className="w-full text-[11px]">
            <thead className="text-[9px] uppercase tracking-wider text-violet-500">
              <tr><th className="text-left py-0.5">Folio</th><th className="text-left">Fecha</th>
                <th className="text-right">Subtotal</th><th className="text-right">IVA</th><th className="text-right">Total {mon}</th>
                <th className="text-left pl-3">Factura en Zoho</th></tr>
            </thead>
            <tbody>
              {sm.facturas.map((fa) => (
                <tr key={fa.id} className={`border-t border-violet-200 ${fa.billId && !fa.seguro ? "bg-amber-50" : ""}`}>
                  <td className="py-0.5 font-mono text-violet-900">
                    <button onClick={() => navigator.clipboard?.writeText(numZoho(fa))} title="Así va capturada en Zoho. Clic para copiar."
                      className="font-semibold hover:underline">{fa.folio || "—"}</button>
                    {fa.uuid
                      ? <span className="block text-[9px] text-stone-500">fiscal <b className="text-violet-700">{uuid8(fa.uuid)}</b> · {fa.uuid.slice(9)}</span>
                      : <span className="block text-[9px] text-amber-700">extranjera · sin folio fiscal</span>}
                    {fa.moneda && fa.moneda !== "MXN" && <span className="block text-[9px] font-bold text-amber-700">{fa.moneda}</span>}</td>
                  <td className="text-stone-600">{fa.fecha || "—"}</td>
                  <td className="text-right font-mono">{mx(fa.subtotal)}</td>
                  <td className="text-right font-mono">{mx(fa.iva)}</td>
                  <td className="text-right font-mono font-semibold">{mx(fa.total)}</td>
                  <td className="pl-3">
                    {sm.bills.length === 0 ? <span className="text-stone-400">busca en Zoho</span> : (
                      <>
                        <select className="px-1 py-0.5 text-[11px] border border-stone-300 rounded bg-white max-w-[15rem]"
                          value={fa.billId} onChange={(e) => setFac(fa.id, "billId", e.target.value)}>
                          <option value="">— sin empatar —</option>
                          {sm.bills.map((bb) => <option key={bb.id} value={bb.id}>{bb.numero} · {bb.fecha} · ${mx(bb.total)}</option>)}
                        </select>
                        {fa.empatePor && (
                          <span className={`ml-1 text-[9px] ${fa.seguro ? "text-stone-400" : "text-amber-700 font-semibold"}`}>
                            {fa.seguro ? "por " : "⚠ "}{fa.empatePor}{fa.ambiguo ? " · hay más de una candidata igual de parecida" : ""}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {(sm.pago?.bancoOrigen || sm.pago?.claveRastreo || sm.ctaDetectada) && (
            <div className="mt-2 text-[11px] text-stone-600 border-t border-violet-200 pt-1.5">
              Pagado desde <b>{sm.pago?.bancoOrigen || "—"}</b>
              {sm.pago?.cuentaOrigen ? ` ····${String(sm.pago.cuentaOrigen).replace(/\D/g, "").slice(-4)}` : ""}
              {sm.ctaDetectada
                ? <span className="text-emerald-800 font-semibold"> → cuenta {sm.ctaDetectada.nombre} ✓ <span className="font-normal text-stone-400">({sm.ctaDetectada.como})</span></span>
                : <span className="text-amber-700 font-semibold"> → no reconocí la cuenta: escógela abajo. Captura su terminación en Tesorería → Resumen y la próxima sale sola.</span>}
              {sm.pago?.beneficiario ? <span className="block text-stone-500">a {sm.pago.beneficiario}{sm.pago?.cuentaDestino ? ` · ${sm.pago.cuentaDestino}` : ""}</span> : null}
              {sm.pago?.claveRastreo ? <span className="block font-mono text-[10px] text-stone-400">rastreo {sm.pago.claveRastreo}</span> : null}
            </div>
          )}
          <div className={`mt-2 text-[11px] font-medium ${cuadra ? "text-emerald-800" : "text-red-700"}`}>
            Suma de facturas {mon} ${mx(sumaFact)} · comprobante {mon} ${mx(montoPago)}{" "}
            {cuadra ? "· cuadra ✓" : `· NO cuadra, difieren ${mon} $${mx(Math.abs(sumaFact - montoPago))}`}
          </div>
          <label className={`mt-2 flex items-start gap-2 text-[11px] rounded px-2 py-1.5 border ${puedeZoho ? "bg-emerald-50 border-emerald-300 text-emerald-900" : "bg-stone-100 border-stone-300 text-stone-500"}`}>
            <input type="checkbox" className="mt-0.5" disabled={!puedeZoho} checked={!!sm.aZoho && !!puedeZoho}
              onChange={(e) => setSm((x) => ({ ...x, aZoho: e.target.checked }))} />
            <span>
              <b>Aplicar el pago en Zoho</b> y dejar estas facturas en <b>pagadas</b>.
              {puedeZoho
                ? <span className="block text-[10px] opacity-80">Se registra contra la cuenta escogida arriba, con el modo <b>«{modoZoho}»</b>. Si ya existe un pago con la misma clave de rastreo, no se crea otro.</span>
                : <span className="block text-[10px] text-amber-700">No se puede todavía: {faltaZoho}.</span>}
            </span>
          </label>

          {!cuadra && (
            <label className="mt-1 flex items-start gap-2 text-[11px] text-stone-700">
              <input type="checkbox" className="mt-0.5" checked={!!sm.forzar} onChange={(e) => setSm((x) => ({ ...x, forzar: e.target.checked }))} />
              <span>Registrar de todos modos. Escribe abajo, en la nota, por qué no cuadra — queda guardado con el movimiento.</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

function NuevaOperacion({ cuentas, tcFix, onCancel, onSave, inicial, cat = { proveedores: [], conceptos: [], impuestos: [] }, operaciones = [] }) {
  const [tipo, setTipo] = useState(inicial?.tipo || "egreso");
  const [f, setF] = useState(inicial
    ? { fecha: inicial.fecha || hoy(), cuentaId: inicial.cuentaId || cuentas[0]?.id || "", cuentaDestinoId: inicial.cuentaDestinoId || "", contraparte: inicial.contraparte || "", categoria: inicial.categoria || "", monto: inicial.monto ?? "", montoDestino: inicial.montoDestino ?? "", tc: inicial.tc || tcFix, estatus: inicial.estatus || "confirmado", referencia: inicial.referencia || "", comprobante: inicial.comprobante || "", nota: inicial.nota || "", formaPago: inicial.formaPago || "", concepto: inicial.concepto || "", taxId: inicial.taxId || "", ivaIncluido: inicial.ivaIncluido !== false, ocOv: inicial.ocOv || "" }
    : { fecha: hoy(), cuentaId: cuentas[0]?.id || "", cuentaDestinoId: "", contraparte: "", categoria: "", monto: "", montoDestino: "", tc: tcFix, estatus: "confirmado", referencia: "", comprobante: "", nota: "", formaPago: "", concepto: "", taxId: "", ivaIncluido: true, ocOv: "" });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const inp = "w-full px-2 py-1.5 text-sm bg-white border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-teal-600";
  const monedaDe = (id) => cuentas.find((c) => c.id === id)?.moneda || "";
  // Arriba del todo a propósito: `puedeZoho` lo lee y antes se declaraba hasta
  // el final. Un `const` leído antes de su línea no es undefined, truena —
  // «Cannot access before initialization»— y se llevó la app entera al montar.
  const editando = !!inicial;

  // Campo smart (solo egresos nuevos). Vive aquí, no dentro del componente,
  // porque al guardar hay que subir los archivos y colgarle las facturas a la
  // operación.  [7-nov-2026]
  const [sm, setSm] = useState({ archFacturas: [], archComprobante: null, facturas: [], proveedor: "", rfc: "", pago: {}, bills: [], provs: [], vendorId: "", leyendo: false, buscando: false, err: null, errZ: null, forzar: false });
  const [guardando, setGuardando] = useState(false);
  const [errGuardar, setErrGuardar] = useState(null);

  // Lo que la IA leyó se vuelca al formulario. No se pisa lo que ya tenga algo
  // escrito a mano: el campo smart ayuda, no manda.
  // Lo que la IA leyó de la factura, pegado al nombre de cuenta contable que
  // más se le parezca. Si ninguna empata, se deja el texto tal cual: el campo
  // acepta lo que sea y alguien lo corrige al revisarlo.
  const conceptoDeZoho = (txt) => {
    const t = String(txt || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!t) return "";
    const pal = t.split(/[^a-z0-9]+/).filter((w) => w.length > 3);
    let mejor = null, mejorN = 0;
    for (const c of (cat.conceptos || [])) {
      const n = String(c.nombre).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const puntos = pal.reduce((a, w) => a + (n.includes(w) ? 1 : 0), 0);
      if (puntos > mejorN) { mejorN = puntos; mejor = c; }
    }
    return mejor ? mejor.nombre : txt;
  };

  const aplicar = ({ proveedor, pago, concepto, suma }) => {
    // De dónde salió el dinero. El comprobante trae banco y terminación.
    const hallada = cuentaDelPago(pago, cuentas);
    setSm((x) => ({ ...x, ctaDetectada: hallada ? { nombre: `${hallada.cuenta.nombre} ${hallada.cuenta.moneda}`, como: hallada.como } : null }));
    setF((s) => ({
      ...s,
      contraparte: s.contraparte || proveedor || "",
      fecha: pago?.fecha || s.fecha,
      monto: s.monto || (pago?.monto ? String(pago.monto) : (suma ? String(suma) : "")),
      referencia: s.referencia || pago?.claveRastreo || pago?.referencia || "",
      // Un pago de factura por SPEI, en el idioma del libro de bancos.
      categoria: s.categoria || "EGRESO",
      formaPago: s.formaPago || "TRANSFERENCIA",
      concepto: s.concepto || conceptoDeZoho(concepto),
      cuentaId: hallada ? hallada.cuenta.id : s.cuentaId,
    }));
  };

  // PENDIENTE N — un pago sin factura todavía.  [7-nov-2026]
  //
  // Fran: «si no hay factura se crea el movimiento y en vez de casar con la
  // factura se escribe PENDIENTE en Zoho y un número consecutivo».
  //
  // El consecutivo sale de los movimientos que ya existen, no de un contador
  // guardado aparte: un contador se desincroniza en cuanto alguien borra un
  // renglón o se restaura un respaldo, y entonces hay dos PENDIENTE 7.
  const nPendiente = 1 + (operaciones || []).reduce((n, o) => Math.max(n, Number(String(o.pendiente || "").replace(/\D/g, "")) || 0), 0);
  const sinFactura = tipo === "egreso" && !sm.facturas.length;
  // Un cargo bancario no espera factura: ni se marca pendiente ni se le
  // reserva folio. `sm.noFactura` deja marcarlo a mano para los casos que la
  // lista de conceptos no alcanza a cubrir.
  const noEsperaFactura = sinFactura && (noLleva(f.concepto) || !!sm.noFactura);
  const esperaFactura = sinFactura && !noEsperaFactura;

  // El IVA del 16% es el caso normal de un gasto en México, así que viene
  // puesto. Se cambia a 8%, a 0% o a sin impuesto cuando toque —intereses y
  // nómina no llevan—, pero el que se olvida es el 16%, no los otros.
  const iva16 = (cat.impuestos || []).find((t) => Math.round(t.pct) === 16);
  useEffect(() => { if (!f.taxId && iva16 && !inicial) setF((x) => (x.taxId ? x : { ...x, taxId: iva16.id })); }, [iva16?.id]);

  const sumaFact = sm.facturas.reduce((a, x) => a + (+x.total || 0), 0);
  const cuadraSmart = sm.facturas.length === 0 || Math.abs(sumaFact - (+f.monto || 0)) < 0.5;
  const bloqueado = !cuadraSmart && !sm.forzar;

  // ¿Se puede aplicar el pago en Zoho? Cada condicion que falta se dice con su
  // nombre: una casilla gris sin explicacion obliga a adivinar.  [7-nov-2026]
  const ctaApp = cuentas.find((c) => c.id === f.cuentaId);
  const rastreo = sm.pago?.claveRastreo || f.referencia || "";
  // El contacto de Zoho detras del nombre escrito, si lo hay.
  const provZoho = useMemo(() => {
    const k = claveProv(f.contraparte);
    return k ? (cat.proveedores || []).find((v) => claveProv(v.nombre) === k) || null : null;
  }, [f.contraparte, cat.proveedores]);

  /* -------------------------------------------------------------------------
     LA ORDEN DE COMPRA, SOLA  [7-nov-2026]

     Fran: «cuando damos de alta un nuevo movimiento, la casilla de OC / OVTA
     es donde, si existe en Zoho una orden de compra, ahí pone en automático la
     orden de compra».

     Es la columna OC / OVTA del libro de bancos, la que amarra un pago con lo
     que se ordenó. Hoy se escribe a mano o se deja en blanco, y en blanco no
     sirve para nada: nadie puede cruzar el pago contra la orden después.

     En cuanto el proveedor amarra con un contacto de Zoho se le piden SUS
     órdenes de compra. Si tiene una sola, se pone; si tiene varias se ofrecen
     en la lista con fecha e importe, porque adivinar cuál de cuatro sería
     peor que no poner nada. Un proveedor de servicios normalmente no tiene
     ninguna —KCA Consulting, por ejemplo— y entonces el campo se queda libre.
  ------------------------------------------------------------------------- */
  const [ordenes, setOrdenes] = useState([]);
  const [buscandoOC, setBuscandoOC] = useState(false);
  useEffect(() => {
    const vid = provZoho?.id;
    if (!vid || tipo !== "egreso" || typeof window.zohoBooks !== "function") { setOrdenes([]); return; }
    let vivo = true;
    setBuscandoOC(true);
    (async () => {
      try {
        const r = await window.zohoBooks({ action: "list_purchase_orders", params: { vendor_id: vid, per_page: "50", sort_column: "date" } });
        const lista = (r?.purchaseorders || []).map((x) => ({
          numero: x.purchaseorder_number || "", fecha: x.date || "", total: +x.total || 0, estado: x.status || "",
        })).filter((x) => x.numero);
        if (!vivo) return;
        setOrdenes(lista);
        // Una sola: se pone. Varias: que escoja, pero sin pisar lo escrito.
        if (lista.length === 1) setF((x) => (x.ocOv ? x : { ...x, ocOv: lista[0].numero }));
      } catch { if (vivo) setOrdenes([]); }
      finally { if (vivo) setBuscandoOC(false); }
    })();
    return () => { vivo = false; };
  }, [provZoho?.id, tipo]);

  const faltaZoho = !sm.vendorId ? "primero busca las facturas en Zoho"
    : sm.facturas.some((x) => !x.billId) ? "falta amarrar alguna factura"
    : !cuadraSmart ? "la suma de las facturas no cuadra con el monto"
    : !ctaApp?.zohoAccountId ? `la cuenta ${ctaApp?.nombre || ""} no tiene asignada su cuenta de Zoho — se pone en Tesorería → Resumen`
    : !rastreo ? "falta la clave de rastreo: es lo que evita registrar el pago dos veces"
    : "";
  const puedeZoho = tipo === "egreso" && sm.facturas.length > 0 && !faltaZoho;

  // EL EGRESO SIN FACTURA TAMBIÉN VA A ZOHO.  [7-nov-2026]
  // Una comisión bancaria no tiene factura que pagar, pero sí salió del banco
  // y sí tiene cuenta contable. En Zoho eso es un GASTO. Mismas condiciones
  // explicadas con su nombre, nunca una casilla gris sin motivo.
  const conceptoZoho = (cat.conceptos || []).find((c) => String(c.nombre).toLowerCase() === String(f.concepto || "").trim().toLowerCase());
  const faltaGasto = !sinFactura ? ""
    : !ctaApp?.zohoAccountId ? "la cuenta no es una cuenta de Zoho"
    : !conceptoZoho ? "el concepto tiene que ser una de las cuentas contables de Zoho (escógelo de la lista)"
    : !(+f.monto > 0) ? "falta el importe"
    : !f.referencia ? "falta una referencia: es lo que evita registrarlo dos veces"
    : "";
  const puedeGasto = sinFactura && !faltaGasto;

  // Sube un archivo al bucket privado y devuelve su ruta. El nombre se limpia:
  // Storage no acepta acentos ni espacios y un error ahí aborta el guardado
  // completo justo cuando ya se habían subido los otros.
  const subir = async (file, carpeta) => {
    const limpio = String(file.name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]/g, "_");
    const ruta = `${carpeta}/${Date.now()}-${limpio}`;
    const { error } = await supabase.storage.from(BUCKET_TES).upload(ruta, file, { contentType: file.type || undefined, upsert: false });
    if (error) throw new Error(`No se pudo subir ${file.name}: ${error.message}`);
    return ruta;
  };

  const guardar = async () => {
    if (!f.monto || !f.cuentaId || guardando || bloqueado) return;
    if ((tipo === "traspaso" || tipo === "cambio") && !f.cuentaDestinoId) return;
    setGuardando(true); setErrGuardar(null);
    try {
      const id = inicial?.id || uid();
      const moneda = monedaDe(f.cuentaId);
      const op = { id, tipo, fecha: f.fecha, cuentaId: f.cuentaId, monto: +f.monto || 0, moneda, estatus: f.estatus, referencia: f.referencia, comprobante: f.comprobante, nota: f.nota };
      // La clasificación y la forma de pago van en TODOS los tipos: el libro de
      // bancos también clasifica traspasos y cambios de divisa.
      op.categoria = f.categoria; op.formaPago = f.formaPago; op.concepto = f.concepto;
      op.taxId = f.taxId; op.ivaIncluido = !!f.ivaIncluido;
      // Sin factura, el movimiento se queda con su folio de pendiente. Cuando
      // la factura llegue, se edita el movimiento, se carga en el campo smart
      // y este folio desaparece.
      if (esperaFactura) op.pendiente = inicial?.pendiente || `PENDIENTE ${nPendiente}`;
      else if (noEsperaFactura) { op.pendiente = ""; op.sinFacturaEsperada = true; }
      if (tipo === "ingreso" || tipo === "egreso") { op.contraparte = f.contraparte; op.ocOv = f.ocOv || ""; }
      if (tipo === "traspaso") { op.cuentaDestinoId = f.cuentaDestinoId; }
      if (tipo === "cambio") { op.cuentaDestinoId = f.cuentaDestinoId; op.tc = +f.tc || tcFix; op.montoDestino = +f.montoDestino || (monedaDe(f.cuentaId) === "MXN" ? (+f.monto || 0) / (+f.tc || tcFix) : (+f.monto || 0) * (+f.tc || tcFix)); }

      // EL ORDEN IMPORTA. Primero Zoho, que es el paso que no se puede
      // deshacer, y que es idempotente por la clave de rastreo: si algo falla
      // despues y se vuelve a intentar, devuelve el pago que ya existia en vez
      // de crear otro. Al reves —archivos primero— un error de Zoho dejaria
      // archivos huerfanos cada reintento.
      let resZoho = null;
      if (sm.aZoho && puedeZoho) {
        resZoho = await window.pagoProveedor({
          vendorId: sm.vendorId, cuentaZohoId: ctaApp.zohoAccountId,
          fecha: f.fecha, monto: +f.monto || 0, moneda: monedaDe(f.cuentaId), tc: +f.tc || tcFix,
          referencia: rastreo, modoPago: modoZohoDe(f.formaPago),
          nota: `${f.contraparte || ""} · ${sm.facturas.map((x) => x.folio).filter(Boolean).join(", ")}`.slice(0, 480),
          facturas: sm.facturas.map((x) => ({ billId: x.billId, monto: +x.total || 0 })),
        });
      }

      // Egreso sin factura: se registra como GASTO en Zoho, con su cuenta
      // contable y la referencia del movimiento (el folio PENDIENTE mientras
      // la factura no llegue).
      let resGasto = null;
      if (sm.aGasto && puedeGasto) {
        resGasto = await window.gastoZoho({
          conceptoId: conceptoZoho.id, concepto: conceptoZoho.nombre,
          cuentaZohoId: ctaApp.zohoAccountId, fecha: f.fecha, monto: +f.monto || 0,
          referencia: f.referencia, proveedor: f.contraparte, nota: f.nota,
          // El proveedor va en SU CAMPO de Zoho, no escondido en la nota.
          // El campo es un datalist y un datalist solo da el nombre, asi que
          // el id se busca aqui contra el catalogo que ya se bajo.
          vendorId: provZoho?.id || "",
          taxId: f.taxId, impuestoIncluido: !!f.ivaIncluido,
        });
      }

      if (sm.facturas.length || sm.archComprobante || resGasto) {
        const carpeta = `egresos/${String(f.fecha || hoy()).slice(0, 4)}/${id}`;
        const rutasFac = [];
        for (const fl of sm.archFacturas) rutasFac.push({ nombre: fl.name, ruta: await subir(fl, carpeta) });
        const rutaComp = sm.archComprobante ? { nombre: sm.archComprobante.name, ruta: await subir(sm.archComprobante, carpeta) } : null;
        op.smart = {
          proveedor: sm.proveedor, rfc: sm.rfc, vendorId: sm.vendorId,
          zohoProveedor: (sm.provs || []).find((p) => p.id === sm.vendorId)?.nombre || "",
          facturas: sm.facturas.map((x) => ({
            folio: x.folio, uuid: x.uuid, fecha: x.fecha, subtotal: x.subtotal, iva: x.iva, total: x.total,
            billId: x.billId || "", billNumero: (sm.bills.find((b) => b.id === x.billId) || {}).numero || "", empatePor: x.empatePor || "",
          })),
          pago: sm.pago || {},
          archivos: rutasFac, comprobanteArchivo: rutaComp,
          // Queda escrito si se registró sin cuadrar: dentro de un mes nadie se
          // acuerda, y el renglón descuadrado seguirá ahí.
          descuadrado: !cuadraSmart ? { suma: sumaFact, pago: +f.monto || 0 } : null,
          // El pago en Zoho, si se aplicó. `yaExistia` quiere decir que ese
          // pago ya estaba registrado con la misma clave de rastreo y no se
          // creó uno nuevo.
          pagoEnZoho: resZoho ? { pagoId: resZoho.pagoId, numero: resZoho.numero, yaExistia: !!resZoho.yaExistia, ts: new Date().toISOString() } : null,
          gastoEnZoho: resGasto ? { gastoId: resGasto.gastoId, referencia: resGasto.referencia, concepto: resGasto.concepto, impuesto: resGasto.impuesto, impuestoIncluido: resGasto.impuestoIncluido, yaExistia: !!resGasto.yaExistia, ts: new Date().toISOString() } : (inicial?.smart?.gastoEnZoho || null),
        };
        if (rutaComp && !op.comprobante) op.comprobante = rutaComp.nombre;
      }
      onSave(op);
    } catch (e) {
      setErrGuardar(e?.message || String(e));
    } finally { setGuardando(false); }
  };

  // El valor viejo de un movimiento ya guardado se conserva en la lista aunque
  // no esté en el catálogo nuevo: si no, al abrirlo a editar se perdería solo.
  const catList = [...TIPO_BANCOS, ...(f.categoria && !TIPO_BANCOS.includes(f.categoria) ? [f.categoria] : [])];
  const pagoList = [...FORMAS_PAGO, ...(f.formaPago && !FORMAS_PAGO.includes(f.formaPago) ? [f.formaPago] : [])];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{editando ? "Editar operación" : "Nueva operación"}</h2>
        <button onClick={onCancel} className="text-xs text-stone-500 hover:text-stone-800">← Volver</button>
      </div>

      {/* Tipo */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {Object.entries(TIPOS_OP).map(([k, v]) => (
          <button key={k} onClick={() => setTipo(k)}
            className={`px-3 py-2 text-xs font-medium rounded border ${tipo === k ? "bg-emerald-700 text-white border-stone-900" : "bg-white text-stone-600 border-stone-300"}`}>{v}</button>
        ))}
      </div>

      {tipo === "egreso" && <SmartEgreso {...{ sm, setSm, aplicar, puedeZoho, faltaZoho, modoZoho: modoZohoDe(f.formaPago), sinFactura, esperaFactura, nPendiente, puedeGasto, faltaGasto, concepto: f.concepto }} />}

      <div className="bg-white border border-stone-200 rounded-lg p-4 grid grid-cols-2 md:grid-cols-3 gap-3">
        <div><Lbl>Fecha</Lbl><input type="date" className={inp} value={f.fecha} onChange={(e) => set("fecha", e.target.value)} /></div>

        <div><Lbl>{tipo === "traspaso" || tipo === "cambio" ? "Cuenta origen" : "Cuenta"}</Lbl>
          <select className={inp} value={f.cuentaId} onChange={(e) => set("cuentaId", e.target.value)}>
            {cuentas.map((c) => <option key={c.id} value={c.id}>{rotuloCuenta(c)}</option>)}
          </select></div>

        {(tipo === "traspaso" || tipo === "cambio") && (
          <div><Lbl>Cuenta destino</Lbl>
            <select className={inp} value={f.cuentaDestinoId} onChange={(e) => set("cuentaDestinoId", e.target.value)}>
              <option value="">—</option>
              {cuentas.filter((c) => c.id !== f.cuentaId && (tipo === "cambio" || c.moneda === monedaDe(f.cuentaId))).map((c) => <option key={c.id} value={c.id}>{rotuloCuenta(c)}</option>)}
            </select></div>
        )}

        {(tipo === "ingreso" || tipo === "egreso") && (
          <>
            <div><Lbl>{tipo === "ingreso" ? "Cliente / proyecto" : "Proveedor"}</Lbl>
              {/* Lista de Zoho, pero texto libre: escribir el mismo nombre que
                  ya existe allá es lo que hace que el pago empate después. */}
              <input className={inp} list="zoho-proveedores" value={f.contraparte} onChange={(e) => set("contraparte", e.target.value)}
                placeholder={cat.proveedores.length ? "escribe y escoge de Zoho…" : ""} />
              <datalist id="zoho-proveedores">{cat.proveedores.map((v) => <option key={v.id} value={v.nombre} />)}</datalist>
              {/* Que se vea ANTES de guardar si el nombre amarra con un
                  contacto de Zoho. Despues ya no hay forma de saberlo sin
                  abrir el gasto allá. */}
              {tipo === "egreso" && f.contraparte.trim() && (
                provZoho
                  ? <p className="mt-1 text-[10px] text-emerald-700">✓ En Zoho: <b>{provZoho.nombre}</b> — se registra en el campo Proveedor.</p>
                  : <p className="mt-1 text-[10px] text-amber-700">Este nombre no está en el catálogo de Zoho. El gasto se registra <b>sin proveedor</b> y el nombre queda en la descripción.</p>
              )}
            </div>

            <div><Lbl>OC / OVTA</Lbl>
              <input className={inp} list="zoho-ordenes" value={f.ocOv} onChange={(e) => set("ocOv", e.target.value)}
                placeholder={tipo === "egreso" ? (buscandoOC ? "buscando órdenes en Zoho…" : ordenes.length ? "escoge la orden de compra…" : "orden de compra, si hay") : "orden de venta, si hay"} />
              <datalist id="zoho-ordenes">
                {ordenes.map((oc) => <option key={oc.numero} value={oc.numero}>{`${oc.fecha} · $${mx(oc.total)}`}</option>)}
              </datalist>
              {tipo === "egreso" && provZoho && !buscandoOC && (
                ordenes.length === 1 && f.ocOv === ordenes[0].numero
                  ? <p className="mt-1 text-[10px] text-emerald-700">Única orden de compra de este proveedor en Zoho — puesta sola.</p>
                  : ordenes.length > 1
                    ? <p className="mt-1 text-[10px] text-stone-500">{ordenes.length} órdenes de compra de este proveedor en Zoho. Escoge cuál.</p>
                    : ordenes.length === 0
                      ? <p className="mt-1 text-[10px] text-stone-400">Este proveedor no tiene órdenes de compra en Zoho.</p>
                      : null
              )}
            </div>
          </>
        )}

        {/* Las dos columnas del libro de bancos de Jesús. Van en los cuatro
            tipos de operación, no solo en ingreso y egreso. */}
        <div><Lbl>Tipo (libro de bancos)</Lbl>
          <select className={inp} value={f.categoria} onChange={(e) => set("categoria", e.target.value)}>
            <option value="">—</option>{catList.map((c) => <option key={c}>{c}</option>)}
          </select></div>
        <div><Lbl>Forma de pago</Lbl>
          <select className={inp} value={f.formaPago} onChange={(e) => set("formaPago", e.target.value)}>
            <option value="">—</option>{pagoList.map((c) => <option key={c}>{c}</option>)}
          </select></div>

        {/* Impuesto: lo que hace que el IVA quede acreditable. */}
        <div><Lbl>Impuesto</Lbl>
          <select className={inp} value={f.taxId} onChange={(e) => set("taxId", e.target.value)}>
            <option value="">Sin impuesto</option>
            {(cat.impuestos || []).map((t) => <option key={t.id} value={t.id}>{t.nombre} · {t.pct}%</option>)}
          </select>
          <label className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-600">
            <input type="checkbox" checked={!!f.ivaIncluido} disabled={!f.taxId}
              onChange={(e) => set("ivaIncluido", e.target.checked)} />
            <span>El monto ya trae el impuesto incluido</span>
          </label>
        </div>

        {/* Concepto: a qué cuenta contable de Zoho se carga. Texto libre con la
            lista real de cuentas de gasto. En modo smart lo propone la factura. */}
        <div className="md:col-span-2"><Lbl>Concepto</Lbl>
          <input className={inp} list="zoho-conceptos" value={f.concepto} onChange={(e) => set("concepto", e.target.value)}
            placeholder={cat.conceptos.length ? `escribe o escoge de las ${cat.conceptos.length} cuentas de gasto de Zoho…` : "qué se compró o contrató"} />
          <datalist id="zoho-conceptos">{cat.conceptos.map((c) => <option key={c.id} value={c.nombre}>{c.codigo}</option>)}</datalist>
        </div>

        <div><Lbl>Monto ({monedaDe(f.cuentaId)})</Lbl><input type="number" step="0.01" className={inp + " font-mono text-right"} value={f.monto} onChange={(e) => set("monto", e.target.value)} /></div>

        {tipo === "cambio" && (
          <>
            <div><Lbl>TC de la operación</Lbl><input type="number" step="0.0001" className={inp + " font-mono text-right"} value={f.tc} onChange={(e) => set("tc", e.target.value)} /></div>
            <div><Lbl>Monto recibido ({monedaDe(f.cuentaDestinoId)})</Lbl><input type="number" step="0.01" className={inp + " font-mono text-right"} value={f.montoDestino} onChange={(e) => set("montoDestino", e.target.value)} placeholder="auto si vacío" /></div>
          </>
        )}


        <div><Lbl>{noEsperaFactura ? "Referencia · folio del ingreso que lo generó" : "Referencia"}</Lbl>
          <input className={inp} list={noEsperaFactura ? "folios-ingresos" : undefined}
            value={f.referencia} onChange={(e) => set("referencia", e.target.value)}
            placeholder={noEsperaFactura ? "el depósito o movimiento que cobró el cargo" : "Factura, SO, PO…"} />
          {noEsperaFactura && (
            <datalist id="folios-ingresos">
              {(operaciones || []).filter((o) => o.tipo === "ingreso" && o.referencia)
                .slice(0, 60).map((o) => <option key={o.id} value={o.referencia}>{o.fecha} · {o.contraparte || ""} · {mx(o.monto)}</option>)}
            </datalist>
          )}
        </div>

        <div className="md:col-span-3">
          <Lbl>Comprobante</Lbl>
          <label className="text-[11px] text-teal-700 cursor-pointer">📎 Adjuntar comprobante
            <input type="file" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) set("comprobante", file.name); }} />
          </label>
          {f.comprobante && <span className="ml-2 text-[11px] font-mono text-stone-500">{f.comprobante}</span>}
        </div>
      </div>

      {errGuardar && <p className="text-[11px] text-red-700">{errGuardar}</p>}
      <div className="flex gap-2 items-center">
        <button onClick={guardar} disabled={!f.monto || !f.cuentaId || guardando || bloqueado}
          title={bloqueado ? "La suma de las facturas no cuadra con el monto. Palomea «registrar de todos modos» si así es." : ""}
          className="px-4 py-2 bg-emerald-700 text-white text-sm font-medium rounded hover:bg-emerald-800 disabled:opacity-40">
          {guardando ? "Guardando…" : editando ? "Guardar cambios" : "Registrar operación"}
        </button>
        <button onClick={onCancel} className="px-4 py-2 border border-stone-300 text-sm rounded">Cancelar</button>
        {bloqueado && <span className="text-[11px] text-red-700">No cuadra con las facturas.</span>}
      </div>
      <p className="text-[11px] text-stone-400">El registro alimenta el flujo. Las facturas y el comprobante quedan guardados en el almacén privado de la app; aplicar el pago en Zoho —y dejar la factura de proveedor en pagada— es el paso que sigue.</p>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   VISOR DE UN MOVIMIENTO  [7-nov-2026]

   Fran: «poder ver ahí un pop up con las previas de la factura, el pago y los
   documentos de cada movimiento».

   Junta en una sola pantalla las tres cosas que hoy viven separadas: lo que
   dice el CFDI, lo que dice el banco y lo que quedó registrado en Zoho. Quien
   revisa un pago tres meses después no tiene que abrir tres sistemas para
   saber si cuadra.

   Los archivos viven en un bucket PRIVADO, así que no tienen URL fija: se pide
   una liga firmada que dura una hora. Si el bucket o el archivo ya no están,
   se dice en vez de dejar un recuadro roto.
--------------------------------------------------------------------------- */
function VisorMovimiento({ op, cuenta, onCerrar }) {
  const sm = op.smart || {};
  const [ligas, setLigas] = useState({});   // ruta -> url firmada | "error"
  const archivos = [
    ...(sm.archivos || []).map((a) => ({ ...a, que: "Factura" })),
    ...(sm.comprobanteArchivo ? [{ ...sm.comprobanteArchivo, que: "Comprobante" }] : []),
    ...(op.complemento?.archivo ? [{ ...op.complemento.archivo, que: "Complemento de pago" }] : []),
  ];

  useEffect(() => {
    let vivo = true;
    (async () => {
      const out = {};
      for (const a of archivos) {
        try {
          const { data, error } = await supabase.storage.from(BUCKET_TES).createSignedUrl(a.ruta, 3600);
          out[a.ruta] = error ? "error" : data?.signedUrl || "error";
        } catch { out[a.ruta] = "error"; }
      }
      if (vivo) setLigas(out);
    })();
    return () => { vivo = false; };
  }, [op.id]);

  const esImagen = (n) => /\.(png|jpe?g|webp|gif)$/i.test(String(n || ""));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 overflow-y-auto" onClick={onCerrar}>
      <div className="bg-white rounded-xl max-w-4xl w-full my-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between px-5 py-3 border-b border-stone-200">
          <div>
            <p className="text-sm font-semibold">{op.contraparte || TIPOS_OP[op.tipo]}</p>
            <p className="text-[11px] text-stone-500">
              {op.fecha} · {rotuloCuenta(cuenta)} · {op.categoria || "—"} · {op.formaPago || "—"}
            </p>
          </div>
          <div className="text-right">
            <p className="text-lg font-mono font-semibold">{op.moneda} ${mx(op.monto)}</p>
            <button onClick={onCerrar} className="text-xs text-stone-500 hover:text-stone-800">Cerrar ✕</button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Facturas */}
          {(sm.facturas || []).length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">Facturas</p>
              <table className="w-full text-[11px]">
                <thead className="text-[9px] uppercase tracking-wider text-stone-400">
                  <tr><th className="text-left py-0.5">Folio</th><th className="text-left">Fecha</th>
                    <th className="text-right">Subtotal</th><th className="text-right">IVA</th><th className="text-right">Total</th>
                    <th className="text-left pl-3">En Zoho</th></tr>
                </thead>
                <tbody>
                  {sm.facturas.map((fa, i) => (
                    <tr key={i} className="border-t border-stone-100">
                      <td className="py-1 font-mono font-semibold">{fa.folio || "—"}
                        {fa.uuid && <span className="block text-[9px] font-normal text-stone-400">{fa.uuid}</span>}</td>
                      <td className="text-stone-600">{fa.fecha || "—"}</td>
                      <td className="text-right font-mono">{mx(fa.subtotal)}</td>
                      <td className="text-right font-mono">{mx(fa.iva)}</td>
                      <td className="text-right font-mono font-semibold">{mx(fa.total)}</td>
                      <td className="pl-3 font-mono text-stone-600">{fa.billNumero || "—"}
                        {fa.empatePor && <span className="block text-[9px] text-stone-400">por {fa.empatePor}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* El pago */}
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">El pago, según el banco</p>
              <dl className="text-[11px] space-y-0.5">
                {[["Banco origen", sm.pago?.bancoOrigen], ["Cuenta origen", sm.pago?.cuentaOrigen],
                  ["Beneficiario", sm.pago?.beneficiario], ["Cuenta destino", sm.pago?.cuentaDestino],
                  ["Clave de rastreo", sm.pago?.claveRastreo], ["Folio del banco", sm.pago?.folioBanco]]
                  .filter(([, v]) => v).map(([k, v]) => (
                    <div key={k} className="flex gap-2"><dt className="text-stone-400 w-32 shrink-0">{k}</dt>
                      <dd className="font-mono text-stone-700 break-all">{v}</dd></div>
                  ))}
              </dl>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">En Zoho</p>
              {sm.pagoEnZoho?.pagoId ? (
                <div className="text-[11px] bg-emerald-50 border border-emerald-300 rounded p-2">
                  <p className="text-emerald-900 font-semibold">Pago #{sm.pagoEnZoho.numero} aplicado</p>
                  <p className="text-emerald-800">Proveedor: {sm.zohoProveedor || sm.proveedor}</p>
                  {sm.pagoEnZoho.yaExistia && <p className="text-amber-700">Ya existía con esa clave de rastreo; no se creó otro.</p>}
                  <p className="text-[9px] font-mono text-stone-400 mt-1">{sm.pagoEnZoho.pagoId}</p>
                </div>
              ) : sm.gastoEnZoho?.gastoId ? (
                <div className="text-[11px] bg-emerald-50 border border-emerald-300 rounded p-2">
                  <p className="text-emerald-900 font-semibold">Gasto registrado · {sm.gastoEnZoho.referencia}</p>
                  <p className="text-emerald-800">Cuenta contable: {sm.gastoEnZoho.concepto || op.concepto}</p>
                  {sm.gastoEnZoho.impuesto && <p className="text-emerald-800">Impuesto: {sm.gastoEnZoho.impuesto}{sm.gastoEnZoho.impuestoIncluido ? " (incluido en el monto)" : ""}</p>}
                  {sm.gastoEnZoho.yaExistia && <p className="text-amber-700">Ya existía con esa referencia; no se creó otro.</p>}
                  <p className="text-[9px] font-mono text-stone-400 mt-1">{sm.gastoEnZoho.gastoId}</p>
                </div>
              ) : (
                <p className="text-[11px] text-stone-500 bg-stone-50 border border-stone-200 rounded p-2">
                  No se registró en Zoho. Este movimiento solo vive en la libreta de la app.
                </p>
              )}
              {sm.descuadrado && (
                <p className="mt-2 text-[11px] text-red-700 bg-red-50 border border-red-300 rounded p-2">
                  Se registró <b>sin cuadrar</b>: las facturas suman ${mx(sm.descuadrado.suma)} y el pago fue ${mx(sm.descuadrado.pago)}.
                </p>
              )}
            </div>
          </div>

          {/* Los documentos */}
          {archivos.length > 0 && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-stone-400 mb-1">Documentos</p>
              <div className="grid md:grid-cols-2 gap-3">
                {archivos.map((a) => {
                  const u = ligas[a.ruta];
                  return (
                    <div key={a.ruta} className="border border-stone-200 rounded overflow-hidden">
                      <div className="flex items-center justify-between px-2 py-1 bg-stone-50 border-b border-stone-200">
                        <span className="text-[10px] font-mono text-stone-600 truncate">{a.que} · {a.nombre}</span>
                        {u && u !== "error" && <a href={u} target="_blank" rel="noreferrer" className="text-[10px] text-teal-700 hover:underline shrink-0 ml-2">Abrir</a>}
                      </div>
                      <div className="h-64 bg-stone-100 flex items-center justify-center">
                        {!u ? <span className="text-[11px] text-stone-400">Cargando…</span>
                          : u === "error" ? <span className="text-[11px] text-red-600 px-3 text-center">No se pudo abrir el archivo. Puede que ya no esté en el almacén.</span>
                          : esImagen(a.nombre) ? <img src={u} alt={a.nombre} className="max-h-full max-w-full object-contain" />
                          : <iframe src={u} title={a.nombre} className="w-full h-full" />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {op.nota && <p className="text-[11px] text-stone-600"><span className="text-stone-400">Nota: </span>{op.nota}</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   LIBRO DE BANCOS EN EXCEL  [7-nov-2026]

   Fran: «agrega un botón para exportar tabla a Excel con formato de Innovación
   Solar, bien armada con colores corporativos» · «el mismo formato aunque más
   bonito».

   Las columnas son LAS MISMAS de la pestaña Concentrado de la hoja de Jesús, en
   el mismo orden y con sus mismas convenciones: egresos en negativo, huecos con
   un guión, el tipo en mayúsculas de su catálogo. Eso no es capricho: si una
   columna se mueve o un hueco va vacío en vez de «-», su hoja deja de cuadrar y
   el estimado de impuestos sale mal sin avisar.

   Lo que sí cambia es la presentación —encabezados, colores, filtros, columnas
   congeladas— y una segunda pestaña con los totales, que su archivo no trae.

   UN TRASPASO SON DOS RENGLONES, como en su hoja: la salida en negativo en la
   cuenta origen y la entrada en positivo en la destino. Un solo renglón dejaría
   el traspaso descuadrado entre bancos.

   ExcelJS se carga del CDN en el momento, no se empaqueta: se usa en un botón
   que casi nadie pica y no tiene por qué pesarle a todos los que abren la app.
--------------------------------------------------------------------------- */
const VERDE_ISO = "FF065F46";      // encabezado
const VERDE_CLARO = "FFD1FAE5";    // totales
const VERDE_CEBRA = "FFF2FBF6";    // renglón alterno
const CDN_EXCELJS = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";

let cargandoExcel = null;
const traerExcelJS = () => {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if (cargandoExcel) return cargandoExcel;
  cargandoExcel = new Promise((ok, mal) => {
    const sc = document.createElement("script");
    sc.src = CDN_EXCELJS;
    sc.onload = () => (window.ExcelJS ? ok(window.ExcelJS) : mal(new Error("ExcelJS no quedó disponible.")));
    sc.onerror = () => mal(new Error("No se pudo descargar ExcelJS. ¿Hay internet?"));
    document.head.appendChild(sc);
  });
  return cargandoExcel;
};

// Nombre corto del banco, como lo escribe Jesús: MIFEL, BBVA, BANREGIO.
const bancoCorto = (nombre) => {
  const n = String(nombre || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  if (n.includes("MIFEL")) return "MIFEL";
  if (n.includes("BBVA")) return "BBVA";
  if (n.includes("BANREGIO")) return "BANREGIO";
  return n.split(/\s+/)[0] || "-";
};

const guion = (v) => { const t = String(v ?? "").trim(); return t === "" ? "-" : t; };

// Un movimiento -> uno o dos renglones del libro.
function renglonesLibro(o, cta) {
  const c = cta(o.cuentaId), cd = o.cuentaDestinoId ? cta(o.cuentaDestinoId) : null;
  const facturas = (o.smart?.facturas || []).map((f) => f.folio).filter(Boolean).join(", ");
  const base = {
    fecha: o.fecha || "",
    tipo: guion(o.categoria),
    formaPago: guion(o.formaPago),
    nombre: guion(o.contraparte || o.concepto),
    ocOv: guion(o.ocOv),
    factura: guion(facturas || o.pendiente || o.facturaTexto),
    complemento: guion(o.complemento?.numero),
    referencia: guion(o.referencia),
  };
  const uno = (cuenta, monto, nombre) => ({
    ...base,
    moneda: cuenta?.moneda || o.moneda || "-",
    banco: bancoCorto(cuenta?.nombre),
    cuenta: guion(cuenta?.clave || cuenta?.nombre),
    monto,
    nombre: nombre || base.nombre,
  });

  if (o.tipo === "traspaso" || o.tipo === "cambio") {
    const etiqueta = o.tipo === "cambio" ? "CAMBIO DE DIVISAS" : "TRASPASO ENTRE CUENTAS";
    return [
      uno(c, -Math.abs(+o.monto || 0), `${etiqueta} · SALE DE ${bancoCorto(c?.nombre)}`),
      uno(cd, Math.abs(+(o.montoDestino ?? o.monto) || 0), `${etiqueta} · ENTRA A ${bancoCorto(cd?.nombre)}`),
    ];
  }
  const signo = o.tipo === "egreso" ? -1 : 1;
  return [uno(c, signo * Math.abs(+o.monto || 0))];
}

async function exportarLibroBancos(rows, cta) {
  const ExcelJS = await traerExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "AdminAppISO · Innovación Solar";
  wb.created = new Date();

  const COLS = [
    { h: "FECHA", k: "fecha", w: 12 }, { h: "TIPO", k: "tipo", w: 22 },
    { h: "MONEDA", k: "moneda", w: 9 }, { h: "FORMA PAGO", k: "formaPago", w: 17 },
    { h: "BANCO", k: "banco", w: 12 }, { h: "CUENTA", k: "cuenta", w: 24 },
    { h: "MONTO", k: "monto", w: 15 }, { h: "NOMBRE", k: "nombre", w: 40 },
    { h: "OC / OVTA", k: "ocOv", w: 14 }, { h: "FACTURA", k: "factura", w: 18 },
    { h: "COMPLEMENTO", k: "complemento", w: 15 }, { h: "REFERENCIA", k: "referencia", w: 22 },
  ];

  const ws = wb.addWorksheet("Concentrado", { views: [{ state: "frozen", ySplit: 4 }] });
  ws.columns = COLS.map((c) => ({ key: c.k, width: c.w }));

  // Encabezado de la casa
  ws.mergeCells(1, 1, 1, COLS.length);
  const t = ws.getCell(1, 1);
  t.value = "INNOVACIÓN SOLAR · LIBRO DE BANCOS";
  t.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
  t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  t.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_ISO } };
  ws.getRow(1).height = 30;

  ws.mergeCells(2, 1, 2, COLS.length);
  const sub = ws.getCell(2, 1);
  const f = new Date();
  sub.value = `Concentrado de movimientos · ${rows.length} registro(s) · generado ${f.toLocaleDateString("es-MX")} ${f.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}`;
  sub.font = { size: 10, color: { argb: "FF6B7280" }, italic: true };
  sub.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 6;

  const hr = ws.getRow(4);
  COLS.forEach((c, i) => {
    const cel = hr.getCell(i + 1);
    cel.value = c.h;
    cel.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } };
    cel.alignment = { vertical: "middle", horizontal: c.k === "monto" ? "right" : "left", indent: 1 };
    cel.border = { bottom: { style: "thin", color: { argb: "FF065F46" } } };
  });
  hr.height = 22;

  const datos = rows.flatMap((o) => renglonesLibro(o, cta));
  datos.forEach((d, i) => {
    const r = ws.addRow(d);
    r.height = 17;
    if (i % 2 === 1) r.eachCell((cel) => { cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_CEBRA } }; });
    r.eachCell((cel) => {
      cel.font = { size: 10 };
      cel.alignment = { vertical: "middle", indent: 1 };
      cel.border = { bottom: { style: "hair", color: { argb: "FFE5E7EB" } } };
    });
    const cf = r.getCell(1); cf.numFmt = "dd/mm/yyyy"; if (d.fecha) cf.value = new Date(d.fecha + "T12:00:00");
    const cm = r.getCell(7);
    cm.numFmt = "#,##0.00;[Red]-#,##0.00";
    cm.alignment = { vertical: "middle", horizontal: "right", indent: 1 };
    cm.font = { size: 10, bold: true, color: { argb: d.monto < 0 ? "FFB91C1C" : "FF065F46" } };
  });

  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: COLS.length } };

  /* ── Resumen: lo que su archivo no trae ── */
  const rs = wb.addWorksheet("Resumen");
  rs.columns = [{ width: 26 }, { width: 10 }, { width: 18 }, { width: 10 }];
  const titulo = (fila, texto) => {
    rs.mergeCells(fila, 1, fila, 4);
    const c = rs.getCell(fila, 1);
    c.value = texto;
    c.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_ISO } };
    c.alignment = { vertical: "middle", indent: 1 };
    rs.getRow(fila).height = 22;
  };
  const bloque = (desde, texto, mapa) => {
    titulo(desde, texto);
    const enc = rs.getRow(desde + 1);
    ["", "MONEDA", "MONTO", "MOVS"].forEach((h, i) => {
      const c = enc.getCell(i + 1);
      c.value = h; c.font = { bold: true, size: 9, color: { argb: "FF065F46" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE_CLARO } };
      c.alignment = { indent: 1 };
    });
    let fila = desde + 2;
    for (const [clave, v] of [...mapa.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const r = rs.getRow(fila++);
      r.getCell(1).value = clave.split("|")[0];
      r.getCell(2).value = clave.split("|")[1] || "";
      const m = r.getCell(3);
      m.value = v.monto; m.numFmt = "#,##0.00;[Red]-#,##0.00";
      m.font = { bold: true, color: { argb: v.monto < 0 ? "FFB91C1C" : "FF065F46" } };
      r.getCell(4).value = v.n;
      r.eachCell((c) => { c.font = { ...(c.font || {}), size: 10 }; c.alignment = { ...(c.alignment || {}), indent: 1 }; });
    }
    return fila + 1;
  };
  const agrupa = (fn) => {
    const m = new Map();
    for (const d of datos) {
      const k = fn(d);
      const v = m.get(k) || { monto: 0, n: 0 };
      v.monto += d.monto; v.n += 1; m.set(k, v);
    }
    return m;
  };
  let y = 1;
  y = bloque(y, "POR TIPO", agrupa((d) => `${d.tipo}|${d.moneda}`));
  y = bloque(y, "POR BANCO", agrupa((d) => `${d.banco}|${d.moneda}`));
  bloque(y, "POR FORMA DE PAGO", agrupa((d) => `${d.formaPago}|${d.moneda}`));

  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = `Libro de Bancos ${hoy()}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Todo lo que de un movimiento se puede buscar escribiendo. Se arma una sola
// cadena por renglón y se buscan TODAS las palabras del buscador dentro de
// ella: así «mifel kca» encuentra lo que trae las dos, en cualquier orden, sin
// que nadie tenga que escoger primero en qué columna busca.  [7-nov-2026]
const textoBuscable = (o, c, cd) => [
  o.fecha, TIPOS_OP[o.tipo], o.contraparte, o.categoria, o.formaPago, o.referencia,
  o.nota, o.comprobante, c?.nombre, c?.moneda, cd?.nombre, cd?.moneda,
  o.smart?.proveedor, o.smart?.zohoProveedor, o.smart?.rfc,
  o.smart?.pago?.bancoOrigen, o.smart?.pago?.beneficiario, o.smart?.pago?.claveRastreo,
  o.smart?.pagoEnZoho?.numero, o.pendiente, o.concepto, o.complemento?.numero, o.ocOv,
  ...(o.smart?.facturas || []).flatMap((f) => [f.folio, f.billNumero, f.uuid]),
  String(o.monto ?? ""),
].filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Movimientos({ operaciones, saveOperaciones, cuentas, cta, setAviso, onEditar, refrescarBancos }) {
  const [filtro, setFiltro] = useState("todos");
  const [busca, setBusca] = useState("");
  const [orden, setOrden] = useState("desc");   // por fecha
  /* Un mes a la vez, igual que el libro de bancos. [9-nov-2026]

     Fran: «termina el mes y vienen nuevos movimientos». Con el año entero en
     una sola lista, para diciembre son dos mil renglones y encontrar algo es
     imposible. El mes es además la unidad real del trabajo: es lo que se
     declara y lo que se congela.

     `todo` sirve para buscar: cuando se teclea algo en el buscador, la
     búsqueda pasa por encima del mes sola —buscar un pago de marzo desde
     noviembre es justo lo que uno quiere—, y se avisa en pantalla. */
  const [ym, setYm] = useState(() => {
    // El mes de hoy si ya tiene movimientos; si no, el último que tenga, para
    // no abrir en una pantalla vacía cuando apenas se subió el libro viejo.
    const h = mesDe(hoy());
    const ms = [...new Set((operaciones || []).map((o) => mesDe(o.fecha)).filter(Boolean))].sort();
    return ms.includes(h) ? h : (ms[ms.length - 1] || h);
  });
  const [todo, setTodo] = useState(false);
  const [viendo, setVer] = useState(null);      // operación abierta en el visor
  const [confirmando, setConfirmando] = useState(null); // op
  const [paso, setPaso] = useState(1);

  // Cuántos movimientos tiene cada mes: alimenta las flechas y el rótulo.
  const meses = useMemo(() => {
    const m = new Map();
    operaciones.forEach((o) => { const k = mesDe(o.fecha); if (k) m.set(k, (m.get(k) || 0) + 1); });
    return m;
  }, [operaciones]);
  const buscando = busca.trim().length > 0;
  const porMes = !todo && !buscando;

  const rows = useMemo(() => {
    const palabras = busca.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\s+/).filter(Boolean);
    return operaciones
      .filter((o) => !porMes || mesDe(o.fecha) === ym)
      .filter((o) => filtro === "todos" || o.tipo === filtro || (filtro === "planeado" && o.estatus === "planeado"))
      .filter((o) => {
        if (!palabras.length) return true;
        const t = textoBuscable(o, cta(o.cuentaId), o.cuentaDestinoId ? cta(o.cuentaDestinoId) : null);
        return palabras.every((w) => t.includes(w));
      })
      .sort((a, b) => {
        const d = String(b.fecha || "").localeCompare(String(a.fecha || ""));
        return orden === "desc" ? d : -d;
      });
  }, [operaciones, filtro, busca, orden, cta, ym, porMes]);

  const confirmar = (id) => {
    saveOperaciones(operaciones.map((o) => (o.id === id ? { ...o, estatus: "confirmado" } : o)));
    setAviso({ t: "ok", m: "Operación marcada como confirmada." });
  };
  // BORRAR AQUÍ ES BORRAR ALLÁ.  [7-nov-2026]
  //
  // Fran: «si borras en la app, se borra en Zoho». Dejar el registro vivo en
  // la contabilidad después de borrarlo aquí es la divergencia entre libros
  // que llevamos toda la sesión cerrando.
  //
  // Pero NO en un clic y sin avisar: borrar un pago deja la factura del
  // proveedor otra vez por pagar, y eso no se deshace solo. Se pregunta una
  // vez, diciendo exactamente qué va a pasar. Si Zoho se niega —una
  // transacción conciliada no se puede borrar— tampoco se borra aquí: el
  // movimiento se queda y se dice por qué, para no perder el rastro.
  const [exportando, setExportando] = useState(false);
  const [errExcel, setErrExcel] = useState(null);
  const bajarExcel = async () => {
    setExportando(true); setErrExcel(null);
    // Se exporta LO FILTRADO, no todo: quien filtró por un banco o un mes es
    // justo lo que quiere pegar en la hoja.
    try { await exportarLibroBancos(rows, cta); }
    catch (e) { setErrExcel(e?.message || String(e)); }
    finally { setExportando(false); }
  };

  /* -------------------------------------------------------------------------
     COMPLEMENTO DE PAGO, A VARIOS MOVIMIENTOS DE UN JALON  [7-nov-2026]

     Fran: «cuando se paga falta agregarles el complemento de pago, idealmente
     desde la pantalla de movimientos una casilla que palomeas para seleccionar
     uno o varios movimientos a los que se les aplicará el mismo número de
     complemento. Y cuando el movimiento ya tiene complemento se queda fijo el
     check».

     Por qué de varios a la vez: el proveedor timbra UN complemento por los
     pagos que le hiciste en el mes, no uno por pago. Capturarlo movimiento por
     movimiento sería teclear el mismo folio cuatro veces, y es justo donde se
     cuela un dígito cambiado.

     El que ya lo tiene aparece palomeado y bloqueado: no se puede arrastrar sin
     querer a un lote nuevo y pisarle el folio. Para corregirlo hay que decirlo
     a propósito, con «cambiar», que lo deja solo en la barra con su folio
     puesto — y ahí sí se puede sobrescribir o quitar.

     Esto vive en la app, no en Zoho: Zoho Books no tiene campo para el
     complemento en un pago a proveedor (se revisaron los campos personalizados
     del módulo: no hay ninguno). Va a la columna COMPLEMENTO del libro de
     bancos, que es donde Jesús lo necesita.
  ------------------------------------------------------------------------- */
  const [sel, setSel] = useState(() => new Set());
  const [comp, setComp] = useState({ numero: "", fecha: "", uuid: "", archivo: null, leyendo: false, err: null, guardando: false });

  // Un traspaso entre cuentas propias no genera complemento: no hay CFDI.
  const aplicaComp = (o) => o.tipo === "egreso" || o.tipo === "ingreso";
  const tieneComp = (o) => !!(o.complemento && o.complemento.numero);

  const marcar = (id, on) => setSel((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const marcables = rows.filter((o) => aplicaComp(o) && !tieneComp(o));
  const todosMarcados = marcables.length > 0 && marcables.every((o) => sel.has(o.id));
  const marcarTodos = (on) => setSel(on ? new Set(marcables.map((o) => o.id)) : new Set());

  const seleccionados = operaciones.filter((o) => sel.has(o.id));
  const algunoConComp = seleccionados.some(tieneComp);

  const limpiarComp = () => { setSel(new Set()); setComp({ numero: "", fecha: "", uuid: "", archivo: null, leyendo: false, err: null, guardando: false }); };

  /* EL PDF ESCRIBE EL FOLIO, NO JESUS.
     Fran: «mi idea era que arrastre Jesús el archivo PDF, que lo guarde, y que
     escriba el folio en la casilla COMPLEMENTO».

     Teclear un folio de CFDI a mano es la forma más fácil de equivocarse en un
     dígito, y un complemento con el folio mal puesto no sirve para nada: no
     amarra con la factura cuando el SAT o el contador lo busquen. Se lee del
     PDF y se deja editable, por si el documento viene raro.

     Mismo criterio que con las facturas: manda el folio del documento, y si no
     trae —un REP sin serie ni folio visible— se usan los primeros 8 del folio
     fiscal, que es lo que ya se hace en el campo smart. */
  const leerComplemento = async (file) => {
    if (!file) return;
    setComp((x) => ({ ...x, archivo: file, leyendo: true, err: null }));
    try {
      const b = comoIA(file, await fileToB64(file));
      if (!b) throw new Error("Ese archivo no se puede leer. Sube el PDF del complemento.");
      const data = await window.aiExtract({ model: "claude-sonnet-5", max_tokens: 1200, messages: [{ role: "user", content: [b, { type: "text", text: `Eres contador en una empresa mexicana. Te paso un CFDI de COMPLEMENTO DE PAGO (REP, tipo de comprobante "P") que un proveedor nos emitió.

Responde SOLO JSON compacto, sin markdown:
{"folio":"","uuid":"","fecha":"YYYY-MM-DD","emisor":"","importe":0}

- "folio" es el número del documento que imprime el proveedor (serie y folio, por ejemplo "REP-1182" o "A 2273"). NO el folio fiscal.
- "uuid" es el folio fiscal del SAT, 36 caracteres con guiones.
- "fecha" es la fecha de emisión del complemento.
- "importe" es el monto total pagado que ampara el complemento.
- Si un dato no aparece, déjalo en "" o en 0. No inventes nada.
- Solo el JSON.` }] }] });
      if (data && (data.error || data.type === "error")) throw new Error("Anthropic: " + (data.error?.message || JSON.stringify(data.error)));
      const txt = (data.content || []).filter((i) => i.type === "text").map((i) => i.text).join("").replace(/```json|```/g, "").trim();
      const r = extraerJSON(txt);
      const folio = String(r.folio || "").trim() || uuid8(r.uuid);
      setComp((x) => ({
        ...x, leyendo: false,
        numero: folio || x.numero,
        fecha: r.fecha || x.fecha,
        uuid: String(r.uuid || "").trim(),
        err: folio ? null : "No se encontró el folio en el PDF. Escríbelo a mano.",
      }));
    } catch (e) {
      setComp((x) => ({ ...x, leyendo: false, err: e?.message || String(e) }));
    }
  };

  const aplicarComplemento = async () => {
    const numero = comp.numero.trim();
    if (!numero || !sel.size || comp.guardando) return;
    setComp((x) => ({ ...x, guardando: true, err: null }));
    try {
      // El PDF se sube UNA vez: es un solo documento que ampara varios pagos,
      // no una copia por movimiento.
      let archivo = null;
      if (comp.archivo) {
        const ruta = await subirTes(comp.archivo, `complementos/${String(comp.fecha || hoy()).slice(0, 4)}`);
        archivo = { nombre: comp.archivo.name, ruta };
      }
      const complemento = { numero, fecha: comp.fecha || hoy(), uuid: comp.uuid || "", archivo, ts: new Date().toISOString() };
      const cuantos = sel.size;
      saveOperaciones(operaciones.map((o) => (sel.has(o.id) ? { ...o, complemento: { ...complemento, archivo: archivo || o.complemento?.archivo || null } } : o)));
      setAviso({ t: "ok", m: `Complemento ${numero} aplicado a ${cuantos} movimiento${cuantos === 1 ? "" : "s"}${archivo ? " con su PDF" : ""}.` });
      limpiarComp();
    } catch (e) {
      setComp((x) => ({ ...x, guardando: false, err: e?.message || String(e) }));
    }
  };

  const quitarComplemento = () => {
    if (!sel.size) return;
    const cuantos = sel.size;
    saveOperaciones(operaciones.map((o) => (sel.has(o.id) ? { ...o, complemento: null } : o)));
    setAviso({ t: "ok", m: `Complemento quitado de ${cuantos} movimiento${cuantos === 1 ? "" : "s"}.` });
    limpiarComp();
  };

  // «Cambiar»: lo deja solo en la barra, con su folio puesto.
  const editarComp = (o) => {
    setSel(new Set([o.id]));
    setComp({ numero: o.complemento?.numero || "", fecha: o.complemento?.fecha || "", uuid: o.complemento?.uuid || "", archivo: null, leyendo: false, err: null, guardando: false });
  };

  const [borrando, setBorrando] = useState(null);   // { op, trabajando, err }
  const pedirBorrar = (o) => setBorrando({ op: o, trabajando: false, err: null });

  const borrarDeVerdad = async () => {
    const o = borrando?.op; if (!o) return;
    const enZoho = o.smart?.pagoEnZoho?.pagoId ? { tipo: "pago", id: o.smart.pagoEnZoho.pagoId }
      : o.smart?.gastoEnZoho?.gastoId ? { tipo: "gasto", id: o.smart.gastoEnZoho.gastoId } : null;
    setBorrando((b) => ({ ...b, trabajando: true, err: null }));
    try {
      if (enZoho) await window.borrarZoho({ ...enZoho, porque: `Borrado desde Tesorería · ${o.contraparte || ""} ${o.fecha}` });
      saveOperaciones(operaciones.filter((x) => x.id !== o.id));
      setBorrando(null);
      setAviso({ t: "ok", m: enZoho ? `Movimiento borrado aquí y en Zoho (${enZoho.tipo}).` : "Movimiento borrado." });
      // Borrar en Zoho devuelve el saldo de la cuenta. Se vuelve a leer para
      // que el numero de la pantalla no quede con el cargo que ya no existe.
      if (enZoho) refrescarBancos?.().catch(() => {});
    } catch (e) {
      setBorrando((b) => ({ ...b, trabajando: false, err: e?.message || String(e) }));
    }
  };

  const pedirEditar = (o) => { setConfirmando(o); setPaso(1); };
  const cerrarModal = () => { setConfirmando(null); setPaso(1); };
  const seguir = () => { if (paso === 1) setPaso(2); else { const o = confirmando; cerrarModal(); onEditar(o); } };

  const quien = confirmando ? (confirmando.tipo === "ingreso" ? `el cliente “${confirmando.contraparte || "—"}”` : confirmando.tipo === "egreso" ? `el proveedor “${confirmando.contraparte || "—"}”` : "un traspaso entre cuentas") : "";
  const banco = confirmando ? `${cta(confirmando.cuentaId)?.nombre || ""} ${cta(confirmando.cuentaId)?.moneda || ""}` : "";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 bg-white border border-stone-200 rounded-lg px-2 py-1.5">
        <button onClick={() => setYm(mesSiguiente(ym, -1))} disabled={!porMes}
          className="px-2 py-1 rounded border border-stone-300 text-stone-600 hover:bg-stone-50 disabled:opacity-30">←</button>
        <span className="text-sm font-semibold capitalize min-w-[9rem] text-center">{nombreMes(ym)}</span>
        <button onClick={() => setYm(mesSiguiente(ym, 1))} disabled={!porMes}
          className="px-2 py-1 rounded border border-stone-300 text-stone-600 hover:bg-stone-50 disabled:opacity-30">→</button>
        <span className="text-xs text-stone-500">{meses.get(ym) || 0} movimiento(s) en el mes</span>
        <button onClick={() => setTodo(!todo)}
          title="Ver el año completo en una sola lista."
          className={`ml-auto px-2.5 py-1 text-xs rounded ${todo ? "bg-emerald-700 text-white" : "border border-stone-300 text-stone-600"}`}>
          Todos los meses
        </button>
      </div>
      {buscando && !todo && <p className="text-[11px] text-teal-800">Buscando en <b>todos los meses</b>; borra el texto para volver a {nombreMes(ym)}.</p>}

      <div className="flex flex-wrap gap-1">
        {[["todos", "Todos"], ["ingreso", "Ingresos"], ["egreso", "Egresos"], ["traspaso", "Traspasos"], ["cambio", "Cambios"], ["planeado", "Planeados"]].map(([k, t]) => (
          <button key={k} onClick={() => setFiltro(k)} className={`px-2.5 py-1.5 text-xs rounded ${filtro === k ? "bg-emerald-700 text-white" : "border border-stone-300 text-stone-600"}`}>{t}</button>
        ))}
        <input value={busca} onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar proveedor, banco, tipo, factura, fecha…"
          className="px-2 py-1.5 border border-stone-300 rounded text-xs w-72" />
        <button onClick={() => setOrden(orden === "desc" ? "asc" : "desc")}
          title="Ordenar por fecha" className="px-2.5 py-1.5 text-xs rounded border border-stone-300 text-stone-600">
          Fecha {orden === "desc" ? "↓ reciente primero" : "↑ antigua primero"}
        </button>
        <span className="text-xs text-stone-500 self-center">{rows.length} de {porMes ? (meses.get(ym) || 0) : operaciones.length}</span>
        <button onClick={bajarExcel} disabled={!rows.length || exportando}
          title="Las mismas columnas del Concentrado de Jesús, con formato. Exporta lo que está filtrado."
          className="px-3 py-1.5 text-xs font-medium rounded bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40">
          {exportando ? "Armando…" : "⤓ Exportar a Excel"}
        </button>
        <SubirConcentrado {...{ cuentas, operaciones, saveOperaciones, setAviso }} />
      </div>
      {errExcel && <p className="text-[11px] text-red-700">{errExcel}</p>}

      {/* Aparece sola al palomear el primero. Mientras no haya nada marcado no
          estorba: es una barra, no un botón que siempre está ahí apagado. */}
      {sel.size > 0 && (
        <div className="flex flex-wrap items-end gap-2 px-3 py-2.5 rounded-lg border border-emerald-300 bg-emerald-50">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-emerald-800 font-semibold">
              {sel.size} movimiento{sel.size === 1 ? "" : "s"} · mismo complemento
            </p>
            <p className="text-[10px] text-emerald-700 font-mono">
              {seleccionados.slice(0, 3).map((o) => `${o.fecha} ${o.contraparte || ""}`.trim()).join(" · ")}
              {sel.size > 3 ? ` · y ${sel.size - 3} más` : ""}
            </p>
          </div>
          {/* Arrastra el PDF aquí y él escribe el folio. Teclearlo a mano es
              donde se cambia un dígito y el complemento deja de amarrar. */}
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); leerComplemento(e.dataTransfer.files?.[0]); }}
            className="flex items-center gap-2 px-3 py-2 border-2 border-dashed border-emerald-400 rounded cursor-pointer bg-white/60 hover:bg-white">
            <input type="file" accept="application/pdf,image/*" className="hidden"
              onChange={(e) => { leerComplemento(e.target.files?.[0]); e.target.value = ""; }} />
            <span className="text-sm">📄</span>
            <span className="text-[10px] leading-tight text-emerald-900">
              {comp.leyendo ? <b>Leyendo el complemento…</b>
                : comp.archivo ? <><b>{comp.archivo.name}</b><br /><span className="text-emerald-700">se guarda al aplicar</span></>
                : <><b>Arrastra el PDF del complemento</b><br /><span className="text-emerald-700">se guarda y de ahí sale el folio</span></>}
            </span>
          </label>
          <div>
            <label className="block text-[9px] uppercase tracking-widest text-emerald-800">Folio del complemento</label>
            <input value={comp.numero} onChange={(e) => setComp((x) => ({ ...x, numero: e.target.value }))}
              placeholder="sale del PDF, o escríbelo"
              onKeyDown={(e) => { if (e.key === "Enter") aplicarComplemento(); }}
              className="px-2 py-1 text-xs font-mono bg-white border border-emerald-300 rounded w-56 focus:outline-none focus:ring-2 focus:ring-emerald-600" />
            {comp.uuid && <p className="text-[9px] font-mono text-emerald-700 mt-0.5">folio fiscal {comp.uuid}</p>}
          </div>
          <div>
            <label className="block text-[9px] uppercase tracking-widest text-emerald-800">Fecha</label>
            <input type="date" value={comp.fecha} onChange={(e) => setComp((x) => ({ ...x, fecha: e.target.value }))}
              className="px-2 py-1 text-xs font-mono bg-white border border-emerald-300 rounded focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>
          <button onClick={aplicarComplemento} disabled={!comp.numero.trim() || comp.leyendo || comp.guardando}
            className="px-3 py-1.5 text-xs font-medium rounded bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40">
            {comp.guardando ? "Guardando…" : `Aplicar a ${sel.size}`}
          </button>
          {algunoConComp && (
            <button onClick={quitarComplemento}
              className="px-3 py-1.5 text-xs font-medium rounded border border-red-300 text-red-700 hover:bg-red-50">
              Quitar complemento
            </button>
          )}
          <button onClick={limpiarComp} className="px-2 py-1.5 text-xs text-emerald-800 hover:underline">cancelar</button>
          {comp.err && <p className="w-full text-[11px] text-red-700">{comp.err}</p>}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-lg p-8 text-center text-sm text-stone-500">
          {porMes && (meses.get(ym) || 0) === 0
            ? <>Sin movimientos en {nombreMes(ym)}. Usa las flechas para moverte de mes, o sube el libro viejo con el botón de arriba.</>
            : <>Sin operaciones que cumplan el filtro.</>}
        </div>
      ) : (
        <div className="bg-white border border-stone-200 rounded-lg overflow-x-auto">
          <table className="w-full min-w-[940px] text-sm">
            <thead className="bg-stone-50 border-b border-stone-200"><tr className="text-[10px] uppercase tracking-widest text-stone-500">
              <th className="px-2 py-2 w-8" title="Palomea uno o varios para aplicarles el mismo complemento de pago">
                <input type="checkbox" checked={todosMarcados} disabled={!marcables.length}
                  onChange={(e) => marcarTodos(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-700 align-middle disabled:opacity-30" />
              </th>
              <th className="text-left px-3 py-2">Fecha</th><th className="text-left px-3 py-2">Tipo</th><th className="text-left px-3 py-2">Detalle</th>
              <th className="text-left px-3 py-2">Cuenta</th><th className="text-left px-3 py-2">Factura</th>
              <th className="text-left px-3 py-2" title="Folio del CFDI de complemento de pago. Es la columna COMPLEMENTO del libro de bancos.">Complemento</th>
              <th className="text-right px-3 py-2">Monto</th><th className="text-left px-3 py-2">Estatus</th><th className="px-3 py-2"></th>
            </tr></thead>
            <tbody>
              {rows.slice(0, 300).map((o) => {
                const c = cta(o.cuentaId), cd = o.cuentaDestinoId ? cta(o.cuentaDestinoId) : null;
                return (
                  <tr key={o.id} className={`border-b border-stone-100 ${sel.has(o.id) ? "bg-emerald-50" : ""}`}>
                    <td className="px-2 py-2">
                      {/* El que ya tiene complemento se queda palomeado y
                          bloqueado, como pidió Fran: así no se arrastra sin
                          querer a un lote nuevo. Se corrige con «cambiar». */}
                      {aplicaComp(o) ? (
                        <input type="checkbox" checked={tieneComp(o) || sel.has(o.id)}
                          disabled={tieneComp(o) && !sel.has(o.id)}
                          title={tieneComp(o) ? `Ya tiene complemento ${o.complemento.numero}` : "Marcar para aplicarle un complemento"}
                          onChange={(e) => marcar(o.id, e.target.checked)}
                          className="h-3.5 w-3.5 accent-emerald-700 align-middle disabled:opacity-60" />
                      ) : <span className="text-stone-300 text-xs">—</span>}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{o.fecha}</td>
                    <td className="px-3 py-2 text-xs">{TIPOS_OP[o.tipo]}</td>
                    <td className="px-3 py-2 text-xs text-stone-600">
                      {o.tipo === "traspaso" || o.tipo === "cambio" ? `→ ${cd?.nombre} ${cd?.moneda}` : o.contraparte}
                      {o.categoria && <span className="text-stone-400"> · {o.categoria}</span>}
                      {o.ocOv && <span className="text-stone-500 font-mono"> · OC {o.ocOv}</span>}
                      {o.comprobante && <span className="text-teal-600"> · 📎</span>}
                    </td>
                    <td className="px-3 py-2 text-xs">{rotuloCuenta(c)}</td>
                    <td className="px-3 py-2 text-xs font-mono text-stone-600">
                      {(o.smart?.facturas || []).map((fa) => fa.folio).filter(Boolean).join(", ")
                        || (o.pendiente ? <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">{o.pendiente}</span>
                          : o.sinFacturaEsperada ? <span className="text-[10px] text-stone-500">sin factura</span>
                          : <span className="text-stone-300">—</span>)}
                      {o.smart?.pagoEnZoho?.numero && <span className="block text-[9px] text-emerald-700">pago Zoho #{o.smart.pagoEnZoho.numero}</span>}
                    </td>
                    <td className="px-3 py-2 text-xs font-mono">
                      {tieneComp(o) ? (
                        <>
                          <span className="text-stone-700">{o.complemento.numero}</span>
                          {o.complemento.archivo && <span className="text-teal-600" title={o.complemento.archivo.nombre}> 📎</span>}
                          <button onClick={() => editarComp(o)} className="block text-[9px] text-violet-700 hover:underline">cambiar</button>
                        </>
                      ) : aplicaComp(o) ? <span className="text-stone-300">—</span> : <span className="text-stone-200">—</span>}
                    </td>
                    <td className={`px-3 py-2 text-right font-mono ${o.tipo === "ingreso" ? "text-teal-700" : o.tipo === "egreso" ? "text-red-600" : "text-stone-600"}`}>
                      {o.tipo === "ingreso" ? "+" : o.tipo === "egreso" ? "−" : ""}{mx(o.monto)}
                    </td>
                    <td className="px-3 py-2">
                      {/* «Pagado», como dice Zoho. El dato interno sigue siendo
                          `confirmado`: lo usa el saldo y el flujo semanal. */}
                      <span className={`px-2 py-0.5 text-[10px] rounded font-medium ${o.estatus === "confirmado" ? "bg-teal-100 text-teal-800" : "bg-amber-100 text-amber-800"}`}>{o.estatus === "confirmado" ? "Pagado" : "Planeado"}</span>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {(o.smart || o.pendiente || o.complemento) && <button onClick={() => setVer(o)} className="px-2 py-1 text-[11px] text-violet-700 hover:bg-violet-50 rounded font-medium">Ver</button>}
                      <button onClick={() => pedirEditar(o)} className="px-2 py-1 text-[11px] text-stone-600 hover:bg-stone-100 rounded">Editar</button>
                      {o.estatus === "planeado" && <button onClick={() => confirmar(o.id)} className="px-2 py-1 text-[11px] text-teal-700 hover:bg-teal-50 rounded">Confirmar</button>}
                      <button onClick={() => pedirBorrar(o)} className="px-2 py-1 text-[11px] text-stone-400 hover:text-red-600">×</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {viendo && <VisorMovimiento op={viendo} cuenta={cta(viendo.cuentaId)} onCerrar={() => setVer(null)} />}

      {/* Borrar: una pregunta, con las consecuencias escritas. */}
      {borrando && (() => {
        const o = borrando.op;
        const pago = o.smart?.pagoEnZoho?.pagoId, gasto = o.smart?.gastoEnZoho?.gastoId;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => !borrando.trabajando && setBorrando(null)}>
            <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <p className="text-sm font-semibold mb-1">Borrar este movimiento</p>
              <p className="text-[12px] text-stone-600 font-mono mb-3">
                {o.fecha} · {o.contraparte || TIPOS_OP[o.tipo]} · {o.moneda} ${mx(o.monto)}
              </p>
              {pago ? (
                <div className="text-[12px] text-red-800 bg-red-50 border border-red-300 rounded p-2 leading-relaxed">
                  Está registrado en Zoho como <b>pago #{o.smart.pagoEnZoho.numero}</b>. Al borrarlo:
                  el saldo del banco vuelve a subir y <b>la factura del proveedor regresa a «por pagar»</b>.
                </div>
              ) : gasto ? (
                <div className="text-[12px] text-amber-900 bg-amber-50 border border-amber-300 rounded p-2 leading-relaxed">
                  Está registrado en Zoho como <b>gasto</b> ({o.smart.gastoEnZoho.referencia || gasto}). Al borrarlo,
                  el movimiento deja de existir allá y el saldo del banco vuelve a como estaba.
                </div>
              ) : (
                <div className="text-[12px] text-stone-600 bg-stone-50 border border-stone-200 rounded p-2">
                  No está en Zoho. Solo se borra de la libreta de la app.
                </div>
              )}
              {borrando.err && <p className="mt-2 text-[11px] text-red-700">{borrando.err}</p>}
              <div className="flex gap-2 mt-4">
                <button onClick={borrarDeVerdad} disabled={borrando.trabajando}
                  className="px-4 py-2 bg-red-700 text-white text-sm font-medium rounded hover:bg-red-800 disabled:opacity-40">
                  {borrando.trabajando ? "Borrando…" : pago || gasto ? "Borrar aquí y en Zoho" : "Borrar"}
                </button>
                <button onClick={() => setBorrando(null)} disabled={borrando.trabajando}
                  className="px-4 py-2 border border-stone-300 text-sm rounded">Cancelar</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal ¡AGUAS! doble confirmación */}
      {confirmando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={cerrarModal}>
          <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            {paso === 1 ? (
              <>
                <p className="text-2xl mb-1">🚨 ¡AGUAS!</p>
                <p className="text-sm text-stone-700 leading-relaxed">
                  Estás por editar un movimiento que <strong>afecta saldos de banco</strong> ({banco}) y el registro de <strong>{quien}</strong>.
                  Cambiarlo mueve tu flujo y, al conectar Zoho, también el registro del cliente/proveedor.
                </p>
                <p className="mt-2 text-sm font-medium">¿Seguro que quieres editar?</p>
                <div className="mt-4 flex gap-2 justify-end">
                  <button onClick={cerrarModal} className="px-4 py-2 text-sm rounded border border-stone-300">Cancelar</button>
                  <button onClick={seguir} className="px-4 py-2 text-sm rounded bg-amber-500 text-white font-medium">Sí, editar</button>
                </div>
              </>
            ) : (
              <>
                <p className="text-2xl mb-1">⚠️ Última oportunidad… ¡AGUAS!</p>
                <p className="text-sm text-stone-700 leading-relaxed">En serio: esto reescribe el movimiento y recalcula el saldo de {banco}. Si te equivocas, descuadra la cuenta.</p>
                <p className="mt-2 text-sm font-medium">¿De verdad, de verdad?</p>
                <div className="mt-4 flex gap-2 justify-end">
                  <button onClick={cerrarModal} className="px-4 py-2 text-sm rounded border border-stone-300">Mejor no</button>
                  <button onClick={seguir} className="px-4 py-2 text-sm rounded bg-red-600 text-white font-medium">Editar de todas formas</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ===================== UI helpers ===================== */
function Section({ n, t, r, children }) {
  return (
    <section className="bg-white border border-stone-200 rounded-lg">
      <div className="px-4 py-2.5 border-b border-stone-200 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold"><span className="font-mono text-[11px] text-amber-600 mr-2">{n}</span>{t}</h3>
        {r && <span className="font-mono text-xs text-stone-500">{r}</span>}
      </div>
      {children}
    </section>
  );
}
const Lbl = ({ children }) => <label className="block text-[10px] font-semibold tracking-widest uppercase text-stone-500 mb-1">{children}</label>;
const Field = ({ l, children }) => <div><Lbl>{l}</Lbl>{children}</div>;
