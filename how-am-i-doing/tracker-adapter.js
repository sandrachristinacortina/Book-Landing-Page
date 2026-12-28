import { ALLOWED_MEDICATIONS, applyFixedPresentation, isHiddenDose } from './medication-config.js';
import { observationExclusion, trialExclusion } from './trial-eligibility.js';
import { combinationComponents, combinationIngredients } from './combination.js';

const WEIGHT_OUTCOME = 'Percentage change in body weight';

const idOf = (value) => (value && typeof value === 'object' ? String(value._id ?? value.id ?? '') : String(value ?? ''));
const clean = (value) => String(value ?? '').trim();
const normalizeGenericName = (value) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const toDiabetes = (value) => {
  const text = clean(value).toLowerCase();
  if (/with or without|with and without|mixed|both with and without/.test(text)) return 'unknown';
  if (/without|no diabetes|non[- ]diabet|absence of diabetes/.test(text)) return 'no';
  if (/type\s*2 diabetes|with diabetes|diabetes mellitus|t2d/.test(text)) return 'yes';
  return 'unknown';
};
// Classifies a tracker trial as 'yes' (type 2 diabetes required), 'no' (type 2
// diabetes excluded) or 'unknown'. It reads the trial's structured eligibility
// condition for type 2 diabetes and its stored population diabetes status.
// Diabetes "allowed", no record, or any disagreement between the two sources
// gives 'unknown', which never matches a patient.
export function classifyTrialDiabetes(trial) {
  const described = toDiabetes(trial?.population?.diabetesStatus);
  const conditions = Array.isArray(trial?.eligibility?.conditions) ? trial.eligibility.conditions : [];
  const roles = new Set(conditions
    .filter((item) => /^(type\s*2 diabetes( mellitus)?|t2d|t2dm|diabetes( mellitus)?)$/i.test(clean(item?.condition)))
    .map((item) => clean(item?.role).toLowerCase()));
  const eligible = roles.size !== 1 ? 'unknown' : roles.has('required') ? 'yes' : roles.has('excluded') ? 'no' : 'unknown';
  if (roles.size > 0 && eligible === 'unknown') return 'unknown';
  if (described === 'unknown') return clean(trial?.population?.diabetesStatus) ? 'unknown' : eligible;
  if (eligible === 'unknown') return described;
  return described === eligible ? described : 'unknown';
}
function parseStrength(text) {
  const match = clean(text).match(/^([+-]?(?:\d+\.?\d*|\.\d+))\s*(.+)$/);
  return match ? { value: Number(match[1]), unit: match[2].trim(), label: clean(text) } : null;
}
const weekValue = (result) => {
  const time = result.timePoint ?? {};
  const unit = clean(time.unit).toLowerCase();
  if (!Number.isFinite(Number(time.value))) return null;
  if (unit === 'week' || unit === 'weeks' || unit === 'wk' || unit === 'wks') return Number(time.value);
  if (unit === 'month' || unit === 'months') return Number(time.value) * 4.345;
  return null;
};
// A result is usable only when it measures change from the start of
// treatment. Trial designs with earlier treatment or weight loss are removed
// by the central eligibility rules before this is reached.
function startsAtRandomization(result) {
  const changeFrom = clean(result.timePoint?.changeFrom);
  const referencePoint = clean(result.timePoint?.referencePoint);
  const startingReference = changeFrom || referencePoint;
  if (!startingReference) return true;
  return /^(?:baseline|week\s*0\b|treatment initiation|start of treatment|randomization$)/i.test(startingReference);
}

// Formulation labels are free text copied from different publications. Two
// labels are treated as the same formulation only when they have the same
// route and either the same text once page citations are removed or, for a
// combination, the same stated strength of every ingredient per tablet.
function formulationKey(label, route, genericName) {
  const text = clean(label).toLowerCase().replace(/\(pages?\s*[\d\s,–-]+\)/g, ' ').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  const strengths = combinationIngredients(genericName).map((ingredient) => {
    const match = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*mg\\s+${ingredient}|${ingredient}\\s+(?:sr\\s+|er\\s+)?(\\d+(?:\\.\\d+)?)\\s*mg`));
    return match ? `${ingredient}:${Number(match[1] ?? match[2])}mg` : null;
  });
  const body = strengths.length && strengths.every(Boolean) ? strengths.join('+') : text;
  return `${clean(route).toLowerCase()}|${body}`;
}
const displayFormulation = (label) => clean(label).replace(/\s*\(pages?\s*[\d\s,–-]+\)/gi, '').trim();

function buildTrialArms(medications, trials, results) {
  const medicationBySourceId = new Map(medications.flatMap((medication) => medication.sourceIds.map((id) => [id, medication])));
  const byTrialId = new Map(trials.map((trial) => [idOf(trial._id), trial]));
  const grouped = new Map();
  const observations = new Set();
  const resultsByTrialId = new Map();
  for (const result of results) {
    const id = idOf(result.trial);
    if (!resultsByTrialId.has(id)) resultsByTrialId.set(id, []);
    resultsByTrialId.get(id).push(result);
  }
  const excludedTrialIds = new Set(trials.filter((trial) => trialExclusion(trial, resultsByTrialId.get(idOf(trial._id)) ?? [])).map((trial) => idOf(trial._id)));
  for (const result of results) {
    if (result.reviewStatus !== 'verified' || result.outcomeName !== WEIGHT_OUTCOME || result.resultType !== 'Arm-specific estimate' || !['Mean percentage change', 'Mean change'].includes(result.measureType) || result.unit !== '%') continue;
    if (result.subgroup || result.subgroupDefinition) continue;
    if (result.notDoneInSource || !Number.isFinite(result.value)) continue;
    const week = weekValue(result);
    const trialId = idOf(result.trial);
    const trial = byTrialId.get(trialId);
    if (!trial || excludedTrialIds.has(trialId) || !startsAtRandomization(result)) continue;
    const armId = idOf(result.treatmentArmId);
    const arm = trial?.treatmentArms?.find((item) => idOf(item._id) === armId);
    if (week === null || week < 0 || !trial || !arm) continue;
    if (observationExclusion({ description: result.timePoint?.description, week, treatmentDurationWeeks: arm.treatmentDurationWeeks })) continue;
    const intervention = (arm.interventions ?? []).find((item) => medicationBySourceId.has(idOf(item.medication)));
    const sourceMedicationId = idOf(intervention?.medication);
    const medication = medicationBySourceId.get(sourceMedicationId);
    if (!intervention || !medication) continue;
    const estimand = clean(result.estimand?.name) || 'Not specified';
    const population = clean(result.analysisPopulation) || 'Overall population';
    const key = [trialId, armId, estimand, population, result.timePoint?.changeFrom ?? 'baseline'].join('|');
    const dedupe = result.observationKey || `${key}|${week}|${result.value}`;
    if (observations.has(dedupe)) continue;
    observations.add(dedupe);
    if (!grouped.has(key)) {
      grouped.set(key, { id: key, medicationId: medication.id, sourceMedicationId, trialId, armId, trial, arm, intervention, estimand, population, points: [] });
    }
    grouped.get(key).points.push({ week, mean: Number(result.value), result });
  }
  return [...grouped.values()].map((group) => {
    const doseValue = Number(group.intervention.targetDose);
    const doseUnit = clean(group.intervention.doseUnit);
    const doseLabel = Number.isFinite(doseValue) ? `${doseValue} ${doseUnit}`.trim() : clean(group.arm.armName);
    const publication = group.points.find((point) => point.result.publication)?.result.publication ?? null;
    const points = group.points.sort((a, b) => a.week - b.week).filter((point, index, all) => index === 0 || point.week !== all[index - 1].week).map(({ week, mean }) => ({ week, mean }));
    return {
      id: group.id,
      medicationId: group.medicationId,
      sourceMedicationId: group.sourceMedicationId,
      name: group.trial.trialName,
      armName: group.arm.armName,
      targetDose: doseLabel,
      targetDoseValue: Number.isFinite(doseValue) ? doseValue : null,
      doseUnit,
      formulation: clean(group.intervention.formulation),
      route: clean(group.intervention.route),
      durationWeeks: Number(group.arm.treatmentDurationWeeks ?? group.trial.durationWeeks ?? Math.max(...points.map((point) => point.week))),
      population: clean(group.trial.population?.description) || group.population,
      diabetes: classifyTrialDiabetes(group.trial),
      estimand: group.estimand,
      analysisPopulation: group.population,
      points,
      trialMetadata: {
        nctNumber: group.trial.nctNumber ?? null,
        officialTitle: group.trial.officialTitle ?? null,
        phase: group.trial.phase ?? null,
        sampleSize: group.arm.randomizedSampleSize ?? group.trial.sampleSize ?? null,
        titrationSchedule: group.intervention.titrationSchedule ?? null,
        primaryPublication: publication,
        limitations: group.trial.limitations ?? [],
      },
      dataProvenance: group.points.map(({ week, result }) => ({
        week,
        sourceType: result.sourceType ?? null,
        extractionMethod: result.extractionMethod ?? null,
        sourceLocation: result.sourceLocation ?? {},
        verifiedAt: result.verifiedAt ?? null,
        verifiedBy: result.verifiedBy ?? null,
      })),
    };
  });
}

export function adaptTrackerData({ medications: sourceMedications = [], trials: sourceTrials = [], results: sourceResults = [] }) {
  const displayNameByGenericName = new Map(ALLOWED_MEDICATIONS.map((item) => [normalizeGenericName(item.genericName), item.displayName]));
  const allowedRecords = sourceMedications.filter((medication) => {
    const genericName = normalizeGenericName(medication?.genericName);
    return genericName !== '' && displayNameByGenericName.has(genericName);
  });
  const medicationGroups = new Map();
  for (const medication of allowedRecords) {
    const genericName = normalizeGenericName(medication.genericName);
    if (!medicationGroups.has(genericName)) medicationGroups.set(genericName, { genericName, displayName: displayNameByGenericName.get(genericName), sourceRecords: [], sourceIds: [] });
    const group = medicationGroups.get(genericName);
    const sourceId = idOf(medication._id);
    if (sourceId && group.sourceIds.includes(sourceId)) continue;
    group.sourceRecords.push(medication);
    if (sourceId) group.sourceIds.push(sourceId);
  }
  const medications = [...medicationGroups.values()].map((group) => {
    group.sourceIds.sort((left, right) => left.localeCompare(right));
    const id = group.sourceIds[0] ?? '';
    const sourceIdSet = new Set(group.sourceIds);
    const relatedTrials = sourceTrials.filter((trial) => (trial.treatmentArms ?? []).some((arm) => (arm.interventions ?? []).some((intervention) => sourceIdSet.has(idOf(intervention.medication)))));
    const formulations = [];
    for (const medication of group.sourceRecords) for (const formulation of medication.formulations ?? []) {
      const route = clean(formulation.route);
      const label = [displayFormulation(formulation.formulation), route].filter(Boolean).join(' · ') || 'Formulation not specified';
      const key = formulationKey(formulation.formulation, route, group.genericName);
      let choice = formulations.find((item) => item.key === key);
      if (!choice) {
        choice = { id: `${id}:formulation:${formulations.length}`, key, label, route, doses: [] };
        formulations.push(choice);
      }
      for (const dose of (formulation.availableStrengths ?? []).map(parseStrength).filter(Boolean)) {
        if (!choice.doses.some((item) => item.value === dose.value && item.unit.toLowerCase() === dose.unit.toLowerCase())) choice.doses.push(dose);
      }
    }
    for (const trial of relatedTrials) for (const arm of trial.treatmentArms ?? []) for (const intervention of arm.interventions ?? []) {
      if (!sourceIdSet.has(idOf(intervention.medication))) continue;
      const label = `${intervention.targetDose ?? ''} ${clean(intervention.doseUnit)}`.trim();
      const parsed = parseStrength(label);
      if (!parsed) continue;
      // Combination products: show the dose of every ingredient when the arm
      // name states one per ingredient and the plain label would hide it.
      const components = /^[a-zµ]+$/i.test(parsed.unit) ? combinationComponents(group.genericName, arm.armName) : null;
      if (components?.some((item) => item.dose === parsed.value)) {
        parsed.label = `${components.map((item) => `${item.dose} ${item.unit}`).join(' / ')} (${components.map((item) => item.ingredient).join(' / ')})`;
        parsed.components = components;
      }
      const formulationLabel = [displayFormulation(intervention.formulation), clean(intervention.route)].filter(Boolean).join(' · ') || 'Formulation not specified';
      const key = formulationKey(intervention.formulation, intervention.route, group.genericName);
      let formulation = formulations.find((item) => item.key === key);
      if (!formulation) {
        formulation = { id: `${id}:formulation:${formulations.length}`, key, label: formulationLabel, route: clean(intervention.route), doses: [] };
        formulations.push(formulation);
      }
      if (!formulation.doses.some((dose) => dose.value === parsed.value && dose.unit.toLowerCase() === parsed.unit.toLowerCase())) formulation.doses.push(parsed);
    }
    // Doses hidden by configuration are removed last, so formulation ids are unchanged.
    const offered = formulations.map((item) => ({ ...item, doses: item.doses.filter((dose) => !isHiddenDose({ genericName: group.genericName, route: item.route, dose: dose.value, unit: dose.unit })) })).filter((item) => item.doses.length > 0);
    return { id, sourceIds: group.sourceIds, sourceRecords: group.sourceRecords, genericName: group.genericName, name: group.displayName, formulations: applyFixedPresentation(group.genericName, id, offered) };
  }).sort((left, right) => left.name.localeCompare(right.name));
  const trialArms = buildTrialArms(medications, sourceTrials, sourceResults);
  return { medications, trials: trialArms, source: 'tracker', recordCounts: { medications: medications.length, trials: sourceTrials.length, verifiedWeightArms: trialArms.length } };
}

export { WEIGHT_OUTCOME };
