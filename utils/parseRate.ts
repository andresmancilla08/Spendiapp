/**
 * Lee una tasa escrita por la persona (por ejemplo la TEA "25,52").
 *
 * El teclado decimal en es-CO escribe coma, y `parseFloat("25,52")` devuelve 25:
 * la cuota se calculaba con otra tasa sin avisar. Devuelve `null` si no hay un
 * número válido.
 */
export function parseRate(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  if (clean === '') return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}
