import type { Metadata } from "next";
import { Anton, Archivo, JetBrains_Mono } from "next/font/google";
import "./globals.css";

/**
 * Archivo: grotesca de jornal, desenhada para manchete e para texto denso.
 *
 * Substituiu o IBM Plex. O Plex é competente e foi escolhido por ser desenhado
 * para interface com carga numérica — mas é a fonte padrão de praticamente
 * todo produto de software dos últimos anos, e o painel inteiro estava lendo
 * como template genérico por causa dela.
 *
 * A Archivo resolve isso sem perder nada do que importava: numerais tabulares,
 * desenho fechado que aguenta corpo grande, e caráter editorial — a autoridade
 * é de página de jornal, não de telemetria de SaaS. Num painel que vai ser
 * fotografado e compartilhado, isso não é vaidade: o que a tipografia diz
 * sobre a origem do número conta.
 *
 * Servido pelo `next/font`, que baixa e hospeda os arquivos no build. Nenhuma
 * requisição a terceiros em tempo de execução, o que também é coerente com a
 * regra do projeto de o navegador não consultar serviços externos.
 */
const archivo = Archivo({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--fonte-sans",
  display: "swap",
});

/**
 * JetBrains Mono para todo número.
 *
 * Zero cortado por padrão e dígitos de largura generosa — a coluna continua
 * alinhada quando o valor muda a cada atualização, que é a única razão de
 * haver monoespaçada aqui.
 */
const jetbrains = JetBrains_Mono({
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
 * Fica fora da família do resto de propósito. A Archivo sustenta a leitura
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
    <html lang="pt-BR" className={`${archivo.variable} ${jetbrains.variable} ${anton.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: TEMA_INICIAL }} />
      </head>
      <body className="bg-[var(--fundo)] text-[var(--texto)] antialiased">
        {children}
      </body>
    </html>
  );
}
