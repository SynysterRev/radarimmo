// Lit la surface du terrain dans une description, ex. « terrain de 1 038 m² », « sur un terrain clos de 500m2 ».
export function terrainDansTexte(description) {
  if (!description) return null;
  const m = description.match(/terrain[^.\n]{0,40}?(\d[\d\s.]{1,6})\s*m(?:²|2|\b)/i);
  const v = m && Number(m[1].replace(/[\s.]/g, ''));
  return v && v >= 50 && v < 100000 ? v : null;
}
