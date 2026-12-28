// Data source for the static website build. The build script writes this
// file into the published folder as data.js, replacing the development
// version that calls this application's local server.
//
// Everything is read from clinical-data.json, which sits beside the page and
// holds verified, curated study data only. No patient entry is ever sent
// anywhere: this module makes one request, for that file, with no parameters.
import { REFERENCE_API_VERSION } from './app-version.js';

let datasetRequest;
function dataset() {
  datasetRequest ??= fetch(new URL('./clinical-data.json', import.meta.url), { headers: { Accept: 'application/json' }, cache: 'no-cache' }).then((response) => {
    if (!response.ok) throw new Error('Reference data unavailable');
    return response.json();
  });
  return datasetRequest;
}

export async function getReferenceData() {
  return (await dataset()).referenceData;
}

// The bundled study lines are all clinically verified, so they are shown.
export async function getRuntimeConfig() {
  return { referenceApiVersion: REFERENCE_API_VERSION, developmentTrajectoryEnabled: true };
}

export async function getDevelopmentTrajectories() {
  const data = await dataset();
  if (!Array.isArray(data.trajectories)) throw new Error('The study data file is incomplete.');
  return { trajectories: data.trajectories };
}

// Shown if the study data file cannot be loaded.
export const referenceLoadHelp = 'Please refresh the page, or try again later.';

// Only used with demonstration data, which the static build never contains.
export const trialMatches = () => [];
