import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Repetido aqui porque o worker não necessariamente herda a definição do
// arquivo de configuração. O Node reconfigura o fuso ao receber `TZ`.
process.env.TZ = "America/Sao_Paulo";

// A limpeza automática da Testing Library só se registra quando os globais do
// Vitest estão ligados. Aqui os testes importam `describe`/`it` explicitamente,
// então o desmonte entre casos é feito à mão — sem isso, o segundo `render` de
// um arquivo encontra o DOM do primeiro ainda montado.
afterEach(() => {
  cleanup();
});
