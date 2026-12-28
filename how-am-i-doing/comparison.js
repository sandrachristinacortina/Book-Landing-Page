export const roundToOneDecimal = (value) => Math.round((value + Number.EPSILON) * 10) / 10;

export function signedPercent(value) {
  const rounded = roundToOneDecimal(value);
  if (rounded < 0) return `−${Math.abs(rounded).toFixed(1)}%`;
  if (rounded > 0) return `+${rounded.toFixed(1)}%`;
  return '0.0%';
}

function describeExactComparison(patientChange, referenceMean, difference, referenceLabel = 'the clinical trial average') {
  const displayedDifference = roundToOneDecimal(difference);
  if (displayedDifference === 0) {
    return `Your weight change is approximately the same as ${referenceLabel} at this stage of treatment.`;
  }
  if (patientChange > 0) {
    return `Your weight increased by ${Math.abs(roundToOneDecimal(patientChange)).toFixed(1)}% from baseline; ${referenceLabel} was ${signedPercent(referenceMean)} at this stage of treatment.`;
  }
  if (patientChange === 0) {
    return `Your weight did not change from baseline; ${referenceLabel} was ${signedPercent(referenceMean)} at this stage of treatment.`;
  }
  const magnitude = Math.abs(displayedDifference).toFixed(1);
  return displayedDifference < 0
    ? `You have experienced approximately ${magnitude} percentage points more weight loss than ${referenceLabel} at this stage of treatment.`
    : `You have experienced approximately ${magnitude} percentage points less weight loss than ${referenceLabel} at this stage of treatment.`;
}

// The two confirmed published points closest to the patient's week. They are
// listed for context only and are never combined into an estimate.
function nearestConfirmed(points, patientWeek) {
  return points
    .filter((point) => point.weekConfirmed !== false)
    .sort((left, right) => Math.abs(left.week - patientWeek) - Math.abs(right.week - patientWeek))
    .slice(0, 2)
    .sort((left, right) => left.week - right.week);
}

export function compareAtPublishedWeek({ patientWeek, patientChange, points, trialDurationWeeks, trialName, referenceLabel = 'the clinical trial average' }) {
  const exactPoint = points.find((point) => Math.abs(point.week - patientWeek) < 1e-9);
  if (exactPoint && exactPoint.weekConfirmed === false) {
    // The figure shows a point here, but its visit week was inferred and is
    // not confirmed, so no numeric comparison is made against it.
    return {
      exact: false,
      unconfirmed: true,
      referencePoint: null,
      difference: null,
      displayedDifference: null,
      nearestPoints: nearestConfirmed(points, patientWeek),
      beyondTrial: false,
      interpretation: `The trial figure shows a measurement near week ${patientWeek}, but that visit week was inferred from the graph and has not been confirmed against a published visit schedule. No difference is calculated.`,
    };
  }
  if (exactPoint) {
    const difference = patientChange - exactPoint.mean;
    return {
      exact: true,
      referencePoint: exactPoint,
      difference,
      displayedDifference: roundToOneDecimal(difference),
      interpretation: describeExactComparison(patientChange, exactPoint.mean, difference, referenceLabel),
      nearestPoints: [exactPoint],
      beyondTrial: false,
    };
  }

  const nearestPoints = nearestConfirmed(points, patientWeek);
  const beyondTrial = patientWeek > trialDurationWeeks;
  return {
    exact: false,
    referencePoint: null,
    difference: null,
    displayedDifference: null,
    nearestPoints,
    beyondTrial,
    interpretation: beyondTrial
      ? `${trialName || 'The reference trial'} follow-up ended at week ${trialDurationWeeks}. Your measurement at week ${patientWeek} is shown, but no trial average is extended beyond follow-up. No exact-week difference is calculated.`
      : `The trial did not report a measurement at week ${patientWeek}. No exact-week difference is calculated.`,
  };
}

export function createReferenceZonePaths(points, x, y, plotTop, plotBottom) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const coords = points.map((point) => ({ x: x(point.week), y: y(point.mean) }));
  const first = coords[0];
  const last = coords.at(-1);
  const above = [
    `M${first.x.toFixed(1)},${plotTop.toFixed(1)}`,
    `L${last.x.toFixed(1)},${plotTop.toFixed(1)}`,
    ...[...coords].reverse().map((point) => `L${point.x.toFixed(1)},${point.y.toFixed(1)}`),
    'Z',
  ].join(' ');
  const below = [
    `M${first.x.toFixed(1)},${first.y.toFixed(1)}`,
    ...coords.slice(1).map((point) => `L${point.x.toFixed(1)},${point.y.toFixed(1)}`),
    `L${last.x.toFixed(1)},${plotBottom.toFixed(1)}`,
    `L${first.x.toFixed(1)},${plotBottom.toFixed(1)}`,
    'Z',
  ].join(' ');
  return { above, below, startX: first.x, endX: last.x };
}

export function createLinePath(points, x, y) {
  return points.map((point, index) => `${index ? 'L' : 'M'}${x(point.week).toFixed(1)},${y(point.mean).toFixed(1)}`).join(' ');
}
