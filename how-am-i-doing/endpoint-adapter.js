// Published intention-to-treat endpoints. For each curated clinical reference
// this finds the ONE verified record in the tracker's Results collection that
// is exactly the configured trial, treatment arm, medication, dose, route,
// population, estimand, outcome, unit and endpoint week. Values are read from
// the tracker, never typed into the application. When no single record
// qualifies, the endpoint is reported as unavailable with a reason; an
// observed measurement or an efficacy estimand is never used in its place.
import { CLINICAL_REFERENCES, ITT_ESTIMANDS, referenceKey } from './clinical-reference-config.js';
import { classifyTrialDiabetes } from './tracker-adapter.js';
import { trialExclusion } from './trial-eligibility.js';
import { routeFamily } from './route.js';

const OUTCOME = 'percentage change in body weight';
const clean = (value) => String(value ?? '').trim();
const text = (value) => clean(value).toLowerCase();
const idOf = (value) => clean(typeof value === 'object' && value !== null ? value._id ?? value.id : value);
const list = (value) => (Array.isArray(value) ? value : Array.isArray(value?.data) ? value.data : []);

// Rounds a published value for display without binary floating-point error
// (-14.85 displays as -14.9, as published). The stored value is never changed.
export function roundPublished(value, decimals = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const rounded = Number(`${Math.round(Number(`${Math.abs(number)}e${decimals}`))}e-${decimals}`);
  return number < 0 ? -rounded : rounded;
}

const unavailable = (entry, reason) => ({
  key: referenceKey(entry), status: 'unavailable', reason,
  trialName: entry.trial.name, nctNumber: entry.trial.nctNumber, armName: entry.arm,
  estimandName: entry.endpoint?.estimand ?? null, week: entry.endpoint?.week ?? null,
});

// Every reason a result record is not the configured endpoint. Empty = match.
function recordMismatches(result, entry) {
  const reasons = [];
  if (text(result?.trial?.nctNumber) !== text(entry.trial.nctNumber)) reasons.push('trial');
  if (text(result?.treatmentArmName) !== text(entry.arm)) reasons.push('treatment arm');
  if (text(result?.reviewStatus) !== 'verified') reasons.push('not verified');
  if (text(result?.outcomeName) !== OUTCOME) reasons.push('outcome');
  if (text(result?.resultType) !== 'arm-specific estimate') reasons.push('result type');
  if (text(result?.measureType) !== 'mean percentage change') reasons.push('measure type');
  if (clean(result?.unit) !== '%') reasons.push('unit');
  if (clean(result?.subgroup)) reasons.push('subgroup');
  if (text(result?.estimand?.name) !== text(entry.endpoint.estimand)) reasons.push('estimand');
  if (Number(result?.timePoint?.value) !== Number(entry.endpoint.week) || !/^weeks?$/.test(text(result?.timePoint?.unit))) reasons.push('endpoint week');
  if (!Number.isFinite(Number(result?.value)) || result?.value === null || result?.value === '') reasons.push('value');
  return reasons;
}

// Confirms from the trial document that the arm really is this medication,
// dose, units and route, and that the trial population is this diabetes status.
function armMismatch(result, entry, trial, medicationNames) {
  if (!trial) return 'the trial document was not found';
  const excluded = trialExclusion(trial, []);
  if (excluded) return `the trial is excluded from patient comparisons (${excluded.reason})`;
  if (classifyTrialDiabetes(trial) !== entry.diabetes) return 'the trial population does not explicitly match this diabetes status';
  const arms = list(trial.treatmentArms);
  const arm = arms.find((item) => idOf(item) && idOf(item) === idOf(result.treatmentArmId)) ?? arms.find((item) => text(item.armName) === text(entry.arm));
  if (!arm || text(arm.armName) !== text(entry.arm)) return 'the treatment arm was not found in the trial document';
  const matches = list(arm.interventions).filter((item) => text(medicationNames.get(idOf(item.medication))) === entry.medication
    && Number(item.targetDose) === entry.dose && text(item.doseUnit) === entry.unit && routeFamily(item.route) === entry.route);
  return matches.length === 1 ? null : 'the arm’s medication, target dose, units or route do not match the configuration';
}

function toEndpoint(result, entry, trial) {
  const source = result.sourceLocation ?? {};
  const estimand = result.estimand ?? {};
  const publication = result.publication ?? {};
  return {
    key: referenceKey(entry), status: 'available',
    recordId: idOf(result), trialId: idOf(result.trial), treatmentArmId: idOf(result.treatmentArmId),
    trialName: clean(result.trial?.trialName) || entry.trial.name, nctNumber: clean(result.trial?.nctNumber), armName: clean(result.treatmentArmName),
    value: Number(result.value), unit: '%', week: Number(result.timePoint.value),
    timeReference: clean(result.timePoint?.referencePoint) || null,
    estimandName: clean(estimand.name), estimandOriginalName: clean(estimand.originalName) || null, estimandDefinition: clean(estimand.definition) || null,
    missingDataMethod: clean(estimand.missingDataMethod) || null,
    statisticalMethod: clean(result.statisticalMethod) || null,
    analysisPopulation: clean(result.analysisPopulation) || null,
    sampleSizeAnalyzed: result.sampleSizeAnalyzed ?? null,
    endpointType: clean(result.endpointType) || null,
    outcomeName: clean(result.outcomeName), originalOutcomeName: clean(result.originalOutcomeName) || null,
    measureType: clean(result.measureType),
    confidenceInterval: result.confidenceInterval ?? null,
    source: { table: clean(source.table) || null, figure: clean(source.figure) || null, page: clean(source.page) || null, supplementaryMaterial: clean(source.supplementaryMaterial) || null },
    sourceType: clean(result.sourceType) || null,
    publication: { title: clean(publication.title) || null, doi: clean(publication.doi) || null, pmid: clean(publication.pmid) || null, journal: clean(publication.journal) || null, year: publication.publicationYear ?? null },
    reviewStatus: clean(result.reviewStatus), verifiedAt: result.verifiedAt ?? null,
    limitations: list(result.limitations).map(clean).filter(Boolean),
    notes: clean(result.notes) || null,
    diabetes: classifyTrialDiabetes(trial),
  };
}

// One entry per configured reference, in configuration order.
export function selectPublishedEndpoints({ medications, trials, results }, references = CLINICAL_REFERENCES) {
  const medicationNames = new Map(list(medications).map((item) => [idOf(item), clean(item.genericName)]));
  const trialByNct = new Map(list(trials).map((item) => [text(item.nctNumber), item]));
  // References configured with no published ITT result are left out entirely.
  return references.filter((entry) => entry.endpoint !== null).map((entry) => {
    if (!ITT_ESTIMANDS.includes(entry.endpoint?.estimand) || !(Number(entry.endpoint?.week) > 0)) return unavailable(entry, 'No intention-to-treat endpoint is configured for this reference.');
    const candidates = list(results).filter((result) => recordMismatches(result, entry).length === 0);
    // The same published observation extracted from two publications counts once.
    const unique = [...new Map(candidates.map((result) => [clean(result.observationKey) || idOf(result), result])).values()];
    if (unique.length === 0) return unavailable(entry, 'No verified result matches the configured trial, arm, estimand, outcome, unit and endpoint week.');
    if (unique.length > 1) return unavailable(entry, `${unique.length} verified results match the configuration; needs clinical review.`);
    const trial = trialByNct.get(text(entry.trial.nctNumber));
    const problem = armMismatch(unique[0], entry, trial, medicationNames);
    if (problem) return unavailable(entry, `A result was found but ${problem}; needs clinical review.`);
    return toEndpoint(unique[0], entry, trial);
  });
}

// The published endpoint for a designated reference, or null. Only an
// available endpoint for exactly this reference is ever returned.
export function findPublishedEndpoint(endpoints, entry) {
  if (!entry) return null;
  const found = (endpoints ?? []).filter((item) => item.key === referenceKey(entry) && item.status === 'available'
    && text(item.nctNumber) === text(entry.trial.nctNumber) && text(item.armName) === text(entry.arm)
    && text(item.estimandName) === text(entry.endpoint?.estimand) && Number(item.week) === Number(entry.endpoint?.week) && Number.isFinite(item.value));
  return found.length === 1 ? found[0] : null;
}
