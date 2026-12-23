// Edge Function: buzon-avisar   (AdminAppISO · 17-dic-2026)
//
// Le avisa por correo (isonotifies, via send-mail de Quote Creator) a quien mandó una
// solicitud del buzón cuando esta pasa a estado «hecha». Fran: «cuando la hagamos,
// ¿cómo le damos retroalimentación a quien la puso de que ya se hizo?».
//
// QUIEN LA LLAMA
// Un trigger de la base (`buzon_avisar`, con pg_net) al cambiar `estado` a 'hecha'.
// Solo manda el `id`. Por eso corre SIN verify_jwt: no confía en el cuerpo, vuelve a
// leer el renglón con el service role y solo manda si de verdad está 'hecha' y todavía
// no se avisó (`avisado_at` vacío). Llamarla de más no hace daño: el segundo intento
// ya encuentra `avisado_at` y no manda nada.
//
// A QUIEN LE LLEGA
// Al correo que dejó la persona (`correo_aviso`; si no, el de su sesión) como extra, más
// la lista de la tabla de send-mail con la clave `buzon_hecha` (hoy: Fran, en copia).
// Esa fila TIENE que existir: sin ella send-mail cae a la lista «todos».
//
// Desplegar:  supabase functions deploy buzon-avisar --no-verify-jwt
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SEND_MAIL = "https://leeblsvqoyaitqlmxwxh.supabase.co/functions/v1/send-mail";
// [22-dic-2026] El buzón ya recibe de todas las apps (función buzon-recibir): el nombre sale del renglón.
const NOMBRES: Record<string, string> = {
  adminapp: "AdminApp", engineering: "ISO Engineering", "is-pmt": "IS-PMT",
  quotecreator: "Quote Creator", servicio: "ISO Service", hr: "ISO HR", warehouse: "ISO Warehouse",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const txt = (v: unknown, max = 600) => String(v ?? "").trim().slice(0, max);
const MAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/;

Deno.serve(async (req) => {
  const SB = Deno.env.get("SUPABASE_URL"), SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const LLAVE = (Deno.env.get("MAIL_KEY_COBRANZA") ?? "").trim();
  if (!SB || !SRV) return json({ ok: false, error: "Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY." }, 500);
  if (!LLAVE) return json({ ok: false, error: "Falta el secreto MAIL_KEY_COBRANZA." }, 409);
  const H = { apikey: SRV, Authorization: `Bearer ${SRV}`, "Content-Type": "application/json" };
  try {
    const q = await req.json().catch(() => ({}));
    const id = Number(q?.id ?? q?.record?.id);
    if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: "id inválido" }, 400);

    const r = await fetch(`${SB}/rest/v1/buzon_solicitudes?id=eq.${id}&select=*`, { headers: H });
    const s = (await r.json())?.[0];
    if (!s) return json({ ok: false, error: "no existe" }, 404);

    /* [23-dic-2026] AVISO DE SOLICITUD NUEVA. Fran: «debería llegar cada vez que envían una».
       Lo dispara el trigger buzon_nueva (after insert) con {id, nueva:true}. Como la función
       no pide JWT, no se confía en el cuerpo: solo manda si el renglón sigue «nueva», se creó
       hace menos de 30 min y no se ha avisado (`aviso_nueva_at`). Va a la lista `buzon_nueva`
       de send-mail (hoy Fran). El screenshot va como liga firmada de 30 días. */
    if (q?.nueva === true) {
      const edadMin = (Date.now() - new Date(s.created_at).getTime()) / 60000;
      if (s.estado !== "nueva" || s.aviso_nueva_at || edadMin > 30) return json({ ok: true, omitido: true });
      const APPN = NOMBRES[s.app] || s.app || "una app";
      let liga = "";
      if (s.screenshot) {
        const f = await fetch(`${SB}/storage/v1/object/sign/buzon/${s.screenshot}`, {
          method: "POST", headers: H, body: JSON.stringify({ expiresIn: 60 * 60 * 24 * 30 }),
        });
        const j = await f.json().catch(() => ({}));
        if (j?.signedURL) liga = `${SB}/storage/v1${j.signedURL}`;
      }
      const datos = {
        titulo: s.tipo === "mejora" ? "Sugerencia nueva en el buzón" : "Falla reportada en el buzón",
        subtitulo: `${APPN} · ${txt(s.titulo, 120)}`,
        secciones: [
          { filas: [
            ["App", APPN],
            ["Quién", `${txt(s.quien, 60)}${s.email ? " (" + txt(s.email, 80) + ")" : ""}`],
            ["Tipo", s.tipo === "mejora" ? "Mejora" : "Falla"],
            ["Título", txt(s.titulo, 140)],
            ["Pantalla", txt(s.pantalla, 200)],
            ["Folio", `#${s.id}`],
          ] },
          { tipo: "texto", texto: txt(s.descripcion, 3000) },
          ...(liga ? [{ tipo: "texto", texto: `Screenshot (liga válida 30 días):\n${liga}` }] : []),
          { tipo: "texto", texto: "La revisión diaria de las 15:41 la incluye con una propuesta de qué hacer." },
        ],
      };
      const m = await fetch(SEND_MAIL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-iso-key": LLAVE },
        body: JSON.stringify({ evento: "buzon_nueva", app: "adminapp", datos }),
      });
      const resp = await m.json().catch(() => ({}));
      if (!resp?.ok) return json({ ok: false, error: `El correo no salió: ${txt(resp?.error || m.status, 200)}` }, 502);
      await fetch(`${SB}/rest/v1/buzon_solicitudes?id=eq.${id}`, {
        method: "PATCH", headers: H, body: JSON.stringify({ aviso_nueva_at: new Date().toISOString() }),
      });
      return json({ ok: true, enviado: true, nueva: true, to: resp.to });
    }

    if (s.estado !== "hecha" || s.avisado_at) return json({ ok: true, omitido: true });

    const para = [s.correo_aviso, s.email].map((x) => String(x ?? "").trim().toLowerCase()).find((x) => MAIL_RE.test(x));
    if (!para) return json({ ok: true, omitido: true, motivo: "sin correo" });

    const APP_NOMBRE = NOMBRES[s.app] || s.app || "la app";
    const datos = {
      titulo: "Tu solicitud ya quedó",
      subtitulo: `${APP_NOMBRE} · ${txt(s.titulo, 120)}`,
      secciones: [
        { tipo: "texto", texto: `Hola ${txt(s.quien, 60)}: lo que pediste en el buzón de ${APP_NOMBRE} ya está hecho.` },
        { filas: [
          ["Solicitud", txt(s.titulo, 140)],
          ["Lo que pediste", txt(s.descripcion, 600)],
          ["Lo que se hizo", txt(s.respuesta, 600) || "Listo"],
          ["Folio", `#${s.id}`],
        ] },
        { tipo: "texto", texto: "Si algo no quedó como esperabas, mándalo otra vez desde el botón «Reportar» de la app." },
      ],
    };
    const m = await fetch(SEND_MAIL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-iso-key": LLAVE },
      body: JSON.stringify({ evento: "buzon_hecha", app: "adminapp", to: [para], datos }),
    });
    const resp = await m.json().catch(() => ({}));
    if (!resp?.ok) return json({ ok: false, error: `El correo no salió: ${txt(resp?.error || m.status, 200)}` }, 502);

    await fetch(`${SB}/rest/v1/buzon_solicitudes?id=eq.${id}`, {
      method: "PATCH", headers: H, body: JSON.stringify({ avisado_at: new Date().toISOString() }),
    });
    return json({ ok: true, enviado: true, to: resp.to || [para] });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
