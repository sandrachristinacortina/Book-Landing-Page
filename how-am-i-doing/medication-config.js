// Tracker genericName allowlist and the dropdown labels shown to patients.
// Add an entry here to make another medication eligible for the dropdown.
import { combinationComponents } from './combination.js';

export const ALLOWED_MEDICATIONS = [
  { genericName: 'cagrilintide-semaglutide', displayName: 'Cagrilintide–semaglutide' },
  { genericName: 'naltrexone-bupropion', displayName: 'Bupropion/Naltrexone (Contrave)' },
  { genericName: 'orforglipron', displayName: 'Orforglipron' },
  { genericName: 'semaglutide', displayName: 'Semaglutide' },
  { genericName: 'tirzepatide', displayName: 'Tirzepatide' },
];

// Doses the tracker records for an allowed medication that are not offered
// in the dropdown. Add a line to hide another dose; delete a line to offer it.
export const HIDDEN_DOSES = [
  { genericName: 'semaglutide', route: 'oral', dose: 50, unit: 'mg' },
];
export const isHiddenDose = ({ genericName, route, dose, unit }) => HIDDEN_DOSES.some((item) => item.genericName === String(genericName ?? '').trim().toLowerCase()
  && String(route ?? '').trim().toLowerCase().startsWith(item.route)
  && item.dose === Number(dose) && item.unit === String(unit ?? '').trim().toLowerCase());

// Medications offered as exactly one formulation and one dose. The tracker's
// other formulations and arms for the medication are not offered. `dose` is
// the tracker's recorded target dose for the arm; `components` states the
// daily dose of EACH ingredient, and the tracker arm must state the same
// doses or the medication offers nothing.
export const FIXED_PRESENTATIONS = [
  {
    genericName: 'naltrexone-bupropion',
    route: 'Oral',
    formulationLabel: 'Oral extended-release (8 mg/90 mg per tablet)',
    dose: { value: 32, unit: 'mg', label: 'Two tablets twice daily (32 mg/360 mg daily)' },
    components: [{ ingredient: 'naltrexone', dose: 32, unit: 'mg' }, { ingredient: 'bupropion', dose: 360, unit: 'mg' }],
  },
];
export const sameComponents = (left, right) => Array.isArray(left) && Array.isArray(right) && left.length === right.length
  && left.every((item, index) => item.ingredient === right[index].ingredient && Number(item.dose) === Number(right[index].dose) && item.unit === right[index].unit);
// Replaces a medication's formulations with its fixed presentation. The
// tracker must record an oral arm with the same dose of each ingredient.
export function applyFixedPresentation(genericName, medicationId, formulations) {
  const fixed = FIXED_PRESENTATIONS.find((item) => item.genericName === String(genericName ?? '').trim().toLowerCase());
  if (!fixed) return formulations;
  const recorded = formulations.some((item) => String(item.route ?? '').trim().toLowerCase().startsWith(fixed.route.toLowerCase())
    // The tracker states both daily doses in the dose itself, for example
    // 32 "mg/day naltrexone with bupropion 360 mg/day"; both must agree.
    && item.doses.some((dose) => dose.value === fixed.dose.value && sameComponents(dose.components ?? combinationComponents(fixed.genericName, `${dose.value} ${dose.unit}`), fixed.components)));
  if (!recorded) return [];
  return [{ id: `${medicationId}:formulation:0`, key: `fixed|${fixed.route.toLowerCase()}`, label: fixed.formulationLabel, route: fixed.route, doses: [{ ...fixed.dose, components: fixed.components, fixedPresentation: true }] }];
}
