const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { assignmentStatusSql } = require('../campaignStatus');
router.use(auth);

router.get('/', async (req, res) => {
  try {
    const [inf, camp, pay, overdue] = await Promise.all([
      db.query(`SELECT COUNT(*) as total,
                COUNT(DISTINCT name) as unique_people FROM influencers WHERE archived_at IS NULL`),
      // Counts, active summary rows, and active-assignment status counts share one statement snapshot.
      db.query(`WITH active_summary AS (
          SELECT c.id, c.name, c.status, c.end_date, c.budget_total, c.budget_spent,
            cl.name AS client_name, COUNT(ci.id)::int AS influencer_count,
            COUNT(ci.id) FILTER (WHERE ${assignmentStatusSql('ci.status')} IN ('content_live','paid'))::int AS published_count
          FROM campaigns c
          LEFT JOIN clients cl ON cl.id=c.client_id
          LEFT JOIN campaign_influencers ci ON ci.campaign_id=c.id
          WHERE c.status='active'
          GROUP BY c.id, cl.name ORDER BY c.end_date ASC NULLS LAST, c.id LIMIT 5
        ), assignment_counts AS (
          SELECT ${assignmentStatusSql('ci.status')} AS status, COUNT(*)::int AS count
          FROM campaign_influencers ci JOIN campaigns c ON c.id=ci.campaign_id
          WHERE c.status='active' GROUP BY 1
        )
        SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status='active') AS active,
          COUNT(*) FILTER (WHERE status='planning') AS planning,
          COUNT(*) FILTER (WHERE status='completed') AS completed,
          COALESCE((SELECT json_agg(a ORDER BY a.end_date ASC NULLS LAST, a.id) FROM active_summary a),'[]'::json) AS active_campaigns,
          COALESCE((SELECT json_agg(s ORDER BY s.status) FROM assignment_counts s),'[]'::json) AS deliverable_statuses
        FROM campaigns`),
      db.query(`SELECT COALESCE(SUM(amount) FILTER (WHERE status='pending'),0) as pending,
                COALESCE(SUM(amount) FILTER (WHERE status='overdue'),0) as overdue,
                COALESCE(SUM(amount) FILTER (WHERE status='paid'),0) as paid FROM payments`),
      db.query(`SELECT COUNT(*) as count FROM payments WHERE status='overdue'`),
    ]);

    // Recent activity
    const activity = await db.query(
      `SELECT al.*, u.name as user_name FROM activity_log al
       LEFT JOIN users u ON u.id = al.user_id ORDER BY al.created_at DESC LIMIT 10`
    );

    const { active_campaigns, deliverable_statuses, ...campaignCounts } = camp.rows[0];

    res.json({
      influencers: inf.rows[0],
      campaigns: campaignCounts,
      payments: pay.rows[0],
      overdue_payments: overdue.rows[0].count,
      deliverable_statuses,
      recent_activity: activity.rows,
      active_campaigns,
    });
  } catch (err) { res.status(500).json({ error: 'Internal server error' }); }
});

module.exports = router;
