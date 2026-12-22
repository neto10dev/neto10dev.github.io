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

function criar(tag, classe, texto) {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto !== undefined) el.textContent = texto;
  return el;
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
  status.append(criar("span", "", ROTULOS[f.status]));
  if (f.notaDela != null) {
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

function mostrar(filmes) {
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

function cabecalho(filmes) {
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
  document.querySelector("#trilha").append(
    ...filmes.map((f) => criar("i", f.status)));
}

fetch("filmes.json", { cache: "no-cache" })
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((filmes) => {
    cabecalho(filmes);
    mostrar(filmes);
    document.querySelector(".filtros").addEventListener("change", () => mostrar(filmes));
  })
  .catch(() => { resumo.textContent = "Não foi possível carregar os filmes. Recarregue a página."; });
