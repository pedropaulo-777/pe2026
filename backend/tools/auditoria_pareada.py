"""Roda a bateria pareada sobre os municipios reais dos dois turnos."""
import sys
sys.path.insert(0, "/home/pp/pe2026/backend/src")

from collections import Counter

from sqlalchemy import text

from painel.analise import pareado
from painel.db.session import session_scope

FINALISTAS = ("13", "22")
ALVO = "13"

Q = """
select uf, codigo, nome, eleicao, turno, eleitorado, comparecimento,
       votos_validos, por_candidato
from municipio_resultados
where cargo = 1 and eleicao in (6257, 6258)
"""

with session_scope() as s:
    linhas = list(s.execute(text(Q)))

por_chave = {}
for l in linhas:
    por_chave.setdefault((l.uf, l.codigo), {})[l.turno] = l

unidades = []
faltando = Counter()
for (uf, codigo), t in por_chave.items():
    if 1 not in t or 2 not in t:
        faltando["so_um_turno"] += 1
        continue
    a, b = t[1], t[2]
    f1 = {n: int((a.por_candidato or {}).get(n, 0)) for n in FINALISTAS}
    f2 = {n: int((b.por_candidato or {}).get(n, 0)) for n in FINALISTAS}
    unidades.append(
        pareado.Unidade(
            uf=uf, codigo=codigo, nome=b.nome,
            aptos_1=a.eleitorado, aptos_2=b.eleitorado,
            comparecimento_1=a.comparecimento, comparecimento_2=b.comparecimento,
            validos_1=a.votos_validos, validos_2=b.votos_validos,
            finalistas_1=f1, finalistas_2=f2,
        )
    )

print(f"municipios nos DOIS turnos : {len(unidades):,}")
print(f"presentes em so um turno   : {faltando['so_um_turno']:,}")
uteis = [u for u in unidades if u.utilizavel]
print(f"utilizaveis (>= 200 validos): {len(uteis):,}")

print("\n" + "=" * 72)
print("1. ELEITORADO -- o mesmo corpo vota nos dois turnos")
print("=" * 72)
el = pareado.divergencia_de_eleitorado(unidades)
print(f"municipios com variacao acima de {pareado.TOLERANCIA_ELEITORADO*100:.0f}%: {len(el)}")
print(Counter(a.classe for a in el))
for a in sorted(el, key=lambda x: -x.score)[:12]:
    print(f"   [{a.classe:19}] {a.uf} {a.nome[:28]:28} {a.explicacao}")

print("\n" + "=" * 72)
print("2. DESLOCAMENTO DO VOTO -- comparado dentro da propria UF")
print("=" * 72)
d = pareado.deslocamento(unidades, ALVO, por_uf=True)
print(f"achados: {len(d)}  de {len(uteis):,} municipios utilizaveis")
print(Counter(a.classe for a in d))
print(Counter(a.uf for a in d).most_common(8))
for a in sorted(d, key=lambda x: -x.score)[:12]:
    print(f"   [{a.classe:19}] z={a.score:5.1f} {a.uf} {a.nome[:24]:24} "
          f"{a.parametros['delta_pontos']:+6.1f}pp  validos2={a.parametros['validos_2']:,}")

print("\n" + "=" * 72)
print("3. CORRELACAO PAREADA -- comparecimento x deslocamento")
print("=" * 72)
r, n = pareado.correlacao_pareada(unidades, ALVO)
print(f"r = {r:+.4f}   (n = {n:,} municipios)   esperado: perto de 0")

print("\n" + "=" * 72)
print("4. PESO DOS ACHADOS")
print("=" * 72)
p = pareado.peso_dos_achados(uteis, d, ALVO)
for k, v in p.items():
    print(f"   {k:28} {v:,}" if isinstance(v, int) else f"   {k:28} {v}")

# Distribuicao do deslocamento, para contexto
import statistics
deltas = [u.delta_fatia(ALVO) * 100 for u in uteis]
dc = [u.delta_comparecimento() * 100 for u in uteis]
print("\n" + "=" * 72)
print("DISTRIBUICAO (pontos percentuais)")
print("=" * 72)
qs = statistics.quantiles(deltas, n=20)
print(f"   deslocamento do {ALVO}: mediana {statistics.median(deltas):+.2f}  "
      f"p5 {qs[0]:+.2f}  p95 {qs[-1]:+.2f}  min {min(deltas):+.2f}  max {max(deltas):+.2f}")
qc = statistics.quantiles(dc, n=20)
print(f"   comparecimento      : mediana {statistics.median(dc):+.2f}  "
      f"p5 {qc[0]:+.2f}  p95 {qc[-1]:+.2f}  min {min(dc):+.2f}  max {max(dc):+.2f}")
