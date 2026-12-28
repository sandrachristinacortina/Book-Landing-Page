// Version of the data contract between this application's server (server.js)
// and its page. Increase it whenever the server's responses change shape.
// The page refuses to show results from a server process that reports a
// different version, which happens when the server was started before the
// code was updated and has not been restarted.
export const REFERENCE_API_VERSION = 3;

export const serverIsCurrent = (runtimeConfig) => runtimeConfig?.referenceApiVersion === REFERENCE_API_VERSION;

// Honest header status for tracker mode: "connected" only when every curated
// published endpoint arrived and, in development mode, the pending
// trajectory catalogue was loaded.
export function referenceStatus({ source, endpoints = [], configuredCount = 0, developmentEnabled = false, trajectoriesUnavailable = false, trajectoryCount = 0 }) {
  if (source !== 'tracker') return { ready: true, text: 'Demonstration references ready' };
  const available = endpoints.filter((item) => item?.status === 'available').length;
  if (available === 0) return { ready: false, text: 'Published trial results unavailable' };
  if (available < configuredCount) return { ready: false, text: `Published results available for ${available} of ${configuredCount} references` };
  if (developmentEnabled && (trajectoriesUnavailable || trajectoryCount === 0)) return { ready: false, text: 'Published results connected · trial graphs unavailable' };
  return { ready: true, text: 'Clinical references connected' };
}
