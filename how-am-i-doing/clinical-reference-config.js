// CLINICAL REFERENCE CONFIGURATION — the single source of truth for which
// clinical trial is used for each patient comparison.
//
// Each medication, route, dose and diabetes status that may be compared has
// exactly ONE line in CLINICAL_REFERENCES below. Nothing else is ever shown:
// a trial imported into the tracker later is ignored until a clinician adds
// a line here, and there is no fallback to any other study.
//
// HOW TO EDIT
//   Add a comparison    copy a line, change the values, save, restart the app.
//   Remove a comparison delete its line (or put // in front of it).
//   Verified only       wrap a line in verifiedOnly( ... ). Its study line is
//                       shown only once the tracker marks that exact series
//                       clinically verified; a pending series is not used.
//   Hold a comparison   wrap its line in hold( ... , 'reason'). A held line is
//                       not compared with anything: no study line, no study
//                       reference and no published result are shown, and no
//                       other study takes its place. Remove the hold( ) wrapper
//                       to release it.
//   Change the trial    change the trial constant and, if needed, the arm name.
//   Add a new trial     add a line to the TRIALS block first:
//                         const NEW_TRIAL = { name: 'NEW TRIAL', nctNumber: 'NCT01234567' };
//
// Each line reads:
//   reference(medication, route, dose in mg, diabetes, trial, arm, analysis, endpoint)
//     medication  tracker generic name, lower case: 'semaglutide',
//                 'tirzepatide', 'orforglipron', 'cagrilintide-semaglutide'
//     route       'subcutaneous' or 'oral'
//     dose        a number. For a combination it is the dose of EACH
//                 ingredient (1.7 means cagrilintide 1.7 mg + semaglutide 1.7 mg)
//     diabetes    'no' (without type 2 diabetes) or 'yes' (with)
//     trial       one of the TRIALS constants (name + registry number)
//     arm         the treatment arm name exactly as the tracker records it
//     analysis    OBSERVED  observed means, on-treatment period
//                 IN_TRIAL  observed means, in-trial period (labelled as such)
//                 MODEL     model-estimated means, efficacy estimand
//                 OBSERVED_CASES  adjusted means, participants measured at each visit
//                 COMPLETERS      adjusted means, participants who completed treatment
//                 (analysis is the series drawn in the educational graph)
//                 The final point of this series is the "Study reference"
//                 card on the dashboard.
//     endpoint    the published intention-to-treat result, shown only inside
//                 View the science:
//                 POLICY(68)   treatment-policy estimand at week 68
//                 REGIMEN(72)  treatment-regimen estimand at week 72
//                 NO_ITT_RESULT  the study published no such result; none is shown
//                 The number itself is never typed here. It is read from the
//                 verified record in the tracker's Results collection for
//                 this trial, arm, estimand and week. If no single verified
//                 record matches, the result is shown as unavailable.
//
// After editing, run `npm test`. The tests check there is one line per
// combination; update the expected list in tests/clinical-reference.test.js
// when you change a mapping on purpose. A line whose trial, arm or analysis
// does not exist in the tracker simply shows "reference study not available".
import { routeFamily } from './route.js';
import { combinationComponents } from './combination.js';

// TRIALS
const STEP_1 = { name: 'STEP 1', nctNumber: 'NCT03548935' };
const STEP_2 = { name: 'STEP 2', nctNumber: 'NCT03552757' };
const COR_I = { name: 'COR-I', nctNumber: 'NCT00532779' };
const COR_DIABETES = { name: 'COR-Diabetes', nctNumber: 'NCT00474630' };
const STEP_UP = { name: 'STEP UP', nctNumber: 'NCT05646706' };
const OASIS_4 = { name: 'OASIS 4', nctNumber: 'NCT05564117' };
const SURMOUNT_1 = { name: 'SURMOUNT-1', nctNumber: 'NCT04184622' };
const SURMOUNT_2 = { name: 'SURMOUNT-2', nctNumber: 'NCT04657003' };
const ATTAIN_1 = { name: 'ATTAIN-1', nctNumber: 'NCT05869903' };
const ATTAIN_2 = { name: 'ATTAIN-2', nctNumber: 'NCT05872620' };
const REDEFINE_1 = { name: 'REDEFINE 1', nctNumber: 'NCT05567796' };
const REDEFINE_2 = { name: 'REDEFINE 2', nctNumber: 'NCT05394519' };
const REDEFINE_9 = { name: 'REDEFINE 9', nctNumber: 'NCT06388187' };

// States the daily dose of EACH ingredient of a combination whose ingredients
// have different doses. The trial arm must state exactly these doses.
const withComponents = (entry, components) => ({ ...entry, components });
// Marks a configured line as usable only with a clinically verified series.
const verifiedOnly = (entry) => ({ ...entry, verifiedOnly: true });
// Marks a configured line as held from patient comparisons, with the reason.
const hold = (entry, reason) => ({ ...entry, hold: reason });
const reference = (medication, route, dose, diabetes, trial, arm, analysis, endpoint) => ({ medication, route, dose, unit: 'mg', diabetes, trial, arm, analysis, endpoint });
const OBSERVED = 'observed-on-treatment';
const IN_TRIAL = 'observed-in-trial';
const MODEL = 'model-efficacy-estimand';
// Adjusted (least-squares) means with no estimand recorded by the study.
const OBSERVED_CASES = 'adjusted-mean-observed-cases';
const COMPLETERS = 'adjusted-mean-completers';
export const ANALYSES = [OBSERVED, IN_TRIAL, MODEL, OBSERVED_CASES, COMPLETERS];
// For a study whose published results include no treatment-policy or
// treatment-regimen estimand. Nothing is shown as its published ITT result.
const NO_ITT_RESULT = null;
// Published intention-to-treat endpoints, named as the tracker names them.
export const ITT_ESTIMANDS = ['Treatment-policy estimand', 'Treatment-regimen estimand'];
const POLICY = (week) => ({ estimand: 'Treatment-policy estimand', week });
const REGIMEN = (week) => ({ estimand: 'Treatment-regimen estimand', week });

const CONFIGURED_REFERENCES = [
  // WITHOUT TYPE 2 DIABETES
  reference('semaglutide', 'subcutaneous', 2.4, 'no', STEP_1, 'Semaglutide 2.4 mg', OBSERVED, POLICY(68)),
  reference('semaglutide', 'subcutaneous', 7.2, 'no', STEP_UP, 'Semaglutide 7.2 mg', OBSERVED, POLICY(72)),
  // OASIS 4: only the verified on-treatment trajectory is accepted. The
  // in-trial curve is never used; until the on-treatment series exists and
  // is verified, no study line is shown and nothing is substituted.
  verifiedOnly(reference('semaglutide', 'oral', 25, 'no', OASIS_4, 'Oral semaglutide 25 mg', OBSERVED, POLICY(64))),
  reference('tirzepatide', 'subcutaneous', 5, 'no', SURMOUNT_1, 'Tirzepatide 5 mg', MODEL, REGIMEN(72)),
  reference('tirzepatide', 'subcutaneous', 10, 'no', SURMOUNT_1, 'Tirzepatide 10 mg', MODEL, REGIMEN(72)),
  reference('tirzepatide', 'subcutaneous', 15, 'no', SURMOUNT_1, 'Tirzepatide 15 mg', MODEL, REGIMEN(72)),
  reference('orforglipron', 'oral', 6, 'no', ATTAIN_1, 'Orforglipron 6 mg', OBSERVED, REGIMEN(72)),
  reference('orforglipron', 'oral', 12, 'no', ATTAIN_1, 'Orforglipron 12 mg', OBSERVED, REGIMEN(72)),
  reference('orforglipron', 'oral', 36, 'no', ATTAIN_1, 'Orforglipron 36 mg', OBSERVED, REGIMEN(72)),
  reference('cagrilintide-semaglutide', 'subcutaneous', 1, 'no', REDEFINE_9, 'Cagrilintide-semaglutide 1.0 mg/1.0 mg', OBSERVED, REGIMEN(68)),
  reference('cagrilintide-semaglutide', 'subcutaneous', 1.7, 'no', REDEFINE_9, 'Cagrilintide-semaglutide 1.7 mg/1.7 mg', OBSERVED, REGIMEN(68)),
  reference('cagrilintide-semaglutide', 'subcutaneous', 2.4, 'no', REDEFINE_1, 'Cagrilintide-semaglutide 2.4 mg/2.4 mg', OBSERVED, POLICY(68)),
  // Bupropion/naltrexone (Contrave), NB32: naltrexone 32 mg + bupropion 360 mg
  // daily. Verified series only. The NB16 arm and the LOCF series are not used.
  verifiedOnly(withComponents(reference('naltrexone-bupropion', 'oral', 32, 'no', COR_I, 'Naltrexone 32 mg plus bupropion 360 mg', OBSERVED_CASES, NO_ITT_RESULT), { naltrexone: 32, bupropion: 360 })),
  // WITH TYPE 2 DIABETES
  verifiedOnly(withComponents(reference('naltrexone-bupropion', 'oral', 32, 'yes', COR_DIABETES, 'Naltrexone 32 mg plus bupropion 360 mg', COMPLETERS, NO_ITT_RESULT), { naltrexone: 32, bupropion: 360 })),
  reference('semaglutide', 'subcutaneous', 1, 'yes', STEP_2, 'Semaglutide 1.0 mg', OBSERVED, POLICY(68)),
  reference('semaglutide', 'subcutaneous', 2.4, 'yes', STEP_2, 'Semaglutide 2.4 mg', OBSERVED, POLICY(68)),
  reference('tirzepatide', 'subcutaneous', 10, 'yes', SURMOUNT_2, 'Tirzepatide 10 mg', MODEL, REGIMEN(72)),
  reference('tirzepatide', 'subcutaneous', 15, 'yes', SURMOUNT_2, 'Tirzepatide 15 mg', MODEL, REGIMEN(72)),
  reference('orforglipron', 'oral', 6, 'yes', ATTAIN_2, 'Orforglipron 6 mg', OBSERVED, REGIMEN(72)),
  reference('orforglipron', 'oral', 12, 'yes', ATTAIN_2, 'Orforglipron 12 mg', OBSERVED, REGIMEN(72)),
  reference('orforglipron', 'oral', 36, 'yes', ATTAIN_2, 'Orforglipron 36 mg', OBSERVED, REGIMEN(72)),
  reference('cagrilintide-semaglutide', 'subcutaneous', 2.4, 'yes', REDEFINE_2, 'Cagrilintide-semaglutide 2.4 mg/2.4 mg', OBSERVED, POLICY(68)),
];

// Active references: the only comparisons the application offers.
export const CLINICAL_REFERENCES = CONFIGURED_REFERENCES.filter((entry) => !entry.hold);
// Held references: configured, but deliberately not compared with anything.
export const HELD_REFERENCES = CONFIGURED_REFERENCES.filter((entry) => entry.hold);

// Study-specific statements shown under View the science, by registry number.
export const STUDY_NOTES = [
  {
    nctNumber: REDEFINE_9.nctNumber,
    note: 'This study allowed participants to adjust their medication dose according to tolerability. The results represent participants assigned to this target dose, including those who received lower doses. The study was not designed to determine which of the two doses was more effective.',
  },
];

const text = (value) => String(value ?? '').trim().toLowerCase();
// Identifies one configured combination; used to pair a reference with its
// published endpoint.
export const referenceKey = (entry) => [entry.medication, entry.route, entry.dose, entry.unit, entry.diabetes].join('|');
const sameTreatment = (entry, { genericName, route, dose, doseUnit, diabetes }) => entry.medication === text(genericName)
  && entry.route === routeFamily(route)
  && Number.isFinite(Number(dose)) && dose !== '' && dose != null && entry.dose === Number(dose)
  && entry.unit === text(doseUnit)
  && entry.diabetes === diabetes;

// The single approved reference for a person's selection, or null.
export function findClinicalReference(selection, references = CLINICAL_REFERENCES) {
  const found = references.filter((entry) => sameTreatment(entry, selection ?? {}));
  return found.length === 1 ? found[0] : null;
}

// The held reference for a person's selection, or null. Used only to explain
// why no comparison is shown; it never supplies data.
export const findHeldReference = (selection, held = HELD_REFERENCES) => held.find((entry) => sameTreatment(entry, selection ?? {})) ?? null;

// Both ingredients and both daily doses must be stated by the trial arm name.
function componentsMatch(expected, trajectory) {
  const stated = combinationComponents(trajectory.medicationGenericName, trajectory.armName);
  const names = Object.keys(expected);
  return Array.isArray(stated) && stated.length === names.length
    && names.every((name) => stated.some((item) => item.ingredient === name && item.dose === expected[name] && item.unit === 'mg'));
}

// True when a trajectory series is exactly the trial, treatment, population
// and analysis that a reference entry names.
export function isSeriesForReference(entry, trajectory) {
  return Boolean(entry && trajectory)
    && text(trajectory.trialNctNumber) === text(entry.trial.nctNumber)
    && text(trajectory.armName) === text(entry.arm)
    && trajectory.comparisonBasis === entry.analysis
    && (!entry.verifiedOnly || text(trajectory.verificationStatus) === 'verified')
    && (!entry.components || componentsMatch(entry.components, trajectory))
    && sameTreatment(entry, { genericName: trajectory.medicationGenericName, route: trajectory.route, dose: trajectory.targetDoseValue, doseUnit: trajectory.doseUnit, diabetes: trajectory.diabetes });
}

export const isApprovedSeries = (trajectory, references = CLINICAL_REFERENCES) => references.some((entry) => isSeriesForReference(entry, trajectory));

// The designated series for a reference entry, or null when it is missing or
// ambiguous. No other series is ever returned in its place.
export function selectReferenceSeries(entry, trajectories) {
  const found = (trajectories ?? []).filter((trajectory) => isSeriesForReference(entry, trajectory));
  return found.length === 1 ? found[0] : null;
}

export const studyNoteFor = (trajectory) => STUDY_NOTES.find((item) => text(item.nctNumber) === text(trajectory?.trialNctNumber ?? trajectory?.trialMetadata?.nctNumber))?.note ?? null;

// Configuration self-check: one entry per treatment combination.
export function clinicalReferenceConfigErrors(references = CLINICAL_REFERENCES) {
  const seen = new Map(); const errors = [];
  for (const entry of references) {
    const key = [entry.medication, entry.route, entry.dose, entry.unit, entry.diabetes].join('|');
    if (seen.has(key)) errors.push(`More than one reference for ${key}`);
    seen.set(key, entry);
    if (!['yes', 'no'].includes(entry.diabetes)) errors.push(`Diabetes must be yes or no for ${key}`);
    if (!entry.trial?.nctNumber || !entry.trial?.name) errors.push(`Trial name and registry number required for ${key}`);
    if (!text(entry.arm)) errors.push(`Treatment arm name required for ${key}`);
    if (entry.endpoint !== null && (!ITT_ESTIMANDS.includes(entry.endpoint?.estimand) || !(Number(entry.endpoint?.week) > 0))) errors.push(`Published endpoint must be POLICY(week) or REGIMEN(week) for ${key}`);
    if (!ANALYSES.includes(entry.analysis)) errors.push(`Unknown analysis for ${key}`);
  }
  return errors;
}
