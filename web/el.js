// @ts-check
/**
 * Maakt een element. Tekst gaat er altijd als tekst in, nooit als HTML: een netwerknaam kan alles bevatten.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} soort @param {Record<string, string | boolean>} [eigenschappen] @param {...(Node | string)} kinderen
 * @returns {HTMLElementTagNameMap[K]}
 */
export function el(soort, eigenschappen = {}, ...kinderen) {
  const e = document.createElement(soort);
  for (const [k, v] of Object.entries(eigenschappen)) {
    if (typeof v === "boolean") e.toggleAttribute(k, v);
    else e.setAttribute(k, v);
  }
  e.append(...kinderen);
  return e;
}
