import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Painel Eleitoral",
  description:
    "Acompanhamento da apuração com dados oficiais do TSE. Resultado oficial, cálculo e análise permanecem separados.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body className="bg-slate-950 text-slate-200 antialiased">{children}</body>
    </html>
  );
}
