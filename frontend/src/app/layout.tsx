import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, IBM_Plex_Serif } from "next/font/google";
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
 * Serifada, usada em um lugar só: o selo de eleito.
 *
 * Serifa lê como documento — diploma, ata, proclamação —, que é exatamente o
 * registro do único momento em que o painel afirma um desfecho. Em caixa alta
 * ela também fica mais nítida que a monoespaçada, que é desenhada para
 * largura fixa em coluna de número e não para uma palavra solta sobre ouro.
 *
 * Do mesmo IBM Plex do resto: muda o registro, não a tipografia.
 */
const plexSerif = IBM_Plex_Serif({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--fonte-serif",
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
    <html lang="pt-BR" className={`${plexSans.variable} ${plexMono.variable} ${plexSerif.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TEMA_INICIAL }} />
      </head>
      <body className="bg-[var(--fundo)] text-[var(--texto)] antialiased">
        {children}
      </body>
    </html>
  );
}
