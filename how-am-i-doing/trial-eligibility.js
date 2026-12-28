// Central eligibility rules for patient comparisons. Every data source
// (pending trajectories and verified tracker results) asks this module
// whether a trial, and then an individual observation, may be compared with
// a person's weight change since starting treatment. Add or change a rule
// here and it applies everywhere; no other file names these designs.
import { isHeldForClinicalReview } from './trial-review-config.js';

const clean = (value) => String(value ?? '').trim();
const designFeatures = (trial) => (Array.isArray(trial?.designFeatures) ? trial.designFeatures : []).map((feature) => clean(feature).toLowerCase());
const hasRecordedRunIn = (trial) => Boolean(trial?.runIn && Object.values(trial.runIn).some((value) => value !== undefined && value !== null && value !== '' && value !== 0));
const RUN_IN_TEXT = /\b(?:run-in|lead-in)\b/i;
const NO_RUN_IN_TEXT = /\b(?:no|without(?: an?)?)\s+(?:run-in|lead-in)\b/i;
const mentionsRunIn = (text) => RUN_IN_TEXT.test(clean(text)) && !NO_RUN_IN_TEXT.test(clean(text));
const timePointText = (result) => [result?.timePoint?.changeFrom, result?.timePoint?.referencePoint, result?.timePoint?.description].map(clean).join(' ');

// Trial-level rules, checked in this order; the first that applies is the
// single recorded reason, so audit categories never overlap.
export const TRIAL_ELIGIBILITY_RULES = [
  {
    id: 'clinical-review-hold',
    reason: 'Trial held from patient comparisons pending clinical review',
    applies: (trial) => isHeldForClinicalReview(trial),
  },
  {
    id: 'randomized-withdrawal',
    reason: 'Randomized withdrawal design: participants were already treated before randomization',
    applies: (trial) => designFeatures(trial).some((feature) => /randomi[sz]ed withdrawal|withdrawal design/.test(feature)),
  },
  {
    id: 'maintenance-after-weight-loss',
    reason: 'Maintenance design following prior weight loss',
    applies: (trial) => designFeatures(trial).some((feature) => /maintenance/.test(feature)),
  },
  {
    id: 'medication-switching',
    reason: 'Medication switching study',
    applies: (trial) => designFeatures(trial).some((feature) => /switch/.test(feature)),
  },
  {
    id: 'weight-loss-run-in',
    reason: 'Weight-loss intervention run-in or lead-in before the measured period',
    applies: (trial, results) => hasRecordedRunIn(trial) || mentionsRunIn(trial?.notes) || results.some((result) => mentionsRunIn(timePointText(result))),
  },
];

// `trial` is a tracker trial document (or at least { trialName, nctNumber });
// `results` are that trial's result documents when available.
export function trialExclusion(trial, results = []) {
  const rule = TRIAL_ELIGIBILITY_RULES.find((item) => item.applies(trial, results));
  return rule ? { id: rule.id, reason: rule.reason } : null;
}

const OFF_TREATMENT_TEXT = /off[- ](?:treatment|drug)|post[- ]treatment|after (?:treatment|study[- ]drug|drug) (?:discontinuation|withdrawal|cessation)|follow-up (?:period|phase)|untreated follow-up/i;

// Observation-level rule: measurements taken after treatment ended are not
// comparable with a person who is still on treatment.
export function observationExclusion({ description, observationPeriod, week, treatmentDurationWeeks } = {}) {
  const afterTreatment = Number.isFinite(Number(week)) && Number(treatmentDurationWeeks) > 0 && Number(week) > Number(treatmentDurationWeeks);
  if (afterTreatment || OFF_TREATMENT_TEXT.test(clean(description)) || OFF_TREATMENT_TEXT.test(clean(observationPeriod))) {
    return { id: 'off-treatment-follow-up', reason: 'Off-treatment follow-up observation' };
  }
  return null;
}
