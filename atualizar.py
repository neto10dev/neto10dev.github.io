"""Lê a planilha da maratona (na pasta acima) e gera filmes.json para o site.

Uso: python atualizar.py
Requer: pip install openpyxl
"""
import hashlib
import json
import re
import sys
from pathlib import Path

import openpyxl

PASTA = Path(__file__).resolve().parent
PLANILHA = PASTA.parent / "Ordem do MCU pro meu amorzin.xlsx"
COLUNAS = ["#", "Filme", "Lançamento (EUA)", "Fase", "Nota (1-5)",
           "Importância", "Assistiu?", "Por quê", "Nota dela (1-5)"]

STATUS = {"Sim": "visto", "Não": "falta", "Assistindo": "assistindo", "Pulou": "pulado"}


def ler_filmes(caminho):
    aba = openpyxl.load_workbook(caminho, read_only=True)["Filmes MCU"]
    linhas = aba.iter_rows(min_row=4, max_col=9, values_only=True)
    if list(next(linhas)) != COLUNAS:
        sys.exit("As colunas da planilha mudaram; nada foi gerado.")

    filmes = []
    for numero, filme, lancamento, fase, nota, _, assistiu, motivo, nota_dela in linhas:
        if numero is None:
            break
        if nota not in (1, 2, 3, 4, 5):
            sys.exit(f"Nota inválida em '{filme}': {nota!r}")
        if assistiu not in STATUS:
            sys.exit(f"'Assistiu?' inválido em '{filme}': {assistiu!r}")
        if nota_dela is not None and not (
                isinstance(nota_dela, (int, float)) and 1 <= nota_dela <= 5):
            sys.exit(f"Nota dela inválida em '{filme}': {nota_dela!r}")
        # Filme com nota dela já foi assistido, mesmo que a coluna diga outra coisa.
        status = "visto" if nota_dela is not None else STATUS[assistiu]
        filmes.append({
            "numero": numero, "filme": filme, "lancamento": str(lancamento),
            "fase": fase, "nota": nota, "status": status,
            "motivo": motivo or "", "notaDela": nota_dela,
        })
    if not filmes:
        sys.exit("Nenhum filme encontrado; nada foi gerado.")
    return filmes


def versionar_arquivos():
    """Muda o endereço de site.js e style.css quando eles mudam, evitando cache antigo."""
    pagina = PASTA / "index.html"
    html = pagina.read_text(encoding="utf-8")
    for nome in ("site.js", "style.css"):
        texto = (PASTA / nome).read_text(encoding="utf-8")
        versao = hashlib.sha256(texto.encode()).hexdigest()[:8]
        html, trocas = re.subn(rf'"{re.escape(nome)}(\?v=\w+)?"', f'"{nome}?v={versao}"', html)
        if trocas != 1:
            sys.exit(f"Referência a {nome} não encontrada em index.html.")
    pagina.write_text(html, encoding="utf-8")


if __name__ == "__main__":
    filmes = ler_filmes(PLANILHA)
    (PASTA / "filmes.json").write_text(
        json.dumps(filmes, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    versionar_arquivos()
    vistos = sum(f["status"] == "visto" for f in filmes)
    print(f"{len(filmes)} filmes, {vistos} assistidos")
