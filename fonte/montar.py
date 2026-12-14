"""Junta pagina.html + motor em um arquivo só: ../VectorIA.html e ../app/pagina.html"""
import base64, json, re
from pathlib import Path
A = Path(__file__).parent
motor = re.sub(r"^export \{.*$|^export default .*$", "", (A/"vtracer.js").read_text("utf8"), flags=re.M)
motor = motor.replace("export function", "function").replace("import.meta.url", "''")
js = json.dumps(motor + "\n" + (A/"trabalho.js").read_text("utf8"), ensure_ascii=False).replace("</", "<\\/")
h = (A/"pagina.html").read_text("utf8")
h = h.replace("%%WASM%%", base64.b64encode((A/"vtracer.wasm").read_bytes()).decode()).replace("%%TRABALHO%%", js)
(A.parent/"VectorIA.html").write_text(h, "utf8")
(A.parent/"app"/"pagina.html").write_text(h, "utf8")
# atualiza também o app já gerado: basta fechar e abrir de novo
pronto = A.parent/"dist"/"VectorIA-win32-x64"/"resources"/"app"
if pronto.exists(): (pronto/"pagina.html").write_text(h, "utf8")
print("ok", len(h)//1024, "KB")
