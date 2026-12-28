// Reduces free-text administration routes ("Subcutaneous once weekly",
// "Oral once daily") to a route family used for exact matching.
export function routeFamily(value) {
  const route = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (/subcutaneous|subcut|\bsc\b/.test(route)) return 'subcutaneous';
  if (/oral|by mouth|\bpo\b/.test(route)) return 'oral';
  if (/intramuscular|\bim\b/.test(route)) return 'intramuscular';
  if (/intravenous|\biv\b/.test(route)) return 'intravenous';
  return route;
}
