"use client";

import { useEffect, useRef, useState } from "react";
import { API_URL, api, type ResultadoAbrangencia, type StatusColeta } from "@/lib/api";

type Estado = {
  resultado: ResultadoAbrangencia | null;
  status: StatusColeta | null;
  conectado: boolean;
  erro: string | null;
};

/**
 * Resultado nacional ao vivo.
 *
 * Usa SSE como canal principal e mantém uma consulta periódica ao `/status`
 * para que a tela saiba distinguir "o TSE não publicou nada novo" de "a coleta
 * parou" — a ausência de evento, sozinha, não diferencia os dois.
 */
export function useNacional(): Estado {
  const [resultado, setResultado] = useState<ResultadoAbrangencia | null>(null);
  const [status, setStatus] = useState<StatusColeta | null>(null);
  const [conectado, setConectado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const fonte = useRef<EventSource | null>(null);

  useEffect(() => {
    let vivo = true;

    api
      .nacional()
      .then((r) => vivo && setResultado(r))
      .catch((e) => vivo && setErro(String(e)));

    const es = new EventSource(`${API_URL}/oficial/stream`);
    fonte.current = es;

    es.addEventListener("open", () => vivo && setConectado(true));
    es.addEventListener("nacional", (evento) => {
      if (!vivo) return;
      try {
        setResultado(JSON.parse((evento as MessageEvent).data));
        setErro(null);
      } catch (e) {
        setErro(String(e));
      }
    });
    es.addEventListener("error", () => vivo && setConectado(false));

    const consultarStatus = () =>
      api
        .status()
        .then((s) => vivo && setStatus(s))
        .catch(() => undefined);

    consultarStatus();
    const timer = setInterval(consultarStatus, 10_000);

    return () => {
      vivo = false;
      clearInterval(timer);
      es.close();
    };
  }, []);

  return { resultado, status, conectado, erro };
}
