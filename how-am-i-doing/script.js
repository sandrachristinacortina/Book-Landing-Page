import { fromKg, kgValue, percentageChangeFromBaseline, summarizeWeights, toWeeks, validatePatient } from './calculations.js';
import { getDevelopmentTrajectories, getReferenceData, getRuntimeConfig, referenceLoadHelp, trialMatches } from './data.js';
import { describeMeasurement, describeVerification, developmentTrajectoryMatches } from './trajectory-adapter.js';
import { findClinicalReference, findHeldReference, selectReferenceSeries, studyNoteFor } from './clinical-reference-config.js';
import { formatComponents } from './combination.js';
import { findEducationalMessage, withSelectableMessageDoses } from './educational-messages.js';
import { findPublishedEndpoint, roundPublished } from './endpoint-adapter.js';
import { referenceStatus, serverIsCurrent } from './app-version.js';
import { CLINICAL_REFERENCES } from './clinical-reference-config.js';
import { graphExplanation, graphMethodFor, whyNumbersDiffer } from './analysis-explanations.js';
import { createLinePath, createReferenceZonePaths, signedPercent } from './comparison.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#patient-form');
const state = { data: null, weights: [], unit: 'kg', patient: null, activeTrial: null, designatedReference: null, heldReference: null, endpoint: null, education: null, comparison: null, devTrajectoryEnabled: false, devTrajectories: [], devTrajectoriesUnavailable: false };
const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const fmt = (value, digits = 1) => Number(value).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });

function options(select, items, placeholder, valueOf = (item) => item.id, labelOf = (item) => item.name) {
  select.innerHTML = `<option value="">${placeholder}</option>${items.map((item) => `<option value="${esc(valueOf(item))}">${esc(labelOf(item))}</option>`).join('')}`;
}
function medicationChanged() {
  const medication = state.data.medications.find((item) => item.id === $('#medication').value);
  options($('#formulation'), medication?.formulations ?? [], 'Select formulation', (item) => item.id, (item) => item.label);
  options($('#dose'), [], 'Select dose');
  // A medication with a single formulation has nothing to choose: select it.
  if (medication?.formulations.length === 1) { $('#formulation').value = medication.formulations[0].id; formulationChanged(); }
}
function formulationChanged() {
  const medication = state.data.medications.find((item) => item.id === $('#medication').value);
  const formulation = medication?.formulations.find((item) => item.id === $('#formulation').value);
  const doses = formulation?.doses ?? [];
  options($('#dose'), doses, 'Select dose', (item) => `${item.value}|${item.unit}`, (item) => item.label);
  // Likewise a formulation with a single dose.
  if (doses.length === 1) $('#dose').value = `${doses[0].value}|${doses[0].unit}`;
}
function renderEntries() {
  $('#weight-list').innerHTML = state.weights.map((entry, index) => `<div class="entry-row"><span>Week ${fmt(entry.week)} · ${fmt(fromKg(entry.kg, state.unit))} ${state.unit}</span><button type="button" data-remove-weight="${index}" aria-label="Remove measurement at week ${entry.week}">Remove</button></div>`).join('');
}
function getInput() {
  const totalWeeks = toWeeks($('#total-duration').value, $('#total-unit').value);
  const doseWeeks = $('#dose-duration').value === '' ? null : toWeeks($('#dose-duration').value, $('#dose-unit').value);
  const [doseValue, doseUnit] = $('#dose').value.split('|');
  const medication = state.data.medications.find((item) => item.id === $('#medication').value);
  const formulation = medication?.formulations.find((item) => item.id === $('#formulation').value);
  // A fixed presentation is identified by the daily dose of each ingredient, not by its label.
  const selectedDose = formulation?.doses.find((item) => `${item.value}|${item.unit}` === $('#dose').value);
  return { fixedComponents: selectedDose?.fixedPresentation ? selectedDose.components : null, medication: $('#medication').value, formulation: $('#formulation').value, formulationLabel: formulation?.label ?? '', formulationRoute: formulation?.route ?? '', dose: doseValue, doseUnit, totalWeeks, doseWeeks, startKg: kgValue($('#starting-weight').value, state.unit), currentKg: kgValue($('#current-weight').value, state.unit), diabetes: $('#diabetes').value, weights: state.weights };
}
function submit(event) {
  event.preventDefault();
  const input = getInput();
  const errors = validatePatient(input);
  $('#form-error').textContent = errors.join(' ');
  if (errors.length) { $('#form-error').focus?.(); return; }
  input.date = $('#measurement-date').value;
  state.patient = input;
  showResults();
}
function setText(selector, value) { $(selector).textContent = value; }
function showResults() {
  const p = state.patient; const summary = summarizeWeights(p.startKg, p.currentKg);
  $('#dashboard-empty').hidden = true;
  $('.results-content').hidden = false;
  const absolute = p.currentKg - p.startKg;
  const patientChange = percentageChangeFromBaseline(p.startKg, p.currentKg);
  setText('#your-metric-label', patientChange < 0 ? 'Your weight loss' : patientChange > 0 ? 'Your weight increase' : 'Your weight change');
  setText('#your-metric-value', signedPercent(patientChange));
  setText('#metric-direction', summary.percent > 0 ? 'Decrease from starting body weight' : summary.percent < 0 ? 'Increase from starting body weight' : 'No change from starting body weight');
  setText('#results-absolute', `${absolute > 0 ? '+' : absolute < 0 ? '−' : ''}${fmt(Math.abs(fromKg(absolute, state.unit)))} ${state.unit}`);
  setText('#results-duration', `${fmt(p.totalWeeks)} weeks`);
  const selectedMedication = state.data.medications.find((item) => item.id === p.medication);
  const selection = { genericName: selectedMedication?.genericName, route: p.formulationRoute, dose: p.dose, doseUnit: p.doseUnit, diabetes: p.diabetes };
  if (state.data.source === 'synthetic') {
    // Standalone demonstration mode: labelled synthetic arms only.
    const demo = trialMatches(state.data.trials, p);
    state.designatedReference = null; state.heldReference = null; state.endpoint = null;
    state.activeTrial = demo.length === 1 ? demo[0] : null;
  } else {
    // Curated policy: one predetermined reference per treatment combination.
    // The designated series is used if it is available and also passes every
    // matching rule; nothing else is ever substituted for it.
    state.designatedReference = findClinicalReference(selection);
    // A held reference only explains why nothing is compared; it supplies no data.
    state.heldReference = state.designatedReference ? null : findHeldReference(selection);
    const designated = state.designatedReference ? selectReferenceSeries(state.designatedReference, state.devTrajectories) : null;
    state.activeTrial = designated && developmentTrajectoryMatches(designated, p, selectedMedication) ? designated : null;
    // The published intention-to-treat result for the same reference: one
    // verified tracker record, or nothing. Shown only inside View the science.
    state.endpoint = findPublishedEndpoint(state.data.publishedEndpoints, state.designatedReference);
  }
  // A configured educational message replaces the generic "no comparable
  // data" message, and only when no reference is shown for the selection.
  state.education = state.activeTrial || state.endpoint ? null : findEducationalMessage(selection);
  renderEducation(state.education);
  renderStudyReference();
  renderComparison();
  renderWhyDifferent();
  $('#results').hidden = false;
  if (matchMedia('(max-width: 700px)').matches) {
    $('#results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  }
}
// Shows or clears the educational card and the parts of the dashboard that
// only make sense when a trial average exists. Driven entirely by the message
// passed in (or null), so it resets on every new selection.
function renderEducation(message) {
  const active = Boolean(message);
  $('#education-card').hidden = !active;
  setText('#education-heading', message?.heading ?? '');
  $('#education-body').innerHTML = (message?.paragraphs ?? []).map((item) => `<p${item.emphasis ? ' class="education-emphasis"' : ''}>${esc(item.text)}</p>`).join('');
  $('#published-metric-card').hidden = active;
  $('.metrics').classList.toggle('metrics-two', active);
}
const publishedPercent = (value) => { const rounded = roundPublished(value, 1); return `${rounded < 0 ? '−' : rounded > 0 ? '+' : ''}${Math.abs(rounded).toFixed(1)}%`; };
const endpointSummary = (endpoint) => `${publishedPercent(endpoint.value)} at week ${fmt(endpoint.week, 0)} in ${endpoint.trialName}`;
// Primary dashboard card: the final point of the selected study line, read
// from the same point object the graph plots, so the two always agree. The
// published intention-to-treat result is never shown here in its place; it
// appears only inside View the science.
function renderStudyReference() {
  const trial = state.activeTrial; const final = trial?.points.at(-1) ?? null; const value = $('#published-metric-value');
  value.classList.toggle('is-unavailable', !final);
  if (final) {
    setText('#study-reference-label', `Study reference at week ${fmt(final.week, 0)}`);
    setText('#published-metric-value', `${trial.measurementQuality === 'approximate-digitization' ? '≈' : ''}${signedPercent(final.mean)}`);
    setText('#published-metric-week', trial.name);
    setText('#published-metric-note', graphMethodFor(trial)?.cardNote ?? '');
    return;
  }
  setText('#study-reference-label', 'Study reference');
  setText('#published-metric-value', state.designatedReference ? 'Not available' : 'No comparable study data');
  setText('#published-metric-week', '');
  setText('#published-metric-note', state.designatedReference ? `The study line for ${state.designatedReference.trial.name} could not be loaded. No other result is shown in its place.` : '');
}
// Detailed statistical explanation of the graph and of why it differs from
// the clinical trial average. Shown only inside View the science; the short
// patient-facing sentence beneath the graph comes from graphExplanation.
function renderWhyDifferent() {
  const paragraphs = state.data.source === 'synthetic' ? [] : whyNumbersDiffer({ endpoint: state.endpoint, trajectory: state.activeTrial, endpointText: state.endpoint ? endpointSummary(state.endpoint) : '' });
  const method = graphMethodFor(state.activeTrial);
  const methodParagraph = method && paragraphs.length ? `<p>${esc(`What the graph shows: ${method.short}. ${method.explanation}`)}</p>` : '';
  $('#why-different-body').innerHTML = paragraphs.length
    ? `<h3 class="science-group-title">Why the study line and the published trial result differ</h3>${methodParagraph}${paragraphs.map((item) => `<p${item.emphasis ? ' class="education-emphasis"' : ''}>${esc(item.text)}</p>`).join('')}`
    : '';
}
function renderComparison() {
  const trial = state.activeTrial; const p = state.patient;
  // Discreet, non-interactive attribution of the predetermined reference.
  $('#reference-attribution').hidden = !trial;
  setText('#reference-attribution', trial ? `Reference study: ${trial.name}` : '');
  if (!trial) {
    $('#dev-trajectory-warning').hidden = true;
    $('#graph-purpose').hidden = true;
    setText('#trial-data-caveat', 'No reference trajectory is displayed.');
    const unavailableNote = state.devTrajectoryEnabled && state.devTrajectoriesUnavailable ? ' The local research API could not be reached.' : '';
    const reference = state.designatedReference;
    const held = state.heldReference;
    $('#comparison-message').textContent = state.education ? ''
      : held
        ? `We are not showing a study comparison for this treatment at the moment. The study for this treatment (${held.trial.name}) is on hold while its data is being clinically reviewed. No other study is shown in its place. Your own weight change is still shown below.`
        : reference
          ? reference.verifiedOnly && !unavailableNote
            ? `We are not showing a study comparison for this treatment yet. The study line (${reference.trial.name}) will appear once suitable study data has been clinically verified. No other study is shown in its place. Your own weight change is still shown below.`
            : `The study reference for this treatment (${reference.trial.name}) is not available right now, so no study comparison is shown. Your own weight change is still shown below.${unavailableNote}`
          : NO_COMPARABLE_DATA_MESSAGE;
    $('#comparison-message').classList.toggle('is-highlighted', $('#comparison-message').textContent === NO_COMPARABLE_DATA_MESSAGE);
    $('#graph-source').textContent = '';
    $('#graph-explanation').hidden = true;
    setText('#graph-explanation', '');
    drawWeightChart(null); renderTrialDetails(null); return;
  }
  const isDevelopmentTrajectory = trial.developmentOnly === true;
  const measurementDescription = describeMeasurement(trial).label;
  $('#trial-data-caveat').textContent = isDevelopmentTrajectory
    ? `${measurementDescription}. ${describeVerification(trial).caveat}`
    : state.data.source === 'synthetic' ? 'The demonstration data shown here are synthetic and do not represent a published study.' : 'Trial averages describe groups and are not individual predictions.';
  const sourceNote = isDevelopmentTrajectory
    ? `${measurementDescription} from ${trial.name}. Straight segments connect only published observation weeks; they do not add measurements.`
    : state.data.source === 'tracker' ? 'Reference values come from verified, arm-specific weight results in the obesity trial tracker. Review the study population and estimand below.' : 'Synthetic development fixture · Values below are illustrative only and are not published clinical evidence.';
  const pointNote = trial.points.length === 1 ? ` This study reports one weight measurement at week ${fmt(trial.points[0].week)}. The graph marks that endpoint only; intermediate trial measurements are unavailable.` : '';
  const publication = trial.trialMetadata?.primaryPublication;
  const citation = publication?.title ? `Publication: ${publication.title}.` : `Trial: ${trial.name}.`;
  const doiLink = publication?.doi
    ? ` <a href="https://doi.org/${encodeURIComponent(publication.doi)}" target="_blank" rel="noreferrer">doi:${esc(publication.doi)}</a>`
    : publication?.pmid ? ` <a href="https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(publication.pmid)}/" target="_blank" rel="noreferrer">PMID ${esc(publication.pmid)}</a>` : '';
  $('#graph-source').innerHTML = `<p>${esc(sourceNote)}${esc(pointNote)}</p>${publication ? `<p class="source-citation">${esc(citation)}${doiLink}</p>` : ''}`;
  $('#comparison-message').textContent = '';
  $('#comparison-message').classList.remove('is-highlighted');
  // One short plain-language explanation beneath the graph, worded for the
  // graph's own methodology. The statistical detail is in View the science.
  const explanation = graphExplanation({ trajectory: trial });
  $('#graph-purpose').hidden = !explanation;
  $('#graph-explanation').hidden = !explanation;
  setText('#graph-explanation', explanation);
  $('#dev-trajectory-warning').hidden = !isDevelopmentTrajectory || !describeVerification(trial).pending;
  if (!$('#dev-trajectory-warning').hidden) $('#dev-trajectory-warning').textContent = 'Preview — approximate study data pending clinical verification.';
  drawWeightChart(trial); renderTrialDetails(trial);
}
const NO_COMPARABLE_DATA_MESSAGE = 'We don’t currently have comparable clinical trial data for your treatment and diabetes status.';
function drawWeightChart(trial) {
  const svg = $('#weight-chart'); const p = state.patient; const width = Math.max(360, Math.floor(svg.parentElement.getBoundingClientRect().width || 760)); const height = 380; svg.setAttribute('viewBox', `0 0 ${width} ${height}`); const margin = { left: 64, right: 20, top: 34, bottom: 62 };
  const isDevelopmentTrajectory = trial?.developmentOnly === true;
  const patientChangeAt = (kg) => percentageChangeFromBaseline(p.startKg, kg);
  const endPoint = { week: p.totalWeeks, mean: patientChangeAt(p.currentKg) };
  const patientPoints = [...p.weights.map((entry) => ({ week: entry.week, mean: patientChangeAt(entry.kg) })), endPoint].sort((a, b) => a.week - b.week);
  const referencePoints = trial?.points ?? [];
  const maxWeek = Math.max(8, p.totalWeeks, trial?.durationWeeks ?? 0, ...referencePoints.map((point) => point.week));
  const graphValues = [...referencePoints.map((point) => point.mean), ...patientPoints.map((point) => point.mean), 0];
  const rawMin = Math.min(...graphValues); const rawMax = Math.max(...graphValues);
  const padding = Math.max(2, (rawMax - rawMin) * 0.08);
  const minY = Math.floor((rawMin - padding) / 5) * 5; const maxY = Math.ceil((rawMax + padding) / 5) * 5;
  const plotRight = width - margin.right; const plotBottom = height - margin.bottom;
  const x = (week) => margin.left + (week / maxWeek) * (plotRight - margin.left);
  const y = (value) => margin.top + ((maxY - value) / (maxY - minY)) * (plotBottom - margin.top);
  const ticks = Array.from({ length: Math.floor((maxY - minY) / 5) + 1 }, (_, index) => minY + index * 5);
  const grid = ticks.map((tick) => `<line x1="${margin.left}" y1="${y(tick)}" x2="${plotRight}" y2="${y(tick)}" class="grid-line"/><text x="${margin.left - 11}" y="${y(tick) + 4}" class="axis-label" text-anchor="end">${tick}%</text>`).join('');
  // Background shading on either side of the study line. It follows the
  // straight segments between published points, stops at the final study
  // observation, and is drawn only when a study line exists. It is drawn
  // first, so grid lines, curves, labels and markers sit on top of it.
  const zones = createReferenceZonePaths(referencePoints, x, y, margin.top, plotBottom);
  const shades = zones ? `<defs><clipPath id="weight-plot-clip"><rect x="${margin.left}" y="${margin.top}" width="${plotRight - margin.left}" height="${plotBottom - margin.top}"/></clipPath></defs><g clip-path="url(#weight-plot-clip)"><path d="${zones.above}" class="zone-less-loss"/><path d="${zones.below}" class="zone-greater-loss"/></g>` : '';
  const patientY = y(endPoint.mean); const patientX = x(endPoint.week);
  const refPath = referencePoints.length > 1 ? `<path d="${createLinePath(referencePoints, x, y)}" class="trial-line"/>` : '';
  const refDots = referencePoints.map((point) => {
    const approximate = trial.measurementQuality === 'approximate-digitization';
    return `<circle cx="${x(point.week)}" cy="${y(point.mean)}" r="3.5" class="trial-dot" tabindex="0" aria-label="Study participants at week ${point.week}: ${approximate ? 'approximately ' : ''}${signedPercent(point.mean)}" data-reference-week="${point.week}" data-tip="Study participants · week ${point.week} · ${approximate ? 'approximately ' : ''}${signedPercent(point.mean)}${point.weekConfirmed === false ? ' · visit week not confirmed' : ''}"/>`;
  }).join('');
  const finalReference = referencePoints.at(-1);
  let referenceLabel = referencePoints.length > 1 && plotRight - margin.left >= 460
    ? `<text x="${Math.min(plotRight - 7, x(finalReference.week) - 9)}" y="${Math.max(margin.top + 14, y(finalReference.mean) - 13)}" text-anchor="end" class="direct-curve-label">Study participants</text>`
    : '';
  const ref = trial ? `${refPath}${refDots}` : '';
  const patientPath = patientPoints.length > 1 ? `<path d="${createLinePath(patientPoints, x, y)}" class="patient-line"/>` : '';
  const patientDots = patientPoints.slice(0, -1).map((point) => `<circle cx="${x(point.week)}" cy="${y(point.mean)}" r="4" class="patient-history-dot" tabindex="0" aria-label="Your progress at week ${point.week}: ${signedPercent(point.mean)}" data-patient-week="${point.week}" data-tip="Your progress · week ${point.week} · ${signedPercent(point.mean)}"/>`).join('');
  // Layout only: keep the 16px "You" label fully inside the chart.
  const annotationText = `You: ${signedPercent(endPoint.mean)} · week ${fmt(p.totalWeeks, 0)}`;
  const annotationWidth = annotationText.length * 9.2;
  const fitsRight = patientX + 15 + annotationWidth <= width - 4;
  const fitsLeft = patientX - 15 - annotationWidth >= 4;
  const annotationAnchor = fitsRight ? 'start' : fitsLeft ? 'end' : 'middle';
  const annotationX = annotationAnchor === 'start' ? patientX + 15 : annotationAnchor === 'end' ? patientX - 15 : Math.min(width - 4 - annotationWidth / 2, Math.max(4 + annotationWidth / 2, patientX));
  // Layout only: the label goes on the side of the marker away from the
  // nearest study point, so the two do not overlap.
  const nearestReference = referencePoints.reduce((best, point) => (!best || Math.abs(point.week - endPoint.week) < Math.abs(best.week - endPoint.week) ? point : best), null);
  const annotationDirection = nearestReference && endPoint.mean < nearestReference.mean ? 1 : -1;
  let annotationY = annotationDirection === 1 ? patientY + 34 : patientY - 22;
  if (annotationY < margin.top + 16) annotationY = patientY + 34;
  if (annotationY > plotBottom - 6) annotationY = patientY - 22;
  // Layout only: the line's own label is dropped when it would sit on the
  // "You" label. The legend above the graph always names the line.
  if (referenceLabel) {
    const labelRight = Math.min(plotRight - 7, x(finalReference.week) - 9); const labelLeft = labelRight - 165; const labelY = Math.max(margin.top + 14, y(finalReference.mean) - 13);
    const youLeft = annotationAnchor === 'start' ? annotationX : annotationAnchor === 'end' ? annotationX - annotationWidth : annotationX - annotationWidth / 2;
    const overlapsYou = youLeft < labelRight + 8 && labelLeft < youLeft + annotationWidth + 8 && Math.abs(annotationY - labelY) < 24;
    const overlapsMarker = patientX + 16 > labelLeft && patientX - 16 < labelRight && Math.abs(patientY - (labelY - 6)) < 26;
    if (overlapsYou || overlapsMarker) referenceLabel = '';
  }
  const patientAnnotation = `<text x="${annotationX}" y="${annotationY}" text-anchor="${annotationAnchor}" class="patient-annotation">${annotationText}</text>`;
  const patientCurrentDot = `<circle cx="${patientX}" cy="${patientY}" r="14" class="patient-halo"/><circle cx="${patientX}" cy="${patientY}" r="8.5" class="patient-dot" tabindex="0" aria-label="Your weight change at week ${fmt(p.totalWeeks, 0)}: ${signedPercent(endPoint.mean)}" data-patient-week="${p.totalWeeks}" data-tip="Your progress · week ${fmt(p.totalWeeks, 0)} · ${signedPercent(endPoint.mean)}"/>`;
  const xTicks = [...Array.from({ length: Math.floor(maxWeek / 10) }, (_, index) => (index + 1) * 10), 0, maxWeek]
    .filter((value, index, all) => value <= maxWeek && all.indexOf(value) === index)
    // Keep the final-week label readable when the duration is not a multiple of 10.
    .filter((value) => value === maxWeek || x(maxWeek) - x(value) >= 36)
    .sort((left, right) => left - right)
    .map((tick) => `<text x="${x(tick)}" y="${plotBottom + 24}" class="axis-label" text-anchor="middle">${fmt(tick, 0)}</text>`).join('');
  const xOriginLabel = isDevelopmentTrajectory || !trial ? 'Weeks since starting treatment' : 'Weeks from study reference point';
  const clipArea = `<rect x="${margin.left}" y="${margin.top}" width="${plotRight - margin.left}" height="${plotBottom - margin.top}" fill="transparent"/>`;
  svg.innerHTML = `<text x="${margin.left}" y="18" class="axis-title">Change in body weight (%)</text>${shades}${grid}${clipArea}${trial ? `<line x1="${x(finalReference.week)}" y1="${margin.top}" x2="${x(finalReference.week)}" y2="${plotBottom}" class="trial-followup-line"/>` : ''}${patientPath}${ref}${referenceLabel}${patientDots}${patientCurrentDot}${patientAnnotation}${xTicks}<text x="${(margin.left + plotRight) / 2}" y="${height - 10}" class="axis-title" text-anchor="middle">${xOriginLabel}</text>`;
  $('#chart-legend').innerHTML = `<span><i class="legend-dot patient-key"></i>Your progress</span>${trial ? '<span><i class="legend-line trial-key"></i>Study participants</span>' : ''}${zones ? '<span><i class="legend-zone-key less-loss-key"></i>Less weight loss than the study line</span><span><i class="legend-zone-key greater-loss-key"></i>Greater weight loss than the study line</span>' : ''}`;
  const tableWeeks = [...new Set([...patientPoints.map((point) => point.week), ...(trial?.points.map((point) => point.week) ?? [])])].sort((a, b) => a - b);
  $('#weight-table tbody').innerHTML = tableWeeks.map((week) => {
    const patientPoint = patientPoints.find((point) => point.week === week);
    const trialPoint = trial?.points.find((point) => point.week === week);
    const referenceCell = trialPoint ? `${trial.measurementQuality === 'approximate-digitization' ? 'Approximately ' : ''}${signedPercent(trialPoint.mean)}${trialPoint.weekConfirmed === false ? ' (visit week not confirmed)' : ''}` : 'No trial measurement';
    return `<tr><td>${fmt(week)} wk ${week === p.totalWeeks ? '(current)' : ''}</td><td>${patientPoint ? signedPercent(patientPoint.mean) : '—'}</td><td>${referenceCell}</td></tr>`;
  }).join('');
  const limits = [state.education && !trial ? 'This graph shows your own recorded weight change. No clinical trial average is shown for this dose.' : 'The “Study participants” line describes a group average and is not an individual prediction. Shaded areas show only which side of that line a point falls on; they are not a range of expected responses.'];
  if (isDevelopmentTrajectory) limits.push(`${describeMeasurement(trial).explanation} ${describeVerification(trial).pending ? 'These graph-digitized values are approximate and pending clinical verification.' : 'These graph-digitized values are approximate and have been clinically verified against the published figure.'} Total treatment duration sets the patient marker week; time at the current dose is shown separately.`);
  if (state.data.source === 'synthetic') limits.push('Synthetic development data are displayed; no verified trial data are connected.');
  if (trial?.analysisPopulation && trial.analysisPopulation !== 'Overall population') limits.push(`The recorded analysis population is “${trial.analysisPopulation}”.`);
  if (trial && p.totalWeeks > trial.durationWeeks) limits.push('Your treatment duration extends beyond this reference follow-up; the chart does not extrapolate trial data.');
  if (trial?.points.some((point) => point.weekConfirmed === false)) limits.push('Some visit weeks on the study line are not confirmed; they are marked in the table below.');
  if (trial?.reviewFlags?.length) limits.push(`${trial.reviewFlags.length} unresolved extraction or methodology ${trial.reviewFlags.length === 1 ? 'flag is' : 'flags are'} listed in View the science.`);
  if (trial && !trial.points.some((point) => point.week === p.totalWeeks)) limits.push('No trial measurement is available at your exact treatment week. The chart does not create an estimated value.');
  if (trial && (Number(trial.targetDoseValue) !== Number(p.dose) || String(trial.doseUnit ?? '').trim().toLowerCase() !== String(p.doseUnit ?? '').trim().toLowerCase())) limits.push('Your current dose differs from this arm’s assigned target dose; dose-adjusted expectations are not calculated.');
  if (trial && trial.diabetes !== p.diabetes && p.diabetes !== 'unknown') limits.push('The reference population’s diabetes status differs from yours.');
  if (trial && trial.diabetes === 'unknown' && p.diabetes !== 'unknown') limits.push('The reference trial’s diabetes status is not specified in the stored population details.');
  setText('#limitations-text', limits.join(' '));
  wireTooltips();
}
// View the science, part 1: the published intention-to-treat endpoint.
function renderEndpointDetails() {
  const endpoint = state.endpoint;
  if (!endpoint && state.designatedReference?.endpoint === null) { $('#endpoint-details').innerHTML = `<h3 class="science-group-title">Published trial result (intention-to-treat)</h3><p class="muted">${esc(state.designatedReference.trial.name)} did not publish a treatment-policy or treatment-regimen result, so no intention-to-treat result is shown. Its main published analysis carried forward the last recorded weight of participants who stopped early; that result is not substituted here.</p>`; return; }
  if (!endpoint) { $('#endpoint-details').innerHTML = state.designatedReference ? `<h3 class="science-group-title">Published trial result (intention-to-treat)</h3><p class="muted">No verified published result could be retrieved for ${esc(state.designatedReference.trial.name)}. No other result is shown in its place.</p>` : ''; return; }
  const row = (term, value) => `<div><dt>${esc(term)}</dt><dd>${esc(value)}</dd></div>`;
  const source = endpoint.source ?? {}; const publication = endpoint.publication ?? {};
  const where = [source.table, source.figure, source.page && `page ${source.page}`, source.supplementaryMaterial].filter(Boolean).join(' · ') || 'Not recorded';
  const doi = publication.doi ? `<a href="https://doi.org/${encodeURIComponent(publication.doi)}" target="_blank" rel="noreferrer">${esc(publication.doi)}</a>` : publication.pmid ? `<a href="https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(publication.pmid)}/" target="_blank" rel="noreferrer">PMID ${esc(publication.pmid)}</a>` : 'Not recorded';
  const interval = endpoint.confidenceInterval && endpoint.confidenceInterval.lower != null && endpoint.confidenceInterval.upper != null ? ` (${endpoint.confidenceInterval.level ?? 95}% CI ${endpoint.confidenceInterval.lower} to ${endpoint.confidenceInterval.upper})` : '';
  $('#endpoint-details').innerHTML = `<h3 class="science-group-title">Published trial result (intention-to-treat)</h3><dl class="trial-grid">${[
    row('Published ITT endpoint', `${publishedPercent(endpoint.value)} mean change in body weight at week ${fmt(endpoint.week, 0)}${interval} · ${endpoint.trialName}, ${endpoint.armName}`),
    row('Endpoint estimand', [endpoint.estimandName, endpoint.estimandOriginalName && endpoint.estimandOriginalName !== endpoint.estimandName ? `reported as “${endpoint.estimandOriginalName}”` : '', endpoint.estimandDefinition].filter(Boolean).join(' · ')),
    row('Endpoint statistical methodology', endpoint.statisticalMethod || 'Not recorded'),
    row('Endpoint missing data handling', endpoint.missingDataMethod || 'Not recorded'),
    row('Endpoint analysis population', `${endpoint.analysisPopulation || 'Not recorded'}${endpoint.sampleSizeAnalyzed != null ? ` · ${endpoint.sampleSizeAnalyzed} participants analysed` : ''}`),
    row('Endpoint type', [endpoint.endpointType, endpoint.originalOutcomeName].filter(Boolean).join(' · ') || 'Not recorded'),
    row('Endpoint citation', [publication.title, publication.journal, publication.year].filter(Boolean).join(' · ') || 'Not recorded'),
    `<div><dt>Endpoint DOI</dt><dd>${doi}</dd></div>`,
    row('Endpoint source table', where),
    row('Endpoint review status', `${endpoint.reviewStatus === 'verified' ? 'Verified in the obesity trial tracker' : endpoint.reviewStatus}${endpoint.verifiedAt ? ` · ${new Date(endpoint.verifiedAt).toLocaleDateString()}` : ''}${endpoint.sourceType ? ` · ${endpoint.sourceType}` : ''}`),
    row('Endpoint limitations and review flags', [...(endpoint.limitations ?? []), endpoint.timeReference ? '' : 'The tracker record does not state the reference point for the endpoint week.'].filter(Boolean).join(' ') || 'None recorded'),
    row('Endpoint registry and record', endpoint.recordId ? `${endpoint.nctNumber} · tracker result ${endpoint.recordId}` : endpoint.nctNumber),
  ].join('')}</dl>`;
}
function renderTrialDetails(trial) {
  renderEndpointDetails();
  const cited = state.education?.citation;
  if (!trial && cited) {
    // The study an educational message names: citation only, no results.
    $('#dev-trajectory-warning').hidden = true;
    $('#trial-details').innerHTML = `<h3 class="science-group-title">Study mentioned above · ${esc(cited.trialName)}</h3><dl class="trial-grid"><div><dt>Trial</dt><dd>${esc(cited.trialName)}</dd></div><div><dt>Registry</dt><dd>${esc(cited.nctNumber)}</dd></div><div><dt>Publication</dt><dd>${esc(`${cited.authors} ${cited.title}. ${cited.journal}. ${cited.year};${cited.volume}:${cited.pages}.`)}</dd></div><div><dt>DOI</dt><dd><a href="https://doi.org/${encodeURIComponent(cited.doi)}" target="_blank" rel="noreferrer">${esc(cited.doi)}</a></dd></div></dl><p class="muted">No results from this study are shown or compared with your progress.</p>`;
    return;
  }
  if (!trial) { $('#dev-trajectory-warning').hidden = true; $('#trial-details').innerHTML = state.endpoint ? '<h3 class="science-group-title">Educational trajectory graph</h3><p class="muted">No educational trial trajectory is displayed for this treatment.</p>' : state.designatedReference ? '' : '<p class="muted">No reference study is configured for this selection.</p>'; return; }
  const meta = trial.trialMetadata ?? {};
  const publication = meta.primaryPublication;
  const pubLabel = publication ? [publication.title, publication.journal, publication.publicationYear].filter(Boolean).join(' · ') : 'No primary results publication linked';
  const doi = publication?.doi ? `<a href="https://doi.org/${encodeURIComponent(publication.doi)}" target="_blank" rel="noreferrer">${esc(publication.doi)}</a>` : publication?.pmid ? `<a href="https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(publication.pmid)}/" target="_blank" rel="noreferrer">PMID ${esc(publication.pmid)}</a>` : 'Not recorded';
  const isDevelopmentTrajectory = trial.developmentOnly === true;
  const measurement = isDevelopmentTrajectory ? describeMeasurement(trial) : null;
  const pendingStatus = isDevelopmentTrajectory ? `${trial.measurementQuality === 'approximate-digitization' ? 'Approximate graph digitization' : trial.measurementQuality || 'Measurement quality not recorded'} · ${describeVerification(trial).status}` : '';
  const source = trial.sourceLocation ?? {};
  const uncertainty = trial.digitizationUncertainty;
  const uncertaintyText = !uncertainty ? 'Not recorded' : uncertainty.value == null ? 'Not quantified' : `±${uncertainty.value} ${uncertainty.units || ''} (${uncertainty.validationStatus || 'validation status not recorded'})`;
  const sampleSizes = (trial.points ?? []).filter((point) => point.sampleSize != null);
  const row = (term, value) => `<div><dt>${esc(term)}</dt><dd>${esc(value)}</dd></div>`;
  const methodRows = isDevelopmentTrajectory ? [
    row('Educational trajectory methodology', graphMethodFor(trial) ? `${graphMethodFor(trial).title}. ${graphMethodFor(trial).explanation}` : measurement.label),
    row('Measurement type', measurement.kind === 'observed' ? 'Observed mean (measured values)' : measurement.kind === 'model-estimated' ? 'Model-estimated mean (statistical model)' : measurement.label),
    row('Statistical methodology', trial.statisticalMethodology || (measurement.kind === 'observed' ? 'Observed means; no statistical model recorded' : 'Not recorded')),
    row('Missing data handling', trial.missingDataMethod || (measurement.kind === 'observed' ? 'Not applicable to observed means; no method recorded' : 'Not recorded')),
    row('Starting reference', trial.startingReference || 'Week 0 at randomization'),
    row('Diabetes eligibility', trial.diabetesEligibility || trial.diabetesStatus || 'Not recorded'),
    row('Trial dose escalation', trial.doseEscalationSchedule || 'Not recorded'),
    row('Published measurement weeks', `${trial.points.length} time points: weeks ${trial.points.map((point) => `${fmt(point.week, 0)}${point.weekConfirmed === false ? '*' : ''}`).join(', ')}${trial.points.some((point) => point.weekConfirmed === false) ? ' (* visit week not confirmed)' : ''}`),
    row('Digitization uncertainty', uncertaintyText),
    ...(trial.components ? [row('Combination ingredients and target doses', formatComponents(trial.components))] : []),
    ...(sampleSizes.length ? [row('Participants contributing', `${sampleSizes[0].sampleSize} at week ${fmt(sampleSizes[0].week, 0)}; ${sampleSizes.at(-1).sampleSize} at week ${fmt(sampleSizes.at(-1).week, 0)}`)] : []),
    ...(studyNoteFor(trial) ? [row('Study design note', studyNoteFor(trial))] : []),
    row('Unresolved extraction and methodology flags', trial.reviewFlags?.length ? trial.reviewFlags.join(' ') : 'None recorded'),
  ].join('') : '';
  const provenance = trial.dataProvenance?.length ? `<div class="provenance"><strong>Verified data points</strong>${trial.dataProvenance.map((item) => { const source = item.sourceLocation ?? {}; const where = [source.table && `Table ${source.table}`, source.figure && `Figure ${source.figure}`, source.page && `page ${source.page}`, source.supplementaryMaterial].filter(Boolean).join(', '); return `<p>Week ${fmt(item.week)} · ${esc(item.sourceType ?? 'Source type not recorded')}${item.extractionMethod ? ` · ${esc(item.extractionMethod)}` : ''}${where ? ` · ${esc(where)}` : ''}${item.verifiedAt ? ` · reviewed ${esc(new Date(item.verifiedAt).toLocaleDateString())}` : ''}</p>`; }).join('')}</div>` : '';
  const sourceLocations = trial.dataProvenance?.length ? [...new Set(trial.dataProvenance.map((item) => { const source = item.sourceLocation ?? {}; return [source.figure && `Figure ${source.figure}`, source.table && `Table ${source.table}`, source.page && `page ${source.page}`, source.supplementaryMaterial].filter(Boolean).join(', '); }).filter(Boolean))].join('; ') : '';
  const extractionMethod = isDevelopmentTrajectory ? `${trial.extractionMethod || 'Extraction method not recorded'}; ${pendingStatus.toLowerCase()}.` : trial.dataProvenance?.map((item) => item.extractionMethod).filter(Boolean).filter((item, index, all) => all.indexOf(item) === index).join('; ') || 'Not recorded in supplied trial data.';
  const sourceLabel = isDevelopmentTrajectory ? [source.label || 'Source figure not recorded', source.journalPage != null && `journal page ${source.journalPage}`, source.extractionLabel && (source.conflict ? `API extraction label: ${source.extractionLabel} (conflicts with the recorded figure; needs source review)` : `extraction label: ${source.extractionLabel}`)].filter(Boolean).join('; ') : sourceLocations || 'Not recorded in supplied trial data.';
  const limitations = isDevelopmentTrajectory ? `${measurement.explanation} ${describeVerification(trial).limitation} Only published measurement weeks are shown.` : trial.measurementQuality === 'approximate-digitization' ? 'Approximate digitized measurements; not clinically verified.' : 'Group averages are not individual predictions; comparisons depend on matching arm, dose, route, population and estimand.';
  $('#trial-details').innerHTML = `<h3 class="science-group-title">Educational trajectory graph${graphMethodFor(trial) ? ` · ${esc(graphMethodFor(trial).title)}` : ''}</h3><dl class="trial-grid"><div><dt>Trial</dt><dd>${esc(trial.name)}${state.data.source === 'synthetic' ? ' <em>· Synthetic demonstration fixture</em>' : ''}</dd></div><div><dt>Registry</dt><dd>${meta.nctNumber ? esc(meta.nctNumber) : 'Not recorded'}</dd></div><div><dt>Medication and target dose</dt><dd>${esc(trial.armName ?? trial.targetDose)} · ${esc(trial.route || 'Route not reported')}</dd></div><div><dt>Observation period / estimand</dt><dd>${esc([trial.observationPeriod, trial.estimand].filter(Boolean).join(' · ') || 'Not recorded')}</dd></div>${methodRows}<div><dt>Analysis population</dt><dd>${esc(trial.analysisPopulation ?? trial.population ?? 'Not recorded')}</dd></div><div><dt>Follow-up</dt><dd>${Number.isFinite(trial.durationWeeks) ? `${fmt(trial.durationWeeks, 0)} weeks` : 'Not reported'}</dd></div><div><dt>Trajectory source figure</dt><dd>${esc(sourceLabel)}</dd></div><div><dt>Data extraction method</dt><dd>${esc(extractionMethod)}</dd></div><div><dt>Trajectory limitations</dt><dd>${esc(limitations)}</dd></div><div><dt>Participant count</dt><dd>${meta.sampleSize ?? 'Not reported'}</dd></div><div><dt>Primary publication</dt><dd>${esc(pubLabel)}</dd></div><div><dt>DOI</dt><dd>${doi}</dd></div><div><dt>Data status</dt><dd>${isDevelopmentTrajectory ? esc(pendingStatus) : state.data.source === 'tracker' ? 'Verified results from the obesity trial tracker' : 'Unverified synthetic data'}</dd></div></dl>${provenance}<p class="muted">${isDevelopmentTrajectory ? esc(`${trial.name} ${source.label || 'source figure'}: ${measurement.label}. Values remain approximate and require clinical verification.`) : 'Only eligible arm-specific mean percentage body weight results are displayed. Different estimands or post-run-in starting points are not combined.'}</p>`;
}
function wireTooltips() {
  const tip = $('#chart-tooltip'); const svg = $('#weight-chart');
  svg.querySelectorAll('[data-tip]').forEach((node) => {
    const show = (event) => { tip.textContent = node.dataset.tip; tip.hidden = false; const rect = svg.getBoundingClientRect(); const bounds = node.getBoundingClientRect(); tip.style.left = `${Math.min(bounds.left - rect.left + 8, rect.width - 200)}px`; tip.style.top = `${Math.max(0, bounds.top - rect.top - 34)}px`; };
    node.addEventListener('pointerenter', show); node.addEventListener('focus', show); node.addEventListener('pointerleave', () => { tip.hidden = true; }); node.addEventListener('blur', () => { tip.hidden = true; });
  });
}
function reset() {
  form.reset(); state.weights = []; state.patient = null; state.activeTrial = null; state.designatedReference = null; state.heldReference = null; state.endpoint = null; state.comparison = null; state.education = null; renderEducation(null); $('#dashboard-empty').hidden = false; $('.results-content').hidden = true; $('#results').hidden = false; $('#form-error').textContent = ''; renderEntries(); medicationChanged(); $('#explore').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('#medication').addEventListener('change', medicationChanged);
$('#formulation').addEventListener('change', formulationChanged);
$('#weight-unit').addEventListener('change', (event) => {
  const oldUnit = state.unit; const newUnit = event.target.value;
  ['#starting-weight', '#current-weight'].forEach((selector) => { const input = $(selector); if (input.value) input.value = fmt(fromKg(kgValue(input.value, oldUnit), newUnit), 2); });
  state.unit = newUnit; document.querySelectorAll('.weight-suffix').forEach((node) => { node.textContent = newUnit; }); renderEntries();
});
$('#add-weight').addEventListener('click', () => {
  const kg = kgValue($('#history-weight').value, state.unit); const week = Number($('#history-week').value);
  if (!(kg > 0) || !Number.isFinite(week) || week < 0) { $('#form-error').textContent = 'Enter a positive weight and a valid treatment week for this measurement.'; return; }
  state.weights.push({ kg, week }); state.weights.sort((a, b) => a.week - b.week); $('#history-weight').value = ''; $('#history-week').value = ''; $('#form-error').textContent = ''; renderEntries();
});
document.addEventListener('click', (event) => {
  if (event.target.dataset.removeWeight !== undefined) state.weights.splice(Number(event.target.dataset.removeWeight), 1);
  renderEntries();
});
form.addEventListener('submit', submit);
$('#clear-button').addEventListener('click', reset);
let resizeFrame;
window.addEventListener('resize', () => {
  if (!state.patient) return;
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => { drawWeightChart(state.activeTrial); });
});

try {
  const runtime = await getRuntimeConfig();
  if (!serverIsCurrent(runtime)) throw new Error('stale-server');
  state.devTrajectoryEnabled = runtime.developmentTrajectoryEnabled === true;
  if (state.devTrajectoryEnabled) {
    try {
      state.devTrajectories = (await getDevelopmentTrajectories()).trajectories;
    } catch {
      state.devTrajectories = [];
      state.devTrajectoriesUnavailable = true;
    }
  }
  state.data = await getReferenceData();
  state.data.medications = withSelectableMessageDoses(state.data.medications ?? []);
  const status = referenceStatus({ source: state.data.source, endpoints: state.data.publishedEndpoints, configuredCount: CLINICAL_REFERENCES.filter((entry) => entry.endpoint !== null).length, developmentEnabled: state.devTrajectoryEnabled, trajectoriesUnavailable: state.devTrajectoriesUnavailable, trajectoryCount: state.devTrajectories.length });
  $('#reference-status').textContent = status.text;
  $('#reference-status').classList.add(status.ready ? 'is-ready' : 'is-unavailable');
  options($('#medication'), state.data.medications, state.data.medications.length ? 'Select medication' : 'No medications available');
  $('#medication').disabled = state.data.medications.length === 0;
  $('#medication').addEventListener('change', () => { $('#form-error').textContent = ''; });
  if (state.data.source === 'tracker') document.querySelectorAll('.synthetic-pill').forEach((node) => { node.hidden = true; });
} catch (error) {
  const stale = error?.message === 'stale-server';
  $('#reference-status').textContent = stale ? 'Application server needs restarting' : 'Reference data unavailable';
  $('#reference-status').classList.add('is-unavailable');
  $('#form-error').textContent = stale
    ? 'This page is newer than the application server that is running. Stop the server and start it again (npm run dev), then refresh. No results are shown until then.'
    : `Reference data could not be loaded. ${referenceLoadHelp} No substitute data are shown.`;
  $('#medication').disabled = true;
  form.querySelector('[type="submit"]').disabled = true;
}

// Readability only: a closed dropdown cannot wrap its text, so when the chosen
// option is too long for the box (long names on a narrow phone), the full
// text is repeated on its own line beneath it.
const selectMeasure = document.createElement('canvas').getContext('2d');
function showFullSelections() {
  for (const select of [$('#medication'), $('#formulation'), $('#dose')]) {
    let note = select.parentElement.querySelector('.select-full-text');
    if (!note) { note = document.createElement('span'); note.className = 'select-full-text'; select.after(note); }
    const text = select.value ? select.selectedOptions[0]?.textContent ?? '' : '';
    const style = getComputedStyle(select);
    selectMeasure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 22;
    const cut = Boolean(text) && selectMeasure.measureText(text).width > room;
    note.hidden = !cut; note.textContent = cut ? text : '';
  }
}
const queueFullSelections = () => setTimeout(showFullSelections, 0);
$('#patient-form').addEventListener('change', queueFullSelections);
window.addEventListener('resize', queueFullSelections);
for (const select of [$('#medication'), $('#formulation'), $('#dose')]) new MutationObserver(queueFullSelections).observe(select, { childList: true });
document.fonts?.ready.then(queueFullSelections);
