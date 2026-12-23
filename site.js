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
const PRINCIPAL = "maratona";      // a lista que todo mundo já tem no perfil
const ID_LISTA = /^[A-Za-z0-9]{20}$/;
const ID_ITEM = /^i[a-z0-9]{8}$/;
const MAX_ITENS = 200;
const $ = (seletor) => document.querySelector(seletor);

const vazio = () => ({
  usuario: null, admin: false, pagina: null, edicoes: null, posteres: {}, perfis: {}, abertas: new Set(),
  dei: [],          // quem pode ver a minha lista
  faltaImportar: false,
  acessos: {},      // pedidos de acesso; só o administrador recebe
  faltaRegra: false,
  recebi: [],       // de quem eu posso ver a lista
  minhas: null,     // listas do meu perfil: favorita, fora, editada e as notas de cada uma
  colecoes: {},     // nome e títulos das listas personalizadas; null quando não existe
  faltaListas: false,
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
function acionar(classe, texto, aoClicar) {
  const botao = criar("button", classe, texto);
  botao.type = "button";
  botao.onclick = aoClicar;
  return botao;
}
async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    avisar("Link copiado", true);
    return true;
  } catch {
    return false;
  }
}

/* ---------- Listas ---------- */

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
      .map((i, n) => ({ numero: i.id, ordem: n + 1, filme: String(i.nome) }));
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
  return [...new Set([PRINCIPAL, ...Object.keys(minhas)])].filter((id) => !minhas[id]?.fora)
    .sort((a, b) => quando(b) - quando(a)).map((id) => montarLista(id, fonte));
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
    "Nenhuma lista no seu perfil. Crie uma ou abra o link que alguém enviou.");
  tela.append(secao);
  const fora = Object.keys(estado.minhas).filter((id) => estado.minhas[id].fora).map((id) => montarLista(id, estado));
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

/* ---------- Criar e editar uma lista ---------- */

const novoItem = (nome) => ({
  id: `i${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("")}`, nome,
});

function mostrarEditor() {
  const tela = $("#editor");
  const { nome: pagina, id } = rota();
  const chave = pagina === "nova" ? "nova" : id;
  document.title = pagina === "nova" ? "Criar lista" : "Editar lista";
  const colecao = estado.colecoes[id];
  if (estado.faltaListas) { tela.replaceChildren(criar("h1", "", "Criar lista"), avisoRegras()); return; }
  if (pagina === "editar" && colecao?.dono !== estado.usuario.uid) {
    tela.replaceChildren(criar("p", "nenhum", colecao === undefined && ID_LISTA.test(id)
      ? "Carregando…" : "Só quem criou a lista pode editar."));
    return;
  }
  // Dados novos do Firebase não podem refazer o formulário enquanto a pessoa digita.
  if (estado.editor?.chave === chave && tela.firstChild?.dataset?.editor === chave) return;
  if (estado.editor?.chave !== chave) {
    estado.editor = { chave, nome: colecao?.nome ?? "", descricao: colecao?.descricao ?? "", novos: "",
      itens: montarItens(colecao) };
  }
  const r = estado.editor;

  const form = criar("form", "editor");
  form.dataset.editor = chave;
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
      li.append(criar("span", "ordem", n + 1), campo, mover("↑", n - 1, "Subir"), mover("↓", n + 1, "Descer"), remover);
      return li;
    }));
    if (foco) ol.querySelector(`[data-mover="${foco}"]`)?.focus();
  };
  const juntar = () => {
    r.itens.push(...r.novos.split("\n").map((t) => t.trim().slice(0, 120)).filter(Boolean).map(novoItem));
    r.novos = novos.value = "";
    desenhar();
  };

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
    titulo, ol, rotular("Novos títulos, um por linha", novos, "novos", 20000), adicionar, botoes);
  form.onsubmit = async (e) => {
    e.preventDefault();
    juntar();
    const itens = r.itens.map((i) => ({ id: i.id, nome: i.nome.trim() })).filter((i) => i.nome);
    if (!r.nome.trim()) { avisar("Dê um nome para a lista."); nome.focus(); return; }
    if (!itens.length) { avisar("Adicione pelo menos um título."); novos.focus(); return; }
    if (itens.length > MAX_ITENS) { avisar(`Cada lista pode ter até ${MAX_ITENS} títulos. Esta tem ${itens.length}.`); return; }
    salvar.disabled = true;
    await acoes.salvarLista(pagina === "nova" ? null : id, { nome: r.nome.trim(), descricao: r.descricao.trim(), itens });
    salvar.disabled = false;
  };
  desenhar();
  tela.replaceChildren(form);
}

const montarItens = (colecao) => (colecao?.itens ?? []).filter((i) => i && ID_ITEM.test(i.id))
  .map((i) => ({ id: i.id, nome: String(i.nome) }));

/* ---------- Home ---------- */

function capa(f) {
  const poster = criar("div", "poster");
  const imagem = f.lista === PRINCIPAL && estado.posteres[f.numero];
  if (imagem) {
    const img = criar("img");
    img.src = imagem;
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
  const tela = $("#home");
  const listas = listasDe(estado);
  const todos = listas.flatMap((l) => l.itens);
  const comNota = todos.filter((f) => f.notaDela != null);

  const numeros = criar("p", "numeros");
  const vistos = todos.filter(FILTROS.vistos).length;
  numeros.append(...[
    contar(vistos, "título assistido", "títulos assistidos"),
    ...(comNota.length ? [[criar("strong", "", (comNota.reduce((t, f) => t + f.notaDela, 0) / comNota.length)
      .toLocaleString("pt-BR", { maximumFractionDigits: 1 })), " de nota média"]] : []),
    contar(listas.length, "lista", "listas"),
  ].map((partes) => { const el = criar("span"); el.append(...partes); return el; }));
  tela.replaceChildren(criar("h1", "", `Olá, ${meuPerfil().nome}`), numeros);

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
    destaque.append(capa(proximo), texto);
    tela.append(destaque);
  }

  const colunas = criar("div", "colunas");
  const suas = secaoListas("Suas listas", listas.slice(0, 4), "Nenhuma lista no seu perfil.");
  const links = criar("p", "links");
  links.append(elo("trailer", "Ver todas", "#listas"), elo("trailer", "Criar lista", "#nova"));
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

  const melhores = [...comNota].sort((a, b) => b.notaDela - a.notaDela).slice(0, 6);
  if (!melhores.length) return;
  const secao = criar("section", "amigos");
  const ul = criar("ul", "melhores");
  ul.append(...melhores.map((f) => {
    const li = criar("li");
    const a = elo("", undefined, `#lista/${f.lista}`);
    const estrelas = criar("span", "estrelas");
    estrelas.style.setProperty("--pct", `${f.notaDela * 20}%`);
    estrelas.setAttribute("role", "img");
    estrelas.setAttribute("aria-label", `${formatar(f.notaDela)} de 5 estrelas`);
    a.append(capa(f), criar("strong", "", f.filme), estrelas);
    li.append(a);
    return li;
  }));
  secao.append(criar("h2", "", "Suas melhores notas"), ul);
  tela.append(secao);
}

/* ---------- Página de uma lista ---------- */

function editorNota(f) {
  const linha = criar("div", "linha-nota");
  const grupo = criar("div", "notas");
  const estrelas = criar("span", "estrelas");
  estrelas.style.setProperty("--pct", `${(f.notaDela ?? 0) * 20}%`);
  const valor = criar("span", "valor", f.notaDela == null ? "" : formatar(f.notaDela));
  valor.dataset.vazio = modo !== "meu" ? "Sem nota" : "Dar nota";
  grupo.append(estrelas);
  linha.append(grupo, valor);
  if (modo !== "meu") {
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
    botao.onclick = () => acoes.salvarFilme(f, "visto", n === f.notaDela ? null : n);
    grupo.append(botao);
  }
  return linha;
}

function editorStatus(f) {
  if (modo !== "meu") return criar("p", `status ${f.status}`, ROTULOS[f.status]);
  const select = criar("select", `status ${f.status}`);
  select.dataset.chave = `${f.numero}-status`;
  select.setAttribute("aria-label", `Status de ${f.filme}`);
  for (const [valor, rotulo] of Object.entries(ROTULOS)) {
    select.append(new Option(rotulo, valor, false, valor === f.status));
  }
  select.onchange = () => {
    const novo = select.value;
    if (novo !== "visto" && f.notaDela != null &&
        !confirm(`Isso apaga a nota de ${f.filme}. Continuar?`)) {
      select.value = f.status;
      return;
    }
    acoes.salvarFilme(f, novo, novo === "visto" ? f.notaDela : null);
  };
  return select;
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
  const li = criar("li", `filme ${f.status}${f.lista === PRINCIPAL ? "" : " simples"}`);

  const info = criar("div", "info");
  const dados = criar("p", "dados");
  if (f.nota) {
    const barra = criar("span", "barra");
    barra.setAttribute("aria-hidden", "true");
    for (let i = 1; i <= 5; i++) barra.append(criar("i", i <= f.nota ? "cheio" : ""));
    const importancia = criar("span", "nivel", `Importância ${NIVEIS[f.nota].toLowerCase()}`);
    importancia.prepend(barra);
    dados.append(criar("span", "", `Filme ${f.ordem}`), criar("span", "", f.lancamento), importancia);
  }
  info.append(criar("h3", "", f.filme));
  if (f.sinopse || f.motivo) info.append(sinopse(f));
  if (f.nota) info.append(dados);
  if (f.trailer) info.append(linkTrailer(f));

  li.append(capa(f), info);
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
  const visiveis = filmes.filter((f) => filtro(f) && (!temNivel || modo === "previa" || f.nota >= Number($("#minimo").value)));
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

function mostrarLista() {
  const { visita, minhas, faltaListas, usuario } = estado;
  const { id, sub } = rota();
  const lista = montarLista((visita ? sub : id) ?? PRINCIPAL, visita ?? estado);
  const tenho = lista.id === PRINCIPAL ? !minhas[PRINCIPAL]?.fora : Boolean(minhas[lista.id] && !minhas[lista.id].fora);
  modo = visita ? "visita" : tenho ? "meu" : "previa";
  filmes = lista.itens;
  document.title = lista.nome;

  const principal = lista.id === PRINCIPAL && !visita;
  $("#titulo").hidden = !principal;
  $("#rodape").textContent = lista.id === PRINCIPAL ? estado.pagina.rodape : "";
  $("#pendencia").hidden = !(principal && estado.admin && estado.faltaImportar);
  $("#legenda").textContent =
    `${visita ? `Notas de ${nomeDe(visita.uid)}` : "Suas notas"}: de 1 a 5 estrelas, com meia estrela`;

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
    if (lista.dono) cabeca.append(criar("p", "nenhum", lista.dono === usuario.uid ? "Criada por você" : `Criada por ${nomeDe(lista.dono)}`));
    if (modo === "previa") cabeca.append(criar("p", "nenhum", "Adicione ao seu perfil para marcar o que já assistiu e dar as suas notas."));
    const botoes = criar("div", "acoes-foto");
    if (!faltaListas) {
      if (!tenho) {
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
      botoes.append(copiar);
      if (modo === "meu" && lista.dono === usuario.uid) botoes.append(elo("botao secundario", "Editar lista", `#editar/${lista.id}`));
      if (modo === "meu") {
        botoes.append(acionar("botao secundario", "Tirar do perfil", () => {
          if (confirm(`Tirar ${lista.nome} do seu perfil? As suas notas ficam guardadas.`)) acoes.guardarLista(lista, true);
        }));
      }
    }
    cabeca.append(botoes);
  }
  mostrarResumo();
  mostrarItens();
  ajustarTitulo(true);
}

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

function cartaoPerfil(uid, perfil, meu) {
  const cartao = criar("section", "cartao");
  const dados = criar("div", "quem");
  dados.append(criar(meu ? "h1" : "h3", "", perfil.nome), criar("p", "", (meu ? estado.usuario.email : estado.acessos[uid]?.email) ?? ""));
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
  li.append(avatar(estado.perfis[uid]), criar("strong", "", nomeDe(uid)), acao);
  return li;
}

function linhaVisita(uid) {
  const link = elo("botao secundario", "Visitar", `#amigo/${encodeURIComponent(uid)}`);
  link.setAttribute("aria-label", `Visitar as listas de ${nomeDe(uid)}`);
  return linhaAmigo(uid, link);
}

function mostrarAmigo() {
  const { visita } = estado;
  const topo = criar("div", "visitado");
  const texto = criar("div", "quem");
  texto.append(criar("h1", "", `Listas de ${nomeDe(visita.uid)}`), elo("trailer", "← Lista de amigos", "#amigos"));
  topo.append(avatar(estado.perfis[visita.uid], "grande"), texto);
  const base = `#amigo/${encodeURIComponent(visita.uid)}/`;
  const listas = listasDe(visita);
  const favoritas = listas.filter((l) => l.favorita);
  $("#amigo").replaceChildren(topo, ...(favoritas.length ? [secaoListas("Favoritas", favoritas, "", base)] : []),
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
    texto.append(criar("h2", "", jaTem ? `${quem.nome} já é seu amigo` : `Adicionar ${quem.nome}?`),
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

  const visitar = criar("section", "amigos");
  visitar.append(criar("h2", "", "Quem você pode visitar"));
  if (estado.recebi.length) {
    const ul = criar("ul");
    ul.append(...estado.recebi.map(linhaVisita));
    visitar.append(ul);
  } else {
    visitar.append(criar("p", "nenhum",
      "Ninguém adicionou você ainda. Envie o seu link de amigo, que está em Adicionar amigos."));
  }

  const permitidos = criar("section", "amigos");
  permitidos.append(criar("h2", "", "Quem pode ver as suas listas"));
  if (estado.dei.length) {
    const ul = criar("ul");
    ul.append(...estado.dei.map((uid) => {
      const botao = criar("button", "botao secundario", "Remover");
      botao.type = "button";
      botao.setAttribute("aria-label", `Remover ${nomeDe(uid)}`);
      botao.onclick = () => {
        if (confirm(`${nomeDe(uid)} não poderá mais ver as suas listas. Remover?`)) acoes.removerAmigo(uid);
      };
      return linhaAmigo(uid, botao);
    }));
    permitidos.append(ul);
  } else {
    permitidos.append(criar("p", "nenhum", "Você ainda não adicionou ninguém."));
  }
  $("#amigos").replaceChildren(topo, visitar, permitidos);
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

function mostrarAprovacoes() {
  const { admin, acessos, faltaRegra } = estado;
  const esperando = admin ? pedidos("pendente") : [];
  $("#ir-aprovacoes").hidden = !admin;
  $("#quantos").hidden = !esperando.length;
  $("#quantos").textContent = esperando.length;
  $("#quantos").setAttribute("aria-label", `${esperando.length} esperando`);
  if (esperando.length) document.title = `(${esperando.length}) ${document.title}`;

  // O aviso acompanha o administrador em qualquer página, menos na de aprovações.
  const aviso = $("#chegada");
  aviso.hidden = !esperando.length || rota().nome === "aprovacoes";
  aviso.replaceChildren();
  if (!aviso.hidden) {
    const [uid, { nome, email }] = esperando[0];
    const caixa = criar("div", "largura");
    const texto = criar("p");
    texto.append(criar("strong", "", nome), ` (${email}) quer entrar no site. Aprovar?`);
    caixa.append(texto, botaoAcesso(uid, "aprovado", "Aprovar"),
      botaoAcesso(uid, "recusado", "Recusar", "botao secundario"));
    if (esperando.length > 1) {
      const todos = criar("a", "trailer", `Ver os ${esperando.length} pedidos`);
      todos.href = "#aprovacoes";
      caixa.append(todos);
    }
    // No celular a faixa fica baixa: um botão só, que leva à página onde se aprova ou recusa.
    const ver = criar("a", "botao ver-pedido", esperando.length > 1 ? `Ver ${esperando.length} pedidos` : "Ver pedido");
    ver.href = "#aprovacoes";
    caixa.append(ver);
    aviso.append(caixa);
  }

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
        quem.append(criar("strong", "", nome), criar("p", "", `${email}${quando}`));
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
  tela.replaceChildren(cartaoPerfil(estado.usuario.uid, meuPerfil(), true));
  const listas = listasDe(estado);
  const links = criar("p", "links");
  links.append(elo("trailer", `Ver todas as listas (${listas.length})`, "#listas"), elo("trailer", "Criar lista", "#nova"));
  tela.append(secaoListas("Listas favoritas", listas.filter((l) => l.favorita),
    "Abra uma lista e toque em Favoritar para ela aparecer aqui."),
  secaoListas("Listas mais recentes", listas.slice(0, 3), "Nenhuma lista no seu perfil."), links);
  if (!estado.admin) return;
  const outros = Object.entries(estado.perfis).filter(([uid]) => uid !== estado.usuario.uid);
  tela.append(criar("h2", "", "Outros perfis"));
  if (outros.length) tela.append(...outros.map(([uid, p]) => cartaoPerfil(uid, p, false)));
  else tela.append(criar("p", "nenhum", "Quem entrar no site pela primeira vez aparece aqui."));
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
  editor: ["Criar lista", mostrarEditor], perfil: ["Perfil", mostrarPerfil],
  adicionar: ["Adicionar amigos", mostrarAdicionar], amigos: ["Lista de amigos", mostrarAmigos],
  amigo: ["Amigo", mostrarAmigo], aprovacoes: ["Aprovações", () => {}],
};
const MENU = { listas: "listas", lista: "listas", editor: "listas", adicionar: "comunidade", amigos: "comunidade", amigo: "comunidade" };

function telaAtual() {
  const { nome, sub } = rota();
  if (nome === "amigo") return !estado.visita ? "amigos" : sub ? "lista" : "amigo";
  if (nome === "nova" || nome === "editar") return "editor";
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
  for (const t of Object.keys(TELAS)) $(`#${t}`).hidden = !dentro || t !== tela;
  const ativo = estado.visita ? "comunidade" : MENU[tela] ?? tela;
  for (const el of document.querySelectorAll("[data-tela]")) {
    if (el.dataset.tela === ativo) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  }
  document.title = dentro ? TELAS[tela][0] : "Área restrita";
  return dentro;
}

function atualizar() {
  if (!mostrarTela()) return;
  const foco = document.activeElement?.dataset?.chave;
  const perfil = meuPerfil();
  $("#conta-avatar").replaceChildren(avatar(perfil));
  $("#conta-nome").textContent = $("#conta-nome-menu").textContent = perfil.nome;
  const tela = telaAtual();
  // Só a tela aberta é desenhada; as outras ficam vazias.
  for (const t of Object.keys(TELAS)) if (t !== tela && t !== "lista") $(`#${t}`).replaceChildren();
  if (tela !== "lista") $("#itens").replaceChildren();
  TELAS[tela][1]();
  mostrarAprovacoes();
  if (foco) $(`[data-chave="${foco}"]`)?.focus({ preventScroll: true });
}

function fechar() {
  estado = vazio();
  acoes = {};
  filmes = [];
  larguraTitulo = 0;
  for (const id of ["titulo", "resumo", "trilha", "agora", "itens", "rodape", "cabeca", "home", "listas", "editor", "perfil",
    "adicionar", "amigos", "amigo", "aprovacoes", "chegada", "conta-avatar", "conta-nome", "conta-nome-menu"]) $(`#${id}`).replaceChildren();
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
  atualizar();
  scrollTo(0, 0);
});
// Tocar em Home quando já se está nela volta ao topo.
for (const link of document.querySelectorAll('#topo a[href="#home"]')) {
  link.addEventListener("click", () => scrollTo({ top: 0 }));
}
$(".filtros").addEventListener("change", mostrarItens);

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

  function abrir(usuario) {
    const meu = estado = { ...vazio(), usuario };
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
        lote.set(perfilRef, { nome, email: "", foto: atualSalvo?.foto ?? "" });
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

    async function salvarFilme(f, status, nota) {
      const agora = fs.serverTimestamp();
      const salvo = f.lista === PRINCIPAL
        ? fs.setDoc(fs.doc(db, "listas", usuario.uid, "filmes", String(f.numero)), { status, nota })
        : mudarMinha(f.lista, { marcas: { [f.numero]: { status, nota } }, ultima: f.numero, editada: agora });
      // A data só ordena as listas: se falhar, a nota continua salva.
      if (f.lista === PRINCIPAL && !meu.faltaListas) mudarMinha(PRINCIPAL, { editada: agora }).catch(() => {});
      await gravar(salvo, `${f.filme}: salvo`, `Não foi possível salvar ${f.filme}.`);
    }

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
          () => { if (atual() && meu.visita === visita) sairDaVisita(); }),
        fs.onSnapshot(fs.collection(db, "listas", uid, "minhas"), receber("minhas"), () => receber("minhas")(null)),
      ];
      pararVisita = () => partes.forEach((p) => p());
    }

    function sairDaVisita() {
      visitar(null);
      location.hash = "#amigos";
      atualizar();
      avisar("Você não tem acesso a essas listas. A pessoa precisa adicionar você.");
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

    acoes = {
      decidir: (uid, status) => gravar(
        fs.updateDoc(fs.doc(db, "acessos", uid), { status }),
        `${meu.acessos[uid].nome} ${status === "aprovado" ? "já pode entrar no site" : "não tem acesso ao site"}`,
        "Não foi possível registrar a decisão."),
      salvarFilme,
      salvarLista,
      acompanhar,
      favoritar: (l, favorita) => gravar(mudarMinha(l.id, { favorita }),
        favorita ? `${l.nome} agora é favorita` : `${l.nome} saiu das favoritas`, "Não foi possível mudar a favorita."),
      guardarLista: (l, fora) => gravar(mudarMinha(l.id, fora ? { fora } : { fora, editada: fs.serverTimestamp() }),
        fora ? `${l.nome} saiu do seu perfil` : `${l.nome} está no seu perfil`, "Não foi possível mudar o seu perfil."),
      salvarFoto: (uid, foto) => gravar(
        (uid === usuario.uid ? garantirPerfil() : Promise.resolve())
          .then(() => fs.updateDoc(fs.doc(db, "perfis", uid), { foto })),
        foto ? "Foto salva" : "Foto removida", "Não foi possível salvar a foto."),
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
      fs.onSnapshot(fs.collection(db, "perfis"), (docs) => {
        meu.perfis = porId(docs);
        limparEmails();
        atualizar();
      }, () => {}),
      ...[["dei", "dono", "amigo"], ["recebi", "amigo", "dono"]].map(([onde, eu, outro]) =>
        fs.onSnapshot(fs.query(fs.collection(db, "amizades"), fs.where(eu, "==", usuario.uid)), (docs) => {
          meu[onde] = Object.values(porId(docs)).map((d) => d[outro]);
          if (onde === "recebi" && meu.visita && !meu.recebi.includes(meu.visita.uid)) sairDaVisita();
          else atualizar();
        }, () => {})),
    );
    for (const parte of ["posteres-1", "posteres-2"]) {
      extra(fs.getDoc(fs.doc(db, "conteudo", parte)), (d) => {
        if (d.exists()) Object.assign(meu.posteres, d.data().imagens);
        else meu.faltaImportar = true;
      });
    }
    // Só o administrador consegue ler este endereço.
    extra(fs.getDoc(fs.doc(db, "admin", "painel")), () => {
      meu.admin = true;
      limparEmails();
      assinaturas.push(fs.onSnapshot(fs.collection(db, "acessos"), (docs) => {
        meu.acessos = porId(docs);
        atualizar();
      }, () => { meu.faltaRegra = true; atualizar(); }));
    });
    garantirPerfil().catch(() => {});
    visitar(visitaNoEndereco());
    return () => { parar(); pararVisita(); };
  }

  // Decide se a conta entra, espera a aprovação ou fica de fora. Quem manda é a regra do Firestore.
  function entrar(usuario) {
    const acessoRef = fs.doc(db, "acessos", usuario.uid);
    let vivo = true;
    let pediu = false;
    let sair = null;
    const abrirSite = () => { if (!sair) sair = abrir(usuario); };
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
      if (status === "aprovado") { abrirSite(); return; }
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
        if (await liberada) { if (vivo) abrirSite(); return; }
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
        if (sim) abrirSite();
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
