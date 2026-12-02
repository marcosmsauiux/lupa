import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // A vitrine e o aplicativo são HTML preservado, servido pelo servidor com
      // os estilos e as imagens que vieram no arquivo original. Exigir
      // next/image e next/font aqui obrigaria a reescrever esse HTML, que é
      // justamente o que a arquitetura evita.
      "@next/next/no-img-element": "off",
      "@next/next/no-page-custom-font": "off",
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
