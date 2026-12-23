// Identifica o projeto; não é senha. Quem pode editar é definido nas regras do Firestore.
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
const lista = document.querySelector("#lista");
const resumo = document.querySelector("#resumo");
const minimo = document.querySelector("#minimo");
const entrar = document.querySelector("#entrar");
const sair = document.querySelector("#sair");
const aviso = document.querySelector("#aviso");

let base = [];       // filmes.json, gerado da planilha
let salvos = {};     // edições feitas no site, por número do filme
let filmes = [];     // base + edições
let gravar = null;   // só existe com alguém logado

function criar(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

function editor(f) {
  const caixa = criar("div", "editor");
  const grupo = criar("div", "notas");
  grupo.setAttribute("role", "group");
  grupo.setAttribute("aria-label", `Nota para ${f.filme}`);
  for (let n = 1; n <= 5; n++) {
    const botao = criar("button", n <= (f.notaDela ?? 0) ? "acesa" : "", "★");
    botao.type = "button";
    botao.dataset.chave = `${f.numero}-${n}`;
    botao.setAttribute("aria-label", `${n} de 5 estrelas`);
    botao.setAttribute("aria-pressed", String(n === f.notaDela));
    // Tocar de novo na mesma nota remove a nota.
    botao.onclick = () => gravar(f, "visto", n === f.notaDela ? null : n);
    grupo.append(botao);
  }
  const select = criar("select");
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
    gravar(f, novo, novo === "visto" ? f.notaDela : null);
  };
  caixa.append(select, grupo);
  return caixa;
}

function linha(f) {
  const li = criar("li", `filme ${f.status}`);
  const info = criar("div", "info");
  info.append(
    criar("h3", "", f.filme),
    criar("p", "motivo", f.motivo),
  );
  const nota = criar("div", "nota");
  const barra = criar("span", "barra");
  barra.setAttribute("aria-hidden", "true");
  for (let i = 1; i <= 5; i++) barra.append(criar("i", i <= f.nota ? "cheio" : ""));
  nota.append(barra, criar("span", "", NIVEIS[f.nota]));
  nota.title = `Importância: ${f.nota} de 5`;
  const status = criar("div", "status");
  if (gravar) {
    status.append(editor(f));
  } else {
    status.append(criar("span", "", ROTULOS[f.status]));
  }
  if (!gravar && f.notaDela != null) {
    const texto = f.notaDela.toLocaleString("pt-BR");
    const estrelas = criar("span", "estrelas", "★★★★★");
    estrelas.style.setProperty("--pct", `${f.notaDela * 20}%`);
    estrelas.setAttribute("role", "img");
    estrelas.setAttribute("aria-label", `Nota dela: ${texto} de 5 estrelas`);
    status.append(estrelas);
  }
  li.append(
    criar("span", "numero", f.numero),
    info,
    criar("span", "data", f.lancamento),
    nota,
    status,
  );
  return li;
}

function mostrar() {
  const status = document.querySelector("[name=status]:checked").value;
  const visiveis = filmes.filter((f) =>
    f.nota >= Number(minimo.value) &&
    FILTROS[status](f));

  lista.replaceChildren();
  for (const fase of new Set(visiveis.map((f) => f.fase))) {
    const daFase = filmes.filter((f) => f.fase === fase);
    const secao = criar("section");
    const titulo = criar("h2", "", `Fase ${fase}`);
    titulo.append(criar("small", "",
      `${daFase.filter(FILTROS.vistos).length} de ${daFase.length} assistidos`));
    const ol = criar("ol");
    ol.append(...visiveis.filter((f) => f.fase === fase).map(linha));
    secao.append(titulo, ol);
    lista.append(secao);
  }
  if (!visiveis.length) lista.append(criar("p", "vazio", "Nenhum filme com esses filtros."));
}

function cabecalho() {
  const vistos = filmes.filter(FILTROS.vistos).length;
  const pulados = filmes.filter(FILTROS.pulados).length;
  const pct = (vistos / filmes.length).toLocaleString("pt-BR",
    { style: "percent", maximumFractionDigits: 1 });
  resumo.replaceChildren(criar("strong", "", vistos),
    ` de ${filmes.length} filmes assistidos (${pct})${pulados ? ` · ${pulados} ${pulados === 1 ? "pulado" : "pulados"}` : ""}`);
  const agora = filmes.filter((f) => f.status === "assistindo").map((f) => f.filme);
  const avisoAgora = document.querySelector("#agora");
  avisoAgora.hidden = !agora.length;
  avisoAgora.replaceChildren("▶ Assistindo agora: ", criar("strong", "", agora.join(", ")));
  document.querySelector("#trilha").replaceChildren(
    ...filmes.map((f) => criar("i", f.status)));
}

function atualizar() {
  const foco = document.activeElement?.dataset?.chave;
  filmes = base.map((f) => {
    const s = salvos[f.numero];
    return s ? { ...f, status: s.status, notaDela: s.nota } : f;
  });
  document.body.classList.toggle("editando", Boolean(gravar));
  cabecalho();
  mostrar();
  if (foco) document.querySelector(`[data-chave="${foco}"]`)?.focus({ preventScroll: true });
}

async function ligarEdicao() {
  const [{ initializeApp }, auth, fs] = await Promise.all(
    ["app", "auth", "firestore"].map((m) => import(`${SDK}firebase-${m}.js`)));
  const app = initializeApp(FIREBASE);
  const sessao = auth.getAuth(app);
  const db = fs.getFirestore(app);

  fs.onSnapshot(fs.collection(db, "filmes"), (docs) => {
    salvos = {};
    docs.forEach((d) => { salvos[d.id] = d.data(); });
    atualizar();
  }, () => { aviso.textContent = "Sem conexão com as notas mais recentes. Recarregue a página."; });

  async function salvar(f, status, nota) {
    aviso.textContent = "Salvando…";
    try {
      await fs.setDoc(fs.doc(db, "filmes", String(f.numero)), { status, nota });
      aviso.textContent = `${f.filme}: salvo`;
    } catch (erro) {
      aviso.textContent = erro.code === "permission-denied"
        ? "Esta conta não tem permissão para editar."
        : `Não foi possível salvar ${f.filme}. Tente de novo.`;
    }
  }

  auth.onAuthStateChanged(sessao, (usuario) => {
    gravar = usuario ? salvar : null;
    entrar.hidden = Boolean(usuario);
    sair.hidden = !usuario;
    aviso.textContent = usuario ? "Toque nas estrelas para dar a nota." : "";
    atualizar();
  });

  entrar.onclick = async () => {
    aviso.textContent = "";
    try {
      await auth.signInWithPopup(sessao, new auth.GoogleAuthProvider());
    } catch (erro) {
      if (["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(erro.code)) return;
      aviso.textContent = erro.code === "auth/popup-blocked"
        ? "O navegador bloqueou a janela de login. Libere os pop-ups e tente de novo."
        : `Não foi possível entrar (${erro.code}).`;
    }
  };
  sair.onclick = () => auth.signOut(sessao);
}

try {
  const resposta = await fetch("filmes.json", { cache: "no-cache" });
  if (!resposta.ok) throw new Error(resposta.status);
  base = await resposta.json();
  atualizar();
  document.querySelector(".filtros").addEventListener("change", mostrar);
  ligarEdicao().catch(() => {
    aviso.textContent = "Não foi possível carregar as notas mais recentes. Recarregue a página.";
  });
} catch {
  resumo.textContent = "Não foi possível carregar os filmes. Recarregue a página.";
}
