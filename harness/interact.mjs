export async function interact(page) {
  const lines = [];
  const title = await page.evaluate("document.title");
  if (!String(title ?? "").trim()) lines.push("browser: document title is empty");
  const mode = await page.evaluate(`document.querySelector('[data-check="reveal"]') ? "check" : "control"`);
  if (mode === "check") {
    const clicked = await page.click('[data-check="reveal"]');
    if (!clicked) lines.push('browser: data-check="reveal" was not found');
    const state = await page.evaluate(`(() => {
      const el = document.querySelector('[data-check="result"]');
      if (!el) return "missing";
      const style = getComputedStyle(el);
      const shown = !el.hidden && style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0;
      if (!shown) return "hidden";
      if (!(el.textContent || "").trim()) return "empty";
      return "shown";
    })()`);
    if (state !== "shown") {
      const detail = state === "missing" ? "is missing" : state === "empty" ? "was empty" : "stayed hidden";
      lines.push(`browser: data-check="result" ${detail} after the click`);
    }
  } else {
    const clicked = await page.click("button, a, [role='button']");
    if (!clicked) lines.push("browser: no interaction target");
  }
  for (const error of page.exceptions) lines.push(`browser: uncaught exception: ${error}`);
  return lines;
}
