// Identifica o projeto; não é senha. Quem pode ver e editar é definido nas regras do Firestore.
const FIREBASE = {
  apiKey: "AIzaSyBfxbfIPIsV-CCdCH3CGc4P3vJ_FZOYS4U",
  authDomain: "maratona-mcu-ba121.firebaseapp.com",
  projectId: "maratona-mcu-ba121",
  storageBucket: "maratona-mcu-ba121.firebasestorage.app",
  messagingSenderId: "798725925782",
  appId: "1:798725925782:web:88d6410967b93a6d278bb7",
};
const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
const NIVEIS = ["", "Opcional", "Baixa", "Média", "Alta", "Essencial"];
let nivelMinimo = 1; // filtro de importância da lista
const ROTULOS = {
  visto: "✓ Assistido", falta: "Falta ver", assistindo: "▶ Assistindo agora", pulado: "Pulou",
};
const FILTROS = {
  todos: () => true,
  faltam: (f) => f.status === "falta" || f.status === "assistindo",
  vistos: (f) => f.status === "visto",
  pulados: (f) => f.status === "pulado",
};
const NOTAS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const NOME_VALIDO = /^[A-Za-z0-9]+([ ._-][A-Za-z0-9]+)*$/;
const PRINCIPAL = "maratona";      // lista guardada à parte, que só existe no perfil de duas pessoas
const ID_LISTA = /^[A-Za-z0-9]{20}$/;
const ID_ITEM = /^i[a-z0-9]{8}$/;
const MAX_ITENS = 200;
const $ = (seletor) => document.querySelector(seletor);

const vazio = () => ({
  usuario: null, daMaratona: null, admin: false, pagina: null, edicoes: null, posteres: {}, perfis: {}, abertas: new Set(),
  dei: [],          // quem pode ver a minha lista
  faltaImportar: false,
  acessos: {},      // pedidos de acesso; só o administrador recebe
  acessosLidos: false,
  faltaRegra: false,
  recebi: [],       // de quem eu posso ver a lista
  minhas: null,     // listas do meu perfil: favorita, fora, editada e as notas de cada uma
  colecoes: {},     // nome e títulos das listas personalizadas; null quando não existe
  faltaListas: false,
  convites: {},     // convites para listas, enviados e recebidos
  duelos: {},       // duelos pendentes e aceitos em que estou
  faltaConvites: false,
  oponente: null,   // { chave, fonte } notas do outro lado do duelo aberto
  soAmbos: false,
  renomear: null,   // { id, texto } enquanto troco um nome
  envio: null,      // rascunho de convite ou duelo
  tmdb: null,       // chave de leitura do TMDB; fica no Firebase, nunca neste código
  watchmode: null,  // chave do Watchmode, que dá os links diretos dos streamings; também só no Firebase
  streamings: {},   // links do Watchmode de cada filme aberto
  pontos: {},       // pontos dos amigos em cada jogo
  cruzada: null,    // cruzada do dia: grade, letras e pontos
  jogo: null,       // jogo de adivinhar o filme: lista, partida de hoje, pontos e treino
  filmeDoDia: undefined, // sugestão do dia; null se a busca falhou
  emAlta: undefined, // filmes e séries do dia no TMDB; null se a busca falhou
  avaliacoes: {},   // minhas avaliações individuais, pelo número no TMDB
  faltaAvaliacoes: false,
  avaliando: null,  // rascunho de nota e comentário na página do filme
  fichas: {},       // dados de filmes já buscados no TMDB
  enderecos: {},    // links diretos de cada filme nos streamings
  artes: {},        // artes de filmes já buscadas, para a capa do perfil
  caixas: {},       // campos de pesquisa, guardados para não perder o que foi digitado
  editor: null,     // rascunho da lista que estou criando ou editando
  visita: null,     // { uid, edicoes, minhas } quando estou no perfil de um amigo
  rascunho: { nome: null, amigo: "" },
});
let estado = vazio();
let acoes = {};      // gravações no Firestore, definidas após o login
let filmes = [];     // títulos da lista aberta
let modo = "meu";    // "meu", "visita" (lista de um amigo) ou "previa" (lista que ainda não é minha)

function criar(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

let relogio;
function avisar(texto, some = false) {
  clearTimeout(relogio);
  $("#aviso").textContent = texto;
  if (some) relogio = setTimeout(() => { $("#aviso").textContent = ""; }, 4000);
}

class Aviso extends Error {}      // mensagem que pode ser mostrada como está

const semAcento = (texto) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function limparNome(texto) {
  const nome = semAcento(texto).replace(/[^A-Za-z0-9 ._-]/g, "").replace(/([ ._-])[ ._-]+/g, "$1")
    .replace(/^[ ._-]+/, "").slice(0, 30).replace(/[ ._-]+$/, "");
  return nome.length < 2 ? "Perfil" : nome;
}
function porId(docs) {
  const itens = {};
  docs.forEach((d) => { itens[d.id] = d.data(); });
  return itens;
}

const formatar = (nota) => nota.toLocaleString("pt-BR");

function elo(classe, texto, href) {
  const a = criar("a", classe, texto);
  a.href = href;
  return a;
}
// Todo nome de pessoa leva ao perfil dela. Quem pediu acesso e ainda não entrou não tem perfil.
function pessoa(uid, texto = nomeDe(uid)) {
  if (uid === estado.usuario.uid) return elo("pessoa", texto, "#perfil");
  return estado.perfis[uid] ? elo("pessoa", texto, `#amigo/${encodeURIComponent(uid)}`) : criar("span", "", texto);
}
// Junta textos e elementos num só elemento.
function compor(tag, classe, ...partes) {
  const el = criar(tag, classe);
  el.append(...partes);
  return el;
}
function acionar(classe, texto, aoClicar) {
  const botao = criar("button", classe, texto);
  botao.type = "button";
  botao.onclick = aoClicar;
  return botao;
}
// Opção de ligar e desligar. O site não usa checkbox à mostra: é sempre este interruptor.
function interruptor(chave, texto, ligado, aoMudar) {
  const entrada = criar("input");
  entrada.type = "checkbox";
  entrada.setAttribute("role", "switch");
  entrada.checked = ligado;
  entrada.dataset.chave = chave;
  entrada.onchange = () => aoMudar(entrada.checked);
  return compor("label", "interruptor", entrada, texto);
}
// Caixa de seleção do site: a lista aberta segue o mesmo visual em qualquer navegador e, no celular, sobe como um painel.
// opcoes: [valor, nome, enfeite?]. Se aoMudar devolver false, a escolha não vale.
let listaAberta = null;
function seletor(chave, rotulo, valor, opcoes, aoMudar, classe = "") {
  const botao = acionar(`seletor ${classe}`.trim(), undefined, () => (listaAberta?.chave === chave ? fecharLista() : abrirLista(botao)));
  const mostrar = () => {
    const [, nome, enfeite] = opcoes.find(([v]) => v === valor) ?? opcoes[0];
    botao.replaceChildren(...(enfeite ? [enfeite()] : []), criar("span", "nome-opcao", nome));
  };
  botao.dataset.chave = chave;
  botao.setAttribute("role", "combobox");
  botao.setAttribute("aria-haspopup", "listbox");
  botao.setAttribute("aria-expanded", "false");
  botao.setAttribute("aria-label", rotulo);
  botao.dados = {
    rotulo, opcoes, atual: () => valor,
    escolher(novo) {
      if (novo === valor || aoMudar(novo) === false) return;
      valor = novo;
      mostrar();
    },
  };
  botao.onkeydown = teclaNoSeletor;
  mostrar();
  return botao;
}
function abrirLista(botao) {
  fecharLista();
  fecharMenus();
  const { rotulo, opcoes, atual } = botao.dados;
  const lista = criar("ul", "opcoes");
  lista.id = "opcoes";
  lista.setAttribute("role", "listbox");
  lista.setAttribute("aria-label", rotulo);
  const itens = opcoes.map(([valor, nome, enfeite], i) => {
    const item = compor("li", "", ...(enfeite ? [enfeite()] : []), criar("span", "nome-opcao", nome));
    item.id = `opcao-${i}`;
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(valor === atual()));
    item.onclick = () => escolherOpcao(i);
    item.onpointermove = () => marcarOpcao(i, false);
    return item;
  });
  lista.append(...itens);
  const titulo = criar("p", "", rotulo);
  titulo.setAttribute("aria-hidden", "true");
  const fundo = compor("div", "fundo-opcoes", compor("div", "painel-opcoes", titulo, lista));
  fundo.onclick = (e) => { if (e.target === fundo) fecharLista(); };
  // O foco continua no botão, para o teclado seguir funcionando.
  fundo.onpointerdown = (e) => { if (e.pointerType === "mouse") e.preventDefault(); };
  document.body.append(fundo);
  listaAberta = { chave: botao.dataset.chave, botao, fundo, itens, marcada: 0, busca: "", ultima: 0 };
  botao.setAttribute("aria-expanded", "true");
  botao.setAttribute("aria-controls", "opcoes");
  botao.focus({ preventScroll: true });
  posicionarLista();
  marcarOpcao(Math.max(0, opcoes.findIndex(([v]) => v === atual())));
}
// No computador a lista fica colada na caixa, para baixo ou, sem espaço, para cima.
function posicionarLista() {
  const { botao, fundo } = listaAberta;
  const caixa = botao.getBoundingClientRect();
  const painel = fundo.firstChild;
  const abaixo = innerHeight - caixa.bottom - 16;
  const acima = caixa.top - 16;
  const sobe = abaixo < Math.min(painel.scrollHeight, 320) && acima > abaixo;
  fundo.classList.toggle("sobe", sobe);
  const largura = Math.min(Math.max(caixa.width, 224), innerWidth - 16);
  painel.style.setProperty("--x", `${Math.max(8, Math.min(caixa.left, innerWidth - largura - 8))}px`);
  painel.style.setProperty("--y", `${sobe ? innerHeight - caixa.top + 6 : caixa.bottom + 6}px`);
  painel.style.setProperty("--largura", `${largura}px`);
  painel.style.setProperty("--altura", `${Math.min(320, sobe ? acima : abaixo)}px`);
}
function marcarOpcao(i, rolar = true) {
  const { itens, botao } = listaAberta;
  listaAberta.marcada = i;
  itens.forEach((item, n) => item.classList.toggle("marcada", n === i));
  botao.setAttribute("aria-activedescendant", itens[i].id);
  if (rolar) itens[i].scrollIntoView({ block: "nearest" });
}
function escolherOpcao(i) {
  const { dados } = listaAberta.botao;
  fecharLista();
  dados.escolher(dados.opcoes[i][0]);
}
function fecharLista() {
  if (!listaAberta) return;
  const { botao, fundo } = listaAberta;
  listaAberta = null;
  fundo.remove();
  botao.setAttribute("aria-expanded", "false");
  botao.removeAttribute("aria-controls");
  botao.removeAttribute("aria-activedescendant");
}
// A tela foi redesenhada com a lista aberta: liga a lista à caixa nova, ou fecha se ela sumiu.
function religarLista() {
  if (!listaAberta || listaAberta.botao.isConnected) return;
  const novo = $(`[data-chave="${listaAberta.chave}"]`);
  const { marcada, itens } = listaAberta;
  if (novo?.dados?.opcoes.length === itens.length) { abrirLista(novo); marcarOpcao(marcada); } else fecharLista();
}
function teclaNoSeletor(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!listaAberta) {
    if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    abrirLista(e.currentTarget);
    return;
  }
  const { itens, marcada } = listaAberta;
  const ir = { ArrowDown: Math.min(marcada + 1, itens.length - 1), ArrowUp: Math.max(marcada - 1, 0), Home: 0, End: itens.length - 1 }[e.key];
  if (e.key === "Tab") { fecharLista(); return; }
  if (ir !== undefined) marcarOpcao(ir);
  else if (e.key === "Escape") fecharLista();
  else if (e.key === "Enter" || (e.key === " " && !listaAberta.busca)) escolherOpcao(marcada);
  else if (e.key.length === 1) {
    // Digitar o começo do nome leva até a opção.
    listaAberta.busca = Date.now() - listaAberta.ultima < 700 ? listaAberta.busca + e.key : e.key;
    listaAberta.ultima = Date.now();
    const busca = semAcento(listaAberta.busca).toLowerCase();
    const achada = itens.findIndex((item) => semAcento(item.querySelector(".nome-opcao").textContent).toLowerCase().startsWith(busca));
    if (achada >= 0) marcarOpcao(achada);
  } else return;
  e.preventDefault();
  e.stopPropagation();
}
// Se a página se mexe (um pôster que carrega já basta), a lista acompanha a caixa; só fecha se a caixa sair da tela.
function acompanharCaixa() {
  if (!listaAberta) return;
  const { top, bottom } = listaAberta.botao.getBoundingClientRect();
  if (!matchMedia("(max-width: 40rem)").matches && (bottom < $("#topo").offsetHeight || top > innerHeight)) fecharLista();
  else posicionarLista();
}
addEventListener("scroll", acompanharCaixa, { passive: true });
addEventListener("resize", acompanharCaixa);
addEventListener("hashchange", () => fecharLista());

async function copiarTexto(texto, aviso = "Link copiado") {
  try {
    await navigator.clipboard.writeText(texto);
    avisar(aviso, true);
    return true;
  } catch {
    return false;
  }
}

/* ---------- Animações ---------- */

// A tela é refeita a cada gravação. Guardar a hora de cada momento deixa a animação continuar de onde estava.
const momentos = {};
const semMovimento = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function animar(el, momento, duracao, quadros, opcoes = {}) {
  const passou = Date.now() - (momentos[momento] ?? 0);
  if (passou >= duracao || semMovimento()) return;
  el.animate(quadros, { duration: duracao, ...opcoes }).currentTime = passou;
}
function acenderEstrelas(estrelas, momento, nota) {
  if (nota == null) return;
  animar(estrelas, momento, 650, [{ "--pct": "0%" }, { "--pct": `${nota * 20}%` }], { easing: `steps(${Math.ceil(nota)})` });
  animar(estrelas, momento, 900, [{ scale: 1 }, { scale: 1, offset: 0.65 }, { scale: 1.12, offset: 0.8 }, { scale: 1 }]);
}

// Muda o status de um filme da lista aberta, com o carimbo e a festa de quem termina.
async function mudarStatus(f, status, nota) {
  const feito = (s) => s === "visto" || s === "pulado";
  const termina = feito(status) && !feito(f.status) && filmes.every((i) => i.numero === f.numero || feito(i.status));
  if (nota != null) momentos[`nota-${f.numero}`] = Date.now();
  if (status === "visto" && f.status !== "visto") momentos[`carimbo-${f.numero}`] = Date.now();
  const { nome } = montarLista(f.lista, estado);
  if (await acoes.salvarFilme(f, status, nota) && termina) festejar(nome);
}

function festejar(nome, titulo = "Lista completa!") {
  $(".festa")?.remove();
  const festa = compor("div", "festa", compor("div", "festa-texto", criar("strong", "", titulo), criar("span", "", nome)));
  festa.setAttribute("role", "status");
  if (!semMovimento()) {
    for (let i = 0; i < 44; i += 1) {
      const pipoca = criar("i");
      pipoca.style.left = `${Math.random() * 100}%`;
      pipoca.style.scale = String(0.6 + Math.random() * 0.8);
      pipoca.style.animationDelay = `${Math.random() * 1.6}s`;
      pipoca.style.animationDuration = `${2.2 + Math.random() * 1.8}s`;
      festa.append(pipoca);
    }
  }
  const sair = () => festa.remove();
  festa.onclick = sair;
  setTimeout(sair, 6000);
  document.body.append(festa);
}

/* ---------- Listas ---------- */

// A maratona é de duas pessoas só. Sobre mim, o próprio acesso responde; sobre os outros, a lista de donos.
function temMaratona(uid) {
  if (uid === estado.usuario.uid && estado.daMaratona !== null) return estado.daMaratona;
  const { donos } = estado.pagina;
  return Array.isArray(donos) && donos.includes(uid);
}
const donoDe = (fonte) => fonte.uid ?? fonte.usuario.uid;

// Junta os títulos de uma lista com as notas de uma pessoa (eu ou o amigo visitado).
function montarLista(id, fonte) {
  const minha = fonte.minhas?.[id];
  const base = { id, minha, favorita: Boolean(minha?.favorita), dono: null, descricao: "", nome: "", itens: [] };
  let marcas;
  let itens;
  if (id === PRINCIPAL) {
    marcas = fonte.edicoes ?? {};
    itens = estado.pagina.filmes;
    base.nome = estado.pagina.titulo;
  } else {
    const c = estado.colecoes[id];
    if (!c) return { ...base, situacao: c === null ? "sumiu" : "carregando", nome: c === null ? "Lista indisponível" : "Carregando…" };
    marcas = minha?.marcas ?? {};
    itens = (Array.isArray(c.itens) ? c.itens : []).filter((i) => i && ID_ITEM.test(i.id))
      .map(limparItem).map(({ id: numero, nome, ano, ...f }, n) => ({ ...f, numero, ordem: n + 1, filme: nome, lancamento: ano }));
    Object.assign(base, { nome: String(c.nome), descricao: String(c.descricao), dono: c.dono });
  }
  base.itens = itens.map((f) => {
    const m = marcas[f.numero];
    return { ordem: f.numero, ...f, lista: id, status: ROTULOS[m?.status] ? m.status : "falta", notaDela: m?.nota ?? null };
  });
  base.vistos = base.itens.filter(FILTROS.vistos).length;
  return base;
}

// Da editada há menos tempo para a mais antiga. A data vem vazia enquanto o Firebase confirma.
function listasDe(fonte) {
  const minhas = fonte.minhas ?? {};
  const quando = (id) => (minhas[id]?.editada === null ? Infinity : minhas[id]?.editada?.toMillis() ?? 0);
  const ids = Object.keys(minhas).filter((id) => id !== PRINCIPAL);
  if (temMaratona(donoDe(fonte))) ids.unshift(PRINCIPAL);
  return ids.filter((id) => !minhas[id]?.fora)
    .sort((a, b) => quando(b) - quando(a)).map((id) => montarLista(id, fonte));
}

// Todos os filmes de um perfil, sem repetir: os das listas e os avaliados um a um.
function filmesDe(fonte) {
  const mapa = new Map();
  // Quem marcou filmes na maratona quando ela era de todos não perde o que assistiu nem as notas.
  if (!temMaratona(donoDe(fonte))) {
    for (const f of montarLista(PRINCIPAL, fonte).itens) {
      if (f.tmdb && f.status === "visto") mapa.set(f.tmdb, { ...f, lista: null, ordem: "" });
    }
  }
  for (const l of listasDe(fonte)) {
    for (const f of l.itens) {
      const chave = f.tmdb || `${f.lista}/${f.numero}`;
      const antes = mapa.get(chave);
      if (!antes || (antes.notaDela == null && (f.notaDela != null || antes.status === "falta"))) mapa.set(chave, { ...f, nomeLista: l.nome });
    }
  }
  for (const [id, a] of Object.entries(fonte.avaliacoes ?? {})) {
    const tmdb = ehSerie(id) ? id : Number(id);
    const { nome, ano, poster } = limparItem({ ...a, id });
    const base = mapa.get(tmdb) ?? { lista: null, numero: id, ordem: "", tmdb, filme: nome, lancamento: ano, poster, status: "visto" };
    mapa.set(tmdb, { ...base, status: a.nota == null ? base.status : "visto", notaDela: a.nota ?? (base.lista ? base.notaDela : null) ?? null,
      comentario: String(a.comentario ?? ""), avaliado: a.editada?.toMillis() ?? Infinity });
  }
  return [...mapa.values()];
}

function estrelasDe(nota) {
  const el = criar("span", "estrelas");
  el.style.setProperty("--pct", `${nota * 20}%`);
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", `${formatar(nota)} de 5 estrelas`);
  return el;
}

function progresso(l) {
  const barra = criar("span", "progresso");
  barra.setAttribute("aria-hidden", "true");
  const cheio = criar("i");
  cheio.style.width = `${l.itens.length ? (l.vistos / l.itens.length) * 100 : 0}%`;
  barra.append(cheio);
  return barra;
}

function linksListas(listas, base = "#lista/") {
  const ul = criar("ul", "listas");
  ul.append(...listas.map((l) => {
    const li = criar("li");
    const a = elo("lista-link", undefined, `${base}${l.id}`);
    const topo = criar("span", "lista-nome");
    topo.append(criar("strong", "", l.nome));
    if (l.favorita) topo.append(criar("span", "selo", "Favorita"));
    const capas = l.itens.filter((f) => f.poster || (f.lista === PRINCIPAL && estado.posteres[f.numero])).slice(0, 5);
    if (capas.length) {
      const leque = compor("span", "leque", ...capas.map((f) => capa(f, "5.5rem")));
      leque.setAttribute("aria-hidden", "true");
      a.append(leque);
    }
    a.append(topo);
    if (!l.situacao) a.append(criar("small", "", `${l.vistos} de ${l.itens.length} assistidos`), progresso(l));
    li.append(a);
    return li;
  }));
  return ul;
}

function secaoListas(titulo, listas, nenhum, base) {
  const secao = criar("section", "amigos");
  secao.append(criar("h2", "", titulo), listas.length ? linksListas(listas, base) : criar("p", "nenhum", nenhum));
  return secao;
}

const avisoRegras = () => criar("p", "nenhum", estado.admin
  ? "Falta publicar as regras novas no Firebase. Até lá, não dá para criar nem adicionar listas."
  : "As listas personalizadas ainda estão sendo ativadas. Volte daqui a pouco.");

function mostrarListas() {
  const tela = $("#listas");
  const topo = criar("div", "topo-pagina");
  topo.append(criar("h1", "", "Minhas listas"));
  tela.replaceChildren(topo);
  if (estado.faltaListas) tela.append(avisoRegras());
  else topo.append(elo("botao", "+ Criar lista", "#nova"));
  const secao = secaoListas("Da editada mais recentemente para a mais antiga", listasDe(estado),
    "Você ainda não tem listas. Crie a primeira ou abra o link que alguém enviou.");
  tela.append(secao);
  const fora = Object.keys(estado.minhas).filter((id) => estado.minhas[id].fora && (id !== PRINCIPAL || temMaratona(estado.usuario.uid))).map((id) => montarLista(id, estado));
  if (!fora.length) return;
  const tiradas = criar("section", "amigos");
  const ul = criar("ul");
  ul.append(...fora.map((l) => {
    const li = criar("li", "amigo");
    const voltar = acionar("botao secundario", "Colocar de volta", () => acoes.guardarLista(l, false));
    voltar.setAttribute("aria-label", `Colocar de volta a lista ${l.nome}`);
    li.append(criar("strong", "", l.nome), voltar);
    return li;
  }));
  tiradas.append(criar("h2", "", "Fora do seu perfil"), criar("p", "nenhum", "As suas notas continuam guardadas."), ul);
  tela.append(tiradas);
}

/* ---------- Busca de filmes (TMDB) ---------- */

const capaTmdb = (poster, tamanho) => `https://image.tmdb.org/t/p/${tamanho}${poster}`;

// O navegador escolhe o arquivo pela largura do pôster e pela nitidez da tela. A largura informada é menor que a
// real para sobrar resolução: os arquivos pequenos do TMDB são muito comprimidos.
function imagemPoster(poster, largura, classe) {
  const img = criar("img", classe);
  img.loading = "lazy";
  img.alt = "";
  img.sizes = largura;
  img.srcset = [92, 185, 342, 500, 780].map((w) => `${capaTmdb(poster, `w${w}`)} ${Math.round(w / 1.5)}w`).join(", ");
  img.src = capaTmdb(poster, "w342");
  return img;
}
const LARGURA_MINI = "3.5rem";

// Só passa adiante o que tem o formato esperado: as listas são escritas por outras pessoas.
function limparItem(i) {
  const serve = (texto, formato) => typeof texto === "string" && formato.test(texto);
  const limpo = { id: i.id, nome: String(i.nome ?? "").trim().slice(0, 120) };
  if (Number.isInteger(i.tmdb) || serve(i.tmdb, /^tv-\d{1,9}$/)) limpo.tmdb = i.tmdb;
  if (serve(i.ano, /^\d{4}$/)) limpo.ano = i.ano;
  if (serve(i.poster, /^\/[\w-]+\.(jpg|png)$/)) limpo.poster = i.poster;
  if (serve(i.trailer, /^[\w-]{6,20}$/)) limpo.trailer = i.trailer;
  if (typeof i.sinopse === "string" && i.sinopse) limpo.sinopse = i.sinopse.slice(0, 700);
  return limpo;
}

async function tmdb(caminho, parametros = {}, chave = estado.tmdb) {
  const url = new URL(`https://api.themoviedb.org/3/${caminho}`);
  url.search = new URLSearchParams({ language: "pt-BR", ...parametros });
  // O TMDB dá duas chaves e as duas servem; a longa vai no cabeçalho, fora do endereço.
  const curta = /^[0-9a-f]{32}$/.test(chave);
  if (curta) url.searchParams.set("api_key", chave);
  const resposta = await fetch(url, curta ? {} : { headers: { Authorization: `Bearer ${chave}` } });
  if (resposta.status === 401) throw new Aviso("O TMDB não aceitou a chave.");
  if (!resposta.ok) throw new Error(`TMDB ${resposta.status}`);
  return resposta.json();
}

// Filmes e séries têm numerações separadas no TMDB. Aqui dentro, o número da série leva "tv-" na frente.
const ehSerie = (chave) => String(chave).startsWith("tv-");
const numeroDe = (chave) => Number(String(chave).replace("tv-", ""));
// Endereço da página de um filme ou de uma série; com `uid`, a avaliação daquela pessoa.
function paginaDe(chave, uid) {
  const tipo = ehSerie(chave) ? "serie" : "filme";
  return uid ? `#amigo/${encodeURIComponent(uid)}/${tipo}-${numeroDe(chave)}` : `#${tipo}/${numeroDe(chave)}`;
}

const doTmdb = (f) => ({ tmdb: f.id, nome: f.title, ano: (f.release_date ?? "").slice(0, 4), poster: f.poster_path, sinopse: f.overview });
const buscarFilmes = async (texto) => (await tmdb("search/movie", { query: texto, include_adult: "false" }))
  .results.slice(0, 8).map(doTmdb);
const serieDoTmdb = (d) => ({ ...doTmdb(d), tmdb: `tv-${d.id}`, nome: d.name, ano: (d.first_air_date ?? "").slice(0, 4) });
const buscarTudo = async (texto) => (await tmdb("search/multi", { query: texto, include_adult: "false" }))
  .results.filter((r) => r.media_type === "movie" || r.media_type === "tv").slice(0, 10)
  .map((r) => (r.media_type === "tv" ? serieDoTmdb(r) : doTmdb(r)));

// Trailer em português quando existe; senão, em inglês.
async function buscarTrailer(id) {
  return escolherTrailer((await tmdb(`movie/${id}/videos`, { include_video_language: "pt,en" })).results);
}
function escolherTrailer(todos) {
  const videos = todos.filter((v) => v.site === "YouTube" && v.type === "Trailer");
  return (videos.find((v) => v.iso_639_1 === "pt") ?? videos[0])?.key;
}

// Campo de chave, só do administrador. A chave fica no Firebase e nunca volta para a tela.
function campoChave(nome, servico, titulo, ativa, explicacao, salvar) {
  const secao = criar("section", "amigos");
  const form = criar("form", "campo");
  const campo = criar("input");
  campo.type = "password";
  campo.required = true;
  campo.autocomplete = "off";
  campo.value = estado.rascunho[nome] ?? "";
  campo.placeholder = `Cole a chave do ${servico}`;
  campo.dataset.chave = `campo-${nome}`;
  campo.setAttribute("aria-label", `Chave do ${servico}`);
  campo.oninput = () => { estado.rascunho[nome] = campo.value; };
  form.append(campo, criar("button", "botao", estado[nome] ? "Trocar chave" : "Salvar chave"));
  form.onsubmit = (e) => { e.preventDefault(); salvar(campo.value.trim()); };
  secao.append(criar("h2", "", titulo), criar("p", "nenhum", `${estado[nome] ? ativa : explicacao} Só você vê este campo.`), form);
  return secao;
}

/* ---------- Criar e editar uma lista ---------- */

const novoItem = (nome) => ({
  id: `i${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("")}`, nome,
});
const detalhes = new Set();      // trailers ainda sendo buscados

function mostrarEditor() {
  const tela = $("#editor");
  const { nome: pagina, id } = rota();
  const chave = pagina === "nova" ? "nova" : id;
  document.title = pagina === "nova" ? "Criar lista" : "Editar lista";
  const marca = `${chave}${estado.tmdb ? "+busca" : ""}`;
  const colecao = estado.colecoes[id];
  if (estado.faltaListas) { tela.replaceChildren(criar("h1", "", "Criar lista"), avisoRegras()); return; }
  if (pagina === "editar" && colecao?.dono !== estado.usuario.uid) {
    tela.replaceChildren(criar("p", "nenhum", colecao === undefined && ID_LISTA.test(id)
      ? "Carregando…" : "Só quem criou a lista pode editar."));
    return;
  }
  // Dados novos do Firebase não podem refazer o formulário enquanto a pessoa digita.
  if (estado.editor?.chave === chave && tela.firstChild?.dataset?.editor === marca) return;
  if (estado.editor?.chave !== chave) {
    estado.editor = { chave, nome: colecao?.nome ?? "", descricao: colecao?.descricao ?? "", novos: "",
      itens: montarItens(colecao) };
  }
  const r = estado.editor;

  const form = criar("form", "editor");
  form.dataset.editor = marca;
  const rotular = (texto, campo, nomeCampo, limite, dica = "") => {
    const rotulo = criar("label", "rotulo", texto);
    campo.maxLength = limite;
    campo.value = r[nomeCampo];
    campo.placeholder = dica;
    campo.oninput = () => { r[nomeCampo] = campo.value; };
    rotulo.append(campo);
    return rotulo;
  };
  const nome = criar("input");
  nome.type = "text";
  nome.required = true;
  const novos = criar("textarea");
  novos.rows = 4;

  const titulo = criar("h2");
  const ol = criar("ol", "itens");
  const desenhar = (foco) => {
    titulo.replaceChildren("Títulos", criar("small", "", String(r.itens.length)));
    ol.replaceChildren(...r.itens.map((item, n) => {
      const li = criar("li");
      const campo = criar("input");
      campo.type = "text";
      campo.maxLength = 120;
      campo.value = item.nome;
      campo.setAttribute("aria-label", `Título ${n + 1}`);
      campo.oninput = () => { item.nome = campo.value; };
      const mover = (texto, para, rotulo) => {
        const botao = acionar("botao secundario curto", texto, () => {
          r.itens.splice(n, 1);
          r.itens.splice(para, 0, item);
          desenhar(`${rotulo}-${item.id}`);
        });
        botao.disabled = para < 0 || para >= r.itens.length;
        botao.dataset.mover = `${rotulo}-${item.id}`;
        botao.setAttribute("aria-label", `${rotulo} ${item.nome}`);
        return botao;
      };
      const remover = acionar("botao secundario curto", "✕", () => {
        r.itens.splice(n, 1);
        desenhar();
        novos.focus({ preventScroll: true });
      });
      remover.setAttribute("aria-label", `Remover ${item.nome}`);
      let marcador = criar("span", "ordem", n + 1);
      if (item.poster) {
        marcador = imagemPoster(item.poster, "1.75rem", "mini");
      }
      li.append(marcador, campo, mover("↑", n - 1, "Subir"), mover("↓", n + 1, "Descer"), remover);
      if (estado.tmdb && !item.tmdb) {
        const achar = acionar("mais-link", "Buscar pôster", () => busca.procurarPara(item));
        achar.setAttribute("aria-label", `Buscar pôster de ${item.nome}`);
        li.append(achar);
      }
      return li;
    }));
    if (foco) ol.querySelector(`[data-mover="${foco}"]`)?.focus();
  };
  const juntar = () => {
    r.itens.push(...r.novos.split("\n").map((t) => t.trim().slice(0, 120)).filter(Boolean).map(novoItem));
    r.novos = novos.value = "";
    desenhar();
  };

  const busca = criarBusca(r, desenhar);
  const adicionar = acionar("botao secundario", "Adicionar títulos", () => { juntar(); novos.focus(); });
  const salvar = criar("button", "botao", pagina === "nova" ? "Criar lista" : "Salvar lista");
  const cancelar = acionar("botao secundario", "Cancelar", () => {
    estado.editor = null;
    location.hash = pagina === "nova" ? "#listas" : `#lista/${id}`;
  });
  const botoes = criar("div", "acoes-foto");
  botoes.append(salvar, cancelar);
  form.append(criar("h1", "", pagina === "nova" ? "Criar lista" : "Editar lista"),
    rotular("Nome da lista", nome, "nome", 60, "Ex.: Terror para o fim de semana"),
    rotular("Descrição (opcional)", criar("textarea"), "descricao", 300),
    ...(estado.tmdb ? [busca.caixa] : estado.admin
      ? [elo("trailer", "Ativar a busca de filmes no seu perfil", "#perfil")] : []),
    titulo, ol, rotular(estado.tmdb ? "Não achou na busca? Escreva os títulos, um por linha" : "Novos títulos, um por linha",
      novos, "novos", 20000), adicionar, botoes);
  form.onsubmit = async (e) => {
    e.preventDefault();
    juntar();
    salvar.disabled = true;
    await Promise.race([Promise.allSettled([...detalhes]), new Promise((ok) => { setTimeout(ok, 4000); })]);
    salvar.disabled = false;
    const itens = r.itens.map(limparItem).filter((i) => i.nome);
    if (!r.nome.trim()) { avisar("Dê um nome para a lista."); nome.focus(); return; }
    if (!itens.length) { avisar("Adicione pelo menos um título."); novos.focus(); return; }
    if (itens.length > MAX_ITENS) { avisar(`Cada lista pode ter até ${MAX_ITENS} títulos. Esta tem ${itens.length}.`); return; }
    salvar.disabled = true;
    try {
      await acoes.salvarLista(pagina === "nova" ? null : id, { nome: r.nome.trim(), descricao: r.descricao.trim(), itens });
    } catch {
      avisar("Não foi possível salvar a lista. Tente de novo.");
    } finally {
      salvar.disabled = false;
    }
  };
  desenhar();
  tela.replaceChildren(form);
}

const montarItens = (colecao) => (colecao?.itens ?? []).filter((i) => i && ID_ITEM.test(i.id))
  .map(limparItem);

// Campo de busca do editor. Escolher um filme adiciona um título ou completa um que já está na lista.
function criarBusca(r, desenhar) {
  const caixa = criar("section", "busca");
  const rotulo = criar("label", "rotulo", "Buscar filme");
  const campo = criar("input");
  campo.type = "search";
  campo.placeholder = "Digite o nome do filme";
  campo.autocomplete = "off";
  rotulo.append(campo);
  const estadoBusca = criar("p", "nenhum");
  estadoBusca.setAttribute("role", "status");
  const lista = criar("ul", "achados");
  caixa.append(rotulo, estadoBusca, lista);
  let alvo = null;
  let vez = 0;
  let espera;

  const limpar = () => {
    vez += 1;
    clearTimeout(espera);
    alvo = null;
    campo.value = "";
    estadoBusca.textContent = "";
    lista.replaceChildren();
  };
  function escolher(f, botao) {
    if (r.itens.some((i) => i.tmdb === f.tmdb)) { avisar(`${f.nome} já está na lista.`, true); return; }
    if (!alvo && r.itens.length >= MAX_ITENS) { avisar(`Cada lista pode ter até ${MAX_ITENS} títulos.`); return; }
    const item = alvo ?? novoItem(f.nome);
    Object.assign(item, f);
    if (!alvo) r.itens.push(item);
    const detalhe = buscarTrailer(f.tmdb).then((trailer) => { if (trailer) item.trailer = trailer; }).catch(() => {})
      .finally(() => detalhes.delete(detalhe));
    detalhes.add(detalhe);
    desenhar();
    if (alvo) { limpar(); avisar(`${f.nome}: pôster adicionado`, true); return; }
    avisar(`${f.nome} entrou na lista`, true);
    botao.textContent = "✓ Na lista";
    botao.disabled = true;
    campo.focus({ preventScroll: true });
  }
  async function procurar() {
    clearTimeout(espera);
    const texto = campo.value.trim();
    const minha = vez += 1;
    if (texto.length < 2) { lista.replaceChildren(); estadoBusca.textContent = ""; return; }
    estadoBusca.textContent = "Buscando…";
    try {
      const achados = await buscarFilmes(texto);
      if (minha !== vez) return;
      estadoBusca.textContent = !achados.length ? "Nenhum filme encontrado. Tente outro nome."
        : alvo ? `Escolha o filme certo para ${alvo.nome}.` : "";
      lista.replaceChildren(...achados.map((bruto) => {
        const { id: _, ...f } = limparItem(bruto);
        const li = criar("li");
        const mini = f.poster ? imagemPoster(f.poster, LARGURA_MINI, "mini") : criar("span", "mini");
        const texto2 = criar("div", "quem");
        texto2.append(criar("strong", "", f.nome), criar("p", "", f.ano ?? "Sem data"));
        const ja = r.itens.some((i) => i.tmdb === f.tmdb);
        const botao = acionar("botao secundario", ja ? "✓ Na lista" : alvo ? "Usar este" : "Adicionar", () => escolher(f, botao));
        botao.disabled = ja;
        if (!ja) botao.setAttribute("aria-label", `${botao.textContent}: ${f.nome} ${f.ano ?? ""}`);
        li.append(mini, texto2, botao);
        return li;
      }));
    } catch (erro) {
      if (minha !== vez) return;
      lista.replaceChildren();
      estadoBusca.textContent = erro instanceof Aviso ? `${erro.message} Avise o administrador.` : "Não foi possível buscar agora. Tente de novo.";
    }
  }
  campo.oninput = () => {
    if (!campo.value) alvo = null;
    clearTimeout(espera);
    espera = setTimeout(procurar, 350);
  };
  campo.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); procurar(); } };
  return {
    caixa,
    procurarPara(item) {
      limpar();
      alvo = item;
      campo.value = item.nome;
      caixa.scrollIntoView({ block: "start" });
      procurar();
    },
  };
}

/* ---------- Pesquisa e página de um filme ---------- */

// Campo de pesquisa que sobrevive quando a tela é refeita. `desenhar` recebe o texto digitado.
function pesquisa(chave, rotulo, dica, desenhar) {
  const guardada = estado.caixas[chave];
  if (guardada) { guardada.refazer(); return guardada.caixa; }
  const caixa = criar("section", "pesquisa");
  const campo = criar("input");
  campo.type = "search";
  campo.placeholder = dica;
  campo.autocomplete = "off";
  campo.dataset.chave = `pesquisa-${chave}`;
  const aviso = criar("p", "nenhum");
  aviso.setAttribute("role", "status");
  const achados = criar("ul", "achados");
  const refazer = () => desenhar(campo.value.trim(), aviso, achados);
  campo.oninput = refazer;
  campo.onkeydown = (e) => { if (e.key === "Enter") refazer(); };
  caixa.append(compor("label", "rotulo", rotulo, campo), aviso, achados);
  estado.caixas[chave] = { caixa, refazer };
  refazer();
  return caixa;
}

function linhaFilme(f, href, detalhe) {
  const guardado = f.lista === PRINCIPAL && estado.posteres[f.numero];
  const mini = f.poster ? imagemPoster(f.poster, LARGURA_MINI, "mini") : criar(guardado ? "img" : "span", "mini");
  if (!f.poster && guardado) { mini.src = guardado; mini.alt = ""; }
  const texto = compor("div", "quem", criar("strong", "", f.filme ?? f.nome));
  if (detalhe) texto.append(criar("p", "", detalhe));
  if (f.comentario) texto.append(criar("p", "trecho", `“${f.comentario}”`));
  const a = elo("achado", undefined, href);
  a.append(mini, texto);
  if (f.notaDela != null) a.append(compor("span", "nota-achado", criar("strong", "", formatar(f.notaDela)), estrelasDe(f.notaDela)));
  return compor("li", "", a);
}

function pesquisaHome() {
  return pesquisaTmdb("home", (f) => {
    const nota = filmesDe(estado).find((m) => m.tmdb === f.tmdb)?.notaDela;
    return linhaFilme({ ...f, notaDela: nota }, paginaDe(f.tmdb), [ehSerie(f.tmdb) && "Série", f.ano ?? "Sem data"].filter(Boolean).join(" · "));
  }, undefined, true);
}

// Busca no TMDB enquanto a pessoa digita. `linha` desenha cada filme; `antes`, o que aparece com o campo vazio.
function pesquisaTmdb(chave, linha, antes = () => [], comSeries = false) {
  let buscado = null;
  let resultados = [];
  let espera;
  let vez = 0;
  return pesquisa(chave, comSeries ? "Pesquisar filme ou série" : "Pesquisar filme", comSeries ? "Digite o nome" : "Digite o nome do filme", (texto, aviso, achados) => {
    const mostrar = () => achados.replaceChildren(...(texto.length < 2 ? antes() : resultados.map(linha)));
    if (texto === buscado) { mostrar(); return; }
    clearTimeout(espera);
    const minha = vez += 1;
    if (texto.length < 2) { buscado = texto; resultados = []; aviso.textContent = ""; mostrar(); return; }
    espera = setTimeout(async () => {
      buscado = texto;
      aviso.textContent = "Buscando…";
      try {
        const novos = (await (comSeries ? buscarTudo : buscarFilmes)(texto)).map((f) => limparItem({ ...f, id: "" }));
        if (minha !== vez) return;
        resultados = novos;
        aviso.textContent = novos.length ? "" : `${comSeries ? "Nada" : "Nenhum filme"} encontrado com “${texto}”.`;
      } catch (erro) {
        if (minha !== vez) return;
        resultados = [];
        buscado = null;
        aviso.textContent = erro instanceof Aviso ? `${erro.message} Avise o administrador.` : "Não foi possível buscar agora. Tente de novo.";
      }
      mostrar();
    }, 350);
  });
}

// Pesquisa dentro de um perfil, meu ou de um amigo. Não depende do TMDB.
function secaoAvaliacoes(uid) {
  const meu = uid === estado.usuario.uid;
  const caixa = pesquisa(uid, meu ? "Pesquisar no seu perfil" : `Pesquisar no perfil de ${nomeDe(uid)}`, "Digite o nome do filme ou da série", (texto, aviso, achados) => {
    const todos = filmesDe(meu ? estado : estado.visita);
    const simples = (t) => semAcento(t).toLowerCase();
    const lista = texto
      ? todos.filter((f) => simples(f.filme).includes(simples(texto)))
        .sort((a, b) => (b.notaDela != null) - (a.notaDela != null) || a.filme.localeCompare(b.filme, "pt-BR")).slice(0, 20)
      : todos.filter((f) => f.avaliado).sort((a, b) => b.avaliado - a.avaliado).slice(0, 3);
    aviso.textContent = lista.length ? (texto ? "" : "Últimas avaliações")
      : texto ? (meu ? `“${texto}” não está no seu perfil.` : `“${texto}” não está no perfil de ${nomeDe(uid)}.`)
        : meu ? "Pesquise um filme ou uma série na Home para dar uma nota e escrever um comentário." : `${nomeDe(uid)} ainda não avaliou nenhum título.`;
    achados.replaceChildren(...lista.map((f) => linhaFilme(f,
      f.tmdb ? paginaDe(f.tmdb, meu ? null : uid) : `#${meu ? "lista/" : `amigo/${encodeURIComponent(uid)}/`}${f.lista}`,
      [ehSerie(f.tmdb) && "Série", f.lancamento, f.notaDela == null ? ROTULOS[f.status] : null].filter(Boolean).join(" · "))));
  });
  return compor("section", "amigos", criar("h2", "", "Notas e comentários"), caixa);
}

const ehFilme = (sub) => /^(filme|serie)-\d{1,9}$/.test(sub ?? "");

const duracao = (min) => (min > 0 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}` : "");

const dolares = (v) => {
  if (!(v > 0)) return "Não informado";
  const [valor, um, varios] = v >= 1e9 ? [v / 1e9, "bilhão", "bilhões"] : v >= 1e6 ? [v / 1e6, "milhão", "milhões"] : [v, "", ""];
  return `US$ ${valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${valor < 2 ? um : varios}`.trim();
};

const SITUACAO = { "Returning Series": "Em exibição", Ended: "Encerrada", Canceled: "Cancelada", "In Production": "Em produção", Planned: "Planejada", Pilot: "Piloto" };

// O que vai no painel ao lado do filme ou da série.
function detalhesDe(d, serie = false) {
  const brasil = (d.release_dates?.results ?? []).find((r) => r.iso_3166_1 === "BR")?.release_dates ?? [];
  const cinema = brasil.filter((r) => r.type === 3 || r.type === 2).map((r) => r.release_date).sort()[0];
  const data = Date.parse(cinema ?? (serie ? d.first_air_date : d.release_date));
  const classe = serie ? (d.content_ratings?.results ?? []).find((r) => r.iso_3166_1 === "BR")?.rating
    : brasil.map((r) => r.certification).find(Boolean);
  const nomes = (lista) => lista.map((p) => String(p.name)).join(", ");
  const onde = d["watch/providers"]?.results?.BR ?? {};
  const servicos = (tipos) => {
    const vistos = new Map();
    for (const t of tipos) for (const s of onde[t] ?? []) {
      if (!vistos.has(s.provider_id)) vistos.set(s.provider_id, { nome: String(s.provider_name), logo: limparItem({ poster: s.logo_path }).poster });
    }
    return [...vistos.values()];
  };
  return {
    linhas: [
      [cinema ? "Estreia no Brasil" : "Estreia", Number.isNaN(data) ? "Não informada" : new Date(data).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })],
      ...(serie ? [
        ["Situação", SITUACAO[d.status]],
        ["Temporadas", d.number_of_seasons > 0 && String(d.number_of_seasons)],
        ["Episódios", d.number_of_episodes > 0 && String(d.number_of_episodes)],
      ] : [
        ["Duração", duracao(d.runtime) || "Não informada"],
        ["Bilheteria mundial", dolares(d.revenue)],
        ["Orçamento", dolares(d.budget)],
      ]),
      ["Classificação", classe && (classe === "L" ? "Livre" : `${classe} anos`)],
      ["Criação", serie && nomes((d.created_by ?? []).slice(0, 3))],
      ["Direção", nomes((d.credits?.crew ?? []).filter((p) => p.job === "Director").slice(0, 3))],
      ["Elenco", nomes((d.credits?.cast ?? []).slice(0, 4))],
      ["Nota no TMDB", d.vote_count > 0 && `${d.vote_average.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de 10`],
    ].filter(([, valor]) => valor),
    streaming: servicos(["flatrate", "free", "ads"]),
    alugar: servicos(["rent", "buy"]),
    link: String(onde.link ?? "").startsWith("https://www.themoviedb.org/") ? onde.link : null,
  };
}

/* O TMDB diz em que serviço o filme está, mas não o endereço dele lá. O Wikidata, que é aberto, guarda o código de
   muitos filmes em cada serviço. Qualquer um edita o Wikidata: o formato é conferido e o domínio é sempre o do serviço. */
const CODIGOS = {
  netflix: ["P1874", /^\d{5,12}$/, "https://www.netflix.com/title/"],
  disney: ["P13902", /^entity-[0-9a-f-]{36}$/, "https://www.disneyplus.com/browse/"],
  disneyAntigo: ["P7595", /^[\w-]{8,16}$/, "https://www.disneyplus.com/movies/wd/"],
  prime: ["P14462", /^amzn1\.dv\.gti\.[0-9a-f-]{36}$/, "https://www.primevideo.com/detail/"],
  primeAntigo: ["P14440", /^[0-9A-Z]{20,32}$/, "https://www.primevideo.com/detail/"],
  apple: ["P9586", /^umc\.cmc\.[0-9a-z]{15,40}$/, "https://tv.apple.com/br/movie/"],
  mubi: ["P7299", /^\d{1,9}$/, "https://mubi.com/films/"],
};
// Nome no TMDB, sites do serviço, códigos no Wikidata e busca. Em ordem: os canais vendidos dentro do Prime Video e da
// Apple TV abrem neles, e não no serviço de origem.
const SERVICOS = [
  [/amazon|prime video/i, ["primevideo.com", "amazon.com", "amazon.com.br"], ["prime", "primeAntigo"], "https://www.primevideo.com/search?phrase="],
  [/apple tv/i, ["tv.apple.com", "itunes.apple.com"], ["apple"]],
  [/netflix/i, ["netflix.com"], ["netflix"]],
  [/disney/i, ["disneyplus.com"], ["disney", "disneyAntigo"]],
  [/hbo|^max$/i, ["hbomax.com", "max.com"]],
  [/globoplay/i, ["globoplay.globo.com"]],
  [/telecine/i, ["telecine.globo.com", "telecine.com.br", "globoplay.globo.com"]],
  [/paramount/i, ["paramountplus.com"]],
  [/^mubi/i, ["mubi.com"], ["mubi"]],
  [/crunchyroll/i, ["crunchyroll.com"]],
  [/claro/i, ["clarotvmais.com.br", "clarovideo.com"], [], "https://www.clarotvmais.com.br/busca?q="],
  [/looke/i, ["looke.com.br"]],
  [/pluto/i, ["pluto.tv"]],
  [/youtube/i, ["youtube.com"]],
  [/google play/i, ["play.google.com"]],
  [/mercado ?play/i, ["mercadolivre.com.br", "mercadolibre.com"]],
];

// O Watchmode tem o link de cada filme em cada serviço. O plano grátis dá 2.500 créditos por mês, dois por filme,
// então a resposta fica guardada no aparelho por 14 dias (o limite deles é 30).
const GUARDA_STREAMING = "streamings";
const VALE_STREAMING = 14 * 86400e3;
async function watchmode(caminho, chave) {
  const resposta = await fetch(`https://api.watchmode.com/v1/${caminho}`, { headers: { "X-API-Key": chave }, signal: AbortSignal.timeout(15e3) });
  if (resposta.ok) return resposta.json();
  const corpo = await resposta.json().catch(() => ({}));
  throw Object.assign(new Error(String(corpo.statusMessage ?? corpo.message ?? "")), { status: resposta.status });
}
const pedirStreamings = (id, chave) => watchmode(`title/${ehSerie(id) ? "tv" : "movie"}-${numeroDe(id)}/sources/?regions=BR`, chave);
function lerStreamings() {
  try {
    const agora = Date.now();
    return Object.fromEntries(Object.entries(JSON.parse(lerPreferencia(GUARDA_STREAMING)) ?? {})
      .filter(([, v]) => Array.isArray(v?.links) && agora - v.quando < VALE_STREAMING));
  } catch { return {}; }
}
function streamingsDe(id) {
  const meu = estado;
  if (!meu.watchmode) return [];
  if (!(id in meu.streamings)) {
    meu.streamings[id] = lerStreamings()[id]?.links ?? [];
    if (id in lerStreamings() || meu.semCreditos) return meu.streamings[id];
    pedirStreamings(id, meu.watchmode).catch((erro) => { if (erro.status === 404) return []; throw erro; }).then((lista) => {
      const ordem = ["sub", "free", "tve", "rent", "buy"];
      const links = lista.filter((s) => s.region === "BR" && /^https:\/\//.test(s.web_url ?? ""))
        .sort((a, b) => ordem.indexOf(a.type) - ordem.indexOf(b.type)).map((s) => s.web_url);
      meu.streamings[id] = [...new Set(links)];
      guardarPreferencia(GUARDA_STREAMING, JSON.stringify({ ...lerStreamings(), [id]: { quando: Date.now(), links: meu.streamings[id] } }));
      if (estado === meu && telaAtual() === "filme") atualizar();
    }).catch((erro) => { if ([401, 402, 429].includes(erro.status)) meu.semCreditos = true; });
  }
  return meu.streamings[id];
}
// Só vale link do próprio serviço que leve a uma página, e não à entrada do site.
function linkDoServico(links, sites) {
  return links.find((link) => {
    try {
      const { hostname, pathname } = new URL(link);
      return pathname.length > 3 && sites.some((d) => hostname === d || hostname.endsWith(`.${d}`));
    } catch { return false; }
  });
}

// Endereços pelo Wikidata, que cobre menos mas não tem limite. Chegam depois da página; até lá, e se falhar, vale a busca ou a página do TMDB.
function enderecosDe(id) {
  const meu = estado;
  if (!(id in meu.enderecos)) {
    meu.enderecos[id] = {};
    const pares = Object.entries(CODIGOS).map(([nome, [p]]) => `("${nome}" wdt:${p})`).join(" ");
    const url = new URL("https://query.wikidata.org/sparql");
    url.search = new URLSearchParams({ format: "json",
      query: `SELECT ?s ?v WHERE { VALUES (?s ?p) { ${pares} } ?f wdt:${ehSerie(id) ? "P4983" : "P4947"} "${numeroDe(id)}"; ?p ?v }` });
    fetch(url, { signal: AbortSignal.timeout(15e3) }).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((d) => {
      for (const { s, v } of d.results.bindings) {
        const [, formato, base] = CODIGOS[s.value];
        if (formato.test(v.value)) meu.enderecos[id][s.value] ??= base + v.value;
      }
      if (estado === meu && telaAtual() === "filme") atualizar();
    }).catch(() => {});
  }
  return meu.enderecos[id];
}

// Para onde leva o toque num serviço: o filme, a busca do serviço ou a página do TMDB com os links.
function destino(servico, titulo, { links, enderecos, serie }, link) {
  const [, sites = [], codigos = [], busca] = SERVICOS.find(([nome]) => nome.test(servico)) ?? [];
  const direto = linkDoServico(links, sites) ?? codigos.map((c) => enderecos[c]).find(Boolean);
  if (direto) return [direto, `Abrir ${serie ? "a série" : "o filme"}`];
  if (busca) return [busca + encodeURIComponent(titulo), `Buscar ${serie ? "a série" : "o filme"}`];
  return link ? [link, "Ver o link no TMDB"] : null;
}

function listaServicos(servicos, titulo, diretos, link) {
  const ul = criar("ul", "servicos");
  ul.append(...servicos.map((s) => {
    const [href, acao] = destino(s.nome, titulo, diretos, link) ?? [];
    const linha = href ? elo("", undefined, href) : criar("span");
    if (href) { linha.target = "_blank"; linha.rel = "noopener noreferrer"; linha.dataset.chave = `servico-${s.nome}`; }
    if (s.logo) {
      const img = criar("img");
      img.src = capaTmdb(s.logo, "w92");
      img.alt = "";
      linha.append(img);
    }
    linha.append(compor("span", "", criar("strong", "", s.nome), ...(acao ? [criar("small", "", acao)] : [])));
    return compor("li", "", linha);
  }));
  return ul;
}

function painelFilme({ linhas, streaming, alugar, link }, titulo, diretos) {
  const dl = criar("dl");
  dl.append(...linhas.map(([rotulo, valor]) => compor("div", "", criar("dt", "", rotulo), criar("dd", "", valor))));
  const onde = compor("div", "onde", criar("h2", "", "Onde assistir"));
  if (streaming.length) {
    onde.append(listaServicos(streaming, titulo, diretos, link));
  } else {
    onde.append(criar("p", "", "Não está em nenhum streaming no Brasil agora."));
  }
  if (alugar.length) onde.append(criar("h3", "", "Alugar ou comprar"), listaServicos(alugar.slice(0, 5), titulo, diretos, link));
  const fonte = criar("p", "fonte", "Disponibilidade: JustWatch. ");
  if (link) {
    const a = elo("", "Ver opções", link);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    fonte.append(a);
  }
  if (diretos.links.length) {
    const a = elo("", "Watchmode", "https://www.watchmode.com/");
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    fonte.append(link ? " · Links: " : "Links: ", a);
  }
  onde.append(fonte);
  return compor("aside", "painel-filme", criar("h2", "", "Informações"), dl, onde);
}

// As duas cores mais fortes do pôster viram o fundo da página do filme.
const cores = {};
function coresDe(imagem) {
  if (imagem in cores) return cores[imagem];
  cores[imagem] = null;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const tela = criar("canvas");
    tela.width = 40;
    tela.height = 60;
    const ctx = tela.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 40, 60);
    const { data } = ctx.getImageData(0, 0, 40, 60);
    const faixas = Array.from({ length: 24 }, () => ({ peso: 0, sat: 0 }));
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
      const max = Math.max(r, g, b);
      const dif = max - Math.min(r, g, b);
      if (max < 0.2 || dif < 0.12) continue; // preto, branco e cinza não contam
      const tom = (60 * (max === r ? (g - b) / dif + 6 : max === g ? (b - r) / dif + 2 : (r - g) / dif + 4)) % 360;
      const faixa = faixas[Math.floor(tom / 15) % 24];
      const sat = dif / max;
      // Tom de pele aparece em quase todo pôster e raramente é a cor do filme.
      const peso = dif * sat * (tom >= 12 && tom <= 48 ? 0.25 : 1);
      faixa.peso += peso;
      faixa.sat += peso * sat;
    }
    const ordem = faixas.map((f, n) => ({ ...f, tom: n * 15 + 7 })).filter((f) => f.peso > 3).sort((a, b) => b.peso - a.peso);
    const longe = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) >= 40;
    const um = ordem[0] ?? { tom: 20, sat: 0.1, peso: 1 };
    const dois = ordem.find((f) => longe(f.tom, um.tom) && f.peso > um.peso * 0.12) ?? um;
    const sat = (f) => Math.round(Math.min(0.72, f.sat / f.peso) * 100);
    cores[imagem] = { um: `hsl(${um.tom} ${sat(um)}% 25%)`, dois: `hsl(${dois.tom} ${sat(dois)}% 20%)`, claro: `hsl(${um.tom} ${Math.max(20, sat(um))}% 80%)` };
    if (estado.usuario && telaAtual() === "filme") atualizar();
  };
  img.src = imagem;
  return null;
}

// Ficha do TMDB: undefined enquanto carrega, null se não existe, "erro" se a busca falhou.
function fichaDe(id) {
  const meu = estado;
  if (!(id in meu.fichas) && meu.tmdb) {
    meu.fichas[id] = undefined;
    const serie = ehSerie(id);
    tmdb(`${serie ? "tv" : "movie"}/${numeroDe(id)}`, { append_to_response: `videos,credits,${serie ? "content_ratings" : "release_dates"},watch/providers`, include_video_language: "pt,en" }).then((d) => {
      const base = serie ? serieDoTmdb(d) : doTmdb(d);
      meu.fichas[id] = { ...limparItem({ ...base, id, trailer: escolherTrailer(d.videos?.results ?? []) }),
        extras: [duracao(d.runtime), (d.genres ?? []).slice(0, 3).map((g) => String(g.name)).join(", ")].filter(Boolean),
        detalhes: detalhesDe(d, serie) };
    }).catch((erro) => { meu.fichas[id] = erro.message === "TMDB 404" ? null : "erro"; })
      .then(() => { if (estado === meu) atualizar(); });
  }
  return meu.fichas[id];
}

function mostrarFilme() {
  const casa = $("#filme");
  const tela = criar("div", "largura");
  casa.replaceChildren(tela);
  for (const nome of ["--um", "--dois", "--destaque"]) casa.style.removeProperty(nome);
  const { visita } = estado;
  const { id: parte, sub } = rota();
  const id = visita ? Number(sub.slice(6)) : /^\d{1,9}$/.test(parte ?? "") ? Number(parte) : 0;
  const serie = visita ? sub.startsWith("serie-") : rota().nome === "serie";
  const chave = serie ? `tv-${id}` : id;
  const marcado = filmesDe(visita ?? estado).find((f) => f.tmdb === chave);
  const ficha = id ? fichaDe(chave) : null;
  const dados = ficha && ficha !== "erro" ? ficha
    : marcado && { nome: marcado.filme, ano: marcado.lancamento, poster: marcado.poster, sinopse: marcado.sinopse, trailer: marcado.trailer, extras: [] };
  tela.replaceChildren(visita ? elo("trailer", `← Perfil de ${nomeDe(visita.uid)}`, `#amigo/${encodeURIComponent(visita.uid)}`)
    : elo("trailer", serie ? "← Pesquisar outro título" : "← Pesquisar outro filme", "#home"));
  if (!dados) {
    tela.append(criar("p", "nenhum", ficha === null ? (serie ? "Série não encontrada." : "Filme não encontrado.")
      : ficha === "erro" ? `Não foi possível carregar ${serie ? "a série" : "o filme"} agora. Recarregue a página.`
        : estado.tmdb ? "Carregando…" : "A busca de filmes ainda não foi ativada pelo administrador."));
    return;
  }
  document.title = dados.nome;

  const poster = criar("div", "poster");
  const imagem = dados.poster || marcado?.lista === PRINCIPAL && estado.posteres[marcado.numero];
  if (imagem) {
    const img = dados.poster ? imagemPoster(dados.poster, "(max-width: 52rem) 45vw, 17rem") : criar("img");
    if (!dados.poster) img.src = imagem;
    img.alt = `Pôster de ${dados.nome}`;
    poster.append(img);
    const tons = coresDe(dados.poster ? capaTmdb(dados.poster, "w154") : imagem);
    if (tons) {
      casa.style.setProperty("--um", tons.um);
      casa.style.setProperty("--dois", tons.dois);
      casa.style.setProperty("--destaque", tons.claro);
    }
  } else {
    poster.append(criar("span", "", "Sem pôster"));
  }
  const info = compor("div", "quem", criar("h1", "", dados.nome),
    criar("p", "", [dados.ano, ...dados.extras].filter(Boolean).join(" · ")),
    criar("p", "sinopse-filme", dados.sinopse || (serie ? "Esta série ainda não tem sinopse em português." : "Este filme ainda não tem sinopse em português.")));
  if (dados.trailer) info.append(linkTrailer({ trailer: dados.trailer, filme: dados.nome }));
  const pagina = compor("div", "pagina-filme", compor("div", "", compor("div", "ficha", poster, info),
    visita ? avaliacaoDoAmigo(marcado, chave) : minhaAvaliacao({ ...dados, tmdb: chave }, marcado)));
  if (dados.detalhes) {
    const { streaming, alugar } = dados.detalhes;
    const links = streaming.length || alugar.length ? streamingsDe(chave) : [];
    pagina.append(painelFilme(dados.detalhes, dados.nome, { links, enderecos: enderecosDe(chave), serie }));
  }
  tela.append(pagina);
}

// A avaliação é um ingresso: a nota fica no canhoto e o comentário, no bilhete.
function ingresso(f, uid) {
  const canhoto = criar("div", "canhoto");
  if (f.notaDela != null) {
    const estrelas = estrelasDe(f.notaDela);
    canhoto.append(criar("strong", "", formatar(f.notaDela)), estrelas);
    acenderEstrelas(estrelas, `ingresso-${f.tmdb}`, f.notaDela);
  } else {
    canhoto.append(criar("span", "", "Sem nota"));
  }
  const bilhete = compor("div", "bilhete", criar("strong", "", f.filme));
  if (f.comentario) bilhete.append(criar("blockquote", "", f.comentario));
  const quando = f.avaliado && new Date(Number.isFinite(f.avaliado) ? f.avaliado : Date.now()).toLocaleDateString("pt-BR");
  const rodape = compor("p", "", pessoa(uid));
  if (quando) rodape.append(criar("span", "", quando));
  bilhete.append(rodape);
  const el = compor("div", "ingresso", canhoto, bilhete);
  animar(el, `ingresso-${f.tmdb}`, 600, [{ translate: "0 -2.5rem", rotate: "-2deg", opacity: 0 }, { translate: "0 0.25rem", rotate: "0.5deg", opacity: 1, offset: 0.7 }, { translate: "0 0", rotate: "0deg" }], { easing: "ease-out" });
  return el;
}

function avaliacaoDoAmigo(f, id) {
  const { uid } = estado.visita;
  const secao = compor("section", "amigos", compor("h2", "", compor("span", "", "Avaliação de ", pessoa(uid))));
  if (!f) secao.append(criar("p", "nenhum", `${ehSerie(id) ? "Esta série" : "Este filme"} não está no perfil de ${nomeDe(uid)}.`));
  else if (f.notaDela == null && !f.comentario) secao.append(criar("p", "nenhum", `${nomeDe(uid)} ainda não deu nota nem comentou. Status: ${ROTULOS[f.status]}.`));
  else secao.append(ingresso(f, uid));
  secao.append(elo("trailer", "Ver a minha avaliação", paginaDe(id)));
  return secao;
}

function minhaAvaliacao(dados, marcado) {
  const secao = compor("section", "amigos", criar("h2", "", "Sua avaliação"));
  const salva = estado.avaliacoes[dados.tmdb];
  const rascunho = estado.avaliando?.id === dados.tmdb ? estado.avaliando : null;
  if (estado.faltaAvaliacoes) {
    secao.append(criar("p", "nenhum", estado.admin
      ? "Falta publicar as regras novas no Firebase. Até lá, não dá para avaliar filmes um a um."
      : "As avaliações ainda estão sendo ativadas. Volte daqui a pouco."));
    return secao;
  }
  if (salva && !rascunho) {
    const botoes = criar("div", "acoes-foto");
    botoes.append(acionar("botao secundario", "Editar avaliação", () => {
      estado.avaliando = { id: dados.tmdb, nota: marcado.notaDela, comentario: marcado.comentario };
      atualizar();
      $('[data-chave="comentario"]')?.focus();
    }), acionar("botao secundario", "Apagar avaliação", () => {
      if (confirm(`Apagar a sua avaliação de ${dados.nome}?${ehSerie(dados.tmdb) ? "" : " As notas nas suas listas continuam."}`)) acoes.apagarAvaliacao(dados);
    }));
    secao.append(ingresso(marcado, estado.usuario.uid), botoes);
    return secao;
  }

  const r = rascunho ?? { id: dados.tmdb, nota: marcado?.notaDela ?? null, comentario: "" };
  const form = criar("form", "avaliar");
  if (!rascunho && r.nota != null) form.append(criar("p", "nenhum", marcado.nomeLista ? `Esta nota veio da lista ${marcado.nomeLista}.` : "Você já tinha dado esta nota."));
  const comentario = criar("textarea");
  comentario.rows = 4;
  comentario.maxLength = 1000;
  comentario.value = r.comentario;
  comentario.placeholder = `O que você achou ${ehSerie(dados.tmdb) ? "da série" : "do filme"}?`;
  comentario.dataset.chave = "comentario";
  comentario.oninput = () => { r.comentario = comentario.value; estado.avaliando = r; };
  const salvar = criar("button", "botao", "Salvar avaliação");
  const botoes = compor("div", "acoes-foto", salvar);
  if (salva) botoes.append(acionar("botao secundario", "Cancelar", () => { estado.avaliando = null; atualizar(); }));
  form.append(editorNota({ filme: dados.nome, numero: `filme${dados.tmdb}`, notaDela: r.nota }, (nota) => {
    r.nota = nota;
    estado.avaliando = r;
    atualizar();
  }), compor("label", "rotulo", "Comentário (opcional)", comentario),
  criar("p", "nenhum", "Quem você adicionou como amigo pode ver a sua nota e o seu comentário."), botoes);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const texto = r.comentario.trim();
    if (r.nota == null && !texto) { avisar("Dê uma nota ou escreva um comentário."); return; }
    salvar.disabled = true;
    if (await acoes.avaliar(dados, r.nota, texto)) { momentos[`ingresso-${dados.tmdb}`] = Date.now(); estado.avaliando = null; atualizar(); }
    salvar.disabled = false;
  };
  secao.append(form);
  return secao;
}

/* ---------- Notícias e em alta ---------- */

// Um robô do GitHub junta as notícias de hora em hora: .github/noticias.py
const NOTICIAS = "https://raw.githubusercontent.com/neto10dev/neto10dev.github.io/noticias/noticias.json";
const noticias = { lista: [], buscadas: 0, secao: null, trilho: null };
const CHAVE_HEROIS = "esconder-herois";
const lerPreferencia = (chave) => { try { return localStorage.getItem(chave); } catch { return null; } };
const guardarPreferencia = (chave, valor) => { try { localStorage.setItem(chave, valor); } catch { /* sem espaço ou bloqueado: vale só até recarregar */ } };

async function buscarNoticias() {
  if (Date.now() - noticias.buscadas < 30 * 60e3) return;
  noticias.buscadas = Date.now();
  try {
    const resposta = await fetch(NOTICIAS);
    if (!resposta.ok) return;
    const { atualizado, noticias: lista } = await resposta.json();
    // Se o robô parar, notícia velha não fica passando por notícia do dia.
    if (!(Date.now() - Date.parse(atualizado) < 3 * 86400e3)) return;
    const https = (u) => typeof u === "string" && u.startsWith("https://");
    noticias.lista = lista.filter((n) => https(n.link) && typeof n.titulo === "string" && typeof n.fonte === "string")
      .map((n) => ({ ...n, imagem: https(n.imagem) ? n.imagem : null }));
    noticias.secao = null;
    if (estado.usuario && telaAtual() === "home") atualizar();
  } catch { /* sem notícias, a Home continua completa */ }
}

function haQuanto(data) {
  const minutos = Math.max(1, Math.round((Date.now() - Date.parse(data)) / 60e3));
  if (!Number.isFinite(minutos)) return "";
  return minutos < 60 ? `há ${minutos} min` : minutos < 1440 ? `há ${Math.round(minutos / 60)} h` : `há ${Math.round(minutos / 1440)} d`;
}

function cartaoNoticia(n) {
  const foto = criar("span", "foto-noticia", n.fonte);
  if (n.imagem) {
    const img = criar("img");
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.onerror = () => img.remove();
    img.src = n.imagem;
    foto.append(img);
  }
  const a = elo("noticia", undefined, n.link);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.append(foto, criar("strong", "", n.titulo),
    criar("small", "", [n.fonte, haQuanto(n.quando), n.sites > 1 ? `saiu em ${n.sites} sites` : ""].filter(Boolean).join(" · ")));
  return compor("li", "", a);
}

// Guardado entre um desenho e outro da Home, para o carrossel não voltar ao começo.
function secaoNoticias() {
  if (noticias.secao) return noticias.secao;
  const trilho = criar("ul", "trilho");
  const andar = (lado) => { mexeu = Date.now(); trilho.scrollBy({ left: lado * trilho.clientWidth * 0.85 }); };
  const voltar = acionar("seta", "‹", () => andar(-1));
  const avancar = acionar("seta", "›", () => andar(1));
  voltar.setAttribute("aria-label", "Notícias anteriores");
  avancar.setAttribute("aria-label", "Próximas notícias");
  const conferir = () => {
    voltar.disabled = trilho.scrollLeft < 4;
    avancar.disabled = trilho.scrollLeft + trilho.clientWidth > trilho.scrollWidth - 4;
  };
  trilho.onscroll = conferir;

  // Passa sozinho, uma notícia por vez, e volta ao começo no fim. Espera enquanto a pessoa estiver mexendo.
  let parado = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let mexeu = 0;
  const pausar = acionar("seta pausa", "", () => { parado = !parado; mostrarPausa(); });
  const mostrarPausa = () => {
    pausar.textContent = parado ? "▶" : "❚❚";
    pausar.setAttribute("aria-label", parado ? "Passar notícias sozinho" : "Pausar notícias");
  };
  mostrarPausa();
  for (const evento of ["pointerdown", "touchmove", "wheel", "keydown"]) {
    trilho.addEventListener(evento, () => { mexeu = Date.now(); }, { passive: true });
  }
  clearInterval(noticias.relogio);
  noticias.relogio = setInterval(() => {
    if (parado || document.hidden || !trilho.isConnected || Date.now() - mexeu < 8000) return;
    if (trilho.matches(":hover") || trilho.contains(document.activeElement)) return;
    const passo = trilho.children[1]?.offsetLeft - trilho.children[0]?.offsetLeft;
    if (!passo) return;
    if (avancar.disabled) trilho.scrollTo({ left: 0 });
    else trilho.scrollBy({ left: passo });
  }, 5000);
  new ResizeObserver(conferir).observe(trilho);
  const encher = (esconder) => {
    const visiveis = noticias.lista.filter((n) => !esconder || !n.herois).slice(0, 12);
    trilho.replaceChildren(...(visiveis.length ? visiveis.map(cartaoNoticia) : [criar("li", "nenhum", "Nenhuma outra notícia agora.")]));
    trilho.scrollLeft = 0;
    conferir();
  };
  // Começa ligado só para quem está na maratona: manchete costuma entregar o final.
  const esconder = (lerPreferencia(CHAVE_HEROIS) ?? (temMaratona(estado.usuario.uid) ? "sim" : "nao")) === "sim";
  encher(esconder);
  noticias.trilho = trilho;
  noticias.secao = compor("section", "noticias",
    compor("div", "topo-noticias", criar("h2", "", "Notícias do dia"), compor("div", "setas", pausar, voltar, avancar)), trilho,
    interruptor(CHAVE_HEROIS, "Esconder notícias de super-heróis (evita spoiler)", esconder, (ligado) => {
      guardarPreferencia(CHAVE_HEROIS, ligado ? "sim" : "nao");
      encher(ligado);
    }));
  return noticias.secao;
}

function buscarEmAlta() {
  const meu = estado;
  if (!meu.tmdb || meu.emAlta !== undefined) return;
  meu.emAlta = null;
  tmdb("trending/all/day").then(({ results }) => {
    meu.emAlta = results.filter((r) => r.media_type === "movie" || r.media_type === "tv").slice(0, 10).map((r) => {
      const serie = r.media_type === "tv";
      const { nome, ano, poster } = limparItem({ ...doTmdb(r), nome: r.title ?? r.name, ano: (r.release_date ?? r.first_air_date ?? "").slice(0, 4), id: "" });
      return { id: Number(r.id), serie, nome, ano, poster };
    });
    if (estado === meu && telaAtual() === "home") atualizar();
  }).catch(() => {});
}

function painelEmAlta() {
  const ol = criar("ol");
  ol.append(...estado.emAlta.map((t, n) => {
    const a = elo("em-alta", undefined, `#${t.serie ? "serie" : "filme"}/${t.id}`);
    const mini = t.poster ? imagemPoster(t.poster, LARGURA_MINI, "mini") : criar("span", "mini");
    a.append(criar("span", "posicao", String(n + 1)), mini, compor("span", "quem", criar("strong", "", t.nome),
      criar("small", "", [t.serie ? "Série" : "Filme", t.ano].filter(Boolean).join(" · "))));
    return compor("li", "", a);
  }));
  return compor("aside", "painel-alta", criar("h2", "", "Em alta hoje"), ol);
}

/* ---------- Filme do dia ---------- */

// Um filme por dia, entre os 400 mais votados do TMDB. Só repete depois de 400 dias.
function buscarFilmeDoDia() {
  const meu = estado;
  const hoje = new Date();
  const dia = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) / 86400e3;
  if (!meu.tmdb || (meu.filmeDoDia !== undefined && meu.diaDoFilme === dia)) return;
  meu.diaDoFilme = dia;
  meu.filmeDoDia = undefined;
  const sorteio = (dia * 7919) % 400;
  // Quem está na maratona não recebe filmes do Marvel Studios (420): a sinopse poderia entregar a história.
  const semSpoiler = temMaratona(meu.usuario.uid) ? { without_companies: "420" } : {};
  tmdb("discover/movie", { sort_by: "vote_count.desc", "vote_average.gte": "7", include_adult: "false", ...semSpoiler, page: String(Math.floor(sorteio / 20) + 1) })
    .then(({ results }) => {
      const f = results[sorteio % 20] ?? results[0];
      meu.filmeDoDia = f ? { ...limparItem({ ...doTmdb(f), id: "" }), cena: limparItem({ poster: f.backdrop_path }).poster } : null;
    }).catch(() => { meu.filmeDoDia = null; })
    .then(() => { if (estado === meu && telaAtual() === "home") atualizar(); });
}

const vitrine = { chave: null, el: null };
function cartazDoDia(nota) {
  const f = estado.filmeDoDia;
  if (!f) return criar("section", "cartaz"); // guarda o lugar enquanto carrega
  const ficha = fichaDe(f.tmdb) || {};
  const chave = JSON.stringify([f.tmdb, ficha.trailer, ficha.extras, nota]);
  if (vitrine.chave === chave) return vitrine.el;
  const cartaz = criar("section", "cartaz");
  if (f.cena) {
    const img = criar("img");
    img.src = capaTmdb(f.cena, "w1280");
    img.srcset = `${capaTmdb(f.cena, "w780")} 780w, ${capaTmdb(f.cena, "w1280")} 1280w`;
    img.sizes = "100vw";
    img.alt = "";
    cartaz.append(img);
  }
  const botoes = compor("div", "acoes-foto", elo("botao", nota == null ? "Ver e avaliar" : `Sua nota: ${formatar(nota)}`, `#filme/${f.tmdb}`));
  if (ficha.trailer) botoes.append(linkTrailer({ trailer: ficha.trailer, filme: f.nome }));
  cartaz.append(compor("div", "largura", criar("p", "etiqueta", "Filme do dia"), criar("h2", "", f.nome),
    criar("p", "", [f.ano, ...(ficha.extras ?? [])].filter(Boolean).join(" · ")), criar("p", "resumo-cartaz", f.sinopse ?? ""), botoes));
  Object.assign(vitrine, { chave, el: cartaz });
  return cartaz;
}

/* ---------- Home ---------- */

// `largura` é o tamanho em que o pôster aparece; os do Firebase são cópias pequenas, só para quem não tem o do TMDB.
function capa(f, largura) {
  const poster = criar("div", "poster");
  const guardado = f.lista === PRINCIPAL && estado.posteres[f.numero];
  if (f.poster || guardado) {
    const img = f.poster ? imagemPoster(f.poster, largura) : criar("img");
    if (!f.poster) img.src = guardado;
    img.alt = `Pôster de ${f.filme}`;
    poster.append(img);
  } else {
    poster.append(criar("span", "", f.ordem));
  }
  return poster;
}

function linkTrailer(f) {
  const link = elo("trailer", "▶ Ver trailer", `https://www.youtube.com/watch?v=${encodeURIComponent(f.trailer)}`);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.setAttribute("aria-label", `Ver trailer de ${f.filme} no YouTube`);
  return link;
}

const contar = (n, um, varios) => [criar("strong", "", n.toLocaleString("pt-BR")), ` ${n === 1 ? um : varios}`];

function mostrarHome() {
  const casa = $("#home");
  const rolagem = noticias.trilho?.scrollLeft ?? 0;
  // Em cima, o painel fica ao lado; o resto da Home usa a largura toda.
  let tela = criar("div", "principal");
  buscarNoticias();
  buscarEmAlta();
  buscarFilmeDoDia();
  const listas = listasDe(estado);
  const todos = filmesDe(estado);
  const comNota = todos.filter((f) => f.notaDela != null);

  const numeros = criar("p", "numeros");
  const vistos = todos.filter(FILTROS.vistos).length;
  numeros.append(...[
    contar(vistos, "título assistido", "títulos assistidos"),
    ...(comNota.length ? [[criar("strong", "", (comNota.reduce((t, f) => t + f.notaDela, 0) / comNota.length)
      .toLocaleString("pt-BR", { maximumFractionDigits: 1 })), " de nota média"]] : []),
    contar(listas.length, "lista", "listas"),
  ].map((partes) => { const el = criar("span"); el.append(...partes); return el; }));
  tela.append(compor("h1", "", "Olá, ", pessoa(estado.usuario.uid, meuPerfil().nome)), numeros);
  if (estado.tmdb) tela.append(pesquisaHome());
  else if (estado.admin && estado.tmdbLido) tela.append(elo("trailer", "Ativar a pesquisa de filmes no seu perfil", "#perfil"));
  if (noticias.lista.length) tela.append(secaoNoticias());

  // O que está sendo assistido agora; senão, o próximo da lista mexida por último.
  const assistindo = todos.find((f) => f.status === "assistindo");
  const lista = assistindo ? listas.find((l) => l.id === assistindo.lista)
    : listas.find((l) => l.itens.some((f) => f.status === "falta"));
  const proximo = assistindo ?? lista?.itens.find((f) => f.status === "falta");
  if (proximo) {
    const destaque = criar("section", "destaque");
    const texto = criar("div", "quem");
    const botoes = criar("div", "acoes-foto");
    botoes.append(elo("botao", "Abrir lista", `#lista/${lista.id}`));
    if (proximo.trailer) botoes.append(linkTrailer(proximo));
    texto.append(criar("p", "papel", assistindo ? "Assistindo agora" : "Próximo da lista"), criar("h2", "", proximo.filme),
      criar("p", "", lista.nome), criar("p", "", `${lista.vistos} de ${lista.itens.length} assistidos`), progresso(lista), botoes);
    destaque.append(capa(proximo, "14rem"), texto);
    tela.append(destaque);
  }
  const abertura = compor("div", "abertura", tela);
  if (estado.emAlta?.length) abertura.append(painelEmAlta());
  const corpo = compor("div", "largura", abertura);
  const doDia = estado.tmdb && estado.filmeDoDia !== null;
  casa.replaceChildren(...(doDia ? [cartazDoDia(todos.find((f) => f.tmdb === estado.filmeDoDia?.tmdb)?.notaDela)] : []), corpo);
  if (noticias.trilho) noticias.trilho.scrollTo({ left: rolagem, behavior: "instant" });
  tela = corpo;

  const colunas = criar("div", "colunas");
  const suas = secaoListas("Suas listas", listas.slice(0, 4), "Você ainda não tem listas. Junte os filmes que quer ver, seja de um diretor, de uma saga ou de um gênero.");
  const links = criar("p", "links");
  links.append(...(listas.length ? [elo("trailer", "Ver todas", "#listas")] : []), elo("trailer", "Criar lista", "#nova"));
  suas.append(links);

  const amigos = criar("section", "amigos");
  amigos.append(criar("h2", "", "Listas dos amigos"));
  if (estado.recebi.length) {
    const ul = criar("ul");
    ul.append(...estado.recebi.slice(0, 4).map(linhaVisita));
    amigos.append(ul);
  } else {
    amigos.append(criar("p", "nenhum", "Quando alguém adicionar você, as listas da pessoa aparecem aqui."));
  }
  const maisAmigos = criar("p", "links");
  maisAmigos.append(elo("trailer", "Ver amigos", "#amigos"), elo("trailer", "Adicionar amigos", "#adicionar"));
  amigos.append(maisAmigos);
  colunas.append(suas, amigos);
  tela.append(colunas);

  const duelos = duelosCom("aceito");
  if (duelos.length) {
    const secao = criar("section", "amigos");
    const mais = criar("p", "links");
    mais.append(elo("trailer", "Ver todos", "#duelos"), elo("trailer", "Novo duelo", "#desafiar"));
    secao.append(criar("h2", "", "Seus duelos"), linksDuelos(duelos.slice(0, 3)), mais);
    tela.append(secao);
  }

  const melhores = [...comNota].sort((a, b) => b.notaDela - a.notaDela).slice(0, 5);
  if (!melhores.length) return;
  const secao = criar("section", "amigos");
  const ul = criar("ul", "melhores");
  ul.append(...melhores.map((f) => {
    const li = criar("li");
    const a = elo("", undefined, f.tmdb ? paginaDe(f.tmdb) : `#lista/${f.lista}`);
    a.append(capa(f, "13rem"), criar("strong", "", f.filme), estrelasDe(f.notaDela));
    li.append(a);
    return li;
  }));
  secao.append(criar("h2", "", "Suas melhores notas"), ul);
  tela.append(secao);
}

/* ---------- Página de uma lista ---------- */

function editorNota(f, escolher) {
  const leitura = !escolher && modo !== "meu";
  const linha = criar("div", "linha-nota");
  const grupo = criar("div", "notas");
  const estrelas = criar("span", "estrelas");
  estrelas.style.setProperty("--pct", `${(f.notaDela ?? 0) * 20}%`);
  acenderEstrelas(estrelas, `nota-${f.numero}`, f.notaDela);
  const valor = criar("span", "valor", f.notaDela == null ? "" : formatar(f.notaDela));
  valor.dataset.vazio = leitura ? "Sem nota" : "Dar nota";
  grupo.append(estrelas);
  linha.append(grupo, valor);
  if (leitura) {
    grupo.setAttribute("role", "img");
    grupo.setAttribute("aria-label",
      f.notaDela == null ? "Sem nota" : `${formatar(f.notaDela)} de 5 estrelas`);
    valor.setAttribute("aria-hidden", "true");
    return linha;
  }
  grupo.setAttribute("role", "group");
  grupo.setAttribute("aria-label", `Nota para ${f.filme}`);
  estrelas.setAttribute("aria-hidden", "true");
  for (const n of NOTAS) {
    // Metade esquerda da estrela = meia; metade direita = inteira. A primeira vale sempre 1.
    const botao = criar("button");
    botao.type = "button";
    botao.style.left = n === 1 ? "0" : `${(n - 0.5) * 20}%`;
    botao.style.width = n === 1 ? "20%" : "10%";
    botao.dataset.chave = `${f.numero}-${n}`;
    botao.title = formatar(n);
    botao.setAttribute("aria-label", `${formatar(n)} de 5 estrelas`);
    botao.setAttribute("aria-pressed", String(n === f.notaDela));
    // Tocar de novo na mesma nota remove a nota.
    botao.onclick = () => {
      const nota = n === f.notaDela ? null : n;
      if (!escolher) { mudarStatus(f, "visto", nota); return; }
      if (nota != null) momentos[`nota-${f.numero}`] = Date.now();
      escolher(nota);
    };
    grupo.append(botao);
  }
  return linha;
}

function editorStatus(f) {
  if (modo !== "meu") return criar("p", `status ${f.status}`, ROTULOS[f.status]);
  // A bolinha de cor já diz o que o ✓ e o ▶ diriam.
  const opcoes = Object.entries(ROTULOS).map(([valor, rotulo]) => [valor, rotulo.replace(/^[✓▶] /, ""), () => criar("i", `bolinha ${valor}`)]);
  return seletor(`${f.numero}-status`, `Status de ${f.filme}`, f.status, opcoes, (novo) => {
    if (novo !== "visto" && f.notaDela != null && !confirm(`Isso apaga a nota de ${f.filme}. Continuar?`)) return false;
    mudarStatus(f, novo, novo === "visto" ? f.notaDela : null);
  }, `status ${f.status}`);
}

function sinopse(f) {
  const caixa = criar("div", "sinopse");
  if (f.sinopse) caixa.append(criar("p", "texto", f.sinopse));
  if (f.motivo) caixa.append(criar("p", "motivo", `Na saga: ${f.motivo}`));
  const botao = criar("button", "mais");
  botao.type = "button";
  botao.dataset.chave = `${f.numero}-sinopse`;
  const pintar = () => {
    const aberta = estado.abertas.has(f.numero);
    caixa.classList.toggle("aberta", aberta);
    botao.textContent = aberta ? "Ver menos" : "Ver mais";
    botao.setAttribute("aria-expanded", String(aberta));
    botao.setAttribute("aria-label", `${botao.textContent} sobre ${f.filme}`);
  };
  botao.onclick = () => {
    if (!estado.abertas.delete(f.numero)) estado.abertas.add(f.numero);
    pintar();
  };
  pintar();
  caixa.append(botao);
  return caixa;
}

function item(f) {
  const li = criar("li", `filme ${f.status}${f.lista === PRINCIPAL || f.poster ? "" : " simples"}`);

  const info = criar("div", "info");
  const dados = criar("p", "dados");
  if (f.nota) {
    const barra = criar("span", "barra");
    barra.setAttribute("aria-hidden", "true");
    for (let i = 1; i <= 5; i++) barra.append(criar("i", i <= f.nota ? "cheio" : ""));
    const importancia = criar("span", "nivel", `Importância ${NIVEIS[f.nota].toLowerCase()}`);
    importancia.prepend(barra);
    dados.append(criar("span", "", `Filme ${f.ordem}`), criar("span", "", f.lancamento), importancia);
  } else if (f.lancamento) {
    dados.append(criar("span", "", f.lancamento));
  }
  const ficha = estado.visita ? `#amigo/${encodeURIComponent(estado.visita.uid)}/filme-${f.tmdb}` : `#filme/${f.tmdb}`;
  info.append(compor("h3", "", f.tmdb ? elo("pessoa", f.filme, ficha) : f.filme));
  if (f.sinopse || f.motivo) info.append(sinopse(f));
  if (dados.children.length) info.append(dados);
  if (f.trailer) info.append(linkTrailer(f));

  const poster = capa(f, "(max-width: 52rem) 7.25rem, 10.5rem");
  if (f.status === "visto" && modo !== "previa" && !li.classList.contains("simples")) {
    const carimbo = criar("span", "carimbo", "Assistido");
    carimbo.setAttribute("aria-hidden", "true"); // o status já é lido ao lado
    animar(carimbo, `carimbo-${f.numero}`, 450, [{ scale: 3.2, opacity: 0 }, { scale: 0.9, opacity: 1, offset: 0.7 }, { scale: 1, opacity: 1 }], { easing: "ease-in" });
    poster.append(carimbo);
  }
  li.append(poster, info);
  if (modo !== "previa") {
    const controles = criar("div", "controles");
    controles.append(editorStatus(f), editorNota(f));
    li.append(controles);
  }
  return li;
}

function mostrarItens() {
  const temNivel = filmes.some((f) => f.nota);
  $(".filtros").hidden = modo === "previa" || !filmes.length;
  $(".importancia").hidden = !temNivel;
  const filtro = modo === "previa" ? FILTROS.todos : FILTROS[$("[name=status]:checked").value];
  const visiveis = filmes.filter((f) => filtro(f) && (!temNivel || modo === "previa" || f.nota >= nivelMinimo));
  const lista = $("#itens");
  lista.replaceChildren();
  for (const fase of new Set(visiveis.map((f) => f.fase))) {
    const daFase = filmes.filter((f) => f.fase === fase);
    const secao = criar("section");
    const titulo = criar("h2", "", fase === undefined ? "Títulos" : `Fase ${fase}`);
    titulo.append(criar("small", "", modo === "previa" ? String(daFase.length)
      : `${daFase.filter(FILTROS.vistos).length} de ${daFase.length} assistidos`));
    const ol = criar("ol");
    ol.append(...visiveis.filter((f) => f.fase === fase).map(item));
    secao.append(titulo, ol);
    lista.append(secao);
  }
  if (filmes.length && !visiveis.length) lista.append(criar("p", "nenhum", "Nenhum título com esses filtros."));
}

function mostrarResumo() {
  const semNotas = modo === "previa" || !filmes.length;
  for (const id of ["resumo", "trilha", "escala"]) $(`#${id}`).hidden = semNotas;
  $("#agora").hidden = true;
  if (semNotas) return;
  const vistos = filmes.filter(FILTROS.vistos).length;
  const pulados = filmes.filter(FILTROS.pulados).length;
  const pct = (vistos / filmes.length).toLocaleString("pt-BR",
    { style: "percent", maximumFractionDigits: 1 });
  const textoPulados = pulados ? ` · ${pulados} ${pulados === 1 ? "pulado" : "pulados"}` : "";
  $("#resumo").replaceChildren(criar("strong", "", vistos),
    ` de ${filmes.length} assistidos (${pct})${textoPulados}`);
  const agora = filmes.filter((f) => f.status === "assistindo").map((f) => f.filme);
  $("#agora").hidden = !agora.length;
  $("#agora").replaceChildren("▶ Assistindo agora: ", criar("strong", "", agora.join(", ")));
  $("#trilha").replaceChildren(...filmes.map((f) => criar("i", f.status)));
}

// Formulário que aparece no lugar, para trocar o nome de uma lista ou duelo.
function formRenomear(id, rotulo, salvar) {
  const r = estado.renomear;
  if (r?.id !== id) return null;
  const form = criar("form", "campo renomear");
  const campo = criar("input");
  campo.type = "text";
  campo.required = true;
  campo.maxLength = 60;
  campo.value = r.texto;
  campo.dataset.chave = "campo-renomear";
  campo.setAttribute("aria-label", rotulo);
  campo.oninput = () => { r.texto = campo.value; };
  const fecharForm = () => { estado.renomear = null; atualizar(); };
  form.append(campo, criar("button", "botao", "Salvar nome"), acionar("botao secundario", "Cancelar", fecharForm));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const nome = campo.value.trim();
    if (nome && await salvar(nome)) fecharForm();
  };
  return form;
}
function abrirRenomear(id, texto) {
  estado.renomear = { id, texto };
  atualizar();
  const campo = $('[data-chave="campo-renomear"]');
  campo?.focus();
  campo?.select();
}

function mostrarLista() {
  const { visita, minhas, faltaListas, usuario } = estado;
  const { id, sub } = rota();
  const pedida = (visita ? sub : id) ?? "";
  const fechada = !pedida || (pedida === PRINCIPAL && !temMaratona(donoDe(visita ?? estado)));
  const lista = fechada ? { id: "", nome: "Lista indisponível", itens: [], situacao: "sumiu" } : montarLista(pedida, visita ?? estado);
  const minhaMaratona = lista.id === PRINCIPAL && temMaratona(usuario.uid);
  const tenho = lista.id === PRINCIPAL ? minhaMaratona && !minhas[PRINCIPAL]?.fora : Boolean(minhas[lista.id] && !minhas[lista.id].fora);
  modo = visita ? "visita" : tenho ? "meu" : "previa";
  filmes = lista.itens;
  document.title = lista.nome;

  const principal = lista.id === PRINCIPAL && !visita;
  $("#titulo").hidden = !principal;
  $("#rodape").textContent = lista.id === PRINCIPAL ? estado.pagina.rodape : "";
  $("#pendencia").hidden = !(principal && estado.admin && estado.faltaImportar);
  $("#legenda").replaceChildren(...(visita ? ["Notas de ", pessoa(visita.uid)] : ["Suas notas"]),
    ": de 1 a 5 estrelas, com meia estrela");

  const cabeca = $("#cabeca");
  cabeca.replaceChildren();
  if (visita) {
    cabeca.append(elo("trailer", `← Listas de ${nomeDe(visita.uid)}`, `#amigo/${encodeURIComponent(visita.uid)}`));
  }
  if (!principal) cabeca.append(criar("h1", "", lista.nome));
  if (lista.situacao) {
    if (lista.situacao === "sumiu") cabeca.append(criar("p", "nenhum", "Este link de lista não é válido. Peça um link novo para a pessoa."));
  } else {
    if (lista.descricao) cabeca.append(criar("p", "", lista.descricao));
    if (lista.dono) cabeca.append(compor("p", "nenhum", "Criada por ", pessoa(lista.dono, lista.dono === usuario.uid ? "você" : undefined)));
    if (modo === "previa") cabeca.append(criar("p", "nenhum", "Adicione ao seu perfil para marcar o que já assistiu e dar as suas notas."));
    const botoes = criar("div", "acoes-foto");
    if (!faltaListas) {
      if (lista.id === PRINCIPAL && !minhaMaratona) {
        // Visita à maratona de um amigo: dá para ver, mas não para levar.
      } else if (!tenho) {
        botoes.append(acionar("botao", "Adicionar ao meu perfil", () => acoes.guardarLista(lista, false)));
      } else if (modo === "meu") {
        const favoritar = acionar("botao secundario", lista.favorita ? "✓ Favorita" : "Favoritar",
          () => acoes.favoritar(lista, !lista.favorita));
        favoritar.setAttribute("aria-pressed", String(lista.favorita));
        favoritar.dataset.chave = "favoritar";
        botoes.append(favoritar);
      } else {
        botoes.append(elo("botao secundario", "Ver as minhas notas", `#lista/${lista.id}`));
      }
      const copiar = acionar("botao secundario", "Copiar link", async () => {
        const link = `${location.origin}${location.pathname}#lista/${lista.id}`;
        if (!await copiarTexto(link)) prompt("Copie o link da lista:", link);
      });
      copiar.dataset.chave = "copiar-lista";
      if (lista.id !== PRINCIPAL) botoes.append(copiar);
      if (modo === "meu") {
        if (!estado.faltaConvites) {
          if (lista.id !== PRINCIPAL) botoes.append(elo("botao secundario", "Convidar amigo", `#convidar/${lista.id}`));
          if (lista.id !== PRINCIPAL || amigosTodos().some(temMaratona)) {
            botoes.append(elo("botao secundario", "Criar duelo", `#desafiar/${lista.id}`));
          }
        }
        const mais = criar("details", "menu mais-opcoes");
        const opcoes = criar("div", "submenu");
        if (lista.dono === usuario.uid || (lista.id === PRINCIPAL && estado.admin)) {
          opcoes.append(acionar("", "Mudar nome", () => abrirRenomear(lista.id, lista.nome)));
        }
        if (lista.dono === usuario.uid) opcoes.append(elo("", "Editar títulos", `#editar/${lista.id}`));
        opcoes.append(acionar("", "Tirar do perfil", () => {
          if (confirm(`Tirar ${lista.nome} do seu perfil? As suas notas ficam guardadas.`)) acoes.guardarLista(lista, true);
        }));
        mais.append(criar("summary", "", "Mais opções"), opcoes);
        botoes.append(mais);
      }
    }
    const trocarNome = formRenomear(lista.id, "Novo nome da lista", (nome) => acoes.renomearLista(lista, nome));
    if (trocarNome) cabeca.append(trocarNome);
    cabeca.append(botoes);
  }
  mostrarResumo();
  mostrarItens();
  ajustarTitulo(true);
}

// A medida depende da fonte: refaz quando ela termina de carregar.
document.fonts.addEventListener("loadingdone", () => ajustarTitulo(true));

// O título ocupa toda a largura: uma linha em telas largas, duas nas estreitas.
let larguraTitulo = 0;
function ajustarTitulo(forcar = false) {
  const h1 = $("#titulo");
  const largura = h1.clientWidth;
  const texto = estado.pagina?.titulo;
  if (!texto || !largura || (largura === larguraTitulo && !forcar)) return;
  larguraTitulo = largura;
  let linhas = [texto];
  if (largura < 640) {
    const palavras = texto.split(" ");
    let corte = 1;
    while (corte < palavras.length - 1 &&
           palavras.slice(0, corte).join(" ").length < texto.length / 3) corte++;
    linhas = [palavras.slice(0, corte).join(" "), palavras.slice(corte).join(" ")].filter(Boolean);
  }
  h1.setAttribute("aria-label", texto);
  h1.replaceChildren(...linhas.map((l) => criar("span", "", l)));
  for (const span of h1.children) {
    // A largura das letras não cresce de forma exata, então a segunda volta corrige a primeira.
    let tamanho = 48;
    for (let volta = 0; volta < 3; volta++) {
      span.style.fontSize = `${tamanho}px`;
      tamanho *= (largura - 1) / span.getBoundingClientRect().width;
    }
    span.style.fontSize = `${tamanho}px`;
  }
}
new ResizeObserver(() => ajustarTitulo()).observe($("#titulo"));

/* ---------- Convites e duelos ---------- */

const amigosTodos = () => [...new Set([...estado.dei, ...estado.recebi])]
  .sort((a, b) => nomeDe(a).localeCompare(nomeDe(b), "pt-BR"));
const nomeLista = (id) => montarLista(id, estado).nome;
const outroLado = (d) => (d.de === estado.usuario.uid ? d.para : d.de);
const porData = ([, a], [, b]) => (b.criado?.seconds ?? Infinity) - (a.criado?.seconds ?? Infinity);
// Convite ou duelo da maratona só vale entre os donos dela.
const vale = (c) => c.lista !== PRINCIPAL || (temMaratona(c.de) && temMaratona(c.para));
const duelosCom = (status) => Object.entries(estado.duelos).filter(([, d]) => d.status === status && vale(d)).sort(porData);

// Tudo que espera uma resposta minha (para) ou de um amigo (de).
function pendentes(lado) {
  const meus = ([, c]) => c[lado] === estado.usuario.uid;
  return [
    ...Object.entries(estado.convites).filter(([, c]) => vale(c)).filter(meus).sort(porData).map(([id, c]) => ({ ...c, id, tipo: "lista" })),
    ...duelosCom("pendente").filter(meus).map(([id, c]) => ({ ...c, id, tipo: "duelo" })),
  ];
}

function textoConvite(c) {
  const p = criar("p");
  p.append(compor("strong", "", pessoa(c.de)), ...(c.tipo === "lista"
    ? [" convidou você para a lista ", criar("strong", "", nomeLista(c.lista)), "."]
    : [" desafiou você para o duelo ", criar("strong", "", c.nome), ` na lista ${nomeLista(c.lista)}. Se aceitar, um vê as notas do outro nessa lista.`]));
  return p;
}
const botoesConvite = (c) => [
  acionar("botao", "Aceitar", () => acoes.aceitar(c)),
  acionar("botao secundario", "Recusar", () => acoes.apagarConvite(c, "Convite recusado")),
];

function mostrarConvites() {
  const tela = $("#convites");
  tela.replaceChildren(criar("h1", "", "Convites"));
  if (estado.faltaConvites) { tela.append(avisoConvites()); return; }
  const secao = (titulo, itens, nenhum, linha) => {
    const el = criar("section", "amigos");
    const ul = criar("ul");
    ul.append(...itens.map((c) => {
      const li = criar("li", "amigo pedido");
      li.append(...linha(c));
      return li;
    }));
    el.append(criar("h2", "", titulo), itens.length ? ul : criar("p", "nenhum", nenhum));
    return el;
  };
  const quem = (conteudo) => { const el = criar("div", "quem"); el.append(...conteudo); return el; };
  const botoes = (lista) => { const el = criar("div", "acoes-pedido"); el.append(...lista); return el; };
  tela.append(
    secao("Esperando a sua resposta", pendentes("para"), "Nenhum convite no momento.", (c) =>
      [avatar(estado.perfis[c.de]), quem([textoConvite(c)]), botoes(botoesConvite(c))]),
    secao("Enviados por você", pendentes("de"), "Nenhum convite esperando resposta.", (c) =>
      [avatar(estado.perfis[c.para]),
        quem([compor("strong", "", pessoa(c.para)), criar("p", "", c.tipo === "lista" ? `Lista ${nomeLista(c.lista)}` : `Duelo ${c.nome}, na lista ${nomeLista(c.lista)}`)]),
        botoes([acionar("botao secundario", "Cancelar convite", () => acoes.apagarConvite(c, "Convite cancelado"))])]));
}

const avisoConvites = () => criar("p", "nenhum", estado.admin
  ? "Falta publicar as regras novas no Firebase. Até lá, não dá para enviar convites nem criar duelos."
  : "Convites e duelos ainda estão sendo ativados. Volte daqui a pouco.");

// A mesma tela envia convite para lista e chama para duelo; o endereço já pode trazer lista e amigo.
function mostrarEnvio() {
  const tela = $("#envio");
  const { nome: pagina, id, sub } = rota();
  const duelo = pagina === "desafiar";
  const titulo = duelo ? "Novo duelo" : "Convidar para uma lista";
  document.title = titulo;
  tela.replaceChildren(criar("h1", "", titulo));
  if (estado.faltaConvites) { tela.append(avisoConvites()); return; }
  const amigos = amigosTodos();
  if (!amigos.length) {
    tela.append(criar("p", "nenhum", "Você ainda não tem amigos aqui. Adicione alguém primeiro."), elo("botao", "Adicionar amigos", "#adicionar"));
    return;
  }
  const chave = location.hash;
  if (estado.envio?.chave !== chave) estado.envio = { chave, lista: id, amigo: sub, nome: "" };
  const r = estado.envio;
  if (!amigos.includes(r.amigo)) r.amigo = (r.lista === PRINCIPAL && amigos.find(temMaratona)) || amigos[0];
  const listas = listasDe(estado).filter((l) => !l.situacao && (l.id !== PRINCIPAL || (duelo && temMaratona(r.amigo))));
  if (!listas.length) {
    tela.append(criar("p", "nenhum", "Você ainda não tem uma lista para isso. Crie uma primeiro."), elo("botao", "Criar lista", "#nova"));
    return;
  }
  if (!listas.some((l) => l.id === r.lista)) r.lista = listas[0].id;

  const form = criar("form", "editor");
  const escolher = (texto, campo, opcoes) => compor("div", "rotulo", texto,
    seletor(`envio-${campo}`, texto, r[campo], opcoes, (novo) => { r[campo] = novo; atualizar(); }));
  form.append(criar("p", "nenhum", duelo
    ? "Vocês dão notas para os mesmos títulos e o site compara lado a lado. O duelo começa quando a pessoa aceitar; aí um vê as notas do outro nessa lista."
    : "A pessoa recebe um aviso aqui no site. A lista só entra no perfil dela se ela aceitar."));
  if (duelo) {
    const rotulo = criar("label", "rotulo", "Nome do duelo");
    const campo = criar("input");
    campo.type = "text";
    campo.required = true;
    campo.maxLength = 60;
    campo.value = r.nome;
    campo.placeholder = "Ex.: Quem tem o melhor gosto?";
    campo.dataset.chave = "envio-nome";
    campo.oninput = () => { r.nome = campo.value; };
    rotulo.append(campo);
    form.append(rotulo);
  }
  form.append(escolher("Amigo", "amigo", amigos.map((uid) => [uid, nomeDe(uid), () => avatar(estado.perfis[uid])])),
    escolher("Lista", "lista", listas.map((l) => [l.id, l.nome])));
  const enviar = criar("button", "botao", duelo ? "Desafiar" : "Enviar convite");
  const botoes = criar("div", "acoes-foto");
  botoes.append(enviar, elo("botao secundario", "Ver convites enviados", "#convites"));
  form.append(botoes);
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (duelo && !r.nome.trim()) { avisar("Dê um nome para o duelo."); return; }
    enviar.disabled = true;
    const foi = await (duelo ? acoes.desafiar(r.lista, r.amigo, r.nome.trim()) : acoes.convidar(r.lista, r.amigo));
    enviar.disabled = false;
    if (foi) { estado.envio = null; location.hash = "#convites"; }
  };
  tela.append(form);
}

function linksDuelos(duelos) {
  const ul = criar("ul");
  ul.append(...duelos.map(([id, d]) => {
    const outro = outroLado(d);
    const li = criar("li", "duelo-linha");
    // O link do duelo cobre a linha toda; os nomes ficam por cima dele.
    li.append(avatar(estado.perfis[outro]), compor("div", "quem",
      compor("strong", "", elo("duelo-link", d.nome, `#duelo/${id}`)),
      compor("small", "", pessoa(estado.usuario.uid, "Você"), " e ", pessoa(outro), ` · ${nomeLista(d.lista)}`)));
    return li;
  }));
  return ul;
}

function mostrarDuelos() {
  const tela = $("#duelos");
  const topo = criar("div", "topo-pagina");
  topo.append(criar("h1", "", "Duelos"));
  tela.replaceChildren(topo);
  if (estado.faltaConvites) { tela.append(avisoConvites()); return; }
  topo.append(elo("botao", "+ Novo duelo", "#desafiar"));
  const secao = criar("section", "amigos");
  const ativos = duelosCom("aceito");
  secao.append(criar("h2", "", "Em andamento"), ativos.length ? linksDuelos(ativos)
    : criar("p", "nenhum", "Nenhum duelo ainda. Desafie um amigo e compare as notas de vocês."));
  tela.append(secao);
  const esperando = pendentes("para").concat(pendentes("de")).filter((c) => c.tipo === "duelo").length;
  if (esperando) tela.append(elo("trailer", `Ver duelos esperando resposta (${esperando})`, "#convites"));
}

function mostrarDuelo() {
  const tela = $("#duelo");
  const { id } = rota();
  const d = estado.duelos[id] && vale(estado.duelos[id]) ? estado.duelos[id] : null;
  tela.replaceChildren(elo("trailer", "← Duelos", "#duelos"));
  if (!d) { tela.append(criar("h1", "", "Duelo não encontrado"), criar("p", "nenhum", "Ele pode ter sido encerrado.")); return; }
  document.title = d.nome;
  tela.append(criar("h1", "", d.nome));
  const outro = outroLado(d);
  const nomeOutro = nomeDe(outro);
  if (d.status !== "aceito") {
    tela.append(criar("p", "nenhum", "Este duelo ainda espera uma resposta."), elo("botao", "Ver convites", "#convites"));
    return;
  }
  const lista = criar("p", "nenhum", "Lista: ");
  lista.append(elo("trailer", nomeLista(d.lista), `#lista/${d.lista}`));
  tela.append(lista);
  const botoes = criar("div", "acoes-foto");
  botoes.append(elo("botao", "Dar minhas notas", `#lista/${d.lista}`));
  if (d.de === estado.usuario.uid) botoes.append(acionar("botao secundario", "Mudar nome", () => abrirRenomear(id, d.nome)));
  botoes.append(acionar("botao secundario", "Encerrar duelo", async () => {
    if (!confirm(`Encerrar ${d.nome}? Ele some para vocês dois. As notas continuam nas listas de cada um.`)) return;
    if (await acoes.encerrarDuelo(id, d)) location.hash = "#duelos";
  }));
  tela.append(botoes);
  const form = formRenomear(id, "Novo nome do duelo", (nome) => acoes.renomearDuelo(id, nome));
  if (form) tela.append(form);

  const meus = montarLista(d.lista, estado);
  if (estado.oponente?.id !== id || !estado.oponente.fonte || meus.situacao) {
    tela.append(criar("p", "nenhum", estado.oponente?.erro ? "Não foi possível carregar as notas do duelo. Recarregue a página." : "Carregando…"));
    return;
  }
  const deles = montarLista(d.lista, estado.oponente.fonte);
  const pares = meus.itens.map((f, n) => ({ f, eu: f.notaDela, outro: deles.itens[n].notaDela, statusOutro: deles.itens[n].status }));
  const ambos = pares.filter((p) => p.eu != null && p.outro != null);
  const media = (campo) => {
    const notas = pares.map((p) => p[campo]).filter((n) => n != null);
    return [notas.length, notas.length ? (notas.reduce((a, b) => a + b, 0) / notas.length)
      .toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "–"];
  };
  const placar = criar("div", "placar");
  for (const [campo, uid, nome] of [["eu", estado.usuario.uid, "Você"], ["outro", outro, nomeOutro]]) {
    const [quantas, valor] = media(campo);
    const venceu = ambos.filter((p) => (campo === "eu" ? p.eu > p.outro : p.outro > p.eu)).length;
    const lado = criar("div", `lado ${campo}`);
    lado.append(avatar(estado.perfis[uid] ?? { nome }), compor("strong", "nome-lado", pessoa(uid, nome)), criar("strong", "media", valor),
      criar("small", "", `média de ${quantas} ${quantas === 1 ? "nota" : "notas"}`),
      criar("small", "", `venceu em ${venceu}`));
    placar.append(lado);
  }
  const contra = criar("span", "contra", "VS");
  contra.setAttribute("aria-hidden", "true");
  placar.append(contra);
  tela.append(placar);
  if (ambos.length) {
    const iguais = ambos.filter((p) => p.eu === p.outro).length;
    const maior = ambos.reduce((a, b) => (Math.abs(b.eu - b.outro) > Math.abs(a.eu - a.outro) ? b : a));
    tela.append(criar("p", "veredito", `Vocês dois deram nota para ${ambos.length} ${ambos.length === 1 ? "título" : "títulos"} e concordaram em ${iguais}.${
      maior.eu === maior.outro ? "" : ` A maior diferença é em ${maior.f.filme}: ${formatar(maior.eu)} a ${formatar(maior.outro)}.`}`));
  } else {
    tela.append(criar("p", "veredito", "Ainda não há um título com nota dos dois."));
  }

  const linhas = criar("div");
  tela.append(interruptor("so-ambos", "Mostrar só os que têm nota dos dois", estado.soAmbos, (ligado) => {
    estado.soAmbos = ligado;
    // Reserva espaço para a página não pular quando a lista encurta.
    linhas.style.minHeight = `${innerHeight}px`;
    desenhar();
  }), linhas);

  // Cada linha é espelhada: pôster, nome e nota | nota, nome e pôster.
  const cabecalho = criar("div", "confronto nomes");
  cabecalho.append(compor("strong", "", pessoa(estado.usuario.uid, "Você")), compor("strong", "", pessoa(outro)));
  const metade = (f, classe, quem, valor, status, outroValor) => {
    const lado = criar("div", `metade ${classe}${valor != null && outroValor != null && valor > outroValor ? " maior" : ""}`);
    const nota = criar("div", "nota-duelo");
    if (valor == null) {
      nota.append(criar("span", "sem-nota", status === "visto" ? "Sem nota" : status === "assistindo" ? "Assistindo" : ROTULOS[status]));
    } else {
      const estrelas = criar("span", "estrelas");
      estrelas.style.setProperty("--pct", `${valor * 20}%`);
      estrelas.setAttribute("aria-hidden", "true");
      nota.append(criar("strong", "", formatar(valor)), estrelas);
    }
    nota.prepend(criar("span", "so-leitor", `${quem}: `));
    lado.append(capa(f, "(max-width: 40rem) 4.25rem, 7rem"), criar("p", "nome-filme", f.filme), nota);
    return lado;
  };
  // Só as linhas são refeitas ao ligar ou desligar: refazer a tela toda cortaria a animação.
  function desenhar() {
    const visiveis = estado.soAmbos ? ambos : pares;
    if (!visiveis.length) { linhas.replaceChildren(criar("p", "nenhum", "Nenhum título com nota dos dois ainda.")); return; }
    linhas.replaceChildren(cabecalho, compor("ol", "confrontos", ...visiveis.map((p) => compor("li", "confronto",
      metade(p.f, "eu", "Você", p.eu, p.f.status, p.outro),
      metade(p.f, "outro", nomeOutro, p.outro, p.statusOutro, p.eu)))));
  }
  desenhar();
}

/* ---------- Perfil ---------- */

function avatar(perfil, tamanho = "") {
  const el = criar("span", `avatar ${tamanho}`);
  if (perfil?.foto) {
    const img = criar("img");
    img.src = perfil.foto;
    img.alt = "";
    el.append(img);
  } else {
    el.textContent = (perfil?.nome || "?").trim().charAt(0).toUpperCase();
  }
  return el;
}

async function prepararFoto(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const lado = Math.min(img.naturalWidth, img.naturalHeight);
    const tela = criar("canvas");
    tela.width = tela.height = 320;
    tela.getContext("2d").drawImage(img, (img.naturalWidth - lado) / 2,
      (img.naturalHeight - lado) / 2, lado, lado, 0, 0, 320, 320);
    return tela.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// A capa é uma arte do TMDB. O perfil é escrito pela própria pessoa, então o formato é conferido aqui.
function faixaDe(perfil) {
  const c = perfil?.capa;
  const { poster: arte } = limparItem({ poster: c?.arte });
  if (!arte) return [];
  const img = criar("img");
  img.src = capaTmdb(arte, "w1280");
  img.srcset = `${capaTmdb(arte, "w780")} 780w, ${capaTmdb(arte, "w1280")} 1280w`;
  img.sizes = "(max-width: 75rem) 100vw, 72rem";
  img.alt = "";
  const faixa = compor("div", "faixa", img);
  if (Number.isInteger(c.tmdb)) faixa.append(elo("de-onde", String(c.nome ?? "").slice(0, 120), `#filme/${c.tmdb}`));
  return [faixa];
}

// Artes de um filme: undefined enquanto carrega, null se não existe, "erro" se a busca falhou.
function artesDe(id) {
  const meu = estado;
  if (!(id in meu.artes) && meu.tmdb) {
    meu.artes[id] = undefined;
    tmdb(`movie/${id}`, { append_to_response: "images", include_image_language: "null,pt,en" }).then((d) => {
      const boas = (d.images?.backdrops ?? []).filter((a) => a.width >= 1280 && limparItem({ poster: a.file_path }).poster);
      // Primeiro as artes sem nada escrito, que combinam melhor com o nome da pessoa por perto.
      boas.sort((a, b) => Boolean(a.iso_639_1) - Boolean(b.iso_639_1));
      meu.artes[id] = { nome: limparItem({ nome: d.title }).nome, artes: boas.map((a) => a.file_path), mostrar: 12 };
    }).catch((erro) => { meu.artes[id] = erro.message === "TMDB 404" ? null : "erro"; })
      .then(() => { if (estado === meu && telaAtual() === "capa") atualizar(); });
  }
  return meu.artes[id];
}

function mostrarCapa() {
  const tela = $("#capa");
  const id = /^\d{1,9}$/.test(rota().id ?? "") ? Number(rota().id) : 0;
  tela.replaceChildren(elo("trailer", id ? "← Escolher outro filme" : "← Meu perfil", id ? "#capa" : "#perfil"));
  if (!estado.tmdb) {
    tela.append(criar("h1", "", "Escolher capa"), criar("p", "nenhum", "A busca de filmes ainda não foi ativada pelo administrador."));
    return;
  }
  if (!id) {
    const linha = (f) => linhaFilme({ ...f, comentario: "" }, `#capa/${f.tmdb}`, f.ano ?? "Sem data");
    tela.append(criar("h1", "", "Escolher capa"), criar("p", "nenhum", "Pesquise um filme e escolha uma das artes dele."),
      pesquisaTmdb("capa", linha, () => {
        const favoritos = filmesDe(estado).filter((f) => f.tmdb && !ehSerie(f.tmdb) && f.notaDela >= 4).sort((a, b) => b.notaDela - a.notaDela).slice(0, 6);
        return favoritos.length ? [criar("li", "dica-achados", "Os que você mais gostou"), ...favoritos.map((f) => linhaFilme({ ...f, comentario: "" }, `#capa/${f.tmdb}`))] : [];
      }));
    return;
  }
  const dados = artesDe(id);
  if (!dados || dados === "erro") {
    tela.append(criar("p", "nenhum", dados === null ? "Filme não encontrado."
      : dados ? "Não foi possível carregar as artes agora. Recarregue a página." : "Carregando…"));
    return;
  }
  const { nome, artes } = dados;
  tela.append(criar("h1", "", nome), criar("p", "nenhum", artes.length ? "Toque na arte que você quer na capa." : "Este filme não tem artes para capa. Escolha outro."));
  const atualArte = meuPerfil().capa?.arte;
  const grade = criar("div", "artes");
  grade.append(...artes.slice(0, dados.mostrar).map((arte, n) => {
    const img = criar("img");
    img.src = capaTmdb(arte, "w780");
    img.alt = "";
    img.loading = "lazy";
    const botao = acionar("arte", undefined, async () => {
      if (await acoes.salvarCapa({ arte, tmdb: id, nome })) location.hash = "#perfil";
    });
    botao.setAttribute("aria-label", `Usar a arte ${n + 1} de ${nome}`);
    botao.dataset.chave = `arte-${n}`;
    botao.append(img);
    if (arte === atualArte) {
      botao.setAttribute("aria-pressed", "true");
      botao.append(criar("span", "", "Sua capa"));
    }
    return botao;
  }));
  tela.append(grade);
  if (artes.length > dados.mostrar) {
    tela.append(acionar("botao secundario", `Mostrar mais artes (${artes.length - dados.mostrar})`, () => { dados.mostrar += 12; atualizar(); }));
  }
}

function cartaoPerfil(uid, perfil, meu) {
  const cartao = criar("section", "cartao");
  const dados = criar("div", "quem");
  dados.append(compor(meu ? "h1" : "h3", "", meu ? perfil.nome : pessoa(uid)), criar("p", "", (meu ? estado.usuario.email : estado.acessos[uid]?.email) ?? ""));
  if (meu) dados.append(criar("p", "", `Seu ID de amigo: ${perfil.nome}`));
  if (meu && estado.admin) dados.append(criar("p", "papel", "Administrador"));

  const controles = criar("div", "acoes-perfil");
  const acoesFoto = criar("div", "acoes-foto");
  const rotulo = criar("label", "botao", perfil.foto ? "Trocar foto" : "Adicionar foto");
  const entrada = criar("input");
  entrada.type = "file";
  entrada.accept = "image/*";
  entrada.setAttribute("aria-label", `Escolher foto de ${perfil.nome}`);
  entrada.onchange = async () => {
    const [arquivo] = entrada.files;
    entrada.value = "";
    if (!arquivo) return;
    avisar("Preparando a foto…");
    let foto;
    try {
      foto = await prepararFoto(arquivo);
    } catch {
      avisar("Não foi possível abrir essa imagem. Tente uma foto JPG ou PNG.");
      return;
    }
    acoes.salvarFoto(uid, foto);
  };
  rotulo.append(entrada);
  acoesFoto.append(rotulo);
  if (perfil.foto) {
    const remover = criar("button", "botao secundario", "Remover foto");
    remover.type = "button";
    remover.onclick = () => {
      if (confirm(`Remover a foto de ${perfil.nome}?`)) acoes.salvarFoto(uid, "");
    };
    acoesFoto.append(remover);
  }
  if (meu) {
    acoesFoto.append(elo("botao secundario", perfil.capa ? "Trocar capa" : "Escolher capa", "#capa"));
    if (perfil.capa) {
      acoesFoto.append(acionar("botao secundario", "Remover capa", () => { if (confirm("Remover a capa do seu perfil?")) acoes.salvarCapa(null); }));
    }
  }
  controles.append(acoesFoto);
  if (!meu && estado.dei.includes(uid)) {
    dados.append(criar("p", "", "✓ Já pode ver as suas listas"));
  } else if (!meu) {
    const adicionar = criar("button", "botao", "Adicionar como amigo");
    adicionar.type = "button";
    adicionar.setAttribute("aria-label", `Adicionar ${perfil.nome} como amigo`);
    adicionar.onclick = () => acoes.adicionarUid(uid);
    acoesFoto.prepend(adicionar);
  }
  if (meu) {
    controles.append(formulario("nome", "Trocar nome", "Novo nome", estado.rascunho.nome ?? perfil.nome,
      (texto) => acoes.trocarNome(texto)));
  }
  cartao.append(avatar(perfil, "grande"), dados, controles);
  return cartao;
}

function formulario(chave, rotulo, descricao, valor, enviar) {
  const form = criar("form", "campo");
  const entrada = criar("input");
  entrada.type = "text";
  entrada.maxLength = 30;
  entrada.required = true;
  entrada.autocomplete = "off";
  entrada.autocapitalize = "off";
  entrada.spellcheck = false;
  entrada.value = valor;
  entrada.dataset.chave = `campo-${chave}`;
  entrada.setAttribute("aria-label", descricao);
  entrada.placeholder = descricao;
  // Guarda o que foi digitado: a tela é refeita quando chegam dados novos.
  entrada.oninput = () => { estado.rascunho[chave] = entrada.value; };
  const botao = criar("button", chave === "amigo" ? "botao" : "botao secundario", rotulo);
  form.append(entrada, botao);
  form.onsubmit = (e) => { e.preventDefault(); enviar(entrada.value.trim()); };
  return form;
}

function linhaAmigo(uid, acao) {
  const li = criar("li", "amigo");
  li.append(avatar(estado.perfis[uid]), compor("strong", "", pessoa(uid)), acao);
  return li;
}

function linhaVisita(uid) {
  const link = elo("botao secundario", "Visitar", `#amigo/${encodeURIComponent(uid)}`);
  link.setAttribute("aria-label", `Visitar as listas de ${nomeDe(uid)}`);
  return linhaAmigo(uid, link);
}

// Perfil de outra pessoa: completo se ela me adicionou; senão, só nome e foto.
function mostrarAmigo() {
  const { uid, negado } = estado.visita;
  const perfil = estado.perfis[uid];
  const nome = nomeDe(uid);
  document.title = perfil ? nome : "Perfil";
  const topo = compor("div", "visitado", avatar(perfil, "grande"),
    compor("div", "quem", criar("h1", "", perfil ? nome : "Perfil não encontrado"), elo("trailer", "← Lista de amigos", "#amigos")));
  $("#amigo").replaceChildren(...faixaDe(perfil), topo);
  if (!perfil) return;
  if (negado) {
    const dei = estado.dei.includes(uid);
    const botoes = criar("div", "acoes-foto");
    if (!dei) botoes.append(acionar("botao", "Adicionar como amigo", () => acoes.adicionarUid(uid)));
    botoes.append(acionar(dei ? "botao" : "botao secundario", "Copiar meu link de amigo", async () => {
      if (!await copiarTexto(meuLink())) prompt("Copie o seu link de amigo:", meuLink());
    }));
    $("#amigo").append(compor("section", "amigos", criar("h2", "", "Perfil fechado"), criar("p", "nenhum", dei
      ? `${nome} já pode ver as suas listas, mas ainda não adicionou você. Envie o seu link para ver o perfil completo.`
      : `As listas e notas aparecem aqui quando ${nome} adicionar você como amigo.`), botoes));
    return;
  }
  const base = `#amigo/${encodeURIComponent(uid)}/`;
  const listas = listasDe(estado.visita);
  const favoritas = listas.filter((l) => l.favorita);
  $("#amigo").append(secaoAvaliacoes(uid), ...(favoritas.length ? [secaoListas("Listas favoritas", favoritas, "", base)] : []),
    secaoListas("Todas as listas", listas, "Nenhuma lista no perfil desta pessoa.", base));
}

function lerLink(uid) {
  const cartao = criar("section", "convite");
  const quem = estado.perfis[uid];
  if (!quem) {
    cartao.append(criar("p", "", "Este link de amigo não é válido. Peça um link novo para a pessoa."));
  } else if (uid === estado.usuario.uid) {
    cartao.append(criar("p", "", "Este é o seu próprio link. Envie para a pessoa que você quer que adicione você."));
  } else {
    const texto = criar("div", "quem");
    const jaTem = estado.dei.includes(uid);
    texto.append(compor("h2", "", ...(jaTem ? [pessoa(uid), " já é seu amigo"] : ["Adicionar ", pessoa(uid), "?"])),
      criar("p", "", jaTem ? "Essa pessoa já pode ver as suas listas." : "Essa pessoa vai poder ver as suas listas e notas, sem mudar nada."));
    if (!jaTem) {
      const botao = criar("button", "botao", `Adicionar ${quem.nome}`);
      botao.type = "button";
      botao.onclick = () => acoes.adicionarUid(uid);
      texto.append(botao);
    }
    cartao.append(avatar(quem, "grande"), texto);
  }
  return cartao;
}

function meuLink() {
  return `${location.origin}${location.pathname}#adicionar/${encodeURIComponent(estado.usuario.uid)}`;
}

function mostrarAdicionar() {
  const tela = $("#adicionar");
  tela.replaceChildren(criar("h1", "", "Adicionar amigos"));
  const { nome, id } = rota();
  if (nome === "adicionar" && id) tela.append(lerLink(id));

  const porNome = criar("section", "amigos");
  porNome.append(criar("h2", "", "Pelo ID de amigo"),
    criar("p", "nenhum", "Quem você adiciona passa a ver as suas listas e notas, sem poder mudar nada."),
    formulario("amigo", "Adicionar amigo", "Nome (ID) da pessoa", estado.rascunho.amigo,
      (texto) => acoes.adicionarAmigo(texto)));

  const porLink = criar("section", "amigos");
  const campo = criar("div", "campo");
  const link = criar("input");
  link.type = "text";
  link.readOnly = true;
  link.value = meuLink();
  link.dataset.chave = "campo-link";
  link.setAttribute("aria-label", "Seu link de amigo");
  link.onfocus = () => link.select();
  const copiar = criar("button", "botao", "Copiar link");
  copiar.type = "button";
  copiar.dataset.chave = "copiar-link";
  copiar.onclick = async () => {
    if (await copiarTexto(link.value)) return;
    link.focus();
    avisar("Não foi possível copiar sozinho. O link está selecionado: copie manualmente.");
  };
  campo.append(link, copiar);
  porLink.append(criar("h2", "", "Seu link de amigo"),
    criar("p", "nenhum", "Envie para alguém adicionar você. Quando a pessoa aceitar, você poderá visitar as listas dela."),
    campo, criar("p", "nenhum", `Seu ID de amigo: ${meuPerfil().nome}`));

  const lista = criar("a", "trailer", "Ver lista de amigos");
  lista.href = "#amigos";
  tela.append(porNome, porLink, lista);
}

function mostrarAmigos() {
  const topo = criar("div", "topo-pagina");
  const adicionar = criar("a", "botao", "+ Adicionar amigos");
  adicionar.href = "#adicionar";
  topo.append(criar("h1", "", "Lista de amigos"), adicionar);

  const secao = criar("section", "amigos");
  const amigos = amigosTodos();
  if (amigos.length) {
    const ul = criar("ul");
    ul.append(...amigos.map((uid) => {
      const nome = nomeDe(uid);
      const dei = estado.dei.includes(uid);
      const recebi = estado.recebi.includes(uid);
      const li = criar("li", "amigo pedido");
      const quem = criar("div", "quem");
      quem.append(compor("strong", "", pessoa(uid)), criar("p", "", dei && recebi ? "Um pode ver as listas do outro"
        : dei ? "Pode ver as suas listas" : "Você pode ver as listas desta pessoa"));
      const botoes = criar("div", "acoes-pedido");
      const por = encodeURIComponent(uid);
      if (recebi) botoes.append(elo("botao", "Visitar", `#amigo/${por}`));
      if (!estado.faltaConvites) {
        botoes.append(elo("botao secundario", "Convidar", `#convidar/-/${por}`),
          elo("botao secundario", "Duelo", `#desafiar/-/${por}`));
      }
      if (!dei) {
        botoes.append(acionar("botao secundario", "Adicionar", () => acoes.adicionarUid(uid)));
      } else {
        botoes.append(acionar("botao secundario", "Remover", () => {
          if (confirm(`${nome} não poderá mais ver as suas listas. Remover?`)) acoes.removerAmigo(uid);
        }));
      }
      for (const b of botoes.children) b.setAttribute("aria-label", `${b.textContent}: ${nome}`);
      li.append(avatar(estado.perfis[uid]), quem, botoes);
      return li;
    }));
    secao.append(ul);
  } else {
    secao.append(criar("p", "nenhum", "Nenhum amigo ainda. Adicione alguém ou envie o seu link de amigo."));
  }
  $("#amigos").replaceChildren(topo, secao);
}

function botaoAcesso(uid, status, rotulo, classe = "botao") {
  const { nome, email } = estado.acessos[uid];
  const botao = criar("button", classe, rotulo);
  botao.type = "button";
  botao.setAttribute("aria-label", `${rotulo}: ${nome} (${email})`);
  botao.onclick = () => {
    if (rotulo === "Retirar acesso" && !confirm(`${nome} não poderá mais entrar no site. Retirar o acesso?`)) return;
    acoes.decidir(uid, status);
  };
  return botao;
}

const pedidos = (status) => Object.entries(estado.acessos).filter(([, a]) => a.status === status)
  .sort(([, a], [, b]) => (a.pedido?.seconds ?? Infinity) - (b.pedido?.seconds ?? Infinity));

// Avisos no topo: pedidos de acesso (administrador) e convites de amigos, em qualquer página.
function mostrarChegada() {
  const acessos = estado.admin ? pedidos("pendente") : [];
  const convites = pendentes("para");
  const total = acessos.length + convites.length;
  document.title = `${total ? `(${total}) ` : ""}${document.title} · Meia Estrela`;
  for (const [id, n] of [["quantos-convites", convites.length], ["quantos-comunidade", convites.length]]) {
    $(`#${id}`).hidden = !n;
    $(`#${id}`).textContent = n;
    $(`#${id}`).setAttribute("aria-label", `${n} esperando`);
  }
  const faixa = (texto, botoes, quantos, pagina, um, varios) => {
    const caixa = criar("div", "largura");
    const link = quantos > 1 ? `Ver ${quantos} ${varios}` : `Ver ${um}`;
    caixa.append(texto, ...botoes);
    if (quantos > 1) caixa.append(elo("trailer", link, pagina));
    // No celular a faixa fica baixa: um botão só, que leva à página onde se responde.
    caixa.append(elo("botao ver-pedido", link, pagina));
    return caixa;
  };
  const faixas = [];
  if (acessos.length && rota().nome !== "aprovacoes") {
    const [uid, { nome, email }] = acessos[0];
    const texto = criar("p");
    texto.append(compor("strong", "", pessoa(uid, nome)), ` (${email}) quer entrar no site. Aprovar?`);
    faixas.push(faixa(texto, [botaoAcesso(uid, "aprovado", "Aprovar"), botaoAcesso(uid, "recusado", "Recusar", "botao secundario")],
      acessos.length, "#aprovacoes", "pedido", "pedidos"));
  }
  if (convites.length && rota().nome !== "convites") {
    faixas.push(faixa(textoConvite(convites[0]), botoesConvite(convites[0]), convites.length, "#convites", "convite", "convites"));
  }
  $("#chegada").hidden = !faixas.length;
  $("#chegada").replaceChildren(...faixas);
}

function mostrarAprovacoes() {
  const { admin, acessos, faltaRegra } = estado;
  const esperando = admin ? pedidos("pendente") : [];
  $("#ir-aprovacoes").hidden = !admin;
  $("#quantos").hidden = !esperando.length;
  $("#quantos").textContent = esperando.length;
  $("#quantos").setAttribute("aria-label", `${esperando.length} esperando`);
  const tela = $("#aprovacoes");
  tela.replaceChildren();
  if (!admin) return;
  tela.append(criar("h1", "", "Aprovações"));
  if (faltaRegra) {
    tela.append(criar("p", "nenhum", "Falta publicar as regras novas no Firebase. Até lá, ninguém consegue pedir acesso."));
    return;
  }
  for (const [status, titulo, nenhum, botoes] of [
    ["pendente", "Esperando a sua decisão", "Nenhum pedido no momento.",
      [["aprovado", "Aprovar"], ["recusado", "Recusar", "botao secundario"]]],
    ["aprovado", "Com acesso", "Você ainda não aprovou ninguém.", [["recusado", "Retirar acesso", "botao secundario"]]],
    ["recusado", "Sem acesso", "Ninguém foi recusado.", [["aprovado", "Aprovar", "botao secundario"]]],
  ]) {
    const secao = criar("section", "amigos");
    secao.append(criar("h2", "", titulo));
    const lista = pedidos(status);
    if (lista.length) {
      const ul = criar("ul");
      ul.append(...lista.map(([uid]) => {
        const { nome, email, pedido } = acessos[uid];
        const li = criar("li", "amigo pedido");
        const quem = criar("div", "quem");
        const quando = pedido ? ` · pediu em ${pedido.toDate().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : "";
        quem.append(compor("strong", "", pessoa(uid, nome)), criar("p", "", `${email}${quando}`));
        const acoesPedido = criar("div", "acoes-pedido");
        acoesPedido.append(...botoes.map((b) => botaoAcesso(uid, ...b)));
        li.append(avatar({ nome, foto: estado.perfis[uid]?.foto ?? "" }), quem, acoesPedido);
        return li;
      }));
      secao.append(ul);
    } else {
      secao.append(criar("p", "nenhum", nenhum));
    }
    tela.append(secao);
  }
}

const nomeDe = (uid) => estado.perfis[uid]?.nome ?? "Amigo";

function meuPerfil() {
  const { usuario, perfis } = estado;
  return perfis[usuario.uid] ??
    { nome: usuario.displayName || usuario.email || "Perfil", email: usuario.email || "", foto: "" };
}

function mostrarPerfil() {
  const tela = $("#perfil");
  tela.replaceChildren(...faixaDe(meuPerfil()), cartaoPerfil(estado.usuario.uid, meuPerfil(), true));
  const listas = listasDe(estado);
  tela.append(secaoAvaliacoes(estado.usuario.uid));
  const links = criar("p", "links");
  links.append(elo("trailer", `Ver todas as listas (${listas.length})`, "#listas"), elo("trailer", "Criar lista", "#nova"));
  tela.append(secaoListas("Listas favoritas", listas.filter((l) => l.favorita),
    "Abra uma lista e toque em Favoritar para ela aparecer aqui."),
  secaoListas("Listas mais recentes", listas.slice(0, 3), "Nenhuma lista no seu perfil."), links);
  if (!estado.admin) return;
  tela.append(campoChave("tmdb", "TMDB", "Busca de filmes", "✓ A busca está ativa.",
    "Cole aqui a chave do TMDB para ativar a busca de filmes nas listas.", acoes.salvarTmdb),
  campoChave("watchmode", "Watchmode", "Links dos streamings", "✓ Os links diretos estão ativos.",
    "Cole aqui a chave do Watchmode para abrir os filmes direto em cada streaming.", acoes.salvarWatchmode));
  const outros = Object.entries(estado.perfis).filter(([uid]) => uid !== estado.usuario.uid);
  tela.append(criar("h2", "", "Outros perfis"));
  if (outros.length) tela.append(...outros.map(([uid, p]) => cartaoPerfil(uid, p, false)));
  else tela.append(criar("p", "nenhum", "Quem entrar no site pela primeira vez aparece aqui."));
}

/* ---------- Jogos ---------- */

// O dia do jogo vira à meia-noite de Brasília, igual para todos. As regras do Firebase fazem a mesma conta.
const FUSO = 3 * 3600e3;
const diaDoJogo = () => Math.floor((Date.now() - FUSO) / 86400e3);
const TENTATIVAS = 10;
const BORRAO = [13, 10.5, 8.5, 7, 5.5, 4.25, 3.25, 2.4, 1.6, 1]; // em % da largura do pôster, a cada tentativa

const filmeDoJogo = (j, dia = j.dia) => j.filmes[(dia - j.inicio) % j.filmes.length];

// Os filmes mais votados do TMDB, embaralhados. O administrador cria a lista uma vez, ao abrir a aba.
async function sortearFilmes() {
  const achados = new Map();
  for (let n = 1; n <= 30 && achados.size < 500; n += 5) {
    const paginas = await Promise.all([0, 1, 2, 3, 4].map((i) =>
      tmdb("discover/movie", { sort_by: "vote_count.desc", include_adult: "false", page: String(n + i) })));
    for (const f of paginas.flatMap((p) => p.results)) {
      const { nome, ano, poster } = limparItem({ ...doTmdb(f), id: "" });
      if (!nome || !ano || !poster || achados.size >= 500) continue;
      const original = String(f.original_title ?? "").slice(0, 120);
      achados.set(f.id, { tmdb: f.id, nome, ano, ...(original && original !== nome && { original }) });
    }
  }
  const lista = [...achados.values()];
  for (let i = lista.length - 1; i > 0; i -= 1) {
    const k = Math.floor(Math.random() * (i + 1));
    [lista[i], lista[k]] = [lista[k], lista[i]];
  }
  return lista;
}

const poucas = (lista, n) => lista.slice(0, n);
const semPapelExtra = (papel) => String(papel ?? "").replace(/\s*\(.*?\)/g, "").split(" / ")[0].trim();

// O que o jogo compara. undefined enquanto carrega, null se a busca falhou.
function carregarFicha(chave, buscar) {
  const meu = estado;
  const { fichas } = meu.jogo;
  if (!(chave in fichas)) {
    fichas[chave] = undefined;
    buscar().then((f) => { fichas[chave] = f; }).catch(() => { fichas[chave] = null; })
      .then(() => { if (estado === meu && telaAtual() === "jogos") atualizar(); });
  }
  return fichas[chave];
}
function montarFicha(d) {
  const paises = new Intl.DisplayNames("pt-BR", { type: "region" });
  const { nome, ano, poster, sinopse } = limparItem({ ...doTmdb(d), id: "" });
  return {
    id: d.id, nome, ano, poster, sinopse,
    generos: (d.genres ?? []).map((g) => String(g.name)),
    paises: (d.production_countries ?? []).map((p) => { try { return paises.of(p.iso_3166_1); } catch { return String(p.name); } }),
    minutos: d.runtime || 0,
    direcao: (d.credits?.crew ?? []).filter((p) => p.job === "Director").map((p) => String(p.name)),
    elenco: poucas(d.credits?.cast ?? [], 12).map((p) => ({ nome: String(p.name), papel: semPapelExtra(p.character), foto: limparItem({ poster: p.profile_path }).poster })),
  };
}
const fichaDoJogo = (id) => carregarFicha(id, async () => montarFicha(await tmdb(`movie/${id}`, { append_to_response: "credits" })));

const COMUNS = new Set(["para", "pelo", "pela", "pelos", "pelas", "como", "mais", "este", "esta", "esse", "essa", "quando", "onde", "muito", "entre", "sobre", "depois", "antes", "contra", "todos", "todas", "seus", "suas", "filme"]);
const palavrasDe = (nome) => nome.split(/[^\p{L}\p{N}]+/u).filter((p) => p.length > 3 && !COMUNS.has(p.toLowerCase()));
// Nenhuma pista pode entregar o título: as palavras dele viram pontos.
function semTitulo(texto, nome) {
  const palavras = palavrasDe(nome);
  if (!palavras.length) return texto;
  return texto.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${palavras.join("|")})(?![\\p{L}\\p{N}])`, "giu"), "•••");
}
const encurtar = (texto, max) => (texto.length <= max ? texto : `${texto.slice(0, max).replace(/\s+\S*$/, "")}…`);

// O filme secreto precisa de mais: cenas, filmes parecidos e outros filmes de quem dirigiu e de quem estrela.
const fichaSecreta = (id) => carregarFicha(`secreto-${id}`, async () => {
  const d = await tmdb(`movie/${id}`, { append_to_response: "credits,images,recommendations", include_image_language: "null" });
  const f = montarFicha(d);
  // Filme com palavra igual no nome, como uma continuação, entregaria a resposta.
  const outros = (lista) => {
    const nomes = lista.filter((o) => o.id !== id && o.title && semTitulo(o.title, f.nome) === o.title && semTitulo(f.nome, o.title) === f.nome)
      .sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0)).map((o) => String(o.title));
    return poucas([...new Set(nomes)], 3);
  };
  const filmesDaPessoa = async (pessoaId, parte, serve) => {
    if (!pessoaId) return [];
    try { return outros(((await tmdb(`person/${Number(pessoaId)}/movie_credits`))[parte] ?? []).filter(serve)); } catch { return []; }
  };
  const [doDiretor, doAstro] = await Promise.all([
    filmesDaPessoa((d.credits?.crew ?? []).find((p) => p.job === "Director")?.id, "crew", (o) => o.job === "Director"),
    filmesDaPessoa(d.credits?.cast?.[0]?.id, "cast", () => true),
  ]);
  const cenas = [...(d.images?.backdrops ?? [])].sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0))
    .map((i) => limparItem({ poster: i.file_path }).poster).filter(Boolean);
  if (!cenas.length && d.backdrop_path) cenas.push(limparItem({ poster: d.backdrop_path }).poster);
  // A cena mais votada costuma ser a mais famosa: ela fica para o fim.
  return { ...f, doDiretor, doAstro, frase: String(d.tagline ?? "").trim(), parecidos: outros(d.recommendations?.results ?? []),
    cena: cenas[Math.min(2, cenas.length - 1)], cenaFamosa: cenas.length > 1 ? cenas[0] : null };
});

const forte = (texto) => texto && criar("strong", "", texto);
const linhaPista = (rotulo, texto) => texto && compor("p", "", criar("small", "", rotulo), texto);
function fotoPista(caminho, classe, tamanho, descricao = "") {
  if (!caminho) return null;
  const img = criar("img", classe);
  img.src = capaTmdb(caminho, tamanho);
  img.alt = descricao;
  img.draggable = false;
  return img;
}
const pessoaPista = (p) => p && compor("div", "gente", fotoPista(p.foto, "", "w185") ?? criar("span", "sem-foto", p.nome[0]), criar("span", "", p.nome));
// Primeira letra e vogais de cada palavra. O resto vira traço.
function tituloQuaseCompleto(nome) {
  const el = criar("p", "forca");
  el.append(...nome.split(/\s+/).flatMap((palavra) => {
    let primeira = true;
    const letras = [...palavra].map((l) => {
      if (!/[\p{L}\p{N}]/u.test(l)) return l;
      const mostra = primeira || /[aeiou]/i.test(semAcento(l));
      primeira = false;
      return mostra ? l : "_";
    }).join("\u2009");
    return [criar("span", "", letras), " "];
  }));
  return el;
}

// Uma pista por tentativa, da mais vaga à mais reveladora. A primeira é só o ano.
const PISTAS = [
  ["Ano de lançamento", (f) => [forte(f.ano)]],
  ["Gênero, país e duração", (f) => [forte(poucas(f.generos, 3).join(", ")), linhaPista("", [f.paises.slice(0, 2).join(", "), duracao(f.minutos)].filter(Boolean).join(" · "))]],
  ["Sinopse", (f) => [f.sinopse && criar("p", "sinopse-pista", encurtar(semTitulo(f.sinopse, f.nome), 260))]],
  ["Direção", (f) => [forte(poucas(f.direcao, 2).join(" e ")), linhaPista("Também dirigiu", f.doDiretor.join(", "))]],
  ["Elenco de apoio", (f) => [f.elenco.length > 2 && compor("div", "elenco-pista", ...f.elenco.slice(2, 5).map(pessoaPista))]],
  ["Uma cena do filme", (f) => [fotoPista(f.cena, "cena", "w780", "Cena do filme secreto")]],
  ["Protagonista", (f) => [f.elenco[0] && compor("div", "elenco-pista", pessoaPista(f.elenco[0]), linhaPista("Também atuou em", f.doAstro.join(", ")) || "")]],
  ["Personagem e filmes parecidos", (f) => [linhaPista(`${f.elenco[0]?.nome ?? "Protagonista"} interpreta`, f.elenco[0]?.papel && semTitulo(f.elenco[0].papel, f.nome)), linhaPista("Quem gosta deste também vê", f.parecidos.join(", "))]],
  ["Cena famosa e frase do cartaz", (f) => [fotoPista(f.cenaFamosa, "cena", "w780", "Outra cena do filme secreto"), f.frase && criar("p", "frase", `“${encurtar(semTitulo(f.frase, f.nome), 110)}”`)]],
  ["Título quase completo", (f) => [tituloQuaseCompleto(f.nome)]],
];

// Um cartão por tentativa. A altura é fixa, então abrir uma pista não empurra a página.
function carrosselPistas(alvo, total, chave) {
  const j = estado.jogo;
  // Pista nova: o carrossel começa na anterior e desliza até ela.
  if (j.vista?.chave !== chave || j.vista.total !== total) {
    j.vista = { chave, total, atual: total - 1, desliza: j.vista?.chave === chave && j.vista.total === total - 1 };
  }
  const { vista } = j;
  const trilho = criar("ol", "pistas");
  trilho.tabIndex = 0;
  trilho.setAttribute("aria-label", "Pistas abertas");
  trilho.append(...PISTAS.slice(0, total).map(([titulo, montar], i) => {
    const partes = montar(alvo).filter(Boolean);
    return compor("li", "", compor("h3", "", criar("small", "", `Pista ${i + 1}`), titulo),
      compor("div", "corpo-pista", ...(partes.length ? partes : [criar("p", "nenhum", "O TMDB não tem esta informação.")])));
  }));
  const conta = criar("span", "conta-pistas");
  const ir = (i, suave = true) => {
    vista.atual = Math.max(0, Math.min(total - 1, i));
    trilho.scrollTo({ left: vista.atual * trilho.clientWidth, behavior: suave && !semMovimento() ? "smooth" : "instant" });
    conferir();
  };
  const voltar = acionar("seta", "‹", () => ir(vista.atual - 1));
  const avancar = acionar("seta", "›", () => ir(vista.atual + 1));
  voltar.setAttribute("aria-label", "Pista anterior");
  avancar.setAttribute("aria-label", "Próxima pista");
  function conferir() {
    conta.textContent = `${vista.atual + 1} de ${total}`;
    voltar.disabled = vista.atual === 0;
    avancar.disabled = vista.atual === total - 1;
  }
  let espera;
  trilho.onscroll = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!trilho.isConnected || !trilho.clientWidth) return;
      vista.atual = Math.round(trilho.scrollLeft / trilho.clientWidth);
      conferir();
    }, 120);
  };
  conferir();
  j.posicionar = () => {
    if (vista.desliza) {
      vista.desliza = false;
      trilho.scrollTo({ left: (total - 2) * trilho.clientWidth, behavior: "instant" });
      ir(total - 1);
    } else ir(vista.atual, false);
  };
  // Girar o celular muda a largura do cartão.
  let largura = 0;
  new ResizeObserver(() => { if (largura && largura !== trilho.clientWidth) ir(vista.atual, false); largura = trilho.clientWidth; }).observe(trilho);
  return compor("section", "carrossel-pistas", compor("div", "topo-pistas", criar("h2", "", "Pistas"), compor("div", "setas", conta, voltar, avancar)), trilho);
}

const SINAIS = { certo: ["✓", "🟩", "igual"], perto: ["≈", "🟨", "perto"], errado: ["✕", "⬛", "diferente"] };
function comparar(f, alvo) {
  const nomes = (lista) => lista.map((p) => p.nome);
  const listas = (a, b) => {
    const comuns = a.filter((x) => b.includes(x)).length;
    return !comuns ? "errado" : comuns === a.length && comuns === b.length ? "certo" : "perto";
  };
  const numeros = (a, b, perto) => (a === b ? "certo" : Math.abs(a - b) <= perto ? "perto" : "errado");
  const seta = (a, b) => (a === b ? "" : a < b ? " ⬆" : " ⬇");
  const comuns = nomes(f.elenco).filter((n) => nomes(alvo.elenco).includes(n));
  const mesmoAstro = f.elenco[0] && f.elenco[0].nome === alvo.elenco[0]?.nome;
  const [ano, anoAlvo] = [Number(f.ano), Number(alvo.ano)];
  return [
    ["Ano", f.ano + seta(ano, anoAlvo), numeros(ano, anoAlvo, 3)],
    ["Gênero", f.generos.slice(0, 3).join(", "), listas(f.generos, alvo.generos)],
    ["Direção", f.direcao.slice(0, 2).join(", "), listas(f.direcao, alvo.direcao)],
    ["Elenco", (comuns.length ? comuns : nomes(f.elenco)).slice(0, 2).join(", "), f.id === alvo.id || mesmoAstro ? "certo" : comuns.length ? "perto" : "errado"],
    ["País", f.paises.slice(0, 2).join(", "), listas(f.paises, alvo.paises)],
    ["Duração", (duracao(f.minutos) || "Sem dado") + seta(f.minutos, alvo.minutos), numeros(f.minutos, alvo.minutos, 15)],
  ];
}

const partidaNova = () => ({ chutes: [], fim: false, acertou: false });
const depoisDoChute = (p, id, resposta) => {
  const chutes = [...p.chutes, id];
  const acertou = id === resposta;
  return { chutes, acertou, fim: acertou || chutes.length === TENTATIVAS };
};
const pontosDe = (p) => (p.acertou ? TENTATIVAS + 1 - p.chutes.length : 0);
const nomeNoJogo = (id) => estado.jogo.filmes.find((f) => f.tmdb === id)?.nome ?? "Filme";

function novoTreino() {
  const j = estado.jogo;
  const antes = j.treino?.resposta;
  let resposta;
  // O filme de hoje fica de fora, para o treino não entregar a resposta.
  do { resposta = j.filmes[Math.floor(Math.random() * j.filmes.length)].tmdb; } while (resposta === filmeDoJogo(j).tmdb || resposta === antes);
  j.treino = { ...partidaNova(), resposta };
  delete estado.caixas.treino;
}

async function chutar(id, treino) {
  const j = estado.jogo;
  const antes = treino ? j.treino : j.partida;
  if (j.salvando || antes.fim) return;
  if (id && antes.chutes.includes(id)) { avisar(`Você já tentou ${nomeNoJogo(id)}.`, true); return; }
  const resposta = treino ? antes.resposta : filmeDoJogo(j).tmdb;
  const depois = depoisDoChute(antes, id, resposta);
  const texto = depois.fim ? "" : `${id ? `Não é ${nomeNoJogo(id)}. ` : ""}Nova pista: ${PISTAS[depois.chutes.length][0]}`;
  momentos.chute = Date.now();
  if (treino) {
    j.treino = { ...depois, resposta };
    avisar(texto, true);
  } else if (!await acoes.salvarPartida(depois, texto)) return;
  if (estado.jogo !== j) return;
  delete estado.caixas[treino ? "treino" : "jogo"];
  atualizar();
  if (depois.acertou) festejar(nomeNoJogo(resposta), "Acertou!");
  // No celular, focar o campo abriria o teclado por cima da pista nova.
  else if (!depois.fim && matchMedia("(pointer: fine)").matches) $("#jogos input[type=search]")?.focus({ preventScroll: true });
}

function campoDeChute(treino, partida) {
  const simples = (t) => semAcento(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const caixa = pesquisa(treino ? "treino" : "jogo", "Qual é o filme?", "Digite o nome do filme", (texto, aviso, achados) => {
    const busca = simples(texto);
    const { chutes } = treino ? estado.jogo.treino : estado.jogo.partida;
    const comeca = (f) => simples(f.nome).startsWith(busca);
    const lista = busca.length < 2 ? [] : estado.jogo.filmes
      .filter((f) => [f.nome, f.original ?? ""].some((n) => simples(n).includes(busca)) && !chutes.includes(f.tmdb))
      .sort((a, b) => comeca(b) - comeca(a) || a.nome.localeCompare(b.nome, "pt-BR")).slice(0, 6);
    aviso.textContent = busca.length >= 2 && !lista.length ? `“${texto}” não está entre os filmes do jogo ou já foi tentado.` : "";
    achados.replaceChildren(...lista.map((f) => {
      const botao = acionar("opcao-jogo", undefined, () => chutar(f.tmdb, treino));
      botao.append(criar("strong", "", f.nome), criar("small", "", f.ano));
      return compor("li", "", botao);
    }));
  });
  // Enter leva à primeira opção; outro Enter confirma. Assim ninguém gasta uma tentativa sem querer.
  caixa.onkeydown = (e) => {
    if (e.key !== "Enter" || !e.target.matches("input")) return;
    e.preventDefault();
    caixa.querySelector(".opcao-jogo")?.focus();
  };
  const pular = acionar("botao secundario", partida.chutes.length === TENTATIVAS - 1 ? "Desistir e ver a resposta" : "Pular e ver outra pista", () => chutar(0, treino));
  return compor("div", "chute", caixa, pular);
}

function textoResultado(partida, alvo) {
  const linhas = partida.chutes.map((id) => {
    const f = id && fichaDoJogo(id);
    return f ? comparar(f, alvo).map(([, , grau]) => SINAIS[grau][1]).join("") : "⬜".repeat(6);
  });
  const j = estado.jogo;
  return `Meia Estrela · Filme secreto nº ${j.dia - j.inicio + 1}\n${partida.acertou ? partida.chutes.length : "X"}/${TENTATIVAS} · ${pontosDe(partida)} ${pontosDe(partida) === 1 ? "ponto" : "pontos"}\n\n${linhas.join("\n")}\n\nhttps://neto10dev.github.io/#jogos`;
}
async function compartilhar(texto) {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ text: texto }); return; } catch (erro) { if (erro.name === "AbortError") return; }
  }
  if (!await copiarTexto(texto, "Resultado copiado. É só colar na conversa.")) avisar("Não foi possível copiar o resultado.", true);
}

const faltaParaAmanha = () => {
  const s = Math.max(0, Math.ceil(((diaDoJogo() + 1) * 86400e3 + FUSO - Date.now()) / 1000));
  return [s / 3600, (s / 60) % 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":");
};
setInterval(() => {
  const relogioJogo = $("#contagem");
  if (!relogioJogo) return;
  const aberto = rota().id === "cruzada" ? estado.cruzada : estado.jogo;
  if (aberto && aberto.dia !== diaDoJogo()) atualizar();
  else relogioJogo.textContent = faltaParaAmanha();
}, 1000);

function fimDeJogo(partida, alvo, treino) {
  const n = partida.chutes.length;
  const botoes = compor("div", "acoes-foto", elo("botao", "Ver e avaliar o filme", `#filme/${alvo.id}`));
  if (treino) botoes.append(acionar("botao secundario", "Treinar com outro filme", () => { novoTreino(); atualizar(); scrollTo(0, 0); }));
  else botoes.append(acionar("botao secundario", "Compartilhar resultado", () => compartilhar(textoResultado(partida, alvo))), elo("trailer", "Jogar um treino", "#jogos/treino"));
  const pontos = pontosDe(partida);
  const fim = compor("div", "fim-jogo quem",
    criar("p", "papel", partida.acertou ? `Você acertou ${n === 1 ? "de primeira" : `em ${n} tentativas`}` : "Não foi dessa vez. O filme era"),
    criar("h2", "", alvo.nome), criar("p", "", treino ? "Treino não vale pontos." : `${pontos} ${pontos === 1 ? "ponto" : "pontos"} hoje`));
  if (!treino) {
    const relogioJogo = criar("strong", "", faltaParaAmanha());
    relogioJogo.id = "contagem";
    fim.append(compor("p", "", "Próximo filme em ", relogioJogo));
  }
  fim.append(botoes);
  return fim;
}

function quadroDoJogo(partida, idAlvo, treino) {
  const alvo = fichaSecreta(idAlvo);
  if (alvo === undefined) return [criar("p", "nenhum", "Preparando o filme…")];
  if (alvo === null) {
    return [criar("p", "nenhum", "Não foi possível carregar o filme agora."),
      acionar("botao", "Tentar de novo", () => { delete estado.jogo.fichas[`secreto-${idAlvo}`]; atualizar(); })];
  }
  const n = partida.chutes.length;
  const poster = criar("div", "poster poster-secreto");
  if (alvo.poster) {
    const img = criar("img");
    img.src = capaTmdb(alvo.poster, "w500");
    img.alt = partida.fim ? `Pôster de ${alvo.nome}` : "Pôster borrado do filme secreto";
    img.draggable = false;
    const nivel = (i) => ({ filter: `blur(${BORRAO[i]}cqw)`, scale: "1.15" });
    const agora = partida.fim ? { filter: "blur(0)", scale: "1" } : nivel(n);
    Object.assign(img.style, agora);
    if (n) animar(img, "chute", 1200, [nivel(n - 1), agora], { easing: "ease-out" });
    poster.append(img);
  }
  const bolinhas = criar("div", "bolinhas");
  bolinhas.setAttribute("aria-hidden", "true");
  bolinhas.append(...Array.from({ length: TENTATIVAS }, (_, i) =>
    criar("i", i >= n ? (i === n && !partida.fim ? "atual" : "") : partida.acertou && i === n - 1 ? "certo" : "errado")));
  const placar = compor("div", "andamento", criar("h2", "", partida.fim ? "Fim de jogo" : `Tentativa ${n + 1} de ${TENTATIVAS}`), bolinhas,
    ...(n ? [criar("p", "", `Lançado em ${alvo.ano}`)] : []));

  const pistas = carrosselPistas(alvo, partida.fim ? n : n + 1, `${treino ? "treino" : "dia"}-${idAlvo}`);
  const quadro = compor("div", "quadro-jogo", poster, placar,
    ...(partida.fim ? [fimDeJogo(partida, alvo, treino), pistas] : [pistas, campoDeChute(treino, partida)]));
  if (!n) return [quadro];

  const ol = criar("ol", "tentativas");
  ol.append(...partida.chutes.map((id, i) => {
    const li = criar("li");
    const titulo = compor("p", "", criar("span", "ordem", `${i + 1}.`), criar("strong", "", id ? nomeNoJogo(id) : "Pulou"));
    li.append(titulo);
    if (!id) return li;
    const f = fichaDoJogo(id);
    if (!f) { li.append(criar("p", "nenhum", f === null ? "Não foi possível comparar este filme." : "Comparando…")); return li; }
    const pecas = criar("div", "pecas");
    pecas.append(...comparar(f, alvo).map(([rotulo, valor, grau], k) => {
      const [sinal, , leitura] = SINAIS[grau];
      const marca = criar("i", "", sinal);
      marca.setAttribute("role", "img");
      marca.setAttribute("aria-label", leitura);
      const peca = compor("div", `peca ${grau}`, compor("small", "", rotulo, marca), criar("span", "", valor || "Sem dado"));
      if (i === n - 1) {
        const inicio = 0.1 * k;
        const virada = { rotate: "x 90deg", opacity: 0 };
        animar(peca, "chute", 1300, [virada, { ...virada, offset: inicio + 0.01 }, { rotate: "x 0deg", opacity: 1, offset: inicio + 0.35 }, { rotate: "x 0deg", opacity: 1 }]);
      }
      return peca;
    }));
    li.append(pecas);
    return li;
  }).reverse());
  const legenda = criar("p", "legenda-jogo");
  legenda.append(...[["certo", "igual"], ["perto", "parecido"], ["errado", "diferente"]].map(([grau, texto]) =>
    compor("span", "", criar("i", `peca ${grau}`, SINAIS[grau][0]), texto)), criar("span", "", "⬆ ⬇ o filme secreto tem mais ou menos"));
  return [quadro, compor("section", "amigos", criar("h2", "", "Suas tentativas"), legenda, ol)];
}

// A sequência só vale se a última partida foi hoje ou ontem.
const sequenciaDe = (r, hoje) => (r && r.dia >= hoje - 1 ? r.sequencia : 0);

function estatisticasDoJogo() {
  const { resumo: r, dia } = estado.jogo;
  const secao = compor("section", "amigos", criar("h2", "", "Suas estatísticas"));
  if (!r) { secao.append(criar("p", "nenhum", "Termine a partida de hoje para começar a sua sequência.")); return secao; }
  const numeros = criar("p", "numeros");
  const media = r.vitorias ? TENTATIVAS + 1 - r.pontos / r.vitorias : null;
  numeros.append(...[
    contar(r.pontos, "ponto", "pontos"), contar(r.jogos, "partida", "partidas"),
    [criar("strong", "", `${Math.round((r.vitorias / r.jogos) * 100)}%`), " de acerto"],
    contar(sequenciaDe(r, dia), "acerto seguido", "acertos seguidos"), [criar("strong", "", String(r.melhor)), " na melhor sequência"],
    ...(media ? [[criar("strong", "", media.toLocaleString("pt-BR", { maximumFractionDigits: 1 })), " tentativas em média"]] : []),
  ].map((partes) => compor("span", "", ...partes)));
  secao.append(numeros);
  return secao;
}

// Serve aos dois jogos. `hoje` descreve o resultado do dia de uma pessoa.
function tabelaRanking(colecao, j, terminei, hoje, seguidos) {
  const eu = estado.usuario.uid;
  for (const uid of estado.recebi) acoes.acompanharPontos(colecao, uid);
  const gente = [eu, ...estado.recebi].map((uid) => ({ uid, r: uid === eu ? j.resumo : estado.pontos[`${colecao}/${uid}`] }))
    .sort((a, b) => (b.r?.pontos ?? 0) - (a.r?.pontos ?? 0) || (b.r?.vitorias ?? 0) - (a.r?.vitorias ?? 0) || nomeDe(a.uid).localeCompare(nomeDe(b.uid)));
  const ol = criar("ol", "ranking");
  ol.append(...gente.map(({ uid, r }) => {
    const pontos = r?.pontos ?? 0;
    const posicao = 1 + gente.filter((g) => (g.r?.pontos ?? 0) > pontos).length;
    const sequencia = sequenciaDe(r, j.dia);
    // O resultado de hoje dos outros só aparece depois da minha partida.
    const doDia = r?.dia !== j.dia ? "ainda não terminou hoje" : !terminei ? "já jogou hoje" : hoje(r);
    return compor("li", uid === eu ? "amigo eu" : "amigo", criar("span", "posicao", String(posicao)), avatar(estado.perfis[uid] ?? meuPerfil()),
      compor("div", "quem", compor("strong", "", pessoa(uid, uid === eu ? "Você" : undefined)),
        criar("small", "", [doDia, sequencia > 1 && `${sequencia} ${seguidos}`].filter(Boolean).join(" · "))),
      compor("span", "pontos", criar("strong", "", String(pontos)), pontos === 1 ? " ponto" : " pontos"));
  }));
  const secao = compor("section", "amigos", criar("h2", "", "Ranking dos amigos"), ol);
  const fora = estado.dei.filter((uid) => !estado.recebi.includes(uid)).length;
  if (fora) secao.append(criar("p", "nenhum", `${fora === 1 ? "1 amigo ainda não adicionou" : `${fora} amigos ainda não adicionaram`} você. Os pontos aparecem quando a pessoa também adicionar.`));
  if (!estado.recebi.length) secao.append(elo("trailer", "Adicionar amigos", "#adicionar"));
  return secao;
}
const rankingDoJogo = () => tabelaRanking("jogos", estado.jogo, estado.jogo.partida?.fim,
  (r) => (r.tentativas ? `acertou hoje em ${r.tentativas}` : "não acertou hoje"), "acertos seguidos");

function escolhaDeJogo(ativo) {
  const nav = criar("nav", "escolha-jogo");
  nav.setAttribute("aria-label", "Jogos");
  nav.append(...[["secreto", "Filme secreto", "#jogos"], ["cruzada", "Cruzada Meia Estrela", "#jogos/cruzada"]].map(([id, nome, href]) => {
    const a = elo("", nome, href);
    if (id === ativo) a.setAttribute("aria-current", "page");
    return a;
  }));
  return nav;
}

/* ---------- Cruzada Meia Estrela ---------- */

const PONTOS_CRUZADA = 10;
const CUSTO_PALAVRA = 3;
const pontosDaCruzada = (c) => Math.max(0, PONTOS_CRUZADA - c.reveladas - CUSTO_PALAVRA * c.palavrasReveladas);
const tempoDe = (s) => (s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}min${String(s % 60).padStart(2, "0")}`
  : `${Math.floor(s / 3600)}h${String(Math.floor(s / 60) % 60).padStart(2, "0")}`);

// As grades são montadas e conferidas antes de publicar. O arquivo vem embaralhado para não entregar as respostas a quem o abrir.
async function buscarCruzada(dia) {
  const resposta = await fetch("cruzadas.json", { cache: "no-cache" });
  if (!resposta.ok) throw new Error(`cruzadas ${resposta.status}`);
  const texto = atob([...(await resposta.json()).dados].reverse().join(""));
  const { inicio, pistas, grades } = JSON.parse(new TextDecoder().decode(Uint8Array.from(texto, (l) => l.charCodeAt(0))));
  const passou = Math.max(0, dia - inicio);
  const mapa = new Map();
  const palavras = grades[passou % grades.length].map(([n, x, y, dir]) => {
    const [certa, pista] = pistas[n];
    const casas = [...certa].map((letra, i) => {
      const [cx, cy] = dir === "h" ? [x + i, y] : [x, y + i];
      const chave = `${cx},${cy}`;
      if (!mapa.has(chave)) mapa.set(chave, { x: cx, y: cy, letra });
      return mapa.get(chave);
    });
    return { dir, certa, pista, casas };
  });
  const casas = [...mapa.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  casas.forEach((casa, i) => { casa.i = i; });
  let numero = 0;
  for (const casa of casas) {
    const comecam = palavras.filter((p) => p.casas[0] === casa);
    if (!comecam.length) continue;
    numero += 1;
    casa.numero = numero;
    for (const p of comecam) p.numero = numero;
  }
  palavras.sort((a, b) => a.dir.localeCompare(b.dir) || a.numero - b.numero);
  return { numero: passou + 1, palavras, casas };
}

const palavraCerta = (c, p) => p.casas.every((k) => c.letras[k.i].toUpperCase() === k.letra);
const palavraCheia = (c, p) => p.casas.every((k) => c.letras[k.i]);
// Não muda mais: casa revelada (minúscula) ou de palavra já certa.
const travada = (c, i) => /[a-z]/.test(c.letras[i]) || c.palavras.some((p) => p.casas.some((k) => k.i === i) && palavraCerta(c, p));
const codigoDaCruzada = (c) => c.letras.map((l) => l || ".").join("");
function guardarCruzada(c) {
  guardarPreferencia(`cruzada-${estado.usuario.uid}`, JSON.stringify({ dia: c.dia, casas: codigoDaCruzada(c), letras: c.reveladas, palavras: c.palavrasReveladas, segundos: c.segundos }));
}

function escolherCasa(c, i, dir) {
  const daqui = c.palavras.filter((p) => p.casas.some((k) => k.i === i));
  if (!daqui.length) return;
  c.casa = i;
  c.palavra = daqui.find((p) => p.dir === (dir ?? c.palavra.dir)) ?? daqui[0];
}
function escolherPalavra(c, p) {
  c.palavra = p;
  c.casa = (p.casas.find((k) => !c.letras[k.i]) ?? p.casas.find((k) => !travada(c, k.i)) ?? p.casas[0]).i;
}
function andarPalavra(c, lado, soAbertas = false) {
  const n = c.palavras.length;
  const de = c.palavras.indexOf(c.palavra);
  for (let k = 1; k <= n; k += 1) {
    const p = c.palavras[(de + lado * k + n * k) % n];
    if (!soAbertas || !palavraCerta(c, p)) { escolherPalavra(c, p); return; }
  }
}

// Depois de qualquer letra nova: anima o que ficou certo, salva e termina se for a última.
async function conferirCruzada(c, antes) {
  const novas = c.palavras.filter((p) => palavraCerta(c, p) && !antes.has(p));
  for (const p of novas) momentos[`cruzada-${c.palavras.indexOf(p)}`] = Date.now();
  guardarCruzada(c);
  const acabou = c.palavras.every((p) => palavraCerta(c, p));
  if (novas.length && !acabou && palavraCerta(c, c.palavra)) andarPalavra(c, 1, true);
  c.pintar();
  if (acabou) await terminarCruzada(c);
  else if (novas.length || c.ajudou) { c.ajudou = false; acoes.salvarCruzada(c); }
}
async function terminarCruzada(c) {
  if (c.salvando || c.fim) return;
  c.salvando = true;
  const foi = await acoes.salvarCruzada(c, true);
  c.salvando = false;
  if (estado.cruzada !== c) return;
  c.naoSalvou = !foi;
  c.tela = null;
  atualizar();
  if (foi) { scrollTo({ top: 0 }); festejar(`${pontosDaCruzada(c)} ${pontosDaCruzada(c) === 1 ? "ponto" : "pontos"} em ${tempoDe(c.segundos)}`, "Cruzada completa!"); }
}
const certasDe = (c) => new Set(c.palavras.filter((p) => palavraCerta(c, p)));

function digitarNaCruzada(c, letra) {
  if (c.fim || c.salvando) return;
  const antes = certasDe(c);
  if (!travada(c, c.casa)) c.letras[c.casa] = letra;
  const { casas } = c.palavra;
  const resto = casas.slice(casas.findIndex((k) => k.i === c.casa) + 1);
  c.casa = (resto.find((k) => !travada(c, k.i)) ?? casas.find((k) => k.i === c.casa)).i;
  conferirCruzada(c, antes);
}
function apagarNaCruzada(c) {
  if (c.fim || c.salvando) return;
  const { casas } = c.palavra;
  if (!c.letras[c.casa] || travada(c, c.casa)) {
    const antes = casas.slice(0, casas.findIndex((k) => k.i === c.casa)).reverse().find((k) => !travada(c, k.i));
    if (antes) c.casa = antes.i;
  }
  if (!travada(c, c.casa)) c.letras[c.casa] = "";
  guardarCruzada(c);
  c.pintar();
}
function ajudarNaCruzada(c, inteira) {
  if (c.fim || c.salvando) return;
  const antes = certasDe(c);
  const abertas = inteira ? c.palavra.casas.filter((k) => c.letras[k.i].toUpperCase() !== k.letra)
    : c.casas.filter((k) => k.i === c.casa && c.letras[k.i].toUpperCase() !== k.letra);
  if (!abertas.length) { avisar(inteira ? "Esta palavra já está certa." : "Esta letra já está certa.", true); return; }
  for (const k of abertas) c.letras[k.i] = k.letra.toLowerCase();
  if (inteira) c.palavrasReveladas += 1; else c.reveladas += 1;
  c.ajudou = true;
  conferirCruzada(c, antes);
}

document.addEventListener("keydown", (e) => {
  const c = estado.cruzada;
  if (!c?.tela?.isConnected || c.fim || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select")) return;
  const letra = e.key.length === 1 ? semAcento(e.key).toUpperCase() : "";
  const passo = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (/^[A-Z]$/.test(letra)) digitarNaCruzada(c, letra);
  else if (e.key === "Backspace") apagarNaCruzada(c);
  else if (passo) {
    const aqui = c.casas[c.casa];
    const la = c.casas.find((k) => k.x === aqui.x + passo[0] && k.y === aqui.y + passo[1]);
    if (la) escolherCasa(c, la.i, passo[0] ? "h" : "v");
    c.pintar();
  } else return;
  e.preventDefault();
});
setInterval(() => {
  const c = estado.cruzada;
  if (!c?.tela?.isConnected || c.fim || c.salvando || document.hidden) return;
  if (c.dia !== diaDoJogo()) { avisar("O dia virou: esta é a cruzada nova.", true); atualizar(); return; }
  c.segundos = Math.min(86400, c.segundos + 1);
  c.marcarTempo();
  if (c.segundos % 10 === 0) guardarCruzada(c);
}, 1000);

const nomeDaDirecao = { h: "horizontal", v: "vertical" };
function telaDaCruzada(c) {
  const grade = criar("div", "grade-cruzada");
  grade.style.setProperty("--colunas", Math.max(...c.casas.map((k) => k.x)) + 1);
  const botoes = c.casas.map((k) => {
    const b = acionar("casa", undefined, () => {
      if (c.casa === k.i) escolherCasa(c, k.i, c.palavra.dir === "h" ? "v" : "h"); else escolherCasa(c, k.i);
      c.pintar();
    });
    b.style.gridColumn = k.x + 1;
    b.style.gridRow = k.y + 1;
    b.dataset.chave = `casa-${k.i}`;
    b.append(...(k.numero ? [criar("small", "", String(k.numero))] : []), criar("span"));
    grade.append(b);
    return b;
  });
  const placar = criar("p", "placar-cruzada");
  const vale = criar("strong");
  const relogioCruzada = criar("strong");
  const feitas = criar("strong");
  placar.append(compor("span", "", vale, " pontos", criar("span", "so-largo", c.fim ? " hoje" : " em jogo")), compor("span", "", relogioCruzada, criar("span", "so-largo", " de tempo")), compor("span", "", feitas, " palavras"));

  const texto = criar("p", "pista-atual");
  texto.setAttribute("aria-live", "polite");
  const mudar = (lado) => () => { andarPalavra(c, lado); c.pintar(); };
  const voltar = acionar("seta", "‹", mudar(-1));
  const avancar = acionar("seta", "›", mudar(1));
  voltar.setAttribute("aria-label", "Pista anterior");
  avancar.setAttribute("aria-label", "Próxima pista");
  const teclado = criar("div", "teclado");
  for (const linha of ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM⌫"]) {
    teclado.append(compor("div", "", ...[...linha].map((l) => {
      const tecla = acionar(l === "⌫" ? "tecla larga" : "tecla", l, () => (l === "⌫" ? apagarNaCruzada(c) : digitarNaCruzada(c, l)));
      if (l === "⌫") tecla.setAttribute("aria-label", "Apagar letra");
      return tecla;
    })));
  }
  const painel = compor("div", "painel-cruzada", compor("div", "barra-pista", voltar, texto, avancar), teclado);
  const ajudas = compor("div", "acoes-foto", acionar("botao secundario", "Revelar letra (−1 ponto)", () => ajudarNaCruzada(c, false)),
    acionar("botao secundario", `Revelar palavra (−${CUSTO_PALAVRA} pontos)`, () => ajudarNaCruzada(c, true)));

  const itens = new Map();
  const listas = compor("div", "pistas-cruzada", ...["h", "v"].map((dir) => {
    const ul = criar("ul");
    ul.append(...c.palavras.filter((p) => p.dir === dir).map((p) => {
      const b = acionar("pista-cruzada", undefined, () => {
        escolherPalavra(c, p);
        c.pintar();
        grade.scrollIntoView({ block: "nearest", behavior: semMovimento() ? "instant" : "smooth" });
      });
      b.append(criar("strong", "", String(p.numero)), compor("span", "", p.pista, criar("small", "", c.fim ? p.certa : `${p.certa.length} letras`)));
      b.disabled = c.fim;
      itens.set(p, b);
      return compor("li", "", b);
    }));
    return compor("section", "", criar("h3", "", dir === "h" ? "Horizontais" : "Verticais"), ul);
  }));

  // Em tela baixa, a casa escolhida não pode ficar atrás do teclado nem do menu.
  let mostrada = c.casa;
  const acompanhar = () => {
    const casa = botoes[c.casa].getBoundingClientRect();
    // O cabeçalho cresce quando há avisos: mede o que está preso no topo agora.
    const teto = 8 + Math.max(0, ...[...document.elementsFromPoint(innerWidth / 2, 1)].map((el) => (getComputedStyle(el).position === "sticky" || getComputedStyle(el).position === "fixed" ? el.getBoundingClientRect().bottom : 0)));
    // Conta com o teclado já preso embaixo, mesmo que a página ainda não tenha rolado até lá.
    const estilo = getComputedStyle(painel);
    const piso = innerHeight - 8 - (estilo.position === "sticky" ? parseFloat(estilo.bottom) + painel.offsetHeight : 0);
    const mover = casa.bottom > piso ? casa.bottom - piso : casa.top < teto ? casa.top - teto : 0;
    if (mover) scrollBy({ top: mover, behavior: "instant" });
  };
  c.marcarTempo = () => { relogioCruzada.textContent = tempoDe(c.segundos); };
  c.pintar = () => {
    c.casas.forEach((k, i) => {
      const letra = c.letras[i];
      const suas = c.palavras.filter((p) => p.casas.includes(k));
      const certa = suas.some((p) => palavraCerta(c, p));
      const b = botoes[i];
      b.lastChild.textContent = letra.toUpperCase();
      b.className = ["casa", certa && "certa", !certa && letra && suas.some((p) => palavraCheia(c, p)) && "duvida", /[a-z]/.test(letra) && "revelada",
        !c.fim && c.palavra.casas.includes(k) && "na-palavra", !c.fim && c.casa === i && "atual"].filter(Boolean).join(" ");
      b.tabIndex = c.casa === i ? 0 : -1;
      b.setAttribute("aria-label", `Linha ${k.y + 1}, coluna ${k.x + 1}: ${letra ? letra.toUpperCase() : "vazia"}${certa ? ", certa" : ""}`);
      for (const p of suas) animar(b, `cruzada-${c.palavras.indexOf(p)}`, 700, [{ scale: 1 }, { scale: 1.18, offset: 0.35 }, { scale: 1 }]);
    });
    for (const [p, b] of itens) {
      b.classList.toggle("feita", palavraCerta(c, p));
      b.classList.toggle("atual", !c.fim && p === c.palavra);
    }
    const p = c.palavra;
    texto.replaceChildren(criar("small", "", `${p.numero} ${nomeDaDirecao[p.dir]} · ${p.certa.length} letras`), p.pista);
    vale.textContent = String(pontosDaCruzada(c));
    feitas.textContent = `${c.palavras.filter((q) => palavraCerta(c, q)).length} de ${c.palavras.length}`;
    c.marcarTempo();
    if (c.casa !== mostrada && grade.isConnected && !c.fim) acompanhar();
    mostrada = c.casa;
  };
  c.pintar();
  return compor("div", c.fim ? "cruzada pronta" : "cruzada", placar,
    compor("div", "mesa-cruzada", compor("div", "palco-cruzada", grade, ...(c.fim ? [] : [painel])),
      compor("div", "lado-cruzada", ...(c.fim ? [] : [ajudas]), listas)));
}

function textoDaCruzada(c) {
  const ajuda = [c.reveladas && `${c.reveladas} ${c.reveladas === 1 ? "letra revelada" : "letras reveladas"}`,
    c.palavrasReveladas && `${c.palavrasReveladas} ${c.palavrasReveladas === 1 ? "palavra revelada" : "palavras reveladas"}`].filter(Boolean).join(" e ");
  const pontos = pontosDaCruzada(c);
  return `Cruzada Meia Estrela nº ${c.numero}\n${"🟩".repeat(pontos)}${"⬛".repeat(PONTOS_CRUZADA - pontos)}\n${pontos}/${PONTOS_CRUZADA} pontos em ${tempoDe(c.segundos)}\n${ajuda ? `💡 ${ajuda}` : "⭐ Sem ajuda"}\n\nhttps://neto10dev.github.io/#jogos/cruzada`;
}

function mostrarCruzada() {
  acoes.abrirCruzada();
  const c = estado.cruzada;
  const topo = compor("div", "topo-jogo", escolhaDeJogo("cruzada"), compor("h1", "", "Cruzada Meia Estrela ", criar("small", "", "beta")),
    criar("p", "", `Uma cruzada de filmes e séries por dia, igual para todos. Vale ${PONTOS_CRUZADA} pontos. Escreva sem espaços nem acentos.`));
  const dizer = (...partes) => $("#jogos").replaceChildren(topo, ...partes);
  if (c.situacao === "carregando") { dizer(criar("p", "nenhum", "Carregando a cruzada…")); return; }
  if (c.situacao === "erro") {
    dizer(criar("p", "nenhum", "Não foi possível carregar a cruzada."), acionar("botao", "Tentar de novo", () => { estado.cruzada = null; atualizar(); }));
    return;
  }
  if (c.situacao === "regra") {
    dizer(criar("p", "nenhum", estado.admin ? "Falta publicar as regras novas no Firebase para a cruzada funcionar." : "A cruzada ainda está sendo ativada. Volte daqui a pouco."));
    return;
  }
  c.tela ??= telaDaCruzada(c);
  const partes = [c.tela];
  if (c.fim) {
    const relogioJogo = criar("strong", "", faltaParaAmanha());
    relogioJogo.id = "contagem";
    const pontos = pontosDaCruzada(c);
    partes.unshift(compor("div", "fim-jogo quem", criar("p", "papel", `Cruzada nº ${c.numero} completa`),
      criar("h2", "", `${pontos} ${pontos === 1 ? "ponto" : "pontos"} em ${tempoDe(c.segundos)}`), compor("p", "", "Próxima cruzada em ", relogioJogo),
      compor("div", "acoes-foto", acionar("botao", "Compartilhar resultado", () => compartilhar(textoDaCruzada(c))))));
  } else if (c.naoSalvou) {
    partes.unshift(compor("div", "fim-jogo", criar("p", "nenhum", "A cruzada está completa, mas o resultado ainda não foi salvo."), acionar("botao", "Salvar resultado", () => terminarCruzada(c))));
  }
  const r = c.resumo;
  const numeros = criar("p", "numeros");
  if (r) {
    numeros.append(...[contar(r.pontos, "ponto", "pontos"), contar(r.jogos, "cruzada", "cruzadas"), contar(sequenciaDe(r, c.dia), "dia seguido", "dias seguidos"),
      [criar("strong", "", String(r.melhor)), " na melhor sequência"], [criar("strong", "", (r.pontos / r.jogos).toLocaleString("pt-BR", { maximumFractionDigits: 1 })), " pontos em média"]]
      .map((x) => compor("span", "", ...x)));
  }
  partes.push(compor("div", "colunas", tabelaRanking("cruzadas", c, c.fim, (q) => `fez ${q.hoje} ${q.hoje === 1 ? "ponto" : "pontos"} hoje em ${tempoDe(q.segundos)}`, "dias seguidos"),
    compor("section", "amigos", criar("h2", "", "Suas estatísticas"), r ? numeros : criar("p", "nenhum", "Complete a cruzada de hoje para começar a sua sequência."))));
  dizer(...partes);
}

function mostrarJogos() {
  if (rota().id === "cruzada") { mostrarCruzada(); return; }
  const tela = $("#jogos");
  const treino = rota().id === "treino";
  if (estado.tmdb) acoes.abrirJogo();
  const abas = criar("nav", "abas");
  abas.setAttribute("aria-label", "Modo de jogo");
  abas.append(...[["Valendo pontos", "#jogos", !treino], ["Treino", "#jogos/treino", treino]].map(([texto, href, ativa]) => {
    const a = elo("", texto, href);
    if (ativa) a.setAttribute("aria-current", "page");
    return a;
  }));
  const topo = compor("div", "topo-jogo", escolhaDeJogo("secreto"), compor("h1", "", "Filme secreto ", criar("small", "", "beta")),
    criar("p", "", treino ? "Jogue quantas vezes quiser. O treino não vale pontos nem mexe na sua sequência."
      : `Um filme por dia, igual para todos. Acertar de primeira vale ${TENTATIVAS} pontos, e cada tentativa a mais tira um.`), abas);
  const j = estado.jogo;
  const dizer = (...partes) => {
    tela.replaceChildren(topo, ...partes);
    j?.posicionar?.(); // só dá para rolar o carrossel depois que ele está na tela
    if (j) j.posicionar = null;
  };
  if (!estado.tmdb) { dizer(criar("p", "nenhum", estado.tmdbLido ? "O jogo precisa da busca de filmes, que ainda não foi ativada." : "Carregando…")); return; }
  if (!j || j.situacao === "carregando") { dizer(criar("p", "nenhum", "Carregando o jogo…")); return; }
  if (j.situacao === "vazio") { dizer(criar("p", "nenhum", estado.admin ? "Montando a lista com os 500 filmes. Leva alguns segundos…" : "O jogo ainda está sendo preparado. Volte daqui a pouco.")); return; }
  if (j.situacao === "erro") {
    dizer(criar("p", "nenhum", "Não foi possível carregar o jogo."), acionar("botao", "Tentar de novo", () => { estado.jogo = null; atualizar(); }));
    return;
  }
  if (treino) {
    if (!j.treino) novoTreino();
    const trocar = j.treino.fim ? [] : [acionar("trailer sem-fundo", "Trocar de filme", () => { novoTreino(); atualizar(); })];
    dizer(...quadroDoJogo(j.treino, j.treino.resposta, true), ...trocar);
    return;
  }
  if (j.faltaRegra) { dizer(criar("p", "nenhum", estado.admin ? "Falta publicar as regras novas no Firebase. Até lá, só o treino funciona." : "A partida que vale pontos ainda está sendo ativada. Por enquanto, aproveite o treino."), elo("botao", "Jogar um treino", "#jogos/treino")); return; }
  if (!j.partida || j.resumo === undefined) { dizer(criar("p", "nenhum", "Carregando a sua partida…")); return; }
  const ontem = j.dia > j.inicio ? filmeDoJogo(j, j.dia - 1) : null;
  dizer(...quadroDoJogo(j.partida, filmeDoJogo(j).tmdb, false),
    ...(ontem ? [compor("p", "ontem", "O filme de ontem era ", elo("", ontem.nome, `#filme/${ontem.tmdb}`), ".")] : []),
    compor("div", "colunas", rankingDoJogo(), estatisticasDoJogo()));
}

/* ---------- Telas ---------- */

function rota() {
  // Só aceita o formato dos identificadores do Firebase; o resto não vira endereço de documento.
  const [nome, ...ids] = location.hash.slice(1).split("/");
  const [id, sub] = ids.map((parte) => {
    try { return /^[\w-]{1,128}$/.test(decodeURIComponent(parte)) ? decodeURIComponent(parte) : null; } catch { return null; }
  });
  return { nome, id: id ?? null, sub: sub ?? null };
}
const visitaNoEndereco = () => (rota().nome === "amigo" ? rota().id : null);

const TELAS = {
  home: ["Home", mostrarHome], listas: ["Minhas listas", mostrarListas], lista: ["Lista", mostrarLista],
  editor: ["Criar lista", mostrarEditor], perfil: ["Perfil", mostrarPerfil], capa: ["Escolher capa", mostrarCapa],
  adicionar: ["Adicionar amigos", mostrarAdicionar], amigos: ["Lista de amigos", mostrarAmigos],
  amigo: ["Amigo", mostrarAmigo], aprovacoes: ["Aprovações", () => {}],
  convites: ["Convites", mostrarConvites], envio: ["Convidar", mostrarEnvio],
  duelos: ["Duelos", mostrarDuelos], duelo: ["Duelo", mostrarDuelo], filme: ["Filme", mostrarFilme], jogos: ["Jogos", mostrarJogos],
};
const MENU = { capa: "perfil", listas: "listas", lista: "listas", editor: "listas", adicionar: "comunidade", amigos: "comunidade", amigo: "comunidade",
  convites: "comunidade", envio: "comunidade", duelos: "comunidade", duelo: "comunidade" };

function telaAtual() {
  const { nome, id, sub } = rota();
  if (nome === "amigo" && id && id === estado.usuario?.uid) return "perfil";
  if (nome === "amigo") return !estado.visita ? "amigos" : !sub || estado.visita.negado ? "amigo" : ehFilme(sub) ? "filme" : "lista";
  if (nome === "convidar" || nome === "desafiar") return "envio";
  if (nome === "nova" || nome === "editar") return "editor";
  if (nome === "serie") return "filme";
  if (nome === "aprovacoes" && !estado.admin) return "home";
  return Object.hasOwn(TELAS, nome) ? nome : "home";
}

function mostrarTela() {
  const dentro = Boolean(estado.usuario && estado.pagina && estado.edicoes && estado.minhas &&
    (!estado.visita || (estado.visita.edicoes && estado.visita.minhas)));
  const tela = telaAtual();
  document.body.classList.toggle("dentro", dentro);
  $("#topo").hidden = !dentro;
  $("#porta").hidden = dentro;
  $("#creditos").hidden = !dentro;
  for (const t of Object.keys(TELAS)) $(`#${t}`).hidden = !dentro || t !== tela;
  const ativo = estado.visita ? "comunidade" : MENU[tela] ?? tela;
  for (const el of document.querySelectorAll("[data-tela]")) {
    if (el.dataset.tela === ativo) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  }
  document.title = dentro ? TELAS[tela][0] : "Meia Estrela";
  return dentro;
}

function atualizar() {
  if (!mostrarTela()) return;
  const ativo = document.activeElement;
  const foco = ativo?.dataset?.chave;
  const cursor = foco && ativo.matches("textarea, [type=text], [type=search]") ? [ativo.selectionStart, ativo.selectionEnd] : null;
  const perfil = meuPerfil();
  $("#conta-avatar").replaceChildren(avatar(perfil));
  $("#ir-maratona").hidden = !listasDe(estado).some((l) => l.id === PRINCIPAL);
  $("#conta-nome").textContent = $("#conta-nome-menu").textContent = perfil.nome;
  const tela = telaAtual();
  // Só a tela aberta é desenhada; as outras ficam vazias.
  for (const t of Object.keys(TELAS)) if (t !== tela && t !== "lista") $(`#${t}`).replaceChildren();
  if (tela !== "lista") $("#itens").replaceChildren();
  TELAS[tela][1]();
  mostrarAprovacoes();
  mostrarChegada();
  religarLista();
  if (!foco) return;
  const campo = $(`[data-chave="${foco}"]`);
  campo?.focus({ preventScroll: true });
  if (campo && cursor) campo.setSelectionRange(...cursor);
}

function fechar() {
  estado = vazio();
  acoes = {};
  filmes = [];
  larguraTitulo = 0;
  noticias.secao = null; // o filtro de spoiler muda de uma conta para outra
  for (const id of ["titulo", "resumo", "trilha", "agora", "itens", "rodape", "cabeca", "home", "listas", "editor", "perfil", "capa",
    "adicionar", "amigos", "amigo", "aprovacoes", "convites", "envio", "duelos", "duelo", "filme", "jogos", "chegada", "conta-avatar", "conta-nome", "conta-nome-menu"]) $(`#${id}`).replaceChildren();
  mostrarTela();
}

function mostrarPorta(titulo, texto) {
  $("#porta-titulo").textContent = titulo;
  $("#porta-texto").textContent = texto;
}

const fecharMenus = (exceto) => {
  for (const m of document.querySelectorAll(".menu[open]")) if (m !== exceto) m.open = false;
};
document.addEventListener("click", (e) => {
  fecharMenus(e.target.closest(".submenu") ? null : e.target.closest(".menu"));
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const aberto = $(".menu[open]");
  fecharMenus();
  aberto?.querySelector("summary").focus();
});
addEventListener("hashchange", () => {
  acoes.visitar?.(visitaNoEndereco());
  acoes.acompanhar?.();
  acoes.abrirDuelo?.();
  estado.renomear = null;
  atualizar();
  scrollTo(0, 0);
});
// Tocar em Home quando já se está nela volta ao topo.
for (const link of document.querySelectorAll('#topo a[href="#home"]')) {
  link.addEventListener("click", () => scrollTo({ top: 0 }));
}
$(".filtros").addEventListener("change", mostrarItens);
$("#minimo").replaceWith(seletor("importancia", "Importância", 1,
  [[1, "Todas"], [3, "Média ou mais"], [4, "Alta ou mais"], [5, "Só essenciais"]], (novo) => { nivelMinimo = novo; mostrarItens(); }));

/* ---------- Firebase ---------- */

async function iniciar() {
  const [{ initializeApp }, auth, fs] = await Promise.all(
    ["app", "auth", "firestore"].map((m) => import(`${SDK}firebase-${m}.js`)));
  const app = initializeApp(FIREBASE);
  const sessao = auth.getAuth(app);
  const db = fs.getFirestore(app);
  let encerrar = () => {};

  async function gravar(promessa, ok, falha) {
    avisar("Salvando…");
    try {
      await promessa;
      avisar(ok, true);
      return true;
    } catch (erro) {
      avisar(erro instanceof Aviso ? erro.message : erro.code === "permission-denied" ? `${falha} Permissão negada pelo Firebase.` : `${falha} Tente de novo.`);
      return false;
    }
  }

  // `daMaratona`: as duas contas fixas entram sem pedido de acesso; todas as outras foram aprovadas. null: não deu para saber.
  function abrir(usuario, daMaratona) {
    const meu = estado = { ...vazio(), usuario, daMaratona };
    const atual = () => estado === meu;
    let assinaturas = [];
    const parar = () => { assinaturas.forEach((p) => p()); assinaturas = []; };
    const falhou = (erro) => {
      if (!atual()) return;
      parar();
      fechar();
      avisar(erro.code === "permission-denied"
        ? "Esta conta não tem acesso."
        : "Não foi possível carregar o conteúdo. Recarregue a página.");
    };
    // Perfis, pôsteres e administração são extras: se falharem, a lista continua funcionando.
    const extra = (promessa, usar) => promessa.then((r) => {
      if (atual()) { usar(r); atualizar(); }
    }).catch(() => {});

    const nomeRef = (nome) => fs.doc(db, "nomes", nome.toLowerCase());
    const perfilRef = fs.doc(db, "perfis", usuario.uid);

    // Cria o perfil ou reserva o nome de um perfil antigo, sempre sem repetir nome.
    async function garantirPerfil() {
      const atualSalvo = (await fs.getDoc(perfilRef)).data();
      const base = limparNome(atualSalvo?.nome || usuario.displayName || usuario.email.split("@")[0]);
      for (let i = 1; i <= 50; i++) {
        const nome = i === 1 ? base : `${base.slice(0, 27).replace(/[ ._-]+$/, "")} ${i}`;
        const dono = (await fs.getDoc(nomeRef(nome))).data()?.uid;
        if (dono && dono !== usuario.uid) continue;
        if (dono && atualSalvo?.nome === nome) return;
        const lote = fs.writeBatch(db);
        lote.set(perfilRef, { nome, email: "", foto: atualSalvo?.foto ?? "", ...(atualSalvo?.capa && { capa: atualSalvo.capa }) });
        if (!dono) lote.set(nomeRef(nome), { uid: usuario.uid });
        await lote.commit();
        return;
      }
    }

    async function trocarNome(nome) {
      const antigo = meuPerfil().nome;
      if (nome === antigo) return;
      if (nome.length < 2 || !NOME_VALIDO.test(nome)) {
        avisar("Use de 2 a 30 letras sem acento ou números, com espaço, ponto, _ ou - no meio.");
        return;
      }
      await gravar((async () => {
        await garantirPerfil();
        const salvo = (await fs.getDoc(perfilRef)).data().nome;
        const dono = (await fs.getDoc(nomeRef(nome))).data()?.uid;
        if (dono && dono !== usuario.uid) throw new Aviso(`O nome ${nome} já está em uso. Escolha outro.`);
        const lote = fs.writeBatch(db);
        lote.update(perfilRef, { nome });
        if (!dono) {
          lote.set(nomeRef(nome), { uid: usuario.uid });
          lote.delete(nomeRef(salvo));
        }
        await lote.commit();
        meu.rascunho.nome = null;
      })(), `Agora o seu ID de amigo é ${nome}`, "Não foi possível trocar o nome.");
      if (atual()) atualizar();
    }

    async function adicionarAmigo(texto) {
      const nome = semAcento(texto);
      await gravar((async () => {
        const uid = NOME_VALIDO.test(nome) && (await fs.getDoc(nomeRef(nome))).data()?.uid;
        if (!uid) throw new Aviso(`Ninguém usa o ID ${texto}. A pessoa precisa ter entrado no site ao menos uma vez.`);
        if (uid === usuario.uid) throw new Aviso("Esse é o seu próprio ID.");
        if (meu.dei.includes(uid)) throw new Aviso(`${nomeDe(uid)} já pode ver as suas listas.`);
        await fs.setDoc(fs.doc(db, "amizades", `${usuario.uid}_${uid}`), { dono: usuario.uid, amigo: uid });
        meu.rascunho.amigo = "";
      })(), `${texto} já pode ver as suas listas`, "Não foi possível adicionar.");
      if (atual()) atualizar();
    }

    const adicionarUid = (uid) => gravar(
      fs.setDoc(fs.doc(db, "amizades", `${usuario.uid}_${uid}`), { dono: usuario.uid, amigo: uid }),
      `${nomeDe(uid)} já pode ver as suas listas`, "Não foi possível adicionar.");

    // Acompanha cada lista personalizada que aparece no meu perfil, no do amigo ou no endereço.
    const seguidas = new Set();
    function acompanhar() {
      if (meu.faltaListas) return;
      const { nome, id } = rota();
      const ids = [...Object.keys(meu.minhas ?? {}), ...Object.keys(meu.visita?.minhas ?? {}),
        ...[...Object.values(meu.convites), ...Object.values(meu.duelos)].map((c) => c.lista),
        ...(["lista", "editar"].includes(nome) ? [id] : [])];
      for (const lista of ids) {
        if (lista === PRINCIPAL || seguidas.has(lista)) continue;
        if (!ID_LISTA.test(lista)) { if (lista) meu.colecoes[lista] = null; continue; }
        seguidas.add(lista);
        assinaturas.push(fs.onSnapshot(fs.doc(db, "colecoes", lista), (d) => {
          meu.colecoes[lista] = d.exists() ? d.data() : null;
          atualizar();
        }, () => { if (atual()) { meu.colecoes[lista] = null; atualizar(); } }));
      }
    }

    const minhaRef = (id) => fs.doc(db, "listas", usuario.uid, "minhas", id);
    const mudarMinha = (id, dados) => fs.setDoc(minhaRef(id), dados, { merge: true });

    function marcar(lote, lista, numero, status, nota) {
      const editada = fs.serverTimestamp();
      if (lista !== PRINCIPAL) {
        lote.set(minhaRef(lista), { marcas: { [numero]: { status, nota } }, ultima: numero, editada }, { merge: true });
        return;
      }
      lote.set(fs.doc(db, "listas", usuario.uid, "filmes", String(numero)), { status, nota });
      if (!meu.faltaListas) lote.set(minhaRef(PRINCIPAL), { editada }, { merge: true });
    }
    // Um filme tem uma nota só: ela vale em todas as listas em que ele aparece.
    function marcarIguais(lote, tmdb, status, nota, menos) {
      for (const l of listasDe(meu)) {
        const f = l.id !== menos && l.itens.find((i) => i.tmdb === tmdb);
        if (f && (f.status !== status || f.notaDela !== nota)) marcar(lote, l.id, f.numero, status, nota);
      }
    }
    const avaliacaoRef = (id) => fs.doc(db, "listas", usuario.uid, "avaliacoes", String(id));

    async function salvarFilme(f, status, nota) {
      const lote = fs.writeBatch(db);
      marcar(lote, f.lista, f.numero, status, nota);
      if (f.tmdb) {
        marcarIguais(lote, f.tmdb, status, nota, f.lista);
        const avaliacao = meu.avaliacoes[f.tmdb];
        if (avaliacao && avaliacao.nota !== nota) {
          if (nota == null && !avaliacao.comentario) lote.delete(avaliacaoRef(f.tmdb));
          else lote.set(avaliacaoRef(f.tmdb), { ...avaliacao, nota, editada: fs.serverTimestamp() });
        }
      }
      return gravar(lote.commit(), `${f.filme}: salvo`, `Não foi possível salvar ${f.filme}.`);
    }

    function avaliar(f, nota, comentario) {
      const lote = fs.writeBatch(db);
      lote.set(avaliacaoRef(f.tmdb), { nome: f.nome, ano: /^\d{4}$/.test(f.ano) ? f.ano : "", poster: f.poster ?? "",
        nota, comentario, editada: fs.serverTimestamp() });
      if (nota != null) marcarIguais(lote, f.tmdb, "visto", nota);
      return gravar(lote.commit(), `${f.nome}: avaliação salva`, "Não foi possível salvar a avaliação.");
    }

    // A lista principal nasceu sem o número do TMDB. O administrador completa uma vez, sozinho, ao entrar.
    let ligando = false;
    async function ligarPrincipal() {
      const falta = (f) => f.tmdb === undefined || (f.tmdb && f.poster === undefined);
      if (ligando || !meu.admin || !meu.tmdb || !meu.pagina?.filmes.some(falta)) return;
      ligando = true;
      const simples = (t) => semAcento(t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const achar = async (f) => {
        const ano = String(f.lancamento).match(/\d{4}/)?.[0];
        if (!ano) return 0;
        const { results } = await tmdb("search/movie", { query: f.filme, primary_release_year: ano });
        const nome = simples(f.filme);
        const igual = results.find((r) => simples(r.title) === nome || simples(r.original_title) === nome);
        const parecido = results.filter((r) => simples(r.title).includes(nome) || nome.includes(simples(r.title)))
          .sort((a, b) => b.vote_count - a.vote_count)[0];
        return (igual ?? parecido)?.id ?? 0;
      };
      const novos = {};
      for (const f of meu.pagina.filmes.filter(falta)) {
        const numero = f.tmdb ?? await achar(f);
        novos[f.numero] = { tmdb: numero };
        if (!numero) continue;
        const { poster_path } = await tmdb(`movie/${numero}`).catch((erro) => {
          if (erro.message === "TMDB 404") return {};
          throw erro;
        });
        novos[f.numero].poster = limparItem({ poster: poster_path }).poster ?? "";
      }
      if (!atual()) return;
      await fs.updateDoc(fs.doc(db, "conteudo", "maratona"),
        { filmes: meu.pagina.filmes.map((f) => ({ ...f, ...novos[f.numero] })) });
    }
    // As cópias do Firebase são pesadas: só vêm enquanto algum filme não tem o pôster do TMDB.
    let buscouPosteres = false;
    function buscarPosteres() {
      if (buscouPosteres || meu.pagina.filmes.every((f) => f.poster)) return;
      buscouPosteres = true;
      for (const parte of ["posteres-1", "posteres-2"]) {
        extra(fs.getDoc(fs.doc(db, "conteudo", parte)), (d) => {
          if (d.exists()) Object.assign(meu.posteres, d.data().imagens);
          else meu.faltaImportar = true;
        });
      }
    }
    // Anota, uma vez, de quem é a maratona: as contas que têm perfil e nunca precisaram pedir acesso.
    let anotando = false;
    function anotarDonos() {
      if (anotando || !meu.acessosLidos || !meu.pagina || meu.pagina.donos) return;
      const donos = Object.keys(meu.perfis).filter((uid) => !meu.acessos[uid]);
      if (donos.length !== 2 || !donos.includes(usuario.uid)) return;
      anotando = true;
      fs.updateDoc(fs.doc(db, "conteudo", "maratona"), { donos }).catch(() => { anotando = false; });
    }
    const tentarLigar = () => { ligarPrincipal().catch(() => {}); };

    async function salvarLista(id, dados) {
      const ref = id ? fs.doc(db, "colecoes", id) : fs.doc(fs.collection(db, "colecoes"));
      const lote = fs.writeBatch(db);
      lote.set(ref, { ...dados, dono: usuario.uid, editada: fs.serverTimestamp() });
      lote.set(minhaRef(ref.id), { fora: false, editada: fs.serverTimestamp() }, { merge: true });
      const salvou = await gravar(lote.commit(), "Lista salva", "Não foi possível salvar a lista.");
      if (!salvou || !atual()) return;
      meu.editor = null;
      location.hash = `#lista/${ref.id}`;
    }

    async function renomearLista(l, nome) {
      return gravar(fs.updateDoc(...(l.id === PRINCIPAL
        ? [fs.doc(db, "conteudo", "maratona"), { titulo: nome }]
        : [fs.doc(db, "colecoes", l.id), { nome, editada: fs.serverTimestamp() }])),
      `A lista agora se chama ${nome}`, "Não foi possível mudar o nome.");
    }

    const convidar = (lista, para) => gravar((async () => {
      const id = `${usuario.uid}_${para}_${lista}`;
      if (meu.convites[id]) throw new Aviso(`${nomeDe(para)} já tem um convite seu para esta lista.`);
      await fs.setDoc(fs.doc(db, "convites", id), { de: usuario.uid, para, lista, criado: fs.serverTimestamp() });
    })(), `Convite enviado para ${nomeDe(para)}`, "Não foi possível enviar o convite.");

    const desafiar = (lista, para, nome) => gravar((async () => {
      const id = `${[usuario.uid, para].sort().join("_")}_${lista}`;
      if (meu.duelos[id]) throw new Aviso(`Você e ${nomeDe(para)} já têm um duelo nesta lista: ${meu.duelos[id].nome}.`);
      await fs.setDoc(fs.doc(db, "duelos", id),
        { de: usuario.uid, para, lista, nome, status: "pendente", criado: fs.serverTimestamp() });
    })(), `Desafio enviado para ${nomeDe(para)}`, "Não foi possível criar o duelo.");

    // Aceitar também coloca a lista no meu perfil, para eu poder dar as notas.
    async function aceitar(c) {
      const lote = fs.writeBatch(db);
      if (c.tipo === "lista") lote.delete(fs.doc(db, "convites", c.id));
      else lote.update(fs.doc(db, "duelos", c.id), { status: "aceito" });
      lote.set(minhaRef(c.lista), { fora: false, editada: fs.serverTimestamp() }, { merge: true });
      const foi = await gravar(lote.commit(), c.tipo === "lista" ? "Lista adicionada ao seu perfil" : "Duelo aceito",
        "Não foi possível aceitar.");
      if (foi && atual()) location.hash = c.tipo === "lista" ? `#lista/${c.lista}` : `#duelo/${c.id}`;
    }

    // Só com o duelo aceito o Firebase entrega as notas do outro lado, e só daquela lista.
    let pararDuelo = () => {};
    function abrirDuelo() {
      const { nome, id } = rota();
      const d = nome === "duelo" ? meu.duelos[id] : null;
      const chave = d?.status === "aceito" ? id : null;
      if (chave === (meu.oponente?.id ?? null)) return;
      pararDuelo();
      pararDuelo = () => {};
      meu.oponente = null;
      if (!chave) return;
      const oponente = meu.oponente = { id: chave, fonte: null };
      const outro = d.de === usuario.uid ? d.para : d.de;
      const usar = (fonte) => { if (atual() && meu.oponente === oponente) { oponente.fonte = fonte; atualizar(); } };
      const erro = () => { oponente.erro = true; if (atual()) atualizar(); };
      pararDuelo = d.lista === PRINCIPAL
        ? fs.onSnapshot(fs.collection(db, "listas", outro, "filmes"), (docs) => usar({ edicoes: porId(docs) }), erro)
        : fs.onSnapshot(fs.doc(db, "listas", outro, "minhas", d.lista), (doc) => usar({ minhas: { [d.lista]: doc.data() } }), erro);
    }

    async function salvarTmdb(chave) {
      const foi = await gravar((async () => {
        if (!/^[\w.-]{20,1000}$/.test(chave)) throw new Aviso("Isso não parece uma chave do TMDB. Copie de novo, sem espaços.");
        await tmdb("authentication", {}, chave);
        await fs.setDoc(fs.doc(db, "conteudo", "tmdb"), { chave });
      })(), "Busca de filmes ativada", "Não foi possível salvar a chave.");
      if (!foi || !atual()) return;
      meu.tmdb = chave;
      tentarLigar();
      meu.rascunho.tmdb = "";
      atualizar();
    }

    // O Clube da Luta serve de teste: a resposta mostra se a chave vale e se o Brasil está ligado na conta.
    async function salvarWatchmode(chave) {
      const foi = await gravar((async () => {
        if (!/^[\w-]{20,100}$/.test(chave)) throw new Aviso("Isso não parece uma chave do Watchmode. Copie de novo, sem espaços.");
        await pedirStreamings(550, chave).catch((erro) => {
          if (!erro.status) throw erro;
          throw new Aviso(erro.status === 401 ? "O Watchmode não aceitou a chave. Confira se copiou inteira."
            : erro.status === 429 ? "Os créditos do Watchmode deste mês acabaram, ou foram pedidos demais em um minuto."
              : `O Watchmode recusou o teste (${erro.status}). Confira se o Brasil está entre os países da sua conta. ${erro.message.slice(0, 160)}`);
        });
        await fs.setDoc(fs.doc(db, "conteudo", "watchmode"), { chave });
      })(), "Links diretos ativados", "Não foi possível salvar a chave.");
      if (!foi || !atual()) return;
      Object.assign(meu, { watchmode: chave, streamings: {}, semCreditos: false });
      meu.rascunho.watchmode = "";
      atualizar();
    }

    let pararVisita = () => {};
    function visitar(uid) {
      if (uid === (meu.visita?.uid ?? null)) return;
      pararVisita();
      pararVisita = () => {};
      meu.visita = null;
      if (!uid || uid === usuario.uid) return;
      const visita = meu.visita = { uid, edicoes: null, minhas: null };
      avisar("Carregando…");
      const receber = (parte) => (docs) => {
        if (!atual() || meu.visita !== visita) return;
        const faltava = !visita.edicoes || !visita.minhas;
        visita[parte] = docs ? porId(docs) : {};
        if (faltava && visita.edicoes && visita.minhas) avisar("");
        acompanhar();
        atualizar();
      };
      const partes = [
        fs.onSnapshot(fs.collection(db, "listas", uid, "filmes"), receber("edicoes"),
          () => { if (atual() && meu.visita === visita) negarVisita(); }),
        fs.onSnapshot(fs.collection(db, "listas", uid, "minhas"), receber("minhas"), () => receber("minhas")(null)),
        fs.onSnapshot(fs.collection(db, "listas", uid, "avaliacoes"), receber("avaliacoes"), () => {}),
      ];
      pararVisita = () => partes.forEach((p) => p());
    }

    // Sem amizade (ou se ela acabou), o perfil continua aberto, mas sem listas nem notas.
    function negarVisita() {
      pararVisita();
      pararVisita = () => {};
      meu.visita = { uid: meu.visita.uid, edicoes: {}, minhas: {}, negado: true };
      avisar("");
      atualizar();
    }
    function conferirVisita() {
      if (!meu.visita) return;
      const { uid, negado } = meu.visita;
      const posso = meu.recebi.includes(uid);
      if (!posso && !negado) negarVisita();
      if (posso && negado) { visitar(null); visitar(uid); }
    }

    // A lista antiga era compartilhada. O Firebase só a entrega à dona, que recebe uma cópia.
    async function trazerListaAntiga() {
      const antiga = (await fs.getDoc(fs.doc(db, "legado", "lista"))).data();
      const faltam = Object.entries(antiga?.itens ?? {}).filter(([n]) => !meu.edicoes[n]);
      if (!faltam.length) return;
      const lote = fs.writeBatch(db);
      for (const [n, m] of faltam) lote.set(fs.doc(db, "listas", usuario.uid, "filmes", n), m);
      await lote.commit();
    }

    // Os perfis são lidos por todos os liberados, então os e-mails gravados antes saem de lá.
    const limpos = new Set();
    function limparEmails() {
      if (!meu.admin) return;
      for (const [uid, p] of Object.entries(meu.perfis)) {
        if (!p.email || limpos.has(uid)) continue;
        limpos.add(uid);
        fs.updateDoc(fs.doc(db, "perfis", uid), { email: "" }).catch(() => {});
      }
    }

    // Jogo do dia. A partida e os pontos são acompanhados ao vivo, para continuar em outro aparelho.
    const jogoRef = fs.doc(db, "conteudo", "jogo");
    const pontosRef = (uid) => fs.doc(db, "jogos", uid);
    const partidaRef = (dia) => fs.doc(db, "jogos", usuario.uid, "partidas", String(dia));
    async function abrirJogo() {
      const dia = diaDoJogo();
      if (meu.jogo && meu.jogo.dia === dia && !(meu.jogo.situacao === "vazio" && meu.admin && !meu.jogo.montando)) return;
      const anterior = meu.jogo;
      const j = meu.jogo = { situacao: "carregando", dia, filmes: [], inicio: dia, fichas: {}, treino: null, partida: null, resumo: undefined };
      anterior?.parar?.();
      delete meu.caixas.jogo;
      const valido = () => atual() && meu.jogo === j;
      const redesenhar = () => { if (valido() && telaAtual() === "jogos") atualizar(); };
      try {
        let d = (await fs.getDoc(jogoRef)).data();
        if (!valido()) return;
        if (!d) {
          j.situacao = "vazio";
          if (!meu.admin) { redesenhar(); return; }
          j.montando = true;
          redesenhar();
          const novos = await sortearFilmes();
          if (novos.length < 100) throw new Error("poucos filmes");
          d = await fs.runTransaction(db, async (tr) => {
            const pronto = (await tr.get(jogoRef)).data();
            if (!pronto) tr.set(jogoRef, { inicio: dia, filmes: novos });
            return pronto ?? { inicio: dia, filmes: novos };
          });
          if (!valido()) return;
        }
        Object.assign(j, { situacao: "pronto", inicio: d.inicio, filmes: d.filmes.map((f) => ({ tmdb: Number(f.tmdb), nome: String(f.nome), ano: String(f.ano), original: String(f.original ?? "") })) });
      } catch { j.situacao = "erro"; redesenhar(); return; }
      const negou = () => { j.faltaRegra = true; redesenhar(); };
      const partes = [
        fs.onSnapshot(partidaRef(dia), (d) => { j.partida = d.data() ?? partidaNova(); redesenhar(); }, negou),
        fs.onSnapshot(pontosRef(usuario.uid), (d) => { j.resumo = d.data() ?? null; redesenhar(); }, negou),
      ];
      j.parar = () => partes.forEach((p) => p());
      assinaturas.push(j.parar);
      redesenhar();
    }
    // Os pontos de um amigo só chegam se ele me adicionou.
    const seguidos = new Set();
    function acompanharPontos(colecao, uid) {
      const chave = `${colecao}/${uid}`;
      if (seguidos.has(chave)) return;
      seguidos.add(chave);
      const usar = (r) => {
        meu.pontos = { ...meu.pontos, [chave]: r };
        if (atual() && telaAtual() === "jogos") atualizar();
      };
      assinaturas.push(fs.onSnapshot(fs.doc(db, colecao, uid), (d) => usar(d.data() ?? null), () => { seguidos.delete(chave); meu.pontos = { ...meu.pontos, [chave]: null }; }));
    }

    // Cruzada do dia. As letras vão para o Firebase a cada palavra pronta ou ajuda; entre uma e outra, ficam no aparelho.
    const cruzadaRef = (dia) => fs.doc(db, "cruzadas", usuario.uid, "partidas", String(dia));
    async function abrirCruzada() {
      const dia = diaDoJogo();
      if (meu.cruzada?.dia === dia) return;
      const c = meu.cruzada = { situacao: "carregando", dia, reveladas: 0, palavrasReveladas: 0, segundos: 0, fim: false, resumo: null, tela: null };
      try {
        const [grade, partida, resumo] = await Promise.all([buscarCruzada(dia), fs.getDoc(cruzadaRef(dia)), fs.getDoc(fs.doc(db, "cruzadas", usuario.uid))]);
        Object.assign(c, grade, { resumo: resumo.data() ?? null });
        let salvo = partida.data();
        try {
          const aqui = JSON.parse(lerPreferencia(`cruzada-${usuario.uid}`));
          const adiante = !salvo || (!salvo.fim && ["letras", "palavras", "segundos"].every((k) => aqui[k] >= salvo[k]));
          if (aqui?.dia === dia && adiante && /^[A-Za-z.]+$/.test(aqui.casas)) salvo = aqui;
        } catch { /* nada guardado neste aparelho */ }
        const casas = salvo?.casas.length === c.casas.length ? salvo.casas : ".".repeat(c.casas.length);
        c.letras = [...casas].map((l) => (l === "." ? "" : l));
        if (salvo) Object.assign(c, { reveladas: salvo.letras, palavrasReveladas: salvo.palavras, segundos: salvo.segundos, fim: Boolean(salvo.fim) });
        c.naoSalvou = !c.fim && c.palavras.every((p) => palavraCerta(c, p));
        escolherPalavra(c, c.palavras.find((p) => !palavraCerta(c, p)) ?? c.palavras[0]);
        c.situacao = "pronta";
      } catch (erro) { c.situacao = erro.code === "permission-denied" ? "regra" : "erro"; }
      if (atual() && meu.cruzada === c && telaAtual() === "jogos") atualizar();
    }
    let fila = Promise.resolve();
    function salvarCruzada(c, fim = false) {
      const partida = { casas: codigoDaCruzada(c), letras: c.reveladas, palavras: c.palavrasReveladas, segundos: c.segundos, fim };
      const lote = fs.writeBatch(db);
      lote.set(cruzadaRef(c.dia), partida);
      if (!fim) {
        fila = fila.then(() => lote.commit()).catch((erro) => {
          if (erro.code !== "permission-denied" || !atual() || meu.cruzada !== c || c.fim) return;
          // Outro aparelho foi mais longe nesta cruzada: vale o que está salvo.
          meu.cruzada = null;
          if (telaAtual() === "jogos") { avisar("Esta cruzada avançou em outro aparelho. Carreguei a versão mais recente.", true); atualizar(); }
        });
        return fila;
      }
      const a = c.resumo ?? { pontos: 0, jogos: 0, sequencia: 0, melhor: 0, dia: 0 };
      const hoje = pontosDaCruzada(c);
      const sequencia = a.dia === c.dia - 1 ? a.sequencia + 1 : 1;
      const resumo = { pontos: a.pontos + hoje, jogos: a.jogos + 1, sequencia, melhor: Math.max(a.melhor, sequencia), dia: c.dia, hoje, segundos: c.segundos };
      lote.set(fs.doc(db, "cruzadas", usuario.uid), resumo);
      return gravar(fila.then(() => lote.commit()).then(() => { Object.assign(c, { fim: true, resumo }); }), "", "Não foi possível salvar o resultado.");
    }

    async function salvarPartida(depois, texto) {
      const j = meu.jogo;
      if (j.dia !== diaDoJogo()) { avisar("O dia virou: este é o filme novo.", true); atualizar(); return false; }
      const lote = fs.writeBatch(db);
      lote.set(partidaRef(j.dia), depois);
      if (depois.fim) {
        const a = j.resumo ?? { pontos: 0, jogos: 0, vitorias: 0, sequencia: 0, melhor: 0, dia: 0 };
        const sequencia = !depois.acertou ? 0 : a.dia === j.dia - 1 ? a.sequencia + 1 : 1;
        lote.set(pontosRef(usuario.uid), { pontos: a.pontos + pontosDe(depois), jogos: a.jogos + 1, vitorias: a.vitorias + (depois.acertou ? 1 : 0),
          sequencia, melhor: Math.max(a.melhor, sequencia), dia: j.dia, tentativas: depois.acertou ? depois.chutes.length : 0 });
      }
      j.salvando = true;
      const foi = await gravar(lote.commit(), texto, "Não foi possível salvar a tentativa.");
      j.salvando = false;
      return foi;
    }

    acoes = {
      abrirJogo,
      abrirCruzada,
      salvarCruzada,
      acompanharPontos,
      salvarPartida,
      decidir: (uid, status) => gravar(
        fs.updateDoc(fs.doc(db, "acessos", uid), { status }),
        `${meu.acessos[uid].nome} ${status === "aprovado" ? "já pode entrar no site" : "não tem acesso ao site"}`,
        "Não foi possível registrar a decisão."),
      salvarFilme,
      salvarLista,
      acompanhar,
      renomearLista,
      salvarTmdb,
      salvarWatchmode,
      avaliar,
      apagarAvaliacao: (f) => gravar(fs.deleteDoc(avaliacaoRef(f.tmdb)), `${f.nome}: avaliação apagada`, "Não foi possível apagar."),
      convidar,
      desafiar,
      aceitar,
      abrirDuelo,
      apagarConvite: (c, ok) => gravar(fs.deleteDoc(fs.doc(db, c.tipo === "lista" ? "convites" : "duelos", c.id)),
        ok, "Não foi possível apagar o convite."),
      renomearDuelo: (id, nome) => gravar(fs.updateDoc(fs.doc(db, "duelos", id), { nome }),
        `O duelo agora se chama ${nome}`, "Não foi possível mudar o nome."),
      encerrarDuelo: (id, d) => gravar(fs.deleteDoc(fs.doc(db, "duelos", id)),
        `${d.nome} encerrado`, "Não foi possível encerrar o duelo."),
      favoritar: (l, favorita) => gravar(mudarMinha(l.id, { favorita }),
        favorita ? `${l.nome} agora é favorita` : `${l.nome} saiu das favoritas`, "Não foi possível mudar a favorita."),
      guardarLista: (l, fora) => gravar(mudarMinha(l.id, fora ? { fora } : { fora, editada: fs.serverTimestamp() }),
        fora ? `${l.nome} saiu do seu perfil` : `${l.nome} está no seu perfil`, "Não foi possível mudar o seu perfil."),
      salvarFoto: (uid, foto) => gravar(
        (uid === usuario.uid ? garantirPerfil() : Promise.resolve())
          .then(() => fs.updateDoc(fs.doc(db, "perfis", uid), { foto })),
        foto ? "Foto salva" : "Foto removida", "Não foi possível salvar a foto."),
      salvarCapa: (nova) => gravar(
        garantirPerfil().then(() => fs.updateDoc(perfilRef, { capa: nova ?? fs.deleteField() })),
        nova ? "Capa salva" : "Capa removida", "Não foi possível salvar a capa."),
      trocarNome,
      adicionarAmigo,
      adicionarUid,
      removerAmigo: (uid) => gravar(
        fs.deleteDoc(fs.doc(db, "amizades", `${usuario.uid}_${uid}`)),
        `${nomeDe(uid)} não vê mais as suas listas`, "Não foi possível remover."),
      visitar,
    };
    avisar("Carregando…");

    assinaturas.push(
      fs.onSnapshot(fs.doc(db, "conteudo", "maratona"), (d) => {
        if (!d.exists()) { avisar("A lista ainda não foi importada."); return; }
        meu.pagina = d.data();
        buscarPosteres();
        tentarLigar();
        anotarDonos();
        if (meu.edicoes) avisar("");
        atualizar();
      }, falhou),
      fs.onSnapshot(fs.collection(db, "listas", usuario.uid, "filmes"), (docs) => {
        const primeira = !meu.edicoes;
        meu.edicoes = porId(docs);
        if (primeira) {
          if (meu.pagina) avisar("");
          trazerListaAntiga().catch(() => {});
        }
        atualizar();
      }, (erro) => {
        // Conta liberada, mas sem a parte de listas: faltam as regras novas.
        fs.getDoc(fs.doc(db, "conteudo", "maratona")).then(() => {
          if (!atual()) return;
          parar();
          fechar();
          avisar("O site foi atualizado e falta publicar as regras novas no Firebase. Depois, recarregue a página.");
        }, () => falhou(erro));
      }),
      fs.onSnapshot(fs.collection(db, "listas", usuario.uid, "minhas"), (docs) => {
        meu.minhas = porId(docs);
        acompanhar();
        atualizar();
      }, () => {
        // Regras antigas: a lista principal continua funcionando sem as personalizadas.
        if (!atual()) return;
        meu.minhas = {};
        meu.faltaListas = true;
        atualizar();
      }),
      fs.onSnapshot(fs.collection(db, "listas", usuario.uid, "avaliacoes"), (docs) => {
        meu.avaliacoes = porId(docs);
        atualizar();
      }, () => { if (atual()) { meu.faltaAvaliacoes = true; atualizar(); } }),
      fs.onSnapshot(fs.collection(db, "perfis"), (docs) => {
        meu.perfis = porId(docs);
        anotarDonos();
        limparEmails();
        atualizar();
      }, () => {}),
      ...[["dei", "dono", "amigo"], ["recebi", "amigo", "dono"]].map(([onde, eu, outro]) =>
        fs.onSnapshot(fs.query(fs.collection(db, "amizades"), fs.where(eu, "==", usuario.uid)), (docs) => {
          meu[onde] = Object.values(porId(docs)).map((d) => d[outro]);
          if (onde === "recebi") conferirVisita();
          atualizar();
        }, () => {})),
    );
    // Convites e duelos vêm em duas buscas: os que enviei e os que recebi.
    for (const tipo of ["convites", "duelos"]) {
      const partes = { de: {}, para: {} };
      for (const lado of ["de", "para"]) {
        assinaturas.push(fs.onSnapshot(fs.query(fs.collection(db, tipo), fs.where(lado, "==", usuario.uid)), (docs) => {
          partes[lado] = porId(docs);
          meu[tipo] = { ...partes.de, ...partes.para };
          acompanhar();
          abrirDuelo();
          atualizar();
        }, () => { if (atual()) { meu.faltaConvites = true; atualizar(); } }));
      }
    }
    extra(fs.getDoc(fs.doc(db, "conteudo", "tmdb")), (d) => { meu.tmdb = d.data()?.chave ?? null; meu.tmdbLido = true; tentarLigar(); });
    extra(fs.getDoc(fs.doc(db, "conteudo", "watchmode")), (d) => { meu.watchmode = d.data()?.chave ?? null; });
    // Só o administrador consegue ler este endereço.
    extra(fs.getDoc(fs.doc(db, "admin", "painel")), () => {
      meu.admin = true;
      tentarLigar();
      limparEmails();
      assinaturas.push(fs.onSnapshot(fs.collection(db, "acessos"), (docs) => {
        meu.acessos = porId(docs);
        meu.acessosLidos = true;
        anotarDonos();
        atualizar();
      }, () => { meu.faltaRegra = true; atualizar(); }));
    });
    garantirPerfil().catch(() => {});
    visitar(visitaNoEndereco());
    return () => { parar(); pararVisita(); pararDuelo(); };
  }

  // Decide se a conta entra, espera a aprovação ou fica de fora. Quem manda é a regra do Firestore.
  function entrar(usuario) {
    const acessoRef = fs.doc(db, "acessos", usuario.uid);
    let vivo = true;
    let pediu = false;
    let sair = null;
    const abrirSite = (daMaratona) => { if (!sair) sair = abrir(usuario, daMaratona); };
    const esperar = (titulo, texto) => {
      sair?.();
      sair = null;
      fechar();
      avisar("");
      mostrarPorta(titulo, texto);
    };
    const erroGeral = () => esperar("Área restrita", "Não foi possível verificar o seu acesso. Recarregue a página.");
    const liberada = fs.getDoc(fs.doc(db, "conteudo", "maratona"))
      .then(() => true, (erro) => { if (erro.code === "permission-denied") return false; throw erro; });
    liberada.catch(() => {});
    mostrarPorta("Área restrita", "Verificando o seu acesso…");

    const parar = fs.onSnapshot(acessoRef, async (d) => {
      const status = d.data()?.status;
      if (status === "aprovado") { abrirSite(false); return; }
      if (status === "recusado") {
        esperar("Acesso não aprovado", `O administrador não liberou a conta ${usuario.email}.`);
        return;
      }
      if (status === "pendente") {
        if (d.metadata.hasPendingWrites) return;
        esperar("Pedido enviado",
          `O administrador recebeu o pedido da conta ${usuario.email}. Quando ele for aprovado, o site abre aqui sozinho.`);
        return;
      }
      try {
        if (await liberada) { if (vivo) abrirSite(true); return; }
        if (!vivo || pediu) return;
        pediu = true;
        await fs.setDoc(acessoRef, {
          nome: (usuario.displayName || usuario.email).slice(0, 60),
          email: usuario.email, status: "pendente", pedido: fs.serverTimestamp(),
        });
      } catch {
        if (vivo) erroGeral();
      }
    }, () => {
      // Sem as regras novas não há pedidos: quem já era liberado continua entrando.
      liberada.then((sim) => {
        if (!vivo) return;
        if (sim) abrirSite(null);
        else esperar("Área restrita", "Esta conta não tem acesso.");
      }, () => { if (vivo) erroGeral(); });
    });
    return () => { vivo = false; parar(); sair?.(); };
  }

  auth.onAuthStateChanged(sessao, (usuario) => {
    encerrar();
    encerrar = () => {};
    fechar();
    $("#entrar").hidden = Boolean(usuario);
    $("#trocar").hidden = !usuario;
    avisar("");
    mostrarPorta("Área restrita",
      "Entre com a sua conta Google. No primeiro acesso, o administrador precisa aprovar a sua entrada.");
    if (usuario) encerrar = entrar(usuario);
  });

  $("#entrar").onclick = async () => {
    avisar("");
    try {
      const google = new auth.GoogleAuthProvider();
      google.setCustomParameters({ prompt: "select_account" });
      await auth.signInWithPopup(sessao, google);
    } catch (erro) {
      if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(erro.code)) return;
      avisar(erro.code === "auth/popup-blocked"
        ? "O navegador bloqueou a janela de login. Libere os pop-ups e tente de novo."
        : `Não foi possível entrar (${erro.code}).`);
    }
  };
  for (const botao of document.querySelectorAll(".sair")) {
    botao.onclick = () => auth.signOut(sessao);
  }
}

iniciar().catch(() => avisar("Não foi possível carregar o site. Recarregue a página."));
