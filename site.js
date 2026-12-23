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
const $ = (seletor) => document.querySelector(seletor);

const vazio = () => ({
  usuario: null, admin: false, pagina: null, edicoes: null, posteres: {}, perfis: {}, abertas: new Set(),
  dei: [],          // quem pode ver a minha lista
  faltaImportar: false,
  acessos: {},      // pedidos de acesso; só o administrador recebe
  faltaRegra: false,
  recebi: [],       // de quem eu posso ver a lista
  visita: null,     // { uid, edicoes } quando estou na lista de um amigo
  rascunho: { nome: null, amigo: "" },
});
let estado = vazio();
let acoes = {};      // gravações no Firestore, definidas após o login
let filmes = [];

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

/* ---------- Home ---------- */

function editorNota(f) {
  const linha = criar("div", "linha-nota");
  const grupo = criar("div", "notas");
  const estrelas = criar("span", "estrelas");
  estrelas.style.setProperty("--pct", `${(f.notaDela ?? 0) * 20}%`);
  const valor = criar("span", "valor", f.notaDela == null ? "" : formatar(f.notaDela));
  valor.dataset.vazio = estado.visita ? "Sem nota" : "Dar nota";
  grupo.append(estrelas);
  linha.append(grupo, valor);
  if (estado.visita) {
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
  if (estado.visita) return criar("p", `status ${f.status}`, ROTULOS[f.status]);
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
  const li = criar("li", `filme ${f.status}`);

  const poster = criar("div", "poster");
  if (estado.posteres[f.numero]) {
    const img = criar("img");
    img.src = estado.posteres[f.numero];
    img.alt = `Pôster de ${f.filme}`;
    poster.append(img);
  } else {
    poster.append(criar("span", "", f.numero));
  }

  const info = criar("div", "info");
  const dados = criar("p", "dados");
  const barra = criar("span", "barra");
  barra.setAttribute("aria-hidden", "true");
  for (let i = 1; i <= 5; i++) barra.append(criar("i", i <= f.nota ? "cheio" : ""));
  const importancia = criar("span", "nivel", `Importância ${NIVEIS[f.nota].toLowerCase()}`);
  importancia.prepend(barra);
  dados.append(criar("span", "", `Filme ${f.numero}`), criar("span", "", f.lancamento), importancia);
  info.append(criar("h3", "", f.filme), sinopse(f), dados);
  if (f.trailer) {
    const link = criar("a", "trailer", "▶ Ver trailer");
    link.href = `https://www.youtube.com/watch?v=${encodeURIComponent(f.trailer)}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", `Ver trailer de ${f.filme} no YouTube`);
    info.append(link);
  }

  const controles = criar("div", "controles");
  controles.append(editorStatus(f), editorNota(f));
  li.append(poster, info, controles);
  return li;
}

function mostrarLista() {
  const filtro = FILTROS[$("[name=status]:checked").value];
  const visiveis = filmes.filter((f) => f.nota >= Number($("#minimo").value) && filtro(f));
  const lista = $("#lista");
  lista.replaceChildren();
  for (const fase of new Set(visiveis.map((f) => f.fase))) {
    const daFase = filmes.filter((f) => f.fase === fase);
    const secao = criar("section");
    const titulo = criar("h2", "", `Fase ${fase}`);
    titulo.append(criar("small", "",
      `${daFase.filter(FILTROS.vistos).length} de ${daFase.length} assistidos`));
    const ol = criar("ol");
    ol.append(...visiveis.filter((f) => f.fase === fase).map(item));
    secao.append(titulo, ol);
    lista.append(secao);
  }
  if (!visiveis.length) lista.append(criar("p", "nenhum", "Nenhum filme com esses filtros."));
}

function mostrarResumo() {
  const vistos = filmes.filter(FILTROS.vistos).length;
  const pulados = filmes.filter(FILTROS.pulados).length;
  const pct = (vistos / filmes.length).toLocaleString("pt-BR",
    { style: "percent", maximumFractionDigits: 1 });
  const textoPulados = pulados ? ` · ${pulados} ${pulados === 1 ? "pulado" : "pulados"}` : "";
  $("#resumo").replaceChildren(criar("strong", "", vistos),
    ` de ${filmes.length} filmes assistidos (${pct})${textoPulados}`);
  const agora = filmes.filter((f) => f.status === "assistindo").map((f) => f.filme);
  $("#agora").hidden = !agora.length;
  $("#agora").replaceChildren("▶ Assistindo agora: ", criar("strong", "", agora.join(", ")));
  $("#trilha").replaceChildren(...filmes.map((f) => criar("i", f.status)));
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
    dados.append(criar("p", "", "✓ Já pode ver a sua lista"));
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
      criar("p", "", jaTem ? "Essa pessoa já pode ver a sua lista." : "Essa pessoa vai poder ver os seus filmes e notas, sem mudar nada."));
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
    criar("p", "nenhum", "Quem você adiciona passa a ver os seus filmes e notas, sem poder mudar nada."),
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
    try {
      await navigator.clipboard.writeText(link.value);
      avisar("Link copiado", true);
    } catch {
      link.focus();
      avisar("Não foi possível copiar sozinho. O link está selecionado: copie manualmente.");
    }
  };
  campo.append(link, copiar);
  porLink.append(criar("h2", "", "Seu link de amigo"),
    criar("p", "nenhum", "Envie para alguém adicionar você. Quando a pessoa aceitar, você poderá visitar a lista dela."),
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
  visitar.append(criar("h2", "", "Listas que você pode visitar"));
  if (estado.recebi.length) {
    const ul = criar("ul");
    ul.append(...estado.recebi.map((uid) => {
      const link = criar("a", "botao", "Visitar");
      link.href = `#amigo/${encodeURIComponent(uid)}`;
      link.setAttribute("aria-label", `Visitar a lista de ${nomeDe(uid)}`);
      return linhaAmigo(uid, link);
    }));
    visitar.append(ul);
  } else {
    visitar.append(criar("p", "nenhum",
      "Ninguém adicionou você ainda. Envie o seu link de amigo, que está em Adicionar amigos."));
  }

  const permitidos = criar("section", "amigos");
  permitidos.append(criar("h2", "", "Quem pode ver a sua lista"));
  if (estado.dei.length) {
    const ul = criar("ul");
    ul.append(...estado.dei.map((uid) => {
      const botao = criar("button", "botao secundario", "Remover");
      botao.type = "button";
      botao.setAttribute("aria-label", `Remover ${nomeDe(uid)}`);
      botao.onclick = () => {
        if (confirm(`${nomeDe(uid)} não poderá mais ver a sua lista. Remover?`)) acoes.removerAmigo(uid);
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
  if (!estado.admin) return;
  const outros = Object.entries(estado.perfis).filter(([uid]) => uid !== estado.usuario.uid);
  tela.append(criar("h2", "", "Outros perfis"));
  if (outros.length) tela.append(...outros.map(([uid, p]) => cartaoPerfil(uid, p, false)));
  else tela.append(criar("p", "nenhum", "Quem entrar no site pela primeira vez aparece aqui."));
}

/* ---------- Telas ---------- */

function rota() {
  const [nome, id] = location.hash.slice(1).split("/");
  let uid = null;
  try { uid = id ? decodeURIComponent(id) : null; } catch { /* endereço malformado */ }
  return { nome, id: uid };
}
const visitaNoEndereco = () => (rota().nome === "amigo" ? rota().id : null);

function mostrarVisitado() {
  const { visita } = estado;
  $("#titulo").hidden = Boolean(visita);
  $("#visitado").hidden = !visita;
  $("#legenda").textContent =
    `${visita ? `Notas de ${nomeDe(visita.uid)}` : "Suas notas"}: de 1 a 5 estrelas, com meia estrela`;
  $("#visitado").replaceChildren();
  if (!visita) return;
  const texto = criar("div", "quem");
  const voltar = criar("a", "trailer", "← Voltar para a minha lista");
  voltar.href = "#home";
  texto.append(criar("h1", "", `Lista de ${nomeDe(visita.uid)}`), voltar);
  $("#visitado").append(avatar(estado.perfis[visita.uid], "grande"), texto);
}

function mostrarTela() {
  const dentro = Boolean(estado.usuario && estado.pagina && estado.edicoes &&
    (!estado.visita || estado.visita.edicoes));
  const { nome } = rota();
  const tela = ["perfil", "adicionar", "amigos"].includes(nome) || (nome === "aprovacoes" && estado.admin)
    ? nome : "home";
  document.body.classList.toggle("dentro", dentro);
  $("#topo").hidden = !dentro;
  $("#porta").hidden = dentro;
  for (const t of ["home", "perfil", "adicionar", "amigos", "aprovacoes"]) $(`#${t}`).hidden = !dentro || t !== tela;
  const ativo = ["adicionar", "amigos", "amigo"].includes(nome) ? "comunidade" : tela;
  for (const el of document.querySelectorAll("[data-tela]")) {
    if (el.dataset.tela === ativo) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  }
  document.title = !dentro ? "Área restrita" : { perfil: "Perfil", adicionar: "Adicionar amigos", amigos: "Lista de amigos", aprovacoes: "Aprovações" }[tela] ?? "Maratona";
  return dentro;
}

function atualizar() {
  if (!mostrarTela()) return;
  const foco = document.activeElement?.dataset?.chave;
  const marcas = (estado.visita ?? estado).edicoes;
  filmes = estado.pagina.filmes.map((f) => {
    const m = marcas[f.numero];
    return { ...f, status: m?.status ?? "falta", notaDela: m?.nota ?? null };
  });
  const perfil = meuPerfil();
  $("#conta-avatar").replaceChildren(avatar(perfil));
  $("#conta-nome").textContent = $("#conta-nome-menu").textContent = perfil.nome;
  $("#rodape").textContent = estado.pagina.rodape;
  $("#pendencia").hidden = !(estado.admin && estado.faltaImportar);
  mostrarVisitado();
  mostrarResumo();
  mostrarLista();
  mostrarPerfil();
  mostrarAdicionar();
  mostrarAmigos();
  mostrarAprovacoes();
  ajustarTitulo(true);
  if (foco) $(`[data-chave="${foco}"]`)?.focus({ preventScroll: true });
}

function fechar() {
  estado = vazio();
  acoes = {};
  filmes = [];
  larguraTitulo = 0;
  for (const id of ["titulo", "resumo", "trilha", "agora", "lista", "rodape", "perfil",
    "adicionar", "amigos", "aprovacoes", "chegada", "visitado", "conta-avatar", "conta-nome", "conta-nome-menu"]) $(`#${id}`).replaceChildren();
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
  atualizar();
  scrollTo(0, 0);
});
// Tocar em Home quando já se está nela volta ao topo.
for (const link of document.querySelectorAll('#topo a[href="#home"]')) {
  link.addEventListener("click", () => scrollTo({ top: 0 }));
}
$(".filtros").addEventListener("change", mostrarLista);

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
    } catch (erro) {
      avisar(erro instanceof Aviso ? erro.message : erro.code === "permission-denied" ? `${falha} Permissão negada pelo Firebase.` : `${falha} Tente de novo.`);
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
        if (meu.dei.includes(uid)) throw new Aviso(`${nomeDe(uid)} já pode ver a sua lista.`);
        await fs.setDoc(fs.doc(db, "amizades", `${usuario.uid}_${uid}`), { dono: usuario.uid, amigo: uid });
        meu.rascunho.amigo = "";
      })(), `${texto} já pode ver a sua lista`, "Não foi possível adicionar.");
      if (atual()) atualizar();
    }

    const adicionarUid = (uid) => gravar(
      fs.setDoc(fs.doc(db, "amizades", `${usuario.uid}_${uid}`), { dono: usuario.uid, amigo: uid }),
      `${nomeDe(uid)} já pode ver a sua lista`, "Não foi possível adicionar.");

    let pararVisita = () => {};
    function visitar(uid) {
      if (uid === (meu.visita?.uid ?? null)) return;
      pararVisita();
      pararVisita = () => {};
      meu.visita = null;
      if (!uid || uid === usuario.uid) return;
      const visita = meu.visita = { uid, edicoes: null };
      avisar("Carregando…");
      pararVisita = fs.onSnapshot(fs.collection(db, "listas", uid, "filmes"), (docs) => {
        if (!atual() || meu.visita !== visita) return;
        if (!visita.edicoes) avisar("");
        visita.edicoes = porId(docs);
        atualizar();
      }, () => { if (atual() && meu.visita === visita) sairDaVisita(); });
    }

    function sairDaVisita() {
      visitar(null);
      location.hash = "#amigos";
      atualizar();
      avisar("Você não tem acesso a essa lista. A pessoa precisa adicionar você.");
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
      salvarFilme: (f, status, nota) => gravar(
        fs.setDoc(fs.doc(db, "listas", usuario.uid, "filmes", String(f.numero)), { status, nota }),
        `${f.filme}: salvo`, `Não foi possível salvar ${f.filme}.`),
      salvarFoto: (uid, foto) => gravar(
        (uid === usuario.uid ? garantirPerfil() : Promise.resolve())
          .then(() => fs.updateDoc(fs.doc(db, "perfis", uid), { foto })),
        foto ? "Foto salva" : "Foto removida", "Não foi possível salvar a foto."),
      trocarNome,
      adicionarAmigo,
      adicionarUid,
      removerAmigo: (uid) => gravar(
        fs.deleteDoc(fs.doc(db, "amizades", `${usuario.uid}_${uid}`)),
        `${nomeDe(uid)} não vê mais a sua lista`, "Não foi possível remover."),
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
