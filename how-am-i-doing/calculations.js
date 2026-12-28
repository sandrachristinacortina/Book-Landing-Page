export const KG_PER_LB = 0.45359237;
export const MONTH_WEEKS = 4.345;
export const toWeeks = (value, unit) => Number(value) * (unit === 'months' ? MONTH_WEEKS : 1);
export const kgValue = (value, unit) => Number(value) * (unit === 'lb' ? KG_PER_LB : 1);
export const fromKg = (value, unit) => value / (unit === 'lb' ? KG_PER_LB : 1);
export function summarizeWeights(startKg, currentKg) {
  return { absoluteKg: currentKg - startKg, percent: ((startKg - currentKg) / startKg) * 100 };
}
export const percentageChangeFromBaseline = (startKg, currentKg) => ((currentKg - startKg) / startKg) * 100;
// Strict diabetes population rule shared by every reference data source. A
// comparison is allowed only when the person answered yes or no and the trial
// population is recorded as exactly that. Unknown or mixed trial populations
// never match.
export const diabetesPopulationMatches = (trialDiabetes, patientDiabetes) => (patientDiabetes === 'yes' || patientDiabetes === 'no') && trialDiabetes === patientDiabetes;
export function validatePatient(input) {
  const errors = [];
  if (!(input.startKg > 0)) errors.push('Enter a starting weight greater than zero.');
  if (!(input.currentKg > 0)) errors.push('Enter a current weight greater than zero.');
  if (!(input.totalWeeks > 0)) errors.push('Enter a total treatment duration greater than zero.');
  if (input.doseWeeks !== null && (!Number.isFinite(input.doseWeeks) || input.doseWeeks < 0)) errors.push('Enter a valid duration at your current dose.');
  if (input.doseWeeks !== null && input.doseWeeks > input.totalWeeks) errors.push('Time at the current dose cannot exceed total treatment duration.');
  if (!input.medication || !input.formulation || !input.dose) errors.push('Select your medication, formulation and current dose.');
  if (input.diabetes !== 'yes' && input.diabetes !== 'no') errors.push('Select Yes or No for type 2 diabetes status.');
  if (input.weights.some((entry) => !(entry.week >= 0 && entry.week <= input.totalWeeks && entry.kg > 0))) errors.push('Previous weights must be positive and fall within your treatment duration.');
  return errors;
}
