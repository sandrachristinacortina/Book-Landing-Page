import { ALLOWED_MEDICATIONS, sameComponents } from './medication-config.js';
import { diabetesPopulationMatches } from './calculations.js';
import { observationExclusion, trialExclusion } from './trial-eligibility.js';
import { combinationComponents, combinationIngredients } from './combination.js';
import { routeFamily } from './route.js';
import { CLINICAL_REFERENCES, isApprovedSeries } from './clinical-reference-config.js';

const clean = (value) => String(value ?? '').trim();
const normalized = (value) => clean(value).toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ');
function medicationName(record) {
  const medication = record.medication;
  if (medication && typeof medication === 'object') return clean(medication.genericName ?? medication.name);
  if (typeof medication === 'string') return medication.trim();
  if (typeof record.medicationName === 'string') return record.medicationName.trim();
  const listed = Array.isArray(record.medications) ? record.medications : [];
  return clean(listed.find((item) => item && typeof item === 'object')?.genericName);
}

// Classifies one free-text statement about diabetes. Only the first clause is
// read, so "No diabetes; prediabetes allowed" is about diabetes, not
// prediabetes. Anything that is not an explicit yes or no is 'unknown'.
function classifyDiabetesText(value) {
  const clause = normalized(value).split(';')[0].replace(/pre-?diabet\w*/g, ' ');
  if (!clause || !/diabet|\bt2dm?\b/.test(clause)) return 'unknown';
  if (/with or without|with and without|mixed|both|regardless|not reported|unknown|\ballowed\b|\bpermitted\b/.test(clause)) return 'unknown';
  const absent = /^(no|non|without)\b|without (type [12] )?diabet|non[- ]diabet|exclu/.test(clause);
  const present = /required|^(type 2 diabetes|t2dm?)\b(?!.*exclu)|with (type 2 )?diabetes/.test(clause) && !/without/.test(clause);
  if (absent && !present) return 'no';
  if (present && !absent) return 'yes';
  return 'unknown';
}

// 'yes' = everyone had type 2 diabetes, 'no' = diabetes was excluded. The
// recorded population status must be explicit, and the eligibility text must
// not contradict it; otherwise the series is 'unknown' and matches no one.
function diabetesStatus(statusValue, eligibilityValue) {
  const status = classifyDiabetesText(statusValue);
  const eligibility = classifyDiabetesText(eligibilityValue);
  if (status === 'unknown') return 'unknown';
  if (eligibility !== 'unknown' && eligibility !== status) return 'unknown';
  return status;
}

// Where a record stands in physician review, from the tracker's own fields:
//   pending               awaiting review (shown, with the verification warning)
//   verified              approved (shown)
//   correction-requested  flagged for correction (never shown)
//   revoked               an approval, rejection or flag was withdrawn and no
//                         new decision has been recorded (never shown)
//   rejected              rejected (never shown)
// Every review action stamps the record with its audit entry, so a pending
// record that carries one has had its last decision withdrawn.
export function reviewState(record) {
  const status = normalized(record?.verificationStatus);
  if (status === 'verified') return 'verified';
  if (status === 'rejected') return 'rejected';
  if (status === 'pending' || status === 'unverified') {
    if (record.correctionRequested === true) return 'correction-requested';
    if (clean(record.reviewAuditId)) return 'revoked';
    return 'pending';
  }
  return 'unknown';
}

const REVIEW_EXCLUSIONS = {
  rejected: 'Rejected during physician review',
  'correction-requested': 'Correction requested during physician review',
  revoked: 'Physician review decision revoked; awaiting a new review',
  unknown: 'Verification status not recognised',
};

// A series is offered only when all of its records share one displayable
// state. One rejected, flagged or revoked record removes the whole series,
// so a partly reviewed curve is never drawn.
function seriesReviewExclusion(states) {
  for (const state of ['rejected', 'correction-requested', 'revoked', 'unknown']) if (states.has(state)) return REVIEW_EXCLUSIONS[state];
  return states.size > 1 ? 'Records of one series do not share one verification status; needs review' : null;
}

// Wording for the verification state of a displayed series.
export function describeVerification(trajectory) {
  const verified = normalized(trajectory?.verificationStatus) === 'verified';
  return verified
    ? { pending: false, status: 'clinically verified', caveat: 'These approximate graph measurements have been clinically verified against the published figure.', limitation: 'Values are approximate readings of the published graph and have been clinically verified.' }
    : { pending: true, status: 'pending clinical verification', caveat: 'These approximate measurements are pending clinical verification.', limitation: 'Values are approximate and not clinically verified.' };
}

function seriesIdentity(record) {
  return [
    record.trial?.nctNumber,
    record.treatmentArm,
    medicationName(record),
    record.targetDose,
    record.doseUnits,
    routeFamily(record.administrationRoute),
    normalized(record.formulation),
    diabetesStatus(record.diabetesStatus, record.diabetesEligibility),
    record.diabetesStatus,
    record.diabetesEligibility,
    record.analysisPopulation,
    record.subgroup,
    record.observationPeriod,
    record.estimand,
    record.measurementType,
    record.measurementQuality,
    record.verificationStatus,
    record.startingReference,
    record.sourceFigure,
    record.sourcePanel,
    record.extractionFigureLabel,
    record.statisticalMethodology,
    record.missingDataMethod,
    record.treatmentDurationWeeks,
  ].map((value) => clean(value)).join('|');
}

// Decides whether a series can be offered and on what basis, from API
// metadata only (no trial names). Returns { basis } or { reason }.
//  - Observed means for the on-treatment period, and means modelled under an
//    efficacy estimand, describe weight change while taking the medication.
//  - Observed in-trial means also count measurements after treatment was
//    stopped. They are provisionally accepted here and kept only when the
//    same arm has no on-treatment or efficacy series (see the catalogue), and
//    are always labelled as in-trial.
//  - Treatment-regimen (treatment-policy) series and any other analysis are
//    never offered.
function methodBasis(record) {
  const measurementType = normalized(record.measurementType);
  const estimand = normalized(record.estimand);
  const observationPeriod = normalized(record.observationPeriod);
  if (/treatment[- ]regimen|treatment[- ]policy/.test(estimand)) return { reason: 'Treatment-regimen estimand; kept separate from efficacy trajectories' };
  if (measurementType === 'observed-mean') {
    if (observationPeriod === 'on-treatment') return { basis: 'observed-on-treatment' };
    if (observationPeriod === 'in-trial') return { basis: 'observed-in-trial' };
    return { reason: `Observed series with an unsupported observation period: ${clean(record.observationPeriod) || 'not recorded'}` };
  }
  if (measurementType === 'model-estimated-longitudinal-mean') {
    if (/efficacy/.test(estimand)) return { basis: 'model-efficacy-estimand' };
    // Adjusted (least-squares) means with no estimand recorded: only the two
    // analyses a clinician has approved by name are eligible. Any other,
    // including last observation carried forward, is never offered.
    if (!estimand && observationPeriod === 'observed cases at each visit') return { basis: 'adjusted-mean-observed-cases' };
    if (!estimand && observationPeriod === 'on-treatment, completers') return { basis: 'adjusted-mean-completers' };
    return { reason: 'Model-estimated series without an efficacy estimand' };
  }
  return { reason: `Unsupported measurement type: ${clean(record.measurementType) || 'not recorded'}` };
}

function recordExclusionReason(record, allowlist, trialDocuments) {
  const medication = medicationName(record).toLowerCase();
  // Trial design rules use the tracker's trial document when it is supplied,
  // because trajectory records carry only the trial name and registry number.
  const trialDocument = trialDocuments.get(clean(record.trial?.nctNumber).toLowerCase()) ?? record.trial;
  const design = trialExclusion(trialDocument);
  if (design) return design.reason;
  if (!clean(record.treatmentArm)) return 'No treatment arm recorded';
  if (!medication || /\bplacebo\b/i.test(record.treatmentArm)) return 'Placebo or no active medication; not an active medication comparison';
  if (!allowlist.has(medication)) return 'Medication is not in the application allowlist (includes single ingredients of a combination)';
  if (!(Number(record.targetDose) > 0) || !clean(record.doseUnits) || !routeFamily(record.administrationRoute)) return 'Target dose, dose units or administration route missing';
  if (record.subgroup) return 'Subgroup analysis';
  const observation = observationExclusion({ observationPeriod: record.observationPeriod, week: record.weekSinceRandomization, treatmentDurationWeeks: record.treatmentDurationWeeks });
  if (observation) return observation.reason;
  return methodBasis(record).reason ?? null;
}

// Compares the recorded source figure/panel with the free-text extraction
// label so a disagreement is surfaced for review instead of hidden.
function sourceLocation(record) {
  const figure = clean(record.sourceFigure);
  const panel = clean(record.sourcePanel);
  const extractionLabel = clean(record.extractionFigureLabel);
  const label = [figure, panel && `panel ${panel}`].filter(Boolean).join(', ');
  const figureNumber = figure.match(/(\d+)/)?.[1];
  const labelled = extractionLabel.match(/figure\s*(\d+)\s*([a-z])?\b/i);
  const conflict = Boolean(labelled && figureNumber && (labelled[1] !== figureNumber || (labelled[2] && panel && labelled[2].toLowerCase() !== panel.toLowerCase())));
  return { label, extractionLabel, conflict, journalPage: record.sourceJournalPage ?? null };
}

function toTrajectory(records) {
  const first = records[0];
  const durationWeeks = Number(first.treatmentDurationWeeks);
  if (!(durationWeeks > 0)) throw new Error(`Trajectory ${first.treatmentArm} has no valid treatment duration.`);
  const points = records.map((record) => {
    const week = Number(record.weekSinceRandomization);
    const rawMean = record.displayPercentageBodyWeightChange;
    if (!Number.isFinite(week) || week < 0 || week > durationWeeks || rawMean == null || rawMean === '' || !Number.isFinite(Number(rawMean))) {
      throw new Error(`Trajectory ${first.treatmentArm} contains a missing or invalid published observation.`);
    }
    const original = record.rawSourceMeasurement?.originalRecord ?? {};
    return {
      week,
      mean: Number(rawMean),
      // false only when the source record says the visit week was inferred
      // and not confirmed against a published visit schedule.
      weekConfirmed: original.visitWeekConfirmedAgainstPublishedSchedule !== false,
      weekSource: clean(original.visitWeekSource),
      sampleSize: Number.isFinite(record.sampleSize) ? record.sampleSize : null,
      extractionMethod: clean(record.extractionMethod),
      recalculationDifference: Number.isFinite(record.recalculationDifferencePercentagePoints) ? record.recalculationDifferencePercentagePoints : null,
      sourceRecordId: clean(record._id),
      originalExtractedValue: record.originalExtractedValue ?? null,
      sourceJournalPage: record.sourceJournalPage ?? null,
      sourcePdfPageIndex: record.sourcePdfPageIndex ?? null,
      digitizationUncertainty: record.digitizationUncertainty ?? null,
    };
  }).sort((left, right) => left.week - right.week);
  for (let index = 1; index < points.length; index++) {
    if (points[index].week === points[index - 1].week) {
      if (points[index].mean !== points[index - 1].mean) throw new Error(`Trajectory ${first.treatmentArm} contains conflicting values at week ${points[index].week}.`);
      throw new Error(`Trajectory ${first.treatmentArm} contains a duplicate observation at week ${points[index].week}.`);
    }
  }
  if (!points.length) throw new Error('A development trajectory cannot be empty.');
  const medication = medicationName(first).toLowerCase();
  const components = combinationComponents(medication, first.treatmentArm);
  if (combinationIngredients(medication).length) {
    if (!components) throw new Error('Combination arm does not state a dose for each ingredient.');
    if (!components.some((item) => item.dose === Number(first.targetDose) && item.unit === normalized(first.doseUnits))) throw new Error('Combination arm doses do not agree with the recorded target dose.');
  }
  const source = sourceLocation(first);
  const extractionMethods = [...new Set(points.map((point) => point.extractionMethod).filter(Boolean))];
  const basis = methodBasis(first).basis;
  const unconfirmedWeeks = points.filter((point) => !point.weekConfirmed).map((point) => point.week);
  const uncertainty = first.digitizationUncertainty;
  const largestRecalculation = Math.max(0, ...points.map((point) => Math.abs(point.recalculationDifference ?? 0)));
  // Unresolved extraction and methodology issues, stated from the records.
  const reviewFlags = [
    basis === 'adjusted-mean-completers' && 'Completers analysis: only participants who completed treatment and had a final weight measured on study drug are included. Participants who stopped early are not represented.',
    basis === 'adjusted-mean-observed-cases' && 'Observed-cases analysis: each visit counts only participants with a weight measured at that visit. This is not the study’s primary analysis population.',
    basis === 'observed-in-trial' && 'In-trial observation period: these means include measurements taken after some participants stopped treatment. No on-treatment series is available for this arm.',
    unconfirmedWeeks.length > 0 && `Visit weeks ${unconfirmedWeeks.join(', ')} were inferred from position on the time axis and are not confirmed against a published visit schedule. No difference is calculated at those weeks.`,
    source.conflict && `Source label conflict: recorded as ${source.label}, but the extraction label reads “${source.extractionLabel}”. Needs source review.`,
    uncertainty && uncertainty.value == null && 'Digitization uncertainty has not been quantified.',
    uncertainty && uncertainty.value != null && normalized(uncertainty.validationStatus) !== 'validated' && `Digitization uncertainty of ±${uncertainty.value} ${clean(uncertainty.units)} is ${clean(uncertainty.validationStatus) || 'not validated'}.`,
    largestRecalculation >= 0.1 && `An independent recalculation differs from the plotted values by up to ${largestRecalculation.toFixed(2)} percentage points.`,
    extractionMethods.length > 1 && `Points were extracted by more than one method: ${extractionMethods.join('; ')}.`,
    points[0].week !== 0 && 'No week 0 (baseline) point is recorded for this series.',
  ].filter(Boolean);
  const publication = first.publication && typeof first.publication === 'object' ? {
    title: clean(first.publication.title),
    doi: clean(first.publication.doi),
    pmid: clean(first.publication.pmid),
  } : null;
  const sourceRecordIds = records.map((record) => clean(record._id)).filter(Boolean);
  const id = [clean(first.trial?.nctNumber), clean(first.treatmentArm), clean(first.observationPeriod), clean(first.estimand), clean(first.measurementType), diabetesStatus(first.diabetesStatus, first.diabetesEligibility)].join('|');
  return {
    id,
    developmentOnly: true,
    name: clean(first.trial?.trialName) || 'Unnamed trial',
    trialNctNumber: clean(first.trial?.nctNumber),
    armName: clean(first.treatmentArm),
    medicationGenericName: medication,
    components,
    comparisonBasis: basis,
    reviewFlags,
    extractionMethods,
    targetDose: `${Number(first.targetDose)} ${clean(first.doseUnits)}`,
    targetDoseValue: Number(first.targetDose),
    doseUnit: clean(first.doseUnits),
    route: clean(first.administrationRoute),
    routeFamily: routeFamily(first.administrationRoute),
    formulation: clean(first.formulation),
    diabetes: diabetesStatus(first.diabetesStatus, first.diabetesEligibility),
    diabetesStatus: clean(first.diabetesStatus),
    diabetesEligibility: clean(first.diabetesEligibility),
    population: clean(first.diabetesStatus),
    analysisPopulation: clean(first.analysisPopulation),
    subgroup: first.subgroup ?? null,
    durationWeeks,
    timeOrigin: 'randomization',
    followUpDurationWeeks: Number(first.followUpDurationWeeks) || null,
    observationPeriod: clean(first.observationPeriod),
    estimand: clean(first.estimand),
    measurementType: clean(first.measurementType),
    measurementQuality: clean(first.measurementQuality),
    verificationStatus: clean(first.verificationStatus),
    startingReference: clean(first.startingReference),
    statisticalMethodology: clean(first.statisticalMethodology),
    missingDataMethod: clean(first.missingDataMethod),
    extractionMethod: extractionMethods.join('; '),
    doseEscalationSchedule: clean(first.doseEscalationSchedule),
    digitizationUncertainty: first.digitizationUncertainty ?? null,
    outcome: clean(first.outcome),
    outcomeUnit: clean(first.outcomeUnit),
    sourceFigure: clean(first.sourceFigure),
    sourcePanel: clean(first.sourcePanel),
    extractionFigureLabel: clean(first.extractionFigureLabel),
    sourceLocation: source,
    targetDoseDescription: clean(first.targetDoseDescription),
    sourceRecordIds,
    trialMetadata: {
      nctNumber: clean(first.trial?.nctNumber),
      primaryPublication: publication,
    },
    points,
  };
}

const seriesSummary = (record) => [clean(record.trial?.trialName) || clean(record.trial?.nctNumber) || 'Unnamed trial', clean(record.treatmentArm) || 'No arm', clean(record.observationPeriod), clean(record.estimand), clean(record.measurementType)].filter(Boolean).join(' · ');

// Builds the comparison catalogue from the raw development records. Every
// record is either placed in exactly one eligible series or counted under an
// exclusion reason. A series with invalid data is dropped on its own, so one
// incomplete future trial cannot remove or alter another trial's series.
// Step 1 of the catalogue: every series that passes the scientific and
// eligibility rules. Curation (step 2) then keeps only approved references.
export function buildEligibleSeries(records, { trials = [] } = {}) {
  if (!Array.isArray(records)) throw new Error('The development trajectory endpoint did not return a list.');
  const allowlist = new Set(ALLOWED_MEDICATIONS.map((item) => item.genericName.toLowerCase()));
  const trialDocuments = new Map(trials.filter((trial) => clean(trial?.nctNumber)).map((trial) => [clean(trial.nctNumber).toLowerCase(), trial]));
  const groups = new Map();
  const excludedBySeries = new Map();
  const exclude = (record, reason, count = 1) => {
    const key = `${seriesSummary(record)}|${reason}`;
    const entry = excludedBySeries.get(key) ?? { series: seriesSummary(record), reason, observationCount: 0 };
    entry.observationCount += count;
    excludedBySeries.set(key, entry);
  };
  // Review states of each series, counted over all of its records whatever
  // their status, so the decision is made for the series as a whole.
  const reviewKey = (record) => seriesIdentity({ ...record, verificationStatus: '' });
  const reviewStates = new Map();
  for (const record of records) {
    if (!record || typeof record !== 'object') continue;
    const key = reviewKey(record);
    if (!reviewStates.has(key)) reviewStates.set(key, new Set());
    reviewStates.get(key).add(reviewState(record));
  }
  for (const record of records) {
    if (!record || typeof record !== 'object') continue;
    const reason = recordExclusionReason(record, allowlist, trialDocuments) ?? seriesReviewExclusion(reviewStates.get(reviewKey(record)));
    if (reason) { exclude(record, reason); continue; }
    const key = seriesIdentity(record);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  const built = [];
  for (const group of groups.values()) {
    try {
      built.push({ trajectory: toTrajectory(group), group });
    } catch (error) {
      exclude(group[0], error.message, group.length);
    }
  }
  // Two series that cannot be told apart by their identifying metadata are
  // ambiguous; neither is offered.
  const idCounts = new Map();
  for (const { trajectory } of built) idCounts.set(trajectory.id, (idCounts.get(trajectory.id) ?? 0) + 1);
  // An observed in-trial series is kept only when the same trial arm has no
  // on-treatment or efficacy-estimand series to prefer.
  const armKey = (trajectory) => `${trajectory.trialNctNumber}|${trajectory.armName}`;
  const armsWithPreferredSeries = new Set(built.filter(({ trajectory }) => trajectory.comparisonBasis !== 'observed-in-trial').map(({ trajectory }) => armKey(trajectory)));
  const trajectories = [];
  for (const { trajectory, group } of built) {
    if (idCounts.get(trajectory.id) > 1) exclude(group[0], 'Inconsistent metadata within one series; needs source review', group.length);
    else if (trajectory.comparisonBasis === 'observed-in-trial' && armsWithPreferredSeries.has(armKey(trajectory))) exclude(group[0], 'Observed in-trial series not used: an on-treatment series is available for this arm', group.length);
    else trajectories.push(trajectory);
  }
  trajectories.sort((left, right) => left.name.localeCompare(right.name) || left.armName.localeCompare(right.armName, undefined, { numeric: true }) || left.observationPeriod.localeCompare(right.observationPeriod));
  return { trajectories, excluded: [...excludedBySeries.values()] };
}

// Step 2: the catalogue served to the application. Only series named in the
// curated clinical reference configuration are kept, so a newly imported
// trial never appears until it is explicitly approved there.
export function adaptDevelopmentCatalogue(records, { trials = [], references = CLINICAL_REFERENCES } = {}) {
  const { trajectories: eligible, excluded } = buildEligibleSeries(records, { trials });
  const trajectories = eligible.filter((trajectory) => isApprovedSeries(trajectory, references));
  const notApproved = eligible.filter((trajectory) => !isApprovedSeries(trajectory, references)).map((trajectory) => ({
    series: [trajectory.name, trajectory.armName, trajectory.observationPeriod, trajectory.estimand, trajectory.measurementType].filter(Boolean).join(' · '),
    reason: 'Eligible series that is not an approved clinical reference',
    observationCount: trajectory.points.length,
  }));
  return { trajectories, excluded: [...excluded, ...notApproved] };
}

export const adaptDevelopmentTrajectories = (records, options) => adaptDevelopmentCatalogue(records, options).trajectories;

// Plain-language description of how a series was measured, taken from its
// own metadata, so observed and model-estimated values are never confused.
export function describeMeasurement(trajectory) {
  const type = normalized(trajectory?.measurementType);
  if (type === 'observed-mean') {
    const period = clean(trajectory.observationPeriod) || 'observation period not specified';
    if (trajectory.comparisonBasis === 'observed-in-trial') {
      return {
        kind: 'observed',
        label: 'Observed mean · in-trial period (includes time after stopping treatment)',
        explanation: 'Observed in-trial means: averages of the weights actually measured at each visit for all participants still in the trial, including those who had stopped treatment. This is not an on-treatment curve. No statistical model fills in missing measurements.',
      };
    }
    return {
      kind: 'observed',
      label: `Observed mean · ${period} period`,
      explanation: `Observed means: averages of the weights actually measured at each visit during the ${period} period. No statistical model fills in missing measurements.`,
    };
  }
  if (type === 'model-estimated-longitudinal-mean' && ['adjusted-mean-observed-cases', 'adjusted-mean-completers'].includes(trajectory.comparisonBasis)) {
    const completers = trajectory.comparisonBasis === 'adjusted-mean-completers';
    return {
      kind: 'model-estimated',
      label: completers ? 'Adjusted (least-squares) mean · participants who completed treatment' : 'Adjusted (least-squares) mean · observed cases at each visit',
      explanation: `${completers
        ? 'Adjusted means among completers: least-squares means from the trial’s statistical model for participants who completed treatment. Participants who stopped early are not included.'
        : 'Adjusted means of observed cases: least-squares means from the trial’s statistical model for participants with a weight measured at each visit. Participants without a measurement at a visit are not counted at that visit.'} These are model-adjusted values, not simple averages of measured weights. Recorded method: ${clean(trajectory.statisticalMethodology) || 'not recorded'}.`,
    };
  }
  if (type === 'model-estimated-longitudinal-mean') {
    const estimand = clean(trajectory.estimand) || 'estimand not specified';
    return {
      kind: 'model-estimated',
      label: `Model-estimated mean · ${estimand}`,
      explanation: `Model-estimated means (${estimand}): values produced by the trial’s statistical model, not simple averages of measured weights. Recorded method: ${clean(trajectory.statisticalMethodology) || 'not recorded'}.`,
    };
  }
  return { kind: 'other', label: clean(trajectory?.estimand) || clean(trajectory?.measurementType) || 'Measurement method not recorded', explanation: '' };
}

function hasSpecificFormulation(value, route) {
  const text = normalized(value);
  if (!text || text === normalized(route) || /not specified|unspecified|not reported|not separately stated/.test(text)) return false;
  return true;
}

function formulationCompatible(patientFormulation, trialFormulation, route) {
  if (!hasSpecificFormulation(patientFormulation, route) || !hasSpecificFormulation(trialFormulation, route)) return true;
  const simplify = (value) => normalized(value)
    .replace(/subcutaneous|subcut|once weekly|weekly|injection|injector|prefilled|pen/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const patient = simplify(patientFormulation);
  const study = simplify(trialFormulation);
  return !patient || !study || patient === study || patient.includes(study) || study.includes(patient);
}

export function developmentTrajectoryMatches(trajectory, patient, medication) {
  if (!trajectory || !medication) return false;
  const genericName = medication.genericName?.toLowerCase().trim();
  if (!genericName || trajectory.medicationGenericName !== genericName) return false;
  if (Number(trajectory.targetDoseValue) !== Number(patient.dose)) return false;
  if (normalized(trajectory.doseUnit) !== normalized(patient.doseUnit)) return false;
  const route = routeFamily(patient.formulationRoute);
  if (!route || route !== trajectory.routeFamily) return false;
  // A medication offered as one fixed presentation has a patient-facing
  // label that no study words the same way. It is matched on substance
  // instead: the study arm must state the same daily dose of every
  // ingredient. Otherwise the formulation wording is compared as before.
  if (patient.fixedComponents) {
    if (!sameComponents(trajectory.components, patient.fixedComponents)) return false;
  } else if (!formulationCompatible(patient.formulationLabel, trajectory.formulation, patient.formulationRoute)) return false;
  if (!diabetesPopulationMatches(trajectory.diabetes, patient.diabetes)) return false;
  return true;
}

export function hasDevelopmentTrajectoryForMedication(trajectories, medication) {
  const genericName = medication?.genericName?.toLowerCase().trim();
  return Boolean(genericName && trajectories?.some((trajectory) => trajectory.medicationGenericName === genericName));
}
