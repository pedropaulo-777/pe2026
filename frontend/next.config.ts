import type { NextConfig } from "next";

/**
 * O frontend sempre chama `/api/...` (oficial) ou `/api-sim/...` (ensaio).
 *
 * Em produção o Nginx resolve `/api/`. Sem Nginx, e sempre no caso de
 * `/api-sim/`, o próprio Next faz o repasse pelos rewrites abaixo. Assim o
 * mesmo build funciona nas duas topologias, o navegador nunca fala com outra
 * origem — o que elimina CORS — e nenhuma porta de API precisa ser aberta na
 * UFW.
 *
 * As duas APIs apontam para schemas distintos do mesmo banco: `public` para o
 * dado oficial do TSE e `ensaio` para o dado sintético. A separação é de
 * armazenamento, não só de rótulo.
 */
const API_OFICIAL = process.env.API_OFICIAL ?? "http://127.0.0.1:8000";
const API_SIMULADO = process.env.API_SIMULADO ?? "http://127.0.0.1:8001";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      { source: "/api/:caminho*", destination: `${API_OFICIAL}/:caminho*` },
      { source: "/api-sim/:caminho*", destination: `${API_SIMULADO}/:caminho*` },
    ];
  },
};

export default nextConfig;
