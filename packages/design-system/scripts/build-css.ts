/**
 * Generates css/tokens.css and css/tailwind.css from src/tokens.ts.
 * Run with `npm run css` (Node 22.18+ runs TypeScript directly).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { colors, fonts, radius, shadow, type ColorScheme } from '../src/tokens.ts';

const out = fileURLToPath(new URL('../css/', import.meta.url));
const HEADER = '/* Generated from src/tokens.ts by scripts/build-css.ts. Do not edit; run `npm run css`. */\n';

const vars = (scheme: ColorScheme) =>
  [
    ...Object.entries(colors[scheme]).map(([k, v]) => `  --${k}: ${v};`),
    ...Object.entries(shadow[scheme]).map(([k, v]) => `  --wt-shadow-${k}: ${v};`),
  ].join('\n');

const tokens = `${HEADER}
/*
 * Widgetstools design tokens as CSS variables. Light by default; add the \`dark\` class to <html>
 * (or any element) for dark. The color names match shadcn/ui, so shadcn components work unchanged.
 */
/* \`light\` forces light inside a dark page, e.g. one panel. */
:root,
.light {
  color-scheme: light;
  --radius: ${radius.base};
  --radius-pill: ${radius.full};
  --wt-font-sans: ${fonts.sans};
  --wt-font-mono: ${fonts.mono};
${vars('light')}
}

.dark {
  color-scheme: dark;
${vars('dark')}
}
`;

const radii = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl'];

const tailwind = `${HEADER}
/*
 * Tailwind v4 + shadcn/ui setup. In your app's main CSS file:
 *
 *   @import "tailwindcss";
 *   @import "@widgetstools/design-system/fonts.css";
 *   @import "@widgetstools/design-system/tailwind.css";
 */
@import './tokens.css';

@custom-variant dark (&:is(.dark *));

@theme inline {
${Object.keys(colors.light)
  .map((k) => `  --color-${k}: var(--${k});`)
  .join('\n')}

  --font-sans: var(--wt-font-sans);
  --font-mono: var(--wt-font-mono);

  /* Every rounded-* utility is 2px. rounded-full (avatars, pills, switches) stays round. */
${radii.map((k) => `  --radius-${k}: var(--radius);`).join('\n')}

  --shadow-sm: var(--wt-shadow-sm);
  --shadow-md: var(--wt-shadow-md);
  --shadow-lg: var(--wt-shadow-lg);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground font-sans antialiased;
  }
}
`;

mkdirSync(out, { recursive: true });
writeFileSync(out + 'tokens.css', tokens);
writeFileSync(out + 'tailwind.css', tailwind);
console.log('wrote css/tokens.css and css/tailwind.css');
