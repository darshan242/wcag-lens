import { AxeBuilder } from "@axe-core/playwright";
import { parse, rgb, wcagContrast, formatHex } from "culori";
import type { Page } from "playwright";

export type ContrastLevel = "AA" | "AAA";

/** WCAG 1.4.3 (AA) and 1.4.6 (AAA) minimum ratios; large text is 18pt, or 14pt bold. */
export const required = (level: ContrastLevel, large: boolean) =>
  level === "AAA" ? (large ? 4.5 : 7) : large ? 3 : 4.5;

// WCAG says never round up: 4.499:1 fails 4.5:1, so truncate for display.
const show = (ratio: number) => Math.floor(ratio * 100) / 100;

/** Contrast of two CSS colours. A see-through foreground is blended onto the background first. */
export function contrastOfColors(
  fg: string,
  bg: string,
  level: ContrastLevel,
  large = false,
) {
  const f = rgb(parse(fg));
  const b = rgb(parse(bg));
  if (!f) throw new Error(`Not a CSS colour: "${fg}"`);
  if (!b) throw new Error(`Not a CSS colour: "${bg}"`);
  if ((b.alpha ?? 1) < 1)
    throw new Error(
      "Background is see-through; its real colour depends on what is behind it. Use selector mode on the page instead.",
    );
  const a = f.alpha ?? 1;
  const blended = {
    mode: "rgb" as const,
    r: f.r * a + b.r * (1 - a),
    g: f.g * a + b.g * (1 - a),
    b: f.b * a + b.b * (1 - a),
  };
  const ratio = wcagContrast(blended, b);
  const need = required(level, large);
  return {
    fg: formatHex(blended),
    bg: formatHex(b),
    ratio: show(ratio),
    required: need,
    pass: ratio >= need,
    level,
    large,
  };
}

type ContrastData = {
  fgColor?: string;
  bgColor?: string;
  contrastRatio?: number;
  expectedContrastRatio?: string;
  fontSize?: string;
  fontWeight?: string;
};

/**
 * Contrast of the text inside `selector` on a loaded page, measured by axe from computed
 * styles. Elements axe cannot measure (text over images, gradients) come back as "manual".
 */
export async function contrastOnPage(
  page: Page,
  selector: string,
  level: ContrastLevel,
) {
  // Always measure with the AA rule: axe's AAA rule skips text that already fails AA and returns no data for it.
  const r = await new AxeBuilder({ page })
    .withRules(["color-contrast"])
    .include(selector)
    .analyze();
  const elements = [...r.violations, ...r.passes, ...r.incomplete].flatMap(
    (item) =>
      item.nodes.map((n) => {
        const d = (n.any[0]?.data ?? {}) as ContrastData;
        const base = {
          target: n.target.map(String),
          fg: d.fgColor ?? null,
          bg: d.bgColor ?? null,
          fontSize: d.fontSize ?? null,
          fontWeight: d.fontWeight ?? null,
        };
        if (
          d.contrastRatio == null ||
          !d.expectedContrastRatio ||
          r.incomplete.includes(item)
        )
          return {
            ...base,
            ratio: null,
            required: null,
            status: "manual" as const,
          };
        const need = required(level, d.expectedContrastRatio === "3:1"); // axe asks 3:1 only of large text
        return {
          ...base,
          ratio: d.contrastRatio,
          required: need,
          status:
            d.contrastRatio >= need ? ("pass" as const) : ("fail" as const),
        };
      }),
  );
  return { selector, level, elements };
}
