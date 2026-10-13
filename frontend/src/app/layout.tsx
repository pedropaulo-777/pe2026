import type { Metadata } from "next";
import { Anton, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

/**
 * Tipografia do IBM Design Language, citado no awesome-design.
 *
 * O IBM Plex foi desenhado para interface com carga numérica alta, e é a parte
 * do Carbon que transfere direto para este painel. Antes a tela usava a sans e
 * o monospace padrão do navegador — Consolas ou Courier, dependendo da máquina
 * — e era isso que deixava o acabamento aquém do resto.
 *
 * Servido pelo `next/font`, que baixa e hospeda os arquivos no build. Nenhuma
 * requisição a terceiros em tempo de execução, o que também é coerente com a
 * regra do projeto de o navegador não consultar serviços externos.
 */
const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--fonte-sans",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--fonte-mono",
  display: "swap",
});

/**
 * Condensada pesada, usada em dois lugares: o selo ELEITO e a aba VENCEDOR.
 *
 * Haste grossa e contraforma mínima, com o espaçamento bem aberto. Apertada
 * ela pareceria amassada; aberta, a palavra vira um bloco que se lê de longe,
 * que é a distância de onde este painel é olhado.
 *
 * Fica fora da família do resto de propósito. O IBM Plex sustenta a leitura
 * contínua da noite inteira — números, rótulos, nomes — e tem acabamento
 * neutro por isso mesmo. O desfecho é o único momento em que o painel afirma
 * algo definitivo, e sai da voz corrente para dizê-lo.
 *
 * Só em caixa alta: é um desenho de titulagem e não tem minúsculas de verdade.
 */
const anton = Anton({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--fonte-selo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Painel Eleitoral",
  description:
    "Acompanhamento da apuração com dados oficiais do TSE. Resultado oficial, cálculo e análise permanecem separados.",
};

/**
 * Aplica o tema salvo antes da primeira pintura.
 *
 * Sem isto a página nasce escura e salta para clara no primeiro efeito do
 * React, produzindo uma piscada a cada carregamento.
 */
const TEMA_INICIAL = `
try {
  var t = localStorage.getItem("painel-tema");
  if (t === "claro") document.documentElement.dataset.tema = "claro";
} catch (e) {}
`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${plexSans.variable} ${plexMono.variable} ${anton.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TEMA_INICIAL }} />
      </head>
      <body className="bg-[var(--fundo)] text-[var(--texto)] antialiased">
        {children}
      </body>
    </html>
  );
}
