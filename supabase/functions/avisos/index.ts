// Edge Function: avisos
// ---------------------------------------------------------------------------
// La puerta de la pantalla de Avisos. Revisa QUIÉN llama y reenvía a Quote
// Creator, que es donde vive la lista de destinatarios.
//
// POR QUÉ HAY DOS FUNCIONES Y NO UNA. La llave del endpoint de allá
// (`MAIL_DEST_KEY`) no puede bajar al navegador: AdminAppISO es una SPA de
// Vite y todo lo que toca el navegador es público. Así que la llave vive aquí,
// del lado del servidor, y el navegador sólo manda su sesión.
//
// LA REGLA, la misma de `acceso`: esconder el botón no es el permiso. Quien
// sepa llamar esta función puede intentar lo que el botón hace aunque no lo
// vea, así que el rol se vuelve a revisar AQUÍ, en cada llamada.
//
// Quién entra: `direccion` y `administracion`. Decisión de Fran el 17-dic-2026.
// No se gobierna con `admin_accesos` —ése es el candado de las CUENTAS, y
// quien administra cuentas no es necesariamente quien decide a quién le llegan
// los correos de material.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SB = Deno.env.get("SUPABASE_URL")!;
const SRV = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LLAVE = (Deno.env.get("MAIL_DEST_KEY") ?? "").trim();
const DESTINO = Deno.env.get("MAIL_DEST_URL")
  ?? "https://leeblsvqoyaitqlmxwxh.supabase.co/functions/v1/mail-destinatarios";

/** Los roles que pueden cambiar quién recibe los correos. */
const PUEDEN = new Set(["direccion", "administracion"]);

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  if (!LLAVE) {
    return json({ ok: false, error: "Falta MAIL_DEST_KEY en el despliegue de AdminAppISO. Avísale a Fran." }, 500);
  }

  try {
    // ── Quién llama ────────────────────────────────────────────────────────
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const ru = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: SRV, Authorization: `Bearer ${jwt}` } });
    if (!ru.ok) return json({ ok: false, error: "No autorizado." }, 401);
    const quien = await ru.json();

    // Con la LLAVE DE SERVICIO a propósito: el rol de quien pregunta no puede
    // depender de sus propios permisos de lectura. Si dependiera, una política
    // mal puesta devolvería `role` en null y la puerta se abriría sola.
    const rp = await fetch(
      `${SB}/rest/v1/profiles?id=eq.${quien.id}&select=full_name,role,activo`,
      { headers: { apikey: SRV, Authorization: `Bearer ${SRV}` } });
    const yo = rp.ok ? (await rp.json())?.[0] : null;

    if (!yo) return json({ ok: false, error: "Tu cuenta no tiene perfil en esta app." }, 403);
    if (yo.activo === false) return json({ ok: false, error: "Tu cuenta está dada de baja." }, 403);
    if (!PUEDEN.has(String(yo.role || ""))) {
      return json({ ok: false, error: "Sólo dirección y administración cambian los avisos." }, 403);
    }

    const body = await req.json().catch(() => ({}));

    /*
     * QUIÉN LO PIDIÓ QUEDA ESCRITO.
     *
     * La nota la pone esta función y no la pantalla: lo que manda el navegador
     * se puede escribir a mano, y un rastro que el interesado puede teclear no
     * es un rastro. Aquí ya sabemos quién es por su sesión.
     */
    const salida = { ...body } as Record<string, unknown>;
    const soyYo = yo.full_name || quien.email || "alguien";
    const accion = String(body?.accion || "");
    if (accion === "agregar") {
      const hoy = new Date().toISOString().slice(0, 10);
      salida.nota = `Lo agregó ${soyYo} el ${hoy}`;
    }
    if (accion === "guardar_aviso") salida.quien = soyYo;
    /* Un envío manual lleva firma en el pie: un correo de la empresa que nadie
       sabe quién mandó es el que acaba contestándose a `isonotifies@`. */
    if (accion === "enviar") {
      const d = (salida.datos ?? {}) as Record<string, unknown>;
      const pie = String(d.nota ?? "").trim();
      salida.datos = { ...d, nota: (pie ? pie + "\n\n" : "") + `Lo mandó ${soyYo} desde AdminAppISO.` };
    }

    const r = await fetch(DESTINO, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-iso-key": LLAVE },
      body: JSON.stringify(salida),
      signal: AbortSignal.timeout(20_000),
    });
    const d = await r.json().catch(() => ({}));

    // El 403 de allá significa que las dos llaves no coinciden, no que a esta
    // persona le falte permiso — ya se revisó arriba. Decirlo por su nombre
    // evita la media tarde de pensar que es el rol.
    if (r.status === 403) {
      return json({ ok: false, error: "Quote Creator no reconoció la llave: MAIL_DEST_KEY tiene que ser la MISMA en las dos apps." }, 502);
    }
    if (!r.ok || d?.ok === false) {
      return json({ ok: false, error: d?.error || `Quote Creator contestó ${r.status}.` }, 502);
    }
    return json(d);
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});
