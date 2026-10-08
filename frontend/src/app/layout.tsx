import type { Metadata } from "next";
import "./globals.css";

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
    <html lang="pt-BR">
      <head>
        <script dangerouslySetInnerHTML={{ __html: TEMA_INICIAL }} />
      </head>
      <body className="bg-[var(--fundo)] text-[var(--texto)] antialiased">
        {children}
      </body>
    </html>
  );
}
