import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge, type ClassNameValue } from "tailwind-merge";

/**
 * Stone type scale (index.css @theme) registered as font-size classes.
 * Without this, tailwind-merge reads text-row/text-body/… as text
 * *colors* and silently drops them whenever cn() also carries a text
 * color — the exact drift that forced text-[length:var(--text-*)]
 * workarounds. Precision sweep 2026-12-31.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        { text: ["badge", "caption", "meta-sm", "body", "row", "body-lg", "title", "page"] },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs) as ClassNameValue);
}

export function formatCurrency(amount: number, options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    ...options
  }).format(amount);
}
