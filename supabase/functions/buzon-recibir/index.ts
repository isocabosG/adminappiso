// Edge Function: buzon-recibir   (AdminAppISO · 22-dic-2026)
//
// Una sola bandeja para el botón «Ayuda» de todas las apps. AdminApp escribe directo en
// `buzon_solicitudes`; Ingeniería, IS-PMT, Quote Creator, Servicio y RH viven en otros
// proyectos de Supabase y mandan aquí. Así la revisión diaria y el correo de «hecha»
// (trigger buzon_avisar) sirven igual para todas.
//
// SEGURIDAD
// Corre SIN verify_jwt porque el token que trae no es de este proyecto. Se valida así:
//   1. `origen` tiene que ser uno de los proyectos de la lista ORIGENES (de ahí sale `app`,
//      no del cliente).
//   2. Se le pregunta a ESE proyecto quién es el token (/auth/v1/user). Si no contesta un
//      usuario, no entra nada.
//   3. «mias» solo regresa las de ese correo en esa app.
//
// Cuerpo: { accion: "crear" | "mias", origen, apikey, token, ...campos, imagen?: {b64, tipo} }
// Desplegar:  supabase functions deploy buzon-recibir --no-verify-jwt
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ORIGENES: Record<string, string> = {
  lfvfmuykzbnylreadduh: "engineering",
  xpyhidzocnkdcfmezqoi: "is-pmt",
  leeblsvqoyaitqlmxwxh: "quotecreator",
  mgesxpjtxrbjdhkmhgod: "servicio",
  gjujgckrpnpfmpzryxua: "hr",
  lpjtnctihzkqbixswjmw: "warehouse",
};
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const txt = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const MAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[A-Za-z]{2,}$/;
const MAX_IMG = 6 * 1024 * 1024;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Solo POST" }, 405);
  const SB = Deno.env.get("SUPABASE_URL"), SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!SB || !SRV) return json({ ok: false, error: "Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY." }, 500);
  const H = { apikey: SRV, Authorization: `Bearer ${SRV}`, "Content-Type": "application/json" };
  try {
    const q = await req.json().catch(() => ({}));
    const origen = txt(q?.origen, 40);
    const app = ORIGENES[origen];
    if (!app) return json({ ok: false, error: "App no reconocida." }, 403);
    const token = txt(q?.token, 4000), apikey = txt(q?.apikey, 400);
    if (!token || !apikey) return json({ ok: false, error: "Inicia sesión de nuevo." }, 401);

    // ¿Quién es? Lo dice el proyecto de origen, no el cliente.
    const u = await fetch(`https://${origen}.supabase.co/auth/v1/user`, {
      headers: { apikey, Authorization: `Bearer ${token}` },
    });
    const user = u.ok ? await u.json().catch(() => null) : null;
    if (!user?.id) return json({ ok: false, error: "Tu sesión venció. Sal y vuelve a entrar." }, 401);
    const email = txt(user.email, 200).toLowerCase();

    if (q.accion === "mias") {
      if (!email) return json({ ok: true, filas: [] });
      const r = await fetch(
        `${SB}/rest/v1/buzon_solicitudes?app=eq.${app}&email=eq.${encodeURIComponent(email)}` +
          `&select=id,created_at,tipo,titulo,estado,respuesta,quien&order=id.desc&limit=50`,
        { headers: H },
      );
      return json({ ok: r.ok, filas: r.ok ? await r.json() : [] });
    }

    if (q.accion !== "crear") return json({ ok: false, error: "Acción no válida." }, 400);
    const titulo = txt(q.titulo, 140), descripcion = txt(q.descripcion, 5000), quien = txt(q.quien, 80);
    if (!titulo || !descripcion || !quien) return json({ ok: false, error: "Pon tu nombre, un título y la descripción." }, 400);
    const tipo = q.tipo === "mejora" ? "mejora" : "problema";
    const correo = txt(q.correo, 200).toLowerCase();

    let screenshot: string | null = null;
    if (q.imagen?.b64) {
      const tipoImg = /^image\/(png|jpeg|webp|gif)$/.test(q.imagen.tipo) ? q.imagen.tipo : "image/jpeg";
      const bytes = Uint8Array.from(atob(String(q.imagen.b64)), (c) => c.charCodeAt(0));
      if (bytes.length > MAX_IMG) return json({ ok: false, error: "La imagen pesa demasiado." }, 413);
      const ext = tipoImg.split("/")[1].replace("jpeg", "jpg");
      const ruta = `${app}/${new Date().toISOString().slice(0, 10)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const up = await fetch(`${SB}/storage/v1/object/buzon/${ruta}`, {
        method: "POST",
        headers: { apikey: SRV, Authorization: `Bearer ${SRV}`, "Content-Type": tipoImg },
        body: bytes,
      });
      if (!up.ok) return json({ ok: false, error: "No se pudo subir la imagen." }, 502);
      screenshot = ruta;
    }

    const ins = await fetch(`${SB}/rest/v1/buzon_solicitudes`, {
      method: "POST",
      headers: { ...H, Prefer: "return=representation" },
      body: JSON.stringify({
        app, tipo, titulo, descripcion, quien,
        email: email || null,
        user_id: null,
        correo_aviso: MAIL_RE.test(correo) ? correo : null,
        screenshot,
        pantalla: txt(q.pantalla, 300) || null,
      }),
    });
    if (!ins.ok) return json({ ok: false, error: "No se guardó: " + txt(await ins.text(), 200) }, 502);
    const fila = (await ins.json())?.[0];
    return json({ ok: true, id: fila?.id });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
