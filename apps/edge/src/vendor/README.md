# Vendored libraries (edge Worker)

The edge Worker has **zero npm dependencies on purpose**: several agents deploy it from fresh
checkouts with `deploy/edge/deploy.sh`, which does not run an install. Small, MIT-licensed,
zero-dependency libraries are vendored here verbatim instead.

| Library | Version | Licence | Use |
|---|---|---|---|
| valibot | 1.6.0 (`dist/index.min.mjs` + types) | MIT | write-body validation (`security/bodies.ts`) |
| @leeoniya/ufuzzy | 1.0.19 (`dist/uFuzzy.mjs` + types) | MIT | search relevance re-rank (`catalog/rank.ts`) |

Upgrade: `npm pack <pkg>@<ver>` and copy the same files. Do not edit them.
