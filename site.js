const NIVEIS = ["", "Opcional", "Baixa", "Média", "Alta", "Essencial"];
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
  const li = criar("li", f.assistido ? "filme visto" : "filme");
  const info = criar("div", "info");
  info.append(
    criar("h3", "", f.filme),
    criar("p", "motivo", f.motivo),
  );
  const nota = criar("div", "nota");
  const barra = criar("span", "barra");
  barra.setAttribute("aria-hidden", "true");
  for (let i = 1; i <= 5; i++) barra.append(criar("i", i <= f.nota ? "cheio" : ""));
  nota.append(barra, criar("span", "", `${f.nota} · ${NIVEIS[f.nota]}`));
  const status = criar("div", "status");
  status.append(criar("span", "", f.assistido ? "✓ Assistido" : "Falta ver"));
  if (f.notaDela != null) {
    status.append(criar("span", "dela", `Nota dela: ${f.notaDela.toLocaleString("pt-BR")}`));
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
    (status === "todos" || f.assistido === (status === "vistos")));

  lista.replaceChildren();
  for (const fase of new Set(visiveis.map((f) => f.fase))) {
    const daFase = filmes.filter((f) => f.fase === fase);
    const secao = criar("section");
    const titulo = criar("h2", "", `Fase ${fase}`);
    titulo.append(criar("small", "",
      `${daFase.filter((f) => f.assistido).length} de ${daFase.length} assistidos`));
    const ol = criar("ol");
    ol.append(...visiveis.filter((f) => f.fase === fase).map(linha));
    secao.append(titulo, ol);
    lista.append(secao);
  }
  if (!visiveis.length) lista.append(criar("p", "vazio", "Nenhum filme com esses filtros."));
}

function cabecalho(filmes) {
  const vistos = filmes.filter((f) => f.assistido).length;
  const pct = (vistos / filmes.length).toLocaleString("pt-BR",
    { style: "percent", maximumFractionDigits: 1 });
  resumo.replaceChildren(criar("strong", "", vistos),
    ` de ${filmes.length} filmes assistidos (${pct})`);
  document.querySelector("#trilha").append(
    ...filmes.map((f) => criar("i", f.assistido ? "cheio" : "")));
}

fetch("filmes.json", { cache: "no-cache" })
  .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then((filmes) => {
    cabecalho(filmes);
    mostrar(filmes);
    document.querySelector(".filtros").addEventListener("change", () => mostrar(filmes));
  })
  .catch(() => { resumo.textContent = "Não foi possível carregar os filmes. Recarregue a página."; });
