# packages/fields

Field definition to input kind, typed value and display text, for forms (design 0008, section 4). No React and no HTTP; it takes its types from `@web-app/sdk`.

The rules mirror `valueSchema` and `fits` in `packages/core/src/schema`, and `outsideBounds` in `bounds.ts`. Change them together. It imports no core or adapter (lint).
