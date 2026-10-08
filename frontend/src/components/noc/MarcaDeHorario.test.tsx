import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarcaDeHorario } from "./MarcaDeHorario";

/**
 * Os três trechos do selo, lidos pela estrutura: rótulo, horário e idade.
 *
 * `idade` vem `undefined` quando o componente decide não publicar a medida —
 * o que é diferente de publicar "0s", e é justamente a distinção que estes
 * testes precisam enxergar.
 */
function selo() {
  const raiz = screen.getByTitle(/Horário que o TSE atribuiu/);
  const trechos = Array.from(raiz.querySelectorAll("span")).map(
    (s) => s.textContent ?? "",
  );
  return {
    raiz,
    rotulo: trechos[0],
    horario: trechos[1],
    idade: trechos[2],
    /** O alerta de dado velho é pintado com a paleta `--aviso-*`. */
    emAlerta: raiz.style.background === "var(--aviso-fundo)",
  };
}

beforeEach(() => {
  // O selo mede a idade contra `Date.now()` e revalida a cada segundo. Sem
  // relógio controlado, a idade esperada mudaria entre a renderização e a
  // asserção.
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MarcaDeHorario — data", () => {
  it("mostra só a hora quando o registro é do dia corrente", () => {
    vi.setSystemTime(new Date("2026-10-08T15:00:00Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-08T14:59:30Z"
        intervaloEsperadoS={30}
      />,
    );

    const s = selo();
    expect(s.rotulo).toBe("REGISTRO TSE");
    expect(s.horario).toBe("11:59:30");
    expect(s.idade).toBe("30s");
  });

  it("mostra data e hora quando o registro é de outro dia", () => {
    // Caso real: o 1º turno foi totalizado dias antes. Só "11:59:30" num painel
    // que repinta sozinho se leria como "hoje às 11:59".
    vi.setSystemTime(new Date("2026-10-11T15:00:00Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-08T14:59:30Z"
        intervaloEsperadoS={30}
        final
      />,
    );

    expect(selo().horario).toBe("08/10, 11:59:30");
  });
});

describe("MarcaDeHorario — idade", () => {
  it("omite a idade quando o registro é datado no futuro", () => {
    // Ambiente de ensaio: os registros são datados 25/10/2026, a noite de
    // apuração simulada, e não têm relação com o relógio de agora. A idade
    // simplesmente não existe — aparar para "0s" afirmaria dado fresco num
    // ensaio que pode estar parado há horas.
    vi.setSystemTime(new Date("2026-10-08T12:00:00Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-25T23:30:05Z"
        intervaloEsperadoS={30}
      />,
    );

    const s = selo();
    expect(s.horario).toBe("25/10, 20:30:05");
    expect(s.idade).toBeUndefined();
    // Nenhuma medida de idade sai na tela, nem aparada, nem negativa.
    expect(s.raiz.textContent).toBe("REGISTRO TSE25/10, 20:30:05");
    expect(s.emAlerta).toBe(false);
  });

  it("não publica idade quando não há horário de totalização", () => {
    vi.setSystemTime(new Date("2026-10-08T12:00:00Z"));

    render(<MarcaDeHorario totalizadoEm={null} intervaloEsperadoS={30} />);

    const s = selo();
    expect(s.horario).toBe("—");
    expect(s.idade).toBeUndefined();
    expect(s.emAlerta).toBe(false);
  });

  it("escreve a idade em minutos e em horas conforme cresce", () => {
    vi.setSystemTime(new Date("2026-10-08T15:00:00Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-08T12:34:00Z"
        intervaloEsperadoS={30}
        final
      />,
    );

    // 2h26min. O formato compacto mantém os minutos em duas casas.
    expect(selo().idade).toBe("2h26");
  });
});

describe("MarcaDeHorario — alerta de dado velho", () => {
  it("alerta quando a idade passa de três vezes a cadência esperada", () => {
    // Cadência de 30s ⇒ limiar de 90s. 91s está acima.
    vi.setSystemTime(new Date("2026-10-08T15:01:31Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-08T15:00:00Z"
        intervaloEsperadoS={30}
      />,
    );

    const s = selo();
    expect(s.emAlerta).toBe(true);
    expect(s.raiz.style.borderColor).toBe("var(--aviso-borda)");
    expect(s.raiz.style.color).toBe("var(--aviso-texto)");
    expect(s.idade).toBe("há 1min");
  });

  it("não alerta exatamente no limiar", () => {
    // 90s não é "maior que 90s". O limiar é derivado da cadência configurada,
    // e a comparação é estrita.
    vi.setSystemTime(new Date("2026-10-08T15:01:30Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-08T15:00:00Z"
        intervaloEsperadoS={30}
      />,
    );

    const s = selo();
    expect(s.emAlerta).toBe(false);
    expect(s.raiz.style.background).toBe("var(--cartao-interno)");
    // Sem alerta não há prefixo "há ".
    expect(s.idade).toBe("1min");
  });

  it("acompanha a cadência configurada, sem limiar cravado", () => {
    // Cadência de 120s ⇒ limiar de 360s. Os mesmos 91s de antes não alertam.
    vi.setSystemTime(new Date("2026-10-08T15:01:31Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-08T15:00:00Z"
        intervaloEsperadoS={120}
      />,
    );

    expect(selo().emAlerta).toBe(false);
  });

  it("nunca alerta com a apuração encerrada, por velho que seja o registro", () => {
    // Num pleito concluído o último registro é legitimamente antigo, e fica
    // mais antigo a cada dia. Pintar isso de amarelo faria do estado normal um
    // alarme permanente.
    vi.setSystemTime(new Date("2026-10-08T15:00:00Z"));

    render(
      <MarcaDeHorario
        totalizadoEm="2026-10-05T15:00:00Z"
        intervaloEsperadoS={30}
        final
      />,
    );

    const s = selo();
    expect(s.emAlerta).toBe(false);
    expect(s.raiz.style.background).toBe("var(--cartao-interno)");
    expect(s.raiz.style.borderColor).toBe("var(--borda)");
    // A idade continua visível — três dias —, só não é tratada como anomalia.
    expect(s.idade).toBe("72h00");
  });
});
