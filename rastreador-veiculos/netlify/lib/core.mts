// Núcleo do rastreador de veículos. Dados no Netlify Blobs (loja "rastreio").
// Chaves:
//   cfg                       configuração da empresa (nome, WhatsApp, planos)
//   cli/<id>                  cliente (quem paga a mensalidade)
//   vei/<id>                  veículo
//   imei/<identificador>      -> id do veículo (identificador do rastreador ou do celular)
//   pos/<vei>                 última posição + estado (cerca, último alerta)
//   h/<vei>/<AAAA-MM-DD>/<HH> pontos do histórico daquela hora (horário de Brasília)
//   al/<cli>/<t>-<rnd>        alerta (velocidade, cerca, ignição)
//   ses/<token>               sessão de login
//   lnk/<token>               link de compartilhamento
//   novo/<identificador>      aparelho que mandou posição mas ainda não está cadastrado
import { getStore } from "@netlify/blobs";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export type Config = { empresa: string; whatsapp: string; cidade: string; planos: string; toleranciaDias: number };
export type Cliente = {
  id: string; nome: string; fone: string; doc: string; senha: string; // senha = hash scrypt
  mensalidade: number; vencDia: number; pagoAte: string; bloqueado: boolean; obs: string; criado: number;
};
export type Veiculo = {
  id: string; cli: string; nome: string; placa: string; imei: string; tipo: string; cor: string;
  limite: number; cerca: { lat: number; lng: number; raio: number } | null; criado: number;
};
export type Ponto = { lat: number; lng: number; t: number; v: number; r: number; ign: boolean | null; bat: number | null };
export type Estado = Ponto & { recebido: number; dentro: boolean | null; alVel: number; ignAnt: boolean | null; hist: number; hp: { lat: number; lng: number } | null };
export type Alerta = { t: number; vei: string; tipo: "velocidade" | "saiu" | "voltou" | "ignicao_on" | "ignicao_off"; txt: string; lat: number; lng: number };

export const db = () => getStore({ name: "rastreio", consistency: "strong" });

export const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
export const erro = (msg: string, status = 400) => json({ erro: msg }, status);

export const aleatorio = (n: number) => {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  const b = randomBytes(n);
  let s = "";
  for (let i = 0; i < n; i++) s += abc[b[i] % abc.length];
  return s;
};
export const texto = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
export const fone = (v: unknown): string | null => {
  let d = String(v ?? "").replace(/\D/g, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  return d.length === 10 || d.length === 11 ? d : null;
};
export const idImei = (v: unknown) => String(v ?? "").trim().replace(/[^0-9A-Za-z_-]/g, "").slice(0, 40);

// ---------- senhas ----------
const scryptP = (s: string, sal: Buffer) =>
  new Promise<Buffer>((ok, falha) => scrypt(s, sal, 32, (e, k) => (e ? falha(e) : ok(k))));
export async function hashSenha(s: string) {
  const sal = randomBytes(16);
  return sal.toString("hex") + ":" + (await scryptP(s, sal)).toString("hex");
}
export async function confereSenha(s: string, h: string) {
  const [sal, k] = String(h || "").split(":");
  if (!sal || !k) return false;
  const a = await scryptP(s, Buffer.from(sal, "hex")), b = Buffer.from(k, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
const iguais = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export const ehChaveAdmin = (k: unknown) => {
  const a = Netlify.env.get("ADMIN_CHAVE") || "";
  return !!a && typeof k === "string" && iguais(k, a);
};

// ---------- horário de Brasília ----------
const BR = (t: number) => new Date(t - 3 * 3600_000).toISOString();
export const diaDe = (t: number) => BR(t).slice(0, 10);
export const horaDe = (t: number) => BR(t).slice(11, 13);
export const hojeBR = () => diaDe(Date.now());

// ---------- leitura/gravação ----------
export async function lerJSON<T>(k: string) { return (await db().get(k, { type: "json" })) as T | null; }
export const gravar = (k: string, v: unknown) => db().setJSON(k, v);

export async function lerConfig(): Promise<Config> {
  const c = await lerJSON<Config>("cfg");
  return { empresa: "Rastreamento", whatsapp: "", cidade: "", planos: "", toleranciaDias: 5, ...(c || {}) };
}
export async function listar<T>(prefixo: string): Promise<T[]> {
  const { blobs } = await db().list({ prefix: prefixo });
  const l = await Promise.all(blobs.map((b) => lerJSON<T>(b.key)));
  return l.filter(Boolean) as T[];
}
export const clientes = () => listar<Cliente>("cli/");
export const veiculos = () => listar<Veiculo>("vei/");
export const lerVeiculo = (id: string) => /^[a-z0-9]{4,20}$/.test(id) ? lerJSON<Veiculo>("vei/" + id) : Promise.resolve(null);
export const lerCliente = (id: string) => /^[a-z0-9]{4,20}$/.test(id) ? lerJSON<Cliente>("cli/" + id) : Promise.resolve(null);
export const lerEstado = (vei: string) => lerJSON<Estado>("pos/" + vei);

// Situação do pagamento: em dia, vencido (dentro da tolerância) ou atrasado.
export function situacao(c: Cliente, tol: number) {
  if (!c.pagoAte) return "em_dia";
  const hoje = hojeBR();
  if (c.pagoAte >= hoje) return "em_dia";
  const lim = new Date(Date.parse(c.pagoAte + "T12:00:00Z") + tol * 86400_000).toISOString().slice(0, 10);
  return hoje <= lim ? "vencido" : "atrasado";
}

// Distância em metros entre dois pontos.
export function metros(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, r = Math.PI / 180;
  const dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

// ---------- histórico ----------
export async function lerDia(vei: string, dia: string): Promise<Ponto[]> {
  const { blobs } = await db().list({ prefix: `h/${vei}/${dia}/` });
  const horas = await Promise.all(blobs.map((b) => lerJSON<Ponto[]>(b.key)));
  return horas.flatMap((h) => h || []).sort((a, b) => a.t - b.t);
}

// Resumo de um dia: km rodados, velocidade máxima, tempo em movimento e paradas (≥ 5 min).
export function resumo(p: Ponto[]) {
  let km = 0, max = 0, mov = 0;
  const paradas: { lat: number; lng: number; de: number; ate: number }[] = [];
  let ini: Ponto | null = null;
  for (let i = 0; i < p.length; i++) {
    max = Math.max(max, p[i].v);
    if (i) {
      const d = metros(p[i - 1], p[i]), dt = p[i].t - p[i - 1].t;
      if (d < 5000 || d / Math.max(1, dt / 1000) < 70) km += d / 1000; // ignora salto absurdo de GPS
      if (p[i].v > 3 || d > 30) mov += Math.min(dt, 10 * 60_000);
    }
    const parado = p[i].v <= 3;
    if (parado && !ini) ini = p[i];
    if ((!parado || i === p.length - 1) && ini) {
      const fim = parado ? p[i] : p[i - 1] || ini;
      if (fim.t - ini.t >= 5 * 60_000) paradas.push({ lat: ini.lat, lng: ini.lng, de: ini.t, ate: fim.t });
      ini = null;
    }
  }
  return { km: Math.round(km * 10) / 10, max: Math.round(max), movimentoMin: Math.round(mov / 60_000), paradas };
}

export async function lerCorpo(req: Request): Promise<Record<string, any>> {
  try {
    const t = await req.text();
    if (t.length > 200_000) return {};
    const j = JSON.parse(t || "{}");
    return j && typeof j === "object" ? j : {};
  } catch { return {}; }
}
