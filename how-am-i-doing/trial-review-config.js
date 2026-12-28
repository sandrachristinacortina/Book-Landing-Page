// Trials held out of every patient comparison (pending trajectories and
// verified results) until clinical review is complete. Remove an entry here
// to release a trial; nothing else in the application names these trials.
export const TRIALS_HELD_FOR_CLINICAL_REVIEW = [
  { nctNumber: 'NCT01557166', trialName: 'SCALE Sleep Apnea' },
  { nctNumber: 'NCT02963935', trialName: 'SCALE IBT' },
];

const key = (value) => String(value ?? '').trim().toLowerCase();
export function isHeldForClinicalReview(trial) {
  const nct = key(trial?.nctNumber);
  const name = key(trial?.trialName ?? trial?.name);
  return TRIALS_HELD_FOR_CLINICAL_REVIEW.some((item) => (nct && key(item.nctNumber) === nct) || (name && key(item.trialName) === name));
}
