import { describe, it, expect } from "vitest";
import { addAttribute, flatten, suggest } from "../src/fixes/suggest.js";

const staticScan = {
  scanId: "s1",
  kind: "static",
  files: [
    {
      file: "index.html",
      violations: [
        {
          id: "image-alt",
          help: "Images must have alternative text",
          wcag: ["wcag2a", "wcag111"],
          nodes: [
            {
              target: ["img"],
              html: '<img src="logo.png">',
              line: 12,
              column: 9,
            },
          ],
        },
        {
          id: "color-contrast",
          help: "Contrast",
          wcag: ["wcag2aa", "wcag143"],
          nodes: [
            {
              target: [".faint"],
              html: '<p class="faint">',
              line: 13,
              column: 9,
            },
          ],
        },
      ],
    },
    {
      file: "pages/form.html",
      violations: [
        {
          id: "list",
          help: "Lists must only contain li",
          wcag: ["wcag2a", "wcag131"],
          nodes: [{ target: ["ul"], html: "<ul>", line: 3, column: 1 }],
        },
      ],
    },
  ],
};
const renderedScan = {
  scanId: "r1",
  kind: "rendered",
  url: "http://localhost/",
  violations: [
    {
      id: "button-name",
      help: "Buttons must have discernible text",
      wcag: ["wcag2a", "wcag412"],
      nodes: [{ target: ["#go"], html: '<button id="go">' }],
    },
  ],
};

describe("flatten", () => {
  it("numbers every violation instance in scan order, for both scan kinds", () => {
    expect(
      flatten(staticScan).map((i) => [i.number, i.ruleId, i.file]),
    ).toEqual([
      [1, "image-alt", "index.html"],
      [2, "color-contrast", "index.html"],
      [3, "list", "pages/form.html"],
    ]);
    expect(flatten(renderedScan)[0]).toMatchObject({
      number: 1,
      url: "http://localhost/",
      file: undefined,
    });
  });
});

describe("addAttribute", () => {
  it("adds the attribute right after the tag name", () => {
    expect(addAttribute('<img src="a.png">', "alt", "Logo")).toBe(
      '<img alt="Logo" src="a.png">',
    );
    expect(addAttribute("<Icon size={2} />", "aria-label", 'Say "hi"')).toBe(
      '<Icon aria-label="Say &quot;hi&quot;" size={2} />',
    );
  });

  it("refuses when the attribute exists or there is no start tag", () => {
    expect(addAttribute('<img alt="" src="a.png">', "alt", "x")).toBeNull();
    expect(addAttribute("return <img />", "alt", "x")).toBeNull();
  });
});

describe("suggest", () => {
  const [img, contrast, list] = flatten(staticScan);

  it("proposes an attribute patch whose text the user must approve", () => {
    expect(suggest(img)).toMatchObject({
      type: "code-only",
      after: '<img alt="TODO: describe" src="logo.png">',
      needsText: true,
      autoFixable: true,
      where: "index.html:12:9",
    });
    expect(suggest(img, "Company logo")).toMatchObject({
      after: '<img alt="Company logo" src="logo.png">',
      needsText: false,
    });
  });

  it("marks visible CSS fixes with their design impact and never auto-fixes them", () => {
    expect(suggest(contrast)).toMatchObject({
      type: "visible-css",
      category: "contrast",
      designImpact: "Small shade change",
      autoFixable: false,
    });
  });

  it("falls back to the scan's help text for rules without a patch", () => {
    expect(suggest(list)).toMatchObject({
      type: "code-only",
      how: "Lists must only contain li",
      after: null,
      autoFixable: false,
    });
  });

  it("keeps rendered findings as suggestions only", () => {
    expect(suggest(flatten(renderedScan)[0])).toMatchObject({
      after: '<button aria-label="TODO: describe" id="go">',
      autoFixable: false,
      note: expect.stringMatching(/no source location/),
    });
  });
});
