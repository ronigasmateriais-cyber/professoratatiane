// /gps — recebe as posições dos rastreadores.
// Aceita:
//   1) protocolo OsmAnd (o mesmo do app gratuito "Traccar Client"): ?id=&lat=&lon=&timestamp=&speed=(nós)&bearing=&batt=
//      por GET ou POST (na URL ou no corpo como formulário);
//   2) JSON do Traccar Client novo: {device_id, location:{timestamp, coords:{latitude, longitude, speed(m/s), heading}, battery:{level}}}
//      ("location" também pode vir como lista);
//   3) JSON de encaminhamento do servidor Traccar (rastreadores de chip, ex. GT06/Suntech):
//      {device:{uniqueId}, position:{latitude, longitude, speed(nós), course, fixTime, attributes:{ignition, batteryLevel}}};
//   4) JSON da página /celular deste site: {id, lat, lon, kmh, rumo, t, bat}.
import type { Config } from "@netlify/functions";
import {
  aleatorio, db, diaDe, gravar, horaDe, idImei, lerEstado, lerJSON, lerVeiculo, metros,
  type Alerta, type Estado, type Ponto,
} from "../lib/core.mts";

type Entrada = { imei: string; p: Ponto };
const n = (v: unknown) => { const x = typeof v === "number" ? v : parseFloat(String(v ?? "")); return isFinite(x) ? x : NaN; };
const tempo = (v: unknown) => {
  if (v == null || v === "") return Date.now();
  const x = Number(v);
  if (isFinite(x)) return x > 1e12 ? x : x * 1000;
  const d = Date.parse(String(v));
  return isFinite(d) ? d : Date.now();
};
const bool = (v: unknown) => v === true || v === "true" || v === 1 || v === "1" ? true : v === false || v === "false" || v === 0 || v === "0" ? false : null;
const bat = (v: unknown) => { let x = n(v); if (!isFinite(x)) return null; if (x <= 1 && x >= 0 && String(v).includes(".")) x *= 100; return Math.round(Math.max(0, Math.min(100, x))); };

function ponto(lat: number, lng: number, t: number, kmh: number, r: number, ign: boolean | null, b: number | null): Ponto | null {
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (lat === 0 && lng === 0)) return null;
  const agora = Date.now();
  if (t > agora + 5 * 60_000) t = agora; // relógio do aparelho adiantado
  return { lat: +lat.toFixed(6), lng: +lng.toFixed(6), t, v: isFinite(kmh) ? Math.max(0, Math.round(kmh)) : 0, r: isFinite(r) ? Math.round(r) % 360 : 0, ign, bat: b };
}

function ler(params: URLSearchParams, corpo: any): Entrada[] {
  const out: Entrada[] = [];
  const q = (k: string) => params.get(k);
  if (q("id") || q("deviceid")) {
    const p = ponto(n(q("lat")), n(q("lon") ?? q("lng")), tempo(q("timestamp")), n(q("speed")) * 1.852, n(q("bearing") ?? q("heading")), bool(q("ignition")), bat(q("batt")));
    if (p) out.push({ imei: idImei(q("id") || q("deviceid")), p });
  }
  if (corpo && typeof corpo === "object") {
    if (corpo.device_id && corpo.location) {
      for (const l of [].concat(corpo.location)) {
        const c = (l as any)?.coords || {};
        const sp = n(c.speed);
        const p = ponto(n(c.latitude), n(c.longitude), tempo((l as any).timestamp), sp >= 0 ? sp * 3.6 : 0, n(c.heading), null, bat((l as any).battery?.level));
        if (p) out.push({ imei: idImei(corpo.device_id), p });
      }
    } else if (corpo.position && corpo.device) {
      const o = corpo.position, a = o.attributes || {};
      const p = ponto(n(o.latitude), n(o.longitude), tempo(o.fixTime || o.deviceTime), n(o.speed) * 1.852, n(o.course), bool(a.ignition), bat(a.batteryLevel));
      if (p) out.push({ imei: idImei(corpo.device.uniqueId), p });
    } else if (corpo.id && corpo.lat != null) {
      const p = ponto(n(corpo.lat), n(corpo.lon ?? corpo.lng), tempo(corpo.t), n(corpo.kmh), n(corpo.rumo), bool(corpo.ign), bat(corpo.bat));
      if (p) out.push({ imei: idImei(corpo.id), p });
    }
  }
  return out.filter((e) => e.imei);
}

async function alerta(cli: string, a: Alerta) {
  await gravar(`al/${cli}/${a.t}-${aleatorio(4)}`, a);
}

async function registrar({ imei, p }: Entrada) {
  const vid = (await db().get("imei/" + imei, { type: "text" }));
  const v = vid ? await lerVeiculo(vid) : null;
  if (!v) { // aparelho ainda não cadastrado: fica na lista do dono para vincular
    await gravar("novo/" + imei, { imei, t: Date.now(), lat: p.lat, lng: p.lng });
    return;
  }
  const ant = await lerEstado(v.id);
  if (ant && p.t < ant.t - 60_000) { // ponto antigo chegando atrasado (aparelho estava sem sinal): só histórico
    await historico(v.id, p, true);
    return;
  }
  const e: Estado = { ...p, recebido: Date.now(), dentro: ant?.dentro ?? null, alVel: ant?.alVel || 0, ignAnt: ant?.ign ?? null, hist: ant?.hist || 0, hp: ant?.hp || null };
  if (e.ign == null && ant?.ign != null && Date.now() - ant.t < 30 * 60_000) e.ign = ant.ign;

  if (v.limite > 0 && p.v > v.limite && p.t - e.alVel > 10 * 60_000) {
    e.alVel = p.t;
    await alerta(v.cli, { t: p.t, vei: v.id, tipo: "velocidade", txt: `${v.nome} a ${p.v} km/h (limite ${v.limite})`, lat: p.lat, lng: p.lng });
  }
  if (v.cerca) {
    const dentro = metros(p, v.cerca) <= v.cerca.raio;
    if (e.dentro === true && !dentro) await alerta(v.cli, { t: p.t, vei: v.id, tipo: "saiu", txt: `${v.nome} saiu da cerca`, lat: p.lat, lng: p.lng });
    if (e.dentro === false && dentro) await alerta(v.cli, { t: p.t, vei: v.id, tipo: "voltou", txt: `${v.nome} voltou para a cerca`, lat: p.lat, lng: p.lng });
    e.dentro = dentro;
  } else e.dentro = null;
  if (p.ign != null && ant?.ign != null && p.ign !== ant.ign)
    await alerta(v.cli, { t: p.t, vei: v.id, tipo: p.ign ? "ignicao_on" : "ignicao_off", txt: `${v.nome}: ignição ${p.ign ? "ligada" : "desligada"}`, lat: p.lat, lng: p.lng });

  // histórico: no máximo 1 ponto a cada 5 s andando; parado, 1 a cada 2 min
  const parado = p.v <= 3 && e.hp && metros(e.hp, p) < 25;
  if (!e.hist || p.t - e.hist >= (parado ? 120_000 : 5_000) || (p.ign != null && ant?.ign != null && p.ign !== ant.ign)) {
    await historico(v.id, p, false);
    e.hist = p.t; e.hp = { lat: p.lat, lng: p.lng };
  }
  await gravar("pos/" + v.id, e);
}

async function historico(vei: string, p: Ponto, ordenar: boolean) {
  const k = `h/${vei}/${diaDe(p.t)}/${horaDe(p.t)}`;
  const l = (await lerJSON<Ponto[]>(k)) || [];
  if (l.length >= 2000) return;
  l.push(p);
  if (ordenar) l.sort((a, b) => a.t - b.t);
  await gravar(k, l);
}

export default async (req: Request) => {
  const url = new URL(req.url);
  let params = url.searchParams, corpo: any = null;
  if (req.method === "POST") {
    const t = (await req.text()).slice(0, 500_000);
    const tipo = req.headers.get("content-type") || "";
    if (tipo.includes("json") || /^\s*[\[{]/.test(t)) { try { corpo = JSON.parse(t); } catch { /* ignora */ } }
    else if (t) { const f = new URLSearchParams(t); for (const [k, v] of f) if (!params.has(k)) params.append(k, v); }
  }
  const lista = Array.isArray(corpo) ? corpo.flatMap((c) => ler(new URLSearchParams(), c)) : ler(params, corpo);
  if (!lista.length) return new Response("sem posição", { status: req.method === "GET" && !params.size ? 200 : 400 });
  lista.sort((a, b) => a.p.t - b.p.t);
  for (const e of lista.slice(0, 200)) await registrar(e);
  return new Response("ok", { status: 200, headers: { "access-control-allow-origin": "*" } });
};

export const config: Config = { path: "/gps" };
