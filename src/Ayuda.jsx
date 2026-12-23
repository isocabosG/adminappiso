import React, { useState } from "react";

/* [23-dic-2026] AYUDA · cómo funciona cada pestaña. Fran: «nos falta el menú de ayuda
   que diga cómo funcionan cada una de las secciones». Mismo criterio que la ayuda de
   IS-PMT: no es un FAQ, es para qué sirve la pestaña, qué se hace en ella en el orden
   real del trabajo, y dónde se tropieza la gente. Se escribió leyendo el código de cada
   pantalla, no de memoria: SI CAMBIAS UNA PANTALLA, CAMBIA AQUÍ SU TEXTO en el mismo
   commit. Solo se ven las secciones de las pestañas que esa cuenta puede abrir. */

const SECCIONES = [
  {
    k: "proyectos", t: "Proyectos",
    para: "La ficha de cada obra: cuánto se contrató, cuánto ha pagado el cliente, qué se debe y cómo va el presupuesto. Todo sale de Zoho Books.",
    pasos: [
      "Busca la obra por proyecto, OV o cliente, o filtra por año y por cuánto ha pagado el cliente (sin pago, menos de 70 % = falta embarque, 70 % o más = falta finiquito, liquidado).",
      "Dale clic al renglón para abrir la ficha: total, pagado, por cobrar, facturas, pagos y el control presupuestal de materiales.",
      "Los renglones en morado ya están calendarizados en IS-PMT; «⚑ embarque» marca las que ya pueden cobrar el 30 % de embarque.",
      "«Cobranza · todos los años» junta todo lo que tiene saldo, sin filtros. La antigüedad cuenta desde la factura más vieja que sigue con saldo, no desde la OV. Desde ahí se manda la tabla por correo tal como la tienes filtrada.",
      "En la lista de materiales de la ficha puedes corregir una partida (código o cantidad). Se guarda en IS-PMT y queda firmada con tu correo; mandarla a la OV se hace en IS-PMT.",
    ],
    ojo: [
      "La mano de obra todavía no entra en la utilidad: se captura a mano y está en cero. Por eso dice «antes de mano de obra».",
      "Si un código está dado de baja en Zoho, busca el vigente (suele ser el mismo con INOX). Una obra cerrada en IS-PMT no se corrige desde aquí: se reabre allá.",
    ],
  },
  {
    k: "articulos", t: "Costos",
    para: "El catálogo con el costo de cada SKU: el promedio vigente en Zoho y el nuevo promedio que sale de las importaciones y compras nacionales.",
    pasos: [
      "El número junto a «Costos» en el menú son los SKU con un promedio nuevo pendiente de mandar.",
      "Filtra por Importado o Nacional y busca el SKU. Abre el renglón para ver cada pedimento y cada compra nacional que dijo cuánto cuesta.",
      "Revisa la diferencia contra Zoho y, si está bien, dale «Enviar a Zoho». Nada se escribe en Zoho sin que tú lo apruebes.",
    ],
    ojo: [
      "Si las compras vienen en unidades distintas (pieza vs. metro), el promedio no compara lo mismo: revisa la unidad en Books antes de proponer el costo.",
    ],
  },
  {
    k: "importaciones", t: "Importaciones",
    para: "El costeo de cada pedimento: cuánto costó de verdad cada pieza puesta en el almacén (landed), prorrateando fletes, IGI, DTA y agente por valor FOB.",
    pasos: [
      "«+ Nueva importación» y sube el PDF del pedimento y las facturas: la IA extrae partidas, impuestos y gastos.",
      "Confirma los SKU dudosos: la app asigna sola los que tuvo claros y te pide revisar los demás.",
      "Revisa que el IVA cuadre contra lo que declara el papel. Si no cuadra, casi siempre falta un gasto o hay un IGI capturado dos veces.",
      "Con todo asignado ves el costo landed por SKU, el precio por watt de los módulos y el promedio resultante, que pasa a Costos para aprobarlo.",
      "«Proveedores de flete» guarda las tarifas de cada transportista.",
    ],
    ojo: ["El IVA no se suma al costo: se recupera. Si el IVA no cuadra, no apruebes el costo hasta encontrar la diferencia."],
  },
  {
    k: "tesoreria", t: "Tesorería",
    para: "Los saldos de banco, la posición neta (caja menos deuda) y los movimientos del día, cada cuenta en su moneda y consolidado a USD al TC fix.",
    pasos: [
      "«Resumen»: saldos según Zoho más lo que todavía no se registra allá, y la deuda.",
      "«Movimientos»: captura una operación con «+ Nueva operación» o súbelos del libro de bancos.",
      "«Libro de bancos»: el mismo acomodo que la hoja de Jesús, celda por celda. El TC del mes se captura a mano.",
      "En «Cuentas» pon los últimos 4 dígitos y la clave de cada cuenta en el libro: con eso la app reconoce de qué cuenta salió un pago.",
    ],
    ojo: ["Una cuenta cerrada que todavía tiene saldo sale marcada: no se vació antes de darla de baja y conviene que finanzas la revise."],
  },
  {
    k: "flujo", t: "Flujo",
    para: "El flujo de efectivo de 52 semanas, armado solo con los movimientos del libro de bancos y el saldo de hoy de Zoho. No se captura nada aquí.",
    pasos: [
      "Arriba ves el saldo de hoy y la semana más baja del año: es la que hay que cuidar.",
      "«Cobros esperados de las obras»: los confirmados y, en otro renglón, los estimados que propone la app. Nunca se suman entre sí.",
      "«Gasto mensual medido del banco» separa operativo, nómina, impuestos, aduana, préstamos y pagos a proveedor de los últimos doce meses.",
      "Para meses viejos, «Subir Libro de Bancos Antiguo» (pestaña Concentrado del Excel); puedes subir varios meses a la vez.",
    ],
    ojo: ["Solo el saldo de hoy es medido; los de semanas pasadas se calculan hacia atrás. Si un cobro esperado ya pasó y no aparece, o ya entró y falta registrarlo, o hay que volver a fecharlo."],
  },
  {
    k: "inventario", t: "Inventario",
    para: "Las existencias del Almacén Central según Zoho: a mano, comprometidas en obras y disponibles, y el reporte mensual para los contadores.",
    pasos: [
      "La tabla principal: a mano, comprometidas, disponible y costo por SKU. «Solo en proyectos activos» deja lo que piden las obras vivas.",
      "«Inventario real para contadores» arma el reporte del mes con el criterio de siempre. Descarga el CSV y, cuando se mande, «Congelar el mes».",
      "Un mes congelado ya no se recalcula: se consulta y se vuelve a bajar igual. Un reporte viejo se puede subir desde el CSV que se mandó.",
    ],
    ojo: ["El cable a granel de uso continuo no entra por política (va marcado FIJO). Si lo prendes a mano, el CSV lo dice en su encabezado para que se sepa por qué no cuadra."],
  },
  {
    k: "mrp", t: "MRP",
    para: "Qué hay que comprar: el catálogo de Zoho contra lo apartado en órdenes de venta, lo que viene en camino y lo que piden las obras de IS-PMT por mes.",
    pasos: [
      "Velo «Por material» o «Por obra», y filtra por el periodo en que están calendarizadas.",
      "Lee las columnas: BACK ORDER (en órdenes de compra, aún no llega) + STOCK AL DÍA − POR SURTIR = STOCK FINAL. En rojo es lo que falta comprar.",
      "Escribe la cantidad a pedir; se guarda y alimenta la orden de compra. Con eso puedes sacar la solicitud de cotización en PDF para el proveedor.",
      "Clic en un renglón abre qué órdenes lo tienen apartado, de qué obra y para cuándo.",
    ],
    ojo: ["Se actualiza solo de madrugada (5:00 a 5:40). Para un SKU recién creado o una orden de hace un rato, dale «Actualizar de Zoho»."],
  },
  {
    k: "limpieza", t: "Limpieza",
    para: "Quitar un SKU de varias órdenes de venta de Zoho a la vez, o cambiarlo por otro (por ejemplo, un código dado de baja por el vigente).",
    pasos: [
      "Escoge la operación (quitar o sustituir), el SKU a limpiar y, si aplica, el SKU nuevo.",
      "Revisa la vista previa: órdenes, renglones, cantidades y cuánto cambia el monto. Nada se escribe antes de que lo confirmes.",
    ],
    ojo: ["Esto escribe en la contabilidad y queda registrado con tu correo. Un renglón ya facturado, empacado o surtido no se toca aquí: se cancela en Zoho a mano."],
  },
  {
    k: "mas", t: "Más",
    para: "Respaldo de los datos de la app y la guía de series.",
    pasos: ["«Exportar» baja un respaldo en JSON. Importar uno muestra primero qué se gana y qué se pierde antes de aplicarlo."],
    ojo: ["Importar un respaldo cambia los datos de toda la empresa, no solo los tuyos."],
  },
  {
    k: "avisos", t: "Avisos",
    para: "Quién recibe cada correo automático de las apps (ventas confirmadas, requisiciones, buzón, cobranza…).",
    pasos: [
      "Busca la persona o el aviso. Un clic en el correo lo apaga o lo prende; apagado no se borra, queda en gris.",
      "En «Editar» cambias la descripción, borras o ves cómo se ve el correo.",
    ],
    ojo: ["Un aviso con dos puntos (por ejemplo requisicion_nueva:iso-service) manda sobre el general: no se suman. Si un aviso no tiene a nadie, cae a la lista de respaldo."],
  },
  {
    k: "usuarios", t: "Usuarios",
    para: "Dar de alta cuentas, cambiar su rol y darlas de baja.",
    pasos: ["Captura correo, nombre y una contraseña temporal (mínimo 8). El rol decide qué pestañas ve."],
    ojo: ["La contraseña no se puede ver, solo poner otra. Las cuentas con 🔒 son de dirección. Esconder una pestaña es comodidad, no permiso."],
  },
];

const GENERAL = [
  ["Preguntar (arriba, ⌘K)", "Pregúntale en español lo que necesites: lee catálogo, inventario, órdenes, obras, cobranza, tesorería e importaciones."],
  ["Reportar", "Si algo falla o se te ocurre una mejora, mándalo con título, descripción y screenshot. Te llega un correo cuando quede."],
  ["Recargar", "Trae la última versión de la app. Abajo del logo ves la versión y la fecha."],
];

export default function Ayuda({ puedeVer = () => true }) {
  const [abierta, setAbierta] = useState(null);
  const lista = SECCIONES.filter((s) => puedeVer(s.k));
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Cómo funciona AdminApp</h2>
        <p className="text-sm text-stone-600 mt-1">Para qué sirve cada pestaña, qué se hace en ella y dónde hay que tener cuidado. Toca una para abrirla.</p>
      </div>
      <div className="rounded-xl border border-stone-200 bg-white p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-2">En todas las pantallas</div>
        {GENERAL.map(([t, d]) => (
          <p key={t} className="text-sm py-1"><b>{t}</b> — {d}</p>
        ))}
      </div>
      {lista.map((s) => {
        const on = abierta === s.k;
        return (
          <div key={s.k} className="rounded-xl border border-stone-200 bg-white">
            <button onClick={() => setAbierta(on ? null : s.k)} className="w-full text-left px-4 py-3 flex items-start gap-3">
              <span className="text-stone-400 mt-0.5">{on ? "▾" : "▸"}</span>
              <span>
                <span className="font-semibold">{s.t}</span>
                <span className="block text-sm text-stone-600">{s.para}</span>
              </span>
            </button>
            {on && (
              <div className="px-4 pb-4 pl-11 text-sm">
                <ol className="list-decimal pl-4 space-y-1.5">
                  {s.pasos.map((p, i) => <li key={i}>{p}</li>)}
                </ol>
                {s.ojo?.map((o, i) => (
                  <div key={i} className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
                    <b>Ojo:</b> {o}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
