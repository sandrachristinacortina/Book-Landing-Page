// Plain-language descriptions of the study line (graph and "Study reference"
// card) and of the published intention-to-treat result, which is shown only
// inside View the science.
// Each graph methodology has its own wording; they are never described alike.

export const PUBLISHED_RESULT_NOTE = 'This result includes participants who discontinued treatment during the study.';
export const REFERENCE_POINT_REASSURANCE = 'The clinical trial average is a reference point. It is not a personal weight-loss target or a measure of whether your treatment is successful.';

// Shown beneath the graph for every selection.
export const PATIENT_REASSURANCE = {
  heading: 'Everyone responds differently.',
  body: 'The clinical trial average is not a personal weight-loss target or a measure of success. Your response to treatment also includes changes in hunger, appetite, metabolic health and quality of life.',
};

// `patient` is the short everyday-language sentence shown beneath the graph
// and `cardNote` the line under the "Study reference" card. The longer
// statistical wording (`explanation`, `whyDifferent`) is shown only inside
// View the science. A model estimate is never worded as a measurement.
export const GRAPH_METHODS = {
  'observed-on-treatment': {
    title: 'Observed on-treatment measurements',
    patient: 'The “Study participants” line shows the average weight change measured in study participants while they were still taking the medication.',
    cardNote: 'Average measured in participants who were still taking the medication.',
    short: 'observed on-treatment measurements',
    explanation: 'Each point on the trial curve is the average of weights actually measured at that visit among participants who were still taking the study medication. Measurements taken after a participant stopped the medication are not included.',
    whyDifferent: 'The graph shows observed on-treatment measurements: averages of weights measured while participants were still taking the medication. People who stopped the medication no longer count towards the graph after stopping, but they still count in the published result. For that reason the graph can show more weight loss than the published result.',
  },
  'model-efficacy-estimand': {
    title: 'Model-estimated efficacy trajectory',
    patient: 'The “Study participants” line shows the study’s estimate of the average weight change if participants had kept taking the medication as planned. It is an estimate, not a direct average of measured weights.',
    cardNote: 'Study estimate if participants kept taking the medication as planned. Not a direct measurement.',
    short: 'a model-estimated efficacy trajectory',
    explanation: 'Each point on the trial curve is an estimate from the study’s statistical model of the average weight change if participants had continued taking the medication as intended. These are modelled values, not direct averages of measured weights.',
    whyDifferent: 'The graph shows a model-estimated efficacy trajectory: the study’s statistical model estimates what the average weight change would have been if participants had continued taking the medication as intended. The published result instead reflects what happened to everyone, including those who stopped. For that reason the graph can show more weight loss than the published result.',
  },
  'adjusted-mean-observed-cases': {
    title: 'Adjusted means of observed cases at each visit',
    patient: 'The “Study participants” line shows the study’s adjusted average weight change among participants who had a weight recorded at each visit. People who had left the study by a visit are not counted at that visit.',
    cardNote: 'Adjusted study average among participants with a weight recorded at that visit.',
    short: 'adjusted means of observed cases at each visit',
    explanation: 'Each point on the trial curve is a least-squares mean from the study’s statistical model, calculated among participants who had a body weight recorded at that visit. Participants without a recorded weight at a visit are not counted at that visit. These are model-adjusted values, not simple averages.',
    whyDifferent: 'The graph shows adjusted means of observed cases: at each visit, only participants with a recorded weight are counted. The study’s main published result used a different approach, carrying forward the last recorded weight of people who stopped early, so it counts more participants and can show less weight loss than the graph.',
  },
  'adjusted-mean-completers': {
    title: 'Adjusted means among participants who completed treatment',
    patient: 'The “Study participants” line shows the study’s adjusted average weight change among participants who completed the full course of treatment. People who stopped treatment early are not included, so the line may show more weight loss than the study as a whole.',
    cardNote: 'Adjusted study average among participants who completed treatment only.',
    short: 'adjusted means among participants who completed treatment',
    explanation: 'Each point on the trial curve is a least-squares mean from the study’s statistical model, calculated only among participants who completed treatment and had a final body weight recorded while taking the study medication. Participants who stopped early are not included. These are model-adjusted values, not simple averages.',
    whyDifferent: 'The graph shows a completers analysis: only participants who completed treatment are counted. The study’s main published result used a different approach, carrying forward the last recorded weight of people who stopped early, so it counts more participants and can show less weight loss than the graph.',
  },
  'observed-in-trial': {
    title: 'Observed in-trial measurements',
    patient: 'The “Study participants” line shows the average weight change measured at study visits among everyone who attended, including people who had stopped the medication.',
    cardNote: 'Average measured at study visits, including people who had stopped the medication.',
    short: 'observed in-trial measurements',
    explanation: 'Each point on the trial curve is the average of weights actually measured at that visit among all participants who attended, including those who had stopped the study medication. No statistical model fills in missing measurements.',
    whyDifferent: 'The graph shows observed in-trial measurements: averages of weights measured at each visit among everyone who attended, including people who had stopped the medication. Like the published result, it includes people who stopped treatment. It can still differ, because the graph uses only the measurements that were taken, while the published result uses a statistical analysis to account for every participant who started the study, including those with missing measurements.',
  },
};

export const graphMethodFor = (trajectory) => GRAPH_METHODS[trajectory?.comparisonBasis] ?? null;

// The one short explanation beneath the graph, worded for the methodology
// of the selected study line.
export function graphExplanation({ trajectory }) {
  const method = graphMethodFor(trajectory);
  return method ? `${method.patient} The study reference above is the last point on this line.` : '';
}

const estimandKind = (endpoint) => (/policy/i.test(endpoint?.estimandName ?? '') ? 'treatment-policy' : 'treatment-regimen');

// Paragraphs for "Why are the numbers different?", tailored to the analysis
// method of the selected graph. Works with an endpoint only (no graph), a
// graph only (no published result), or both.
export function whyNumbersDiffer({ endpoint, trajectory, endpointText }) {
  const method = graphMethodFor(trajectory);
  const paragraphs = [];
  if (endpoint) {
    paragraphs.push({ text: `The published clinical trial average (${endpointText}) is the study’s main result. It is an intention-to-treat analysis, called the ${estimandKind(endpoint)} estimand: it counts everyone who was assigned to the medication, including participants who stopped taking it during the study.` });
  }
  if (method) paragraphs.push({ text: method.whyDifferent });
  if (endpoint && method) {
    paragraphs.push({ text: 'The two numbers answer different questions, so they are not expected to match. The graph is shown for education about how weight changed over time. Neither number has been adjusted to agree with the other.' });
  }
  if (endpoint && !method) paragraphs.push({ text: 'No educational trial graph is shown for this treatment at the moment, so only the published result is displayed.' });
  if (!paragraphs.length) return [];
  paragraphs.push({ text: REFERENCE_POINT_REASSURANCE, emphasis: true });
  return paragraphs;
}
