// Patient-facing educational messages for known evidence gaps. Each entry is
// shown in place of the generic "no comparable data" message when the
// person's selection matches `when` and no comparable trial was found. To
// cover another evidence gap, add an entry here; no rendering code changes.
//
// `when` fields:
//   genericName  tracker generic name (exact; a combination is a different name)
//   route        route family: 'subcutaneous' or 'oral'
//   doses        list of { value, unit }; any one may match
//   diabetes     'yes' or 'no', or ['yes', 'no'] when the message applies to both
// `citation` (optional) is the study the message names. It is listed under
// View the science; no result from it is shown or compared.
// `keepSelectable: true` adds any of `doses` that the reference data does not
// already list to the matching formulation's dose dropdown, so the person can
// still choose it and see this message.
import { routeFamily } from './route.js';

export const EDUCATIONAL_MESSAGES = [
  {
    id: 'semaglutide-sc-lower-dose-without-diabetes',
    when: {
      genericName: 'semaglutide',
      route: 'subcutaneous',
      doses: [{ value: 1, unit: 'mg' }],
      diabetes: 'no',
    },
    keepSelectable: true,
    heading: 'What do we know about your dose?',
    paragraphs: [
      { text: 'Weight loss has been demonstrated at lower doses of semaglutide. However, there is limited long-term research evaluating this particular dose in people without diabetes. We therefore don’t have a reliable clinical trial average against which to compare your progress.' },
      { text: 'This does not mean your medication isn’t working or that you need a higher dose.', emphasis: true },
    ],
  },
  {
    id: 'semaglutide-sc-1-7-mg-step-6',
    when: {
      genericName: 'semaglutide',
      route: 'subcutaneous',
      doses: [{ value: 1.7, unit: 'mg' }],
      diabetes: ['yes', 'no'],
    },
    keepSelectable: true,
    heading: 'What do we know about this dose?',
    paragraphs: [
      { text: 'Semaglutide 1.7 mg has been studied for weight management in Japanese and Korean adults in the STEP 6 clinical trial. Because the study population differs from those in our other reference trials, we haven’t included a direct comparison.' },
      { text: 'You can still track your individual progress below.' },
    ],
    citation: {
      trialName: 'STEP 6',
      nctNumber: 'NCT03811574',
      authors: 'Kadowaki T, Isendahl J, Khalid U, et al.; STEP 6 investigators',
      title: 'Semaglutide once a week in adults with overweight or obesity, with or without type 2 diabetes in an east Asian population (STEP 6): a randomised, double-blind, double-dummy, placebo-controlled, phase 3a trial',
      journal: 'The Lancet Diabetes & Endocrinology',
      year: 2022,
      volume: '10',
      pages: '193-206',
      doi: '10.1016/S2213-8587(22)00008-0',
    },
  },
];

const text = (value) => String(value ?? '').trim().toLowerCase();
const doseMatches = (configured, value, unit) => Number(configured.value) === Number(value) && text(configured.unit) === text(unit);

// Returns the message for this exact selection, or null. Every condition
// must match; nothing is inferred from a nearby dose, route or medication.
export function findEducationalMessage({ genericName, route, dose, doseUnit, diabetes } = {}, messages = EDUCATIONAL_MESSAGES) {
  if (dose === '' || dose == null || !Number.isFinite(Number(dose))) return null;
  return messages.find(({ when }) => text(when.genericName) === text(genericName)
    && when.route === routeFamily(route)
    && [].concat(when.diabetes).includes(diabetes)
    && when.doses.some((item) => doseMatches(item, dose, doseUnit))) ?? null;
}

// Returns a copy of the medication list in which every `keepSelectable`
// message dose is present in the matching formulation's dose list.
export function withSelectableMessageDoses(medications, messages = EDUCATIONAL_MESSAGES) {
  return medications.map((medication) => {
    const relevant = messages.filter((message) => message.keepSelectable && text(message.when.genericName) === text(medication.genericName));
    if (!relevant.length) return medication;
    return {
      ...medication,
      formulations: medication.formulations.map((formulation) => {
        const additions = relevant
          .filter((message) => message.when.route === routeFamily(formulation.route))
          .flatMap((message) => message.when.doses)
          .filter((dose, index, all) => all.findIndex((item) => doseMatches(item, dose.value, dose.unit)) === index)
          .filter((dose) => !formulation.doses.some((existing) => doseMatches(dose, existing.value, existing.unit)))
          .map((dose) => ({ value: dose.value, unit: dose.unit, label: `${dose.value} ${dose.unit}` }));
        return additions.length ? { ...formulation, doses: [...formulation.doses, ...additions] } : formulation;
      }),
    };
  });
}
