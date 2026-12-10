// services/myDjsService.js

export function buildDjDetailNavParams(djName) {
  return { djName };
}

export function formatSubscribeDate(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString();
}

export function keyForDj(item, index) {
  return item?.name ?? String(index);
}
