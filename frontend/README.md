This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Testes

Vitest com jsdom e Testing Library.

```bash
npm test          # execução única
npm run test:watch
```

Os testes rodam com o fuso fixado em `America/Sao_Paulo` (`vitest.config.mts`).
Parte do código compara datas pelo relógio local — `MarcaDeHorario` decide se o
registro é de outro dia com `toDateString()` —, então deixar o fuso por conta da
máquina faria o mesmo teste passar na estação de trabalho e falhar na CI.

Cobertura atual: `src/lib/format.ts`, `MarcaDeHorario` (horário e idade do
registro do TSE) e `useVoosDeVotos` (um voo por estado por bloco).

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
