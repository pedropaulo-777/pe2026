/**
 * Tailwind v4 via PostCSS.
 *
 * O scaffold trouxe apenas `@tailwindcss/turbopack`, que atua no `next dev`
 * (Turbopack) mas nao no `next build` deste projeto, gerado com --no-turbopack.
 * O resultado era estilo em desenvolvimento e HTML sem CSS em producao.
 */
export default {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};
