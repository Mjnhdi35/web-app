# packages/ui

Shared React components: shadcn and the Tailwind 4 theme. It imports neither Next.js nor the API.

- Add a component with the `shadcn` command, run in this folder (`components.json`). Files in `src/components` are generated copies; change them only for a need of ours.
- Colours and spacing are CSS variables in `src/styles/globals.css`; CSS Modules use the same ones.
- It ships source: an app lists it in `transpilePackages`.

## Our own parts

- `components/box.tsx`: any element through the `render` prop, the slot of Base UI.
- `components/container.tsx`: page width, responsive side space.
- `hooks/`: shared behaviour, the composables of this repository; one hook per file, `use-<name>.ts`. Data fetching stays in the app.

Responsive by default: write the narrow layout first and add `sm:`, `md:`, `lg:`; inside a card prefer container queries (`@container`). Change a copied shadcn component only when a `className` or a wrapper cannot do it, since `add --overwrite` loses the change.
