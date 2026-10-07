"use client";

import { useEffect, useMemo, useState } from "react";
import {
  criarApi,
  type Ambiente,
  type ResultadoAbrangencia,
  type ResumoUf,
  type StatusColeta,
} from "@/lib/api";

type Estado = {
  resultado: ResultadoAbrangencia | null;
  ufs: Map<string, ResumoUf>;
  status: StatusColeta | null;
  conectado: boolean;
  /** Ambiente respondeu, mas ainda não existe dado para este pleito. */
  semDados: boolean;
  erro: string | null;
};

/**
 * Estado ao vivo de um ambiente.
 *
 * SSE é o canal principal; a consulta periódica ao `/status` existe para que a
 * tela saiba distinguir "o TSE não publicou nada novo" de "a coleta parou" — a
 * ausência de evento, sozinha, não diferencia os dois.
 *
 * HTTP 404 no nacional significa pleito sem dado ainda (o caso do 2º turno
 * antes de 25/10), e é tratado como estado de espera, não como erro.
 */
export function useNacional(ambiente: Ambiente): Estado {
  const api = useMemo(() => criarApi(ambiente), [ambiente]);

  const [resultado, setResultado] = useState<ResultadoAbrangencia | null>(null);
  const [ufs, setUfs] = useState<Map<string, ResumoUf>>(new Map());
  const [status, setStatus] = useState<StatusColeta | null>(null);
  const [conectado, setConectado] = useState(false);
  const [semDados, setSemDados] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;

    setResultado(null);
    setUfs(new Map());
    setSemDados(false);
    setErro(null);
    setConectado(false);

    const carregarNacional = () =>
      api
        .nacional()
        .then((r) => {
          if (!vivo) return;
          setResultado(r);
          setSemDados(false);
          setErro(null);
        })
        .catch((e) => {
          if (!vivo) return;
          if (String(e.message) === "404") setSemDados(true);
          else setErro(String(e));
        });

    const carregarUfs = () =>
      api
        .ufs()
        .then((lista) => {
          if (!vivo) return;
          setUfs(new Map(lista.map((u) => [u.uf.toUpperCase(), u])));
        })
        .catch(() => undefined);

    const carregarStatus = () =>
      api
        .status()
        .then((s) => vivo && setStatus(s))
        .catch(() => undefined);

    carregarNacional();
    carregarUfs();
    carregarStatus();

    const es = new EventSource(api.streamUrl());
    es.addEventListener("open", () => vivo && setConectado(true));
    es.addEventListener("nacional", (evento) => {
      if (!vivo) return;
      try {
        setResultado(JSON.parse((evento as MessageEvent).data));
        setSemDados(false);
        carregarUfs();
      } catch {
        /* evento malformado não derruba a tela */
      }
    });
    es.addEventListener("error", () => vivo && setConectado(false));

    // Rede de segurança: se o SSE cair sem disparar `error`, a consulta
    // periódica mantém a tela viva. Enquanto não houver dado, ela também é o
    // que detecta o início da divulgação.
    const t = setInterval(() => {
      carregarStatus();
      carregarNacional();
      carregarUfs();
    }, 10_000);

    return () => {
      vivo = false;
      clearInterval(t);
      es.close();
    };
  }, [api]);

  return { resultado, ufs, status, conectado, semDados, erro };
}
