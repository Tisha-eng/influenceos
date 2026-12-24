// Keep the current campaign lifecycle and assignment vocabulary in one server module.
// Legacy assignment aliases match the documented 002_campaign_tracking migration.
const CAMPAIGN_STATUSES = new Set(['planning', 'active', 'completed', 'paused', 'cancelled', 'archived']);
const ASSIGNMENT_STATUSES = new Set(['outreach', 'script_pending', 'script_approved', 'content_live', 'paid']);
const ASSIGNMENT_ALIASES = {
  confirmed: 'script_pending', content_pending: 'script_pending',
  content_submitted: 'script_approved', approved: 'script_approved',
  published: 'content_live', live: 'content_live',
};
const assignmentKey = value => String(value ?? '').trim().toLowerCase().replace(/[\s_.-]+/g, '');
const acceptedAssignments = new Map([
  ...Array.from(ASSIGNMENT_STATUSES, value => [assignmentKey(value), value]),
  ...Object.entries(ASSIGNMENT_ALIASES).map(([alias, value]) => [assignmentKey(alias), value]),
]);
function normalizeAssignmentStatus(value) {
  return acceptedAssignments.get(assignmentKey(value));
}
// column is a static, server-authored SQL identifier; never pass user input.
function assignmentStatusSql(column) {
  return `CASE LOWER(BTRIM(${column}))
    ${[...Array.from(ASSIGNMENT_STATUSES, value => [value, value]), ...Object.entries(ASSIGNMENT_ALIASES)]
      .map(([from, to]) => `WHEN '${from}' THEN '${to}'`).join(' ')}
    ELSE ${column} END`;
}
module.exports = { CAMPAIGN_STATUSES, ASSIGNMENT_STATUSES, normalizeAssignmentStatus, assignmentStatusSql };
