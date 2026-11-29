// Configuração da empresa (nome, WhatsApp, preço, horário, cidade, loja, motos), lida da API.
// Usa a cópia guardada no aparelho para abrir rápido e atualiza em seguida.
var CFG = (function () { try { return JSON.parse(localStorage.getItem("meugas_cfg") || "null"); } catch (e) { return null; } })() || { empresa: "Meu Gás", whatsapp: "", preco: "", horario: "", cidade: "", loja: null, motos: [] };
function pegaConfig() {
  return fetch("/api/config").then(function (r) { return r.json(); }).then(function (c) {
    if (c && c.empresa) { CFG = c; try { localStorage.setItem("meugas_cfg", JSON.stringify(c)); } catch (e) {} }
    return CFG;
  }).catch(function () { return CFG; });
}
function linkWhats(msg) { return CFG.whatsapp ? "https://wa.me/" + CFG.whatsapp + (msg ? "?text=" + encodeURIComponent(msg) : "") : ""; }
