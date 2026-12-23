"""Junta as notícias de cinema e séries dos feeds abertos e grava noticias.json.

Só guarda título, imagem, horário e link: a matéria é lida no site original.
"""
import html, json, re, sys, unicodedata, urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit

# nome, domínio, feed, categorias aceitas (None = todas), categorias recusadas
FONTES = [
    ("CinePOP", "cinepop.com.br", "https://cinepop.com.br/feed/", None, {"musica", "noticias sobre musicas"}),
    ("Legião dos Heróis", "legiaodosherois.com.br", "https://www.legiaodosherois.com.br/feed", {"filmes", "series", "noticias"}, {"games", "listas"}),
    ("Papelpop", "papelpop.com", "https://www.papelpop.com/feed/", {"cinema", "tv", "series", "streaming"}, {"musica"}),
    ("Observatório do Cinema", "observatoriodocinema.com.br", "https://observatoriodocinema.com.br/feed/", None, {"listas", "indicacoes"}),
]
RECUSADOS = re.compile(r"\bfinal explicado\b|\bexplicado:|^\d+ (filmes|series)\b")
HEROIS = re.compile(r"\b(marvel|mcu|vingador(es)?|avengers|homem de ferro|capitao america|thor|hulk|viuva negra|pantera negra|homem[- ]aranha|"
                    r"spider[- ]man|guardioes da galaxia|doutor estranho|doutor destino|doomsday|wolverine|deadpool|x-men|quarteto fantastico|loki|"
                    r"wandavision|feiticeira escarlate|demolidor|justiceiro|thunderbolts|thanos|homem-formiga|gaviao arqueiro|cavaleiro da lua|"
                    r"shang-chi|eternos|kevin feige|guerras secretas|venom|"
                    r"dc studios|dcu|james gunn|batman|superman|supergirl|coringa|arlequina|mulher[- ]maravilha|liga da justica|lanternas? verdes?|lanterns|"
                    r"aquaman|the flash|shazam|pacificador|peacemaker|esquadrao suicida|cara-de-barro|clayface|super-herois?)\b")
VAZIAS = set("a o as os um uma de da do das dos e em no na nos nas para pra por com sem que se ao aos sobre como mais novo nova novos novas "
             "filme filmes serie series confira assista veja ganha trailer the of and".split())
QUANTAS = 12


def simples(texto):
    return "".join(c for c in unicodedata.normalize("NFD", texto) if not unicodedata.combining(c)).lower()


def limpo(texto):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>", "", html.unescape(texto or ""))).strip()


def do_site(url, dominio):
    """Só aceita endereço https do próprio site da notícia."""
    try:
        partes = urlsplit(url.strip())
        host = partes.hostname or ""
    except ValueError:
        return None
    return url.strip() if partes.scheme == "https" and (host == dominio or host.endswith("." + dominio)) else None


def imagem(item):
    """A primeira imagem da matéria, que é a capa. As seguintes costumam ser de outro assunto."""
    candidatas = [el.get("url") for el in item.iter() if el.tag.endswith(("}content", "}thumbnail", "enclosure"))]
    for campo in ("description", "{http://purl.org/rss/1.0/modules/content/}encoded"):
        candidatas += re.findall(r'<img[^>]*?\ssrc="([^"]+)"', item.findtext(campo) or "")
    for url in candidatas:
        # O feed da Legião às vezes traz um pedaço a mais no endereço, e a imagem não abre.
        url = html.unescape(url or "").strip().replace("legiaodosherois.com.br/fnoop/", "legiaodosherois.com.br/")
        if url.startswith("https://") and not url.startswith("https://s.w.org/"):  # s.w.org: só emojis
            return url
    return None


def ler(fonte):
    nome, dominio, feed, aceitas, recusadas = fonte
    pedido = urllib.request.Request(feed, headers={"User-Agent": "Mozilla/5.0 (compatible; leitor-rss)"})
    try:
        with urllib.request.urlopen(pedido, timeout=20) as r:
            itens = ET.fromstring(r.read(5_000_000)).iter("item")
        saida = []
        for item in itens:
            titulo = limpo(item.findtext("title"))
            link = do_site(item.findtext("link") or "", dominio)
            categorias = {simples(limpo(c.text)) for c in item.findall("category")}
            if not titulo or not link or RECUSADOS.search(simples(titulo)):
                continue
            if categorias & recusadas or (aceitas and not categorias & aceitas):
                continue
            quando = parsedate_to_datetime(item.findtext("pubDate"))
            saida.append({"titulo": titulo[:200], "link": link, "fonte": nome, "imagem": imagem(item), "quando": quando,
                          "herois": bool(HEROIS.search(simples(titulo) + " | " + " | ".join(categorias)))})
        print(f"{nome}: {len(saida)}")
        return saida
    except Exception as erro:  # um site fora do ar não derruba os outros
        print(f"{nome}: falhou ({type(erro).__name__}: {erro})")
        return []


def palavras(titulo):
    return {p for p in re.findall(r"[a-z0-9]+", simples(titulo)) if p not in VAZIAS and (len(p) > 2 or p.isdigit())}


def mesmo_assunto(a, b):
    comuns = len(a & b)
    return comuns >= 2 and comuns / max(1, min(len(a), len(b))) >= 0.4


def escolher(noticias, agora):
    for limite in (24, 72):
        recentes = [n for n in noticias if timedelta(0) - timedelta(hours=1) <= agora - n["quando"] <= timedelta(hours=limite)]
        if len(recentes) >= QUANTAS:
            break
    grupos = []
    for n in sorted(recentes, key=lambda n: n["quando"], reverse=True):
        chave = palavras(n["titulo"])
        grupo = next((g for g in grupos if mesmo_assunto(g["chave"], chave)), None)
        if grupo:
            grupo["itens"].append(n)
        else:
            grupos.append({"chave": chave, "itens": [n]})
    for g in grupos:
        g["fontes"] = len({n["fonte"] for n in g["itens"]})
        # Fica a matéria mais nova que tenha imagem.
        g["capa"] = next((n for n in g["itens"] if n["imagem"]), g["itens"][0])
        g["capa"]["herois"] = any(n["herois"] for n in g["itens"])
    # Assunto em mais sites primeiro; depois, o mais novo.
    grupos.sort(key=lambda g: (g["fontes"], g["capa"]["quando"]), reverse=True)
    # Metade de reserva para quem esconde as de heróis.
    livres = [g for g in grupos if not g["capa"]["herois"]][:QUANTAS]
    ids = {id(g) for g in livres} | {id(g) for g in grupos[:QUANTAS]}
    return [{**g["capa"], "quando": g["capa"]["quando"].astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "sites": g["fontes"]}
            for g in grupos if id(g) in ids]


if __name__ == "__main__":
    with ThreadPoolExecutor() as grupo:
        todas = [n for lista in grupo.map(ler, FONTES) for n in lista]
    agora = datetime.now(timezone.utc)
    noticias = escolher(todas, agora)
    if not noticias:
        sys.exit("Nenhuma notícia: o arquivo anterior continua valendo.")
    with open(sys.argv[1], "w", encoding="utf-8") as f:
        json.dump({"atualizado": agora.strftime("%Y-%m-%dT%H:%M:%SZ"), "noticias": noticias}, f, ensure_ascii=False, indent=1)
    print(f"{len(noticias)} escolhidas")
