import type { Page } from "@playwright/test";
import { test, expect, scrollThrough, waitForReady, waitForHeroIntro, waitForScrollIdle } from "./fixtures";
import { site, experience, projects } from "../lib/content";

const desktopOnly = (info: { project: { name: string } }) => test.skip(info.project.name !== "desktop", "desktop only");
const mobileOnly = (info: { project: { name: string } }) => test.skip(info.project.name !== "mobile", "mobile only");

test.describe("keyboard walk", () => {
  test("every Tab stop is visible and in the viewport; hero, projects and contact are all reachable", async ({ page }, info) => {
    desktopOnly(info);
    test.setTimeout(240_000);
    await page.goto("/");
    await waitForReady(page);
    await waitForHeroIntro(page);

    const thumbSel = '#projects ul[aria-label$="images"] button';
    const daedalus = projects.find((p) => /daedalus/i.test(p.name));
    const sections = new Set<string>();
    const contactHref = new Set<string>();
    let thumbs = 0;
    let summaries = 0;
    let daedalusRepo = false;
    const problems: string[] = [];

    for (let i = 0; i < 120 && problems.length < 6; i++) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(
        ({ first, thumbSel }) => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body || el === document.documentElement) return { done: true as const };
          if (first) el.setAttribute("data-kw-first", "");
          else if (el.hasAttribute("data-kw-first")) return { done: true as const };
          const a = el as HTMLAnchorElement;
          return {
            done: false as const,
            label: `${el.tagName.toLowerCase()} ${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40)}`,
            section: el.closest("section")?.id ?? (el.closest("header") ? "header" : ""),
            thumb: el.matches(thumbSel),
            summary: el.tagName === "SUMMARY",
            href: el.tagName === "A" ? a.href : "",
          };
        },
        { first: i === 0, thumbSel },
      );
      if (stop.done) break;
      if (stop.section) sections.add(stop.section);
      if (stop.thumb) thumbs++;
      if (stop.summary) summaries++;
      if (stop.section === "contact" && stop.href) contactHref.add(stop.href);
      if (daedalus?.repo && stop.href.replace(/\/$/, "") === daedalus.repo) daedalusRepo = true;

      try {
        await expect
          .poll(
            () =>
              page.evaluate(() => {
                const el = document.activeElement as HTMLElement;
                const cs = getComputedStyle(el);
                let opacity = 1;
                for (let n: HTMLElement | null = el; n; n = n.parentElement) opacity *= parseFloat(getComputedStyle(n).opacity);
                const r = el.getBoundingClientRect();
                const bad: string[] = [];
                if (cs.visibility !== "visible") bad.push(`visibility ${cs.visibility}`);
                if (opacity <= 0.9) bad.push(`opacity ${opacity.toFixed(2)}`);
                const inView = r.width > 0 && r.height > 0 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
                if (!inView) bad.push(`outside viewport (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`);
                return bad.join(", ");
              }),
            { timeout: 1_500 },
          )
          .toBe("");
      } catch {
        problems.push(`Tab ${i + 1}: ${stop.label} (#${stop.section}) not visible/in viewport`);
      }
    }

    expect(problems, "focused elements that are hidden or off-screen").toEqual([]);
    expect([...sections], "sections visited").toEqual(expect.arrayContaining(["top", "projects", "contact"]));
    expect(thumbs, "gallery thumbnails focused").toBeGreaterThanOrEqual(1);
    if ((await page.locator("#projects summary").count()) > 0) expect(summaries, "<summary> focused").toBeGreaterThanOrEqual(1);
    expect(daedalus?.repo, "Daedalus has a repo link in content").toBeTruthy();
    expect(daedalusRepo, "Daedalus GitHub link focused").toBe(true);
    const contactLinks = await page.locator("#contact ul a").evaluateAll((els) => els.map((e) => (e as HTMLAnchorElement).href));
    expect(contactLinks.length).toBe(4);
    expect([...contactHref].sort(), "all contact links focused").toEqual([...contactLinks].sort());
  });
});

test.describe("pinned experience accessibility", () => {
  test("all role titles are in the accessibility tree at once", async ({ page }, info) => {
    desktopOnly(info);
    await page.goto("/");
    await waitForReady(page);
    await page.locator("#experience").scrollIntoViewIfNeeded();
    await waitForScrollIdle(page);
    const section = page.locator("#experience");
    await expect(section.getByRole("article")).toHaveCount(experience.length);
    for (const role of experience) {
      await expect(section.getByRole("heading", { name: role.title, exact: true }), role.title).toHaveCount(1);
    }
  });
});

test.describe("mobile menu", () => {
  test("focus stays in the menu, scroll is locked, Escape restores focus, a link navigates and closes", async ({ page }, info) => {
    mobileOnly(info);
    await page.goto("/");
    await waitForReady(page);
    await waitForHeroIntro(page);
    const toggle = page.locator("header button[aria-controls]");
    const menu = page.locator("#mobile-menu");

    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => !!document.activeElement?.closest("header"));
      expect(inside, `Tab ${i + 1} stays inside the header/menu`).toBe(true);
    }

    const y0 = await page.evaluate(() => window.scrollY);
    await page.mouse.move(195, 500);
    await page.mouse.wheel(0, 600);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
    expect(await page.evaluate(() => window.scrollY), "page does not scroll behind the open menu").toBe(y0);

    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();

    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(menu.getByRole("link", { name: "Experience" })).toBeVisible();
    await menu.getByRole("link", { name: "Experience" }).click();
    await expect
      .poll(() => page.evaluate(() => document.getElementById("experience")!.getBoundingClientRect().top < window.innerHeight * 0.5), { timeout: 15_000 })
      .toBe(true);
    await expect(menu).toHaveAttribute("aria-hidden", "true");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("header", () => {
  test("keyboard focus on a nav link brings a hidden header fully into view", async ({ page }, info) => {
    desktopOnly(info);
    await page.goto("/");
    await waitForReady(page);
    await page.mouse.move(700, 450);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 500);
    await waitForScrollIdle(page);
    const headerBox = () => page.evaluate(() => document.querySelector("header")!.getBoundingClientRect().toJSON());
    await expect.poll(async () => (await headerBox()).bottom, { message: "header hides on scroll down" }).toBeLessThanOrEqual(1);

    // Enter the header at the logo without scrolling, then Tab onto a nav link with the keyboard.
    // (Moving focus from the page body would scroll the page up, which reveals the header by itself.)
    await page.evaluate(() => document.querySelector<HTMLElement>("header a[href='#top']")!.focus({ preventScroll: true }));
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("header nav ul")), "Tab reached a nav link").toBe(true);
    await expect
      .poll(async () => {
        const b = await headerBox();
        return b.top >= -1 && b.bottom <= page.viewportSize()!.height + 1;
      }, { message: "header fully in the viewport" })
      .toBe(true);
  });

  for (const vp of [
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
  ]) {
    test(`tablet ${vp.width}x${vp.height}: header does not overflow or collide`, async ({ page }, info) => {
      desktopOnly(info);
      await page.setViewportSize(vp);
      await page.goto("/");
      await waitForReady(page);
      const r = await page.evaluate(() => {
        const header = document.querySelector("header")!;
        const vw = innerWidth;
        const problems: string[] = [];
        if (document.documentElement.scrollWidth > vw) problems.push("page overflows horizontally");
        if (header.scrollWidth > header.clientWidth + 1) problems.push(`header overflows (${header.scrollWidth} > ${header.clientWidth})`);
        const logo = header.querySelector<HTMLElement>("a[href='#top']")!;
        const range = document.createRange();
        range.selectNodeContents(logo);
        const lines = new Set(Array.from(range.getClientRects()).map((q) => Math.round(q.top))).size;
        if (lines !== 1) problems.push(`logo wraps onto ${lines} lines`);
        const items = [...header.querySelectorAll<HTMLElement>("a, button")]
          .filter((el) => !el.closest("[inert]") && el.closest("[aria-hidden='true']") === null)
          .map((el) => ({ el, r: el.getBoundingClientRect(), cs: getComputedStyle(el) }))
          .filter((x) => x.r.width > 0 && x.r.height > 0 && x.cs.visibility === "visible");
        const name = (el: HTMLElement) => (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 20);
        for (const { el, r: b } of items) {
          if (b.left < -0.5 || b.right > vw + 0.5 || b.top < -0.5 || b.bottom > innerHeight + 0.5) problems.push(`"${name(el)}" outside viewport`);
        }
        for (let i = 0; i < items.length; i++) {
          for (let j = i + 1; j < items.length; j++) {
            const a = items[i];
            const b = items[j];
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
            const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
            const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
            if (ox > 0.5 && oy > 0.5) problems.push(`"${name(a.el)}" overlaps "${name(b.el)}"`);
          }
        }
        return { problems, count: items.length };
      });
      expect(r.count, "header has visible controls").toBeGreaterThan(1);
      expect(r.problems).toEqual([]);
    });
  }
});

/** Overlap checks for the static (no motion / no JS) layout. */
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const sections = [...document.querySelectorAll<HTMLElement>("main > section")];
    for (const s of sections) {
      if (s.scrollHeight > s.clientHeight + 1) problems.push(`#${s.id} content (${s.scrollHeight}px) taller than its box (${s.clientHeight}px)`);
    }
    const lastTextBottom = (s: HTMLElement) => {
      let max = -Infinity;
      const walker = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!(n.textContent ?? "").trim()) continue;
        const el = n.parentElement!;
        if (el.closest("svg, script, style, noscript, [aria-hidden='true']")) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.display === "none") continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const r = range.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        max = Math.max(max, r.bottom + scrollY);
      }
      return max;
    };
    for (let i = 0; i + 1 < sections.length; i++) {
      const heading = sections[i + 1].querySelector("h1, h2, h3");
      if (!heading) continue;
      const top = heading.getBoundingClientRect().top + scrollY;
      const bottom = lastTextBottom(sections[i]);
      if (bottom > top + 1) problems.push(`text in #${sections[i].id} ends at ${Math.round(bottom)}, below the start of #${sections[i + 1].id} heading at ${Math.round(top)}`);
    }
    return problems;
  });
}

test.describe("layout without motion", () => {
  test.describe("prefers-reduced-motion: reduce", () => {
    test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    test("sections do not overlap", async ({ page }, info) => {
      desktopOnly(info);
      await page.goto("/");
      await waitForReady(page);
      expect(await layoutProblems(page)).toEqual([]);
    });
  });

  test.describe("JavaScript disabled", () => {
    test.use({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    test("sections do not overlap, header is solid, no scan-line bar", async ({ page }, info) => {
      desktopOnly(info);
      await page.goto("/");
      await expect(page.locator("h1")).toBeVisible();
      expect(await layoutProblems(page)).toEqual([]);

      const bg = await page.locator("header").evaluate((el) => getComputedStyle(el).backgroundColor);
      const alpha = /^rgba\(.*,\s*([\d.]+)\)$/.exec(bg)?.[1];
      expect(bg !== "transparent" && (alpha === undefined || parseFloat(alpha) > 0), `header background is ${bg}`).toBe(true);

      // Whatever the scan line is, once the intro has run it must not be a visible bar.
      await expect
        .poll(
          () =>
            page.evaluate(() =>
              [...document.querySelectorAll<HTMLElement>("#top .hero-scan-beam, #top [data-hero-scan]")]
                .filter((el) => {
                  let opacity = 1;
                  let shown = true;
                  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
                    const cs = getComputedStyle(n);
                    opacity *= parseFloat(cs.opacity);
                    if (cs.display === "none" || cs.visibility === "hidden") shown = false;
                  }
                  return shown && opacity > 0;
                })
                .map((el) => el.className),
            ),
          { timeout: 8_000, message: "scan line hidden" },
        )
        .toEqual([]);
    });
  });
});

test.describe("hero", () => {
  test("text and buttons are opaque 400ms after domcontentloaded", async ({ page }) => {
    await page.addInitScript((tagline) => {
      document.addEventListener("DOMContentLoaded", () => {
        setTimeout(() => {
          const eff = (el: Element | null) => {
            if (!el) return -1;
            let o = 1;
            for (let n: Element | null = el; n; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity);
            return o;
          };
          const min = (els: Element[]) => (els.length ? Math.min(...els.map(eff)) : -1);
          const h1Parts = [...document.querySelectorAll("#top h1 *")].filter((e) => e.children.length === 0 && (e.textContent ?? "").trim());
          const tag = [...document.querySelectorAll("#top p")].find((p) => (p.textContent ?? "").trim() === tagline) ?? null;
          (window as unknown as { __hero: unknown }).__hero = {
            h1: min(h1Parts.length ? h1Parts : [document.querySelector("#top h1")!]),
            tagline: eff(tag),
            buttons: min([...document.querySelectorAll("#top a[data-testid^='hero-cta']")]),
            buttonCount: document.querySelectorAll("#top a[data-testid^='hero-cta']").length,
          };
        }, 400);
      });
    }, site.tagline);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => "__hero" in window);
    const h = await page.evaluate(() => (window as unknown as { __hero: Record<string, number> }).__hero);
    expect(h.buttonCount).toBe(2);
    expect(h.h1, "h1 opacity at 400ms").toBeGreaterThanOrEqual(0.9);
    expect(h.tagline, "tagline opacity at 400ms").toBeGreaterThanOrEqual(0.9);
    expect(h.buttons, "buttons opacity at 400ms").toBeGreaterThanOrEqual(0.9);
  });

  // The site must expose `data-reticle` on the moving reticle graphics (brackets and tick marks).
  async function heroCollisions(page: Page): Promise<string[]> {
    return page.evaluate(() => {
      const reticle = document.querySelector("#top [data-reticle]");
      if (!reticle) return ["no [data-reticle] element in the hero"];
      // Rects of the text itself. A range over an element's contents also returns the
      // full-width boxes of block children, so each text node is measured by itself.
      const textRects = (el: Element) => {
        const out: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (!(n.textContent ?? "").trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          out.push(...Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0));
        }
        return out;
      };
      const targets: { name: string; rects: DOMRect[] | DOMRectReadOnly[] }[] = [
        { name: "eyebrow", rects: textRects(document.querySelector("#top .eyebrow[data-hero-in]")!) },
        { name: "h1", rects: textRects(document.querySelector("#top h1")!) },
        { name: "tagline", rects: [...document.querySelectorAll("#top p[data-hero-in]")].filter((p) => !p.classList.contains("eyebrow")).flatMap(textRects) },
        { name: "buttons", rects: [...document.querySelectorAll("#top a[data-testid^='hero-cta']")].map((a) => a.getBoundingClientRect()) },
      ];
      const rr = reticle.getBoundingClientRect();
      const out: string[] = [];
      for (const t of targets) {
        for (const r of t.rects) {
          if (rr.left < r.right && rr.right > r.left && rr.top < r.bottom && rr.bottom > r.top) {
            out.push(`reticle [${Math.round(rr.left)},${Math.round(rr.top)},${Math.round(rr.right)},${Math.round(rr.bottom)}] hits ${t.name} [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}]`);
            break;
          }
        }
      }
      return out;
    });
  }

  test("tracking reticle never crosses the hero text or buttons", async ({ page }, info) => {
    await page.goto("/");
    await waitForReady(page);
    const found: string[] = [];
    for (let i = 0; i < 16; i++) {
      found.push(...(await heroCollisions(page)).map((m) => `t=${i * 250}ms: ${m}`));
      await page.waitForTimeout(250); // sampling interval
    }
    expect(found, "idle sampling").toEqual([]);

    if (info.project.name === "desktop") {
      const centre = async (sel: string) => {
        const b = (await page.locator(sel).first().evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().toJSON();
        })) as { x: number; y: number; width: number; height: number };
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
      for (const [name, sel] of [["h1", "#top h1"], ["location line", "#top .eyebrow[data-hero-in]"]] as const) {
        const c = await centre(sel);
        await page.mouse.move(c.x, c.y, { steps: 8 });
        await page.waitForTimeout(1200); // let the reticle chase the cursor
        expect(await heroCollisions(page), `after moving the mouse to the ${name}`).toEqual([]);
      }
    }
  });
});

test.describe("experience titles at rest", () => {
  test("scrambled headings settle back to the exact role titles", async ({ page }) => {
    await page.goto("/");
    await waitForReady(page);
    await scrollThrough(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitForScrollIdle(page);
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const accessibleText = (el: Element): string =>
              [...el.childNodes]
                .map((n) =>
                  n.nodeType === Node.TEXT_NODE
                    ? n.textContent ?? ""
                    : n instanceof Element && n.getAttribute("aria-hidden") !== "true"
                      ? accessibleText(n)
                      : "",
                )
                .join("");
            const titles = [...document.querySelectorAll("#experience article h3, #experience article h2")].map((h) => accessibleText(h).replace(/\s+/g, " ").trim());
            const overlays = [...document.querySelectorAll("#experience [data-scramble-fx]")].map((e) => (e.textContent ?? "").trim()).filter(Boolean);
            return { titles, overlays };
          }),
        { timeout: 8_000 },
      )
      .toEqual({ titles: experience.map((r) => r.title), overlays: [] });
  });
});

test.describe("title consistency", () => {
  test("site.title is in the hero and footer; the official title is in Experience", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#top")).toContainText(site.title);
    await expect(page.locator("footer")).toContainText(site.title);
    const official = (site as unknown as { officialTitle?: string }).officialTitle;
    expect(official, "site.officialTitle is defined in lib/content.ts").toBeTruthy();
    await expect(page.locator("#experience")).toContainText(official!);
  });
});

test.describe("project gallery", () => {
  test("choosing the second thumbnail swaps the main image and marks it selected", async ({ page }) => {
    await page.goto("/");
    await waitForReady(page);
    const cards = page.locator('#projects [data-testid="project-card"]');
    const n = await cards.count();
    expect(n).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < n; i++) {
      const card = cards.nth(i);
      const thumbs = card.locator("button:has(img)");
      expect(await thumbs.count(), `project ${i} images`).toBeGreaterThanOrEqual(2);
      const mainSrc = () =>
        card.evaluate((c) => {
          const imgs = [...c.querySelectorAll<HTMLImageElement>("img")].filter((img) => {
            if (img.closest("button")) return false;
            let o = 1;
            for (let e: Element | null = img; e && e !== c; e = e.parentElement) {
              if (e.getAttribute("aria-hidden") === "true") return false;
              o *= parseFloat(getComputedStyle(e).opacity);
            }
            return o > 0.5;
          });
          return imgs[0]?.currentSrc || imgs[0]?.src || "";
        });
      await thumbs.nth(1).scrollIntoViewIfNeeded();
      await expect.poll(mainSrc, { message: `project ${i} has a visible main image` }).not.toBe("");
      const before = await mainSrc();
      await thumbs.nth(1).click();
      await expect.poll(mainSrc, { message: `project ${i} main image changes` }).not.toBe(before);
      const t = thumbs.nth(1);
      const state = () => t.evaluate((el) => ["aria-pressed", "aria-selected", "aria-current"].some((a) => el.getAttribute(a) === "true"));
      await expect.poll(state, { message: `project ${i} thumbnail marked selected` }).toBe(true);
    }
  });
});
