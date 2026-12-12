/** Contrôles du pre-commit, limités aux fichiers indexés. */
const config = {
  "*.{ts,mts,js,mjs}": ["eslint --fix --max-warnings=0", "prettier --write"],
  "*.{json,md,yml,yaml,prisma}": "prettier --write --ignore-unknown",
};

export default config;
