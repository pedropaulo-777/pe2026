import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Fuso fixado antes de os workers subirem.
 *
 * O painel é lido em horário de Brasília e parte do código compara datas pelo
 * relógio local — `MarcaDeHorario` decide se o registro é de outro dia com
 * `toDateString()`, que é local por definição. Deixar o fuso por conta da
 * máquina faria o mesmo teste passar aqui e falhar na CI.
 */
process.env.TZ = "America/Sao_Paulo";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
