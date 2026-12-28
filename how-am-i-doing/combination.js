// Combination medications are stored under a hyphenated generic name such as
// "cagrilintide-semaglutide". The tracker records one target dose for the
// product, so the dose of each ingredient is read from the treatment arm name
// ("... 2.4 mg/2.4 mg"). A result is returned only when the arm name states
// exactly one dose per ingredient; otherwise null, and nothing is guessed.
export function combinationIngredients(genericName) {
  const parts = String(genericName ?? '').trim().toLowerCase().split('-').map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 ? parts : [];
}

export function combinationComponents(genericName, armName) {
  const ingredients = combinationIngredients(genericName);
  if (!ingredients.length) return null;
  const doses = [...String(armName ?? '').matchAll(/(\d+(?:\.\d+)?)\s*(mcg|µg|mg|g)\b/gi)].map((match) => ({ dose: Number(match[1]), unit: match[2].toLowerCase() }));
  if (doses.length !== ingredients.length) return null;
  return ingredients.map((ingredient, index) => ({ ingredient, ...doses[index] }));
}

export const formatComponents = (components) => components.map((item) => `${item.ingredient} ${item.dose} ${item.unit}`).join(' + ');
