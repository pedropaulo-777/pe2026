import type { NextConfig } from "next";

/**
 * O frontend sempre chama `/api/...`.
 *
 * Em produção o Nginx resolve esse prefixo. Sem Nginx, o próprio Next faz o
 * repasse pelo rewrite abaixo. Assim o mesmo build funciona nas duas
 * topologias, e o navegador nunca fala com outra origem — o que elimina CORS
 * e evita expor a porta da API.
 */
const API_INTERNA = process.env.API_INTERNA ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/api/:caminho*",
        destination: `${API_INTERNA}/:caminho*`,
      },
    ];
  },
};

export default nextConfig;
